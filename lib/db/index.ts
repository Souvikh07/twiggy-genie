import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import { sql } from "drizzle-orm";
import * as schema from "./schema";

let cachedPool: Pool | null = null;
let cachedDb: NeonDatabase<typeof schema> | null = null;

export function getPool(): Pool | null {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return null;
  }
  if (!cachedPool) {
    cachedPool = new Pool({ connectionString });
  }
  return cachedPool;
}

export function getDb(): NeonDatabase<typeof schema> {
  if (!cachedDb) {
    const pool = getPool();
    if (!pool) {
      throw new Error("DATABASE_URL is not configured");
    }
    cachedDb = drizzle({ client: pool, schema });
  }
  return cachedDb;
}

export async function checkDbHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  error?: string;
}> {
  const pool = getPool();
  if (!pool) {
    return { configured: false, connected: false };
  }
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    return { configured: true, connected: true };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      error: err instanceof Error ? err.message : "Database connection failed",
    };
  }
}

export { schema };
