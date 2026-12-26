import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { previewOrder } from "@/lib/services/commerce";

const PreviewSchema = z
  .object({
    max_total: z.number().int().positive().optional(),
    max_eta_minutes: z.number().int().positive().optional(),
    exclude_allergens: z.array(z.string()).optional(),
  })
  .optional();

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    let parsed: z.infer<typeof PreviewSchema> = undefined;
    const len = req.headers.get("content-length");
    if (len && Number(len) > 0) {
      const raw = await parseJsonBody(req);
      parsed = PreviewSchema.parse(raw);
    }
    const preview = await previewOrder(gate.auth.userId, parsed);
    return NextResponse.json({ preview });
  } catch (err) {
    return errorToResponse(err);
  }
}
