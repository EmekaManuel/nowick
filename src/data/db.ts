import "dotenv/config";
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL not set — add it to .env (local Postgres, or the hosted pooler connection string)");
}

const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString) || !connectionString.includes("@");

// Hosted Postgres (Supabase etc.) requires TLS. Serverless functions each get their own pool, so
// keep it tiny and point DATABASE_URL at the provider's transaction pooler.
export const pool = new Pool({
  connectionString,
  ssl: isLocal ? undefined : { rejectUnauthorized: false },
  max: process.env.VERCEL || process.env.GITHUB_ACTIONS ? 3 : 10,
  idleTimeoutMillis: 10_000,
});
