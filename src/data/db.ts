import "dotenv/config";
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL not set — add it to .env (local Postgres or Railway's connection string)");
}

export const pool = new Pool({ connectionString });
