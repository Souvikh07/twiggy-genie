import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import {
  createApiTokenForUser,
  listApiTokensForUser,
} from "@/lib/services/auth";

export const dynamic = "force-dynamic";

const CreateTokenSchema = z.object({
  label: z.string().min(1).max(60).optional(),
});

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const tokens = await listApiTokensForUser(gate.auth.userId);
    return NextResponse.json({ tokens });
  } catch (err) {
    return errorToResponse(err);
  }
}

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    let label = "MCP Token";
    const contentLength = req.headers.get("content-length");
    if (contentLength && Number(contentLength) > 0) {
      const raw = await parseJsonBody(req);
      const parsed = CreateTokenSchema.parse(raw);
      if (parsed.label) label = parsed.label;
    }
    const created = await createApiTokenForUser(gate.auth.userId, label);
    return NextResponse.json({ token: created }, { status: 201 });
  } catch (err) {
    return errorToResponse(err);
  }
}
