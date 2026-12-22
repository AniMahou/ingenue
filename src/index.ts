import Resolver from '@forge/resolver';
import { ConfluenceError, createPage, getRawPage, getReply, listPages, listSpaces, updatePage } from './confluence';
import type { PageInfo } from './confluence';
import { toPage } from './core/page';
import { SAMPLE_PAGES, SAMPLE_ROLE, SAMPLE_ROOT, SAMPLE_STARTER } from './core/sample';
import { applyFix } from './core/writers';
import {
  MAX_ATTEMPTS, getAttempt, getCommentLink, getLatest, getRecording, getRun, listAttempts, queuedAttempt, saveAttempt, saveRecording, saveRun,
  setLatest,
} from './store';
import type { Run, StoredAttempt } from './store';
import { defineTickets } from './tickets';
import { enqueue } from './worker';

const MAX_PAGES = 60;
const resolver = new Resolver();

/** Errors become data, so the screen can show a sentence instead of a stack trace. */
function define(key: string, run: (payload: any, accountId: string, context: any) => Promise<unknown>) {
  resolver.define(key, async ({ payload, context }: any) => {
    try {
      return { ok: true, data: await run(payload ?? {}, String(context.accountId ?? ''), context) };
    } catch (error) {
      console.error(`${key} failed:`, error);
      return { ok: false, error: error instanceof Error ? error.message : 'Something went wrong.' };
    }
  });
}

/** Runs quote page content, so only the person who started one may see it. */
async function ownRun(id: unknown, accountId: string): Promise<Run> {
  const run = await getRun(String(id));
  if (!run || run.owner !== accountId) throw new Error('That run does not exist, or it belongs to someone else.');
  return run;
}

function underneath(pages: PageInfo[], rootId: string): string[] {
  const ids = [rootId];
  for (let i = 0; i < ids.length && ids.length < MAX_PAGES; i++) {
    ids.push(...pages.filter((p) => p.parentId === ids[i] && !ids.includes(p.id)).map((p) => p.id));
  }
  return ids.slice(0, MAX_PAGES);
}

/** Everything the first screen needs in one call, so the app opens quickly. Spaces load later, only for a new run. */
define('home', async (_payload, accountId) => {
  const [latest, recording] = await Promise.all([getLatest(accountId), getRecording(accountId)]);
  const run = latest ? await getRun(latest) : undefined;
  const snapshot = run && run.owner === accountId ? { run, attempts: await listAttempts(run) } : null;
  return {
    latest: snapshot ? latest : null,
    snapshot,
    hasRecording: !!recording,
    defaults: { role: SAMPLE_ROLE, starter: SAMPLE_STARTER },
  };
});

define('spaces', async () => listSpaces());

/** Keeps a copy of a finished run, so a demo never depends on a live run going the same way. */
define('keep-recording', async ({ runId }, accountId) => {
  const run = await ownRun(runId, accountId);
  const attempts = await listAttempts(run);
  if (attempts.some((a) => a.status === 'queued' || a.status === 'running' || a.fix?.status === 'drafting')) {
    throw new Error('Wait until every newcomer has finished, then keep the run.');
  }
  await saveRecording(accountId, { run, attempts, keptAt: new Date().toISOString() });
  return { kept: true };
});

define('recording', async (_payload, accountId) => {
  const recording = await getRecording(accountId);
  if (!recording) throw new Error('No run has been kept as a recording yet.');
  return { run: recording.run, attempts: recording.attempts };
});

define('pages', async ({ spaceId }) => listPages(String(spaceId)));

/** Adds the sample handbook, or puts an existing copy back to its original text. */
define('sample', async ({ spaceId }) => {
  const space = String(spaceId);
  const existing = await listPages(space);
  const [rootPage, ...children] = SAMPLE_PAGES;
  const found = existing.find((p) => p.title === SAMPLE_ROOT);
  const reset = async (id: string, body: string) => {
    const raw = await getRawPage('user', id);
    if (raw.body.storage.value !== body) await updatePage(raw, body, 'Ingénue: reset the sample');
    return id;
  };
  const rootId = found ? await reset(found.id, rootPage.body) : String((await createPage(space, rootPage.title, rootPage.body)).id);
  for (const child of children) {
    const mine = existing.find((p) => p.parentId === rootId && p.title.startsWith(child.title));
    if (mine) { await reset(mine.id, child.body); continue; }
    // Never touch somebody else's page that happens to share the title.
    const taken = existing.some((p) => p.title === child.title);
    await createPage(space, taken ? `${child.title} (Brightloaf)` : child.title, child.body, rootId);
  }
  return { rootId };
});

