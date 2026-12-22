import { ConfluenceError, getRawPage, listPages, listSpaces, updatePage } from './confluence';
import { getCheck, getSpaceChoice, isBusy, saveCheck, setSpaceChoice, visibleTo } from './check-store';
import type { CheckQuestion, TicketCheck } from './check-store';
import { toPage } from './core/page';
import { terms } from './core/search';
import { TICKET_ID, addToDescription, fingerprint, looksSecret } from './core/ticket';
import { applyFix } from './core/writers';
import { JiraError, getTicket, updateDescription } from './jira';
import type { Ticket } from './jira';
import { enqueue } from './worker';

const MAX_PAGES = 60;
const SECRET = 'That looks like a password or key. Everyone who can open this will see it. Say who to ask for it, or where it is kept.';

type Define = (key: string, run: (payload: any, accountId: string, context: any) => Promise<unknown>) => void;

/** The ticket comes from where the panel is shown, never from the payload, and is read as the person looking. */
async function openTicket(context: any): Promise<Ticket> {
  const id = context.extension?.issue?.id ?? context.extension?.issue?.key;
  if (!id) throw new Error('Open Ingénue from a Jira ticket.');
  try {
    return await getTicket(String(id));
  } catch (error) {
    if (error instanceof JiraError && (error.status === 404 || error.status === 403)) throw new Error('You cannot open this ticket.');
    throw error;
  }
}

/** Pages whose titles share words with the ticket come first, in case the space has too many to read. */
export function choosePages(pages: { id: string; title: string }[], ticketText: string): string[] {
  const words = new Set(terms(ticketText));
  const score = (title: string) => terms(title).filter((w) => words.has(w)).length;
  return pages.map((p) => ({ id: p.id, n: score(p.title) })).sort((a, b) => b.n - a.n).slice(0, MAX_PAGES).map((p) => p.id);
}

async function begin(ticket: Ticket, accountId: string, spaceId: string, notify: boolean, previous?: TicketCheck) {
  let space: TicketCheck['space'];
  let pageIds: string[] = [];
  if (spaceId) {
    const found = (await listSpaces()).find((s) => s.id === spaceId);
    if (!found) throw new Error('You cannot open that Confluence space. Pick another one.');
    space = { id: found.id, name: found.name };
    pageIds = choosePages(await listPages(spaceId), ticket.page.blocks.map((b) => b.text).join(' '));
  }
  const history = previous
    ? [...previous.history, {
        number: previous.round, status: previous.status,
        questions: previous.questions.map(({ question, line, addedTo, state }) => ({ question, line, addedTo, state })),
      }].slice(-8)
    : [];
  const check: TicketCheck = {
    issueId: ticket.id, issueKey: ticket.key, owner: accountId, space, pageIds,
    ticket: ticket.page, fingerprint: fingerprint(ticket.page), notify, reporterId: ticket.reporter?.id,
    round: (previous?.round ?? 0) + 1, status: 'queued',
    steps: [], facts: [], questions: [], events: [], usage: { input: 0, output: 0, calls: 0 },
    history, startedAt: new Date().toISOString(),
  };
  await saveCheck(check);
  await setSpaceChoice(accountId, ticket.projectId, spaceId);
  try {
    await enqueue([{ kind: 'check', issueId: ticket.id, round: check.round }]);
  } catch (error) {
    await saveCheck({ ...check, status: 'error', error: (error as Error).message });
    throw error;
  }
}

async function waiting(issueId: string): Promise<TicketCheck> {
  const check = await getCheck(issueId);
  if (!check) throw new Error('This ticket has not been checked yet.');
  if (isBusy(check)) throw new Error('A newcomer is still reading this ticket.');
  if (check.questions.some((q) => q.state === 'drafting')) throw new Error('Your last answers are still being written up.');
  return check;
}

