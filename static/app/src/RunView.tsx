import { useState } from 'react';
import type { ReactNode } from 'react';
import { call, openPage } from './api.ts';
import type { Snapshot, StoredAttempt } from './api.ts';
import { newcomerName } from '../../../src/core/names.ts';
import { Face, Trail, outcome } from './Trail.tsx';

interface Props {
  snapshot: Snapshot;
  recorded?: boolean;
  onChanged: () => void;
  onNew: () => void;
  /** Called after the owner keeps this run as the demo recording. */
  onKept?: () => void;
  /** Extra controls for a recording, shown beside the close button. */
  controls?: ReactNode;
}

const busy = (a?: StoredAttempt) => a?.status === 'queued' || a?.status === 'running';

export function RunView({ snapshot, recorded = false, onChanged, onNew, onKept, controls }: Props) {
  const { run, attempts } = snapshot;
  const byTask = run.tasks.map((task) => ({ task, tries: attempts.filter((a) => a.taskId === task.id) }));
  const first = byTask.filter(({ tries }) => tries[0]?.status === 'passed').length;
  const now = byTask.filter(({ tries }) => tries.at(-1)?.status === 'passed').length;
  const fixes = attempts.filter((a) => a.fix?.status === 'applied').length;
  const settled = byTask.length > 0 && byTask.every(({ tries }) => tries[0] && !busy(tries[0]));
  const finished = settled && !attempts.some((a) => busy(a) || a.fix?.status === 'drafting');
  const [kept, setKept] = useState(false);

  return (
    <main>
      <header className="top">
        <div>
          <p className="crumb">{run.startTitle}</p>
          <h1>Can a new {run.role} do the job with only these pages?</h1>
        </div>
        <div className="buttons">
          {controls}
          <button className="quiet" onClick={onNew}>{recorded ? 'Close recording' : 'New run'}</button>
        </div>
      </header>

      {recorded && <p className="notice">This is a replay of a run that was kept earlier. Every search, step and answer is from that run. Nothing here is live.</p>}
      {run.status === 'planning' && <p className="working">Reading the starting page and choosing the first jobs…</p>}
      {run.status === 'error' && <p className="error" role="alert">{run.error}</p>}

      {settled && (
        <dl className="score">
          <div><dt>First newcomer</dt><dd>{first} of {byTask.length}<span> tasks finished</span></dd></div>
          <div className={now === byTask.length ? 'good' : ''}><dt>Latest newcomer</dt><dd>{now} of {byTask.length}<span> tasks finished</span></dd></div>
          <div><dt>Missing steps added</dt><dd>{fixes}</dd></div>
        </dl>
      )}

      {byTask.map(({ task, tries }) => (
        <section className="task" key={task.id} aria-label={task.title}>
          <h2>{task.title}</h2>
          <p className="done-when">Done when: {task.doneWhen}</p>
          {tries.map((attempt, i) => (
            <Try
              key={attempt.number}
              attempt={attempt}
              previous={tries.slice(0, i)}
              isLast={i === tries.length - 1}
              recorded={recorded}
              onChanged={onChanged}
            />
          ))}
        </section>
      ))}

      {!recorded && finished && (
        <footer className="keep">
          {kept ? <p className="hint" aria-live="polite">Kept. Open <b>New run</b> to find <b>Watch the recording</b>.</p> : (
            <>
              <p className="hint">Showing this to someone later? Keep a copy that you can replay without a live run.</p>
              <Action label="Keep as the recording" run={() => call('keep-recording', { runId: run.id })} onDone={() => { setKept(true); onKept?.(); }} />
            </>
          )}
        </footer>
      )}
    </main>
  );
}

interface TryProps { attempt: StoredAttempt; previous: StoredAttempt[]; isLast: boolean; recorded: boolean; onChanged: () => void }

function Try({ attempt, previous, isLast, recorded, onChanged }: TryProps) {
  const added = new Set(previous.flatMap((p) => (p.fix?.status === 'applied' ? [p.fix.text] : [])));
  return (
    <div className={`try ${attempt.status}`}>
      <div className="who">
        <Face number={attempt.number} />
        <strong>{newcomerName(attempt.number)}</strong>
        <span>{attempt.number === 1 ? 'AI newcomer. Knows only the pages' : 'AI newcomer. Has never seen the question'}</span>
      </div>
      <Trail attempt={attempt} newStones={added} />
      <p className="outcome" aria-live="polite">{outcome(attempt)}</p>
      {attempt.wall && <Blocked attempt={attempt} recorded={recorded} onChanged={onChanged} />}
      {attempt.error && <p className="error" role="alert">{attempt.error}</p>}
      {attempt.note && <p className="error">{attempt.note}</p>}
      {isLast && !recorded && (attempt.status === 'gave_up' || attempt.status === 'error') && (
        <Action label="Send another newcomer" run={() => call('retry', ids(attempt))} onDone={onChanged} />
      )}
      {(attempt.steps.length > 0 || attempt.events.length > 0) && <Diary attempt={attempt} />}
    </div>
  );
}

