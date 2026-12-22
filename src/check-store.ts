import { kvs } from '@forge/kvs';
import type { CheckResult, Question } from './core/checker';
import { TICKET_ID } from './core/ticket';
import type { Page } from './core/types';

export interface CheckQuestion extends Question {
  state: 'open' | 'drafting' | 'draft' | 'applied' | 'error';
  answer?: string;
  /** The line to add, once written and until edited by a person. */
  line?: string;
  addedTo?: 'ticket' | 'page';
  error?: string;
}

export interface Round { number: number; status: string; questions: Pick<CheckQuestion, 'question' | 'line' | 'addedTo' | 'state'>[] }

export interface TicketCheck extends Omit<CheckResult, 'status' | 'questions'> {
  issueId: string;
  issueKey: string;
  owner: string;
  space?: { id: string; name: string };
  /** Pages the person who started the check could see. The newcomer never reads beyond these. */
  pageIds: string[];
  ticket: Page;
  fingerprint: string;
  notify: boolean;
  /** Only the account ID. Names are looked up when they are shown, never stored. */
  reporterId?: string;
  round: number;
  status: CheckResult['status'] | 'queued' | 'running' | 'error';
  questions: CheckQuestion[];
  history: Round[];
  startedAt: string;
  /** When the last answers were sent to be written up. */
  answeredAt?: string;
  finishedAt?: string;
  error?: string;
}

const DAYS = { ttl: { unit: 'DAYS' as const, value: 90 } };
/** Writing up answers takes seconds. If it stopped halfway, the answers can be sent again. */
export function unstick(check: TicketCheck, now = Date.now()): TicketCheck {
  if (check.answeredAt && now - Date.parse(check.answeredAt) < 3 * 60_000) return check;
  return { ...check, questions: check.questions.map((q) => (q.state === 'drafting' ? { ...q, state: 'error', error: 'Writing this up stopped halfway. Try again.' } : q)) };
}

export async function getCheck(issueId: string): Promise<TicketCheck | undefined> {
  const check = (await kvs.get(`check:${issueId}`)) as TicketCheck | undefined;
  return check && unstick(check);
}
export const saveCheck = (check: TicketCheck) => kvs.set(`check:${check.issueId}`, check, DAYS);

/** The space a person last used for tickets of this project. An empty string means no pages. */
export const getSpaceChoice = (accountId: string, projectId: string) => kvs.get(`ticket-space:${accountId}:${projectId}`) as Promise<string | undefined>;
export const setSpaceChoice = (accountId: string, projectId: string, spaceId: string) => kvs.set(`ticket-space:${accountId}:${projectId}`, spaceId);

/** A background job is cut off after ten minutes, so anything older has stopped. */
export const isBusy = (check: TicketCheck, now = Date.now()) =>
  (check.status === 'queued' || check.status === 'running') && now - Date.parse(check.startedAt) < 11 * 60_000;

/** Quotes from pages are only for the person whose rights were used to read them. */
export function visibleTo(check: TicketCheck, accountId: string) {
  const { ticket: _ticket, pageIds, ...rest } = check;
  const mine = check.owner === accountId;
  const hide = <T extends { pageId: string; quote: string }>(e: T): T => (mine || e.pageId === TICKET_ID ? e : { ...e, quote: '' });
  return {
    ...rest, mine, pageCount: pageIds.length,
    steps: check.steps.map(hide), facts: check.facts.map(hide), questions: check.questions.map(hide),
    events: mine ? check.events : [],
  };
}
