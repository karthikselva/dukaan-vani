/**
 * When a voice call should hang up, decided on the server from the transcript
 * (not by the LLM, which kept writing its hang-up tool call out as words).
 *
 * - A clear goodbye ("bye", "अलविदा", ...) from either side ends the call.
 * - The caller's softer closers ("thank you", "that's all", "बस इतना ही", ...)
 *   end it only when nothing is pending (order placed, or nothing in the cart),
 *   because mid-order they mean "place my order", not "hang up".
 * - The agent's soft words never count: its greeting says "thank you for calling".
 *
 * Safe to import anywhere (no server-only code), so it can be unit-tested.
 */
import type { LanguageCode } from './languages';

export type Line = { role: 'user' | 'assistant'; text: string };
export type Hangup = { by: 'caller' | 'agent'; phrase: string; line: number };

/** The goodbye word the agent ends the call with, per call language (also detected below). */
export const GOODBYE_WORD: Record<LanguageCode, string> = {
  en: 'Goodbye',
  hi: 'अलविदा',
  kn: 'ಬೈ',
  ta: 'பை',
  te: 'బై',
  mr: 'बाय',
  bn: 'বাই',
};

/** Clear goodbyes, from either side. Speech-to-text writes "bye" in many scripts. */
const GOODBYES = [
  // Not "tata"/"टाटा": that is also a brand callers order ("Tata salt").
  'bye', 'bye bye', 'goodbye', 'good bye', 'alvida',
  'अलविदा', 'बाय', 'बाय बाय', 'गुड बाय', 'फिर मिलेंगे',
  'ಬೈ', 'பை', 'బై', 'বাই',
  ...Object.values(GOODBYE_WORD),
];

/**
 * Closers that end the call only from the caller, only when no order is pending,
 * and only when the line is mostly the closer (see MAX_OTHER_WORDS).
 * Not a bare "नहीं चाहिए": "मुझे दूध नहीं चाहिए" is a request.
 */
const SOFT_CLOSERS = [
  'thank you', 'thanks', "that's all", 'that is all', 'nothing else', 'no thanks', 'no thank you',
  'धन्यवाद', 'थैंक यू', 'थैंक्यू', 'थैंक्स', 'शुक्रिया', 'बस इतना ही', 'बस इतना', 'और कुछ नहीं', 'कुछ नहीं चाहिए',
  'ಧನ್ಯವಾದ', 'ಧನ್ಯವಾದಗಳು', 'நன்றி', 'ధన్యవాదాలు', 'ধন্যবাদ',
];

/** Lowercased words (letters and combining marks, so Indic scripts stay whole). */
function words(text: string): string[] {
  return text.toLowerCase().replace(/’/g, "'").split(/[^\p{L}\p{M}']+/u).filter(Boolean);
}

/** The agent's sign-offs that end the call even without the goodbye word (it never says these mid-call). */
const AGENT_SIGNOFFS = [
  'have a great day', 'have a nice day', 'have a good day', 'take care',
  'आपका दिन शुभ हो', 'अपना ख्याल रखिए', 'अपना ख़याल रखिए',
];

// Longest first, so "bye bye" wins over "bye" and the soft check counts the right words.
const asWords = (list: string[]) =>
  [...new Set(list)].map((p) => ({ phrase: p, words: words(p) })).sort((a, b) => b.words.length - a.words.length);
const GOODBYE_WORDS = asWords(GOODBYES);
const SOFT_WORDS = asWords(SOFT_CLOSERS);
const SIGNOFF_WORDS = asWords(AGENT_SIGNOFFS);

/** A soft closer counts only with at most this many other words ("हां जी, थैंक यू" yes; "धन्यवाद, मुझे दूध चाहिए" no). */
const MAX_OTHER_WORDS = 2;

/** The first listed phrase whose words appear in order, together, in the text. */
function find(text: string, phrases: { phrase: string; words: string[] }[], maxOther = Infinity): string | null {
  const w = words(text);
  for (const p of phrases) {
    if (w.length - p.words.length > maxOther) continue;
    for (let i = 0; i + p.words.length <= w.length; i++) {
      if (p.words.every((x, j) => w[i + j] === x)) return p.phrase;
    }
  }
  return null;
}

/**
 * Looks at transcript lines from index `from` on (lines before it were already
 * checked) and returns the first one that should end the call.
 * The agent's greeting (line 0) is never a goodbye.
 */
export function findHangup(lines: Line[], from: number, orderPending: boolean): Hangup | null {
  for (let i = Math.max(from, 1); i < lines.length; i++) {
    const { role, text } = lines[i];
    const goodbye = find(text, GOODBYE_WORDS) ?? (role === 'assistant' ? find(text, SIGNOFF_WORDS) : null);
    if (goodbye && (role === 'assistant' || !orderPending)) {
      return { by: role === 'assistant' ? 'agent' : 'caller', phrase: goodbye, line: i };
    }
    if (role === 'user' && !orderPending) {
      const soft = find(text, SOFT_WORDS, MAX_OTHER_WORDS);
      if (soft) return { by: 'caller', phrase: soft, line: i };
    }
  }
  return null;
}
