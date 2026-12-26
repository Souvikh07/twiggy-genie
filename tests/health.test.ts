import { describe, it, expect, afterEach } from "vitest";
import { GET } from "@/app/api/health/route";

describe("GET /api/health", () => {
  const originalUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (originalUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalUrl;
    }
  });

  it("returns ok=true and database=not_configured when DATABASE_URL is absent", async () => {
    delete process.env.DATABASE_URL;
    const response = await GET();
    const body = (await response.json()) as {
      ok: boolean;
      service: string;
      database: string;
    };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.service).toBe("twiggy-genie");
    expect(body.database).toBe("not_configured");
  });
});
