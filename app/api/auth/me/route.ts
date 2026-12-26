import { NextResponse } from "next/server";
import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { getUserProfile } from "@/lib/services/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const profile = await getUserProfile(gate.auth.userId);
    return NextResponse.json({ user: profile });
  } catch (err) {
    return errorToResponse(err);
  }
}
