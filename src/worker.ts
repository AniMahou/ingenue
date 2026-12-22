import { chat as forgeChat } from '@forge/llm';
import { Queue } from '@forge/events';
import type { AsyncEvent } from '@forge/events';
import { getCheck, saveCheck } from './check-store';
import type { CheckQuestion, TicketCheck } from './check-store';
import { checkTicket } from './core/checker';
import type { Question } from './core/checker';
import { attemptTask } from './core/newcomer';
import { TICKET_ID } from './core/ticket';
import { draftFix, planTasks } from './core/writers';
import { loadPages, postQuestion } from './confluence';
import { newcomerName } from './core/names';
import { postTicketQuestions } from './jira';
import { getAttempt, getRun, linkComment, queuedAttempt, saveAttempt, saveRun } from './store';
import type { Chat } from './core/types';

export type Job =
  | { kind: 'plan'; runId: string }
  | { kind: 'attempt'; runId: string; taskId: string; number: number }
  | { kind: 'draft'; runId: string; taskId: string; number: number }
  | { kind: 'check'; issueId: string; round: number }
  | { kind: 'lines'; issueId: string; round: number };

const queue = new Queue({ key: 'newcomers' });
/** The queue sometimes refuses a job for a moment, for example while a new version goes live. A job delivered twice does no harm. */
export async function enqueue(jobs: Job[]) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await queue.push(jobs.map((body) => ({ body })));
    } catch (error) {
      if (attempt >= 2) {
        console.error('Could not queue a job:', message(error));
        throw new Error('Ingénue could not start that. Try again in a minute.');
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}

/** Billed to the developer per token. Haiku 5.5 costs half as much as Haiku 4.5. */
const MODEL = process.env.INGENUE_MODEL || 'claude-haiku-5-5';

const chat: Chat = async (request) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await forgeChat({ model: MODEL, ...request } as any)) as any;
    } catch (error: any) {
      const detail = String(error?.context?.responseText ?? error?.message ?? error);
      if (/USAGE_QUOTA/.test(detail)) {
        throw new Error('The hourly AI limit is reached. It resets at the start of the next hour.');
      }
      if (attempt >= 2) {
        console.error('AI call failed:', detail.slice(0, 500));
        throw new Error('The AI service did not answer. Try again in a minute.');
      }
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
};

const message = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

async function plan(runId: string) {
  const run = await getRun(runId);
  if (!run || run.status !== 'planning') return;
  try {
    const pages = await loadPages(run.pageIds);
    const start = pages.find((p) => p.id === run.startPageId);
    if (!start) throw new Error('Ingénue cannot open the starting page. Check that the page is not restricted.');
    run.tasks = await planTasks(chat, run.role, start, pages);
    await Promise.all(run.tasks.map((task) => saveAttempt(queuedAttempt(run.id, task.id, 1))));
    run.status = 'ready';
    await saveRun(run);
    await enqueue(run.tasks.map((task) => ({ kind: 'attempt', runId, taskId: task.id, number: 1 })));
  } catch (error) {
    await saveRun({ ...run, status: 'error', error: message(error) });
  }
}

async function attempt(runId: string, taskId: string, number: number) {
  const run = await getRun(runId);
  const record = await getAttempt(runId, taskId, number);
  const task = run?.tasks.find((t) => t.id === taskId);
  // The queue may deliver twice. Only a waiting attempt may start.
  if (!run || !task || record?.status !== 'queued') return;
  await saveAttempt({ ...record, status: 'running' });
  try {
    const pages = await loadPages(run.pageIds);
    const result = await attemptTask({
      chat, pages, task, role: run.role, starter: run.starter,
      onEvent: (_event, soFar) => saveAttempt({ ...record, ...soFar, status: 'running' }),
    });
    const finished = { ...record, ...result };
    if (result.wall && run.askInComments) {
      try {
        finished.commentId = await postQuestion(result.wall.pageId, result.wall.quote, result.wall.question);
        await linkComment(finished.commentId, { runId, taskId, number });
      } catch (error) {
        // The question can still be answered in the app.
        console.error('Could not post the question as a comment:', message(error));
      }
    }
    await saveAttempt(finished);
  } catch (error) {
    const latest = (await getAttempt(runId, taskId, number)) ?? record;
    await saveAttempt({ ...latest, status: 'error', error: message(error) });
  }
}

async function draft(runId: string, taskId: string, number: number) {
  const run = await getRun(runId);
  const record = await getAttempt(runId, taskId, number);
  if (!run || !record?.wall || record.fix?.status !== 'drafting') return;
  try {
    const [page] = await loadPages([record.wall.pageId]);
    if (!page) throw new Error('Ingénue cannot open that page any more.');
    const text = await draftFix(chat, page, record.wall, record.fix.answer, record.usage);
    await saveAttempt({ ...record, fix: { ...record.fix, text, status: 'draft' } });
  } catch (error) {
    await saveAttempt({ ...record, fix: { ...record.fix, status: 'error', error: message(error) } });
  }
}

const open = (questions: Question[]) => questions.map((q): CheckQuestion => ({ ...q, state: 'open' }));

async function check(issueId: string, round: number) {
  const record = await getCheck(issueId);
  // The queue may deliver twice. Only a waiting check may start.
  if (!record || record.round !== round || record.status !== 'queued') return;
  let latest: TicketCheck = { ...record, status: 'running' };
  await saveCheck(latest);
  try {
    const pages = await loadPages(record.pageIds);
    const result = await checkTicket({
      chat, ticket: record.ticket, pages,
      onEvent: async (soFar) => {
        latest = { ...record, ...soFar, questions: open(soFar.questions), status: 'running' };
        await saveCheck(latest);
      },
    });
    console.log(`Ticket check: ${result.status}, ${JSON.stringify(result.usage)}`);
    await saveCheck({ ...record, ...result, questions: open(result.questions), finishedAt: new Date().toISOString() });
    if (record.notify && result.questions.length) {
      // The questions can still be answered in the panel if this fails.
      await postTicketQuestions(issueId, newcomerName(round), result.questions.map((q) => q.question), record.reporterId)
        .catch((error) => console.error('Could not comment on the ticket:', message(error)));
    }
  } catch (error) {
    await saveCheck({ ...latest, status: 'error', error: message(error) });
  }
}

async function lines(issueId: string, round: number) {
  const record = await getCheck(issueId);
  if (!record || record.round !== round || !record.questions.some((q) => q.state === 'drafting')) return;
  const questions = await Promise.all(record.questions.map(async (q): Promise<CheckQuestion> => {
    if (q.state !== 'drafting') return q;
    try {
      const page = q.pageId === TICKET_ID ? record.ticket : { id: q.pageId, title: q.pageTitle, blocks: [] };
      return { ...q, line: await draftFix(chat, page, q, q.answer ?? '', record.usage), state: 'draft' };
    } catch (error) {
      return { ...q, state: 'error', error: message(error) };
    }
  }));
  await saveCheck({ ...record, questions });
}

export async function handler(event: AsyncEvent) {
  const job = event.body as unknown as Job;
  if (job.kind === 'plan') await plan(job.runId);
  if (job.kind === 'attempt') await attempt(job.runId, job.taskId, job.number);
  if (job.kind === 'draft') await draft(job.runId, job.taskId, job.number);
  if (job.kind === 'check') await check(job.issueId, job.round);
  if (job.kind === 'lines') await lines(job.issueId, job.round);
}
