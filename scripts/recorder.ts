// Phase 0f recorder: every 60s, snapshot every JLP custody account on the Jupiter
// Perps program into Postgres. Custody addresses are discovered on-chain (via the
// account discriminator from the fetched IDL), never hardcoded — see docs/CHAIN.md.
//
// Requires: src/idl/perpetuals-onchain.json (run `pnpm fetch-idl` first),
// DATABASE_URL and HELIUS_RPC_URL in .env, and the schema applied (`pnpm db:migrate`).

import "dotenv/config";
import { existsSync } from "node:fs";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";
import { pool } from "./db.js";
import { loadIdl } from "./idl.js";

const PERPS_PROGRAM_ID = new PublicKey("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");
const INTERVAL_MS = 60_000;
const IDL_PATH = "src/idl/perpetuals-onchain.json";

function bnToString(v: unknown): string | null {
  if (v == null) return null;
  // Anchor BN instances expose toString(); plain numbers/strings pass through.
  if (typeof v === "object" && v !== null && "toString" in v) return (v as any).toString();
  return String(v);
}

function jsonSafe(obj: unknown): unknown {
  return JSON.parse(
    JSON.stringify(obj, (_k, v) => {
      if (typeof v === "object" && v !== null && "toString" in v && v.constructor?.name === "BN") {
        return v.toString();
      }
      if (typeof v === "bigint") return v.toString();
      return v;
    })
  );
}

async function main() {
  if (!existsSync(IDL_PATH)) {
    throw new Error(`${IDL_PATH} missing — run \`pnpm fetch-idl\` first.`);
  }
  const idl = loadIdl();

  const custodyAccountDef = idl.accounts?.find((a: any) => a.name === "Custody");
  if (!custodyAccountDef) {
    throw new Error('IDL has no "Custody" account type — layout differs from what PLAN.md assumed. Update docs/CHAIN.md and this script before running.');
  }

  const coder = new BorshAccountsCoder(idl);
  const discriminator: Buffer = (coder as any).accountDiscriminator("Custody");

  const rpcUrl = process.env.HELIUS_RPC_URL;
  if (!rpcUrl) throw new Error("HELIUS_RPC_URL not set in .env");
  const connection = new Connection(rpcUrl, "confirmed");

  async function tick() {
    const slot = await connection.getSlot("confirmed");
    const accounts = await connection.getProgramAccounts(PERPS_PROGRAM_ID, {
      commitment: "confirmed",
      filters: [{ memcmp: { offset: 0, bytes: discriminator.toString("base64"), encoding: "base64" } }],
    });

    if (accounts.length === 0) {
      console.warn(`[${new Date().toISOString()}] slot ${slot}: 0 Custody accounts found — check discriminator/filter.`);
      return;
    }

    for (const { pubkey, account } of accounts) {
      let decoded: any;
      try {
        decoded = coder.decode("Custody", account.data);
      } catch (err) {
        console.error(`Failed to decode Custody ${pubkey.toBase58()}:`, err);
        continue;
      }

      // Confirmed field names from the on-chain IDL (docs/CHAIN.md): Custody.assets.{owned,locked},
      // Custody.fundingRateState.cumulativeInterestRate, Custody.jumpRateState.*.
      // Custody.oracle only holds a *reference* (oracleAccount pubkey + oracleType) — the price
      // itself lives in that separate Pyth/Doves account, not inline here. We don't resolve it in
      // the recorder yet (phase 0e handles the price-history source); raw_account preserves
      // oracleAccount so it can be backfilled later without re-recording.
      const mint = decoded.mint ? new PublicKey(decoded.mint).toBase58() : null;
      const assetsOwned = bnToString(decoded.assets?.owned);
      const assetsLocked = bnToString(decoded.assets?.locked);
      const cumulativeInterestRate = bnToString(decoded.fundingRateState?.cumulativeInterestRate);

      await pool.query(
        `INSERT INTO custody_snapshots
           (slot, custody_pubkey, mint, assets_owned, assets_locked, cumulative_interest_rate,
            funding_rate_state_raw, jump_rate_params_raw, raw_account)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          slot,
          pubkey.toBase58(),
          mint,
          assetsOwned,
          assetsLocked,
          cumulativeInterestRate,
          jsonSafe(decoded.fundingRateState ?? null),
          jsonSafe(decoded.jumpRateState ?? null),
          jsonSafe(decoded),
        ]
      );
    }

    console.log(`[${new Date().toISOString()}] slot ${slot}: recorded ${accounts.length} custody snapshot(s).`);
  }

  await tick();
  setInterval(() => {
    tick().catch((err) => console.error("recorder tick failed:", err));
  }, INTERVAL_MS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
