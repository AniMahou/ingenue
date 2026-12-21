import api, { route } from '@forge/api';
import type { Route } from '@forge/api';
import { escapeHtml, toPage } from './core/page.ts';
import type { Page } from './core/types.ts';

/** `user` acts with the rights of whoever is clicking. `app` is only for background work. */
export type Actor = 'user' | 'app';

export class ConfluenceError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(actor: Actor, path: Route, method = 'GET', body?: unknown): Promise<T> {
  const client = actor === 'user' ? api.asUser() : api.asApp();
  const response = await client.requestConfluence(path, {
    method,
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    console.error(`Confluence ${method} failed with ${response.status}: ${detail}`);
    throw new ConfluenceError(response.status, `Confluence refused the request (${response.status}).`);
  }
  return (await response.json()) as T;
}

export interface SpaceInfo { id: string; key: string; name: string }
export interface PageInfo { id: string; title: string; parentId?: string | null }
export interface RawPage { id: string; title: string; spaceId: string; version: { number: number }; body: { storage: { value: string } } }

export async function listSpaces(): Promise<SpaceInfo[]> {
  const { results } = await call<{ results: SpaceInfo[] }>('user', route`/wiki/api/v2/spaces?limit=100&status=current`);
  return results.map(({ id, key, name }) => ({ id: String(id), key, name }));
}

/** Pages of a space the current user may see. */
export async function listPages(spaceId: string): Promise<PageInfo[]> {
  const { results } = await call<{ results: PageInfo[] }>(
    'user', route`/wiki/api/v2/spaces/${spaceId}/pages?limit=250&status=current`,
  );
  return results.map(({ id, title, parentId }) => ({ id: String(id), title, parentId: parentId ? String(parentId) : null }));
}

export const getRawPage = (actor: Actor, id: string) =>
  call<RawPage>(actor, route`/wiki/api/v2/pages/${id}?body-format=storage`);

export async function loadPages(ids: string[]): Promise<Page[]> {
  const pages: Page[] = [];
  for (let i = 0; i < ids.length; i += 8) {
    const batch = await Promise.all(
      ids.slice(i, i + 8).map((id) => getRawPage('app', id).catch(() => undefined)),
    );
    for (const raw of batch) if (raw) pages.push(toPage(String(raw.id), raw.title, raw.body.storage.value));
  }
  return pages;
}

export const updatePage = (raw: RawPage, storage: string, message: string) =>
  call<RawPage>('user', route`/wiki/api/v2/pages/${raw.id}`, 'PUT', {
    id: raw.id, status: 'current', title: raw.title,
    body: { representation: 'storage', value: storage },
    version: { number: raw.version.number + 1, message },
  });

export const createPage = (spaceId: string, title: string, storage: string, parentId?: string) =>
  call<RawPage>('user', route`/wiki/api/v2/pages`, 'POST', {
    spaceId, status: 'current', title, ...(parentId ? { parentId } : {}),
    body: { representation: 'storage', value: storage },
  });

/** Asks on the exact line if Confluence can anchor it there, otherwise at the foot of the page. */
export async function postQuestion(pageId: string, line: string, question: string): Promise<string> {
  const value = `<p><strong>First Day got stuck here.</strong> ${escapeHtml(question)}</p><p>Reply to this comment and a new newcomer will try again.</p>`;
  const body = { representation: 'storage', value };
  try {
    const comment = await call<{ id: string }>('app', route`/wiki/api/v2/inline-comments`, 'POST', {
      pageId, body,
      inlineCommentProperties: { textSelection: line, textSelectionMatchCount: 1, textSelectionMatchIndex: 0 },
    });
    return String(comment.id);
  } catch {
    const comment = await call<{ id: string }>('app', route`/wiki/api/v2/footer-comments`, 'POST', { pageId, body });
    return String(comment.id);
  }
}

interface RawComment { id: string; parentCommentId?: string; body?: { storage?: { value: string } } }

export async function getReply(id: string): Promise<{ parentId: string; text: string } | undefined> {
  for (const path of [
    route`/wiki/api/v2/inline-comments/${id}?body-format=storage`,
    route`/wiki/api/v2/footer-comments/${id}?body-format=storage`,
  ]) {
    try {
      const comment = await call<RawComment>('app', path);
      if (!comment.parentCommentId) return undefined;
      const text = toPage('', '', comment.body?.storage?.value ?? '').blocks.map((b) => b.text).join(' ');
      return { parentId: String(comment.parentCommentId), text };
    } catch (error) {
      if (!(error instanceof ConfluenceError) || error.status !== 404) throw error;
    }
  }
  return undefined;
}
