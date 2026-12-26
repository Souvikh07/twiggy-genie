import { NextResponse } from "next/server";
import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { getUsualOrders } from "@/lib/services/commerce";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const usuals = await getUsualOrders(gate.auth.userId);
    return NextResponse.json({ usuals });
  } catch (err) {
    return errorToResponse(err);
  }
}
