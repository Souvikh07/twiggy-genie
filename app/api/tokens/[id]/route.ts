import { NextResponse } from "next/server";
import {
  enforceSameOrigin,
  errorToResponse,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { revokeApiTokenForUser } from "@/lib/services/auth";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const { id } = await context.params;
    await revokeApiTokenForUser(gate.auth.userId, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorToResponse(err);
  }
}
