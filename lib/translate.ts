import 'server-only';
import { hasNonLatin } from './match';

/**
 * English versions of what a caller asked for, so product search works in
 * any call language. The voice model is told to search in English but often
 * passes the caller's own words ("கோதுமை மாவு", "godumai maavu"), and the
 * matcher (lib/match.ts) only knows English names and romanised aliases.
 *
 * Two Sarvam calls, in parallel:
 *   translate     "கோதுமை மாவு" -> "Wheat flour"          (meaning)
 *   transliterate "அசீர்வாத் ஹோல் வீட் ஆட்டா" -> "Asirwad whole wheat ata" (brand names said in Tamil letters)
 * Without NEXT_SARVAM_API_KEY, or if Sarvam is slow or down, it returns [] and
 * search carries on with the original words.
 */

const API = 'https://api.sarvam.ai';
const TIMEOUT_MS = 2500;
const cache = new Map<string, Promise<string[]>>();

async function post(path: string, body: Record<string, unknown>, key: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`[translate] ${path} ${res.status}`);
      return null;
    }
    return (await res.json()) as Record<string, unknown>;
  } catch (e) {
    console.warn(`[translate] ${path} failed`, e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * English candidates for a search phrase (never the phrase itself).
 * `sourceLanguage` is a Sarvam code such as "ta-IN"; it lets transliteration
 * read romanised input in the right language. Defaults to auto-detect.
 */
export function englishCandidates(text: string, sourceLanguage?: string): Promise<string[]> {
  const key = process.env.NEXT_SARVAM_API_KEY?.trim();
  const input = text.trim();
  if (!key || !input) return Promise.resolve([]);
  const id = `${sourceLanguage ?? 'auto'}|${input.toLowerCase()}`;
  let hit = cache.get(id);
  if (!hit) {
    const src = sourceLanguage && sourceLanguage !== 'en-IN' ? sourceLanguage : 'auto';
    hit = Promise.all([
      post('/translate', { input, source_language_code: 'auto', target_language_code: 'en-IN' }, key),
      // Transliteration only helps for another script; "auto" is not accepted there.
      hasNonLatin(input) && src !== 'auto'
        ? post('/transliterate', { input, source_language_code: src, target_language_code: 'en-IN' }, key)
        : Promise.resolve(null),
    ]).then(([t, tl]) => {
      const out = [t?.translated_text, tl?.transliterated_text]
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.replace(/^[\s\-–•.]+|[\s.]+$/g, '').trim())
        .filter((s) => s && s.toLowerCase() !== input.toLowerCase());
      if (out.length === 0) cache.delete(id); // don't remember a failure
      return [...new Set(out)];
    });
    cache.set(id, hit);
    if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  }
  return hit;
}
