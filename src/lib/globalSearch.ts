import { fetchStaticJson } from '@/hooks/useCachedData';

/**
 * Global search (command palette) matching.
 *
 * The index is a static, bundled-first file (public/data/search-index.json,
 * built by tools/build-search-index.mjs from the season snapshots) that is
 * only fetched the first time the palette opens, so it costs nothing on
 * initial load. Matching is hand-rolled — no search library — and supports
 * driver codes (VER), typo tolerance, a year in the query ("Monaco 2023")
 * and Persian aliases baked into the index keywords (ورشتپن, موناکو).
 */

export type SearchKind = 'section' | 'driver' | 'team' | 'race' | 'circuit';

export interface SearchEntry {
  /** Title */
  t: string;
  /** Subtitle */
  s: string;
  k: SearchKind;
  /** Route path (may include ?season= / ?tab= / ?circuit=) */
  p: string;
  /** Keywords, including Persian aliases */
  w: string;
}

interface SearchIndexFile {
  entries: SearchEntry[];
}

export const SEARCH_INDEX_PATH = '/data/search-index.json';

export async function loadSearchIndex(): Promise<SearchEntry[]> {
  const data = await fetchStaticJson<SearchIndexFile>(SEARCH_INDEX_PATH);
  return Array.isArray(data?.entries) ? data.entries : [];
}

/**
 * Normalizes for matching: lowercase, strip Latin diacritics, fold Arabic
 * ي/ك to Persian ی/ک, drop ZWNJ and punctuation so "مک‌لارن", "مکلارن" and
 * "McLaren" style variants line up.
 */
export function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/‌/g, '')
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const rows = a.length + 1;
  const cols = b.length + 1;
  let prev = Array.from({ length: cols }, (_, j) => j);
  for (let i = 1; i < rows; i++) {
    const curr = [i];
    for (let j = 1; j < cols; j++) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = curr;
  }
  return prev[cols - 1];
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return i === needle.length;
}

/** Score one query token against one entry's normalized fields; 0 = no match. */
function tokenScore(
  token: string,
  title: string,
  titleWords: string[],
  words: string[],
  keywords: string,
): number {
  if (title === token) return 100;
  if (titleWords.some((word) => word === token)) return 90;
  if (title.startsWith(token)) return 80;
  if (titleWords.some((word) => word.startsWith(token))) return 70;
  if (words.some((word) => word === token)) return 60;
  if (words.some((word) => word.startsWith(token))) return 55;
  if (keywords.includes(token)) return 50;
  // Typo tolerance: one edit for short tokens, two for longer ones.
  // A typo against the title beats a typo against a keyword, so "monco"
  // lands on Monaco the race, not Leclerc (nationality keyword).
  if (token.length >= 4) {
    const maxDistance = token.length >= 7 ? 2 : 1;
    const near = (word: string) => Math.abs(word.length - token.length) <= maxDistance
      && editDistance(token, word) <= maxDistance;
    if (titleWords.some(near)) return 45;
    if (words.some(near)) return 35;
  }
  if (token.length >= 3 && isSubsequence(token, title.replace(/ /g, ''))) return 25;
  return 0;
}

const KIND_BOOST: Record<SearchKind, number> = {
  driver: 6,
  team: 6,
  section: 5,
  circuit: 3,
  race: 0,
};

export interface SearchResult {
  entry: SearchEntry;
  score: number;
}

/**
 * Searches the index. Every query token must match (AND semantics); a
 * 4-digit year token additionally requires the entry to carry that year,
 * so "Monaco 2023" lands on the 2023 race instead of every Monaco.
 * An exact driver-code query (VER) ranks that driver first.
 */
export function searchEntries(entries: SearchEntry[], query: string, limit = 30): SearchResult[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  const tokens = normalized.split(' ');
  const yearTokens = tokens.filter((token) => /^(19|20)\d{2}$/.test(token));
  const textTokens = tokens.filter((token) => !yearTokens.includes(token));

  const results: SearchResult[] = [];
  for (const entry of entries) {
    const title = normalizeSearchText(entry.t);
    const keywords = normalizeSearchText(`${entry.t} ${entry.s} ${entry.w}`);
    const words = keywords.split(' ');

    if (yearTokens.some((year) => !words.includes(year))) continue;

    let score = KIND_BOOST[entry.k] ?? 0;
    let matched = true;
    const titleWords = title.split(' ');
    for (const token of textTokens) {
      const value = tokenScore(token, title, titleWords, words, keywords);
      if (value === 0) {
        matched = false;
        break;
      }
      score += value;
    }
    if (!matched) continue;
    if (yearTokens.length) score += 30;
    // Exact code (VER, HAM, ...) beats everything else.
    if (entry.k === 'driver' && textTokens.length === 1
      && normalizeSearchText(entry.s.split('·')[0] ?? '') === textTokens[0]) {
      score += 200;
    }
    results.push({ entry, score });
  }
  return results
    .sort((a, b) => b.score - a.score || a.entry.t.localeCompare(b.entry.t))
    .slice(0, limit);
}
