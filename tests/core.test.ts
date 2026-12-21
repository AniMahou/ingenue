import { describe, expect, it } from 'vitest';
import { parseStorage, renderPage, toPage } from '../src/core/page';
import { findQuote, inventedSpecifics } from '../src/core/quotes';
import { search } from '../src/core/search';
import { attemptTask } from '../src/core/newcomer';
import { applyFix, draftFix } from '../src/core/writers';
import { SAMPLE_PAGES, SAMPLE_STARTER } from '../src/core/sample';
import type { Chat, Page } from '../src/core/types';

const pages: Page[] = SAMPLE_PAGES.map((s) => toPage(s.key, s.title, s.body));
const database = pages.find((p) => p.id === 'database')!;
const setup = pages.find((p) => p.id === 'setup')!;

describe('page parsing', () => {
  it('marks only numbered lines as instructions', () => {
    const blocks = parseStorage('<ol><li><p>One</p><p>note</p></li><li>Two</li></ol><ul><li>Bullet</li></ul>');
    expect(blocks.map((b) => [b.text, b.instruction])).toEqual([['One', true], ['note', false], ['Two', true], ['Bullet', false]]);
  });
  it('reads code macros and skips macro parameters', () => {
    const body = '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">bash</ac:parameter><ac:plain-text-body><![CDATA[npm run <all>]]></ac:plain-text-body></ac:structured-macro><p>End</p>';
    const blocks = parseStorage(body);
    expect(blocks.map((b) => b.text)).toEqual(['npm run <all>', 'End']);
    expect(body.slice(blocks[0].insertAt)).toBe('<p>End</p>');
  });
  it('decodes entities, line breaks and attributes containing >', () => {
    expect(parseStorage('<p data-x="a>b">Fish &amp; chips&nbsp;&#8211; <strong>now</strong><br/>ok</p>')[0].text).toBe('Fish & chips – now ok');
  });
  it('survives empty and broken markup', () => {
    expect(parseStorage('')).toEqual([]);
    expect(parseStorage('<p>Open <b>text</p></div>').map((b) => b.text)).toEqual(['Open text']);
  });
});

describe('quote checker', () => {
  it('accepts a word-for-word quote whatever the typography', () => {
    expect(findQuote(database, '  log in with your `database` account. ')).toBeTruthy();
    expect(findQuote(setup, 'You should see the word "ok"')).toBeTruthy();
  });
  it('ignores the list number an agent copies along', () => {
    expect(findQuote(database, '3. Log in with your database account.')).toBeTruthy();
  });
  it('refuses a changed word, a paraphrase and a fragment', () => {
    expect(findQuote(database, 'Log in with your admin account.')).toBeUndefined();
    expect(findQuote(database, 'Ask IT for a database account')).toBeUndefined();
    expect(findQuote(database, 'the')).toBeUndefined();
    expect(findQuote(database, '')).toBeUndefined();
  });
  it('spots invented channels, commands, links and addresses', () => {
    const source = [renderPage(setup)];
    expect(inventedSpecifics('Run `npm install`, then open http://localhost:4000/health.', source)).toEqual([]);
    expect(inventedSpecifics('Ask in #it-help or mail it@brightloaf.example and run `make`', source)).toEqual(['#it-help', 'it@brightloaf.example', 'make']);
  });
});

it('search ranks the right page first', () => {
  expect(search(pages, 'connect test database')[0].page.id).toBe('database');
  expect(search(pages, 'zebra')).toEqual([]);
});

/** Plays back a fixed list of tool calls. */
function script(calls: [string, any][]): Chat {
  let i = 0;
  return async () => {
    const [name, args] = calls[i++] ?? ['search_pages', { query: 'more' }];
    return { choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, type: 'function', index: 0, function: { name, arguments: args } }] } }] };
  };
}
const task = { id: 't', title: 'Connect to the test database', doneWhen: 'You see orders' };
const run = (calls: [string, any][]) =>
  attemptTask({ chat: script(calls), pages, task, role: 'developer', starter: SAMPLE_STARTER, maxTurns: calls.length });
const step = (quote: string, needs: any[] = []): [string, any] => ['take_step', { action: 'Do it', page_id: 'database', quote, needs }];
const open: [string, any][] = [['search_pages', { query: 'test database' }], ['read_page', { page_id: 'database' }]];

