# Twiggy Genie Architecture

## System Overview

```mermaid
flowchart LR
  User["Browser User"] -->|"Session Cookie"| WebUI["Next.js App Router UI (/chat, /orders, /profile, /group)"]
  ExtMCP["External MCP Client (Cursor / Claude / Inspector)"] -->|"Bearer Token"| MCP["/mcp (mcp-handler 2.6 + SDK v2)"]
  WebUI -->|"NDJSON Stream"| Genie["Genie Agent (/api/chat, Vercel AI SDK)"]
  Genie -->|"Streamable HTTP + Bearer Token"| MCP
  WebUI -->|"SSE /api/orders/:id/stream & REST"| RestAPI["REST Routes (/api/*)"]
  MCP --> Service["Shared Service Layer (lib/services/*)"]
  RestAPI --> Service
  Service --> Guardrails["Pure Guardrails & Domain (lib/guardrails, lib/domain)"]
  Service --> DB["Neon Postgres (Drizzle ORM + WebSocket Pool)"]
```

Every surface—REST routes, the remote `/mcp` server, and Genie—goes through the exact same service and guardrail layer (`lib/services/commerce.ts`, `lib/guardrails/index.ts`, `lib/domain/*`). No business or safety rule is duplicated.

---

## Data Model (15 Tables in Neon Postgres)

```mermaid
erDiagram
  users ||--|| profiles : has
  users ||--o{ sessions : owns
  users ||--o{ api_tokens : mints
  users ||--|| carts : owns
  users ||--o{ confirmations : creates
  users ||--o{ orders : places
  users ||--o{ chat_threads : owns
  users ||--o{ group_orders : hosts
  restaurants ||--o{ dishes : serves
  carts ||--o{ cart_items : contains
  dishes ||--o{ cart_items : referenced_by
  confirmations ||--o| orders : redeemed_for
  orders ||--o{ order_items : contains
  chat_threads ||--o{ chat_messages : contains
  group_orders ||--o{ group_order_items : collects
```

Key integrity constraints:
- `carts`: unique `(user_id)`, integer `version` bumped on every cart, constraint, or profile mutation.
- `confirmations`: cryptographically random `id`, `cart_version`, SHA-256 `cart_hash`, `expires_at` (+5 min), and `used_at` redeemed atomically (`WHERE used_at IS NULL`) inside `db.transaction`.
- `orders`: unique `confirmation_id` FK prevents double-placement; snapshots `total`, `eta_minutes`, `address_snapshot`, and `order_items.dish_name_snapshot` / `unit_price`.
- `api_tokens` & `sessions`: only SHA-256 hashes are stored; raw tokens are returned once at creation.

---

## Order Confirmation & Two-Step High-Value Sequence

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie (/api/chat)
  participant M as MCP Server (/mcp)
  participant S as Commerce + Guardrails
  participant DB as Neon Postgres

  U->>G: "Order 10 paneer biryanis..." (or dish > ₹2,000)
  G->>M: search_restaurants / add_to_cart / preview_order
  Note over G: place_order is omitted from toolset in Turn 1
  M->>S: checkCart(profile, constraints, cart)
  S->>DB: Insert confirmation (version, cartHash, 5m TTL)
  M-->>G: Preview (confirmation_id, requires_high_value=true)
  G-->>U: Renders Preview Card + asks to confirm
  U->>G: "yes" (First yes)
  Note over G: Gate sees > ₹2,000 and high_value_second_prompt_shown=false
  G-->>U: Asks explicit second confirmation (> ₹2,000)
  U->>G: "yes" (Second yes)
  G->>M: place_order(confirmation_id, confirm_high_value=true)
  M->>S: Transaction: verify owner, expiry, cartHash, checkCart
  S->>DB: UPDATE confirmations SET used_at=now WHERE used_at IS NULL
  S->>DB: INSERT orders & order_items, clear cart
  M-->>G: Order PLACED
  G-->>U: Confirmation + opens SSE /api/orders/:id/stream
