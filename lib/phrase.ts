/**
 * Secret-phrase matching for caller verification. Speech-to-text output
 * varies ("Blue mango.", "blue mangoes", "my phrase is blue mango"), so
 * phrases are stored normalised and compared word by word with a one-letter
 * tolerance. Phrases are low-stakes shared secrets (they gate credit, not
 * money movement), which is why they are stored normalised rather than hashed:
 * a hash cannot be fuzzy-matched.
 */

const FILLER = new Set(['my', 'the', 'secret', 'phrase', 'is', 'code', 'word', 'password', 'its', 'it', 'um', 'uh', 'okay', 'ok', 'so', 'yes']);

function words(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w));
}

/** What gets stored for a new phrase. */
export function normalizePhrase(text: string) {
  return words(text).filter((w) => !FILLER.has(w)).join(' ');
}

/** A phrase must be at least two real words so it isn't guessed by accident. */
export function isStrongEnough(text: string) {
  return normalizePhrase(text).split(' ').filter((w) => w.length >= 2).length >= 2;
}

function close(a: string, b: string) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  // One substitution, insertion or deletion.
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Every word of the stored phrase must appear (in order) in what was said. */
export function phraseMatches(stored: string, spoken: string) {
  const want = stored.split(' ').filter(Boolean);
  const got = words(spoken).filter((w) => !FILLER.has(w));
  if (want.length === 0) return false;
  let k = 0;
  for (const w of got) {
    if (k < want.length && close(want[k], w)) k++;
  }
  return k === want.length;
}
