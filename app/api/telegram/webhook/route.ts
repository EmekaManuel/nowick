import { NextRequest, NextResponse } from "next/server";
import { handleCommand } from "../../../../src/jobs/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Telegram -> us. Hosted replacement for the local long-polling loop, so command replies are
 * instant and need no always-on process. Telegram echoes the secret we registered via
 * `pnpm telegram-webhook set <url>` in this header; anything without it is rejected, so nobody
 * else can post fake updates (e.g. forged /watch commands) to this URL.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "webhook not configured" }, { status: 503 });
  if (req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const update = await req.json().catch(() => null);
  const text: unknown = update?.message?.text;
  const chatId: unknown = update?.message?.chat?.id;

  if (typeof text === "string" && typeof chatId === "number") {
    // Always answer 200 once authenticated: a non-2xx makes Telegram retry the same update.
    await handleCommand(chatId, text).catch((err) => console.error("telegram command failed:", err));
  }
  return NextResponse.json({ ok: true });
}
