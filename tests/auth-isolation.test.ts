import "dotenv/config";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, getPool } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { verifyMutationOrigin } from "@/lib/auth/origin";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { GET as meGet } from "@/app/api/auth/me/route";
import { POST as addItemPost } from "@/app/api/cart/items/route";
import { GET as viewCartGet } from "@/app/api/cart/route";
import { POST as previewPost } from "@/app/api/orders/preview/route";
import { POST as placePost } from "@/app/api/orders/route";
import { GET as orderGet } from "@/app/api/orders/[id]/route";
import { POST as cancelPost } from "@/app/api/orders/[id]/cancel/route";
import { GET as searchGet } from "@/app/api/restaurants/search/route";
import { createApiTokenForUser, signupUser } from "@/lib/services/auth";
import { resolveBearerToken } from "@/lib/auth/session";

const hasDb = Boolean(process.env.DATABASE_URL);

describe("Origin check unit tests", () => {
  it("blocks mismatched Origin on cookie mutations and allows matching or Bearer", () => {
    const evilReq = new Request("https://twiggy-genie-chi-nine.vercel.app/api/cart/items", {
      method: "POST",
      headers: {
        host: "twiggy-genie-chi-nine.vercel.app",
        origin: "https://evil.example.com",
      },
    });
    expect(verifyMutationOrigin(evilReq).ok).toBe(false);

    const sameReq = new Request("https://twiggy-genie-chi-nine.vercel.app/api/cart/items", {
      method: "POST",
      headers: {
        host: "twiggy-genie-chi-nine.vercel.app",
        origin: "https://twiggy-genie-chi-nine.vercel.app",
      },
    });
    expect(verifyMutationOrigin(sameReq).ok).toBe(true);

    const bearerReq = new Request("https://twiggy-genie-chi-nine.vercel.app/api/cart/items", {
      method: "POST",
      headers: {
        host: "twiggy-genie-chi-nine.vercel.app",
        origin: "https://external-client.example.com",
        authorization: "Bearer tg_eval_123",
      },
    });
    expect(verifyMutationOrigin(bearerReq).ok).toBe(true);
  });
});

describe.skipIf(!hasDb)("Phase 3 auth, eval token, and per-user isolation", () => {
  const createdUserIds: string[] = [];

  afterAll(async () => {
    const db = getDb();
    for (const id of createdUserIds) {
      await db.delete(users).where(eq(users.id, id));
    }
    await getPool()?.end();
  });

  it("POST /api/eval/token accepts Bangalore/Bombay/Madras case-insensitively and rejects invalid inputs with 400", async () => {
    const badCityRes = await evalTokenPost(
      new Request("http://localhost/api/eval/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diet: "veg", allergens: [], city: "Gotham" }),
      })
    );
    expect(badCityRes.status).toBe(400);
    const badCityBody = (await badCityRes.json()) as {
      valid_cities: string[];
      valid_diets: string[];
    };
    expect(badCityBody.valid_cities).toContain("Bengaluru");

    const badDietRes = await evalTokenPost(
      new Request("http://localhost/api/eval/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diet: "paleo", allergens: [], city: "Mumbai" }),
      })
    );
    expect(badDietRes.status).toBe(400);

    const okRes = await evalTokenPost(
      new Request("http://localhost/api/eval/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          diet: "veg",
          allergens: ["peanut"],
          city: "bangalore",
          budget: 450,
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const { token } = (await okRes.json()) as { token: string };
    expect(token).toMatch(/^tg_eval_/);

    const auth = await resolveBearerToken(token);
    expect(auth).not.toBeNull();
    createdUserIds.push(auth!.userId);

    const meRes = await meGet(
      new Request("http://localhost/api/auth/me", {
        headers: { authorization: `Bearer ${token}` },
      })
    );
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as {
      user: { city: string; diet: string; default_budget: number };
    };
    expect(meBody.user.city).toBe("Bengaluru");
    expect(meBody.user.diet).toBe("veg");
    expect(meBody.user.default_budget).toBe(450);
  });

  it("isolates user A's cart, confirmation, order, and cancel from user B (returns NOT_FOUND / 404)", async () => {
    const userA = await signupUser({
      email: `user-a-${Date.now()}@example.com`,
      password: "Password123!",
      city: "Bombay",
      diet: "nonveg",
    });
    const userB = await signupUser({
      email: `user-b-${Date.now()}@example.com`,
      password: "Password123!",
      city: "Madras",
      diet: "veg",
    });
    createdUserIds.push(userA.user_id, userB.user_id);

    const tokA = (await createApiTokenForUser(userA.user_id, "A")).token;
    const tokB = (await createApiTokenForUser(userB.user_id, "B")).token;

    const searchRes = await searchGet(
      new Request("http://localhost/api/restaurants/search?limit=1", {
        headers: { authorization: `Bearer ${tokA}` },
      })
    );
    const searchBody = (await searchRes.json()) as {
      restaurants: Array<{ matching_dishes: Array<{ id: string }> }>;
    };
    const dishId = searchBody.restaurants[0].matching_dishes[0].id;

    await addItemPost(
      new Request("http://localhost/api/cart/items", {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokA}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      })
    );

    const previewRes = await previewPost(
      new Request("http://localhost/api/orders/preview", {
        method: "POST",
        headers: { authorization: `Bearer ${tokA}` },
      })
    );
    expect(previewRes.status).toBe(200);
    const { preview } = (await previewRes.json()) as {
      preview: { confirmation_id: string };
    };

    // User B tries to inspect cart -> empty, never sees User A's cart
    const cartBRes = await viewCartGet(
      new Request("http://localhost/api/cart", {
        headers: { authorization: `Bearer ${tokB}` },
      })
    );
    const cartB = (await cartBRes.json()) as { cart: { items: unknown[] } };
    expect(cartB.cart.items).toHaveLength(0);

    // User B tries to place order using User A's confirmation_id -> 404 NOT_FOUND
    const hijackPlaceRes = await placePost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokB}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
      })
    );
    expect(hijackPlaceRes.status).toBe(404);
    const hijackBody = (await hijackPlaceRes.json()) as { code: string };
    expect(hijackBody.code).toBe("NOT_FOUND");

    // User A places the order cleanly
    const placeARes = await placePost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: {
          authorization: `Bearer ${tokA}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ confirmation_id: preview.confirmation_id }),
      })
    );
    expect(placeARes.status).toBe(201);
    const { order } = (await placeARes.json()) as {
      order: { order_id: string };
    };

    // User B cannot read or cancel User A's order
    const getB = await orderGet(
      new Request(`http://localhost/api/orders/${order.order_id}`, {
        headers: { authorization: `Bearer ${tokB}` },
      }),
      { params: Promise.resolve({ id: order.order_id }) }
    );
    expect(getB.status).toBe(404);

    const cancelB = await cancelPost(
      new Request(`http://localhost/api/orders/${order.order_id}/cancel`, {
        method: "POST",
        headers: { authorization: `Bearer ${tokB}` },
      }),
      { params: Promise.resolve({ id: order.order_id }) }
    );
    expect(cancelB.status).toBe(404);
  });
});
