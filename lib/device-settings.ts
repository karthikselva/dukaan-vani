import 'server-only';
import { cols, now } from './db';
import { cleanLanguage, cleanTune, defaultTune, type DeviceSettings } from './device-tune';
import type { DeviceSettingsDoc } from './types';

const ID = 'phone';

function fallbackLanguage() {
  return cleanLanguage(process.env.DEVICE_LANGUAGE?.trim(), 'en');
}

/** Current phone-line settings (defaults until someone saves). */
export async function getDeviceSettings(): Promise<DeviceSettingsDoc> {
  const { deviceSettings } = await cols();
  const doc = await deviceSettings.findOne({ _id: ID });
  return {
    _id: ID,
    version: doc?.version ?? 0,
    tune: cleanTune(doc?.tune, defaultTune()),
    language: cleanLanguage(doc?.language, fallbackLanguage()),
    updatedAt: doc?.updatedAt,
    updatedBy: doc?.updatedBy,
    chipSeenAt: doc?.chipSeenAt,
    chipVersion: doc?.chipVersion,
  };
}

/** Save a change from the website or the chip; bumps the version so the other side picks it up. */
export async function saveDeviceSettings(change: Partial<DeviceSettings>, by: 'website' | 'chip'): Promise<DeviceSettingsDoc> {
  const cur = await getDeviceSettings();
  const next: DeviceSettingsDoc = {
    ...cur,
    tune: cleanTune(change.tune ?? {}, cur.tune),
    language: cleanLanguage(change.language, cur.language),
    version: cur.version + 1,
    updatedAt: now(),
    updatedBy: by,
  };
  if (by === 'chip') {
    next.chipSeenAt = next.updatedAt;
    next.chipVersion = next.version;
  }
  await writeDoc(next, cur.version > 0);
  return next;
}

/** The chip checked in (it now runs `version`). */
export async function markChipSeen(version: number) {
  const cur = await getDeviceSettings();
  await writeDoc({ ...cur, chipSeenAt: now(), chipVersion: version }, cur.version > 0 || cur.chipSeenAt !== undefined);
}

async function writeDoc(doc: DeviceSettingsDoc, exists: boolean) {
  const { deviceSettings } = await cols();
  const { _id, ...rest } = doc;
  if (exists && (await deviceSettings.updateOne({ _id }, { $set: rest }))) return;
  await deviceSettings.insertOne(doc).catch(async () => {
    await deviceSettings.updateOne({ _id }, { $set: rest });
  });
}

/** What the chip gets: its settings plus the version it should report back. */
export function chipPayload(s: DeviceSettingsDoc) {
  return { ver: s.version, language: s.language, ...s.tune };
}
