import { readFileSync } from "node:fs";
import { pool } from "../src/data/db.js";

async function main() {
  const sql = readFileSync("db/schema.sql", "utf8");
  await pool.query(sql);
  console.log("Schema applied.");
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
