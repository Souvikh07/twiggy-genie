import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";
import { enforceSameOrigin } from "@/lib/http/route-helpers";

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const cookieHeader = req.headers.get("cookie") ?? "";
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === SESSION_COOKIE_NAME) {
      const rawToken = decodeURIComponent(rest.join("="));
      if (rawToken) {
        await revokeSessionByToken(rawToken);
      }
      break;
    }
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
