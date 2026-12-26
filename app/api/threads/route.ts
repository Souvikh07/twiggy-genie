import { NextResponse } from "next/server";
import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { getThreadMessages, listUserThreads } from "@/lib/agent/genie";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const url = new URL(req.url);
    const threadId = url.searchParams.get("thread_id");
    if (threadId) {
      const detail = await getThreadMessages(gate.auth.userId, threadId);
      return NextResponse.json(detail);
    }
    const threads = await listUserThreads(gate.auth.userId);
    return NextResponse.json({ threads });
  } catch (err) {
    return errorToResponse(err);
  }
}
