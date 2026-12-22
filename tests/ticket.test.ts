import { newcomerLook, newcomerName } from '../src/core/names';
import { describe, expect, it, vi } from 'vitest';
import { MAX_QUESTIONS, TICKET_STARTER, checkTicket } from '../src/core/checker';
import { toPage } from '../src/core/page';
import { ADDED_HEADING, addToDescription, fingerprint, looksSecret, parseAdf, toTicket } from '../src/core/ticket';
import type { AdfNode } from '../src/core/ticket';
import type { Chat } from '../src/core/types';

vi.mock('../src/confluence', () => ({}));
vi.mock('../src/jira', () => ({}));
vi.mock('../src/worker', () => ({}));

const t = (text: string): AdfNode => ({ type: 'text', text });
const p = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });
const li = (...content: AdfNode[]): AdfNode => ({ type: 'listItem', content });
const doc = (...content: AdfNode[]): AdfNode => ({ type: 'doc', version: 1, content });

const description = doc(
  p(t('Use the company Google account.')),
  { type: 'bulletList', content: [li(p(t('Add a "Sign in with Google" button to the login page'))), li(p(t('Keep the email form working')))] },
);
const ticket = toTicket({ key: 'SHOP-1', summary: 'Add login with Google', description });
const pages = [toPage('9', 'Accounts', '<p>Lena owns every company account. Ask her in #accounts.</p>')];

describe('reading a ticket', () => {
  it('keeps the title, text and listed requirements', () => {
    expect(ticket.blocks.map((b) => [b.text, b.instruction])).toEqual([
      ['Add login with Google', false], ['Use the company Google account.', false],
      ['Add a "Sign in with Google" button to the login page', true], ['Keep the email form working', true],
    ]);
  });
  it('reads mentions, links, nested lists, tables, tasks and says when a picture is attached', () => {
    const blocks = parseAdf(doc(
      p({ type: 'mention', attrs: { text: '@Karim' } }, t(' see '), { type: 'inlineCard', attrs: { url: 'https://x.example/a' } }),
      { type: 'orderedList', content: [li(p(t('One')), { type: 'bulletList', content: [li(p(t('Inner')))] })] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('Cell'))] }] }] },
      { type: 'taskList', content: [{ type: 'taskItem', content: [t('Do it')] }] },
      { type: 'mediaSingle', content: [{ type: 'media', attrs: {} }] },
    ));
    expect(blocks.map((b) => b.text)).toEqual(['@Karim see https://x.example/a', 'One', 'Inner', 'Cell', 'Do it', '[A picture or file is attached here. You cannot open it.]']);
  });
  it('survives an empty description', () => {
    expect(toTicket({ key: 'A-1', summary: 'Fix it', description: null }).blocks).toHaveLength(1);
  });
  it('notices changed words but not changed typography', () => {
    const other = (text: string) => fingerprint(toTicket({ key: 'A-1', summary: text }));
    expect(other('Use “this”')).toBe(other('use "this"'));
    expect(other('Use this')).not.toBe(other('Use that'));
  });
});

describe('adding answers to a description', () => {
  it('adds one list, extends it later, and leaves the rest alone', () => {
    const once = addToDescription(description, ['First.']);
    const twice = addToDescription(once, ['Second.', ' ']);
    expect(twice.content!.slice(0, 2)).toEqual(description.content);
    expect(twice.content!.filter((n) => n.type === 'heading')).toHaveLength(1);
    expect(parseAdf(twice).slice(-3).map((b) => b.text)).toEqual([ADDED_HEADING, 'First.', 'Second.']);
    expect(description.content).toHaveLength(2);
  });
  it('works on an empty ticket', () => {
    expect(addToDescription(null, ['A'])).toMatchObject({ type: 'doc', version: 1 });
  });
});

it('spots passwords and keys, but not directions to them', () => {
  for (const bad of ['The password is hunter2', 'password: Shop!2026', 'api key = abc123def', 'use ghp_abcdefghijklmnopqrstuvwxyz0123']) expect(looksSecret(bad), bad).toBe(true);
  for (const fine of ['Ask Karim for the password.', 'The password is in the vault under "Google"', 'Use dev@company.com', 'The token is sent by email', 'Password reset is out of scope']) expect(looksSecret(fine), fine).toBe(false);
});

