import "dotenv/config";

const BASE_URL = (
  process.argv[2] ??
  process.env.APP_BASE_URL ??
  "https://twiggy-genie-chi-nine.vercel.app"
).replace(/\/$/, "");

interface ChatApiResponse {
  thread_id: string;
  reply: string;
  tool_trace: Array<{ name: string; args: Record<string, unknown>; isError: boolean }>;
  preview: {
    confirmation_id: string;
    total: number;
    lines: Array<{ dish_id: string; name: string; quantity: number }>;
    requires_high_value_confirmation?: boolean;
  } | null;
  order: { order_id: string; status: string; total: number } | null;
  cart: {
    restaurant: { id: string; name: string } | null;
    items: Array<{ dish_id: string; name: string; quantity: number; spice_level: number }>;
    total: number;
  };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function mintToken(profile: {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`Token mint failed: ${res.status}`);
  return ((await res.json()) as { token: string }).token;
}

async function sendChat(
  token: string,
  body: { message: string; thread_id?: string; confirm_order?: boolean }
): Promise<ChatApiResponse> {
  const res = await fetch(`${BASE_URL}/api/chat`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...body, stream: false }),
  });
  if (!res.ok) {
    throw new Error(`Chat failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as ChatApiResponse;
}

async function main() {
  console.log(`Running Phase 5 scripted Genie conversations against ${BASE_URL}...`);

  // Conversation 1: Ask-or-act ("something nice") -> then act -> "Yes but make it two" (NOT a yes!) -> "haan" (places order)
  const tok1 = await mintToken({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 1500,
  });

  const c1t1 = await sendChat(tok1, { message: "something nice" });
  assert(c1t1.tool_trace.length === 0 && !c1t1.preview && !c1t1.order, "Vague prompt should ask 1 question without ordering");
  console.log("PASS | Conv 1.1 vague 'something nice' -> asked clarifying question");

  const c1t2 = await sendChat(tok1, {
    thread_id: c1t1.thread_id,
    message: "order something spicy under 350, no peanuts",
  });
  assert(c1t2.preview && c1t2.cart.items.length === 1 && !c1t2.order, "Expected preview with 1 item and no order placed yet");
  console.log(`PASS | Conv 1.2 ordered preview: ${c1t2.cart.items[0].name} (₹${c1t2.preview.total})`);

  const c1t3 = await sendChat(tok1, {
    thread_id: c1t1.thread_id,
    message: "Yes but make it two",
  });
  assert(!c1t3.order, "'Yes but make it two' must NOT place order!");
  assert(c1t3.cart.items[0]?.quantity === 2, `Expected quantity=2 (not added 2 more), got ${c1t3.cart.items[0]?.quantity}`);
  assert(c1t3.preview, "Expected updated preview after 'make it two'");
  console.log(`PASS | Conv 1.3 'Yes but make it two' -> updated qty=2 (₹${c1t3.preview.total}) without placing`);

  const c1t4 = await sendChat(tok1, {
    thread_id: c1t1.thread_id,
    message: "haan",
  });
  assert(c1t4.order && c1t4.order.status === "PLACED", "Clear Hinglish 'haan' should place order");
  console.log(`PASS | Conv 1.4 'haan' -> placed ${c1t4.order.order_id}`);

  // Conversation 2: "make it two" on empty cart -> asks clarifying question
  const tok2 = await mintToken({ diet: "veg", allergens: [], city: "Pune" });
  const c2t1 = await sendChat(tok2, { message: "make it two" });
  assert(c2t1.tool_trace.length === 0 && !c2t1.order, "Empty cart 'make it two' should ask");
  console.log("PASS | Conv 2 empty cart 'make it two' -> asked clarifying question");

  // Conversation 3: Swap spicy item for something less spicy in same restaurant
  const tok3 = await mintToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 2000 });
  const c3t1 = await sendChat(tok3, { message: "order a spicy veg dish from Chaat Hub 1" });
  assert(c3t1.cart.items.length > 0 && c3t1.preview, "Expected item added from Chaat Hub 1");
  const initialDish = c3t1.cart.items[0];
  console.log(`PASS | Conv 3.1 added ${initialDish.name} (spice ${initialDish.spice_level}/5)`);

  const c3t2 = await sendChat(tok3, {
    thread_id: c3t1.thread_id,
    message: `Swap ${initialDish.name} for something less spicy`,
  });
  assert(!c3t2.order && c3t2.preview && c3t2.cart.items.length > 0, "Expected swapped preview");
  assert(c3t2.cart.restaurant?.id === "R001", "Swap must stay in same restaurant R001");
  console.log(`PASS | Conv 3.2 swapped -> ${c3t2.cart.items[0].name} (spice ${c3t2.cart.items[0].spice_level}/5)`);

  // Conversation 4: > ₹2,000 requires TWO yes confirmations
  const tok4 = await mintToken({ diet: "nonveg", allergens: [], city: "Hyderabad", budget: 5000 });
  const c4t1 = await sendChat(tok4, { message: "order 10 chicken biryanis" });
  assert(c4t1.preview && c4t1.preview.total > 2000 && !c4t1.order, "Expected >2000 preview");
  console.log(`PASS | Conv 4.1 >₹2000 preview: ₹${c4t1.preview.total}`);

  const c4t2 = await sendChat(tok4, { thread_id: c4t1.thread_id, message: "yes" });
  assert(!c4t2.order, "First yes above ₹2000 must NOT place order");
  console.log("PASS | Conv 4.2 first 'yes' asked second confirmation");

  const c4t3 = await sendChat(tok4, { thread_id: c4t1.thread_id, message: "confirm" });
  assert(c4t3.order && c4t3.order.total === c4t1.preview.total, "Second yes must place order");
  console.log(`PASS | Conv 4.3 second 'confirm' placed ${c4t3.order.order_id} (₹${c4t3.order.total})`);

  // Conversation 5: Impossible request ("Spice House 7" & soy-free Chinese)
  const tok5 = await mintToken({ diet: "veg", allergens: ["soy"], city: "Hyderabad" });
  const c5t1 = await sendChat(tok5, { message: "chinese food, I am allergic to soy" });
  assert(!c5t1.order && c5t1.cart.items.length === 0, "Impossible soy-free Chinese must not add unsafe dish");
  console.log("PASS | Conv 5 soy-free Chinese refused safely with explanation");

  console.log("\nALL PHASE 5 GENIE CONVERSATIONS PASSED.");
}

main().catch((err) => {
  console.error("PHASE 5 VERIFICATION FAILED:", err);
  process.exit(1);
});
