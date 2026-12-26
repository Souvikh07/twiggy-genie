import "dotenv/config";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb, getPool } from "@/lib/db";
import { cartItems, carts, dishes, profiles, restaurants, users } from "@/lib/db/schema";
import { defaultAddressForCity } from "@/lib/domain/cities";
import { CommerceError } from "@/lib/domain/errors";
import {
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
} from "@/lib/services/commerce";

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("Phase 2 commerce integration (Neon Postgres)", () => {
  let testUserId: string;

  beforeAll(async () => {
    const db = getDb();
    const [u] = await db
      .insert(users)
      .values({
        email: `phase2-test-${Date.now()}@example.com`,
        passwordHash: "not-used-in-phase2",
        name: "Phase2 Tester",
        isEval: true,
      })
      .returning();
    testUserId = u.id;
    const addr = defaultAddressForCity("Bengaluru");
    await db.insert(profiles).values({
      userId: testUserId,
      city: "Bengaluru",
      addressText: addr.text,
      addressLat: addr.lat,
      addressLng: addr.lng,
      diet: "nonveg",
      allergens: [],
      defaultBudget: 1000,
    });
  });

  beforeEach(async () => {
    const db = getDb();
    const [cart] = await db
      .select()
      .from(carts)
      .where(eq(carts.userId, testUserId))
      .limit(1);
    if (cart) {
      await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      await db
        .update(carts)
        .set({ restaurantId: null, constraints: {} })
        .where(eq(carts.id, cart.id));
    }
  });

  afterAll(async () => {
    if (testUserId) {
      const db = getDb();
      await db.delete(users).where(eq(users.id, testUserId));
    }
    await getPool()?.end();
  });

  it("verifies seeded counts are 120 restaurants and 3,000 dishes", async () => {
    const db = getDb();
    const [{ count: rCount }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(restaurants);
    const [{ count: dCount }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(dishes);
    expect(rCount).toBe(120);
    expect(dCount).toBe(3000);
  });

  it("filters search results to user city, open restaurants, price, veg, and ETA", async () => {
    const results = await searchRestaurants(testUserId, {
      veg_only: true,
      max_price: 350,
      max_eta_minutes: 45,
      limit: 5,
    });
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r.city).toBe("Bengaluru");
      expect(r.is_open).toBe(true);
      expect(r.summary).toBe(`${r.cuisine} restaurant in ${r.city}`);
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.price).toBeLessThanOrEqual(350);
        expect(d.eta_minutes).toBeLessThanOrEqual(45);
      }
    }
  });

  it("blocks closed restaurants (R013) on add_to_cart", async () => {
    const db = getDb();
    const [closedDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, "R013"))
      .limit(1);
    expect(closedDish).toBeDefined();

    await expect(
      addToCart(testUserId, { dish_id: closedDish.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
  });

  it("enforces one restaurant per cart unless replace_cart is true", async () => {
    const openRests = await searchRestaurants(testUserId, { limit: 2 });
    expect(openRests.length).toBe(2);
    const dish1 = openRests[0].matching_dishes[0];
    const dish2 = openRests[1].matching_dishes[0];

    await addToCart(testUserId, { dish_id: dish1.id, quantity: 1, replace_cart: true });

    await expect(
      addToCart(testUserId, { dish_id: dish2.id, quantity: 1 })
    ).rejects.toMatchObject({ code: "DIFFERENT_RESTAURANT" });

    const replaced = await addToCart(testUserId, {
      dish_id: dish2.id,
      quantity: 2,
      replace_cart: true,
    });
    expect(replaced.restaurant?.id).toBe(openRests[1].id);
    expect(replaced.items).toHaveLength(1);
    expect(replaced.total).toBe(dish2.price * 2);

    const updated = await updateCartItem(testUserId, dish2.id, 1);
    expect(updated.total).toBe(dish2.price);
  });

  it("runs preview -> place -> track -> cancel lifecycle and blocks late cancel", async () => {
    const menu = await getMenu(testUserId, "R001");
    expect(menu.restaurant.summary).toBe("South Indian restaurant in Bengaluru");
    const dish = menu.dishes.find((d) => d.safe_for_you);
    expect(dish).toBeDefined();

    await addToCart(testUserId, {
      dish_id: dish!.id,
      quantity: 1,
    });

    const t0 = new Date("2026-12-26T10:00:00Z");
    const preview = await previewOrder(testUserId, undefined, { now: t0 });
    expect(preview.total).toBe(dish!.price);

    const placed = await placeOrder(
      testUserId,
      {
        confirmation_id: preview.confirmation_id,
        confirm_high_value: preview.requires_high_value_confirmation,
        confirm_over_budget: preview.requires_over_budget_confirmation,
      },
      { now: t0 }
    );
    expect(placed.status).toBe("PLACED");
    expect(placed.total).toBe(dish!.price);

    const atPrepare = await trackOrder(testUserId, placed.order_id, {
      now: new Date(t0.getTime() + 185 * 1000),
    });
    expect(atPrepare.status).toBe("PREPARING");
    expect(atPrepare.can_cancel).toBe(false);

    await expect(
      cancelOrder(testUserId, placed.order_id, {
        now: new Date(t0.getTime() + 185 * 1000),
      })
    ).rejects.toBeInstanceOf(CommerceError);

    const cancelled = await cancelOrder(testUserId, placed.order_id, {
      now: new Date(t0.getTime() + 65 * 1000),
    });
    expect(cancelled.status).toBe("CANCELLED");
  });
});