function script(calls: [string, any][]): Chat {
  let i = 0;
  return async () => {
    const [name, args] = calls[i++] ?? ['search_pages', { query: 'more' }];
    return { choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, type: 'function', index: 0, function: { name, arguments: args } }] } }] };
  };
}
const run = (calls: [string, any][], from = pages) => checkTicket({ chat: script(calls), ticket, pages: from, maxTurns: calls.length + 4 });
const plan = (quote: string, needs: any[] = [], source_id = 'ticket'): [string, any] => ['plan_step', { action: `Do: ${quote}`, source_id, quote, needs }];
const ask = (missing = 'the account'): [string, any] => ['ask_question', { missing, source_id: 'ticket', quote: 'Use the company Google account.', question: `Which one is ${missing}?` }];
const search: [string, any] = ['search_pages', { query: 'google account' }];
const button = plan('Add a "Sign in with Google" button to the login page');
const form = plan('Keep the email form working');
const finish: [string, any] = ['finish_check', {}];

describe('ticket rules, whatever the model says', () => {
  it('is ready only when every listed requirement was planned', async () => {
    expect((await run([button, finish])).status).toBe('gave_up');
    expect((await run([button, form, finish, finish])).status).toBe('ready');
  });
  it('points out a sentence nobody used before it accepts the end', async () => {
    const cancel = toTicket({ key: 'A-1', summary: 'Cancel orders', description: doc(p(t('Customers call us to cancel. Add a cancel button to the order page. Tell the right person about big orders.'))) });
    const check = (calls: [string, any][]) => checkTicket({ chat: script(calls), ticket: cancel, pages: [], maxTurns: calls.length });
    const add = plan('Add a cancel button to the order page.');
    const tell: [string, any] = ['ask_question', { missing: 'the person', source_id: 'ticket', quote: 'Tell the right person about big orders.', question: 'Who should be told, and what counts as big?' }];
    const first = await check([add, finish]);
    expect(first.status).toBe('gave_up');
    expect(first.events.at(-1)).toMatchObject({ type: 'blocked', reason: expect.stringContaining('Tell the right person about big orders.') });
    expect(first.events.at(-1)).toMatchObject({ reason: expect.not.stringContaining('Add a cancel button') });
    expect((await check([add, finish, tell, finish])).status).toBe('questions');
    expect((await check([add, finish, finish])).status).toBe('ready');
  });
  it('does not plan the same step twice', async () => {
    expect((await run([button, button])).steps).toHaveLength(1);
  });
  it('is not ready once a question was asked', async () => {
    const r = await run([search, ask(), button, form, finish]);
    expect(r.status).toBe('questions');
    expect(r.questions[0]).toMatchObject({ pageId: 'ticket', quote: 'Use the company Google account.', searches: ['google account'] });
  });
  it('must search before each question, unless there are no pages', async () => {
    expect((await run([ask()])).questions).toHaveLength(0);
    expect((await run([search, ask(), ask('something else')])).questions).toHaveLength(1);
    expect((await run([ask()], [])).questions).toHaveLength(1);
  });
  it('refuses repeats and more than the maximum', async () => {
    const many = ['a', 'b', 'c', 'd', 'e'].flatMap((m) => [search, ask(m)]);
    expect((await run(many)).questions).toHaveLength(MAX_QUESTIONS);
    expect((await run([search, ask(), search, ask()])).questions).toHaveLength(1);
  });
  it('refuses unproven needs, unread pages and invented names', async () => {
    const need = (source: string, evidence: string) => plan('Keep the email form working', [{ thing: 'x', source, evidence }]);
    expect((await run([need('nowhere', '')])).steps).toHaveLength(0);
    expect((await run([need('written', 'Karim will send you the login')])).steps).toHaveLength(0);
    expect((await run([need('written', 'Lena owns every company account.')])).steps).toHaveLength(0);
    expect((await run([need('starter', TICKET_STARTER[0])])).steps).toHaveLength(1);
    expect((await run([['plan_step', { action: 'Ask in #it-help', source_id: 'ticket', quote: 'Keep the email form working', needs: [] }]])).steps).toHaveLength(0);
  });
  it('does not ask what the code already answers', async () => {
    const q = (question: string): [string, any] => ['ask_question', { missing: 'x', source_id: 'ticket', quote: 'Use the company Google account.', question }];
    expect((await run([search, q('How does the orders service currently authenticate bakery owners?')])).questions).toHaveLength(0);
    expect((await run([search, q('How do people currently request access to the account?')])).questions).toHaveLength(1);
    expect((await run([search, q('Which page should people see after they log in?')])).questions).toHaveLength(1);
  });
  it('settles technical details itself', async () => {
    const [name, args] = ask('the redirect address');
    expect((await run([search, [name, { ...args, kind: 'technical' }]])).questions).toHaveLength(0);
    expect((await run([search, [name, { ...args, kind: 'access' }]])).questions).toHaveLength(1);
  });
  it('shows the quoted sentence, not the whole paragraph', async () => {
    const long = toTicket({ key: 'A-1', summary: 'Login', description: doc(p(t('Owners forget passwords. After login, send them to the right page. Then release it.'))) });
    const chat = script([['ask_question', { missing: 'page', source_id: 'ticket', quote: '"After login, send them to the right page."', question: 'Which page?' }]]);
    expect((await checkTicket({ chat, ticket: long, pages: [], maxTurns: 1 })).questions[0].quote).toBe('After login, send them to the right page.');
  });
  it('keeps where a found fact came from', async () => {
    const r = await run([['read_page', { page_id: '9' }], plan('Use the company Google account.', [{ thing: 'account owner', source: 'written', evidence: 'Lena owns every company account.' }])]);
    expect(r.facts[0]).toMatchObject({ thing: 'account owner', pageTitle: 'Accounts' });
  });
});

