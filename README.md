# Dukaan Vani

Voice ordering for kirana shops. A customer calls a shop, an AI agent takes the
order against the shop's inventory, and the shopkeeper asks "list my orders".
Built on the same stack as `my-nextjs-demo`: Next.js, Agora Conversational AI
(Deepgram → gpt-4o-mini → MiniMax, all Agora-managed), MongoDB.

## Run it

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

MongoDB is required. Set `MONGODB_URI` before starting; any of these work:

- a local `mongod`: `MONGODB_URI=mongodb://localhost:27017`
- Docker: `docker run -d --name dukaan-mongo -p 27017:27017 mongo:8`, then the same URI
- MongoDB Atlas: the `mongodb+srv://…` connection string

If `MONGODB_URI` is missing, or the server can't be reached within 5 s, requests
fail with a clear `[db]` error (there is no fallback database). An empty database
is filled from `seed/*.json`; the server log shows `[db] Using MongoDB database "…"`.

Copy `env.example` to `.env.local` and fill it in.

| Variable | Needed for |
| --- | --- |
| `MONGODB_URI` (required), `MONGODB_DB` (default `dukaanvani`) | Database |
| `NEXT_PUBLIC_AGORA_APP_ID`, `NEXT_AGORA_APP_CERTIFICATE` | Voice calls |
| `PUBLIC_BASE_URL` | Voice calls: a public https URL for this app, because Agora's cloud calls our tool routes. Locally: `npx cloudflared tunnel --url http://localhost:3000` |
| `SESSION_SECRET` | Required in production; a dev default is used otherwise |
| `NEXT_SARVAM_API_KEY` | Voice calls in Kannada, Tamil, Telugu, Marathi, Bengali |

Reset local data: drop the database, e.g. `mongosh dukaanvani --eval 'db.dropDatabase()'`.

## Personas (simulated login)

`/login` → **Simulate login as** super admin, shopkeeper (pick the shop and
admin) or customer. No passwords yet; disabled in production builds unless
`ALLOW_SIMULATED_LOGIN=true`.

Seed data: 2 super admins, 3 shops (one with no inventory), 3 shopkeeper
accounts (Ravi Stores has an owner and an admin, Meena owns two shops),
4 customer logins, 104 global products, 2 shop-only products, 37 listings,
5 shop customer records with secret phrases (e.g. Priya at Ravi Stores:
"blue mango", ₹2000 credit), 7 past orders and some unmet demand.

Seed data is versioned (`SEED_VERSION` in `lib/db.ts`): an existing database
only receives what was added since it was seeded, so deleted rows don't come
back. To add seed data, add it to `seed/*.json` and a new version step.

- **Super admin**: `/admin/catalog`. Global catalog, shared by all shops.
- **Shopkeeper**: `/shops/[id]`. Add from the catalog or add a shop-only
  product (never enters the global catalog), set price and stock (blank =
  not tracked), add/remove admins, see orders, "List my orders" by voice/text.
- **Customer**: `/call`. Pick a shop, then Simulate call (voice or text).
  The call card shows your secret phrase if you're a registered customer of
  that shop (✓ on the shop chip); "Register me here (testing)" gives you one.

Voice calls show a live transcript (from Agora's conversation history), the
tool calls, and the order as it builds.

## Call languages

Pick the language next to **Simulate call (voice)**; a customer's saved
language (Customers card) is preselected.

| Language | Speech | Needs |
| --- | --- | --- |
| English | Deepgram nova-3 + MiniMax | nothing extra |
| Hindi | Deepgram nova-3 `multi` (copes with Hinglish) + OpenAI tts-1 | nothing extra |
| Kannada, Tamil, Telugu, Marathi, Bengali | Sarvam STT + Sarvam TTS | `NEXT_SARVAM_API_KEY` |

With a Sarvam key, Hindi uses Sarvam too. The agent speaks the chosen
language but passes tool arguments romanised ("doodh", "blue mango"), so
catalog aliases and secret phrases keep matching. Greetings are in
`lib/languages.ts`.

## Caller identity and credit

Phones send no caller ID, so callers say a **secret phrase** (set by the
shopkeeper when adding the customer). Matching tolerates speech-to-text
variation ("my phrase is blue mangoes" matches "blue mango"); 3 attempts per
call. Verified callers are greeted by name, offered their **usual** items, and
can order **on credit** within their limit (limit − balance − open credit
orders) if the shop has credit on. Unverified callers can still order: no
credit, and the shopkeeper must **confirm** the order before fulfilling it.
Fulfilling a credit order adds it to the customer's balance; "Record" on the
Customers card logs a payment.

## Shop assistant (shopkeeper voice)

| Say | Tool |
| --- | --- |
| "Received 150 packets of milk biscuits" / "I have 40 Nandini milk" | `find_product`, `update_stock` (add / set) |
| "Add homemade pickle 250 gram, 10 pieces" | `add_new_product` (shop-only, near-duplicate check) |
| "List my orders" → "packed" after each | `list_orders`, `confirm_order`, `mark_fulfilled`, `cancel_order` |
| "How did we do today?" | `daily_summary` |
| "What did people ask for that we don't have?" | `top_missed_items` |
| "Who are my top customers?" | `top_customers` (incl. regulars gone quiet) |

The shop page's **Today & trends** card shows the same numbers.

## How ordering works

All rules live in `lib/tools.ts`; voice and text use the same functions.

| Situation | Result |
| --- | --- |
| Tracked stock, enough left | Added; stock taken when the order is placed |
| Tracked stock, too few / zero | Refused, with what's left and same-product alternatives |
| Stock not tracked (`qty` blank) | Added as is |
| Shop has no inventory at all | Free-text item added, order flagged "confirm availability" |
| Shop sells nothing matching | Told so; logged in `demand_misses` |
| Order cancelled | Tracked stock goes back on the shelf |

Voice: `POST /api/call/start` starts an Agora agent whose LLM calls
`POST {PUBLIC_BASE_URL}/api/tools/<tool>` with a per-call bearer token. The
token fixes the shop and the role (customer tools vs `list_orders`).

## Layout

```
app/            pages, server actions (actions.ts), API routes
lib/tools.ts    all call tools (customer + shop assistant), role-gated
lib/orders.ts   confirm / fulfil / cancel rules (shared with the shop page)
lib/phrase.ts   secret-phrase normalising and matching
lib/analytics.ts  day summary, missed items, top/lapsed customers (IST days)
lib/agent.ts    Agora agent config, prompts, tool definitions
lib/match.ts    fuzzy product matching (aliases, typos, pack sizes)
lib/store/      Store interface + MongoDB backend
seed/*.json     seed data (source of truth; edit directly)
```

`pnpm test` runs the unit tests and `pnpm typecheck` runs the type check.

## ESP32 phone line (in progress)

A Seeed XIAO ESP32-S3 plugged into the shop phone's USB-C port acts as a USB headset and
bridges real phone calls to the same Agora agent and tools. Firmware: `esp32/phone-agent`
(ESP-IDF via PlatformIO). Details and limits: `CLAUDE.md` → "ESP32 phone line".

Server side: `POST /api/device/start` starts a customer call for the shop and returns the
channel and token; the server then watches the transcript and stops the agent after a
goodbye (that hangs up the line). `POST /api/device/stop` ends it when the caller hangs up.
Server env (Vercel): `DEVICE_SECRET` (required), `DEVICE_SHOP_ID` (default: oldest shop),
`DEVICE_LANGUAGE` (default `en`).

### Settings

The build reads four keys from the repo's `.env.local` (an optional
`esp32/phone-agent/.env` overrides them; see `.env.example` there):

