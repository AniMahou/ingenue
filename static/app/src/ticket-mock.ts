/** Development only: a scripted ticket check. Open the dev server with ?ticket to see it. */
import type { CheckEvent } from '../../../src/core/checker.ts';
import type { CheckView } from './TicketPanel.tsx';

const TICKET = { pageId: 'ticket', pageTitle: 'SHOP-14: Add login with Google' };
const usage = { input: 0, output: 0, calls: 0 };
let check: CheckView | null = null;
let begun = 0;

const steps = [
  { ...TICKET, action: 'Add the Google button to the login page', quote: 'Add a “Sign in with Google” button to the login page.' },
  { ...TICKET, action: 'Register the app with the company Google account', quote: 'Use the company Google account.' },
  { ...TICKET, action: 'Send people to the right page after login', quote: 'After login, take them to the right page.' },
];
const asked = [
  { ...TICKET, id: 'q1', missing: 'the account', question: 'Which Google account should I register the app with, and who can give me access?', quote: steps[1].quote, searches: ['google account', 'company accounts'], state: 'open' as const },
  { ...TICKET, id: 'q2', missing: 'the page', question: 'Which page should people see after they log in?', quote: steps[2].quote, searches: ['login page'], state: 'open' as const },
];

function start(notify: boolean, round = 1, history: CheckView['history'] = []) {
  begun = Date.now();
  check = {
    issueId: '1', issueKey: 'SHOP-14', owner: 'me', mine: true, pageCount: 6, space: { id: '1', name: 'Engineering' }, fingerprint: '', notify,
    round, status: 'running', steps: [], facts: [], questions: [], events: [], usage, history, startedAt: '', busy: true, changed: false,
  };
}

function tick() {
  if (!check) return;
  const at = Date.now() - begun;
  if (check.busy) {
    const first = check.round === 1;
    const events: CheckEvent[] = first
      ? [{ type: 'step', action: steps[0].action }, { type: 'search', query: 'google account', hits: [] }, { type: 'question', question: asked[0].question }, { type: 'question', question: asked[1].question }]
      : steps.map((s) => ({ type: 'step', action: s.action }));
    check.events = events.slice(0, Math.floor(at / 1200));
    check.steps = steps.slice(0, check.events.filter((e) => e.type === 'step').length);
    if (at > 1200 * events.length + 600) {
      check.busy = false;
      check.status = first ? 'questions' : 'ready';
      check.questions = first ? structuredClone(asked) : [];
      if (!first) check.facts = [{ ...TICKET, thing: 'The Google account', quote: 'Use dev@brightloaf.example. Ask Karim for access.' }];
    }
  }
  if (at > 1500) for (const q of check.questions) if (q.state === 'drafting') Object.assign(q, { state: 'draft', line: q.answer });
}

export async function ticketMock(key: string, payload: any) {
  tick();
  if (key === 'ticket-check') start(payload.notify, (check?.round ?? 0) + 1, check?.history);
  if (key === 'ticket-answer') {
    if (Object.values(payload.answers).some((a) => /password is/.test(String(a)))) return { ok: false, error: 'That looks like a password or key. Everyone who can open this will see it. Say who to ask for it, or where it is kept.' };
    begun = Date.now();
    for (const q of check!.questions) if (payload.answers[q.id]?.trim()) Object.assign(q, { answer: payload.answers[q.id], state: 'drafting' });
  }
  if (key === 'ticket-approve') {
    const questions = check!.questions.map((q) => ({ question: q.question, line: payload.lines.find((l: any) => l.id === q.id)?.line, state: 'applied' as const, addedTo: 'ticket' as const }));
    start(check!.notify, check!.round + 1, [...check!.history, { number: check!.round, status: 'questions', questions }]);
  }
  return { ok: true, data: structuredClone({ key: 'SHOP-14', projectKey: 'ENG', projectName: 'Shop', reporter: 'Karim', spaceId: null, check }) };
}
