export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      if ((err as { noRetry?: boolean })?.noRetry) throw err;
      lastErr = err;
      await sleep(Math.min(500 * 2 ** i, 15_000));
    }
  }
  throw lastErr;
}

/** An error withRetry passes straight through: retrying can't fix it (e.g. a plan's credits ran out). */
export function noRetry(message: string): Error {
  return Object.assign(new Error(message), { noRetry: true });
}

export function num(v: any): string | null {
  return v === undefined || v === null ? null : v.toString();
}

/** Raw decoded JSON is only a debugging backup — nothing reads it — and it is what filled the
 * local database to 263 MB, so hosted deployments leave it out unless STORE_RAW=1. */
export const STORE_RAW = process.env.STORE_RAW === "1";

/** Hosted mode: only keep LiquidateFullPositionEvent rows. Every page reads only those (the
 * increase/decrease rows are ~95% of the volume and nothing queries them), which keeps the hosted
 * database to a few MB instead of filling a free tier in weeks. Local runs keep everything. */
export const ONLY_LIQUIDATIONS = process.env.STORE_ONLY_LIQUIDATIONS === "1" || (Boolean(process.env.VERCEL) && process.env.STORE_ONLY_LIQUIDATIONS !== "0");