async function publishToPage(question: CheckQuestion, line: string) {
  try {
    const raw = await getRawPage('user', question.pageId);
    const storage = raw.body.storage.value;
    await updatePage(raw, applyFix(storage, toPage(raw.id, raw.title, storage), question.quote, line), 'Ingénue: added a missing detail');
  } catch (error) {
    if (error instanceof ConfluenceError && error.status === 409) throw new Error('Someone edited the page just now. Try again.');
    if (error instanceof ConfluenceError && (error.status === 403 || error.status === 404)) throw new Error(`You cannot edit "${question.pageTitle}". Add the line to the ticket instead.`);
    throw error;
  }
}

export function defineTickets(define: Define) {
  define('ticket', async (_payload, accountId, context) => {
    const ticket = await openTicket(context);
    const [check, choice] = await Promise.all([getCheck(ticket.id), getSpaceChoice(accountId, ticket.projectId)]);
    return {
      key: ticket.key, projectKey: ticket.projectKey, projectName: ticket.projectName, reporter: ticket.reporter?.name,
      spaceId: choice ?? null,
      check: check ? { ...visibleTo(check, accountId), busy: isBusy(check), changed: check.fingerprint !== fingerprint(ticket.page) } : null,
    };
  });

  define('ticket-check', async ({ spaceId, notify }, accountId, context) => {
    const ticket = await openTicket(context);
    const previous = await getCheck(ticket.id);
    if (previous && isBusy(previous)) throw new Error('A newcomer is already reading this ticket.');
    await begin(ticket, accountId, String(spaceId ?? ''), notify === true, previous);
  });

  /** Turns answers into lines. Nothing is written to the ticket yet. */
  define('ticket-answer', async ({ answers }, _accountId, context) => {
    const ticket = await openTicket(context);
    const check = await waiting(ticket.id);
    const given = new Map(Object.entries(answers ?? {}).map(([id, text]) => [id, String(text ?? '').trim().slice(0, 2000)]));
    if ([...given.values()].some(looksSecret)) throw new Error(SECRET);
    const questions = check.questions.map((q): CheckQuestion =>
      given.get(q.id) && q.state !== 'applied' ? { ...q, answer: given.get(q.id), line: undefined, error: undefined, state: 'drafting' } : q);
    if (!questions.some((q) => q.state === 'drafting')) throw new Error('Write an answer first.');
    await saveCheck({ ...check, questions, answeredAt: new Date().toISOString() });
    try {
      await enqueue([{ kind: 'lines', issueId: check.issueId, round: check.round }]);
    } catch (error) {
      await saveCheck(check);
      throw error;
    }
  });

  /** Adds approved lines as the person who approved them, then sends someone who never saw the questions. */
  define('ticket-approve', async ({ lines }, accountId, context) => {
    const ticket = await openTicket(context);
    const check = await waiting(ticket.id);
    const wanted = (Array.isArray(lines) ? lines : []).flatMap((l: any) => {
      const question = check.questions.find((q) => q.id === l?.id && q.state === 'draft');
      const line = String(l?.line ?? '').trim().slice(0, 1000);
      return question && line ? [{ question, line, target: l.target === 'page' && question.pageId !== TICKET_ID ? 'page' as const : 'ticket' as const }] : [];
    });
    if (!wanted.length) throw new Error('There is no line to add.');
    if (wanted.some((w) => looksSecret(w.line))) throw new Error(SECRET);
    const applied = async (done: typeof wanted) => {
      for (const { question, line, target } of done) Object.assign(question, { line, addedTo: target, state: 'applied' });
      await saveCheck(check);
    };
    // Each write is recorded at once, so a failure halfway never adds the same line twice.
    for (const item of wanted.filter((w) => w.target === 'page')) {
      await publishToPage(item.question, item.line);
      await applied([item]);
    }
    const toTicket = wanted.filter((w) => w.target === 'ticket');
    if (toTicket.length) {
      try {
        await updateDescription(ticket.id, addToDescription(ticket.description, toTicket.map((w) => w.line)));
      } catch (error) {
        if (error instanceof JiraError && (error.status === 403 || error.status === 404 || error.status === 400)) throw new Error('Jira did not let you edit this ticket\'s description.');
        throw error;
      }
      await applied(toTicket);
    }
    await begin(await openTicket(context), accountId, check.space?.id ?? '', check.notify, check);
  });
}
