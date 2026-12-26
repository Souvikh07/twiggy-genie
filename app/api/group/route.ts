import { NextResponse } from "next/server";
import {
  enforceSameOrigin,
  errorToResponse,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { createGroupOrder } from "@/lib/services/group-orders";

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const group = await createGroupOrder(gate.auth.userId);
    return NextResponse.json({ group }, { status: 201 });
  } catch (err) {
    return errorToResponse(err);
  }
}
