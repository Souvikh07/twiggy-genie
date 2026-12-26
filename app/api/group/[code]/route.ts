import { NextResponse } from "next/server";
import { errorToResponse } from "@/lib/http/route-helpers";
import { getGroupOrder } from "@/lib/services/group-orders";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const group = await getGroupOrder(code);
    return NextResponse.json({ group });
  } catch (err) {
    return errorToResponse(err);
  }
}
