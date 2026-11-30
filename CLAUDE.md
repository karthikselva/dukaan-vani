@AGENTS.md

# Dukaan Vani — notes for Claude

Voice ordering for kirana shops. A customer calls the shop, an Agora Conversational AI
agent identifies them by **secret phrase** (no caller ID on phones), takes the order
against the shop's inventory, and the shopkeeper packs/fulfils by voice in the web console.
`PLAN.pdf` is the original product plan (written when the app was called "Kirana Box");
`README.md` is the user-facing doc; `CHANGES.md` is the running change log.

## Commands

```bash
pnpm install          # node_modules is not always present: install before typecheck/test
pnpm dev              # http://localhost:3000 (needs MONGODB_URI)
pnpm typecheck        # tsc --noEmit
pnpm test             # node --test via tsx, lib/**/*.test.ts
```

- Node >= 22, pnpm. Windows dev machine (PowerShell + Git Bash).
- Next.js **16** (App Router, React 19, Tailwind 4). Per AGENTS.md, read
  `node_modules/next/dist/docs/` before using a Next API you are not sure of
  (route params are `Promise`s: `{ params }: { params: Promise<{ id: string }> }`).
- MongoDB is the only database (no fallback). `.env.local` holds the real keys; never print
  its values. Keys: see `env.example`.
- Voice calls need `PUBLIC_BASE_URL` = a public https origin, because **Agora's cloud
  calls our tool routes**. Locally: `npx cloudflared tunnel --url http://localhost:3000`
  (the URL changes every run).

## Layout

```
app/actions.ts               server actions for the console (shops, stock, customers, orders)
app/api/call/start           start a simulated call (browser: voice or text)
app/api/call/[id]            GET live state; ALSO runs hang-up detection on each poll
app/api/call/[id]/end        save transcript, stop agent, set endedAt
app/api/call/[id]/tool       text simulation: browser calls tools directly
app/api/tools/[tool]         Agora cloud -> tool calls, auth = per-call bearer token
app/call                     customer "Simulate call" page (components/call/*)
app/shops/[id]               shopkeeper console (components/shop/* tabs + Assistant)
app/admin/{catalog,calls}    super admin: global catalog, call log
lib/agent.ts                 Agora agent config: STT/TTS per language, prompts, REST tool defs, start/stop, transcript
lib/tools.ts                 ALL business rules for call tools (customer + shopkeeper), role-gated by call.kind
lib/hangup.ts                goodbye detection on transcript lines (findHangup, GOODBYE_WORD)
lib/orders.ts                confirm / fulfil / cancel (shared by tools and console)
lib/phrase.ts, lib/match.ts  secret-phrase matching; fuzzy product matching
lib/analytics.ts             daily summary, missed items, top/lapsed customers (IST days)
lib/languages.ts             7 languages, greetings, Sarvam codes
lib/db.ts                    cols(), ids, versioned seeding (SEED_VERSION) from seed/*.json
lib/store/                   Store interface + Mongo backend, UNIQUE indexes
lib/types.ts                 all document shapes (CallSession, Order, ...)
```

## How a voice call works today (browser simulation)

1. `POST /api/call/start` creates a `CallSession` (random `token`, `channel = dv-<id>`),
   `startAgent()` starts an Agora agent (agent uid `123456`, listens only to the browser's
   random uid), returns `{appId, channel, uid, token}`; the browser joins with
   `agora-rtc-sdk-ng`.
2. The LLM (Agora-managed gpt-4o-mini) calls `POST {PUBLIC_BASE_URL}/api/tools/<name>` with
   `Authorization: Bearer <call.token>` (via `templateVariables.call_auth`). The token fixes
   shop and role. `runTool()` in `lib/tools.ts` does the work and logs `call.events`.
3. The browser polls `GET /api/call/[id]` every 1.5 s. That route pulls the transcript from
   Agora's history API, saves it, and runs `findHangup()`; on a goodbye it sets `hangupAt`.
4. The **browser** then waits for the agent to stop speaking and calls `/end`, which saves
   the transcript and stops the agent.

