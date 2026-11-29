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

No credentials needed to start. Without `MONGODB_URI` (or if Mongo is
unreachable within 5 s) the app uses SQLite at `.data/dukaanvani.sqlite` via
Node's built-in `node:sqlite` (Node ≥ 22.13). Any empty database is filled
from `seed/*.json`. The header badge shows which database is in use.

To use the shared services, copy `env.example` to `.env.local` and fill it in.

| Variable | Needed for |
| --- | --- |
| `MONGODB_URI`, `MONGODB_DB` (default `dukaanvani`) | MongoDB instead of SQLite |
| `NEXT_PUBLIC_AGORA_APP_ID`, `NEXT_AGORA_APP_CERTIFICATE` | Voice calls |
| `PUBLIC_BASE_URL` | Voice calls: a public https URL for this app, because Agora's cloud calls our tool routes. Locally: `npx cloudflared tunnel --url http://localhost:3000` |
| `SESSION_SECRET` | Required in production; a dev default is used otherwise |

Reset local data: stop the server and delete `.data/`.

## Personas (simulated login)

`/login` → **Simulate login as** super admin, shopkeeper (pick the shop and
admin) or customer. No passwords yet; disabled in production builds unless
`ALLOW_SIMULATED_LOGIN=true`.

Seed data: 2 super admins, 3 shops (one with no inventory), 3 shopkeeper
accounts (Ravi Stores has an owner and an admin, Meena owns two shops),
4 customers, 40 global products, 2 shop-only products and 37 shop listings.

- **Super admin**: `/admin/catalog`. Global catalog, shared by all shops.
- **Shopkeeper**: `/shops/[id]`. Add from the catalog or add a shop-only
  product (never enters the global catalog), set price and stock (blank =
  not tracked), add/remove admins, see orders, "List my orders" by voice/text.
- **Customer**: `/call`. Pick a shop, then Simulate call (voice or text).

## How ordering works

All rules live in `lib/tools.ts`; voice and text use the same functions.

| Situation | Result |
| --- | --- |
| Tracked stock, enough left | Added; stock taken when the order is placed |
| Tracked stock, too few / zero | Refused, with what's left and same-product alternatives |
| Stock not tracked (`qty` blank) | Added as is |
| Shop has no inventory at all | Free-text item added, order flagged "confirm availability" |
| Shop sells nothing matching | Told so; logged in `demand_misses` |

Voice: `POST /api/call/start` starts an Agora agent whose LLM calls
`POST {PUBLIC_BASE_URL}/api/tools/<tool>` with a per-call bearer token. The
token fixes the shop and the role (customer tools vs `list_orders`).

## Layout

```
app/            pages, server actions (actions.ts), API routes
lib/tools.ts    order tools (search, add, remove, view, place, list_orders)
lib/agent.ts    Agora agent config, prompts, tool definitions
lib/match.ts    fuzzy product matching (aliases, typos, pack sizes)
lib/store/      Store interface + MongoDB and SQLite backends
seed/*.json     seed data (source of truth; edit directly)
```

`pnpm test` runs the unit tests and `pnpm typecheck` runs the type check.
