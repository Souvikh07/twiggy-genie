import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import { VALID_CITIES, VALID_DIETS } from "@/lib/domain/cities";
import { errorToResponse, parseJsonBody } from "@/lib/http/route-helpers";
import { createEvalUserAndToken } from "@/lib/services/auth";

const EvalTokenSchema = z.object({
  diet: z.string().min(1),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().min(1),
  budget: z.number().int().positive().nullable().optional(),
});

export async function POST(req: Request) {
  // Generous rate limit: automated evaluators call this many times in a row
  const ip = getClientIp(req);
  const rl = checkRateLimit({
    key: `eval_token:${ip}`,
    limit: 600,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded for /api/eval/token" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  try {
    const raw = await parseJsonBody(req);
    const parsed = EvalTokenSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request payload. Expected { diet, allergens?, city, budget? }.",
          valid_cities: VALID_CITIES,
          valid_diets: VALID_DIETS,
        },
        { status: 400 }
      );
    }

    const result = await createEvalUserAndToken({
      diet: parsed.data.diet,
      allergens: parsed.data.allergens,
      city: parsed.data.city,
      budget: parsed.data.budget ?? null,
    });

    return NextResponse.json({ token: result.token });
  } catch (err) {
    return errorToResponse(err);
  }
}
