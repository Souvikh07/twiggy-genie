import type { AuthInfo, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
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
  viewCart,
} from "@/lib/services/commerce";

const DishSchema = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  category: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
});

const MenuDishSchema = DishSchema.extend({
  safe_for_you: z.boolean(),
  blocked_reasons: z.array(z.string()),
});

const CartLineSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  unit_price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
  prep_minutes: z.number(),
});

const CartOutputSchema = z.object({
  cart_id: z.string(),
  version: z.number(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      summary: z.string(),
      open_hours: z.string(),
      is_open: z.boolean(),
    })
    .nullable(),
  items: z.array(CartLineSchema),
  total: z.number(),
  eta_minutes: z.number().nullable(),
  constraints: z.record(z.string(), z.unknown()),
});

const AddressSchema = z.object({
  city: z.string(),
  text: z.string(),
  lat: z.number(),
  lng: z.number(),
});

const OrderOutputSchema = z.object({
  order_id: z.string(),
  status: z.string(),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
  }),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      unit_price: z.number(),
      quantity: z.number(),
      line_total: z.number(),
    })
  ),
  total: z.number(),
  eta_minutes: z.number(),
  address: AddressSchema,
  placed_at: z.string(),
  cancelled_at: z.string().nullable(),
  can_cancel: z.boolean(),
});

function extractUserId(ctx: { http?: { authInfo?: AuthInfo; req?: Request } }): string {
  const authInfo = ctx.http?.authInfo ?? ctx.http?.req?.auth;
  const userId = authInfo?.extra?.userId ?? authInfo?.clientId;
  if (typeof userId !== "string" || !userId) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "Authenticated user context missing.",
      nextStep: "Provide a valid Bearer token.",
      httpStatus: 401,
    });
  }
  return userId;
}

function toMcpError(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true as const,
      content: [
        {
          type: "text" as const,
          text: `[${err.code}] ${err.message} Next step: ${err.nextStep}`,
        },
      ],
      structuredContent: {
        error: true,
        code: err.code,
        message: err.message,
        next_step: err.nextStep,
      },
    };
  }
  const message = err instanceof Error ? err.message : "Unexpected server error";
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: `[INTERNAL_ERROR] ${message}`,
      },
    ],
    structuredContent: {
      error: true,
      code: "INTERNAL_ERROR",
      message,
      next_step: "Retry or verify your inputs.",
    },
  };
}

