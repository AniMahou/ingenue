import api, { route } from '@forge/api';
import type { Route } from '@forge/api';
import { toTicket } from './core/ticket';
import type { AdfNode } from './core/ticket';
import type { Page } from './core/types';

export class JiraError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function call(actor: 'user' | 'app', path: Route, method = 'GET', body?: unknown): Promise<any> {
  const client = actor === 'user' ? api.asUser() : api.asApp();
  const response = await client.requestJira(path, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    console.error(`Jira ${method} failed with ${response.status}: ${(await response.text()).slice(0, 300)}`);
    throw new JiraError(response.status, `Jira refused the request (${response.status}).`);
  }
  return response.status === 204 ? undefined : response.json();
}

export interface Ticket { id: string; key: string; projectId: string; projectKey: string; projectName: string; reporter?: { id: string; name: string }; description: AdfNode | null; page: Page }

/** Read as the person looking at the ticket, so Jira decides whether they may see it. */
export async function getTicket(id: string): Promise<Ticket> {
  const { key, id: issueId, fields } = await call('user', route`/rest/api/3/issue/${id}?fields=summary,description,reporter,project,comment`);
  // Comments by apps, Ingénue's own included, would tell the next newcomer what the last one asked.
  const comments = (fields.comment?.comments ?? [])
    .filter((c: any) => c.author?.accountType !== 'app')
    .slice(-20)
    // The ticket text is stored with the check, so it carries no names of the people who commented.
    .map((c: any) => ({ author: 'Comment', body: c.body }));
  return {
    id: String(issueId), key,
    projectId: String(fields.project.id), projectKey: String(fields.project.key), projectName: String(fields.project.name),
    ...(fields.reporter ? { reporter: { id: String(fields.reporter.accountId), name: String(fields.reporter.displayName) } } : {}),
    description: fields.description ?? null,
    page: toTicket({ key, summary: String(fields.summary ?? ''), description: fields.description, comments }),
  };
}

export const updateDescription = (id: string, description: AdfNode) =>
  call('user', route`/rest/api/3/issue/${id}`, 'PUT', { fields: { description } });

/** Tells the person who wrote the ticket. They answer in the panel, so the answer reaches the ticket itself. */
export async function postTicketQuestions(id: string, name: string, questions: string[], reporterId?: string) {
  const p = (...content: AdfNode[]): AdfNode => ({ type: 'paragraph', content });
  const t = (text: string): AdfNode => ({ type: 'text', text });
  const content: AdfNode[] = [
    p(...(reporterId ? [{ type: 'mention', attrs: { id: reporterId } }, t(' ')] : []),
      t(`${name}, an AI newcomer, could not start this ticket without ${questions.length === 1 ? 'an answer' : 'these answers'}:`)),
    { type: 'bulletList', content: questions.map((q) => ({ type: 'listItem', content: [p(t(q))] })) },
    p(t('Answer in the Ingénue panel on this ticket. Please do not share passwords or keys here.')),
  ];
  await call('app', route`/rest/api/3/issue/${id}/comment`, 'POST', { body: { type: 'doc', version: 1, content } });
}