=> Hang-up and transcript saving currently depend on a browser polling. A phone call has no
browser, so the ESP32 path needs a server-side equivalent (see below).

## Hard-won rules (don't regress these; details in CHANGES.md)

- **Tool args are all required strings.** Agora silently drops a tool call when a
  `{{args.x}}` has no value, and mangles numbers/booleans. `tool()` in `lib/agent.ts`
  makes every param a required string; the model sends `""`; `cleanArgs()` strips it;
  tools parse numbers and `"true"` themselves. Keep this for any new tool.
- **No hang-up tool.** gpt-4o-mini spoke `end_call` aloud instead of calling it. Hang-up is
  decided server-side from the transcript (`lib/hangup.ts`, unit-tested with real lines).
  The newest transcript line is re-checked every poll because Agora fills it in while it
  is spoken. `"tata"` is not a goodbye (Tata salt).
- TTS `skipPatterns: [3, 4]` (never speak text in `()` / `[]`).
- Agora client: global gateway `https://api.agora.io` via `agoraClient()`; no RTM
  (`enable_rtm` off). Pinning to US gateways + RTM caused silent "RTC connection error" calls.
- Sarvam TTS pinned to `bulbul:v3` + speaker `priya` (others 400 → silent agent).
- Tool args stay romanised English ("doodh", "blue mango") whatever the call language,
  so aliases and phrases match.
- Unverified callers can order: no credit, `needsConfirmation: true`.

## Conventions

- Log every change in `CHANGES.md` (✅ done+verified / 🚧 waiting on live check / ↩️ reverted),
  with the files touched. Say plainly what was verified live vs. only in tests.
- Business rules live in `lib/` and are shared by voice, text and console. Don't fork them
  per channel; a phone call must go through the same `runTool()`.
- New seed data: edit `seed/*.json` and add a `SEED_VERSION` step in `lib/db.ts`.
- Branch off `main` for work (`fix`, feature branches); PRs into `main`.

---

## ESP32 phone line (in progress)

Goal: a real phone call to the shop's number is answered by a **Seeed XIAO ESP32-S3**
plugged into the shop phone's USB-C port as a USB headset; it bridges the call audio over
Wi-Fi to the same Agora agent and tools the browser simulation uses. Until the chip is
plugged in, a **simulated phone call** exercises exactly the device path.

```
Caller ⇄ mobile network ⇄ shop phone ══USB-C══ XIAO ESP32-S3 ⇄ Wi-Fi ⇄ Agora channel ⇄ agent
                                                  └─ HTTPS: POST {APP_BASE_URL}/api/device/start | /stop
                                                                 (this app)
```

### Source of the firmware

- `../xiao-ai-phone-agent/firmware/phone-agent` — **use this one**: the cleaned-up public
  version (transport abstraction `agent.h` + `transport_agora.c`). Agora IoT SDK already
  fetched into `components/agora_iot_sdk`, and a successful local build exists in `.pio/`.
  Its reference server is `../xiao-ai-phone-agent/server/src` (`providers/agora.ts` = the
  agent settings that are known to work with the chip).
- `../xiao-firmware-english-safe/ESP32-XIAO/phone-agent` — older hackathon copy (anti-buy
  app, `app/api/device/start/route.ts` there is the closest prior art: device auth, phone-line
  → household mapping, tools on phone calls). Its `.env` has real Wi-Fi/secret values: don't print it.
- Docs worth re-reading: `firmware/phone-agent/README.md`, `ARCHITECTURE.md`,
  `../xiao-ai-phone-agent/docs/lessons.md`.

### The device contract (firmware is fixed; the server must match it)

The chip only knows `WIFI_SSID`, `WIFI_PASSWORD`, `APP_BASE_URL`, `DEVICE_SECRET`
(compiled in from `firmware/phone-agent/.env` by `load_env.py` → `src/env_config.h`).

`POST {APP_BASE_URL}/api/device/start`, header `Authorization: Bearer <DEVICE_SECRET>`, body `{}`
→ 200 JSON `{ transport: "agora", agent_id, app_id, channel, token, uid: 1000 }`

