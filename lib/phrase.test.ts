import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStrongEnough, normalizePhrase, phraseMatches } from './phrase.ts';

test('normalises case, punctuation, plurals and filler', () => {
  assert.equal(normalizePhrase('Blue Mangoes!'), 'blue mango');
  assert.equal(normalizePhrase('My secret phrase is: temple bells'), 'temple bell');
});

test('matches spoken variants of the stored phrase', () => {
  const stored = normalizePhrase('blue mango');
  for (const said of ['blue mango', 'Blue mango.', 'my phrase is blue mangoes', 'um, blue mangoe', 'it is blue mango okay']) {
    assert.ok(phraseMatches(stored, said), said);
  }
});

test('tolerates one-letter speech-to-text slips in longer words', () => {
  assert.ok(phraseMatches(normalizePhrase('silver tiffin'), 'silver tiffen'));
  assert.ok(phraseMatches(normalizePhrase('jasmine rain'), 'jasmin rain'));
});

test('rejects different, partial or reordered phrases', () => {
  const stored = normalizePhrase('blue mango');
  assert.ok(!phraseMatches(stored, 'blue'));
  assert.ok(!phraseMatches(stored, 'green mango'));
  assert.ok(!phraseMatches(stored, 'mango blue'));
  assert.ok(!phraseMatches(stored, ''));
  // Short words must match exactly: "blew" is not "blue".
  assert.ok(!phraseMatches(stored, 'blew mango'));
});

test('a phrase needs two real words', () => {
  assert.ok(isStrongEnough('blue mango'));
  assert.ok(!isStrongEnough('mango'));
  assert.ok(!isStrongEnough('my secret phrase'));
});

test('phone-line speech-to-text: sound-alike words match (live call 2026-11-30)', () => {
  // Real call over the ESP32 phone line: "silver tiffin" was transcribed "Silver Tefan."
  assert.ok(phraseMatches(normalizePhrase('silver tiffin'), 'Silver Tefan.'));
  assert.ok(phraseMatches(normalizePhrase('blue mango'), 'blue mangu'));
  assert.ok(phraseMatches(normalizePhrase('temple bell'), 'tempal bell'));
  // Still rejects different words with other consonants or another first letter.
  assert.ok(!phraseMatches(normalizePhrase('silver tiffin'), 'silver tablet'));
  assert.ok(!phraseMatches(normalizePhrase('silver tiffin'), 'silver muffin'));
  assert.ok(!phraseMatches(normalizePhrase('green parrot'), 'green pepper'));
  assert.ok(!phraseMatches(normalizePhrase('jasmine rain'), 'jasmine run'));
});
