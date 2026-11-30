/**
 * Phone-line audio settings, shared by the website (/admin/phone), the server
 * (/api/device/*) and the chip's own page. The chip keeps a copy in flash and syncs
 * it with the server, so both pages always show the same values. No build needed
 * to change any of them.
 *
 * Keep keys, ranges and defaults in step with esp32/phone-agent/src/tune.c.
 * Pure (no server imports) so it is unit-tested.
 */

export type TuneWhere = 'chip' | 'agent';
/** live: applies at once (even mid-call); call: from the next call; restart: after the chip restarts. */
export type TuneApplies = 'live' | 'call' | 'restart';

export interface TuneField {
  key: string;
  label: string;
  help: string;
  min: number;
  max: number;
  def: number;
  step?: number;
  unit?: string;
  where: TuneWhere;
  applies: TuneApplies;
  /** Shown as a set of checkboxes instead of a number (bit i = choices[i]). */
  bits?: string[];
  /** On/off switch. */
  bool?: boolean;
}

export const TUNE_FIELDS: TuneField[] = [
  // ---- chip: agent voice -> phone (jitter buffer)
  { key: 'jitter_start_ms', label: 'Buffer before playing', unit: 'ms', min: 40, max: 1000, def: 240, step: 20, where: 'chip', applies: 'live',
    help: 'Agent audio queued before it starts playing, and again after it runs dry. Higher = fewer gaps and robotic bits on weak Wi-Fi, but more delay.' },
  { key: 'jitter_target_ms', label: 'Steady buffer', unit: 'ms', min: 0, max: 1000, def: 200, step: 20, where: 'chip', applies: 'live',
    help: 'Lowest queue the buffer keeps over 2 s. Anything above it is extra delay and is trimmed from silences.' },
  { key: 'jitter_force_ms', label: 'Speed up speech above', unit: 'ms', min: 50, max: 2000, def: 400, step: 50, where: 'chip', applies: 'live',
    help: 'Extra delay this big also trims speech by ~3% (slightly faster voice).' },
  { key: 'jitter_max_ms', label: 'Drop backlog above', unit: 'ms', min: 300, max: 1900, def: 1500, step: 100, where: 'chip', applies: 'live',
    help: 'Emergency: past this much queued audio the backlog is dropped (the caller loses some words).' },
  { key: 'trim', label: 'Trim delay from silences', min: 0, max: 1, def: 1, bool: true, where: 'chip', applies: 'live',
    help: 'Play the agent\'s silences at double speed to remove extra delay. Off = never skip audio.' },
  { key: 'agent_gain_pct', label: 'Agent volume', unit: '%', min: 10, max: 400, def: 100, step: 10, where: 'chip', applies: 'live',
    help: 'Agent voice level sent into the call. Lower it if the caller hears distortion/static on loud words.' },
  // ---- chip: caller -> agent
  { key: 'caller_gain_pct', label: 'Caller volume', unit: '%', min: 10, max: 400, def: 100, step: 10, where: 'chip', applies: 'live',
    help: 'Caller voice level sent to the agent. Raise it if the agent misses words; lower it if it clips.' },
  { key: 'duplex_gate', label: 'Mute caller while agent talks', unit: 'level', min: 0, max: 32000, def: 0, step: 500, where: 'chip', applies: 'live',
    help: '0 = off. Otherwise: while the agent is louder than this, the caller\'s audio is not sent, so the agent never hears its own echo (it cannot be interrupted then). Try 1500.' },
  // ---- chip: link
  { key: 'usb_rates', label: 'Rates offered to the phone', min: 1, max: 15, def: 15, bits: ['8 kHz', '16 kHz', '32 kHz', '48 kHz'], where: 'chip', applies: 'restart',
    help: 'USB audio rates the phone may pick for the call (it picks one). 16 kHz is the usual voice-call rate. Applies after the chip restarts.' },
  { key: 'sdk_jitter', label: 'Agora jitter buffer', min: 0, max: 1, def: 1, bool: true, where: 'chip', applies: 'call',
    help: 'Agora SDK\'s own jitter buffer on the chip, in addition to the one above.' },
  // ---- agent (server starts it with these)
  { key: 'interrupt_ms', label: 'Speech needed to interrupt', unit: 'ms', min: 100, max: 1500, def: 400, step: 50, where: 'agent', applies: 'call',
    help: 'Caller must speak this long to cut the agent off. Raise it if echo or line noise makes the agent stop mid-sentence.' },
  { key: 'silence_ms', label: 'Pause that ends the caller\'s turn', unit: 'ms', min: 300, max: 2000, def: 700, step: 50, where: 'agent', applies: 'call',
    help: 'Silence after the caller speaks before the agent replies. Lower = snappier, higher = fewer interruptions of slow speakers.' },
  { key: 'speech_threshold', label: 'Voice detection threshold', min: 0.1, max: 0.9, def: 0.5, step: 0.05, where: 'agent', applies: 'call',
    help: 'How sure the agent must be that sound is speech. Raise it on a noisy line.' },
];

