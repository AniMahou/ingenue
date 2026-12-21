import Resolver from '@forge/resolver';
import { ConfluenceError, createPage, getRawPage, getReply, listPages, listSpaces, updatePage } from './confluence.ts';
import type { PageInfo } from './confluence.ts';
import { toPage } from './core/page.ts';
import { SAMPLE_PAGES, SAMPLE_ROLE, SAMPLE_ROOT, SAMPLE_STARTER } from './core/sample.ts';
import { applyFix } from './core/writers.ts';
import {
  MAX_ATTEMPTS, getAttempt, getCommentLink, getLatest, getRun, listAttempts, queuedAttempt, saveAttempt, saveRun, setLatest,
} from './store.ts';
import type { Run, StoredAttempt } from './store.ts';
import { enqueue } from './worker.ts';

const MAX_PAGES = 60;
const resolver = new Resolver();

/** Errors become data, so the screen can show a sentence instead of a stack trace. */
function define(key: string, run: (payload: any, accountId: string) => Promise<unknown>) {
  resolver.define(key, async ({ payload, context }: any) => {
    try {
      return { ok: true, data: await run(payload ?? {}, String(context.accountId ?? '')) };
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

define('home', async (_payload, accountId) => ({
  spaces: await listSpaces(),
  latest: (await getLatest(accountId)) ?? null,
  defaults: { role: SAMPLE_ROLE, starter: SAMPLE_STARTER },
}));

define('pages', async ({ spaceId }) => listPages(String(spaceId)));

/** Adds the sample handbook, or puts an existing copy back to its original text. */
define('sample', async ({ spaceId }) => {
  const space = String(spaceId);
  const existing = await listPages(space);
  const [rootPage, ...children] = SAMPLE_PAGES;
  const found = existing.find((p) => p.title === SAMPLE_ROOT);
  const reset = async (id: string, body: string) => {
    const raw = await getRawPage('user', id);
    if (raw.body.storage.value !== body) await updatePage(raw, body, 'First Day: reset the sample');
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

define('start', async ({ spaceId, startPageId, role, starter, askInComments }, accountId) => {
  const pages = await listPages(String(spaceId));
  const start = pages.find((p) => p.id === String(startPageId));
  if (!start) throw new Error('Pick a starting page.');
  const run: Run = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    owner: accountId,
    startPageId: start.id,
    startTitle: start.title,
    pageIds: underneath(pages, start.id),
    role: String(role || SAMPLE_ROLE).slice(0, 80),
    starter: (Array.isArray(starter) ? starter : []).map((s: unknown) => String(s).trim().slice(0, 200)).filter(Boolean).slice(0, 12),
    askInComments: askInComments !== false,
    status: 'planning',
    tasks: [],
    createdAt: new Date().toISOString(),
  };
  await saveRun(run);
  await setLatest(accountId, run.id);
  await enqueue([{ kind: 'plan', runId: run.id }]);
  return { runId: run.id };
});

define('run', async ({ runId }, accountId) => {
  const run = await ownRun(runId, accountId);
  return { run, attempts: await listAttempts(run) };
});

async function answer(record: StoredAttempt, text: string) {
  if (record.status !== 'wall') throw new Error('That question is no longer open.');
  if (record.fix && record.fix.status !== 'draft' && record.fix.status !== 'error') throw new Error('That question already has an answer.');
  await saveAttempt({ ...record, fix: { answer: text.slice(0, 2000), text: '', status: 'drafting' } });
  await enqueue([{ kind: 'draft', runId: record.runId, taskId: record.taskId, number: record.number }]);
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
  const record = await find(run.id, taskId, number);
  if (!record.wall || record.fix?.status !== 'draft') throw new Error('There is no draft to approve.');
  const fix = String(text ?? record.fix.text).trim().slice(0, 1000);
  if (!fix) throw new Error('The fix is empty.');
  try {
    const raw = await getRawPage('user', record.wall.pageId);
    const storage = raw.body.storage.value;
    await updatePage(raw, applyFix(storage, toPage(raw.id, raw.title, storage), record.wall.quote, fix), 'First Day: added a missing step');
  } catch (error) {
    if (error instanceof ConfluenceError && error.status === 409) throw new Error('Someone edited the page just now. Try again.');
    if (error instanceof ConfluenceError && error.status === 403) throw new Error('You do not have permission to edit that page.');
    throw error;
  }
  await saveAttempt({ ...record, fix: { ...record.fix, text: fix, status: 'applied' } });
  await sendNext(record);
});

/** For when a person edited the page by hand, or a run failed. */
define('retry', async ({ runId, taskId, number }, accountId) => {
  const run = await ownRun(runId, accountId);
  const record = await find(run.id, taskId, number);
  if (record.status === 'queued' || record.status === 'running') throw new Error('This newcomer is still working.');
  await sendNext(record);
});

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

/** Rovo and MCP: what blocked the newcomer in this person's latest run. */
export async function latestResults(_payload: unknown, context: any) {
  const accountId = String(context?.accountId ?? context?.principal?.accountId ?? '');
  const runId = accountId && (await getLatest(accountId));
  const run = runId ? await getRun(runId) : undefined;
  if (!run || run.owner !== accountId) return { message: 'No First Day run yet. Open Apps > First Day in Confluence to send a newcomer.' };
  const attempts = await listAttempts(run);
  return {
    startPage: run.startTitle,
    role: run.role,
    tasks: run.tasks.map((task) => {
      const mine = attempts.filter((a) => a.taskId === task.id);
      const last = mine.at(-1);
      return {
        task: task.title,
        result: last?.status ?? 'waiting',
        newcomersSent: mine.length,
        stepsCompleted: last?.steps.length ?? 0,
        ...(last?.wall ? { stuckOnPage: last.wall.pageTitle, stuckAtLine: last.wall.quote, missing: last.wall.missing, openQuestion: last.wall.question } : {}),
        fixesPublished: mine.filter((a) => a.fix?.status === 'applied').map((a) => ({ page: a.wall?.pageTitle, added: a.fix?.text })),
      };
    }),
  };
}
