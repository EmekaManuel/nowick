# Deploying No Wick for free

| Piece | Where | Why |
|---|---|---|
| Web app + API routes + Telegram webhook | **Vercel** (Hobby) | free HTTPS (Phantom mobile needs it) |
| Postgres | **Supabase** (free) | no compute-hour meter; stays awake because the worker touches it every minute |
| recorder + indexer + alert loop | **GitHub Actions** cron (`.github/workflows/worker.yml`) | free and unlimited on a **public** repo; no server to keep alive |

Locally nothing changes: `pnpm recorder`, `pnpm indexer`, `pnpm telegram-bot` still work. The hosted
worker is the same code (`src/jobs/*`) run by `scripts/worker.ts` — one pass per minute for ~4 minutes,
runs chained back to back.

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

Deploy, then note the production URL. Set `BASE_URL`/`NEXT_PUBLIC_SITE_URL` to it and redeploy if you
guessed it the first time.

## 4. GitHub Actions secrets

Repo → Settings → Secrets and variables → Actions → New repository secret:
`DATABASE_URL` (transaction pooler), `HELIUS_API_KEY`, `HELIUS_RPC_URL`, `TELEGRAM_BOT_TOKEN`, `BASE_URL`.

Then Actions → **worker** → **Run workflow** once. A healthy run logs `[recorder] … recorded 6 custody
snapshot(s)` each minute and `[worker] indexer: … (caught up)`.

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
- Supabase → Table editor → `custody_snapshots` gains 6 rows a minute while the worker runs.

## Known limits

- **GitHub cron is best-effort.** Runs can start minutes late or occasionally be skipped; the fee path
  marks any gap as *estimated* rather than inventing data. Scheduled workflows are also **paused after 60
  days without repo activity**.
- Free tiers change — Supabase 500 MB / pauses after ~1 week of no activity (the worker prevents that);
  Vercel Hobby is non-commercial. Re-check before relying on them past the hackathon.
- Custody snapshots are pruned to 14 days; alert cooldown is `ALERT_COOLDOWN_HOURS` (default 6).
- Set `ALERTS_DRY_RUN=1` to log alerts instead of sending them while testing.
