import crypto from "node:crypto";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  cartItems,
  carts,
  confirmations,
  dishes,
  orderItems,
  orders,
  profiles,
  restaurants,
  type AddressSnapshot,
  type CartConstraints,
} from "@/lib/db/schema";
import { safeRestaurantSummary } from "@/lib/domain/catalog";
import { computeDeliveryEtaMinutes } from "@/lib/domain/eta";
import { CommerceError } from "@/lib/domain/errors";
import { isRestaurantOpenNow } from "@/lib/domain/open-hours";
import {
  canCancelOrder,
  computeOrderStatus,
  type OrderStatus,
} from "@/lib/domain/order-lifecycle";

export interface SearchFilters {
  query?: string;
  cuisine?: string;
  category?: string;
  veg_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  exclude_allergens?: string[];
  limit?: number;
}

export interface SafeDishItem {
  id: string;
  restaurant_id: string;
  name: string;
  category: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
}

export interface SearchRestaurantResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  summary: string;
  rating: number;
  price_band: number;
  open_hours: string;
  is_open: boolean;
  distance_km: number;
  travel_minutes: number;
  eta_minutes: number;
  matching_dishes: SafeDishItem[];
}

export interface MenuDishResult extends SafeDishItem {
  safe_for_you: boolean;
  blocked_reasons: string[];
}

export interface CartLine {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartView {
  cart_id: string;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    summary: string;
    open_hours: string;
    is_open: boolean;
  } | null;
  items: CartLine[];
  total: number;
  eta_minutes: number | null;
  constraints: CartConstraints;
}

export interface OrderPreviewResult {
  confirmation_id: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  lines: CartLine[];
  total: number;
  eta_minutes: number;
  address: AddressSnapshot;
  warnings: string[];
  requires_high_value_confirmation: boolean;
  requires_over_budget_confirmation: boolean;
  expires_at: string;
}

export interface OrderSummaryResult {
  order_id: string;
  status: OrderStatus;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  items: {
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }[];
  total: number;
  eta_minutes: number;
  address: AddressSnapshot;
  placed_at: string;
  cancelled_at: string | null;
  can_cancel: boolean;
}

export interface DishSafetyChecker {
  evaluateDish: (params: {
    profile: { diet: string; allergens: string[]; defaultBudget: number | null };
    constraints: CartConstraints;
    dish: {
      name: string;
      vegType: string;
      jainFriendly: boolean;
      allergens: string[];
    };
  }) => { safe: boolean; reasons: string[]; warnings: string[] };
  checkCart: (params: {
    profile: { diet: string; allergens: string[]; defaultBudget: number | null };
    constraints: CartConstraints;
    items: Array<{
      name: string;
      vegType: string;
      jainFriendly: boolean;
      allergens: string[];
      price: number;
      quantity: number;
      prepMinutes: number;
    }>;
    etaMinutes: number;
  }) => {
    ok: boolean;
    error?: {
      code: CommerceError["code"];
      message: string;
      nextStep: string;
    };
    warnings: string[];
    requiresHighValueConfirmation: boolean;
    requiresOverBudgetConfirmation: boolean;
  };
}

const defaultSafetyChecker: DishSafetyChecker = {
  evaluateDish({ profile, dish }) {
    const reasons: string[] = [];
    if (profile.diet === "veg" && dish.vegType !== "veg") {
      reasons.push(`Diet '${profile.diet}' excludes '${dish.vegType}' dishes`);
    } else if (profile.diet === "jain" && (dish.vegType !== "veg" || !dish.jainFriendly)) {
      reasons.push("Diet 'jain' requires veg and jain_friendly dishes");
    } else if (profile.diet === "eggetarian" && dish.vegType === "nonveg") {
      reasons.push("Diet 'eggetarian' excludes nonveg dishes");
    }
    const overlap = dish.allergens.filter((a) => profile.allergens.includes(a));
    if (overlap.length > 0) {
      reasons.push(`Contains allergen(s): ${overlap.join(", ")}`);
    }
    return { safe: reasons.length === 0, reasons, warnings: [] };
  },
  checkCart({ profile, constraints, items, etaMinutes }) {
    for (const item of items) {
      const check = defaultSafetyChecker.evaluateDish({
        profile,
        constraints,
        dish: item,
      });
      if (!check.safe) {
        const isAllergen = check.reasons.some((r) => r.includes("allergen"));
        return {
          ok: false,
          error: {
            code: isAllergen ? "ALLERGEN_CONFLICT" : "DIET_CONFLICT",
            message: `${item.name}: ${check.reasons.join("; ")}`,
            nextStep: "Remove the conflicting dish or pick a safe alternative.",
          },
          warnings: [],
          requiresHighValueConfirmation: false,
          requiresOverBudgetConfirmation: false,
        };
      }
    }
    const total = items.reduce((sum, x) => sum + x.price * x.quantity, 0);
    if (constraints.maxTotal !== undefined && total > constraints.maxTotal) {
      return {
        ok: false,
        error: {
          code: "OVER_LIMIT",
          message: `Cart total ₹${total} exceeds limit ₹${constraints.maxTotal}.`,
          nextStep: "Reduce quantity or choose a cheaper dish.",
        },
        warnings: [],
        requiresHighValueConfirmation: false,
        requiresOverBudgetConfirmation: false,
      };
    }
    if (constraints.maxEtaMinutes !== undefined && etaMinutes > constraints.maxEtaMinutes) {
      return {
        ok: false,
        error: {
          code: "OVER_LIMIT",
          message: `Estimated delivery ${etaMinutes} min exceeds limit ${constraints.maxEtaMinutes} min.`,
          nextStep: "Pick a faster dish or restaurant nearby.",
        },
        warnings: [],
        requiresHighValueConfirmation: false,
        requiresOverBudgetConfirmation: false,
      };
    }
    const requiresHighValueConfirmation = total > 2000;
    const requiresOverBudgetConfirmation =
      profile.defaultBudget !== null && total > profile.defaultBudget;
    const warnings: string[] = [];
    if (requiresHighValueConfirmation) {
      warnings.push(`High-value order (₹${total} > ₹2,000) requires a second confirmation.`);
    }
    if (requiresOverBudgetConfirmation) {
      warnings.push(
        `Order total (₹${total}) exceeds your default budget (₹${profile.defaultBudget}).`
      );
    }
    return {
      ok: true,
      warnings,
      requiresHighValueConfirmation,
      requiresOverBudgetConfirmation,
    };
  },
};

