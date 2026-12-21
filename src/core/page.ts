import type { Block, Page } from './types.ts';

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘',
  ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', rarr: '→', middot: '·',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const BLOCK_KIND: Record<string, Block['kind']> = {
  h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
  p: 'text', blockquote: 'text', pre: 'code', li: 'item', td: 'cell', th: 'cell', 'ac:plain-text-body': 'code',
};
const VOID_TAGS = new Set(['br', 'hr', 'img', 'col']);

interface Open {
  tag: string;
  block?: Block;
  /** For list items: whether the list is numbered and whether its first line was already claimed. */
  numbered?: boolean;
  claimed?: boolean;
  /** Code blocks inside a macro move their insertion point past the macro. */
  codeBlocks?: Block[];
}

/** Turns a Confluence storage body into readable blocks, remembering where text can be inserted. */
export function parseStorage(storage: string): Block[] {
  const blocks: Block[] = [];
  const stack: Open[] = [];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g;

  const addText = (text: string) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const open = stack[i];
      if (open.tag === 'ac:parameter') return;
      if (!open.block) continue;
      if (text.trim() && !open.block.text.trim()) {
        const item = [...stack].reverse().find((o) => o.tag === 'li');
        if (item?.numbered && !item.claimed) {
          item.claimed = true;
          open.block.instruction = true;
        }
      }
      open.block.text += text;
      return;
    }
  };

  let match: RegExpExecArray | null;
  while ((match = token.exec(storage))) {
    const [whole, cdata, closing, rawTag, attributes, text] = match;
    if (cdata !== undefined) { addText(cdata); continue; }
    if (text !== undefined) { addText(decodeEntities(text)); continue; }
    if (!rawTag) continue;
    const tag = rawTag.toLowerCase();
    if (closing) {
      let at = stack.length - 1;
      while (at >= 0 && stack[at].tag !== tag) at--;
      if (at < 0) continue;
      const open = stack[at];
      stack.length = at;
      const end = match.index + whole.length;
      if (open.block) {
        const inside = tag === 'li' || tag === 'td' || tag === 'th';
        open.block.insertAt = inside ? match.index : end;
        if (open.block.kind === 'code') {
          const macro = [...stack].reverse().find((o) => o.tag === 'ac:structured-macro');
          if (macro) (macro.codeBlocks ??= []).push(open.block);
        }
      }
      for (const code of open.codeBlocks ?? []) code.insertAt = end;
      continue;
    }
    if (tag === 'br') { addText(' '); continue; }
    if (VOID_TAGS.has(tag) || /\/\s*$/.test(attributes)) continue;
    const open: Open = { tag };
    if (tag === 'li') {
      const list = [...stack].reverse().find((o) => o.tag === 'ol' || o.tag === 'ul');
      open.numbered = list?.tag === 'ol';
    }
    const kind = BLOCK_KIND[tag];
    if (kind) {
      const inItem = kind === 'text' && stack.some((o) => o.tag === 'li');
      open.block = { kind: inItem ? 'item' : kind, text: '', instruction: false, insertAt: storage.length };
      blocks.push(open.block);
    }
    stack.push(open);
  }
  for (const block of blocks) block.text = block.text.replace(/\s+/g, ' ').trim();
  return blocks.filter((b) => b.text);
}

export function toPage(id: string, title: string, storage: string): Page {
  return { id, title, blocks: parseStorage(storage) };
}

/** What an agent sees when it opens a page. */
export function renderPage(page: Page): string {
  let n = 0;
  const lines = page.blocks.map((b) => {
    if (b.kind === 'heading') { n = 0; return `\n## ${b.text}`; }
    if (b.instruction) return `${++n}. ${b.text}`;
    if (b.kind === 'item') return `- ${b.text}`;
    return b.text;
  });
  return `# ${page.title}\n${lines.join('\n')}`;
}
