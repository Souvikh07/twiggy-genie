import "dotenv/config";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, getPool } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { createEvalUserAndToken } from "@/lib/services/auth";
import {
  addGroupOrderItem,
  createGroupOrder,
  placeGroupOrder,
} from "@/lib/services/group-orders";
import { buildSuggestionCopy, classifyTimeOfDay } from "@/lib/services/context-suggestions";

const hasDb = Boolean(process.env.DATABASE_URL);

describe("Context suggestions unit tests", () => {
  it("classifies IST hours and builds weather/time-aware suggestion copy", () => {
    expect(classifyTimeOfDay(8)).toBe("morning");
    expect(classifyTimeOfDay(14)).toBe("afternoon");
    expect(classifyTimeOfDay(20)).toBe("evening");
    expect(classifyTimeOfDay(1)).toBe("late_night");

    const rainy = buildSuggestionCopy({
      city: "Mumbai",
      diet: "veg",
      timeOfDay: "evening",
      temperatureC: 26,
      condition: "rainy",
    });
    expect(rainy.suggestion_text.toLowerCase()).toContain("rainy");
  });
});

describe.skipIf(!hasDb)("Group order guardrails and host-only placement", () => {
  const userIds: string[] = [];

  afterAll(async () => {
    const db = getDb();
    for (const id of userIds) {
      await db.delete(users).where(eq(users.id, id));
    }
    await getPool()?.end();
  });

  it("enforces host guardrails + friend restrictions and blocks non-host placement", async () => {
    const host = await createEvalUserAndToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 2000,
    });
    const friendUser = await createEvalUserAndToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });
    userIds.push(host.userId, friendUser.userId);

    const group = await createGroupOrder(host.userId);

    // D0002 at R001 is nonveg (Chettinad Chicken) -> blocked by veg host!
    await expect(
      addGroupOrderItem(group.share_code, {
        participant_name: "Riya",
        dish_id: "D0002",
        diet: "nonveg",
        allergens: [],
      })
    ).rejects.toMatchObject({ code: "DIET_CONFLICT" });

    // D0003 at R001 is veg + jain_friendly, but has tree_nut -> blocked by friend's tree_nut allergy!
    await expect(
      addGroupOrderItem(group.share_code, {
        participant_name: "Arjun",
        dish_id: "D0003",
        diet: "veg",
        allergens: ["tree_nut"],
      })
    ).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });

    // D0001 at R001 is veg, no peanut, no tree_nut -> passes both host & friend!
    const updated = await addGroupOrderItem(group.share_code, {
      participant_name: "Arjun",
      dish_id: "D0001",
      quantity: 1,
      diet: "veg",
      allergens: ["tree_nut"],
    });
    expect(updated.items).toHaveLength(1);

    // Friend (non-host) cannot place group order -> 403
    await expect(
      placeGroupOrder(friendUser.userId, group.share_code)
    ).rejects.toMatchObject({ httpStatus: 403 });

    // Host CAN place group order
    const placed = await placeGroupOrder(host.userId, group.share_code);
    expect(placed.order_id).toMatch(/^ORD-/);
    expect(placed.status).toBe("PLACED");
  });
});