export const TUNE_LANGUAGES = ['en', 'hi', 'kn', 'ta', 'te', 'mr', 'bn'] as const;

export interface DeviceSettings {
  tune: Record<string, number>;
  language: string;
}

export function defaultTune(): Record<string, number> {
  return Object.fromEntries(TUNE_FIELDS.map((f) => [f.key, f.def]));
}

/** Merge `input` over `base`, keeping only known keys, clamped and rounded to their ranges. */
export function cleanTune(input: unknown, base: Record<string, number> = defaultTune()): Record<string, number> {
  const out = { ...defaultTune(), ...base };
  if (!input || typeof input !== 'object') return out;
  const src = input as Record<string, unknown>;
  for (const f of TUNE_FIELDS) {
    if (!(f.key in src)) continue;
    const raw = src[f.key];
    const n = typeof raw === 'boolean' ? (raw ? 1 : 0) : Number(raw);
    if (!Number.isFinite(n)) continue;
    let v = Math.min(f.max, Math.max(f.min, n));
    v = f.step && f.step < 1 ? Math.round(v * 100) / 100 : Math.round(v);
    out[f.key] = v;
  }
  return out;
}

export function cleanLanguage(v: unknown, fallback = 'en') {
  return typeof v === 'string' && (TUNE_LANGUAGES as readonly string[]).includes(v) ? v : fallback;
}

/** Per-call audio stats the chip sends with /api/device/stop. */
export interface CallAudioStats {
  secs: number;
  rate: number;
  rssi: number;
  agent_per_s: number;
  dry: number;
  cut: number;
  trim_ms: number;
  buf_min_ms: number;
  buf_max_ms: number;
  full: number;
  agent_peak: number;
  caller_peak: number;
}

const STAT_KEYS: (keyof CallAudioStats)[] = ['secs', 'rate', 'rssi', 'agent_per_s', 'dry', 'cut', 'trim_ms', 'buf_min_ms', 'buf_max_ms', 'full', 'agent_peak', 'caller_peak'];

export function cleanStats(v: unknown): CallAudioStats | null {
  if (!v || typeof v !== 'object') return null;
  const src = v as Record<string, unknown>;
  const out = {} as CallAudioStats;
  for (const k of STAT_KEYS) {
    const n = Number(src[k]);
    out[k] = Number.isFinite(n) ? Math.round(n) : 0;
  }
  return out;
}

/** One-line verdict for a call's audio, for the website table. */
export function statsVerdict(s: CallAudioStats): { tone: 'green' | 'amber' | 'red'; text: string } {
  const issues: string[] = [];
  if (s.rssi && s.rssi < -70) issues.push(`weak Wi-Fi (${s.rssi} dBm)`);
  if (s.dry > 0) issues.push(`${s.dry} gaps (buffer ran dry)`);
  if (s.cut > 0) issues.push(`${s.cut} backlog drops`);
  if (s.agent_per_s && s.agent_per_s < 7600) issues.push(`agent audio ${s.agent_per_s}/s (want ~8000)`);
  if (s.agent_peak >= 32000) issues.push('agent voice clipping');
  if (s.caller_peak >= 32000) issues.push('caller voice clipping');
  if (!issues.length) return { tone: 'green', text: 'clean' };
  const bad = s.dry > 3 || s.cut > 0 || (s.rssi && s.rssi < -75);
  return { tone: bad ? 'red' : 'amber', text: issues.join(', ') };
}
