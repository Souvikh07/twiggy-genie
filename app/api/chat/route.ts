import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { apiTokens } from "@/lib/db/schema";
import { sha256Hex } from "@/lib/auth/crypto";
import { LlmQuotaOrConfigError } from "@/lib/agent/model";
import { runGenieTurn } from "@/lib/agent/genie";
import {
  enforceSameOrigin,
  errorToResponse,
  parseJsonBody,
  requireApiAuth,
} from "@/lib/http/route-helpers";
import { createApiTokenForUser } from "@/lib/services/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ChatRequestSchema = z.object({
  message: z.string().max(1500),
  thread_id: z.string().uuid().optional(),
  confirm_order: z.boolean().optional(),
  stream: z.boolean().optional(),
});

function resolveMcpUrl(req: Request): string {
  const url = new URL(req.url);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    return `${url.origin}/mcp`;
  }
  const base = process.env.APP_BASE_URL ?? url.origin;
  return `${base.replace(/\/$/, "")}/mcp`;
}

export async function POST(req: Request) {
  const originErr = enforceSameOrigin(req);
  if (originErr) return originErr;

  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const raw = await parseJsonBody(req);
    const data = ChatRequestSchema.parse(raw);

    const authHeader = req.headers.get("authorization");
    const headerBearer =
      authHeader && authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : null;

    let ephemeralToken: string | null = null;
    const bearerToken =
      headerBearer ??
      (await (async () => {
        const created = await createApiTokenForUser(
          gate.auth.userId,
          "Genie Web Turn",
          new Date(Date.now() + 10 * 60 * 1000)
        );
        ephemeralToken = created.token;
        return created.token;
      })());

    const cleanupEphemeral = async () => {
      if (ephemeralToken) {
        const tokenHash = sha256Hex(ephemeralToken);
        await getDb()
          .delete(apiTokens)
          .where(eq(apiTokens.tokenHash, tokenHash))
          .catch(() => {});
      }
    };

    const mcpUrl = resolveMcpUrl(req);
    const wantsStream = data.stream !== false;

    if (!wantsStream) {
      try {
        const result = await runGenieTurn({
          userId: gate.auth.userId,
          threadId: data.thread_id,
          message: data.message,
          explicitConfirm: data.confirm_order,
          mcpUrl,
          bearerToken,
        });
        return NextResponse.json(result);
      } catch (err) {
        if (err instanceof LlmQuotaOrConfigError) {
          return NextResponse.json(
            { error: err.message, code: "LLM_UNAVAILABLE" },
            { status: err.statusCode }
          );
        }
        return errorToResponse(err);
      } finally {
        await cleanupEphemeral();
      }
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (obj: unknown) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
        };
        try {
          await runGenieTurn({
            userId: gate.auth.userId,
            threadId: data.thread_id,
            message: data.message,
            explicitConfirm: data.confirm_order,
            mcpUrl,
            bearerToken,
            onEvent: (ev) => send(ev),
          });
        } catch (err) {
          send({
            type: "error",
            message:
              err instanceof Error ? err.message : "Failed to process chat turn.",
          });
        } finally {
          await cleanupEphemeral();
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-cache, no-transform",
      },
    });
  } catch (err) {
    return errorToResponse(err);
  }
}
