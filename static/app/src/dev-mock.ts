/** Development only: scripted data for working on the screen without Confluence. Never part of a build. */
import { SAMPLE_ANSWERS, SAMPLE_PAGES, SAMPLE_ROLE, SAMPLE_ROOT, SAMPLE_STARTER } from '../../../src/core/sample.ts';
import { toPage } from '../../../src/core/page.ts';
import type { RunEvent, Step } from '../../../src/core/types.ts';
import type { Run, StoredAttempt } from './api.ts';
import { ticketMock } from './ticket-mock.ts';

const pages = SAMPLE_PAGES.map((s) => toPage(s.key, s.title, s.body));
const tasks = [
  { id: 't1', title: 'Run the orders service', doneWhen: 'The health page says “ok”', page: 'setup', gap: '' },
  { id: 't2', title: 'Connect to the test database', doneWhen: 'You have looked up an order', page: 'database', gap: 'Log in with your database account.' },
  { id: 't3', title: 'Release a small change to staging', doneWhen: 'Your change is visible on staging', page: 'release', gap: 'Start the release with the deploy key.' },
];
let run: Run | undefined;
let attempts: (StoredAttempt & { script: RunEvent[]; begun: number })[] = [];
let kept: unknown;

function make(taskId: string, number: number, fixText?: string) {
  const task = tasks.find((t) => t.id === taskId)!;
  const page = pages.find((p) => p.id === task.page)!;
  const script: RunEvent[] = [
    { type: 'search', query: task.title.toLowerCase(), hits: [page.title, SAMPLE_ROOT] },
    { type: 'read', pageId: page.id, title: page.title },
  ];
  for (const block of page.blocks.filter((b) => b.instruction)) {
    if (block.text === task.gap && !fixText) {
      script.push(
        { type: 'search', query: 'account access', hits: [page.title] },
        { type: 'search', query: 'request credentials', hits: [] },
        { type: 'wall', wall: { missing: 'How to get it', question: taskId === 't2' ? 'How do I get a database account, and who creates it?' : 'Where do I find the deploy key, and how do I start the release with it?', pageId: page.id, pageTitle: page.title, quote: block.text, searches: ['account access', 'request credentials'] } },
      );
      break;
    }
    const steps = block.text === task.gap ? [block.text, fixText!] : [block.text];
    for (const quote of steps) {
      const step: Step = { action: quote, pageId: page.id, pageTitle: page.title, quote };
      script.push({ type: 'step', step });
    }
  }
  if (!script.some((e) => e.type === 'wall')) script.push({ type: 'done' });
  attempts.push({ runId: 'dev', taskId, number, status: 'queued', steps: [], events: [], usage: { input: 0, output: 0, calls: 0 }, script, begun: Date.now() });
}

function tick() {
  for (const a of attempts) {
    if (a.status === 'queued' || a.status === 'running') {
      a.status = 'running';
      a.events = a.script.slice(0, Math.floor((Date.now() - a.begun) / 900));
      a.steps = a.events.flatMap((e) => (e.type === 'step' ? [e.step] : []));
      const last = a.events.at(-1);
      if (last?.type === 'wall') { a.status = 'wall'; a.wall = last.wall; a.commentId = 'c'; }
      if (last?.type === 'done') a.status = 'passed';
    }
    if (a.fix?.status === 'drafting') {
      a.fix = { ...a.fix, status: 'draft', text: a.taskId === 't2' ? 'If you have no account yet, request one in #data-access. The bot sends you a username and password, usually the same day.' : 'Find the deploy key in the password manager at vault.brightloaf.example, under “Staging”. Then run npm run release and paste the key.' };
    }
  }
}

export async function mock(key: string, payload: any) {
  if (key.startsWith('ticket')) return ticketMock(key, payload);
  await new Promise((r) => setTimeout(r, 120));
  const at = () => attempts.find((a) => a.taskId === payload.taskId && a.number === payload.number)!;
  switch (key) {
    case 'home': tick(); return { ok: true, data: { latest: run ? 'dev' : null, snapshot: run ? structuredClone({ run, attempts }) : null, hasRecording: !!kept, defaults: { role: SAMPLE_ROLE, starter: SAMPLE_STARTER } } };
    case 'spaces': return { ok: true, data: [{ id: '1', key: 'ENG', name: 'Engineering' }] };
    case 'keep-recording': kept = structuredClone({ run, attempts }); return { ok: true, data: { kept: true } };
    case 'recording': return kept ? { ok: true, data: structuredClone(kept) } : { ok: false, error: 'No run has been kept as a recording yet.' };
    case 'pages': return { ok: true, data: SAMPLE_PAGES.map((s) => ({ id: s.key, title: s.title, parentId: s.key === 'root' ? null : 'root' })) };
    case 'sample': return { ok: true, data: { rootId: 'root' } };
    case 'start':
      attempts = [];
      run = { id: 'dev', owner: 'me', startPageId: 'root', startTitle: SAMPLE_ROOT, pageIds: [], role: payload.role, starter: payload.starter, askInComments: true, status: 'ready', tasks, createdAt: '' };
      tasks.forEach((t) => make(t.id, 1));
      return { ok: true, data: { runId: 'dev' } };
    case 'run': tick(); return { ok: true, data: structuredClone({ run, attempts }) };
    case 'answer': at().fix = { answer: payload.text || SAMPLE_ANSWERS[at().wall!.pageTitle], text: '', status: 'drafting' }; return { ok: true };
    case 'approve': at().fix = { ...at().fix!, text: payload.text, status: 'applied' }; make(payload.taskId, payload.number + 1, payload.text); return { ok: true };
    default: return { ok: false, error: `No mock for ${key}` };
  }
}