| Key | Value |
| --- | --- |
| `WIFI_SSID`, `WIFI_PASSWORD` | Wi-Fi the chip joins (2.4 GHz only) |
| `APP_BASE_URL` | `https://dukaan-vani.vercel.app` (no trailing slash; compiled in, so it must be stable) |
| `DEVICE_SECRET` | 16–88 chars, must equal `DEVICE_SECRET` on Vercel |

Generate a secret: `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`.
On a second machine, copy the same `DEVICE_SECRET` (don't generate a new one).

### Build and flash (Windows, Git Bash)

```bash
# PlatformIO CLI (or use the VS Code PlatformIO extension's terminal)
pip install platformio            # pio.exe lands in %APPDATA%\Python\Python3xx\Scripts
cd esp32/phone-agent

sh fetch-agora-sdk.sh             # once: downloads the Agora IoT SDK into components/agora_iot_sdk

pio run                           # build only (first build compiles all of ESP-IDF: 10-30 min)

pio device list                   # find the port: VID:PID 303A:1001 is the XIAO
# hold B (BOOT) while plugging the XIAO in, release, then:
pio run -t upload --upload-port COM7

pio device monitor -b 115200      # serial log (optional)
```

If `pio` is not on PATH, call it by full path, e.g.
`/c/Users/<you>/AppData/Roaming/Python/Python314/Scripts/pio.exe`, or `python -m platformio`.
After flashing, unplug and replug without B: the chip now appears as a USB headset.

Build tips: later builds are incremental (seconds). Excluding `~/.platformio` and the repo
folder from Windows Defender real-time scanning speeds up the first build a lot. Windows
Smart App Control can block the compiler.

### Tuning audio without rebuilding

Audio settings live on the chip (flash) and on the server, and stay in sync:

- **Website:** Admin → **Phone line** (`/admin/phone`): every setting with help text, the call
  language, and a table of recent phone calls with their audio quality (Wi-Fi signal, gaps,
  buffer, peaks) and the settings each call used.
- **Chip page** (`http://xiao-phone.local`): the same settings panel. Changes apply at once,
  even mid-call; they sync to the website after the call.

| Setting | Default | Applies | Try when |
| --- | --- | --- | --- |
| Buffer before playing / steady buffer | 240 / 200 ms | live | choppy or robotic agent voice: raise |
| Speed up speech above / drop backlog above | 400 / 1500 ms | live | long delays before the agent speaks |
| Trim delay from silences | on | live | |
| Agent volume | 100 % | live | static/distortion on loud words: lower |
| Caller volume | 100 % | live | agent misses words: raise |
| Mute caller while agent talks | 0 (off) | live | agent hears its own echo / cuts itself off: try 1500 |
| Rates offered to the phone | 8/16/32/48 kHz | after restart | try 16 kHz only |
| Agora jitter buffer | on | next call | |
| Speech needed to interrupt / pause that ends turn / voice threshold | 400 ms / 700 ms / 0.5 | next call | noisy line: raise |

Website changes reach the chip within ~20 s while it is idle, or at the start of the next call.
The chip pushes its own changes after the call. Last write wins.

### On the phone

- iPhone (USB-C): Settings → Accessibility → Touch → Call Audio Routing → **Auto-Answer Calls**.
- Watch the chip at `http://xiao-phone.local`, or join its Wi-Fi `xiao-phone-test`
  (password `agora1234`) and open `http://192.168.4.1` (call state, agent state, log).

## Not built yet

- Auto-simulate (an LLM playing callers) needs an LLM key callable from the server
- ESP32 phone line: caller ID, one shop per device secret, on-device Wi-Fi setup
- Real sign-in (simulated persona login until production)