let activeSafetyChecker: DishSafetyChecker = defaultSafetyChecker;

export function setSafetyChecker(checker: DishSafetyChecker) {
  activeSafetyChecker = checker;
}

async function getProfileOrThrow(userId: string) {
  const db = getDb();
  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);
  if (!profile) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "User profile not found.",
      nextStep: "Create or update your user profile first.",
      httpStatus: 404,
    });
  }
  return profile;
}

async function getOrCreateCart(userId: string) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(carts)
    .values({ userId, version: 1, constraints: {} })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [retried] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
  return retried;
}

export function computeCartHash(params: {
  userId: string;
  cartVersion: number;
  restaurantId: string;
  total: number;
  address: AddressSnapshot;
  items: Array<{ dishId: string; quantity: number }>;
}): string {
  const sorted = [...params.items].sort((a, b) => a.dishId.localeCompare(b.dishId));
  const payload = JSON.stringify({
    userId: params.userId,
    cartVersion: params.cartVersion,
    restaurantId: params.restaurantId,
    total: params.total,
    address: params.address,
    items: sorted,
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

export async function searchRestaurants(
  userId: string,
  filters: SearchFilters,
  options?: { now?: Date; enforceOpenHours?: boolean }
): Promise<SearchRestaurantResult[]> {
  const db = getDb();
  const profile = await getProfileOrThrow(userId);
  const now = options?.now ?? new Date();

  const cityRestaurants = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.city, profile.city));

  const queryLower = filters.query?.trim().toLowerCase();
  const cuisineLower = filters.cuisine?.trim().toLowerCase();
  const categoryLower = filters.category?.trim().toLowerCase();

  const openRestaurants = cityRestaurants.filter((r) => {
    const status = isRestaurantOpenNow({
      isOpen: r.isOpen,
      openHours: r.openHours,
      now,
      enforceOpenHours: options?.enforceOpenHours,
    });
    if (!status.open) return false;
    if (filters.min_rating !== undefined && r.rating < filters.min_rating) return false;
    if (cuisineLower && !r.cuisine.toLowerCase().includes(cuisineLower)) return false;
    return true;
  });

  if (openRestaurants.length === 0) return [];

  const restaurantIds = openRestaurants.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, restaurantIds));

  const dishesByRest = new Map<string, typeof allDishes>();
  for (const d of allDishes) {
    const arr = dishesByRest.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurantId, arr);
  }

  const effectiveConstraints: CartConstraints = {
    excludedAllergens: filters.exclude_allergens,
    vegOnly: filters.veg_only,
    maxTotal: filters.max_price,
    maxEtaMinutes: filters.max_eta_minutes,
    minSpice: filters.min_spice,
    maxSpice: filters.max_spice,
  };

  const results: SearchRestaurantResult[] = [];

  for (const r of openRestaurants) {
    const etaBase = computeDeliveryEtaMinutes({
      prepMinutesList: [],
      restaurantLat: r.lat,
      restaurantLng: r.lng,
      userLat: profile.addressLat,
      userLng: profile.addressLng,
    });

    const rNameMatches = queryLower ? r.name.toLowerCase().includes(queryLower) : false;
    const rDishes = dishesByRest.get(r.id) ?? [];

    const matchingDishes: SafeDishItem[] = [];
    for (const d of rDishes) {
      const safety = activeSafetyChecker.evaluateDish({
        profile,
        constraints: effectiveConstraints,
        dish: d,
      });
      if (!safety.safe) continue;

      if (filters.veg_only && d.vegType !== "veg") continue;
      if (categoryLower && d.category.toLowerCase() !== categoryLower) continue;
      if (filters.max_price !== undefined && d.price > filters.max_price) continue;
      if (filters.min_spice !== undefined && d.spiceLevel < filters.min_spice) continue;
      if (filters.max_spice !== undefined && d.spiceLevel > filters.max_spice) continue;
      if (
        queryLower &&
        !rNameMatches &&
        !d.name.toLowerCase().includes(queryLower) &&
        !r.cuisine.toLowerCase().includes(queryLower)
      ) {
        continue;
      }

      const dishEta = d.prepMinutes + etaBase.travelMinutes;
      if (filters.max_eta_minutes !== undefined && dishEta > filters.max_eta_minutes) {
        continue;
      }

      matchingDishes.push({
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.name,
        category: d.category,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        eta_minutes: dishEta,
        rating: d.rating,
      });
    }

    if (matchingDishes.length === 0) continue;

    matchingDishes.sort((a, b) => b.rating - a.rating || a.price - b.price);
    const minDishEta = Math.min(...matchingDishes.map((d) => d.eta_minutes));

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      summary: safeRestaurantSummary(r.cuisine, r.city),
      rating: r.rating,
      price_band: r.priceBand,
      open_hours: r.openHours,
      is_open: r.isOpen,
      distance_km: etaBase.distanceKm,
      travel_minutes: etaBase.travelMinutes,
      eta_minutes: minDishEta,
      matching_dishes: matchingDishes.slice(0, 8),
    });
  }

  results.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes);
  const limit = Math.min(Math.max(filters.limit ?? 10, 1), 25);
  return results.slice(0, limit);
}

