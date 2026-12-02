// Solana Actions endpoint (PLAN.md phase 5: "a Solana Actions GET/POST endpoint for the same
// transaction"). Spec: https://docs.solanamobile.com/.../solana-actions (GET = metadata shown
// by an Actions-aware client/blink, POST = build the unsigned transaction for a given account).
// Blink rendering on X/dial.to itself is the first thing PLAN.md's cut order drops if behind —
// this implements the spec correctly but that visual testing is deprioritized accordingly.
import { NextRequest, NextResponse } from "next/server";
import { getSaveQuote } from "../../../../../src/data/save-data";

const ACTIONS_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { headers: ACTIONS_CORS_HEADERS });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ position: string }> }) {
  const { position } = await params;
  const cap = req.nextUrl.searchParams.get("a");
  const capQuery = cap ? `&a=${encodeURIComponent(cap)}` : "";
  return NextResponse.json(
    {
      icon: "https://no-wick.example/icon.png",
      title: "Add collateral — No Wick",
      description: "Adds collateral to your Jupiter Perps position. You sign it yourself; No Wick never holds your funds.",
      label: "Add collateral",
      links: {
        actions: [{ label: "Add $10", href: `/api/actions/save/${position}?amountUsd=10${capQuery}` }],
      },
    },
    { headers: ACTIONS_CORS_HEADERS }
  );
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ position: string }> }) {
  const { position } = await params;
  const amountUsd = Number(req.nextUrl.searchParams.get("amountUsd") ?? "10");
  const body = await req.json().catch(() => ({}));
  const account = body.account;

  if (!account) {
    return NextResponse.json({ error: "Missing account" }, { status: 400, headers: ACTIONS_CORS_HEADERS });
  }

  try {
    const quote = await getSaveQuote(position, amountUsd, req.nextUrl.searchParams.get("a"));
    if (quote.owner !== account) {
      return NextResponse.json({ error: "This position isn't owned by the connected account" }, { status: 400, headers: ACTIONS_CORS_HEADERS });
    }
    return NextResponse.json(
      {
        transaction: quote.serializedTxBase64,
        message: quote.plainDescription,
      },
      { headers: ACTIONS_CORS_HEADERS }
    );
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400, headers: ACTIONS_CORS_HEADERS });
  }
}
