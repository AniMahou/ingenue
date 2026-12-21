import { kvs } from '@forge/kvs';
import type { Attempt, Task } from './core/types';

export interface Run {
  id: string;
  owner: string;
  startPageId: string;
  startTitle: string;
  /** Pages the owner could see when the run began. Agents never read beyond these. */
  pageIds: string[];
  role: string;
  starter: string[];
  askInComments: boolean;
  status: 'planning' | 'ready' | 'error';
  tasks: Task[];
  createdAt: string;
  error?: string;
}

export interface Fix {
  answer: string;
  text: string;
  status: 'drafting' | 'draft' | 'applied' | 'error';
  error?: string;
}

export interface StoredAttempt extends Omit<Attempt, 'status'> {
  runId: string;
  taskId: string;
  number: number;
  status: Attempt['status'] | 'queued' | 'running' | 'error';
  error?: string;
  commentId?: string;
  fix?: Fix;
}

const DAYS = { ttl: { unit: 'DAYS' as const, value: 90 } };
const runKey = (id: string) => `run:${id}`;
const attemptKey = (runId: string, taskId: string, n: number) => `attempt:${runId}:${taskId}:${n}`;

export const getRun = (id: string) => kvs.get(runKey(id)) as Promise<Run | undefined>;
export const saveRun = (run: Run) => kvs.set(runKey(run.id), run, DAYS);

export const getAttempt = (runId: string, taskId: string, n: number) =>
  kvs.get(attemptKey(runId, taskId, n)) as Promise<StoredAttempt | undefined>;
export const saveAttempt = (a: StoredAttempt) => kvs.set(attemptKey(a.runId, a.taskId, a.number), a, DAYS);

/** Attempts are numbered from 1 without gaps, so reading stops at the first missing number. */
export async function listAttempts(run: Run): Promise<StoredAttempt[]> {
  const perTask = await Promise.all(
    run.tasks.map(async (task) => {
      const found: StoredAttempt[] = [];
      for (let n = 1; n <= MAX_ATTEMPTS; n++) {
        const attempt = await getAttempt(run.id, task.id, n);
        if (!attempt) break;
        found.push(attempt);
      }
      return found;
    }),
  );
  return perTask.flat();
}

export const MAX_ATTEMPTS = 8;

export const queuedAttempt = (runId: string, taskId: string, number: number): StoredAttempt => ({
  runId, taskId, number, status: 'queued', steps: [], events: [], usage: { input: 0, output: 0, calls: 0 },
});

export const setLatest = (accountId: string, runId: string) => kvs.set(`latest:${accountId}`, runId, DAYS);
export const getLatest = (accountId: string) => kvs.get(`latest:${accountId}`) as Promise<string | undefined>;

export interface CommentLink { runId: string; taskId: string; number: number }
export const linkComment = (commentId: string, link: CommentLink) => kvs.set(`comment:${commentId}`, link, DAYS);
export const getCommentLink = (commentId: string) => kvs.get(`comment:${commentId}`) as Promise<CommentLink | undefined>;

/** A finished run the owner chose to keep for demos. It is a copy, so later changes to the run do not alter it. */
export interface Recording { run: Run; attempts: StoredAttempt[]; keptAt: string }
const recordingKey = (accountId: string) => `recording:${accountId}`;
export const saveRecording = (accountId: string, recording: Recording) => kvs.set(recordingKey(accountId), recording);
export const getRecording = (accountId: string) => kvs.get(recordingKey(accountId)) as Promise<Recording | undefined>;
