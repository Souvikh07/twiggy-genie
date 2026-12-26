import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  confirmations,
  dishes,
  groupOrderItems,
  groupOrders,
  orderItems,
  orders,
  profiles,
  restaurants,
  type AddressSnapshot,
} from "@/lib/db/schema";
import { normalizeDiet, VALID_DIETS } from "@/lib/domain/cities";
import { computeDeliveryEtaMinutes } from "@/lib/domain/eta";
import { CommerceError } from "@/lib/domain/errors";
import { isRestaurantOpenNow } from "@/lib/domain/open-hours";
import { computeOrderStatus, canCancelOrder } from "@/lib/domain/order-lifecycle";
import { checkCart, evaluateDishSafety, normalizeAllergenList } from "@/lib/guardrails";

export interface GroupOrderView {
  share_code: string;
  status: string;
  host_city: string;
  host_diet: string;
  host_allergens: string[];
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  } | null;
  items: Array<{
    id: string;
    participant_name: string;
    participant_diet: string;
    participant_allergens: string[];
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number | null;
  placed_order_id: string | null;
}

export async function createGroupOrder(hostUserId: string): Promise<GroupOrderView> {
  const db = getDb();
  const [hostProfile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, hostUserId))
    .limit(1);

  if (!hostProfile) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "Host profile not found.",
      nextStep: "Create a profile first.",
      httpStatus: 404,
    });
  }

  const shareCode = `grp_${crypto.randomBytes(8).toString("hex")}`;
  await db.insert(groupOrders).values({
    shareCode,
    hostUserId,
    status: "OPEN",
  });

  return getGroupOrder(shareCode);
}

export async function getGroupOrder(shareCode: string): Promise<GroupOrderView> {
  const db = getDb();
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.shareCode, shareCode))
    .limit(1);

  if (!group) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "Group order link not found.",
      nextStep: "Ask the host for a valid group share link.",
      httpStatus: 404,
    });
  }

  const [hostProfile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, group.hostUserId))
    .limit(1);

  const rows = await db
    .select({ item: groupOrderItems, dish: dishes })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .where(eq(groupOrderItems.groupOrderId, group.id));

  let restObj: GroupOrderView["restaurant"] = null;
  let etaMinutes: number | null = null;
  if (group.restaurantId) {
    const [rest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, group.restaurantId))
      .limit(1);
    if (rest && hostProfile) {
      restObj = {
        id: rest.id,
        name: rest.name,
        city: rest.city,
        cuisine: rest.cuisine,
      };
      if (rows.length > 0) {
        etaMinutes = computeDeliveryEtaMinutes({
          prepMinutesList: rows.map((r) => r.dish.prepMinutes),
          restaurantLat: rest.lat,
          restaurantLng: rest.lng,
          userLat: hostProfile.addressLat,
          userLng: hostProfile.addressLng,
        }).etaMinutes;
      }
    }
  }

  const items = rows.map(({ item, dish }) => ({
    id: item.id,
    participant_name: item.participantName,
    participant_diet: item.participantDiet,
    participant_allergens: item.participantAllergens ?? [],
    dish_id: dish.id,
    dish_name: dish.name,
    unit_price: dish.price,
    quantity: item.quantity,
    line_total: dish.price * item.quantity,
  }));

  return {
    share_code: group.shareCode,
    status: group.status,
    host_city: hostProfile?.city ?? "Bengaluru",
    host_diet: hostProfile?.diet ?? "veg",
    host_allergens: hostProfile?.allergens ?? [],
    restaurant: restObj,
    items,
    total: items.reduce((s, i) => s + i.line_total, 0),
    eta_minutes: etaMinutes,
    placed_order_id: group.placedOrderId,
  };
}