describe('newcomer rules, whatever the model says', () => {
  it('cannot use a page it has not read', async () => {
    const a = await run([step('Log in with your database account.')]);
    expect(a.steps).toHaveLength(0);
    expect(a.events[0].type).toBe('blocked');
  });
  it('cannot invent a source for something it needs', async () => {
    const a = await run([...open, step('Log in with your database account.', [{ thing: 'account', source: 'page', evidence: 'IT creates your account on day one.' }])]);
    expect(a.steps).toHaveLength(0);
  });
  it('cannot claim something outside its starter kit', async () => {
    const a = await run([...open, step('Log in with your database account.', [{ thing: 'account', source: 'starter', evidence: 'A database account' }])]);
    expect(a.steps).toHaveLength(0);
  });
  it('cannot finish while an instruction is skipped', async () => {
    const a = await run([...open, step('Install the TablePlus app from tableplus.com.'), ['finish_task', {}]]);
    expect(a.status).toBe('gave_up');
    expect(a.events.at(-1)).toMatchObject({ type: 'blocked' });
  });
  it('must search before it reports a wall', async () => {
    const wall: [string, any] = ['hit_wall', { missing: 'an account', page_id: 'database', quote: 'Log in with your database account.', question: 'Who creates it?' }];
    expect((await run([...open, wall])).status).toBe('gave_up');
    const searched: [string, any][] = [['search_pages', { query: 'database account' }], ['search_pages', { query: 'request access' }]];
    const target = database.blocks.findIndex((b) => b.text === 'Log in with your database account.');
    const earlier = database.blocks.filter((b, i) => b.instruction && i < target).map((b) => step(b.text));
    // Skipping the steps before the gap is refused.
    expect(earlier.length).toBeGreaterThan(0);
    expect((await run([...open, ...searched, wall])).status).toBe('gave_up');
    const a = await run([...open, ...earlier, ...searched, wall]);
    expect(a.status).toBe('wall');
    expect(a.wall?.searches).toEqual(['database account', 'request access']);
  });
  it('passes when every instruction is followed with evidence', async () => {
    const steps = database.blocks.filter((b) => b.instruction).map((b) => step(b.text));
    expect((await run([...open, ...steps, ['finish_task', {}]])).status).toBe('passed');
  });
  it('accepts tool arguments sent as a JSON string', async () => {
    const a = await run([['search_pages', JSON.stringify({ query: 'database' })]]);
    expect(a.events[0]).toMatchObject({ type: 'search', query: 'database' });
  });
});

describe('fixes', () => {
  const wall = { missing: 'account', pageId: 'database', pageTitle: database.title, quote: 'Log in with your database account.', question: 'How?', searches: [] };
  const source = SAMPLE_PAGES.find((s) => s.key === 'database')!.body;
  it('adds the sentence inside the right numbered item and changes nothing else', () => {
    const next = applyFix(source, database, wall.quote, 'Ask in #data-access <first> & wait.');
    const added = '<p>Ask in #data-access &lt;first&gt; &amp; wait.</p>';
    expect(next).toContain(`<li><p>Log in with your database account.</p>${added}</li>`);
    expect(next.replace(added, '')).toBe(source);
  });
  it('refuses when the line has gone', () => {
    expect(() => applyFix(source, database, 'This line was deleted.', 'x y z')).toThrow();
  });
  it("falls back to the teammate's own words if the editor keeps inventing", async () => {
    const chat = script([['add_to_page', { text: 'Ask in #it-help.' }], ['add_to_page', { text: 'Ask in #it-help.' }]]);
    expect(await draftFix(chat, database, wall, 'Ask in #data-access.')).toBe('Ask in #data-access.');
  });
});

describe('a newcomer who keeps searching', () => {
  it('is told to decide, then refused more searches', async () => {
    const { attemptTask } = await import('../src/core/newcomer');
    const { SAMPLE_PAGES } = await import('../src/core/sample');
    const { toPage } = await import('../src/core/page');
    const pages = SAMPLE_PAGES.map((p, i) => toPage(String(i + 1), p.title, p.body));
    const results: string[] = [];
    let n = 0;
    const chat = async (request: any) => {
      const last = request.messages.at(-1);
      if (last?.role === 'tool') results.push(String(last.content));
      const names = request.tools.map((t: any) => t.function.name);
      const call = names.includes('search_pages')
        ? { id: `c${n}`, type: 'function', function: { name: 'search_pages', arguments: { query: `deploy key ${n++}` } } }
        : { id: `c${n++}`, type: 'function', function: { name: 'finish_task', arguments: {} } };
      return { choices: [{ message: { role: 'assistant', content: '', tool_calls: [call] } }], usage: {} } as any;
    };
    const attempt = await attemptTask({ chat, pages, task: { id: 't', title: 'Release', doneWhen: 'released' }, role: 'dev', starter: [], emit: async () => {} } as any);
    expect(results.some((r) => r.includes('More searching will not help'))).toBe(true);
    expect(results.some((r) => r.startsWith('Search refused'))).toBe(true);
    expect(attempt.status).not.toBe('passed');
  });
});

describe('choices the newcomer can make', () => {
  it('are not accepted as walls', async () => {
    const { OWN_CHOICE: re } = await import('../src/core/newcomer');
    expect(re.test('What specific change should I make to the orders repository as my first task?')).toBe(true);
    expect(re.test('What branch name should I use?')).toBe(true);
    expect(re.test('How do I access the deploy key and use it to start the release to staging?')).toBe(false);
    expect(re.test('Where do I find the database account credentials?')).toBe(false);
  });
});
