import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { addToCart } from "@/lib/services/commerce";

const AddItemSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().positive().optional(),
  replace_cart: z.boolean().optional(),
  max_total: z.number().int().positive().optional(),
  exclude_allergens: z.array(z.string()).optional(),
});

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const raw = await parseJsonBody(req);
    const data = AddItemSchema.parse(raw);
    const cart = await addToCart(gate.auth.userId, data);
    return NextResponse.json({ cart });
  } catch (err) {
    return errorToResponse(err);
  }
}
