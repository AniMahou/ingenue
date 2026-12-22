import { useCallback, useEffect, useState } from 'react';
import type { CheckQuestion, visibleTo } from '../../../src/check-store.ts';
import { newcomerName } from '../../../src/core/names.ts';
import { call, openPage, onTicketChanged } from './api.ts';
import type { Space } from './api.ts';
import { Action } from './RunView.tsx';
import { Face } from './Trail.tsx';

export type CheckView = ReturnType<typeof visibleTo> & { busy: boolean; changed: boolean };
export interface TicketView {
  key: string; projectKey: string; projectName: string; reporter?: string; spaceId: string | null; check: CheckView | null;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function TicketPanel() {
  const [ticket, setTicket] = useState<TicketView>();
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    try { setTicket(await call<TicketView>('ticket')); setError(''); } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => onTicketChanged(() => void refresh()), [refresh]);

  const check = ticket?.check;
  const working = !!check && (check.busy || check.questions.some((q) => q.state === 'drafting'));
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (!document.hidden) await refresh();
      if (!stopped) timer = setTimeout(loop, working ? 1500 : 15000);
    };
    void loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh, working]);

  if (!ticket) return <main className="ticket">{error ? <p className="error" role="alert">{error}</p> : <p className="working">Opening Ingénue…</p>}</main>;
  return (
    <main className="ticket">
      {error && <p className="error" role="alert">{error}</p>}
      {!check && (
        <>
          <h2>Can someone start this ticket without asking anyone?</h2>
          <p className="hint">An AI newcomer plans the work using only this ticket and your Confluence pages, and asks about what is missing.</p>
          <Start ticket={ticket} label="Check this ticket" onStarted={refresh} />
        </>
      )}
      {check && <Result key={check.round} ticket={ticket} check={check} onChanged={refresh} />}
    </main>
  );
}

function Result({ ticket, check, onChanged }: { ticket: TicketView; check: CheckView; onChanged: () => Promise<void> }) {
  const left = check.questions.filter((q) => q.state !== 'applied').length;
  const stalled = !check.busy && (check.status === 'queued' || check.status === 'running');
  const current = !check.busy && !check.changed;
  const name = newcomerName(check.round);
  return (
    <>
      <div className="headline" aria-live="polite">
        <Face number={check.round} />
        {check.busy && <h2 className="verdict">{name} is reading the ticket…</h2>}
        {!check.busy && check.status === 'ready' && (
          <h2 className={`verdict ${current ? 'ready' : ''}`}>{current ? 'Ready to start' : 'Was ready before the last change'}</h2>
        )}
        {!check.busy && check.status === 'questions' && <h2 className="verdict unready">{left ? `Not ready: ${name} has ${count(left, 'question')}` : 'Answers added'}</h2>}
        {!check.busy && check.status === 'gave_up' && <h2 className="verdict">{name} did not finish</h2>}
        {(check.status === 'error' || stalled) && <h2 className="verdict">The check stopped</h2>}
      </div>
      {check.status === 'error' && <p className="error" role="alert">{check.error}</p>}
      {check.busy && <p className="working">{activity(check)}</p>}
      {current && check.status === 'ready' && (
        <p className="hint">{name}, an AI newcomer, planned all of it from {check.space ? 'this ticket and your pages' : 'this ticket'}, with nothing left to ask.</p>
      )}
      {!check.busy && check.changed && <p className="notice">This ticket was edited or commented on after the check. Check it again to be sure.</p>}

      {!check.busy && check.questions.length > 0 && <Questions check={check} reporter={ticket.reporter} onChanged={onChanged} />}

      {check.steps.length > 0 && (
        <details className="diary" open={check.status === 'ready' || check.busy}>
          <summary>What {name} would do ({count(check.steps.length, 'step')})</summary>
          <ol>{check.steps.map((s, i) => <li key={i}>{s.action}<Source {...s} /></li>)}</ol>
        </details>
      )}
      {check.facts.length > 0 && (
        <details className="diary">
          <summary>What {name} found written down ({check.facts.length})</summary>
          <ul>{check.facts.map((f, i) => <li key={i}>{f.thing}<Source {...f} /></li>)}</ul>
        </details>
      )}
      {check.history.length > 0 && (
        <details className="diary">
          <summary>Earlier checks ({check.history.length})</summary>
          <ul>
            {check.history.map((r) => (
              <li key={r.number}>
                {newcomerName(r.number)}: {r.questions.length ? `asked ${count(r.questions.length, 'question')}` : r.status === 'ready' ? 'ready' : 'did not finish'}
                {r.questions.map((q, i) => <q key={i}>{q.question}{q.state === 'applied' && ` Added: ${q.line}`}</q>)}
              </li>
            ))}
          </ul>
        </details>
      )}
      {!check.busy && !check.questions.some((q) => q.state === 'drafting' || q.state === 'draft') && (
        <details className="diary again" open={check.changed || check.status === 'error' || check.status === 'gave_up' || stalled || (check.status === 'questions' && !left)}>
          <summary>Check again</summary>
          <Start ticket={ticket} label="Send someone new" onStarted={onChanged} />
        </details>
      )}
    </>
  );
}

function activity(check: CheckView): string {
  const last = check.events.at(-1);
  if (!last) return 'Getting ready';
  switch (last.type) {
    case 'search': return `Searching your pages for “${last.query}”`;
    case 'read': return `Reading “${last.title}”`;
    case 'step': return `Planning: ${last.action}`;
    case 'question': return `Has a question: ${last.question}`;
    default: return 'Has no proof for that, so looking again';
  }
}

