import { timingSafeEqual } from 'crypto';

/**
 * The ESP32 phone line's contract with /api/device/start (esp32/phone-agent/src/device_api.c).
 * The firmware parses the reply into fixed buffers; anything longer fails the call.
 * Kept free of server-only imports so it is unit-tested (device-contract.test.ts).
 */
export const DEVICE_LIMITS = { body: 2048, transport: 16, app_id: 40, channel: 64, token: 512, agent_id: 64 } as const;

export interface DeviceStartBody {
  transport: 'agora';
  agent_id: string;
  app_id: string;
  channel: string;
  token: string;
  uid: number;
  /** Phone-line settings (lib/device-tune.ts); firmware before the tuning feature ignores it. */
  tune?: Record<string, number | string>;
}

/** Build the /start reply, or throw if a field would overflow the firmware's buffers. */
export function deviceStartBody(b: Omit<DeviceStartBody, 'transport'>): DeviceStartBody {
  const body: DeviceStartBody = { transport: 'agora', ...b };
  for (const k of ['transport', 'app_id', 'channel', 'token', 'agent_id'] as const) {
    // Buffers hold the string plus its NUL terminator.
    if (body[k].length >= DEVICE_LIMITS[k]) throw new Error(`device reply: ${k} is ${body[k].length} chars (limit ${DEVICE_LIMITS[k] - 1})`);
  }
  if (JSON.stringify(body).length >= DEVICE_LIMITS.body) throw new Error('device reply: body too long');
  return body;
}

/**
 * `Authorization: Bearer <DEVICE_SECRET>`, compared in constant time.
 * No secret configured = every device request is refused.
 */
export function deviceAuthorized(header: string | null, secret: string | undefined) {
  const want = secret?.trim();
  if (!want || !header?.startsWith('Bearer ')) return false;
  const a = Buffer.from(header.slice(7).trim());
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