describe('what others may see', () => {
  it('hides page quotes from everyone but the person who ran the check', async () => {
    const { visibleTo } = await import('../src/check-store');
    const { choosePages } = await import('../src/tickets');
    const e = (pageId: string) => ({ pageId, pageTitle: 'T', quote: 'q', action: 'a', thing: 't' });
    const check = { owner: 'me', pageIds: ['9'], steps: [e('ticket'), e('9')], facts: [e('9')], questions: [], events: [{ type: 'read', title: 'T' }] } as any;
    expect(visibleTo(check, 'me').steps[1].quote).toBe('q');
    const other = visibleTo(check, 'you');
    expect(other.steps.map((s) => s.quote)).toEqual(['q', '']);
    expect(other.facts[0].quote).toBe('');
    expect(other.events).toEqual([]);
    expect(choosePages([{ id: '1', title: 'Holidays' }, { id: '2', title: 'Google login' }], 'Add login with Google')).toEqual(['2', '1']);
  });
});

describe('answers that were never written up', () => {
  const at = (answeredAt?: string) => ({ answeredAt, questions: [{ id: 'q1', state: 'drafting' }, { id: 'q2', state: 'applied' }] }) as any;
  const now = Date.parse('2026-01-01T10:00:00Z');
  it('can be sent again after a few minutes', async () => {
    const { unstick } = await import('../src/check-store');
    expect(unstick(at('2026-01-01T09:59:00Z'), now).questions[0].state).toBe('drafting');
    expect(unstick(at('2026-01-01T09:50:00Z'), now).questions.map((q) => q.state)).toEqual(['error', 'applied']);
    expect(unstick(at(), now).questions[0].state).toBe('error');
  });
});

describe('newcomer names', () => {
  it('never repeats a name', () => {
    expect([1, 2, 3, 4].map(newcomerName)).toEqual(['Eir', 'Mimir', 'Eir II', 'Mimir II']);
    expect([1, 2, 3, 4].map(newcomerLook)).toEqual(['eir', 'mimir', 'eir', 'mimir']);
    expect(new Set(Array.from({ length: 40 }, (_, i) => newcomerName(i + 1))).size).toBe(40);
  });
});