function Source({ pageId, pageTitle, quote }: { pageId: string; pageTitle: string; quote: string }) {
  return (
    <span className="source">
      {pageId === 'ticket' ? 'this ticket' : <button type="button" className="link" onClick={() => openPage(pageId)}>{pageTitle}</button>}
      {quote ? <>: “{quote}”</> : ''}
    </span>
  );
}

function Start({ ticket, label, onStarted }: { ticket: TicketView; label: string; onStarted: () => Promise<void> }) {
  const [spaces, setSpaces] = useState<Space[]>();
  const [spaceId, setSpaceId] = useState(ticket.spaceId ?? '');
  const [notify, setNotify] = useState(ticket.check?.notify ?? false);
  const [error, setError] = useState('');
  useEffect(() => {
    call<Space[]>('spaces').then((list) => {
      setSpaces(list);
      // Teams often use the same key or name in Jira and Confluence.
      const twin = list.find((s) => s.key === ticket.projectKey) ?? list.find((s) => s.name === ticket.projectName);
      if (ticket.spaceId === null && twin) setSpaceId(twin.id);
    }).catch((e) => { setSpaces([]); setError((e as Error).message); });
  }, []);
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <label>
        Where your team writes things down
        <select value={spaceId} disabled={!spaces} onChange={(e) => setSpaceId(e.target.value)}>
          {!spaces ? <option value={spaceId}>Loading Confluence spaces…</option> : <option value="">Nowhere, use only this ticket</option>}
          {spaces?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      {error && <p className="hint">Could not load your Confluence spaces: {error}</p>}
      <label className="check">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
        Comment on the ticket if there are questions{ticket.reporter ? `, and notify ${ticket.reporter}` : ''}
      </label>
      <Action label={label} disabled={!spaces} run={() => call('ticket-check', { spaceId, notify })} onDone={() => void onStarted()} />
    </form>
  );
}

function Questions({ check, reporter, onChanged }: { check: CheckView; reporter?: string; onChanged: () => Promise<void> }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [lines, setLines] = useState<Record<string, string>>({});
  const [targets, setTargets] = useState<Record<string, 'ticket' | 'page'>>({});
  const drafts = check.questions.filter((q) => q.state === 'draft');
  const drafting = check.questions.some((q) => q.state === 'drafting');
  const open = check.questions.filter((q) => q.state === 'open' || q.state === 'error');
  const line = (q: CheckQuestion) => lines[q.id] ?? q.line ?? '';
  const target = (q: CheckQuestion) => targets[q.id] ?? (q.pageId === 'ticket' ? 'ticket' : 'page');
  return (
    <form className="questions" onSubmit={(e) => e.preventDefault()}>
      {check.questions.map((q) => (
        <div className="blocked" key={q.id}>
          <p className="question">{q.question}</p>
          <p className="tried">
            Needed for <Source {...q} /> {q.searches.length > 0 && <>Searched your pages for {q.searches.slice(0, 3).map((s) => `“${s}”`).join(', ')}{q.searches.length > 3 && ` and ${q.searches.length - 3} more`}.</>}
          </p>
          {(q.state === 'open' || q.state === 'error') && (
            <label>
              Your answer
              <textarea
                rows={2} value={answers[q.id] ?? q.answer ?? ''} disabled={drafting || drafts.length > 0}
                placeholder={`Answer as you would in chat${reporter ? `. ${reporter} wrote this ticket.` : ''}`}
                onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
              />
            </label>
          )}
          {q.error && <p className="error" role="alert">{q.error}</p>}
          {q.state === 'drafting' && <p className="working">Turning the answer into a line…</p>}
          {q.state === 'draft' && (
            <>
              <label>
                Line to add
                <textarea rows={2} value={line(q)} onChange={(e) => setLines({ ...lines, [q.id]: e.target.value })} />
              </label>
              {q.pageId !== 'ticket' && (
                <label>
                  Add it to
                  <select value={target(q)} onChange={(e) => setTargets({ ...targets, [q.id]: e.target.value as 'ticket' | 'page' })}>
                    <option value="page">The page “{q.pageTitle}”, for everyone</option>
                    <option value="ticket">Only this ticket</option>
                  </select>
                </label>
              )}
            </>
          )}
          {q.state === 'applied' && <p className="added"><span>Added to {q.addedTo === 'page' ? `“${q.pageTitle}”` : 'this ticket'}</span>{q.line}</p>}
        </div>
      ))}
      {!drafting && !drafts.length && open.length > 0 && (
        <>
          <p className="hint">Do not paste passwords or keys. Say who to ask, or where they are kept.</p>
          <Action
            label={open.length === 1 ? 'Write it up' : 'Write them up'}
            disabled={!open.some((q) => (answers[q.id] ?? q.answer ?? '').trim())}
            run={() => call('ticket-answer', { answers: Object.fromEntries(open.map((q) => [q.id, answers[q.id] ?? q.answer ?? ''])) })}
            onDone={() => void onChanged()}
          />
        </>
      )}
      {drafts.length > 0 && !drafting && (
        <Action
          label="Add and send someone new"
          disabled={drafts.some((q) => !line(q).trim())}
          run={() => call('ticket-approve', { lines: drafts.map((q) => ({ id: q.id, line: line(q), target: target(q) })) })}
          onDone={() => void onChanged()}
        />
      )}
    </form>
  );
}
