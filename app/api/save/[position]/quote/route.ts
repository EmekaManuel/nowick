import { NextRequest, NextResponse } from "next/server";
import { getSaveQuote } from "../../../../../src/data/save-data";

export async function POST(req: NextRequest, { params }: { params: Promise<{ position: string }> }) {
  const { position } = await params;
  const body = await req.json().catch(() => ({}));
  const amountUsd = Number(body.amountUsd);

  if (!amountUsd || amountUsd <= 0) {
    return NextResponse.json({ error: "amountUsd must be a positive number" }, { status: 400 });
  }
  try {
    // getSaveQuote enforces the maximum: the alert's if `cap` is present, else a fixed ceiling.
    const quote = await getSaveQuote(position, amountUsd, typeof body.cap === "string" ? body.cap : null);
    return NextResponse.json(quote);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
