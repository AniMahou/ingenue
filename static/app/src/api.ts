import type { Run, StoredAttempt } from '../../../src/store.ts';

export type { Run, StoredAttempt };
export interface Snapshot { run: Run; attempts: StoredAttempt[] }
export interface Space { id: string; key: string; name: string }
export interface PageOption { id: string; title: string; parentId?: string | null }
export interface Home { latest: string | null; snapshot: Snapshot | null; hasRecording: boolean; defaults: { role: string; starter: string[] } }

type Reply = { ok: true; data: any } | { ok: false; error: string };

/** Outside Confluence, during development only, a mock answers instead of Forge. */
export const DEV = import.meta.env.DEV && window.self === window.top;
/** The bridge throws as soon as it loads outside Confluence, so it loads on demand. */
const bridge = () => import('@forge/bridge');

export async function call<T = void>(key: string, payload: Record<string, unknown> = {}): Promise<T> {
  const reply = (DEV ? await (await import('./dev-mock.ts')).mock(key, payload) : await (await bridge()).invoke(key, payload)) as Reply;
  if (!reply.ok) throw new Error(reply.error);
  return reply.data as T;
}

export function openPage(pageId: string) {
  if (!DEV) void bridge().then(({ router }) => router.open(`/wiki/pages/viewpage.action?pageId=${encodeURIComponent(pageId)}`));
}

/** Which of the two screens to show: the ticket panel in Jira, or the page tester in Confluence. */
export async function inTicket(): Promise<boolean> {
  if (DEV) return new URLSearchParams(location.search).has('ticket');
  const { view } = await bridge();
  return (await view.getContext()).extension?.type === 'jira:issuePanel';
}

/** Calls back when somebody edits or comments on the ticket. Returns a way to stop. */
export function onTicketChanged(listener: () => void): () => void {
  if (DEV) return () => {};
  const subscription = bridge().then(({ events }) => events.on('JIRA_ISSUE_CHANGED', listener));
  return () => void subscription.then((s) => s.unsubscribe()).catch(() => {});
}

export const enableTheme = () => (DEV ? Promise.resolve() : bridge().then(({ view }) => view.theme.enable()));
