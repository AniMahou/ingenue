import { useEffect, useState } from 'react';
import type { Snapshot } from './api.ts';
import { replayAt } from './replay.ts';
import { RunView } from './RunView.tsx';

/** Plays a kept run back at the speed it would have taken live, so a demo never waits on the AI. */
export function Replay({ recording, onClose }: { recording: Snapshot; onClose: () => void }) {
  const [began, setBegan] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const { snapshot, done } = replayAt(recording, now - began);

  useEffect(() => {
    if (done) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [done]);

  const restart = () => { const t = Date.now(); setBegan(t); setNow(t); };
  const skip = () => setBegan(Date.now() - 24 * 60 * 60 * 1000);
  return (
    <RunView
      snapshot={snapshot}
      recorded
      onChanged={() => {}}
      onNew={onClose}
      controls={done
        ? <button className="quiet" onClick={restart}>Play again</button>
        : <button className="quiet" onClick={skip}>Skip to the end</button>}
    />
  );
}
