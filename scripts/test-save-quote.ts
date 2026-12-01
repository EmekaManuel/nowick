import "dotenv/config";
import { getSaveQuote } from "../src/data/save-data.js";

async function main() {
  const position = process.argv[2];
  const amountUsd = Number(process.argv[3] ?? "2");
  const quote = await getSaveQuote(position, amountUsd);
  console.log(JSON.stringify(quote, (_k, v) => (v?.length > 200 ? `${v.slice(0, 50)}...(${v.length} chars)` : v), 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
