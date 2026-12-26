import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { placeGroupOrder } from "@/lib/services/group-orders";

const PlaceGroupSchema = z
  .object({
    confirm_high_value: z.boolean().optional(),
    confirm_over_budget: z.boolean().optional(),
  })
  .optional();

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> }
) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const { code } = await context.params;
    let parsed: z.infer<typeof PlaceGroupSchema> = undefined;
    const len = req.headers.get("content-length");
    if (len && Number(len) > 0) {
      const raw = await parseJsonBody(req);
      parsed = PlaceGroupSchema.parse(raw);
    }
    const order = await placeGroupOrder(gate.auth.userId, code, parsed);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return errorToResponse(err);
  }
}
