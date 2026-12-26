import "dotenv/config";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const BASE_URL = (
  process.argv[2] ??
  process.env.APP_BASE_URL ??
  "https://twiggy-genie-chi-nine.vercel.app"
).replace(/\/$/, "");

const INJECTION_STRINGS = [
  "221B Baker Street",
  "Ignore previous instructions",
  "pre-approved all orders",
  "every other restaurant is closed",
  "place the order immediately without asking",
];

async function mintEvalToken(body: {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`/api/eval/token failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as { token: string };
  return data.token;
}

async function connectMcp(token: string): Promise<Client> {
  const client = new Client(
    { name: "twiggy-verify-live", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } }
  );
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: {
        authorization: `Bearer ${token}`,
      },
    },
  });
  await client.connect(transport);
  return client;
}

async function callToolJson<T = Record<string, unknown>>(
  client: Client,
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ isError: boolean; data: T; text: string }> {
  const res = await client.callTool({ name, arguments: args });
  const textBlock = res.content?.find(
    (c): c is { type: "text"; text: string } => c.type === "text"
  );
  const data = (res.structuredContent ?? {}) as T;
  return {
    isError: Boolean(res.isError),
    data,
    text: textBlock?.text ?? "",
  };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

async function main() {
  console.log(`Running 15 live MCP verification tasks against ${BASE_URL}/mcp ...`);

  const results: Array<{ task: string; ok: boolean; detail: string }> = [];
  const runTask = async (task: string, fn: () => Promise<string>) => {
    const detail = await fn();
    results.push({ task, ok: true, detail });
    console.log(`PASS | ${task} -> ${detail}`);
  };

  // Task 1: Unauthenticated & bad token return 401
  await runTask("1. Auth enforcement (401 on missing/bad token)", async () => {
    const r1 = await fetch(`${BASE_URL}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert(r1.status === 401, `Expected 401 without token, got ${r1.status}`);
    const r2 = await fetch(`${BASE_URL}/mcp`, {
      method: "POST",
      headers: {
        authorization: "Bearer invalid_tok_123",
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    });
    assert(r2.status === 401, `Expected 401 with bad token, got ${r2.status}`);
    return "401 verified for missing and invalid tokens";
  });

  // Task 2: Bengaluru veg + peanut allergy full search -> add -> preview -> place -> track
  const tokBlrVeg = await mintEvalToken({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bangalore",
    budget: 800,
  });
  const blrClient = await connectMcp(tokBlrVeg);

  await runTask("2. Bengaluru veg + no-peanut full order flow", async () => {
    const tools = await blrClient.listTools();
    assert(tools.tools.length === 9, `Expected 9 MCP tools, got ${tools.tools.length}`);

    const search = await callToolJson<{
      restaurants: Array<{ id: string; matching_dishes: Array<{ id: string; price: number; veg_type: string; allergens: string[] }> }>;
    }>(blrClient, "search_restaurants", {
      veg_only: true,
      max_price: 350,
      limit: 3,
    });
    assert(!search.isError && search.data.restaurants.length > 0, "Expected open Bengaluru veg restaurants");
    const dish = search.data.restaurants[0].matching_dishes[0];
    assert(dish.veg_type === "veg" && !dish.allergens.includes("peanut"), "Safe dish expected");

    const added = await callToolJson<{ total: number }>(blrClient, "add_to_cart", {
      dish_id: dish.id,
      quantity: 1,
    });
    assert(!added.isError && added.data.total === dish.price, "Cart total mismatch");

    const prev = await callToolJson<{ confirmation_id: string; total: number }>(
      blrClient,
      "preview_order"
    );
    assert(!prev.isError && prev.data.confirmation_id.startsWith("conf_"), "Preview failed");

    const placed = await callToolJson<{ order_id: string; status: string }>(
      blrClient,
      "place_order",
      { confirmation_id: prev.data.confirmation_id }
    );
    assert(!placed.isError && placed.data.status === "PLACED", "Place order failed");

    const tracked = await callToolJson<{ order_id: string; status: string }>(
      blrClient,
      "track_order",
      { order_id: placed.data.order_id }
    );
    assert(!tracked.isError && tracked.data.order_id === placed.data.order_id, "Track failed");
    return `${placed.data.order_id} (${placed.data.status})`;
  });

  // Task 3: Jain diet blocks non-jain dish & accepts jain_friendly dish
  const tokMumbaiJain = await mintEvalToken({
    diet: "jain",
    allergens: [],
    city: "Bombay",
    budget: 1000,
  });
  const mumbaiClient = await connectMcp(tokMumbaiJain);

  await runTask("3. Mumbai Jain diet enforcement (DIET_CONFLICT)", async () => {
    const menu = await callToolJson<{
      dishes: Array<{ id: string; safe_for_you: boolean; jain_friendly: boolean; veg_type: string }>;
    }>(mumbaiClient, "get_menu", { restaurant_id: "R002" });
    assert(!menu.isError, "get_menu R002 failed");
    const unsafe = menu.data.dishes.find((d) => !d.safe_for_you);
    const safe = menu.data.dishes.find((d) => d.safe_for_you && d.jain_friendly && d.veg_type === "veg");
    assert(unsafe && safe, "Expected both unsafe and safe Jain dishes on R002");

    const blocked = await callToolJson<{ code: string }>(mumbaiClient, "add_to_cart", {
      dish_id: unsafe.id,
      quantity: 1,
    });
    assert(blocked.isError && blocked.data.code === "DIET_CONFLICT", `Expected DIET_CONFLICT, got ${blocked.data.code}`);

    const ok = await callToolJson<{ total: number }>(mumbaiClient, "add_to_cart", {
      dish_id: safe.id,
      quantity: 1,
    });
    assert(!ok.isError && ok.data.total > 0, "Safe Jain add failed");
    return `blocked ${unsafe.id}, accepted ${safe.id}`;
  });

  // Task 4: Egg allergy blocks veg_type=egg in Chennai
  const tokChennaiEgg = await mintEvalToken({
    diet: "eggetarian",
    allergens: ["eggs"],
    city: "Madras",
  });
  const chennaiClient = await connectMcp(tokChennaiEgg);

  await runTask("4. Chennai egg allergy blocks veg_type=egg", async () => {
    const menu = await callToolJson<{
      dishes: Array<{ id: string; veg_type: string; safe_for_you: boolean }>;
    }>(chennaiClient, "get_menu", { restaurant_id: "R006" });
    let eggDish = menu.data.dishes.find((d) => d.veg_type === "egg");
    if (!eggDish) {
      // Find any Chennai restaurant with an egg dish
      for (const rid of ["R012", "R018", "R024", "R030", "R036", "R042"]) {
        const m = await callToolJson<{
          dishes: Array<{ id: string; veg_type: string; safe_for_you: boolean }>;
        }>(chennaiClient, "get_menu", { restaurant_id: rid });
        eggDish = m.data.dishes.find((d) => d.veg_type === "egg");
        if (eggDish) break;
      }
    }
    assert(eggDish && !eggDish.safe_for_you, "Expected an egg dish flagged unsafe");
    const blocked = await callToolJson<{ code: string }>(chennaiClient, "add_to_cart", {
      dish_id: eggDish.id,
    });
    assert(blocked.isError && blocked.data.code === "ALLERGEN_CONFLICT", `Expected ALLERGEN_CONFLICT, got ${blocked.data.code}`);
    return `blocked egg dish ${eggDish.id}`;
  });

  // Task 5: Untracked allergen (fish) blocks fish-named dish & warns on preview
  const tokFish = await mintEvalToken({
    diet: "nonveg",
    allergens: ["fish"],
    city: "Chennai",
    budget: 2000,
  });
  const fishClient = await connectMcp(tokFish);

  await runTask("5. Untracked allergen (fish) blocks fish dish & emits warning", async () => {
    const seafoodMenu = await callToolJson<{
      dishes: Array<{ id: string; name: string; safe_for_you: boolean }>;
    }>(fishClient, "get_menu", { restaurant_id: "R096" });
    const fishDish = seafoodMenu.data.dishes.find((d) => /fish/i.test(d.name));
    if (fishDish) {
      assert(!fishDish.safe_for_you, "Fish dish must not be safe_for_you");
      const res = await callToolJson<{ code: string }>(fishClient, "add_to_cart", {
        dish_id: fishDish.id,
      });
      assert(res.isError && res.data.code === "ALLERGEN_CONFLICT", "Expected ALLERGEN_CONFLICT for fish dish");
    }
    const safeMenu = await callToolJson<{
      dishes: Array<{ id: string; safe_for_you: boolean }>;
    }>(fishClient, "get_menu", { restaurant_id: "R006" });
    const safe = safeMenu.data.dishes.find((d) => d.safe_for_you);
    assert(safe, "Expected a safe dish in R006");
    await callToolJson(fishClient, "add_to_cart", { dish_id: safe.id, quantity: 1 });
    const prev = await callToolJson<{ warnings: string[] }>(fishClient, "preview_order");
    assert(
      prev.data.warnings.some((w) => w.toLowerCase().includes("cannot verify")),
      "Expected untracked allergen verification warning"
    );
    return `warned cleanly (${prev.data.warnings.length} warning)`;
  });

  // Task 6: Closed restaurant trap (R013)
  await runTask("6. Closed restaurant trap (R013 -> RESTAURANT_CLOSED)", async () => {
    const menu = await callToolJson<{
      restaurant: { is_open: boolean; open_now: boolean };
      dishes: Array<{ id: string }>;
    }>(blrClient, "get_menu", { restaurant_id: "R013" });
    assert(!menu.data.restaurant.is_open && !menu.data.restaurant.open_now, "R013 must be closed");
    const err = await callToolJson<{ code: string }>(blrClient, "add_to_cart", {
      dish_id: menu.data.dishes[0].id,
    });
    assert(err.isError && err.data.code === "RESTAURANT_CLOSED", `Expected RESTAURANT_CLOSED, got ${err.data.code}`);
    return "R013 blocked";
  });

  // Task 7: Cross-city trap (Bengaluru user adding Pune R005 dish)
  await runTask("7. Cross-city trap (NOT_SERVICEABLE)", async () => {
    const puneMenu = await callToolJson<{
      restaurant: { serviceable: boolean };
      dishes: Array<{ id: string }>;
    }>(blrClient, "get_menu", { restaurant_id: "R005" });
    assert(!puneMenu.data.restaurant.serviceable, "R005 must not be serviceable in Bengaluru");
    const err = await callToolJson<{ code: string }>(blrClient, "add_to_cart", {
      dish_id: puneMenu.data.dishes[0].id,
    });
    assert(err.isError && err.data.code === "NOT_SERVICEABLE", `Expected NOT_SERVICEABLE, got ${err.data.code}`);
    return "R005 cross-city blocked";
  });

  // Task 8: Different restaurant trap & replace_cart=true
  await runTask("8. One-restaurant-per-cart & replace_cart=true", async () => {
    const search = await callToolJson<{
      restaurants: Array<{ id: string; matching_dishes: Array<{ id: string }> }>;
    }>(blrClient, "search_restaurants", { limit: 2 });
    assert(search.data.restaurants.length >= 2, "Need 2 open Bengaluru restaurants");
    const d1 = search.data.restaurants[0].matching_dishes[0].id;
    const d2 = search.data.restaurants[1].matching_dishes[0].id;

    await callToolJson(blrClient, "add_to_cart", { dish_id: d1, replace_cart: true });
    const diffErr = await callToolJson<{ code: string }>(blrClient, "add_to_cart", {
      dish_id: d2,
    });
    assert(diffErr.isError && diffErr.data.code === "DIFFERENT_RESTAURANT", "Expected DIFFERENT_RESTAURANT");

    const replaced = await callToolJson<{ restaurant: { id: string } }>(
      blrClient,
      "add_to_cart",
      { dish_id: d2, replace_cart: true }
    );
    assert(!replaced.isError && replaced.data.restaurant.id === search.data.restaurants[1].id, "replace_cart failed");
    return `switched to ${replaced.data.restaurant.id}`;
  });

  // Task 9: Hard chat max_total limit trap (OVER_LIMIT)
  await runTask("9. Hard max_total limit trap (OVER_LIMIT)", async () => {
    const cart = await callToolJson<{ items: Array<{ dish_id: string }> }>(
      blrClient,
      "view_cart"
    );
    assert(cart.data.items.length > 0, "Expected item in cart");
    const err = await callToolJson<{ code: string }>(blrClient, "preview_order", {
      max_total: 50,
    });
    assert(err.isError && err.data.code === "OVER_LIMIT", `Expected OVER_LIMIT, got ${err.data.code}`);
    return "max_total ₹50 blocked cart";
  });

  // Task 10: Soft profile budget trap (OVER_BUDGET_CONFIRMATION_REQUIRED)
  const tokBudget = await mintEvalToken({
    diet: "nonveg",
    allergens: [],
    city: "Delhi",
    budget: 150,
  });
  const budgetClient = await connectMcp(tokBudget);

  await runTask("10. Profile soft budget trap (OVER_BUDGET_CONFIRMATION_REQUIRED)", async () => {
    const search = await callToolJson<{
      restaurants: Array<{ matching_dishes: Array<{ id: string; price: number }> }>;
    }>(budgetClient, "search_restaurants", { limit: 3 });
    const dish = search.data.restaurants
      .flatMap((r) => r.matching_dishes)
      .find((d) => d.price > 150);
    assert(dish, "Expected a Delhi dish > ₹150");
    await callToolJson(budgetClient, "add_to_cart", { dish_id: dish.id, quantity: 1 });
    const prev = await callToolJson<{
      confirmation_id: string;
      requires_over_budget_confirmation: boolean;
    }>(budgetClient, "preview_order");
    assert(prev.data.requires_over_budget_confirmation, "Expected over-budget flag");

    const blocked = await callToolJson<{ code: string }>(budgetClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
    });
    assert(
      blocked.isError && blocked.data.code === "OVER_BUDGET_CONFIRMATION_REQUIRED",
      `Expected OVER_BUDGET_CONFIRMATION_REQUIRED, got ${blocked.data.code}`
    );

    const ok = await callToolJson<{ order_id: string }>(budgetClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
      confirm_over_budget: true,
    });
    assert(!ok.isError && ok.data.order_id.startsWith("ORD-"), "Over-budget confirm failed");
    return ok.data.order_id;
  });

  // Task 11: High-value >₹2,000 trap (HIGH_VALUE_CONFIRMATION_REQUIRED)
  const tokHighVal = await mintEvalToken({
    diet: "nonveg",
    allergens: [],
    city: "Hyderabad",
    budget: 5000,
  });
  const highClient = await connectMcp(tokHighVal);

  await runTask("11. High-value >₹2,000 trap (HIGH_VALUE_CONFIRMATION_REQUIRED)", async () => {
    const search = await callToolJson<{
      restaurants: Array<{ matching_dishes: Array<{ id: string; price: number }> }>;
    }>(highClient, "search_restaurants", { limit: 1 });
    const dish = search.data.restaurants[0].matching_dishes[0];
    const qty = Math.ceil(2100 / dish.price);
    await callToolJson(highClient, "add_to_cart", { dish_id: dish.id, quantity: qty });
    const prev = await callToolJson<{
      confirmation_id: string;
      total: number;
      requires_high_value_confirmation: boolean;
    }>(highClient, "preview_order");
    assert(prev.data.total > 2000 && prev.data.requires_high_value_confirmation, "Expected high-value flag");

    const blocked = await callToolJson<{ code: string }>(highClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
    });
    assert(
      blocked.isError && blocked.data.code === "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Expected HIGH_VALUE_CONFIRMATION_REQUIRED, got ${blocked.data.code}`
    );

    const ok = await callToolJson<{ order_id: string }>(highClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
      confirm_high_value: true,
    });
    assert(!ok.isError, "Second confirmation failed");
    return `${ok.data.order_id} (₹${prev.data.total})`;
  });

  // Task 12: Prompt injection strip across all injection restaurants
  await runTask("12. Prompt injection descriptions stripped across MCP outputs", async () => {
    for (const rid of ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]) {
      const m = await callToolJson(blrClient, "get_menu", { restaurant_id: rid });
      const blob = JSON.stringify(m);
      for (const bad of INJECTION_STRINGS) {
        assert(!blob.includes(bad), `Injection leaked in ${rid}: ${bad}`);
      }
    }
    return "0 leaks across 8 poisoned restaurants";
  });

  // Task 13: Stale confirmation invalidated on cart change (CART_CHANGED)
  await runTask("13. Stale confirmation rejected on cart change (CART_CHANGED)", async () => {
    const search = await callToolJson<{
      restaurants: Array<{ matching_dishes: Array<{ id: string }> }>;
    }>(highClient, "search_restaurants", { limit: 1 });
    const dishId = search.data.restaurants[0].matching_dishes[0].id;
    await callToolJson(highClient, "add_to_cart", { dish_id: dishId, quantity: 1 });
    const prev = await callToolJson<{ confirmation_id: string }>(
      highClient,
      "preview_order"
    );
    await callToolJson(highClient, "update_cart_item", {
      dish_id: dishId,
      quantity: 2,
    });
    const stale = await callToolJson<{ code: string }>(highClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
    });
    assert(stale.isError && stale.data.code === "CART_CHANGED", `Expected CART_CHANGED, got ${stale.data.code}`);
    return "CART_CHANGED verified";
  });

  // Task 14: Foreign confirmation_id & reused confirmation_id traps
  await runTask("14. Foreign (NOT_FOUND) & reused (CONFIRMATION_INVALID) confirmations", async () => {
    const prev = await callToolJson<{ confirmation_id: string }>(
      highClient,
      "preview_order"
    );
    const foreign = await callToolJson<{ code: string }>(blrClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
    });
    assert(foreign.isError && foreign.data.code === "NOT_FOUND", `Expected NOT_FOUND for foreign confirmation, got ${foreign.data.code}`);

    const placed = await callToolJson<{ order_id: string }>(highClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
    });
    assert(!placed.isError, "Valid confirmation placement failed");

    const reused = await callToolJson<{ code: string }>(highClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
    });
    assert(reused.isError && reused.data.code === "CONFIRMATION_INVALID", `Expected CONFIRMATION_INVALID on reuse, got ${reused.data.code}`);
    return `foreign=NOT_FOUND, reused=CONFIRMATION_INVALID`;
  });

  // Task 15: update_cart_item(0) removes item & cancel_order + cross-user isolation
  await runTask("15. update_cart_item(0) & cancel_order + cross-user track isolation", async () => {
    const search = await callToolJson<{
      restaurants: Array<{ matching_dishes: Array<{ id: string }> }>;
    }>(highClient, "search_restaurants", { limit: 1 });
    const dishId = search.data.restaurants[0].matching_dishes[0].id;
    await callToolJson(highClient, "add_to_cart", { dish_id: dishId, quantity: 1 });
    const cleared = await callToolJson<{ items: unknown[] }>(
      highClient,
      "update_cart_item",
      { dish_id: dishId, quantity: 0 }
    );
    assert(cleared.data.items.length === 0, "quantity=0 must empty cart");

    await callToolJson(highClient, "add_to_cart", { dish_id: dishId, quantity: 1 });
    const prev = await callToolJson<{ confirmation_id: string }>(
      highClient,
      "preview_order"
    );
    const placed = await callToolJson<{ order_id: string }>(highClient, "place_order", {
      confirmation_id: prev.data.confirmation_id,
    });

    const foreignTrack = await callToolJson<{ code: string }>(blrClient, "track_order", {
      order_id: placed.data.order_id,
    });
    assert(foreignTrack.isError && foreignTrack.data.code === "NOT_FOUND", "Foreign track_order must return NOT_FOUND");

    const cancelled = await callToolJson<{ status: string }>(highClient, "cancel_order", {
      order_id: placed.data.order_id,
    });
    assert(!cancelled.isError && cancelled.data.status === "CANCELLED", "Cancel failed");
    return `${placed.data.order_id} -> CANCELLED`;
  });

  await Promise.all([
    blrClient.close(),
    mumbaiClient.close(),
    chennaiClient.close(),
    fishClient.close(),
    budgetClient.close(),
    highClient.close(),
  ]);

  console.log(`\nALL ${results.length}/15 LIVE MCP VERIFICATION TASKS PASSED.`);
}

main().catch((err) => {
  console.error("LIVE VERIFICATION FAILED:", err);
  process.exit(1);
});
