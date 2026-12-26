import { NextResponse } from "next/server";
import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { trackOrder } from "@/lib/services/commerce";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const { id } = await context.params;
    const order = await trackOrder(gate.auth.userId, id);
    return NextResponse.json({ order });
  } catch (err) {
    return errorToResponse(err);
  }
}
