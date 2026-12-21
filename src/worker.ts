import { chat as forgeChat } from '@forge/llm';
import { Queue } from '@forge/events';
import type { AsyncEvent } from '@forge/events';
import { attemptTask } from './core/newcomer';
import { draftFix, planTasks } from './core/writers';
import { loadPages, postQuestion } from './confluence';
import { getAttempt, getRun, linkComment, queuedAttempt, saveAttempt, saveRun } from './store';
import type { Chat } from './core/types';

export type Job =
  | { kind: 'plan'; runId: string }
  | { kind: 'attempt'; runId: string; taskId: string; number: number }
  | { kind: 'draft'; runId: string; taskId: string; number: number };

const queue = new Queue({ key: 'newcomers' });
export const enqueue = (jobs: Job[]) => queue.push(jobs.map((body) => ({ body })));

/** Haiku 4.5 has a free monthly allowance on Forge; Haiku 5.5 has none. */
const MODEL = process.env.FIRST_DAY_MODEL || 'claude-haiku-4-5-20251001';

const chat: Chat = async (request) => {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await forgeChat({ model: MODEL, ...request } as any)) as any;
    } catch (error: any) {
      const detail = String(error?.context?.responseText ?? error?.message ?? error);
      if (/USAGE_QUOTA/.test(detail)) {
        throw new Error('The free hourly AI allowance is used up. It resets at the start of the next hour.');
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
    if (!start) throw new Error('First Day cannot open the starting page. Check that the page is not restricted.');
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
    if (!page) throw new Error('First Day cannot open that page any more.');
    const text = await draftFix(chat, page, record.wall, record.fix.answer, record.usage);
    await saveAttempt({ ...record, fix: { ...record.fix, text, status: 'draft' } });
  } catch (error) {
    await saveAttempt({ ...record, fix: { ...record.fix, status: 'error', error: message(error) } });
  }
}

export async function handler(event: AsyncEvent) {
  const job = event.body as unknown as Job;
  if (job.kind === 'plan') await plan(job.runId);
  if (job.kind === 'attempt') await attempt(job.runId, job.taskId, job.number);
  if (job.kind === 'draft') await draft(job.runId, job.taskId, job.number);
}
