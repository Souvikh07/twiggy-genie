import { NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, createSession } from "@/lib/auth/session";
import { checkRateLimit, getClientIp } from "@/lib/auth/rate-limit";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
} from "@/lib/http/route-helpers";
import { loginUser } from "@/lib/services/auth";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  try {
    const raw = await parseJsonBody(req);
    const data = LoginSchema.parse(raw);

    const ip = getClientIp(req);
    const rl = checkRateLimit({
      key: `login:${ip}:${data.email.trim().toLowerCase()}`,
      limit: 12,
      windowMs: 5 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const profile = await loginUser(data);
    if (!profile) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const session = await createSession(profile.user_id);
    const res = NextResponse.json({ user: profile });
    attachSessionCookie(res, session.rawToken, session.expiresAt);
    return res;
  } catch (err) {
    return errorToResponse(err);
  }
}
