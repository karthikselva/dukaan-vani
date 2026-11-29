/**
 * Fuzzy product matching for spoken requests ("2 packets of nandini milk",
 * "doodh", "parle g biscuit"). Pure functions; no database access.
 */

export interface Matchable {
  name: string;
  brand?: string;
  variant?: string;
  category?: string;
  aliases?: string[];
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'and', 'some', 'please', 'want', 'need', 'give', 'me', 'i', 'to', 'for',
  'packet', 'packets', 'pack', 'packs', 'pouch', 'bottle', 'bottles', 'piece', 'pieces', 'pcs',
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'do', 'you', 'have',
]);

/** Pack-size words: they narrow a match but can't make one ("250 g" must not match "Parle-G"). */
const UNITS = new Set(['g', 'gm', 'gram', 'kg', 'kilo', 'ml', 'l', 'ltr', 'litre', 'liter', 'pc', 'dozen', 'mola']);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    // "500ml" -> "500 ml", "1kg" -> "1 kg"
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t));
}

function editDistanceAtMostOne(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function tokenMatches(q: string, h: string) {
  if (q === h) return true;
  if (q.length >= 3 && h.startsWith(q)) return true;
  if (q.length >= 4 && h.length >= 4 && editDistanceAtMostOne(q, h)) return true;
  return false;
}

/** 0..1: share of the meaningful query words found in the product's name, brand, size or aliases (not category: "milk" must not match curd via "Milk, curd & bread"). */
export function score(query: string, item: Matchable): number {
  const q = tokens(query).filter((t) => !STOPWORDS.has(t));
  if (q.length === 0) return 0;
  const hay = tokens([item.name, item.brand, item.variant, ...(item.aliases ?? [])].filter(Boolean).join(' '));
  const nameHay = tokens([item.name, item.brand, ...(item.aliases ?? [])].filter(Boolean).join(' '));
  let hits = 0;
  let nameHits = 0;
  for (const t of q) {
    if (hay.some((h) => tokenMatches(t, h))) hits++;
    if (!UNITS.has(t) && !/^\d+$/.test(t) && nameHay.some((h) => tokenMatches(t, h))) nameHits++;
  }
  // At least one word must hit the name/brand/alias, so "500 ml" alone doesn't match everything.
  if (nameHits === 0) return 0;
  return hits / q.length;
}

export function rank<T extends Matchable>(query: string, items: T[], min = 0.5, limit = 5): { item: T; score: number }[] {
  return items
    .map((item) => ({ item, score: score(query, item) }))
    .filter((r) => r.score >= min)
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
    .slice(0, limit);
}

/** True when the text has letters outside the Latin script (Tamil, Devanagari, Kannada, ...). */
export function hasNonLatin(text: string) {
  return /[^\p{Script=Latin}\p{N}\p{P}\p{S}\p{Z}]/u.test(text);
}

export function displayName(p: Matchable) {
  return [p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? p.brand : null, p.name, p.variant]
    .filter(Boolean)
    .join(' ');
}
