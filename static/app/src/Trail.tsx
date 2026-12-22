import { useEffect, useRef } from 'react';
import { newcomerName } from '../../../src/core/names.ts';
import type { StoredAttempt } from './api.ts';

const GAP = 76;
const START = 34;

export function activity(attempt: StoredAttempt): string {
  if (attempt.status === 'queued') return 'Getting ready';
  const last = attempt.events.at(-1);
  if (!last) return 'Setting off';
  if (last.type === 'search') return `Searching for “${last.query}”`;
  if (last.type === 'read') return `Reading “${last.title}”`;
  if (last.type === 'step') return last.step.action;
  if (last.type === 'blocked') return 'Has no proof for that step, so looking again';
  return '';
}

export function outcome(attempt: StoredAttempt): string {
  switch (attempt.status) {
    case 'passed': return `Finished all ${attempt.steps.length} steps`;
    case 'wall': return `Stuck after ${attempt.steps.length} ${attempt.steps.length === 1 ? 'step' : 'steps'}`;
    case 'gave_up': return 'Ran out of time';
    case 'error': return 'Stopped by an error';
    default: return activity(attempt);
  }
}

function Walker({ state }: { state: 'walking' | 'stuck' | 'done' }) {
  return (
    <svg className={`walker ${state}`} viewBox="0 0 28 44" width="28" height="44" aria-hidden="true">
      <circle cx="14" cy="7" r="5.5" className="skin" />
      <rect x="4.5" y="14" width="6" height="12" rx="2.5" className="pack" />
      <path d="M9 14h9a2 2 0 0 1 2 2v11H9z" className="shirt" />
      <path className="leg back" d="M12 27v13" />
      <path className="leg front" d="M17 27v13" />
      {state === 'done' && <path className="arm" d="M19 17l6-8" />}
      {state !== 'done' && <path className="arm" d="M18 18l3 8" />}
    </svg>
  );
}

function Wall() {
  const rows = [0, 1, 2, 3, 4];
  return (
    <svg className="wall" viewBox="0 0 34 52" width="34" height="52" aria-hidden="true">
      {rows.map((r) => (
        <g key={r} style={{ animationDelay: `${(4 - r) * 70}ms` }} className="course">
          {(r % 2 ? [[0, 8], [9, 16], [26, 8]] : [[0, 16], [17, 17]]).map(([x, w]) => (
            <rect key={x} x={x} y={r * 10.4} width={w} height="9.2" rx="1.2" />
          ))}
        </g>
      ))}
    </svg>
  );
}

function Flag() {
  return (
    <svg className="flag" viewBox="0 0 30 48" width="30" height="48" aria-hidden="true">
      <path d="M5 2v46" className="pole" />
      <path d="M6 3h21l-6 8 6 8H6z" className="cloth" />
    </svg>
  );
}

/** One newcomer's walk: a stone for each step proven by a quote, then a wall or a flag. */
export function Trail({ attempt, newStones }: { attempt: StoredAttempt; newStones: Set<string> }) {
  const scroller = useRef<HTMLDivElement>(null);
  const n = attempt.steps.length;
  const active = attempt.status === 'running' || attempt.status === 'queued';
  const at = START + n * GAP;
  const width = at + GAP + 60;

  useEffect(() => {
    const box = scroller.current;
    if (box && active) box.scrollTo({ left: Math.max(0, at - box.clientWidth + 160), behavior: 'smooth' });
  }, [at, active]);

  return (
    <div className="trail" ref={scroller} role="img" aria-label={`${newcomerName(attempt.number)}: ${outcome(attempt)}`}>
      <div className="track" style={{ width }}>
        <div className="ground" style={{ width: at }} />
        {attempt.steps.map((step, i) => (
          <span
            key={i}
            className={`stone${newStones.has(step.quote) ? ' plank' : ''}`}
            style={{ left: START + (i + 1) * GAP }}
            title={step.action}
          />
        ))}
        <div className="figure" style={{ transform: `translateX(${at - 14}px)` }}>
          <Walker state={active ? 'walking' : attempt.status === 'passed' ? 'done' : 'stuck'} />
        </div>
        {attempt.status === 'wall' && <div className="end" style={{ left: at + 30 }}><Wall /></div>}
        {attempt.status === 'passed' && <div className="end" style={{ left: at + 26 }}><Flag /></div>}
      </div>
    </div>
  );
}
