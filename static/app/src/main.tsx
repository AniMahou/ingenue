import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { call, enableTheme, inTicket } from './api.ts';
import type { Home, PageOption, Snapshot, Space } from './api.ts';
import { Action, RunView } from './RunView.tsx';
import { Replay } from './Replay.tsx';
import { TicketPanel } from './TicketPanel.tsx';
import './style.css';

function App() {
  const [home, setHome] = useState<Home>();
  const [runId, setRunId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState('');
  const [recording, setRecording] = useState<Snapshot>();

  useEffect(() => {
    call<Home>('home')
      .then((h) => { setHome(h); setRunId(h.latest); if (h.snapshot) setSnapshot(h.snapshot); })
      .catch((e) => setError(e.message));
  }, []);

  const refresh = useCallback(async () => {
    if (!runId) return;
    try {
      setSnapshot(await call<Snapshot>('run', { runId }));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [runId]);

  // Quick while agents work, slow while a person is thinking: a reply on the page should still appear here.
  const working = !snapshot || snapshot.run.status === 'planning' ||
    snapshot.attempts.some((a) => a.status === 'queued' || a.status === 'running' || a.fix?.status === 'drafting');
  useEffect(() => {
    if (!runId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(loop, working ? 1200 : 6000);
    };
    void loop();
    return () => { stopped = true; clearTimeout(timer); };
  }, [runId, refresh, working]);

  if (!home) return <main>{error ? <p className="error" role="alert">{error}</p> : <Opening />}</main>;
  if (recording) return <Replay recording={recording} onClose={() => setRecording(undefined)} />;
  if (runId && snapshot) {
    return (
      <RunView
        snapshot={snapshot}
        onChanged={refresh}
        onNew={() => { setRunId(null); setSnapshot(undefined); }}
        onKept={() => setHome({ ...home, hasRecording: true })}
      />
    );
  }
  if (runId && !error) return <main><p className="working">Opening your last run…</p></main>;
  return (
    <Setup
      home={home}
      onStarted={(id) => { setSnapshot(undefined); setError(''); setRunId(id); }}
      onWatch={setRecording}
    />
  );
}

/** The outline of the run screen, shown while the first call is on its way. */
function Opening() {
  return (
    <div className="opening" aria-busy="true">
      <p className="working">Opening Ingénue…</p>
      <div className="ghost title" />
      <div className="ghost line" />
      <div className="ghost line short" />
    </div>
  );
}

interface SetupProps { home: Home; onStarted: (runId: string) => void; onWatch: (recording: Snapshot) => void }

function Setup({ home, onStarted, onWatch }: SetupProps) {
  const [spaces, setSpaces] = useState<Space[]>();
  const [spaceId, setSpaceId] = useState('');
  const [pages, setPages] = useState<PageOption[]>([]);
  const [startPageId, setStart] = useState('');
  const [role, setRole] = useState(home.defaults.role);
  const [starter, setStarter] = useState(home.defaults.starter.join('\n'));
  const [askInComments, setAsk] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    call<Space[]>('spaces')
      .then((list) => { setSpaces(list); setSpaceId(list[0]?.id ?? ''); })
      .catch((e) => setError((e as Error).message));
  }, []);

  const load = useCallback(async (select?: string) => {
    if (!spaceId) return;
    try {
      const list = await call<PageOption[]>('pages', { spaceId });
      setPages(list);
      // Pages that have others under them make the best starting points, so they come first.
      setStart(select ?? list.find((p) => list.some((c) => c.parentId === p.id))?.id ?? list[0]?.id ?? '');
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [spaceId]);
  useEffect(() => { void load(); }, [load]);

  const parents = pages.filter((p) => pages.some((c) => c.parentId === p.id));
  const others = pages.filter((p) => !parents.includes(p));
  const send = async () => {
    const { runId } = await call<{ runId: string }>('start', { spaceId, startPageId, role, starter: starter.split('\n'), askInComments });
    onStarted(runId);
  };

  return (
    <main className="setup">
      <h1>Send in someone who knows nothing</h1>
      <p className="lead">
        An AI newcomer tries to do the job using only your pages. It must quote a page for every step.
        Where the pages run out, it stops and asks.
      </p>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="pair">
          <label>
            Space
            <select value={spaceId} disabled={!spaces} onChange={(e) => setSpaceId(e.target.value)}>
              {!spaces && <option>Loading spaces…</option>}
              {spaces?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label>
            Start from this page
            <select value={startPageId} onChange={(e) => setStart(e.target.value)}>
              {parents.length > 0 && <optgroup label="Has pages under it">{parents.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</optgroup>}
              {others.length > 0 && <optgroup label="Single pages">{others.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</optgroup>}
            </select>
          </label>
        </div>
        <p className="hint">The newcomer can read this page and everything under it. Nothing else.</p>
        <label>
          Who is starting?
          <input value={role} maxLength={80} onChange={(e) => setRole(e.target.value)} />
        </label>
        <label>
          What they already have, one per line
          <textarea rows={5} value={starter} onChange={(e) => setStarter(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={askInComments} onChange={(e) => setAsk(e.target.checked)} />
          Post questions as comments on the page, so any teammate can answer
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <Action label="Send a newcomer" disabled={!startPageId || !role.trim()} run={send} onDone={() => {}} />
      </form>
      {home.hasRecording && (
        <aside>
          <h2>Showing this to someone?</h2>
          <p>Replay the run you kept. It looks like a live run, but nothing new happens.</p>
          <Action label="Watch the recording" run={async () => onWatch(await call<Snapshot>('recording'))} onDone={() => {}} />
        </aside>
      )}
      <aside>
        <h2>No handbook here yet?</h2>
        <p>Add a sample one to this space. It has six pages, and two of them leave out a step.</p>
        <SampleButton spaceId={spaceId} onAdded={load} />
      </aside>
    </main>
  );
}

function SampleButton({ spaceId, onAdded }: { spaceId: string; onAdded: (rootId: string) => Promise<void> }) {
  const [state, setState] = useState('');
  return (
    <>
      <button
        type="button" className="secondary" disabled={!spaceId || state === 'Adding pages…'}
        onClick={async () => {
          setState('Adding pages…');
          try {
            const { rootId } = await call<{ rootId: string }>('sample', { spaceId });
            await onAdded(rootId);
            setState('The sample is ready and selected above.');
          } catch (e) { setState((e as Error).message); }
        }}
      >
        Add or reset the sample handbook
      </button>
      <p className="hint" aria-live="polite">{state}</p>
    </>
  );
}

void enableTheme();
const root = createRoot(document.getElementById('root')!);
void inTicket().catch(() => false).then((ticket) => root.render(ticket ? <TicketPanel /> : <App />));
