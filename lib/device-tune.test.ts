import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanLanguage, cleanStats, cleanTune, defaultTune, statsVerdict, TUNE_FIELDS } from './device-tune';

test('defaults match the firmware constants they replace', () => {
  const d = defaultTune();
  assert.equal(d.jitter_start_ms, 240);
  assert.equal(d.jitter_target_ms, 200);
  assert.equal(d.jitter_force_ms, 400);
  assert.equal(d.jitter_max_ms, 1500);
  assert.equal(d.usb_rates, 15);
  assert.equal(d.interrupt_ms, 400);
  assert.equal(d.silence_ms, 700);
  for (const f of TUNE_FIELDS) assert.ok(f.def >= f.min && f.def <= f.max, f.key);
});

test('cleanTune clamps, rounds, drops unknown keys and keeps the base', () => {
  const base = { ...defaultTune(), agent_gain_pct: 80 };
  const t = cleanTune({ jitter_start_ms: 99999, caller_gain_pct: '150.6', trim: false, speech_threshold: 0.333, bogus: 5, usb_rates: 0 }, base);
  assert.equal(t.jitter_start_ms, 1000);
  assert.equal(t.caller_gain_pct, 151);
  assert.equal(t.trim, 0);
  assert.equal(t.speech_threshold, 0.33);
  assert.equal(t.usb_rates, 1); // at least one rate must stay offered
  assert.equal(t.agent_gain_pct, 80);
  assert.equal('bogus' in t, false);
  assert.equal(cleanTune('nope').jitter_start_ms, 240);
});

test('language and stats are validated', () => {
  assert.equal(cleanLanguage('hi'), 'hi');
  assert.equal(cleanLanguage('xx', 'en'), 'en');
  assert.equal(cleanStats(null), null);
  assert.equal(cleanStats({ dry: '3', rssi: -62.4 })!.rssi, -62);
});

test('audio verdict', () => {
  const ok = cleanStats({ secs: 60, rate: 16000, rssi: -50, agent_per_s: 8000, dry: 0, cut: 0, agent_peak: 20000, caller_peak: 9000 })!;
  assert.deepEqual(statsVerdict(ok), { tone: 'green', text: 'clean' });
  const weak = cleanStats({ rssi: -78, dry: 6, agent_per_s: 5000, agent_peak: 32767 })!;
  const v = statsVerdict(weak);
  assert.equal(v.tone, 'red');
  assert.match(v.text, /weak Wi-Fi/);
  assert.match(v.text, /clipping/);
});
