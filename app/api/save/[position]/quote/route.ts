import { NextRequest, NextResponse } from "next/server";
import { getSaveQuote } from "../../../../../src/data/save-data";

export async function POST(req: NextRequest, { params }: { params: Promise<{ position: string }> }) {
  const { position } = await params;
  const body = await req.json().catch(() => ({}));
  const amountUsd = Number(body.amountUsd);

  if (!amountUsd || amountUsd <= 0) {
    return NextResponse.json({ error: "amountUsd must be a positive number" }, { status: 400 });
  }
  // A sane upper bound so a typo or a compromised client can't request a huge deposit quote —
  // Save's own safety rule (PLAN.md) is "cap the amount at the user's chosen maximum", and this
  // is the server-side backstop under that.
  if (amountUsd > 10_000) {
    return NextResponse.json({ error: "Amount too large for this demo (max $10,000)" }, { status: 400 });
  }

  try {
    const quote = await getSaveQuote(position, amountUsd);
    return NextResponse.json(quote);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