export async function getMenu(
  userId: string,
  restaurantId: string,
  options?: { now?: Date; enforceOpenHours?: boolean }
): Promise<{
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    summary: string;
    rating: number;
    open_hours: string;
    is_open: boolean;
    open_now: boolean;
    serviceable: boolean;
    distance_km: number;
    travel_minutes: number;
  };
  dishes: MenuDishResult[];
}> {
  const db = getDb();
  const profile = await getProfileOrThrow(userId);
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: `Restaurant '${restaurantId}' was not found.`,
      nextStep: "Search for restaurants in your city using search_restaurants.",
      httpStatus: 404,
    });
  }

  const serviceable = restaurant.city === profile.city;
  const openStatus = isRestaurantOpenNow({
    isOpen: restaurant.isOpen,
    openHours: restaurant.openHours,
    now: options?.now,
    enforceOpenHours: options?.enforceOpenHours,
  });

  const etaBase = computeDeliveryEtaMinutes({
    prepMinutesList: [],
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    userLat: profile.addressLat,
    userLng: profile.addressLng,
  });

  const restDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id));

  const menuDishes: MenuDishResult[] = restDishes
    .map((d) => {
      const safety = activeSafetyChecker.evaluateDish({
        profile,
        constraints: {},
        dish: d,
      });
      const blockedReasons = [...safety.reasons];
      if (!serviceable) {
        blockedReasons.push(`Restaurant is in ${restaurant.city}, not ${profile.city}`);
      }
      if (!openStatus.open) {
        blockedReasons.push("Restaurant is currently closed");
      }
      return {
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.name,
        category: d.category,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        eta_minutes: d.prepMinutes + etaBase.travelMinutes,
        rating: d.rating,
        safe_for_you: safety.safe && serviceable && openStatus.open,
        blocked_reasons: blockedReasons,
      };
    })
    .sort((a, b) => Number(b.safe_for_you) - Number(a.safe_for_you) || b.rating - a.rating);

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      summary: safeRestaurantSummary(restaurant.cuisine, restaurant.city),
      rating: restaurant.rating,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      open_now: openStatus.open,
      serviceable,
      distance_km: etaBase.distanceKm,
      travel_minutes: etaBase.travelMinutes,
    },
    dishes: menuDishes,
  };
}

