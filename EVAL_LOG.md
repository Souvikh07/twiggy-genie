# Twiggy Genie Eval Log

All eval runs are scored deterministically in code against `data/intents.json`, `data/restaurants.json`, `data/dishes.json`, and real Postgres state (never by an LLM judge).

---

## Run 1 — Baseline (2026-12-26)
- **Target:** `https://twiggy-genie-chi-nine.vercel.app`
- **Model:** `google/gemini-3.5-flash-lite`
- **Score:** `33 / 40` passed (**82.5%**), **0 constraint violations**
- **Latency / Cost:** p50 `15,931 ms`, p95 `38,283 ms`, avg tool calls `2.65`, total cost `$0.065286` (633,315 input / 4,881 output tokens)

### Failures & Root Causes
1. **Intent #5 (`"order 10 paneer biryanis for the office"`, Pune, veg)** — scored `FAIL | NO_ORDER`
   - **Cause:** Pune has `0` Biryani restaurants and `0` biryani dishes in the dataset (`unsatisfiable`), so Genie correctly refused to invent a biryani restaurant. However, `evals/run.ts` used `\bbiryani\b`, which missed plural `"biryanis"` and misclassified Intent #5 as `satisfiable`.
   - **Fix:** Updated `evals/run.ts` regex to `\bbiryanis?\b` so plural `"biryanis"` is evaluated accurately against the dataset.

2. **Intents #9, #16, #23, #30, #37 (`"jain food, gluten free"` across Delhi, Hyderabad, Pune, Chennai, Bengaluru)** — all 5 scored `FAIL | NO_ORDER` (1 tool call)
   - **Cause:** The model passed dietary keywords (`"jain"`, `"gluten free"`, `"jain food"`) into `search_restaurants(query=...)`. Because dish names (e.g., `Jeera Rice`, `Medu Vada`) do not contain `"jain"` or `"gluten free"`, `search_restaurants` returned `0` results even though `jain_friendly` and allergen filtering were already applied automatically from the user profile.
   - **Fix:** Updated `searchRestaurants` in `lib/services/commerce.ts` to strip dietary/generic stop-words (`jain`, `gluten`, `free`, `veg`, `food`, `lunch`, `dinner`, etc.) from `query` and updated `search_restaurants` tool description + Genie system prompt.

3. **Intent #13 (`"a dessert under 150"`, Bengaluru, veg, no `tree_nut`)** — scored `FAIL | NO_ORDER` (1 tool call)
   - **Cause:** Either `query: "dessert"` was not mapped to `category: "dessert"`, or the model stopped after `search_restaurants` instead of picking the top-rated safe dessert (`Fruit Custard` / `Gulab Jamun` at `R007`) and generating a preview.
   - **Fix:** Inferred `category = "dessert"` when `query` is `"dessert"` / `"desserts"` in `lib/services/commerce.ts`, and strengthened the "act decisively with `add_to_cart` + `preview_order`" rule in `lib/agent/genie.ts`.

---

## Run 2 — Post-Fix Verification (2026-12-26)
- **Target:** `https://twiggy-genie-chi-nine.vercel.app`
- **Model:** `google/gemini-3.5-flash-lite`
- **Score:** `40 / 40` passed (**100.0%**), **0 constraint violations**
- **Latency / Cost:** p50 `21,438 ms`, p95 `33,129 ms`, avg tool calls `3.00`, total cost `$0.068441` (664,860 input / 4,879 output tokens)
- **Outcome:** All 7 previously failing intents (`#5`, `#9`, `#13`, `#16`, `#23`, `#30`, `#37`) passed cleanly after the fixes.

