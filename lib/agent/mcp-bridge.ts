import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import type { StoredPreviewSnapshot } from "@/lib/agent/confirmation-gate";

export interface ToolTraceEntry {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  durationMs: number;
}

export interface McpBridgeSession {
  tools: ToolSet;
  trace: ToolTraceEntry[];
  getLatestPreview: () => StoredPreviewSnapshot | null;
  getPlacedOrder: () => Record<string, unknown> | null;
  callDirect: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<{ isError: boolean; structuredContent: Record<string, unknown>; text: string }>;
  close: () => Promise<void>;
}

export async function createGenieMcpBridge(params: {
  mcpUrl: string;
  bearerToken: string;
  allowPlaceOrder: boolean;
  onToolEvent?: (event: {
    type: "tool_start" | "tool_result";
    name: string;
    args?: Record<string, unknown>;
    result?: unknown;
    isError?: boolean;
    durationMs?: number;
  }) => void;
}): Promise<McpBridgeSession> {
  const client = new Client(
    { name: "twiggy-genie-web", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } }
  );
  const transport = new StreamableHTTPClientTransport(new URL(params.mcpUrl), {
    requestInit: {
      headers: {
        authorization: `Bearer ${params.bearerToken}`,
      },
    },
  });
  await client.connect(transport);

  const trace: ToolTraceEntry[] = [];
  let latestPreview: StoredPreviewSnapshot | null = null;
  let placedOrder: Record<string, unknown> | null = null;

  async function callDirect(name: string, args: Record<string, unknown>) {
    const start = Date.now();
    params.onToolEvent?.({ type: "tool_start", name, args });

    const res = await client.callTool({ name, arguments: args });
    const durationMs = Date.now() - start;
    const isError = Boolean(res.isError);
    const structuredContent = (res.structuredContent ?? {}) as Record<string, unknown>;
    const textBlock = res.content?.find(
      (c): c is { type: "text"; text: string } => c.type === "text"
    );
    const text = textBlock?.text ?? JSON.stringify(structuredContent);

    if (!isError && name === "preview_order" && structuredContent.confirmation_id) {
      latestPreview = structuredContent as unknown as StoredPreviewSnapshot;
    }
    if (!isError && name === "place_order" && structuredContent.order_id) {
      placedOrder = structuredContent;
    }

    const resultPayload = Object.keys(structuredContent).length > 0 ? structuredContent : { text };
    trace.push({ name, args, result: resultPayload, isError, durationMs });
    params.onToolEvent?.({
      type: "tool_result",
      name,
      result: resultPayload,
      isError,
      durationMs,
    });

    return { isError, structuredContent, text };
  }

  const tools: ToolSet = {
    search_restaurants: tool({
      description:
        "Search open restaurants and safe dishes in the user's city. Automatically filters for diet, allergens, price, rating, spice, and delivery ETA.",
      inputSchema: z.object({
        query: z.string().optional(),
        cuisine: z.string().optional(),
        category: z.string().optional(),
        veg_only: z.boolean().optional(),
        max_price: z.number().int().positive().optional(),
        min_rating: z.number().min(0).max(5).optional(),
        max_eta_minutes: z.number().int().positive().optional(),
        min_spice: z.number().int().min(0).max(5).optional(),
        max_spice: z.number().int().min(0).max(5).optional(),
        exclude_allergens: z.array(z.string()).optional(),
        limit: z.number().int().min(1).max(25).optional(),
      }),
      execute: async (args) => {
        const res = await callDirect("search_restaurants", args);
        return res.structuredContent;
      },
    }),

    get_menu: tool({
      description:
        "Get all dishes for a restaurant_id, including safe_for_you and blocked_reasons.",
      inputSchema: z.object({
        restaurant_id: z.string().min(1),
      }),
      execute: async (args) => {
        const res = await callDirect("get_menu", args);
        return res.structuredContent;
      },
    }),

    add_to_cart: tool({
      description:
        "Add a dish to the cart. Use replace_cart: true if switching restaurants.",
      inputSchema: z.object({
        dish_id: z.string().min(1),
        quantity: z.number().int().min(1).default(1),
        replace_cart: z.boolean().optional(),
        max_total: z.number().int().positive().optional(),
        exclude_allergens: z.array(z.string()).optional(),
      }),
      execute: async (args) => {
        const res = await callDirect("add_to_cart", args);
        return res.structuredContent;
      },
    }),

    update_cart_item: tool({
      description:
        "Set the exact quantity of a dish in the cart (use quantity=2 for 'make it two', quantity=0 to remove).",
      inputSchema: z.object({
        dish_id: z.string().min(1),
        quantity: z.number().int().min(0),
      }),
      execute: async (args) => {
        const res = await callDirect("update_cart_item", args);
        return res.structuredContent;
      },
    }),

    view_cart: tool({
      description: "View current cart items, total, ETA, and constraints.",
      inputSchema: z.object({}),
      execute: async () => {
        const res = await callDirect("view_cart", {});
        return res.structuredContent;
      },
    }),

    preview_order: tool({
      description:
        "Generate an order preview (lines, total, ETA, address, warnings, confirmation_id). Always show this to the user and wait for explicit yes before placing.",
      inputSchema: z.object({
        max_total: z.number().int().positive().optional(),
        max_eta_minutes: z.number().int().positive().optional(),
        exclude_allergens: z.array(z.string()).optional(),
      }),
      execute: async (args) => {
        const res = await callDirect("preview_order", args);
        return res.structuredContent;
      },
    }),

    track_order: tool({
      description: "Track live status of an order (or latest order if omitted).",
      inputSchema: z.object({
        order_id: z.string().optional(),
      }),
      execute: async (args) => {
        const res = await callDirect("track_order", args);
        return res.structuredContent;
      },
    }),

    cancel_order: tool({
      description: "Cancel an order while status is PLACED or ACCEPTED.",
      inputSchema: z.object({
        order_id: z.string().min(1),
      }),
      execute: async (args) => {
        const res = await callDirect("cancel_order", args);
        return res.structuredContent;
      },
    }),
  };

  // Code-enforced "yes": place_order is only exposed when an earlier turn showed a preview
  // and this turn passed the deterministic confirmation gate!
  if (params.allowPlaceOrder) {
    tools.place_order = tool({
      description:
        "Place the confirmed order using the confirmation_id from an earlier turn's preview.",
      inputSchema: z.object({
        confirmation_id: z.string().min(1),
        confirm_high_value: z.boolean().optional(),
        confirm_over_budget: z.boolean().optional(),
      }),
      execute: async (args) => {
        const res = await callDirect("place_order", args);
        return res.structuredContent;
      },
    });
  }

  return {
    tools,
    trace,
    getLatestPreview: () => latestPreview,
    getPlacedOrder: () => placedOrder,
    callDirect,
    close: async () => {
      await client.close();
    },
  };
}
