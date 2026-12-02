import { NextRequest, NextResponse } from "next/server";
import { verifySignedSave } from "../../../../../src/data/save-data";

export async function POST(req: NextRequest, { params }: { params: Promise<{ position: string }> }) {
  const { position } = await params;
  const body = await req.json().catch(() => ({}));
  const { signedTxBase64, rawAmount, cap } = body;

  if (typeof signedTxBase64 !== "string" || typeof rawAmount !== "string") {
    return NextResponse.json({ error: "signedTxBase64 and rawAmount are required" }, { status: 400 });
  }

  try {
    // Check again what is about to be relayed: the client could send back anything.
    await verifySignedSave(position, signedTxBase64, rawAmount, typeof cap === "string" ? cap : null);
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
