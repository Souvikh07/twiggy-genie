import { NextResponse } from "next/server";
import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { getMenu } from "@/lib/services/commerce";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const { id } = await context.params;
    const menu = await getMenu(gate.auth.userId, id);
    return NextResponse.json(menu);
  } catch (err) {
    return errorToResponse(err);
  }
}