async function startRun(accountId: string, spaceId: string, startPageId: string, role?: unknown, starter?: unknown, askInComments?: unknown) {
  const pages = await listPages(spaceId);
  const start = pages.find((p) => p.id === startPageId);
  if (!start) throw new Error('Pick a starting page.');
  const run: Run = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    owner: accountId,
    startPageId: start.id,
    startTitle: start.title,
    pageIds: underneath(pages, start.id),
    role: String(role || SAMPLE_ROLE).slice(0, 80),
    starter: (Array.isArray(starter) ? starter : SAMPLE_STARTER).map((s: unknown) => String(s).trim().slice(0, 200)).filter(Boolean).slice(0, 12),
    askInComments: askInComments !== false,
    status: 'planning',
    tasks: [],
    createdAt: new Date().toISOString(),
  };
  await saveRun(run);
  await setLatest(accountId, run.id);
  await enqueue([{ kind: 'plan', runId: run.id }]);
  return run;
}

define('start', async ({ spaceId, startPageId, role, starter, askInComments }, accountId) =>
  ({ runId: (await startRun(accountId, String(spaceId), String(startPageId), role, Array.isArray(starter) ? starter : [], askInComments)).id }));

define('run', async ({ runId }, accountId) => {
  const run = await ownRun(runId, accountId);
  return { run, attempts: await listAttempts(run) };
});

async function answer(record: StoredAttempt, text: string) {
  if (record.status !== 'wall') throw new Error('That question is no longer open.');
  if (record.fix && record.fix.status !== 'draft' && record.fix.status !== 'error') throw new Error('That question already has an answer.');
  await saveAttempt({ ...record, fix: { answer: text.slice(0, 2000), text: '', status: 'drafting' } });
  try {
    await enqueue([{ kind: 'draft', runId: record.runId, taskId: record.taskId, number: record.number }]);
  } catch (error) {
    await saveAttempt(record);
    throw error;
  }
}

const find = async (runId: string, taskId: unknown, number: unknown) => {
  const record = await getAttempt(runId, String(taskId), Number(number));
  if (!record) throw new Error('That attempt does not exist.');
  return record;
};

define('answer', async ({ runId, taskId, number, text }, accountId) => {
  const run = await ownRun(runId, accountId);
  if (!String(text ?? '').trim()) throw new Error('Write an answer first.');
  await answer(await find(run.id, taskId, number), String(text).trim());
});

async function sendNext(record: StoredAttempt) {
  const number = record.number + 1;
  if (number > MAX_ATTEMPTS) throw new Error('This task has had enough attempts. Start a new run.');
  if (await getAttempt(record.runId, record.taskId, number)) throw new Error('A newcomer is already on it.');
  await saveAttempt(queuedAttempt(record.runId, record.taskId, number));
  await enqueue([{ kind: 'attempt', runId: record.runId, taskId: record.taskId, number }]);
}

/** Publishes the approved sentence as the person who approved it, then sends someone new. */
define('approve', async ({ runId, taskId, number, text }, accountId) => {
  const run = await ownRun(runId, accountId);
  await approve(await find(run.id, taskId, number), text);
});

async function approve(record: StoredAttempt, text?: unknown) {
  if (!record.wall || record.fix?.status !== 'draft') throw new Error('There is no draft to approve.');
  const fix = String(text || record.fix.text).trim().slice(0, 1000);
  if (!fix) throw new Error('The fix is empty.');
  try {
    const raw = await getRawPage('user', record.wall.pageId);
    const storage = raw.body.storage.value;
    await updatePage(raw, applyFix(storage, toPage(raw.id, raw.title, storage), record.wall.quote, fix), 'Ingénue: added a missing step');
  } catch (error) {
    if (error instanceof ConfluenceError && error.status === 409) throw new Error('Someone edited the page just now. Try again.');
    if (error instanceof ConfluenceError && error.status === 403) throw new Error('You do not have permission to edit that page.');
    throw error;
  }
  await saveAttempt({ ...record, fix: { ...record.fix, text: fix, status: 'applied' } });
  await sendNext(record);
  return fix;
}

/** For when a person edited the page by hand, or a run failed. */
define('retry', async ({ runId, taskId, number }, accountId) => {
  const run = await ownRun(runId, accountId);
  const record = await find(run.id, taskId, number);
  if (record.status === 'queued' || record.status === 'running') throw new Error('This newcomer is still working.');
  await sendNext(record);
});

defineTickets(define);

export const handler = resolver.getDefinitions();

/** Wakes a waiting task when somebody replies to its question on the page. */
export async function onComment(event: any) {
  if (event.selfGenerated || !event.content?.id) return;
  const reply = await getReply(String(event.content.id));
  const link = reply && (await getCommentLink(reply.parentId));
  if (!link || !reply.text.trim()) return;
  const record = await getAttempt(link.runId, link.taskId, link.number);
  if (record?.status === 'wall' && !record.fix) await answer(record, reply.text.trim());
}

// ---------------------------------------------------------------- Rovo and MCP actions
// Inputs come from a language model, so they are only hints. Who the caller is comes from the context.

const caller = (context: any) => String(context?.accountId ?? context?.principal?.accountId ?? '');
const say = (message: string) => ({ message });

