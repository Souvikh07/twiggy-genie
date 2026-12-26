import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { verifyMutationOrigin } from "@/lib/auth/origin";
import { resolveRequestAuth, type AuthContext } from "@/lib/auth/session";
import { CommerceError } from "@/lib/domain/errors";

export function errorToResponse(err: unknown): NextResponse {
  if (err instanceof CommerceError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        next_step: err.nextStep,
        ...(err.details ?? {}),
      },
      { status: err.httpStatus }
    );
  }
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Validation failed",
        code: "INVALID_INPUT",
        issues: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400 }
    );
  }
  console.error("Unhandled API error:", err);
  return NextResponse.json(
    {
      error: err instanceof Error ? err.message : "Internal server error",
      code: "INTERNAL_ERROR",
    },
    { status: 500 }
  );
}

export async function requireApiAuth(req: Request): Promise<
  | { ok: true; auth: AuthContext }
  | { ok: false; response: NextResponse }
> {
  const auth = await resolveRequestAuth(req);
  if (!auth) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized. Provide a valid session cookie or Bearer token." },
        { status: 401 }
      ),
    };
  }
  return { ok: true, auth };
}

export function enforceSameOrigin(req: Request): NextResponse | null {
  const check = verifyMutationOrigin(req);
  if (!check.ok) {
    return NextResponse.json(
      { error: check.reason ?? "Forbidden origin" },
      { status: 403 }
    );
  }
  return null;
}

export async function parseJsonBody<T = unknown>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: "Invalid JSON request body.",
      nextStep: "Send a valid application/json payload.",
      httpStatus: 400,
    });
  }
}
