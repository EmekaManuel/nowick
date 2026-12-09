// One Solana RPC connection for the whole app. Helius is the primary. When Helius refuses a request
// (429: rate limited, or "max usage reached" once the plan's credits run out) or can't be reached,
// the same request is sent to a fallback RPC, so the recorder, Replay and Save keep working.
// web3.js's own 429 retries are off: they wait up to ~15 s per call, long enough for a cron tick
// to hit the function time limit and die without logging anything.
import { Connection, type Commitment } from "@solana/web3.js";

const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";
const SKIP_PRIMARY_MS = 5 * 60_000; // after a refusal, go straight to the fallback for a while

let primaryRefusedAt = 0;
let warned = false;

function fallbackUrl(): string {
  return process.env.SOLANA_FALLBACK_RPC_URL || PUBLIC_RPC;
}

const fetchWithFallback: typeof fetch = async (input, init) => {
  const primary = process.env.HELIUS_RPC_URL;
  if (primary && Date.now() - primaryRefusedAt > SKIP_PRIMARY_MS) {
    try {
      const res = await fetch(input, init);
      if (res.status !== 429 && res.status !== 401 && res.status !== 403) return res;
      await res.body?.cancel().catch(() => {});
    } catch {
      // network failure: fall through to the fallback
    }
    primaryRefusedAt = Date.now();
    if (!warned) {
      warned = true;
      console.error(`[rpc] primary RPC refused or unreachable; using ${new URL(fallbackUrl()).host} for ${SKIP_PRIMARY_MS / 60_000} min at a time`);
    }
  }
  return fetch(fallbackUrl(), init);
};

const connections = new Map<Commitment, Connection>();

export function rpc(commitment: Commitment = "confirmed"): Connection {
  let connection = connections.get(commitment);
  if (!connection) {
    connection = new Connection(process.env.HELIUS_RPC_URL || fallbackUrl(), {
      commitment,
      fetch: fetchWithFallback,
      disableRetryOnRateLimit: true,
    });
    connections.set(commitment, connection);
  }
  return connection;
}
