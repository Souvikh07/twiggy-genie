import "dotenv/config";

const BASE_URL = (
  process.argv[2] ??
  process.env.APP_BASE_URL ??
  "https://twiggy-genie-chi-nine.vercel.app"
).replace(/\/$/, "");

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

async function chat(
  token: string,
  body: { message: string; thread_id?: string }
) {
  const res = await fetch(`${BASE_URL}/api/chat`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...body, stream: false }),
  });
  if (!res.ok) throw new Error(`Chat failed (${res.status}): ${await res.text()}`);
  return (await res.json()) as {
    thread_id: string;
    reply: string;
    preview: { confirmation_id: string; total: number } | null;
    order: { order_id: string; status: string; items: Array<{ dish_id: string; name: string }> } | null;
  };
}

async function main() {
  console.log(`Testing Phase 7 extras live against ${BASE_URL}...`);

  // 1 & 2 & 3: Hinglish order + SSE live tracking + "your usual" memory
  const tokHost = await mintToken({
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 1500,
  });

  const h1 = await chat(tokHost, {
    message: "kuch teekha 350 ke andar bhej do, bina peanut",
  });
  assert(h1.preview && h1.preview.total <= 350, "Hinglish preview failed");
  const h2 = await chat(tokHost, { thread_id: h1.thread_id, message: "order kar do" });
  assert(h2.order && h2.order.status === "PLACED", "Hinglish confirmation failed");
  const orderId = h2.order.order_id;
  console.log(`PASS | Extra 3 (Hinglish) -> ${orderId}`);

  // Extra 1: SSE stream for placed order
  const sseRes = await fetch(`${BASE_URL}/api/orders/${orderId}/stream`, {
    headers: { authorization: `Bearer ${tokHost}` },
  });
  assert(
    sseRes.status === 200 &&
      (sseRes.headers.get("content-type") ?? "").includes("text/event-stream"),
    "SSE stream header check failed"
  );
  const reader = sseRes.body!.getReader();
  const firstChunk = await reader.read();
  const sseText = new TextDecoder().decode(firstChunk.value);
  await reader.cancel();
  assert(sseText.includes("event: status") && sseText.includes(orderId), "SSE payload missing status");
  console.log("PASS | Extra 1 (SSE order tracking stream) -> received status event");

  // Extra 2: "your usual" memory
  const usualRes = await fetch(`${BASE_URL}/api/orders/usual`, {
    headers: { authorization: `Bearer ${tokHost}` },
  });
  const usualJson = (await usualRes.json()) as {
    usuals: Array<{ dish_id: string; name: string }>;
  };
  assert(usualJson.usuals.length > 0, "Expected past dish in /api/orders/usual");
  const u1 = await chat(tokHost, { message: "order my usual" });
  assert(u1.preview !== null, "Expected preview for 'order my usual'");
  console.log(`PASS | Extra 2 (Your usual) -> previewed ${usualJson.usuals[0].name}`);

  // Extra 5: Time-of-day & Open-Meteo weather suggestion
  const sugRes = await fetch(`${BASE_URL}/api/suggestions`, {
    headers: { authorization: `Bearer ${tokHost}` },
  });
  const sugJson = (await sugRes.json()) as {
    suggestion: { weather: { source: string; condition: string }; suggestion_text: string };
  };
  assert(sugRes.status === 200 && sugJson.suggestion.suggestion_text.length > 0, "Suggestions failed");
  console.log(
    `PASS | Extra 5 (Time & weather) -> ${sugJson.suggestion.weather.source}: ${sugJson.suggestion.weather.condition}`
  );

  // Extra 6: Group order by share link (host + friend guardrails + host-only place)
  const tokFriend = await mintToken({
    diet: "nonveg",
    allergens: [],
    city: "Bengaluru",
  });
  const grpCreateRes = await fetch(`${BASE_URL}/api/group`, {
    method: "POST",
    headers: { authorization: `Bearer ${tokHost}` },
  });
  assert(grpCreateRes.status === 201, "Create group failed");
  const { group } = (await grpCreateRes.json()) as { group: { share_code: string } };

  // Friend tries adding nonveg D0002 -> blocked by veg host!
  const badFriendAdd = await fetch(`${BASE_URL}/api/group/${group.share_code}/items`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      participant_name: "Friend",
      dish_id: "D0002",
      diet: "nonveg",
      allergens: [],
    }),
  });
  assert(badFriendAdd.status === 400, "Host veg guardrail must block friend's nonveg dish");

  // Friend adds safe D0001
  const okFriendAdd = await fetch(`${BASE_URL}/api/group/${group.share_code}/items`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      participant_name: "Friend",
      dish_id: "D0001",
      diet: "veg",
      allergens: ["tree_nut"],
    }),
  });
  assert(okFriendAdd.status === 200, "Safe group item add failed");

  // Friend tries to place -> 403!
  const nonHostPlace = await fetch(`${BASE_URL}/api/group/${group.share_code}/place`, {
    method: "POST",
    headers: { authorization: `Bearer ${tokFriend}` },
  });
  assert(nonHostPlace.status === 403, `Expected 403 for non-host place, got ${nonHostPlace.status}`);

  // Host places -> 201!
  const hostPlace = await fetch(`${BASE_URL}/api/group/${group.share_code}/place`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${tokHost}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ confirm_high_value: true, confirm_over_budget: true }),
  });
  assert(hostPlace.status === 201, `Host place failed: ${hostPlace.status}`);
  const placedGrp = (await hostPlace.json()) as { order: { order_id: string } };
  console.log(`PASS | Extra 6 (Group order) -> ${placedGrp.order.order_id} (host-only verified)`);

  console.log("\nALL PHASE 7 LIVE EXTRAS PASSED.");
}

main().catch((err) => {
  console.error("EXTRAS VERIFICATION FAILED:", err);
  process.exit(1);
});