export async function addGroupOrderItem(
  shareCode: string,
  input: {
    participant_name: string;
    dish_id: string;
    quantity?: number;
    diet?: string;
    allergens?: string[];
  }
): Promise<GroupOrderView> {
  const db = getDb();
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: "Quantity must be >= 1.",
      nextStep: "Pass a positive integer quantity.",
      httpStatus: 400,
    });
  }

  const friendDiet = normalizeDiet(input.diet ?? "nonveg");
  if (!friendDiet) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: `Invalid diet '${input.diet}'. Valid: ${VALID_DIETS.join(", ")}.`,
      nextStep: "Provide a valid diet.",
      httpStatus: 400,
    });
  }
  const friendAllergens = normalizeAllergenList(input.allergens ?? []);

  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.shareCode, shareCode))
    .limit(1);

  if (!group) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "Group order not found.",
      nextStep: "Verify the group share link.",
      httpStatus: 404,
    });
  }
  if (group.status !== "OPEN") {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: "This group order has already been placed.",
      nextStep: "Ask the host to start a new group order.",
      httpStatus: 409,
    });
  }

  const [hostProfile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, group.hostUserId))
    .limit(1);

  const [dishRow] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, input.dish_id))
    .limit(1);

  if (!dishRow || !hostProfile) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: `Dish '${input.dish_id}' not found.`,
      nextStep: "Choose a valid dish ID.",
      httpStatus: 404,
    });
  }

  const { dish, restaurant } = dishRow;
  if (restaurant.city !== hostProfile.city) {
    throw new CommerceError({
      code: "NOT_SERVICEABLE",
      message: `${restaurant.name} (${restaurant.city}) is outside the host's delivery city (${hostProfile.city}).`,
      nextStep: `Pick a restaurant in ${hostProfile.city}.`,
      httpStatus: 400,
    });
  }

  const openCheck = isRestaurantOpenNow({
    isOpen: restaurant.isOpen,
    openHours: restaurant.openHours,
  });
  if (!openCheck.open) {
    throw new CommerceError({
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} is currently closed.`,
      nextStep: "Pick an open restaurant.",
      httpStatus: 400,
    });
  }

  if (group.restaurantId && group.restaurantId !== restaurant.id) {
    throw new CommerceError({
      code: "DIFFERENT_RESTAURANT",
      message: `This group order is locked to restaurant ${group.restaurantId}.`,
      nextStep: "Add dishes from the same restaurant.",
      httpStatus: 409,
    });
  }

  // Must pass BOTH host guardrails AND friend's stated restrictions
  const hostCheck = evaluateDishSafety({
    profile: {
      diet: hostProfile.diet,
      allergens: hostProfile.allergens,
      defaultBudget: hostProfile.defaultBudget,
    },
    constraints: {},
    dish,
  });
  if (!hostCheck.safe) {
    throw new CommerceError({
      code: hostCheck.code ?? "DIET_CONFLICT",
      message: `Blocked by host guardrails: ${hostCheck.reasons.join("; ")}`,
      nextStep: "Pick a dish safe for the host's dietary and allergen profile.",
      httpStatus: 400,
    });
  }

  const friendCheck = evaluateDishSafety({
    profile: {
      diet: friendDiet,
      allergens: friendAllergens,
      defaultBudget: null,
    },
    constraints: {},
    dish,
  });
  if (!friendCheck.safe) {
    throw new CommerceError({
      code: friendCheck.code ?? "DIET_CONFLICT",
      message: `Blocked by participant's restrictions (${input.participant_name}): ${friendCheck.reasons.join("; ")}`,
      nextStep: "Pick a dish that matches your own dietary and allergen restrictions.",
      httpStatus: 400,
    });
  }

  await db.transaction(async (tx) => {
    await tx.insert(groupOrderItems).values({
      groupOrderId: group.id,
      participantName: input.participant_name.trim() || "Friend",
      participantDiet: friendDiet,
      participantAllergens: friendAllergens,
      dishId: dish.id,
      quantity,
    });

    if (!group.restaurantId) {
      await tx
        .update(groupOrders)
        .set({ restaurantId: restaurant.id })
        .where(eq(groupOrders.id, group.id));
    }
  });

  return getGroupOrder(shareCode);
}