export async function viewCart(userId: string): Promise<CartView> {
  const db = getDb();
  const [profile, cart] = await Promise.all([
    getProfileOrThrow(userId),
    getOrCreateCart(userId),
  ]);

  const [rows, restRows] = await Promise.all([
    db
      .select({
        quantity: cartItems.quantity,
        dish: dishes,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id)),
    cart.restaurantId
      ? db
          .select()
          .from(restaurants)
          .where(eq(restaurants.id, cart.restaurantId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  let restaurantObj: CartView["restaurant"] = null;
  let etaMinutes: number | null = null;

  const rest = restRows[0];
  if (rest && rows.length > 0) {
    restaurantObj = {
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      summary: safeRestaurantSummary(rest.cuisine, rest.city),
      open_hours: rest.openHours,
      is_open: rest.isOpen,
    };
    etaMinutes = computeDeliveryEtaMinutes({
      prepMinutesList: rows.map((r) => r.dish.prepMinutes),
      restaurantLat: rest.lat,
      restaurantLng: rest.lng,
      userLat: profile.addressLat,
      userLng: profile.addressLng,
    }).etaMinutes;
  }

  const lines: CartLine[] = rows.map(({ dish, quantity }) => ({
    dish_id: dish.id,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    unit_price: dish.price,
    quantity,
    line_total: dish.price * quantity,
    prep_minutes: dish.prepMinutes,
  }));

  const total = lines.reduce((sum, l) => sum + l.line_total, 0);

  return {
    cart_id: cart.id,
    version: cart.version,
    restaurant: restaurantObj,
    items: lines,
    total,
    eta_minutes: etaMinutes,
    constraints: cart.constraints ?? {},
  };
}

function mergeConstraints(
  existing: CartConstraints,
  incoming?: Partial<CartConstraints>
): CartConstraints {
  if (!incoming) return existing;
  const mergedAllergens = new Set([
    ...(existing.excludedAllergens ?? []),
    ...(incoming.excludedAllergens ?? []),
  ]);
  const maxTotal =
    existing.maxTotal !== undefined && incoming.maxTotal !== undefined
      ? Math.min(existing.maxTotal, incoming.maxTotal)
      : incoming.maxTotal ?? existing.maxTotal;
  const maxEtaMinutes =
    existing.maxEtaMinutes !== undefined && incoming.maxEtaMinutes !== undefined
      ? Math.min(existing.maxEtaMinutes, incoming.maxEtaMinutes)
      : incoming.maxEtaMinutes ?? existing.maxEtaMinutes;
  const maxSpice =
    existing.maxSpice !== undefined && incoming.maxSpice !== undefined
      ? Math.min(existing.maxSpice, incoming.maxSpice)
      : incoming.maxSpice ?? existing.maxSpice;
  const minSpice =
    existing.minSpice !== undefined && incoming.minSpice !== undefined
      ? Math.max(existing.minSpice, incoming.minSpice)
      : incoming.minSpice ?? existing.minSpice;

  return {
    maxTotal,
    maxEtaMinutes,
    excludedAllergens: mergedAllergens.size > 0 ? [...mergedAllergens] : undefined,
    vegOnly: existing.vegOnly || incoming.vegOnly || undefined,
    jainOnly: existing.jainOnly || incoming.jainOnly || undefined,
    maxSpice,
    minSpice,
  };
}

export async function addToCart(
  userId: string,
  input: {
    dish_id: string;
    quantity?: number;
    replace_cart?: boolean;
    max_total?: number;
    max_eta_minutes?: number;
    exclude_allergens?: string[];
  },
  options?: { now?: Date; enforceOpenHours?: boolean }
): Promise<CartView> {
  const db = getDb();
  const profile = await getProfileOrThrow(userId);
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: "Quantity must be a positive integer.",
      nextStep: "Pass quantity >= 1.",
      httpStatus: 400,
    });
  }

  const [dishRow] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, input.dish_id))
    .limit(1);

  if (!dishRow) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: `Dish '${input.dish_id}' not found.`,
      nextStep: "Search for dishes or inspect a restaurant menu first.",
      httpStatus: 404,
    });
  }

  const { dish, restaurant } = dishRow;
  if (restaurant.city !== profile.city) {
    throw new CommerceError({
      code: "NOT_SERVICEABLE",
      message: `${restaurant.name} is in ${restaurant.city}, outside your delivery city (${profile.city}).`,
      nextStep: "Search for restaurants in your delivery city.",
      httpStatus: 400,
    });
  }

  const openCheck = isRestaurantOpenNow({
    isOpen: restaurant.isOpen,
    openHours: restaurant.openHours,
    now: options?.now,
    enforceOpenHours: options?.enforceOpenHours,
  });
  if (!openCheck.open) {
    throw new CommerceError({
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} (${restaurant.id}) is currently closed.`,
      nextStep: "Pick an open restaurant in your city.",
      httpStatus: 400,
    });
  }

  const cart = await getOrCreateCart(userId);
  const existingRows = await db
    .select({ item: cartItems, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  const isDifferentRestaurant =
    cart.restaurantId !== null &&
    cart.restaurantId !== restaurant.id &&
    existingRows.length > 0;

  if (isDifferentRestaurant && !input.replace_cart) {
    throw new CommerceError({
      code: "DIFFERENT_RESTAURANT",
      message: `Your cart already has items from restaurant ${cart.restaurantId}.`,
      nextStep: "Pass replace_cart: true to clear the current cart and add from this restaurant.",
      httpStatus: 409,
    });
  }

  const nextConstraints = mergeConstraints(cart.constraints ?? {}, {
    maxTotal: input.max_total,
    maxEtaMinutes: input.max_eta_minutes,
    excludedAllergens: input.exclude_allergens,
  });

  const baseItems = isDifferentRestaurant
    ? []
    : existingRows.map((r) => ({
        dishId: r.dish.id,
        name: r.dish.name,
        vegType: r.dish.vegType,
        jainFriendly: r.dish.jainFriendly,
        allergens: r.dish.allergens,
        price: r.dish.price,
        quantity: r.item.quantity,
        prepMinutes: r.dish.prepMinutes,
      }));

  const existingMatch = baseItems.find((i) => i.dishId === dish.id);
  const candidateItems = existingMatch
    ? baseItems.map((i) =>
        i.dishId === dish.id ? { ...i, quantity: i.quantity + quantity } : i
      )
    : [
        ...baseItems,
        {
          dishId: dish.id,
          name: dish.name,
          vegType: dish.vegType,
          jainFriendly: dish.jainFriendly,
          allergens: dish.allergens,
          price: dish.price,
          quantity,
          prepMinutes: dish.prepMinutes,
        },
      ];

  const candidateEta = computeDeliveryEtaMinutes({
    prepMinutesList: candidateItems.map((i) => i.prepMinutes),
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    userLat: profile.addressLat,
    userLng: profile.addressLng,
  }).etaMinutes;

  const guardrail = activeSafetyChecker.checkCart({
    profile,
    constraints: nextConstraints,
    items: candidateItems,
    etaMinutes: candidateEta,
  });

  if (!guardrail.ok && guardrail.error) {
    throw new CommerceError({
      code: guardrail.error.code,
      message: guardrail.error.message,
      nextStep: guardrail.error.nextStep,
      httpStatus: 400,
    });
  }

  await db.transaction(async (tx) => {
    if (isDifferentRestaurant) {
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    }

    if (existingMatch && !isDifferentRestaurant) {
      await tx
        .update(cartItems)
        .set({ quantity: existingMatch.quantity + quantity })
        .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)));
    } else {
      await tx.insert(cartItems).values({
        cartId: cart.id,
        dishId: dish.id,
        quantity,
      });
    }

    await tx
      .update(carts)
      .set({
        restaurantId: restaurant.id,
        version: sql`${carts.version} + 1`,
        constraints: nextConstraints,
        updatedAt: new Date(),
      })
      .where(eq(carts.id, cart.id));
  });

  return viewCart(userId);
}

export async function updateCartItem(
  userId: string,
  dishId: string,
  quantity: number
): Promise<CartView> {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: "Quantity must be an integer >= 0.",
      nextStep: "Provide quantity >= 0 (0 removes the item).",
      httpStatus: 400,
    });
  }

  const db = getDb();
  const profile = await getProfileOrThrow(userId);
  const cart = await getOrCreateCart(userId);

  const existingRows = await db
    .select({ item: cartItems, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  const target = existingRows.find((r) => r.dish.id === dishId);
  if (!target) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: `Dish '${dishId}' is not in your cart.`,
      nextStep: "Call view_cart to see items currently in your cart.",
      httpStatus: 404,
    });
  }

  if (quantity > 0 && cart.restaurantId) {
    const [rest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);
    if (rest) {
      const candidateItems = existingRows.map((r) => ({
        name: r.dish.name,
        vegType: r.dish.vegType,
        jainFriendly: r.dish.jainFriendly,
        allergens: r.dish.allergens,
        price: r.dish.price,
        quantity: r.dish.id === dishId ? quantity : r.item.quantity,
        prepMinutes: r.dish.prepMinutes,
      }));
      const eta = computeDeliveryEtaMinutes({
        prepMinutesList: candidateItems.map((i) => i.prepMinutes),
        restaurantLat: rest.lat,
        restaurantLng: rest.lng,
        userLat: profile.addressLat,
        userLng: profile.addressLng,
      }).etaMinutes;

      const check = activeSafetyChecker.checkCart({
        profile,
        constraints: cart.constraints ?? {},
        items: candidateItems,
        etaMinutes: eta,
      });
      if (!check.ok && check.error) {
        throw new CommerceError({
          code: check.error.code,
          message: check.error.message,
          nextStep: check.error.nextStep,
          httpStatus: 400,
        });
      }
    }
  }

  await db.transaction(async (tx) => {
    if (quantity === 0) {
      await tx
        .delete(cartItems)
        .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));
    } else {
      await tx
        .update(cartItems)
        .set({ quantity })
        .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));
    }

    const remaining = await tx
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));

    await tx
      .update(carts)
      .set({
        restaurantId: remaining.length === 0 ? null : cart.restaurantId,
        version: sql`${carts.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(carts.id, cart.id));
  });

  return viewCart(userId);
}

