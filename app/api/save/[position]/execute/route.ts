import { NextRequest, NextResponse } from "next/server";
import { validateSaveTransactionShape } from "../../../../../src/chain/validate-save-tx";

export async function POST(req: NextRequest, { params }: { params: Promise<{ position: string }> }) {
  const { position } = await params;
  const body = await req.json().catch(() => ({}));
  const { signedTxBase64, owner } = body;

  if (!signedTxBase64 || !owner) {
    return NextResponse.json({ error: "signedTxBase64 and owner are required" }, { status: 400 });
  }

  try {
    // Re-validate the shape of what we're about to relay, even though it's "the same" tx we
    // quoted — never trust client input, the client could have swapped in anything before
    // sending it back for execution.
    validateSaveTransactionShape(signedTxBase64, position, owner);
  } catch (err) {
    return NextResponse.json({ error: `Refusing to relay: ${err instanceof Error ? err.message : err}` }, { status: 400 });
  }

  const res = await fetch("https://perps-api.jup.ag/v1/transaction/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-perps-api-version": "v2" },
    body: JSON.stringify({ action: "increase-position", serializedTxBase64: signedTxBase64 }),
    signal: AbortSignal.timeout(30_000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json({ error: data.message ?? `execute failed: ${res.status}` }, { status: 502 });
  }
  return NextResponse.json(data);
}
