import type { Page } from './types.ts';

const STOP = new Set('a an and are as at be by do for from how i in is it me my of on or our the this to up use we what when where which who with you your'.split(' '));

export function terms(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((w) => !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w));
}

export interface Hit { page: Page; score: number; snippet: string }

/** BM25 over the pages in scope. Runs in the app, so a page edited a second ago is already searchable. */
export function search(pages: Page[], query: string, limit = 4): Hit[] {
  const wanted = [...new Set(terms(query))];
  const docs = pages.map((page) => {
    const words = [...terms(page.title), ...terms(page.title), ...page.blocks.flatMap((b) => terms(b.text))];
    return { page, words };
  });
  const average = docs.reduce((n, d) => n + d.words.length, 0) / (docs.length || 1);
  const hits = docs.map(({ page, words }) => {
    let score = 0;
    for (const term of wanted) {
      const count = words.filter((w) => w === term).length;
      if (!count) continue;
      const having = docs.filter((d) => d.words.includes(term)).length;
      const idf = Math.log(1 + (docs.length - having + 0.5) / (having + 0.5));
      score += (idf * count * 2.2) / (count + 1.2 * (0.25 + (0.75 * words.length) / average));
    }
    const best = page.blocks
      .map((b) => ({ text: b.text, n: terms(b.text).filter((w) => wanted.includes(w)).length }))
      .sort((a, b) => b.n - a.n)[0];
    return { page, score, snippet: best?.text.slice(0, 160) ?? '' };
  });
  return hits.filter((h) => h.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}