async function latestRun(accountId: string) {
  const runId = accountId && (await getLatest(accountId));
  const run = runId ? await getRun(runId) : undefined;
  return run && run.owner === accountId ? run : undefined;
}

/** The newest attempt of the task whose title best matches what the person said. */
async function attemptFor(run: Run, said: unknown) {
  const attempts = await listAttempts(run);
  const words = String(said ?? '').toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  const score = (title: string) => words.filter((w) => title.toLowerCase().includes(w)).length;
  const tried = run.tasks
    .map((task) => ({ task, last: attempts.filter((a) => a.taskId === task.id).at(-1) }))
    .filter((t): t is { task: typeof t.task; last: StoredAttempt } => Boolean(t.last));
  if (!tried.length) return undefined;
  const best = tried.reduce((a, b) => (score(b.task.title) > score(a.task.title) ? b : a));
  if (score(best.task.title) > 0) return best;
  // Nothing named: fine if exactly one task is waiting on a person.
  const waiting = tried.filter((t) => t.last.status === 'wall');
  return waiting.length === 1 ? waiting[0] : undefined;
}

/** Rovo and MCP: what blocked the newcomer in this person's latest run. */
export async function latestResults(_payload: unknown, context: any) {
  const run = await latestRun(caller(context));
  if (!run) return say('No Ingénue run yet. Ask me to send a newcomer through a page, or open Apps > Ingénue in Confluence.');
  const attempts = await listAttempts(run);
  return {
    startPage: run.startTitle,
    role: run.role,
    status: run.status,
    tasks: run.tasks.map((task) => {
      const mine = attempts.filter((a) => a.taskId === task.id);
      const last = mine.at(-1);
      const pending = last?.fix && last.fix.status !== 'applied' ? last.fix : undefined;
      return {
        task: task.title,
        result: last?.status ?? 'waiting',
        newcomersSent: mine.length,
        stepsCompleted: last?.steps.length ?? 0,
        ...(last?.wall ? { stuckOnPage: last.wall.pageTitle, stuckAtLine: last.wall.quote, missing: last.wall.missing, openQuestion: last.wall.question } : {}),
        ...(pending ? { teammateAnswer: pending.answer, draftFix: pending.text || undefined, draftStatus: pending.status } : {}),
        fixesPublished: mine.filter((a) => a.fix?.status === 'applied').map((a) => ({ page: a.wall?.pageTitle, added: a.fix?.text })),
      };
    }),
  };
}

/** Rovo: send a newcomer through a page and everything under it. */
export async function sendNewcomer(payload: any, context: any) {
  const accountId = caller(context);
  if (!accountId) return say('I could not tell who you are, so I did not start anything.');
  const here = payload?.context?.confluence;
  const wanted = String(payload?.startPage ?? '').trim().toLowerCase();
  let spaceId = here?.spaceId ? String(here.spaceId) : '';
  let pageId = !wanted && here?.contentId ? String(here.contentId) : '';
  if (!pageId && wanted) {
    const spaces = spaceId ? [{ id: spaceId }] : await listSpaces();
    for (const space of spaces.slice(0, 40)) {
      const pages = await listPages(String(space.id));
      const match = pages.find((p) => p.title.toLowerCase() === wanted) ?? pages.find((p) => p.title.toLowerCase().includes(wanted));
      if (match) { spaceId = String(space.id); pageId = match.id; break; }
    }
  }
  if (!pageId || !spaceId) return say('I could not find that page. Tell me its exact title, or open the page and ask me again.');
  const run = await startRun(accountId, spaceId, pageId, payload?.role);
  return say(`A newcomer is now working through "${run.startTitle}" and the pages under it. It takes a minute or two. Ask me where they got stuck, or open Apps > Ingénue to watch.`);
}

/** Rovo: answer the newcomer's question. The editor then drafts the missing line. */
export async function answerQuestion(payload: any, context: any) {
  const run = await latestRun(caller(context));
  if (!run) return say('There is no run to answer.');
  const found = await attemptFor(run, payload?.task);
  if (!found?.last.wall) return say('I could not tell which question you are answering. Name the task.');
  const text = String(payload?.answer ?? '').trim();
  if (!text) return say('What is the answer?');
  await answer(found.last, text);
  return say(`Thanks. I am turning your answer into a line for "${found.last.wall.pageTitle}". Ask me for the draft in a few seconds, then approve it.`);
}

/** Rovo: publish the drafted line and send a newcomer who has never seen the question. */
export async function approveFix(payload: any, context: any) {
  const run = await latestRun(caller(context));
  if (!run) return say('There is no run with a fix to approve.');
  const found = await attemptFor(run, payload?.task);
  const fix = found?.last.fix;
  if (!found || !fix) return say('There is no drafted fix for that task yet.');
  if (fix.status === 'drafting') return say('The fix is still being written. Ask again in a few seconds.');
  const added = await approve(found.last, payload?.text);
  return say(`Added to "${found.last.wall?.pageTitle}": "${added}". A newcomer who never saw the question is trying the task again now.`);
}
