import { NextResponse } from "next/server";
import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { viewCart } from "@/lib/services/commerce";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const cart = await viewCart(gate.auth.userId);
    return NextResponse.json({ cart });
  } catch (err) {
    return errorToResponse(err);
  }
}
