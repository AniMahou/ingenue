import { normalize } from './quotes';
import type { Block, Page } from './types';

/** The part of the Atlassian Document Format that Ingénue reads and writes. */
export interface AdfNode { type: string; text?: string; attrs?: any; content?: AdfNode[]; version?: number; marks?: unknown[] }

export const TICKET_ID = 'ticket';
export const ADDED_HEADING = 'Details added by the team';

const BLOCKS: Record<string, Block['kind']> = {
  heading: 'heading', paragraph: 'text', codeBlock: 'code', taskItem: 'item', decisionItem: 'item',
};

function inline(node: AdfNode): string {
  switch (node.type) {
    case 'text': return node.text ?? '';
    case 'hardBreak': return ' ';
    case 'mention': case 'emoji': case 'status': return String(node.attrs?.text ?? node.attrs?.shortName ?? '');
    case 'inlineCard': return String(node.attrs?.url ?? '');
    case 'date': return node.attrs?.timestamp ? new Date(Number(node.attrs.timestamp)).toISOString().slice(0, 10) : '';
    default: return (node.content ?? []).map(inline).join('');
  }
}

/** Turns a Jira description or comment into the same readable blocks a Confluence page has. */
export function parseAdf(doc: AdfNode | null | undefined): Block[] {
  const blocks: Block[] = [];
  const add = (kind: Block['kind'], text: string, instruction = false) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean) blocks.push({ kind, text: clean, instruction, insertAt: -1 });
  };
  const walk = (node: AdfNode, item: 'none' | 'first' | 'rest') => {
    const kind = BLOCKS[node.type];
    if (kind) {
      const listed = item !== 'none' || kind === 'item';
      add(listed && kind === 'text' ? 'item' : kind, inline(node), item === 'first' || kind === 'item');
      return;
    }
    // A picture may hold the missing detail. Say that it is there instead of hiding it.
    if (node.type === 'media') { add('text', '[A picture or file is attached here. You cannot open it.]'); return; }
    if (node.type === 'blockCard' || node.type === 'embedCard') { add('text', String(node.attrs?.url ?? '')); return; }
    if (node.type === 'listItem') {
      (node.content ?? []).forEach((child, i) => walk(child, i === 0 ? 'first' : 'rest'));
      return;
    }
    const nested = node.type === 'bulletList' || node.type === 'orderedList' ? 'none' : item;
    for (const child of node.content ?? []) walk(child, nested);
  };
  if (doc) walk(doc, 'none');
  return blocks;
}

export interface TicketSource { key: string; summary: string; description?: AdfNode | null; comments?: { author: string; body: AdfNode }[] }

export function toTicket({ key, summary, description, comments = [] }: TicketSource): Page {
  const blocks: Block[] = [{ kind: 'text', text: summary.replace(/\s+/g, ' ').trim(), instruction: false, insertAt: -1 }, ...parseAdf(description)];
  const said = comments.flatMap((c) => parseAdf(c.body).map((b): Block => ({ ...b, kind: 'text', instruction: false, text: `${c.author}: ${b.text}` })));
  if (said.length) blocks.push({ kind: 'heading', text: 'Comments', instruction: false, insertAt: -1 }, ...said);
  return { id: TICKET_ID, title: `${key}: ${summary}`, blocks };
}

/** Sentences in the paragraphs of the description. Some ask for work and some are only background. */
export function prose(ticket: Page): string[] {
  const end = ticket.blocks.findIndex((b) => b.kind === 'heading' && b.text === 'Comments');
  return ticket.blocks.slice(1, end < 0 ? undefined : end)
    .filter((b) => b.kind === 'text' && !b.instruction && !b.text.startsWith('['))
    .flatMap((b) => b.text.split(/(?<=[.!?])\s+(?=["“(]?\p{Lu})/u));
}

/** Changes whenever the words of the ticket change, so an old result is never shown as current. */
export function fingerprint(ticket: Page): string {
  let hash = 5381;
  for (const char of normalize(ticket.blocks.map((b) => b.text).join('\n'))) hash = ((hash * 33) ^ char.codePointAt(0)!) >>> 0;
  return hash.toString(36);
}

const paragraph = (text: string): AdfNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });

/** Adds approved lines to the end of a description. Everything already there stays as it is. */
export function addToDescription(description: AdfNode | null | undefined, lines: string[]): AdfNode {
  const items = lines.map((l) => l.trim()).filter(Boolean).map((l): AdfNode => ({ type: 'listItem', content: [paragraph(l)] }));
  const doc: AdfNode = description ? structuredClone(description) : { type: 'doc', version: 1, content: [] };
  const content = (doc.content ??= []);
  const at = content.findIndex((n) => n.type === 'heading' && inline(n).trim() === ADDED_HEADING);
  const list = at >= 0 ? content[at + 1] : undefined;
  if (list?.type === 'bulletList') (list.content ??= []).push(...items);
  else content.push({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: ADDED_HEADING }] }, { type: 'bulletList', content: items });
  return doc;
}

const KEY_SHAPES = /AKIA[0-9A-Z]{16}|gh[pousr]_\w{20,}|sk-[\w-]{20,}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY/;
const SAID_OUTRIGHT = /\b(?:password|passcode|passphrase|secret|api[ _-]?key|token)\b\s*(?:is\s*[:=]?|[:=])\s*["'`]?(\S+)/gi;
const ORDINARY = /^(?:in|at|on|under|from|with|kept|stored|saved|shared|sent|available|not|the|a|an|your|our|my|same|required|optional|needed|found|managed|created|generated|provided|given|set|rotated|only|never|always|also|https?:\S*)[.,;]?$/i;

/** True when an answer seems to contain a password or key. Tickets and pages are read by many people. */
export function looksSecret(text: string): boolean {
  if (KEY_SHAPES.test(text)) return true;
  return [...text.matchAll(SAID_OUTRIGHT)].some((m) => !ORDINARY.test(m[1]));
}
