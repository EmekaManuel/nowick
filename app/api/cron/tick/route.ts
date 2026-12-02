// Called every minute by an external scheduler (docs/DEPLOY.md). It replies straight away and does
// the work afterwards, because schedulers time out long before a tick can finish.
import { timingSafeEqual } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { minutesSinceLastSnapshot, tickOnce } from "../../../../src/jobs/tick";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const INDEX_BUDGET_MS = 25_000;
const STALE_MINUTES = 10;

function authorised(req: NextRequest, secret: string): boolean {
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "cron not configured" }, { status: 503 });
  if (!authorised(req, secret)) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  // The work runs after the reply, so its failures can't be reported directly. Old data can: an
  // error status here makes the scheduler send its failure notice.
  const age = await minutesSinceLastSnapshot();
  after(() => tickOnce(INDEX_BUDGET_MS));
  const stale = age != null && age > STALE_MINUTES;
  return NextResponse.json({ started: true, minutesSinceLastSnapshot: age == null ? null : Math.round(age * 10) / 10 }, { status: stale ? 500 : 202 });
}
