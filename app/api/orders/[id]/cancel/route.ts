import { NextResponse } from "next/server";
import {
  enforceSameOrigin,
  errorToResponse,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { cancelOrder } from "@/lib/services/commerce";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const { id } = await context.params;
    const order = await cancelOrder(gate.auth.userId, id);
    return NextResponse.json({ order });
  } catch (err) {
    return errorToResponse(err);
  }
}
