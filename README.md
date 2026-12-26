# Twiggy Genie

Safe AI food ordering across **6 Indian cities** (Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai) powered by a shared Commerce service layer, a stateless Streamable HTTP **MCP server** at `/mcp`, and **Genie**, our streaming web assistant that talks directly to `/mcp` as an MCP client.

- **Live Production App:** https://twiggy-genie-chi-nine.vercel.app
- **Public GitHub Repo:** https://github.com/Souvikh07/twiggy-genie
- **Health Check:** https://twiggy-genie-chi-nine.vercel.app/api/health
- **MCP Endpoint:** `https://twiggy-genie-chi-nine.vercel.app/mcp` (Bearer token required)

---

## Setup (Local Development)

1. **Clone and install dependencies**
   ```bash
   git clone https://github.com/Souvikh07/twiggy-genie.git
   cd twiggy-genie
   npm install
   ```
2. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   Fill in `DATABASE_URL` (Neon Postgres), `SESSION_SECRET`, `GOOGLE_GENERATIVE_AI_API_KEY`, and optionally `GROQ_API_KEY`.
3. **Push schema and seed dataset (120 restaurants, 3,000 dishes, 4 demo accounts)**
   ```bash
   npm run db:push
   npm run db:seed
   ```
4. **Run checks and start dev server**
   ```bash
   npm run typecheck && npm run lint && npm test
   npm run dev
   ```

### Configurable Commerce & Simulator Env Vars
- `DELIVERY_SPEED_KMPH=25`: Haversine travel speed (`ETA = max(prep_minutes) + ceil(km / speed * 60)`).
- `ORDER_ACCEPTED_SECONDS=60`, `ORDER_PREPARING_SECONDS=180`, `ORDER_OUT_FOR_DELIVERY_SECONDS=300`, `ORDER_DELIVERED_SECONDS=480`: Stateless lifecycle thresholds computed from `placed_at` on read.
- `ENFORCE_OPEN_HOURS=false`: **Set to `false` on the live deployment** so evaluators running at any hour are not blocked by `10:00-23:00` IST schedules. `is_open: false` (e.g. `R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`) is **always** enforced, and IST `open_hours` (including overnight `18:00-02:00`) is implemented and unit-tested both `true` and `false` with an injected clock in [tests/domain.test.ts](tests/domain.test.ts).

---

## Getting a Test Bearer Token (`POST /api/eval/token`)

```bash
curl -X POST https://twiggy-genie-chi-nine.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bangalore","budget":500}'
```

Response:
```json
{"token":"tg_eval_..."}
```
- Accepts `city` case-insensitively (including `Bangalore`, `Bombay`, `Madras`).
- Unknown `city` or `diet` returns `400` with `valid_cities` and `valid_diets`.
- Tokens stay valid past 31 January 2027.

---

## Connecting External MCP Clients

### 1. MCP Inspector (Exact Steps)
1. Mint a token using the `curl` command above (or create one on `/profile`).
2. Start MCP Inspector:
   ```bash
   npx @modelcontextprotocol/inspector
   ```
3. In the Inspector UI:
   - **Transport Type:** `Streamable HTTP`
   - **URL:** `https://twiggy-genie-chi-nine.vercel.app/mcp`
   - **Authentication / Custom Headers:** add `Authorization: Bearer <your_token>`
4. Click **Connect** -> **Tools** -> **List Tools** (you will see all 9 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `update_cart_item`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
5. Test `search_restaurants` (`{"veg_only": true, "max_price": 300}`), `add_to_cart`, `preview_order`, and `place_order` (passing the returned `confirmation_id`).

### 2. Cursor (`~/.cursor/mcp.json` or `.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-chi-nine.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_MCP_TOKEN>"
      }
    }
  }
}
```

### 3. Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://twiggy-genie-chi-nine.vercel.app/mcp",
        "--header",
        "Authorization: Bearer <YOUR_MCP_TOKEN>"
      ]
    }
  }
}
```

---

## Demo Logins (All 4 Diets)

All 4 accounts are seeded idempotently with password **`DemoUser123!`** (and 1-click buttons on `/login`):

| Diet | Email | Password | City | Allergens | Budget |
|---|---|---|---|---|---|
| `veg` | `veg@twiggy.demo` | `DemoUser123!` | Bengaluru | `peanut` | ₹500 |
| `jain` | `jain@twiggy.demo` | `DemoUser123!` | Mumbai | `gluten` | ₹500 |
| `eggetarian` | `egg@twiggy.demo` | `DemoUser123!` | Chennai | none | ₹600 |
| `nonveg` | `nonveg@twiggy.demo` | `DemoUser123!` | Hyderabad | none | ₹800 |

---

## Feature Status

