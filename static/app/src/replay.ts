import type { Run, StoredAttempt } from '../../../src/store';

interface Snapshot { run: Run; attempts: StoredAttempt[] }

/** Time for one thing a newcomer did: a search, a read or a step. */
const EVENT_MS = 700;
/** How long a wall stands before the teammate's answer appears. */
const ANSWER_MS = 2500;
/** How long the drafted line waits before it is added to the page. */
const APPROVE_MS = 3000;

const busy = (status: StoredAttempt['status']) => status === 'queued' || status === 'running';

/**
 * The kept run as it looked `ms` after it began. Tasks run side by side, as they did live;
 * within a task each newcomer starts after the previous one's fix was added. Nothing is invented:
 * every search, step, wall and fix comes from the kept run, only revealed over time.
 */
export function replayAt(recording: Snapshot, ms: number): { snapshot: Snapshot; done: boolean } {
  let done = true;
  const attempts: StoredAttempt[] = [];
  for (const task of recording.run.tasks) {
    let start = 0;
    const tries = recording.attempts.filter((a) => a.taskId === task.id).sort((a, b) => a.number - b.number);
    for (const attempt of tries) {
      if (ms < start) { done = false; break; }
      const walked = attempt.events.length * EVENT_MS;
      const shown = Math.floor((ms - start) / EVENT_MS);
      if (shown < attempt.events.length) {
        done = false;
        const events = attempt.events.slice(0, shown);
        attempts.push({
          ...attempt, status: 'running', events, wall: undefined, fix: undefined, note: undefined, error: undefined,
          steps: events.flatMap((e) => (e.type === 'step' ? [e.step] : [])),
        });
        break;
      }
      const atWall = ms - start - walked;
      let fix = attempt.fix;
      if (fix && atWall < ANSWER_MS) fix = undefined;
      else if (fix && atWall < ANSWER_MS + APPROVE_MS && fix.status === 'applied') fix = { ...fix, status: 'draft' };
      attempts.push({ ...attempt, status: busy(attempt.status) ? 'gave_up' : attempt.status, fix });
      if (attempt.fix?.status === 'applied') {
        start += walked + ANSWER_MS + APPROVE_MS;
        if (ms < start) done = false;
      } else break;
    }
  }
  return { snapshot: { run: recording.run, attempts }, done };
}