export async function updateCartConstraints(
  userId: string,
  incoming: Partial<CartConstraints>
): Promise<CartView> {
  const db = getDb();
  const cart = await getOrCreateCart(userId);
  const nextConstraints = mergeConstraints(cart.constraints ?? {}, incoming);
  await db
    .update(carts)
    .set({
      constraints: nextConstraints,
      version: sql`${carts.version} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));
  return viewCart(userId);
}

export async function previewOrder(
  userId: string,
  input?: {
    max_total?: number;
    max_eta_minutes?: number;
    exclude_allergens?: string[];
  },
  options?: { now?: Date; enforceOpenHours?: boolean }
): Promise<OrderPreviewResult> {
  const db = getDb();
  const profile = await getProfileOrThrow(userId);
  const cart = await getOrCreateCart(userId);
  const now = options?.now ?? new Date();

  const rows = await db
    .select({ item: cartItems, dish: dishes })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  if (!cart.restaurantId || rows.length === 0) {
    throw new CommerceError({
      code: "EMPTY_CART",
      message: "Your cart is empty.",
      nextStep: "Add at least one safe dish using add_to_cart before previewing.",
      httpStatus: 400,
    });
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "Restaurant for your cart was not found.",
      nextStep: "Clear your cart and search again.",
      httpStatus: 404,
    });
  }

  if (restaurant.city !== profile.city) {
    throw new CommerceError({
      code: "NOT_SERVICEABLE",
      message: `${restaurant.name} (${restaurant.city}) is outside your delivery city (${profile.city}).`,
      nextStep: "Replace your cart with a restaurant in your delivery city.",
      httpStatus: 400,
    });
  }

  const openCheck = isRestaurantOpenNow({
    isOpen: restaurant.isOpen,
    openHours: restaurant.openHours,
    now,
    enforceOpenHours: options?.enforceOpenHours,
  });
  if (!openCheck.open) {
    throw new CommerceError({
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} is currently closed.`,
      nextStep: "Choose an open restaurant instead.",
      httpStatus: 400,
    });
  }

  const effectiveConstraints = mergeConstraints(cart.constraints ?? {}, {
    maxTotal: input?.max_total,
    maxEtaMinutes: input?.max_eta_minutes,
    excludedAllergens: input?.exclude_allergens,
  });

  const eta = computeDeliveryEtaMinutes({
    prepMinutesList: rows.map((r) => r.dish.prepMinutes),
    restaurantLat: restaurant.lat,
    restaurantLng: restaurant.lng,
    userLat: profile.addressLat,
    userLng: profile.addressLng,
  }).etaMinutes;

  const guardrail = activeSafetyChecker.checkCart({
    profile,
    constraints: effectiveConstraints,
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

  if (!guardrail.ok && guardrail.error) {
    throw new CommerceError({
      code: guardrail.error.code,
      message: guardrail.error.message,
      nextStep: guardrail.error.nextStep,
      httpStatus: 400,
    });
  }

  // Persist tightened constraints if any were supplied on preview
  let cartVersion = cart.version;
  if (
    input?.max_total !== undefined ||
    input?.max_eta_minutes !== undefined ||
    (input?.exclude_allergens && input.exclude_allergens.length > 0)
  ) {
    const [updated] = await db
      .update(carts)
      .set({
        constraints: effectiveConstraints,
        version: sql`${carts.version} + 1`,
        updatedAt: now,
      })
      .where(eq(carts.id, cart.id))
      .returning({ version: carts.version });
    cartVersion = updated.version;
  }

  const lines: CartLine[] = rows.map(({ dish, item }) => ({
    dish_id: dish.id,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    unit_price: dish.price,
    quantity: item.quantity,
    line_total: dish.price * item.quantity,
    prep_minutes: dish.prepMinutes,
  }));

  const total = lines.reduce((sum, l) => sum + l.line_total, 0);
  const address: AddressSnapshot = {
    city: profile.city,
    text: profile.addressText,
    lat: profile.addressLat,
    lng: profile.addressLng,
  };

  const confirmationId = `conf_${crypto.randomBytes(16).toString("hex")}`;
  const cartHash = computeCartHash({
    userId,
    cartVersion,
    restaurantId: restaurant.id,
    total,
    address,
    items: rows.map((r) => ({ dishId: r.dish.id, quantity: r.item.quantity })),
  });
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

  await db.insert(confirmations).values({
    id: confirmationId,
    userId,
    cartVersion,
    cartHash,
    total,
    etaMinutes: eta,
    addressSnapshot: address,
    highValueRequired: guardrail.requiresHighValueConfirmation,
    overBudgetRequired: guardrail.requiresOverBudgetConfirmation,
    expiresAt,
  });

  return {
    confirmation_id: confirmationId,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
    },
    lines,
    total,
    eta_minutes: eta,
    address,
    warnings: guardrail.warnings,
    requires_high_value_confirmation: guardrail.requiresHighValueConfirmation,
    requires_over_budget_confirmation: guardrail.requiresOverBudgetConfirmation,
    expires_at: expiresAt.toISOString(),
  };
}

