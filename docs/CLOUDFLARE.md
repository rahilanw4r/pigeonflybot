# Cloudflare Workers deployment

This is a separate deployment target. The existing Docker and Railway entry points remain unchanged.

## Architecture

Telegram webhook → Worker → one SQLite-backed Durable Object coordinator → grammY Bot API.

The coordinator is deliberately a single global Durable Object for the initial release. This gives matchmaking a single serialized owner and prevents two webhook updates from matching the same user concurrently. It persists queue/session metadata, message-ID mappings, rate-limit timestamps, bans, report counters, interests and metrics. It never persists message text or media.

## Required secrets

Set these as **Worker secrets**, not plaintext vars and never commit them:

- `BOT_TOKEN`: token from @BotFather.
- `TELEGRAM_WEBHOOK_SECRET`: a random 32-character-or-longer value using only A-Z, a-z, 0-9, underscore and hyphen.

Optional Worker variables: `ADMIN_IDS`, `SHOW_ADMIN_BADGE`, `ALLOW_MEDIA`, `DELETE_ON_END`, `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS`, `REPORT_BAN_THRESHOLD`, `BAN_DURATION_MS`, `MAX_INTERESTS`, `IDLE_TIMEOUT_MINUTES`, `SPAM_SHIELD_MESSAGES`.

## First deployment

1. Install Node.js 22 and run `npm ci`.
2. Authenticate Wrangler with `npx wrangler login`.
3. Run `npx wrangler deploy` from the repository root.
4. Add the two required secrets:
   ```sh
   npx wrangler secret put BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   ```
5. Set the Telegram webhook. Replace the placeholders locally; do not put the real token or secret in Git:
   ```sh
   curl -X POST "https://api.telegram.org/bot<TOKEN>/setWebhook" \
     --data-urlencode "url=https://pigeon-fly-bot.<YOUR_SUBDOMAIN>.workers.dev/telegram/webhook" \
     --data-urlencode "secret_token=<WEBHOOK_SECRET>" \
     --data-urlencode 'allowed_updates=["message","edited_message","callback_query"]'
   ```
6. Check `https://pigeon-fly-bot.<YOUR_SUBDOMAIN>.workers.dev/health` and then send `/start` to the bot.

## GitHub Actions deployment

The repository workflow can deploy the Worker, upload its secrets and register the Telegram webhook automatically. Add these three **GitHub Actions repository secrets**:

- `CLOUDFLARE_API_TOKEN`: scoped to the account with Workers Scripts: Edit and Workers Scripts: Read permissions.
- `CLOUDFLARE_ACCOUNT_ID`: your Cloudflare account ID.
- `BOT_TOKEN`: the token from @BotFather.

Do not put these values in repository files or ordinary workflow variables. The workflow generates a fresh webhook secret, stores it as a Cloudflare Worker secret, and registers the matching Telegram webhook. It does not print either secret.

After adding the secrets, trigger the workflow from the Actions tab (Deploy Pigeon Fly Bot to Cloudflare → Run workflow), or push a change to one of the deployment paths on `main`. The workflow runs type-checks and tests before deploying.

## Operational notes

The first release uses a single coordinator to prioritize correctness over horizontal throughput.

- The initial coordinator is intentionally a single Durable Object. This is simple and consistent, but it is a throughput ceiling; shard by user/room only after load testing and a redesign of matching coordination.
- Durable Object Alarms replace the Node.js `setInterval`. They run while a queue or chat is active and stop when the service is idle.
- Telegram webhook updates are serialized per coordinator. The last 512 processed Telegram update IDs are retained to suppress ordinary webhook retries. This is bounded deduplication, not a transactional guarantee around external Telegram API side effects.
- Telegram Bot API still receives message content to relay it. This bot does not write message content to Durable Object storage.
- Auto-delete is best-effort and remains subject to Telegram's deletion limits.
- Do not enable global media unless the moderation/privacy implications are understood.
