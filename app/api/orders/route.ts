import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { listOrders, placeOrder } from "@/lib/services/commerce";

export const dynamic = "force-dynamic";

const PlaceOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  confirm_high_value: z.boolean().optional(),
  confirm_over_budget: z.boolean().optional(),
});

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const orders = await listOrders(gate.auth.userId);
    return NextResponse.json({ orders });
  } catch (err) {
    return errorToResponse(err);
  }
}

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const raw = await parseJsonBody(req);
    const data = PlaceOrderSchema.parse(raw);
    const order = await placeOrder(gate.auth.userId, data);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return errorToResponse(err);
  }
}
