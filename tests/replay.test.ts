import { describe, expect, it } from 'vitest';
import { replayAt } from '../static/app/src/replay';
import type { Run, StoredAttempt } from '../src/store';

type Snapshot = { run: Run; attempts: StoredAttempt[] };

const step = (quote: string) => ({ type: 'step' as const, step: { action: quote, pageId: 'p', pageTitle: 'P', quote } });
const wall = { missing: 'key', pageId: 'p', pageTitle: 'P', quote: 'Use the key.', question: 'Where is the key?', searches: [] };
const base = { runId: 'r', taskId: 't', steps: [], usage: { input: 0, output: 0, calls: 0 } };
const recording = {
  run: { id: 'r', tasks: [{ id: 't', title: 'Release', doneWhen: 'released' }] },
  attempts: [
    { ...base, number: 1, status: 'wall', wall, events: [step('a'), { type: 'wall', wall }], fix: { answer: 'In the vault.', text: 'The key is in the vault.', status: 'applied' } },
    { ...base, number: 2, status: 'passed', events: [step('a'), step('b'), { type: 'done' }] },
  ],
} as unknown as Snapshot;

describe('replaying a kept run', () => {
  it('reveals what the newcomer did one thing at a time', () => {
    const { snapshot, done } = replayAt(recording, 800);
    expect(done).toBe(false);
    expect(snapshot.attempts).toHaveLength(1);
    expect(snapshot.attempts[0]).toMatchObject({ status: 'running', events: [step('a')], wall: undefined });
  });
  it('shows the wall, then the answer, then the added line, then the next newcomer', () => {
    expect(replayAt(recording, 1500).snapshot.attempts[0]).toMatchObject({ status: 'wall', fix: undefined });
    expect(replayAt(recording, 1400 + 2600).snapshot.attempts[0].fix?.status).toBe('draft');
    const later = replayAt(recording, 1400 + 5600).snapshot.attempts;
    expect(later[0].fix?.status).toBe('applied');
    expect(later[1].status).toBe('running');
  });
  it('ends exactly as the kept run ended', () => {
    const { snapshot, done } = replayAt(recording, 60_000);
    expect(done).toBe(true);
    expect(snapshot.attempts.map((a) => a.status)).toEqual(['wall', 'passed']);
  });
});
