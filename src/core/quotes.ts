import type { Block, Page } from './types.ts';

/** Ignores only typography: case, spacing, curly quotes, dashes and backticks. Words must match exactly. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Finds the block that contains the quote. A fragment too short to be evidence is refused. */
export function findQuote(page: Page, quote: string): Block | undefined {
  // Agents see list markers that are not part of the sentence.
  const wanted = normalize(quote).replace(/^["'\s]+|["'\s]+$/g, '').replace(/^(\d+\.|-)\s+/, '');
  if (!wanted) return undefined;
  const long = wanted.split(' ').length >= 3 || wanted.length >= 16;
  return page.blocks.find((b) => {
    const text = normalize(b.text);
    return long ? text.includes(wanted) : text === wanted;
  });
}

const SPECIFIC = /`[^`]+`|https?:\/\/[^\s)>,]+|[\w.+-]+@[\w-]+\.[\w.]+|(?<![\w&])[#@][a-z][\w-]*/gi;

/** Names, channels, links and commands in `text` that appear in none of the sources: likely invented. */
export function inventedSpecifics(text: string, sources: string[]): string[] {
  const known = normalize(sources.join('\n'));
  const found = text.match(SPECIFIC) ?? [];
  return [...new Set(found.map((s) => s.replace(/`/g, '').replace(/[.,;:]+$/, '')))].filter(
    (s) => s && !known.includes(normalize(s)),
  );
}