export async function placeGroupOrder(
  callerUserId: string,
  shareCode: string,
  options?: { confirm_high_value?: boolean; confirm_over_budget?: boolean }
) {
  const db = getDb();
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.shareCode, shareCode))
    .limit(1);

  if (!group) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "Group order not found.",
      nextStep: "Check the share link.",
      httpStatus: 404,
    });
  }

  // Only the host can place the group order!
  if (group.hostUserId !== callerUserId) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: "Only the group order host can place this order.",
      nextStep: "Ask the host to confirm and place the group order.",
      httpStatus: 403,
    });
  }

  if (group.status !== "OPEN" || !group.restaurantId) {
    throw new CommerceError({
      code: "EMPTY_CART",
      message:
        group.status !== "OPEN"
          ? "Group order is already placed."
          : "Group order has no items yet.",
      nextStep: "Add at least one safe dish before placing.",
      httpStatus: 400,
    });
  }

  const [hostProfile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, group.hostUserId))
    .limit(1);

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, group.restaurantId))
    .limit(1);

  const rows = await db
    .select({ item: groupOrderItems, dish: dishes })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .where(eq(groupOrderItems.groupOrderId, group.id));

  if (!hostProfile || !restaurant || rows.length === 0) {
    throw new CommerceError({
      code: "EMPTY_CART",
      message: "Cannot place an empty group order.",
      nextStep: "Add items first.",
      httpStatus: 400,
    });
  }

  const eta = computeDeliveryEtaMinutes({
    prepMinutesList: rows.map((r) => r.dish.prepMinutes),
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    userLat: hostProfile.addressLat,
    userLng: hostProfile.addressLng,
  }).etaMinutes;

  const hostGuard = checkCart({
    profile: hostProfile,
    constraints: {},
    items: rows.map((r) => ({
      name: r.dish.name,
      vegType: r.dish.vegType,
      jainFriendly: r.dish.jainFriendly,
      allergens: r.dish.allergens,
      price: r.dish.price,
      quantity: r.item.quantity,
      prepMinutes: r.dish.prepMinutes,
    })),
    etaMinutes: eta,
  });

  if (!hostGuard.ok && hostGuard.error) {
    throw new CommerceError({
      code: hostGuard.error.code,
      message: hostGuard.error.message,
      nextStep: hostGuard.error.nextStep,
      httpStatus: 400,
    });
  }

  if (hostGuard.requiresHighValueConfirmation && !options?.confirm_high_value) {
    throw new CommerceError({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
      message: "Group order exceeds ₹2,000 and requires high-value confirmation.",
      nextStep: "Confirm high-value total to place.",
      httpStatus: 400,
    });
  }
  if (hostGuard.requiresOverBudgetConfirmation && !options?.confirm_over_budget) {
    throw new CommerceError({
      code: "OVER_BUDGET_CONFIRMATION_REQUIRED",
      message: "Group order exceeds host profile budget.",
      nextStep: "Confirm over-budget total to place.",
      httpStatus: 400,
    });
  }

  const total = rows.reduce((s, r) => s + r.dish.price * r.item.quantity, 0);
  const now = new Date();
  const addressSnapshot: AddressSnapshot = {
    city: hostProfile.city,
    text: hostProfile.addressText,
    lat: hostProfile.addressLat,
    lng: hostProfile.addressLng,
  };

  return db.transaction(async (tx) => {
    const confId = `conf_grp_${crypto.randomBytes(12).toString("hex")}`;
    const orderId = `ORD-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    await tx.insert(confirmations).values({
      id: confId,
      userId: hostProfile.userId,
      cartVersion: 1,
      cartHash: crypto.createHash("sha256").update(group.id).digest("hex"),
      total,
      etaMinutes: eta,
      addressSnapshot,
      highValueRequired: hostGuard.requiresHighValueConfirmation,
      overBudgetRequired: hostGuard.requiresOverBudgetConfirmation,
      expiresAt: new Date(now.getTime() + 60 * 1000),
      usedAt: now,
    });

    await tx.insert(orders).values({
      id: orderId,
      userId: hostProfile.userId,
      restaurantId: restaurant.id,
      confirmationId: confId,
      total,
      etaMinutes: eta,
      addressSnapshot,
      placedAt: now,
    });

    await tx.insert(orderItems).values(
      rows.map((r) => ({
        orderId,
        dishId: r.dish.id,
        dishNameSnapshot: `${r.dish.name} (${r.item.participantName})`,
        unitPrice: r.dish.price,
        quantity: r.item.quantity,
      }))
    );

    await tx
      .update(groupOrders)
      .set({ status: "PLACED", placedOrderId: orderId })
      .where(eq(groupOrders.id, group.id));

    const status = computeOrderStatus({ placedAt: now, now });
    return {
      order_id: orderId,
      status,
      total,
      eta_minutes: eta,
      can_cancel: canCancelOrder(status),
    };
  });
}
