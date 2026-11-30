import Link from 'next/link';
import { savePhoneSettings } from '@/app/actions';
import { Badge, btn, btnGhost, Card, input } from '@/components/ui';
import { requireSuperAdmin } from '@/lib/auth';
import { istTime } from '@/lib/callLog';
import { cols } from '@/lib/db';
import { getDeviceSettings } from '@/lib/device-settings';
import { statsVerdict, TUNE_FIELDS, TUNE_LANGUAGES, type TuneField } from '@/lib/device-tune';
import { language as languageInfo } from '@/lib/languages';

const APPLIES: Record<TuneField['applies'], string> = { live: 'live', call: 'next call', restart: 'after chip restart' };

const GROUPS: { title: string; note: string; keys: string[] }[] = [
  { title: 'Agent voice → phone (chip buffer)', note: 'Gaps, robotic or choppy agent voice: raise the buffer. Static on loud words: lower agent volume.', keys: ['jitter_start_ms', 'jitter_target_ms', 'jitter_force_ms', 'jitter_max_ms', 'trim', 'agent_gain_pct'] },
  { title: 'Caller → agent', note: 'Agent misses words: raise caller volume. Agent cuts itself off or hears its own echo: try the mute gate or a longer interrupt time.', keys: ['caller_gain_pct', 'duplex_gate'] },
  { title: 'USB link', note: '', keys: ['usb_rates', 'sdk_jitter'] },
  { title: 'Agent turn-taking (server)', note: 'Used when the server starts the agent for a call.', keys: ['interrupt_ms', 'silence_ms', 'speech_threshold'] },
];

function FieldInput({ f, value }: { f: TuneField; value: number }) {
  if (f.bits)
    return (
      <div className="flex flex-wrap gap-3">
        {f.bits.map((b, i) => (
          <label key={b} className="flex items-center gap-1 text-sm">
            <input type="checkbox" name={f.key} value={1 << i} defaultChecked={(value & (1 << i)) !== 0} /> {b}
          </label>
        ))}
      </div>
    );
  if (f.bool)
    return (
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name={f.key} value="1" defaultChecked={value === 1} /> on
      </label>
    );
  return (
    <div className="flex items-center gap-2">
      <input type="number" name={f.key} defaultValue={value} min={f.min} max={f.max} step={f.step ?? 1} className={`${input} w-28`} />
      <span className="text-xs text-stone-500">
        {f.unit} · {f.min}–{f.max} · default {f.def}
      </span>
    </div>
  );
}

/** Super admin: the ESP32 phone line's audio settings (synced with the chip's own page) and per-call audio quality. */
export default async function PhonePage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const s = await getDeviceSettings();
  const { calls } = await cols();
  const recent = await calls.find({ source: 'phone' }, { sort: { createdAt: -1 }, limit: 25 });
  const byKey = new Map(TUNE_FIELDS.map((f) => [f.key, f]));
  const inSync = s.chipVersion !== undefined && s.chipVersion === s.version;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Phone line</h1>
        <p className="text-sm text-stone-600">
          Audio settings for the XIAO ESP32 on the shop phone. The chip&apos;s own page (<code>http://xiao-phone.local</code>) shows the same
          values and can change them mid-call; both sides sync. Make one change at a time, call, and compare in the table below.
        </p>
      </div>

      <Card title="Sync">
        <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <span>
            Settings version <b>{s.version}</b>
            {s.updatedAt && ` · changed ${istTime(s.updatedAt)} IST from the ${s.updatedBy ?? '—'}`}
          </span>
          <span>
            Chip:{' '}
            {s.chipSeenAt ? (
              <>
                last seen {istTime(s.chipSeenAt)} IST, running v{s.chipVersion}{' '}
                <Badge tone={inSync ? 'green' : 'amber'}>{inSync ? 'in sync' : 'not yet updated'}</Badge>
              </>
            ) : (
              <Badge tone="stone">never synced (needs the tuning firmware)</Badge>
            )}
          </span>
          {sp.saved && <Badge tone="green">Saved. The chip applies it within ~20 s while idle, or at the next call.</Badge>}
        </div>
      </Card>

      <form action={savePhoneSettings} className="space-y-6">
        <Card title="Call language">
          <select name="language" defaultValue={s.language} className={input}>
            {TUNE_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {languageInfo(l).name}
              </option>
            ))}
          </select>
          <span className="ml-2 text-xs text-stone-500">next call</span>
        </Card>
        {GROUPS.map((g) => (
          <Card key={g.title} title={g.title}>
            {g.note && <p className="mb-3 text-sm text-stone-600">{g.note}</p>}
            <div className="divide-y divide-stone-100">
              {g.keys.map((k) => {
                const f = byKey.get(k)!;
                return (
                  <div key={k} className="grid gap-2 py-3 md:grid-cols-[16rem_minmax(0,1fr)]">
                    <div>
                      <div className="text-sm font-medium">{f.label}</div>
                      <div className="text-xs text-stone-500">applies {APPLIES[f.applies]}</div>
                    </div>
                    <div className="space-y-1">
                      <FieldInput f={f} value={s.tune[k]} />
                      <p className="text-xs text-stone-500">{f.help}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        ))}
        <div className="flex gap-2">
          <button className={btn}>Save settings</button>
          <button name="reset" value="1" className={btnGhost}>Reset all to defaults</button>
        </div>
      </form>

      <Card title="Recent phone calls: audio quality">
        <p className="mb-3 text-sm text-stone-600">
          From the chip at hang-up (tuning firmware). Gaps = buffer ran dry (the caller hears a cut); agent audio should be ~8000/s.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-stone-500">
              <tr>
                <th className="py-2">When (IST)</th>
                <th>Length</th>
                <th>Audio</th>
                <th>Wi-Fi</th>
                <th>Rate</th>
                <th>Gaps</th>
                <th>Buffer</th>
                <th>Peaks agent / caller</th>
                <th>Settings used</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((c) => {
                const st = c.audio?.stats;
                const t = c.audio?.tune;
                const v = st && statsVerdict(st);
                return (
                  <tr key={c._id} className="border-t border-stone-100 align-top">
                    <td className="py-2 whitespace-nowrap">
                      <Link href={`/admin/calls/${c._id}`} className="text-emerald-800 hover:underline">{istTime(c.createdAt)}</Link>
                    </td>
                    <td>{st ? `${st.secs}s` : '—'}</td>
                    <td>{v ? <Badge tone={v.tone}>{v.text}</Badge> : <span className="text-stone-400">no stats</span>}</td>
                    <td>{st?.rssi ? `${st.rssi} dBm` : '—'}</td>
                    <td>{st?.rate ? `${st.rate / 1000} kHz` : '—'}</td>
                    <td>{st ? `${st.dry} dry · ${st.cut} cut` : '—'}</td>
                    <td className="whitespace-nowrap">{st ? `${st.buf_min_ms}–${st.buf_max_ms} ms` : '—'}</td>
                    <td>{st ? `${st.agent_peak} / ${st.caller_peak}` : '—'}</td>
                    <td className="text-xs text-stone-600">
                      {t
                        ? `v${c.audio?.settingsVersion ?? '?'} · buf ${t.jitter_start_ms}/${t.jitter_target_ms} · vol ${t.agent_gain_pct}/${t.caller_gain_pct}% · gate ${t.duplex_gate} · int ${t.interrupt_ms}`
                        : '—'}
                    </td>
                  </tr>
                );
              })}
              {recent.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-4 text-stone-500">No phone calls yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
