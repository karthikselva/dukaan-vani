import { NextRequest, NextResponse } from 'next/server';
import { deviceAuthorized } from '@/lib/device-contract';
import { chipPayload, getDeviceSettings, markChipSeen, saveDeviceSettings } from '@/lib/device-settings';

/**
 * The chip syncs its settings (esp32/phone-agent/src/tune.c), Bearer DEVICE_SECRET.
 *   {"ver": n}                      check-in: returns the current settings
 *   {"ver": n, "tune": {...}, ...}  the chip's page changed them: save, return the result
 * The website edits the same document (/admin/phone); the version tells the chip what is newer.
 */
export async function POST(req: NextRequest) {
  if (!deviceAuthorized(req.headers.get('authorization'), process.env.DEVICE_SECRET)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  if (body && typeof body.tune === 'object' && body.tune) {
    const saved = await saveDeviceSettings({ tune: body.tune, language: body.language }, 'chip');
    return NextResponse.json(chipPayload(saved));
  }
  const cur = await getDeviceSettings();
  const ver = Number(body?.ver);
  if (Number.isFinite(ver)) await markChipSeen(ver);
  return NextResponse.json(chipPayload(cur));
}