const ids = (a: StoredAttempt) => ({ runId: a.runId, taskId: a.taskId, number: a.number });

function Blocked({ attempt, recorded, onChanged }: { attempt: StoredAttempt; recorded: boolean; onChanged: () => void }) {
  const wall = attempt.wall!;
  const { fix } = attempt;
  const [answer, setAnswer] = useState('');
  const [edited, setEdited] = useState<string>();
  return (
    <div className="blocked">
      <p className="where">
        <button className="link" onClick={() => openPage(wall.pageId)}>{wall.pageTitle}</button> says:
      </p>
      <blockquote>{wall.quote}</blockquote>
      <p className="question">{wall.question}</p>
      <p className="tried">Searched for {wall.searches.map((s) => `“${s}”`).join(', ')} and found no page that says.</p>

      {(!fix || fix.status === 'error') && (recorded ? <p className="tried">Waiting for a teammate.</p> : (
        <form onSubmit={(e) => e.preventDefault()}>
          {fix?.error && <p className="error" role="alert">{fix.error}</p>}
          <label>
            Your answer
            <textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Answer as you would in chat" />
          </label>
          <Action label="Answer" disabled={!answer.trim()} run={() => call('answer', { ...ids(attempt), text: answer })} onDone={onChanged} />
          {attempt.commentId && <p className="hint">Or reply to the comment Ingénue left on the page. It is waiting there too.</p>}
        </form>
      ))}

      {fix && fix.status !== 'error' && <p className="answered"><span>A teammate answered</span>{fix.answer}</p>}
      {fix?.status === 'drafting' && <p className="working">Turning the answer into a line for the page…</p>}
      {fix?.status === 'draft' && (
        <form onSubmit={(e) => e.preventDefault()}>
          <label>
            Line to add after “{wall.quote}”
            <textarea rows={2} value={edited ?? fix.text} readOnly={recorded} onChange={(e) => setEdited(e.target.value)} />
          </label>
          {!recorded && (
            <Action
              label="Add to page and send someone new"
              disabled={!(edited ?? fix.text).trim()}
              run={() => call('approve', { ...ids(attempt), text: edited ?? fix.text })}
              onDone={onChanged}
            />
          )}
        </form>
      )}
      {fix?.status === 'applied' && <p className="added"><span>Added to the page</span>{fix.text}</p>}
    </div>
  );
}

function Diary({ attempt }: { attempt: StoredAttempt }) {
  return (
    <details className="diary">
      <summary>What {newcomerName(attempt.number)} did</summary>
      <ol>
        {attempt.events.map((event, i) => (
          <li key={i} className={event.type}>
            {event.type === 'search' && <>Searched for “{event.query}”. {event.hits.length ? `Found ${event.hits.join(', ')}.` : 'Found nothing.'}</>}
            {event.type === 'read' && <>Read “{event.title}”.</>}
            {event.type === 'step' && <>{event.step.action}<q>{event.step.quote}</q></>}
            {event.type === 'blocked' && <>Not allowed: {event.reason}</>}
            {event.type === 'wall' && <>Stuck. Missing: {event.wall.missing}</>}
            {event.type === 'done' && <>Finished.</>}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function Action({ label, run, onDone, disabled }: { label: string; run: () => Promise<unknown>; onDone: () => void; disabled?: boolean }) {
  const [state, setState] = useState<{ pending?: boolean; error?: string }>({});
  return (
    <div className="action">
      <button
        className="primary"
        disabled={disabled || state.pending}
        onClick={async () => {
          setState({ pending: true });
          try { await run(); onDone(); setState({}); } catch (e) { setState({ error: (e as Error).message }); }
        }}
      >
        {state.pending ? 'Working…' : label}
      </button>
      {state.error && <p className="error" role="alert">{state.error}</p>}
    </div>
  );
}