export function registerTwiggyMcpTools(server: McpServer): void {
  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants & Safe Dishes",
      description:
        "Search open restaurants and safe dishes in the user's delivery city. Automatically filters for the user's diet, profile allergens, and ETA/price limits. Do NOT put dietary words (like 'jain', 'veg', 'gluten free') in query; pass category='dessert' for desserts.",
      inputSchema: z.object({
        query: z.string().optional().describe("Dish, cuisine, or restaurant name query"),
        cuisine: z.string().optional().describe("Cuisine filter e.g. South Indian, Biryani, Chinese"),
        category: z.string().optional().describe("Dish category filter e.g. dessert"),
        veg_only: z.boolean().optional().describe("Restrict to vegetarian dishes"),
        max_price: z.number().int().positive().optional().describe("Maximum dish price in INR"),
        min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
        max_eta_minutes: z.number().int().positive().optional().describe("Maximum delivery ETA in minutes"),
        min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)"),
        max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)"),
        exclude_allergens: z.array(z.string()).optional().describe("Additional allergens to exclude"),
        limit: z.number().int().min(1).max(25).optional().describe("Max restaurants to return (default 10)"),
      }),
      outputSchema: z.object({
        count: z.number(),
        restaurants: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            summary: z.string(),
            rating: z.number(),
            price_band: z.number(),
            open_hours: z.string(),
            is_open: z.boolean(),
            distance_km: z.number(),
            travel_minutes: z.number(),
            eta_minutes: z.number(),
            matching_dishes: z.array(DishSchema),
          })
        ),
      }),
    },
    async (args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const restaurants = await searchRestaurants(userId, args);
        const structuredContent = {
          count: restaurants.length,
          restaurants,
        };
        const summary =
          restaurants.length === 0
            ? "No matching safe open restaurants found in your city for these filters."
            : `Found ${restaurants.length} open restaurant(s): ${restaurants
                .slice(0, 5)
                .map((r) => `${r.name} (${r.id}, ${r.cuisine}, ETA ~${r.eta_minutes}m)`)
                .join("; ")}.`;
        return {
          content: [{ type: "text", text: summary }],
          structuredContent,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get Restaurant Menu",
      description:
        "Inspect all dishes for a specific restaurant_id, including each dish's safe_for_you flag and blocked_reasons for the current user.",
      inputSchema: z.object({
        restaurant_id: z.string().min(1).describe("Restaurant ID e.g. R001"),
      }),
      outputSchema: z.object({
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          summary: z.string(),
          rating: z.number(),
          open_hours: z.string(),
          is_open: z.boolean(),
          open_now: z.boolean(),
          serviceable: z.boolean(),
          distance_km: z.number(),
          travel_minutes: z.number(),
        }),
        dishes: z.array(MenuDishSchema),
      }),
    },
    async (args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const menu = await getMenu(userId, args.restaurant_id);
        const safeCount = menu.dishes.filter((d) => d.safe_for_you).length;
        return {
          content: [
            {
              type: "text",
              text: `${menu.restaurant.name} (${menu.restaurant.id}, ${menu.restaurant.summary}): ${menu.dishes.length} dishes (${safeCount} safe for you), open_now=${menu.restaurant.open_now}, serviceable=${menu.restaurant.serviceable}.`,
            },
          ],
          structuredContent: menu,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add Dish to Cart",
      description:
        "Add a dish to the user's cart. Enforces diet, allergens, closed-restaurant, cross-city, one-restaurant-per-cart, and stated max_total limits.",
      inputSchema: z.object({
        dish_id: z.string().min(1).describe("Dish ID e.g. D0001"),
        quantity: z.number().int().min(1).default(1).describe("Quantity to add (default 1)"),
        replace_cart: z.boolean().optional().describe("Replace cart if adding from a different restaurant"),
        max_total: z.number().int().positive().optional().describe("Hard max cart total constraint in INR"),
        exclude_allergens: z.array(z.string()).optional().describe("Additional allergens to exclude"),
      }),
      outputSchema: CartOutputSchema,
    },
    async (args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const cart = await addToCart(userId, args);
        return {
          content: [
            {
              type: "text",
              text: `Cart updated (${cart.restaurant?.name ?? "empty"}): ${cart.items.length} line(s), total ₹${cart.total}, ETA ${cart.eta_minutes ?? "N/A"} min.`,
            },
          ],
          structuredContent: cart as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  server.registerTool(
    "update_cart_item",
    {
      title: "Update Cart Item Quantity",
      description:
        "Set the exact quantity for a dish already in the cart. Pass quantity=0 to remove the item.",
      inputSchema: z.object({
        dish_id: z.string().min(1).describe("Dish ID currently in cart"),
        quantity: z.number().int().min(0).describe("New quantity (0 removes the item)"),
      }),
      outputSchema: CartOutputSchema,
    },
    async (args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const cart = await updateCartItem(userId, args.dish_id, args.quantity);
        return {
          content: [
            {
              type: "text",
              text:
                cart.items.length === 0
                  ? "Cart is now empty."
                  : `Updated cart: ${cart.items.length} line(s), total ₹${cart.total}, ETA ${cart.eta_minutes ?? "N/A"} min.`,
            },
          ],
          structuredContent: cart as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  server.registerTool(
    "view_cart",
    {
      title: "View Current Cart",
      description: "Inspect the user's current cart items, total price, ETA, and active constraints.",
      inputSchema: z.object({}),
      outputSchema: CartOutputSchema,
    },
    async (_args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const cart = await viewCart(userId);
        return {
          content: [
            {
              type: "text",
              text:
                cart.items.length === 0
                  ? "Your cart is currently empty."
                  : `Cart from ${cart.restaurant?.name}: ${cart.items
                      .map((i) => `${i.quantity}x ${i.name} (₹${i.line_total})`)
                      .join(", ")}. Total ₹${cart.total}, ETA ${cart.eta_minutes} min.`,
            },
          ],
          structuredContent: cart as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  server.registerTool(
    "preview_order",
    {
      title: "Preview Order & Generate Confirmation ID",
      description:
        "Preview the order with lines, total, ETA, delivery address, warnings, and a 5-minute single-use confirmation_id. Show this preview to the user and wait for an explicit yes before calling place_order.",
      inputSchema: z.object({
        max_total: z.number().int().positive().optional().describe("Optional hard total budget limit in INR"),
        max_eta_minutes: z.number().int().positive().optional().describe("Optional hard ETA limit in minutes"),
        exclude_allergens: z.array(z.string()).optional().describe("Optional additional allergens to block"),
      }),
      outputSchema: z.object({
        confirmation_id: z.string(),
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
        }),
        lines: z.array(CartLineSchema),
        total: z.number(),
        eta_minutes: z.number(),
        address: AddressSchema,
        warnings: z.array(z.string()),
        requires_high_value_confirmation: z.boolean(),
        requires_over_budget_confirmation: z.boolean(),
        expires_at: z.string(),
      }),
    },
    async (args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const preview = await previewOrder(userId, args);
        return {
          content: [
            {
              type: "text",
              text: `Order preview (${preview.confirmation_id}): ${preview.lines
                .map((l) => `${l.quantity}x ${l.name}`)
                .join(", ")} from ${preview.restaurant.name}. Total ₹${preview.total}, ETA ${preview.eta_minutes} min to ${preview.address.text} (${preview.address.city}).${
                preview.warnings.length > 0 ? ` Warnings: ${preview.warnings.join(" ")}` : ""
              } Ask the user for explicit confirmation before calling place_order.`,
            },
          ],
          structuredContent: preview as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place the order using a valid, unexpired confirmation_id from preview_order. Fails without a valid confirmation_id. Set confirm_high_value or confirm_over_budget only after the user explicitly agreed to that specific warning.",
      inputSchema: z.object({
        confirmation_id: z.string().min(1).describe("Confirmation ID from preview_order"),
        confirm_high_value: z.boolean().optional().describe("Set true only after user explicitly confirms order > ₹2,000"),
        confirm_over_budget: z.boolean().optional().describe("Set true only after user explicitly confirms exceeding profile budget"),
      }),
      outputSchema: OrderOutputSchema,
    },
    async (args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const order = await placeOrder(userId, args);
        return {
          content: [
            {
              type: "text",
              text: `Order ${order.order_id} placed (${order.status}) from ${order.restaurant.name}. Total ₹${order.total}, ETA ${order.eta_minutes} min.`,
            },
          ],
          structuredContent: order as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Check live status (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED or CANCELLED) for an order_id, or the latest order if omitted.",
      inputSchema: z.object({
        order_id: z.string().optional().describe("Order ID to track; defaults to latest order"),
      }),
      outputSchema: OrderOutputSchema,
    },
    async (args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const order = await trackOrder(userId, args.order_id);
        return {
          content: [
            {
              type: "text",
              text: `Order ${order.order_id} is ${order.status} (total ₹${order.total}, ETA ${order.eta_minutes} min, can_cancel=${order.can_cancel}).`,
            },
          ],
          structuredContent: order as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description:
        "Cancel an order. Allowed only while status is PLACED or ACCEPTED.",
      inputSchema: z.object({
        order_id: z.string().min(1).describe("Order ID to cancel"),
      }),
      outputSchema: OrderOutputSchema,
    },
    async (args, ctx) => {
      try {
        const userId = extractUserId(ctx);
        const order = await cancelOrder(userId, args.order_id);
        return {
          content: [
            {
              type: "text",
              text: `Order ${order.order_id} has been ${order.status}.`,
            },
          ],
          structuredContent: order as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return toMcpError(err);
      }
    }
  );
}
