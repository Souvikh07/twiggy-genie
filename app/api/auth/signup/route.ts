import { NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, createSession } from "@/lib/auth/session";
import { checkRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
} from "@/lib/http/route-helpers";
import { signupUser } from "@/lib/services/auth";

const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(80).optional(),
  city: z.string().optional(),
  address_text: z.string().max(300).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().int().positive().nullable().optional(),
});

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const ip = getClientIp(req);
  const rl = checkRateLimit({
    key: `signup:${ip}`,
    limit: 20,
    windowMs: 5 * 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many signup requests. Try again later." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  try {
    const raw = await parseJsonBody(req);
    const data = SignupSchema.parse(raw);
    const profile = await signupUser({
      email: data.email,
      password: data.password,
      name: data.name,
      city: data.city,
      addressText: data.address_text,
      diet: data.diet,
      allergens: data.allergens,
      defaultBudget: data.default_budget,
    });
    const session = await createSession(profile.user_id);
    const res = NextResponse.json({ user: profile }, { status: 201 });
    attachSessionCookie(res, session.rawToken, session.expiresAt);
    return res;
  } catch (err) {
    return errorToResponse(err);
  }
}