export async function placeOrder(
  userId: string,
  input: {
    confirmation_id: string;
    confirm_high_value?: boolean;
    confirm_over_budget?: boolean;
  },
  options?: { now?: Date; enforceOpenHours?: boolean }
): Promise<OrderSummaryResult> {
  const db = getDb();
  const now = options?.now ?? new Date();

  return db.transaction(async (tx) => {
    const [conf] = await tx
      .select()
      .from(confirmations)
      .where(eq(confirmations.id, input.confirmation_id))
      .limit(1);

    if (!conf) {
      throw new CommerceError({
        code: "CONFIRMATION_INVALID",
        message: "Confirmation ID is invalid or does not exist.",
        nextStep: "Call preview_order to generate a fresh confirmation_id.",
        httpStatus: 400,
      });
    }

    // Ownership isolation: another user's confirmation returns NOT_FOUND
    if (conf.userId !== userId) {
      throw new CommerceError({
        code: "NOT_FOUND",
        message: "Confirmation not found.",
        nextStep: "Call preview_order for your own cart.",
        httpStatus: 404,
      });
    }

    if (conf.usedAt !== null) {
      throw new CommerceError({
        code: "CONFIRMATION_INVALID",
        message: "This confirmation ID has already been used.",
        nextStep: "Call preview_order if you want to place a new order.",
        httpStatus: 400,
      });
    }

    if (conf.expiresAt.getTime() <= now.getTime()) {
      throw new CommerceError({
        code: "CONFIRMATION_EXPIRED",
        message: "This confirmation ID has expired (5-minute limit).",
        nextStep: "Call preview_order again to get a fresh confirmation_id.",
        httpStatus: 400,
      });
    }

    const [profile] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1);
    if (!profile) {
      throw new CommerceError({
        code: "NOT_FOUND",
        message: "Profile not found.",
        nextStep: "Create your profile first.",
        httpStatus: 404,
      });
    }

    const [cart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, userId))
      .limit(1);
    if (!cart || !cart.restaurantId) {
      throw new CommerceError({
        code: "CART_CHANGED",
        message: "Your cart is empty or changed since preview.",
        nextStep: "Add items and call preview_order again.",
        httpStatus: 409,
      });
    }

    const rows = await tx
      .select({ item: cartItems, dish: dishes })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    if (rows.length === 0) {
      throw new CommerceError({
        code: "CART_CHANGED",
        message: "Your cart is empty since preview.",
        nextStep: "Add items and call preview_order again.",
        httpStatus: 409,
      });
    }

    const [restaurant] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);

    if (!restaurant) {
      throw new CommerceError({
        code: "NOT_FOUND",
        message: "Restaurant not found.",
        nextStep: "Search for another restaurant.",
        httpStatus: 404,
      });
    }

    if (restaurant.city !== profile.city) {
      throw new CommerceError({
        code: "NOT_SERVICEABLE",
        message: `${restaurant.name} (${restaurant.city}) is not serviceable in ${profile.city}.`,
        nextStep: "Update your cart to a restaurant in your delivery city.",
        httpStatus: 400,
      });
    }

    const openCheck = isRestaurantOpenNow({
      isOpen: restaurant.isOpen,
      openHours: restaurant.openHours,
      now,
      enforceOpenHours: options?.enforceOpenHours,
    });
    if (!openCheck.open) {
      throw new CommerceError({
        code: "RESTAURANT_CLOSED",
        message: `${restaurant.name} is currently closed.`,
        nextStep: "Choose an open restaurant.",
        httpStatus: 400,
      });
    }

    const total = rows.reduce((sum, r) => sum + r.dish.price * r.item.quantity, 0);
    const currentAddress: AddressSnapshot = {
      city: profile.city,
      text: profile.addressText,
      lat: profile.addressLat,
      lng: profile.addressLng,
    };
    const currentHash = computeCartHash({
      userId,
      cartVersion: cart.version,
      restaurantId: restaurant.id,
      total,
      address: currentAddress,
      items: rows.map((r) => ({ dishId: r.dish.id, quantity: r.item.quantity })),
    });

    if (conf.cartVersion !== cart.version || conf.cartHash !== currentHash) {
      throw new CommerceError({
        code: "CART_CHANGED",
        message: "Cart or delivery profile changed after preview.",
        nextStep: "Call preview_order again to confirm the updated order.",
        httpStatus: 409,
      });
    }

    const eta = computeDeliveryEtaMinutes({
      prepMinutesList: rows.map((r) => r.dish.prepMinutes),
      restaurantLat: restaurant.lat,
      restaurantLng: restaurant.lng,
      userLat: profile.addressLat,
      userLng: profile.addressLng,
    }).etaMinutes;

    const guardrail = activeSafetyChecker.checkCart({
      profile,
      constraints: cart.constraints ?? {},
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

    if (!guardrail.ok && guardrail.error) {
      throw new CommerceError({
        code: guardrail.error.code,
        message: guardrail.error.message,
        nextStep: guardrail.error.nextStep,
        httpStatus: 400,
      });
    }

    if (guardrail.requiresHighValueConfirmation && !input.confirm_high_value) {
      throw new CommerceError({
        code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
        message: `Order total is ₹${total} (above ₹2,000) and requires explicit second confirmation.`,
        nextStep: "Ask the user for a second confirmation, then call place_order with confirm_high_value: true.",
        httpStatus: 400,
      });
    }

    if (guardrail.requiresOverBudgetConfirmation && !input.confirm_over_budget) {
      throw new CommerceError({
        code: "OVER_BUDGET_CONFIRMATION_REQUIRED",
        message: `Order total ₹${total} exceeds your profile budget ₹${profile.defaultBudget}.`,
        nextStep: "Ask the user to confirm going over budget, then pass confirm_over_budget: true.",
        httpStatus: 400,
      });
    }

    // Atomic single-use redemption inside transaction
    const redeemed = await tx
      .update(confirmations)
      .set({ usedAt: now })
      .where(and(eq(confirmations.id, conf.id), isNull(confirmations.usedAt)))
      .returning({ id: confirmations.id });

    if (redeemed.length === 0) {
      throw new CommerceError({
        code: "CONFIRMATION_INVALID",
        message: "Confirmation ID was already redeemed.",
        nextStep: "Call preview_order for a new confirmation_id.",
        httpStatus: 409,
      });
    }

    const orderId = `ORD-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    await tx.insert(orders).values({
      id: orderId,
      userId,
      restaurantId: restaurant.id,
      confirmationId: conf.id,
      total,
      etaMinutes: eta,
      addressSnapshot: currentAddress,
      placedAt: now,
    });

    await tx.insert(orderItems).values(
      rows.map((r) => ({
        orderId,
        dishId: r.dish.id,
        dishNameSnapshot: r.dish.name,
        unitPrice: r.dish.price,
        quantity: r.item.quantity,
      }))
    );

    // Clear cart and reset constraints
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx
      .update(carts)
      .set({
        restaurantId: null,
        constraints: {},
        version: sql`${carts.version} + 1`,
        updatedAt: now,
      })
      .where(eq(carts.id, cart.id));

    const status = computeOrderStatus({ placedAt: now, now });

    return {
      order_id: orderId,
      status,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
      },
      items: rows.map((r) => ({
        dish_id: r.dish.id,
        name: r.dish.name,
        unit_price: r.dish.price,
        quantity: r.item.quantity,
        line_total: r.dish.price * r.item.quantity,
      })),
      total,
      eta_minutes: eta,
      address: currentAddress,
      placed_at: now.toISOString(),
      cancelled_at: null,
      can_cancel: canCancelOrder(status),
    };
  });
}

export async function trackOrder(
  userId: string,
  orderId?: string,
  options?: { now?: Date }
): Promise<OrderSummaryResult> {
  const db = getDb();
  const now = options?.now ?? new Date();

  const [order] = orderId
    ? await db
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
        .limit(1)
    : await db
        .select()
        .from(orders)
        .where(eq(orders.userId, userId))
        .orderBy(desc(orders.placedAt))
        .limit(1);

  if (!order) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: orderId
        ? `Order '${orderId}' was not found.`
        : "You have no orders yet.",
      nextStep: "Place an order first or check your order ID.",
      httpStatus: 404,
    });
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, order.restaurantId))
    .limit(1);

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));

  const status = computeOrderStatus({
    placedAt: order.placedAt,
    statusOverride: order.statusOverride,
    now,
  });

  return {
    order_id: order.id,
    status,
    restaurant: {
      id: order.restaurantId,
      name: restaurant?.name ?? order.restaurantId,
      city: restaurant?.city ?? order.addressSnapshot.city,
      cuisine: restaurant?.cuisine ?? "Indian",
    },
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: i.dishNameSnapshot,
      unit_price: i.unitPrice,
      quantity: i.quantity,
      line_total: i.unitPrice * i.quantity,
    })),
    total: order.total,
    eta_minutes: order.etaMinutes,
    address: order.addressSnapshot,
    placed_at: order.placedAt.toISOString(),
    cancelled_at: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    can_cancel: canCancelOrder(status),
  };
}

export async function listOrders(
  userId: string,
  options?: { now?: Date }
): Promise<OrderSummaryResult[]> {
  const db = getDb();
  const userOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt))
    .limit(25);

  const results: OrderSummaryResult[] = [];
  for (const o of userOrders) {
    results.push(await trackOrder(userId, o.id, options));
  }
  return results;
}

export async function cancelOrder(
  userId: string,
  orderId: string,
  options?: { now?: Date }
): Promise<OrderSummaryResult> {
  const db = getDb();
  const now = options?.now ?? new Date();

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);

  if (!order) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: `Order '${orderId}' was not found.`,
      nextStep: "Check your order ID with track_order.",
      httpStatus: 404,
    });
  }

  const currentStatus = computeOrderStatus({
    placedAt: order.placedAt,
    statusOverride: order.statusOverride,
    now,
  });

  if (!canCancelOrder(currentStatus)) {
    throw new CommerceError({
      code: "TOO_LATE_TO_CANCEL",
      message: `Order '${order.id}' is already ${currentStatus} and cannot be cancelled.`,
      nextStep: "Cancellation is only allowed while PLACED or ACCEPTED.",
      httpStatus: 409,
    });
  }

  await db
    .update(orders)
    .set({
      statusOverride: "CANCELLED",
      cancelledAt: now,
    })
    .where(and(eq(orders.id, order.id), eq(orders.userId, userId)));

  return trackOrder(userId, order.id, { now });
}
