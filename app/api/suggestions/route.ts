import { NextResponse } from "next/server";
import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { getContextualSuggestionForUser } from "@/lib/services/context-suggestions";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const suggestion = await getContextualSuggestionForUser(gate.auth.userId);
    return NextResponse.json({ suggestion });
  } catch (err) {
    return errorToResponse(err);
  }
}
