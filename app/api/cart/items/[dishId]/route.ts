import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { updateCartItem } from "@/lib/services/commerce";

const UpdateItemSchema = z.object({
  quantity: z.number().int().min(0),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ dishId: string }> }
) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const { dishId } = await context.params;
    const raw = await parseJsonBody(req);
    const data = UpdateItemSchema.parse(raw);
    const cart = await updateCartItem(gate.auth.userId, dishId, data.quantity);
    return NextResponse.json({ cart });
  } catch (err) {
    return errorToResponse(err);
  }
}