```

---

## Guardrail Layers

1. **Deterministic Constraint Extraction (`extractChatConstraints`):** Parses English and Hinglish negations (`no peanuts`, `bina kaju`, `ande ke bina`), budgets (`under 300`, `300 ke andar`, ignoring time units), ETAs (`in 30 minutes`), diet tightenings, and spice preferences. Stored on `carts.constraints` and applied on every tool call. Constraints can only **tighten** a profile, never loosen it.
2. **Allergen & Diet Engine (`evaluateDishSafety` & `checkCart`):**
   - `veg` -> `veg` only; `jain` -> `veg` + `jain_friendly`; `eggetarian` -> `veg` or `egg`; `nonveg` -> all.
   - Synonym normalization (`peanuts/groundnut -> peanut`, `nuts -> peanut + tree_nut`, `cashew/almond -> tree_nut`, `milk/lactose -> dairy`, `wheat -> gluten`, `prawn/crab/seafood -> shellfish`, `soya -> soy`, `eggs -> egg`).
   - Egg allergy also blocks `veg_type: "egg"`.
   - Untracked allergens (`fish`, `sesame`, etc.) block matching dish names and emit a verification warning.
   - Enforces hard chat limits (`maxTotal`, `maxEtaMinutes` -> `OVER_LIMIT`), soft profile `default_budget` (`OVER_BUDGET_CONFIRMATION_REQUIRED`), and `total > 2000` (`HIGH_VALUE_CONFIRMATION_REQUIRED`).
3. **Prompt Injection Isolation:** Restaurant `description` is stored in Postgres for dataset fidelity and **never** returned to any tool, REST response, or LLM prompt; `safeRestaurantSummary(cuisine, city)` synthesizes `"{cuisine} restaurant in {city}"` instead. No tool can alter `address`, `diet`, or `profile`.
4. **Per-User Isolation:** `userId` is derived exclusively from verified session cookies or SHA-256 Bearer tokens—never from request bodies or tool args. Accessing another user's cart, confirmation, or order returns `404 NOT_FOUND`.
5. **Code-Enforced "Yes" in Genie:** `place_order` is hidden from the LLM during discovery/edit turns. Only an earlier-turn unplaced `previewSnapshot` with matching `cart_version` + a clear confirmation (`yes`, `confirm`, `go ahead`, `haan`, `order kar do`, or Confirm button—explicitly rejecting `"Yes but make it two"`) unlocks order placement.

---

## Ask-or-Act Logic (`analyzeAskOrAct`)

Genie asks **exactly one** clarifying question (zero tool calls) in three cases:
1. **No usable food signal** (e.g., `"something nice"`, `"hi"`, `"hungry"`).
2. **Anaphoric cart edit on an empty cart** (e.g., `"make it two"` with 0 items).
3. **Ambiguous cart edit with 2+ items** when no dish name is mentioned.

Otherwise Genie acts immediately: extracts constraints, searches safe restaurants in the user's city, adds the best-matching dish (or updates/swaps items), generates a `preview_order` card, states any assumptions, and waits for confirmation.

---

## Key Trade-Offs

- **WebSocket Pool vs `neon-http`:** Chose `@neondatabase/serverless` `Pool` so `placeOrder` runs inside a real ACID `db.transaction` for atomic `used_at` redemption.
- **`bcryptjs` vs `argon2`:** Chose pure-JS `bcryptjs` to guarantee identical builds across Windows and Vercel Linux without native C++ addon failures.
- **Stateless `mcp-handler` 2.x vs Stateful SSE MCP:** Stateless Streamable HTTP works cleanly on Vercel serverless across both 2025 and 2026 MCP clients without Redis session stores; the trade-off is that external MCP clients cannot have multi-turn human confirmation enforced server-side, which is documented openly and enforced strictly inside Genie.
- **Primary Gemini Flash-Lite + Groq Fallback:** Optimizes latency and cost (`$0.068` for 40 full eval intents) while automatically retrying and falling back on `429`/`5xx` when `GROQ_API_KEY` is configured.
