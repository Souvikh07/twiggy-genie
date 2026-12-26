import { NextResponse } from "next/server";
import { checkDbHealth } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await checkDbHealth();

  if (db.configured && !db.connected) {
    return NextResponse.json(
      {
        ok: false,
        service: "twiggy-genie",
        database: "error",
        error: db.error ?? "Database unreachable",
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  return NextResponse.json({
    ok: true,
    service: "twiggy-genie",
    database: db.configured ? "connected" : "not_configured",
    timestamp: new Date().toISOString(),
  });
}
