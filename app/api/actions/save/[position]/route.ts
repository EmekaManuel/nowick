// Solana Actions endpoint for Save. It does not hand a blink a transaction: the deposit needs
// Jupiter's keeper signatures, which only Jupiter's execute endpoint adds, and a blink client
// submits what it is given by itself. So the action is an `external-link` (@solana/actions-spec
// 2.4.2, ExternalLinkResponse) to the Save page, where signing and relaying work.
import { NextRequest, NextResponse } from "next/server";
import { loadSaveTarget } from "../../../../../src/data/save-data";
import { ACTION_HEADERS } from "../../../../../src/chain/actions";

type Context = { params: Promise<{ position: string }> };

const siteUrl = (req: NextRequest) => process.env.NEXT_PUBLIC_SITE_URL ?? req.nextUrl.origin;

/** The amount and alert token carried from the blink through to the Save page. */
function saveParams(req: NextRequest) {
  const usd = Number(req.nextUrl.searchParams.get("usd") ?? "10");
  const cap = req.nextUrl.searchParams.get("a");
  const query = new URLSearchParams({ usd: String(usd), ...(cap ? { a: cap } : {}) }).toString();
  return { usd, cap, query };
}

export async function OPTIONS() {
  return new NextResponse(null, { headers: ACTION_HEADERS });
}

export async function GET(req: NextRequest, { params }: Context) {
  const { position } = await params;
  const { usd, query } = saveParams(req);
  return NextResponse.json(
    {
      type: "action",
      icon: `${siteUrl(req)}/icon.svg`,
      title: "Add collateral on No Wick",
      description: "Opens No Wick to add collateral to your Jupiter Perps position. You review and sign there; No Wick never holds your funds.",
      label: "Open No Wick",
      links: {
        actions: [{ type: "external-link", label: `Review a $${usd} deposit`, href: `/api/actions/save/${position}?${query}` }],
      },
    },
    { headers: ACTION_HEADERS }
  );
}

export async function POST(req: NextRequest, { params }: Context) {
  const { position } = await params;
  const { usd, cap, query } = saveParams(req);
  const body = await req.json().catch(() => ({}));
  const refuse = (message: string) => NextResponse.json({ message }, { status: 400, headers: ACTION_HEADERS });

  if (typeof body.account !== "string") return refuse("Missing account");

  try {
    const { owner } = await loadSaveTarget(position, usd, cap);
    if (owner !== body.account) return refuse("This position isn't owned by the connected wallet");
    return NextResponse.json(
      {
        type: "external-link",
        externalLink: `${siteUrl(req)}/save/${position}?${query}`,
        message: "Review the new liquidation price and sign on No Wick.",
      },
      { headers: ACTION_HEADERS }
    );
  } catch (err) {
    return refuse(err instanceof Error ? err.message : String(err));
  }
}
