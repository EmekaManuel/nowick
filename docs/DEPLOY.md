# Deploying No Wick for free

| Piece | Where | Why |
|---|---|---|
| Web app + API routes + Telegram webhook | **Vercel** (Hobby) | free HTTPS (Phantom mobile needs it) |
| Postgres | **Supabase** (free) | no compute-hour meter; stays awake because the worker touches it every minute |
| recorder + alerts (every minute), indexer (every 10) | **cron-job.org** calling `/api/cron/tick` on Vercel | free; no server to keep alive |

Locally nothing changes: `pnpm recorder`, `pnpm indexer`, `pnpm telegram-bot` still work. The hosted
tick is the same code (`src/jobs/*`). `scripts/worker.ts` runs it in a loop for manual use.

## 0. Rotate secrets first

The Telegram token was pasted into a chat. In Telegram: `@BotFather` → `/revoke` → pick the bot → put the
new token in your local `.env`. `.env` is gitignored; never commit it. The token also signs the Save
links in alerts, so Vercel and GitHub Actions must hold the same one, and rotating it voids old links.

## 1. Supabase

1. Create a project (free plan). Save the database password.
2. **Connect** → copy two connection strings and substitute your password:
   - **Transaction pooler** (port `6543`) → used by Vercel and GitHub Actions.
   - **Session pooler** (port `5432`) → used once, for the data migration.
   - Use the *pooler* strings, not the "direct connection": GitHub runners and Vercel are IPv4-only and
     Supabase's direct host is IPv6 on the free plan.

## 2. Move your data (optional but recommended)

Without this the hosted site starts empty and fills from "now".

```bash
pnpm index-forward                  # catch local DB up to the chain tip first
HOSTED_URL='postgresql://…:5432/postgres' ./scripts/migrate-to-hosted.sh   # session-pooler string
```

It copies only the liquidation events (the only rows any page reads), the last 14 days of custody
snapshots, the indexer cursors and your Telegram subscriptions, and strips the raw JSON backups —
about 14 MB for ~5.5k liquidations. Re-running is safe.

**When `db/schema.sql` changes**, apply it to the hosted database **before** deploying the code that
needs it (it is safe to re-run):

```bash
DATABASE_URL="$(grep '^HOSTED_SESSION_URL=' .env | cut -d= -f2-)" pnpm db:migrate
```

## 3. Vercel

Import the GitHub repo (Framework: Next.js, no overrides). Environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | transaction-pooler string (`…:6543/postgres`) |
| `HELIUS_RPC_URL` | your Helius RPC URL |
| `HELIUS_API_KEY` | your Helius key |
| `TELEGRAM_BOT_TOKEN` | the **new** token |
| `TELEGRAM_WEBHOOK_SECRET` | any random string — `openssl rand -hex 24` |
| `BASE_URL` | the Vercel URL, e.g. `https://nowick.vercel.app` (alert links point here) |
| `NEXT_PUBLIC_SITE_URL` | same URL (absolute OG-image links) |
| `CRON_SECRET` | any random string — `openssl rand -hex 24` (step 4) |

Deploy, then note the production URL. Set `BASE_URL`/`NEXT_PUBLIC_SITE_URL` to it and redeploy if you
guessed it the first time.

## 4. The scheduler

On [cron-job.org](https://cron-job.org) create one job:

| Setting | Value |
|---|---|
| URL | `https://<your-app>.vercel.app/api/cron/tick` |
| Schedule | every **1 minute** |
| Advanced → Headers | `Authorization` : `Bearer <CRON_SECRET>` |
| Request method / timeout | `GET`, 30 seconds |
| Notifications | on failure after 3, and on recovery |

The route replies `202` at once and does the work afterwards. It replies `500` when the newest snapshot
is over 10 minutes old, which means ticks are being accepted but failing (the first call after a gap
does this too); check the Vercel logs.

Backup: Actions → **worker** → **Run workflow** runs the same tick for ~4 minutes. It needs the
repository secrets `DATABASE_URL` (transaction pooler), `HELIUS_API_KEY`, `HELIUS_RPC_URL`,
`TELEGRAM_BOT_TOKEN` and `BASE_URL`. GitHub's own schedule trigger never fired for this repo, so it is
not used.

## 5. Telegram webhook

Put the same `TELEGRAM_WEBHOOK_SECRET` and the new token in your local `.env`, then:

```bash
pnpm telegram-webhook set https://<your-app>.vercel.app
pnpm telegram-webhook info          # confirm url + no last_error_message
```

**Stop the local `pnpm telegram-bot`** — Telegram won't serve `getUpdates` while a webhook is set, and a
second alert loop would double-send. To go back to local polling: `pnpm telegram-webhook delete`.

## 6. Check it

- `/` shows the live stat and recent liquidations; `/replay/<a liquidation signature>` renders.
- Message the bot `/start`, `/watch <wallet>` — instant replies (served by the Vercel webhook).
- Supabase → Table editor → `custody_snapshots` gains 5 rows a minute.

## Known limits

- **Helius credits.** The free plan has 1M a month. Estimated from published prices: snapshots 1 a
  minute (about 1.4k a day), indexing every 10 minutes about 4.8k a day at the 23 transactions a minute
  measured on 2 Dec. About 6k a day in all. A Replay view costs about 15. Check the Helius dashboard.
- **One scheduler, no redundancy.** If it stops, alerts stop. Gaps in the fee path are drawn as
  *estimated* rather than filled with invented data.
- Free tiers change — Supabase 500 MB / pauses after ~1 week of no activity (the worker prevents that);
  Vercel Hobby is non-commercial. Re-check before relying on them past the hackathon.
- Custody snapshots are pruned to 14 days; alert cooldown is `ALERT_COOLDOWN_HOURS` (default 6).
- Set `ALERTS_DRY_RUN=1` to log alerts instead of sending them while testing.