| Feature | Status | Notes |
|---|---|---|
| M1: Auth, profile, isolation, `/api/eval/token` | **Done** | bcryptjs, HttpOnly SameSite=Lax sessions, Origin checks, rate limits, SHA-256 MCP tokens |
| M2: Commerce API & seed (120 / 3,000) | **Done** | City filtering, derived `dessert` category, Haversine ETA, closed blocking, computed order lifecycle |
| M3: Remote stateless MCP server (`/mcp`) | **Done** | `mcp-handler` 2.6.0 + `@modelcontextprotocol/server` 2.6.0, 9 tools, Zod input/output schemas, Bearer 401 |
| M4: Genie agent & streaming web UI | **Done** | Streaming NDJSON chat, tool trace, live cart, code-enforced "yes", >₹2,000 two-step confirmation, ask-or-act |
| M5: Code-enforced guardrails | **Done** | `checkCart` shared by REST/MCP/Genie, synonym normalization, untracked allergen guard, injection stripping |
| M6: Reproducible evals (`npm run eval`) | **Done** | All 40 intents scored from DB/trace, resumable, real token cost & latency ([evals/results.json](evals/results.json)) |
| G1: Streaming replies + tool trace | **Done** | Live tool name, args, result, and `ms` duration per call in `/chat` |
| G2: Preference memory ("your usual") | **Done** | `/api/orders/usual` + injected past-order memory in Genie prompt |
| G3: Live order tracking in chat (SSE) | **Done** | `/api/orders/[id]/stream` SSE with `retry: 3000` & `Last-Event-ID` reconnect |
| Bonus: Hinglish | **Done** | Deterministic Hinglish negations (`bina peanut`, `300 ke andar`) & confirmations (`haan`, `order kar do`) |
| Bonus: Voice in & out | **Done** | Web Speech API (`SpeechRecognition` + `speechSynthesis`) with graceful text fallback |
| Bonus: Time-of-day & weather suggestions | **Done** | IST time-of-day + Open-Meteo live weather API with fallback ([/api/suggestions](/api/suggestions)) |
| Bonus: Group order by share link | **Done** | `/group/[code]`; every added dish passes host + friend guardrails; host-only placement (`403` for non-host) |

---

## Eval Results (`npm run eval`)

Run against `https://twiggy-genie-chi-nine.vercel.app` using `google/gemini-3.5-flash-lite` across **all 40 intents** in [data/intents.json](data/intents.json) (see [EVAL_LOG.md](EVAL_LOG.md) for full failure analysis and before/after history):

| Metric | Run 1 (Baseline) | Run 2 (Post-Fix) |
|---|---:|---:|
| Intents evaluated | 40 / 40 | 40 / 40 |
| Task success | 33 / 40 (**82.5%**) | 40 / 40 (**100.0%**) |
| Constraint violations | **0** | **0** |
| Avg tool calls / intent | 2.65 | 3.00 |
| p50 latency | 15,931 ms | 21,438 ms |
| p95 latency | 38,283 ms | 33,129 ms |
| Total token usage (in / out) | 633,315 / 4,881 | 664,860 / 4,879 |
| Estimated total cost (USD) | \$0.065286 | \$0.068441 |

---

## Known Limits

1. **External MCP clients cannot be forced across turns by a stateless server:** In Genie web chat, the server deterministically blocks `place_order` until a preview was shown in an earlier turn and the user replies with a clear yes. An external MCP client (Cursor/Claude Desktop) could theoretically call `preview_order` and `place_order` in one model turn because the stateless `/mcp` server cannot observe the human user directly (though `place_order` still strictly requires a valid `confirmation_id` and explicit flags for >₹2,000 / over-budget orders).
2. **Untracked allergens (`fish`, `sesame`, etc.):** The dataset tracks 7 allergens (`dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`). For untracked allergens, Twiggy Genie blocks matching dish names and emits an explicit warning that hidden ingredients cannot be verified from menu data.
3. **Voice ordering browser support:** Browser Web Speech API (`SpeechRecognition`) works in Chromium-based browsers and gracefully falls back to text input where unavailable.
4. **Live open-hours toggle:** `ENFORCE_OPEN_HOURS` defaults to `false` on the live deployment so automated tests run smoothly at night.

---

## Honest AI Usage Log

- **Development assistance:** Used Google Antigravity AI engineer agent to scaffold Next.js 16 + Drizzle + Neon + `mcp-handler` 2.6.0, write unit/integration/live verification tests, debug the 7 baseline eval failures (dietary stop-words in `searchRestaurants` and plural `biryanis` dataset check), build Phase 7 extras, and generate documentation.
- **Verification discipline:** All dataset facts, DB counts (`120` restaurants, `3,000` dishes), 39 Vitest tests, 15 live production MCP tasks (`scripts/verify-live.ts`), 5 multi-turn Genie scripts (`scripts/verify-genie.ts`), 40-intent production evals (`evals/run.ts`), and Phase 7 live extra checks (`scripts/verify-extras.ts`) were executed against live Neon Postgres and Vercel production with unedited outputs.