`POST {APP_BASE_URL}/api/device/stop`, same header, body `{"agent_id": "..."}` → 200 `{ success: true }`
(idempotent; firmware ignores the body). Wrong secret → 401.

Limits baked into the firmware (`device_api.c/.h`), exceeding any = failed call:

| Field | Limit |
| --- | --- |
| whole response body | < 2048 bytes |
| `transport` | must be `"agora"` (< 16) |
| `app_id` | < 40 chars |
| `channel` | < 64 chars (e.g. `dv-<24 hex>` = 27, fine) |
| `token` | < 512 chars → use `RtcTokenBuilder.buildTokenWithUid` (RTC only, numeric uid 1000), **not** `buildTokenWithRtm` |
| `agent_id` | < 64 chars |
| `uid` | JSON number, 1000 |
| `DEVICE_SECRET` | 16–88 chars (`"Bearer "+secret` in a 96-byte buffer); use base64url |
| `APP_BASE_URL` | no trailing slash; ≤ ~140 chars (`url[160]` incl. path) |
| HTTP timeout | 20 s for `/start` (agent start must finish well inside that) |

Agent settings the chip needs (differ from the browser agent in `startAgent`):

- agent uid **123456** (firmware plays only that uid; `AGENT_UID` in `transport_agora.c`),
  `remoteUids: ['1000']`.
- `parameters.output_audio_codec: 'PCMU'` (G.711 µ-law 8 kHz; `'G711U'` is rejected).
- turn detection `interrupt_duration_ms: 400` (phone line noise/echo; browser uses 160).
- no RTM; `idleTimeout: 30`; session/token expiry ~15 min (cap on billed time if the chip
  never calls stop).

Firmware behaviour to design around (`main.c`, `transport_agora.c`):

- A call = phone keeps the headset mic open 1.5 s. Then `/start` (once per call).
- It hangs up on: caller hung up, **30 s nobody speaking**, **5 min** total, `/start`
  failed, or **agent left** — but after the agent leaves it waits `AGENT_RETURN_MS = 15000`
  for a replacement agent (anti-buy's language hand-off). Dukaan has no hand-off, so a
  server-side stop would leave the caller in ~15 s of silence unless that constant is lowered.
- No caller ID, no RTM/data channel, no transcript on the device. The only signal the server
  can send mid-call is **stopping the agent**.

### Flashing checklist (Windows)

1. `firmware/phone-agent/.env` (git-ignored): `WIFI_SSID` / `WIFI_PASSWORD` (**2.4 GHz
   only**), `APP_BASE_URL`, `DEVICE_SECRET`.
   - `APP_BASE_URL` is compiled in, so it must be **stable**: a cloudflared quick-tunnel URL
     changes every run (= reflash). Use the deployed URL, a named tunnel, or for dev on the
     same Wi-Fi `http://<laptop LAN IP>:3000` (allow port 3000 in Windows Firewall).
     `PUBLIC_BASE_URL` (for Agora → tools) is separate and can stay a tunnel.
   - Generate the secret: `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`.
2. `./fetch-agora-sdk.sh` if `components/agora_iot_sdk/libs` is missing.
3. Hold **B** while plugging the XIAO in, then `pio run -t upload --upload-port COMx`.
   PlatformIO packages are under `~/.platformio` (ESP-IDF, esptool present); `pio` is not on
   PATH — use the VS Code PlatformIO terminal. Windows Smart App Control can block the
   compiler (fallback: CI build). Unplug/replug after flashing: the port becomes a headset.
4. Phone: iPhone (USB-C) Settings → Accessibility → Touch → Call Audio Routing →
   **Auto-Answer Calls**. Android must route *calls* to USB audio (Samsung A14 does not).
   Long-term use needs a charge-through USB-C adapter.
5. Watch: `http://xiao-phone.local`, or the XIAO's AP `xiao-phone-test` / `agora1234` →
   `http://192.168.4.1` (RSSI, call/agent state, levels, log). Healthy log:
   `call mic stream OPEN → agent <id> on channel … → joined channel → agent joined the call`.
