import { NextResponse } from "next/server";
import { errorToResponse, requireApiAuth } from "@/lib/http/route-helpers";
import { searchRestaurants } from "@/lib/services/commerce";

export const dynamic = "force-dynamic";

function numParam(url: URL, key: string): number | undefined {
  const val = url.searchParams.get(key);
  if (!val) return undefined;
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export async function GET(req: Request) {
  const gate = await requireApiAuth(req);
  if (!gate.ok) return gate.response;

  try {
    const url = new URL(req.url);
    const excludeRaw = url.searchParams.get("exclude_allergens");
    const restaurants = await searchRestaurants(gate.auth.userId, {
      query: url.searchParams.get("query") ?? undefined,
      cuisine: url.searchParams.get("cuisine") ?? undefined,
      category: url.searchParams.get("category") ?? undefined,
      veg_only: url.searchParams.get("veg_only") === "true" ? true : undefined,
      max_price: numParam(url, "max_price"),
      min_rating: numParam(url, "min_rating"),
      max_eta_minutes: numParam(url, "max_eta_minutes"),
      min_spice: numParam(url, "min_spice"),
      max_spice: numParam(url, "max_spice"),
      exclude_allergens: excludeRaw
        ? excludeRaw.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined,
      limit: numParam(url, "limit"),
    });
    return NextResponse.json({ restaurants });
  } catch (err) {
    return errorToResponse(err);
  }
}
