// pnpm telegram-webhook set https://your-app.vercel.app   -> registers <url>/api/telegram/webhook
// pnpm telegram-webhook info                              -> shows what Telegram has registered
// pnpm telegram-webhook delete                            -> back to long-polling (local bot)
// pnpm telegram-webhook commands                          -> registers the "/" command menu
import "dotenv/config";
import { BOT_COMMANDS, telegramApi } from "../src/jobs/telegram.js";

// Button taps arrive as callback_query updates; without it here Telegram never sends them.
const ALLOWED_UPDATES = ["message", "callback_query"];

async function call(method: string, body?: unknown) {
  const res = await fetch(`${telegramApi()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(15_000),
  });
  return res.json();
}

async function main() {
  const [cmd, url] = process.argv.slice(2);

  if (cmd === "set") {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!url || !secret) throw new Error("Usage: pnpm telegram-webhook set <https://site> (and TELEGRAM_WEBHOOK_SECRET must be set)");
    console.log(await call("setWebhook", { url: `${url.replace(/\/$/, "")}/api/telegram/webhook`, secret_token: secret, allowed_updates: ALLOWED_UPDATES, drop_pending_updates: false }));
  } else if (cmd === "delete") {
    console.log(await call("deleteWebhook", { drop_pending_updates: false }));
  } else if (cmd === "commands") {
    console.log(await call("setMyCommands", { commands: BOT_COMMANDS }));
  } else if (cmd === "info") {
    console.log(JSON.stringify(await call("getWebhookInfo"), null, 2));
  } else {
    throw new Error("Usage: pnpm telegram-webhook <set <url> | delete | info | commands>");
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
