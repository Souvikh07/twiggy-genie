import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { apiTokens, sessions, users } from "@/lib/db/schema";
import { generateOpaqueToken, sha256Hex } from "@/lib/auth/crypto";

export const SESSION_COOKIE_NAME = "tg_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  authType: "session" | "bearer";
}

export async function createSession(userId: string): Promise<{
  rawToken: string;
  expiresAt: Date;
}> {
  const db = getDb();
  const rawToken = generateOpaqueToken("tg_sess");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
  });

  return { rawToken, expiresAt };
}

export function attachSessionCookie(
  res: NextResponse,
  rawToken: string,
  expiresAt: Date
): void {
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function revokeSessionByToken(rawToken: string): Promise<void> {
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function resolveSessionToken(
  rawToken: string
): Promise<AuthContext | null> {
  if (!rawToken) return null;
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();

  const [row] = await db
    .select({
      userId: users.id,
      email: users.email,
      name: users.name,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  if (!row) return null;
  return {
    userId: row.userId,
    email: row.email,
    name: row.name,
    authType: "session",
  };
}

export async function resolveBearerToken(
  rawToken: string
): Promise<AuthContext | null> {
  if (!rawToken) return null;
  const db = getDb();
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();

  const [row] = await db
    .select({
      tokenId: apiTokens.id,
      userId: users.id,
      email: users.email,
      name: users.name,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(
      and(
        eq(apiTokens.tokenHash, tokenHash),
        isNull(apiTokens.revokedAt),
        gt(apiTokens.expiresAt, now)
      )
    )
    .limit(1);

  if (!row) return null;

  // Best-effort lastUsedAt update (do not fail request if concurrent)
  db.update(apiTokens)
    .set({ lastUsedAt: now })
    .where(eq(apiTokens.id, row.tokenId))
    .catch(() => {});

  return {
    userId: row.userId,
    email: row.email,
    name: row.name,
    authType: "bearer",
  };
}

function extractCookieFromHeader(
  cookieHeader: string | null,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export async function resolveRequestAuth(
  req?: Request
): Promise<AuthContext | null> {
  if (req) {
    const authHeader = req.headers.get("authorization");
    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
      const token = authHeader.slice(7).trim();
      return resolveBearerToken(token);
    }
    const rawCookie = extractCookieFromHeader(
      req.headers.get("cookie"),
      SESSION_COOKIE_NAME
    );
    if (rawCookie) {
      return resolveSessionToken(rawCookie);
    }
    return null;
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return resolveSessionToken(token);
}
