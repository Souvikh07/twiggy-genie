import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { getUserProfile, updateUserProfile } from "@/lib/services/auth";

export const dynamic = "force-dynamic";

const UpdateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  address_text: z.string().min(1).max(300).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().int().positive().nullable().optional(),
});

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const profile = await getUserProfile(gate.auth.userId);
    return NextResponse.json({ profile });
  } catch (err) {
    return errorToResponse(err);
  }
}

export async function PATCH(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const raw = await parseJsonBody(req);
    const data = UpdateProfileSchema.parse(raw);
    const profile = await updateUserProfile(gate.auth.userId, {
      name: data.name,
      city: data.city,
      addressText: data.address_text,
      lat: data.lat,
      lng: data.lng,
      diet: data.diet,
      allergens: data.allergens,
      defaultBudget: data.default_budget,
    });
    return NextResponse.json({ profile });
  } catch (err) {
    return errorToResponse(err);
  }
}
