# PigeonFly 🕊

`@PigeonFlyBot` — pass anonymous notes, one private chat at a time. A wholesome, privacy-first **anonymous 1-on-1 chat bot** for Telegram built with TypeScript and [grammY](https://grammy.dev/).

## Features

- **Random 1-on-1 Matching** — Enter a queue and get paired instantly with another stranger.
- **Strong User-to-User Privacy** — Relays messages with `copyMessage` (no "Forwarded from" header, no username, name, phone number, or Telegram ID exposed) and `protect_content: true` (blocks forwarding and saving).
- **Zero Message Storage** — Active room pairings live only in memory. Message contents are never logged or saved to disk.
- **Auto-Delete on End** — When a chat ends (`/stop` or `/next`), the bot tries to delete the messages on both sides, including your own originals (configurable via `DELETE_ON_END`). Telegram only allows this for messages under 48 hours old.
- **Interest Tag Matching** — Optionally match by shared topics (`/interests music gaming`) with a fallback to any stranger after about 15 seconds.
- **Anti-Repeat Matching** — Avoids pairing the same two strangers back-to-back (allowed again after 30 seconds if nobody else is waiting).
- **Replies, Edits & Typing Indicator** — Preserves replies and text edits across anonymous chats.
- **Identity Leak Guard** — Contacts, locations, venues and polls are never relayed.
- **Safety Controls** — Sliding-window rate limiting, report confirmation prompt, and temporary cooldown bans after unique reports reach the threshold.
- **Mutual Media Unlock** — Text-only by default; either user can tap `📎 Media` (or `/media`) and media unlocks only when **both** accept.
- **First-Message Spam Shield** — Blocks URLs, `@usernames`, and phone numbers in a user's first `SPAM_SHIELD_MESSAGES` messages per chat (admins exempt).
- **Icebreaker Prompts** — Tap `💬 Icebreaker` (or `/icebreaker`) to drop a fun conversation starter for both strangers.
- **Auto-Idle Timeout** — Closes inactive chats after `IDLE_TIMEOUT_MINUTES` (default 20 min) and runs auto-delete cleanup.
- **Verified Admin Badge** — When an admin ID connects with a stranger, the stranger is notified they're chatting with a PigeonFly Admin (toggleable via `SHOW_ADMIN_BADGE` or `/adminbadge`).

## Commands

| Command | Action |
| --- | --- |
| `/start` | Welcome screen & privacy summary |
| `/search` | Find a random stranger |
| `/next` | Skip to a new stranger |
| `/stop` | Leave the chat or cancel search |
| `/icebreaker` | Send a conversation starter to both users |
| `/media` | Request mutual media unlock for this chat |
| `/interests [tags\|clear]` | Match by shared topics |
| `/report` | Report your current partner |
| `/stats` | Show live queue & active chat counts |
| `/contact [message]` | Message the admin/developer or view support links |
| `/repo` | View the open-source GitHub repo (star, fork, contribute) |
| `/help` | Show command list |

## Quick Start

1. **Create a bot** via [@BotFather](https://t.me/BotFather) on Telegram and copy your bot token.
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Configure environment:**
   ```bash
   cp .env.example .env
   # Edit .env and set BOT_TOKEN=...
   ```
4. **Run in development:**
   ```bash
   npm run dev
   ```
5. **Or build and run for production:**
   ```bash
   npm run build
   npm start
   ```

## Admin Commands

Set `ADMIN_IDS` in your environment (comma-separated Telegram user IDs) to enable moderation & diagnostic commands (hidden and ignored for non-admins):

| Command | Action |
| --- | --- |
| `/admin` | Show live room/queue/ban counts, feature flags, and command list |
| `/admincheck` | Verify your admin access and badge status |
| `/adminstats` (`/astats`) | Full admin statistics (known users, queue, rooms, bans, lifetime counters, config) |
| `/broadcast <message>` | Send an announcement to all known users (auto-prunes blocked users) |
| `/reply <userId> <message>` | Reply directly to a user's `/contact` message |
| `/adminbadge [on\|off]` | Toggle whether strangers see the Admin badge on match |
| `/rooms` | List anonymous active rooms (age, idle time, message count, media state) |
| `/metrics` | Show anonymous counters (matches, spam blocks, icebreakers, etc.) |
| `/bans` | List currently banned users and remaining time |
| `/ban <userId> [minutes]` | Temporarily ban a user (and end their active chat) |
| `/unban <userId>` | Remove a ban and clear their report counter |

## Deployment

### Docker
```bash
docker build -t pigeonflybot .
docker run -d --name pigeonflybot --env-file .env --restart unless-stopped pigeonflybot
```

### Railway
Connect this GitHub repo to [Railway](https://railway.app/) — it automatically detects `railway.json` and `Dockerfile`. Just set `BOT_TOKEN` (and optionally `ADMIN_IDS`) in the service variables.

## Scripts

- `npm run dev` — Run with live reload (`tsx watch`)
- `npm run build` — Compile TypeScript to `dist/`
- `npm run typecheck` — Type-check without emitting files
- `npm test` — Run unit tests (`node:test`)
- `npm start` — Run compiled bot from `dist/index.js`

## Privacy Note

Inside a standard Telegram bot chat, Telegram's Bot API delivers messages in plaintext to your bot server over HTTPS so it can relay them. This bot **never stores or logs message content** and hides each user's identity from the other, though true end-to-end encryption (E2EE) would require a separate Telegram Mini App using client-side encryption.

- Read the full [Privacy Policy](PRIVACY.md)
- Live GitHub Pages URL (after enabling Pages): `https://rahilanw4r.github.io/pigeonflybot/`

## Support & Feedback

If you find PigeonFly useful, please give the repo a **★ star on GitHub**!

- **Updates Channel:** [@PigeonFly](https://t.me/PigeonFly) (announcements & updates)
- **Community Chat:** [@PigeonFlychat](https://t.me/PigeonFlychat) (feedback & discussion)
- **Support the project:** [![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=flat-square&logo=buy-me-a-coffee&logoColor=1c1917)](https://buymeacoffee.com/rahilanwar)
- **GitHub:** [rahilanw4r/pigeonflybot](https://github.com/rahilanw4r/pigeonflybot) (issues & contributions welcome)
- **Telegram:** [@RahilAnw4r](https://t.me/RahilAnw4r)
- **X (Twitter):** [@RahilAnw4r](https://x.com/RahilAnw4r)
- **LinkedIn:** [linkedin.com/in/rahilanw4r](https://www.linkedin.com/in/rahilanw4r)

## Contributors

- [Rahil Anwar](https://github.com/rahilanw4r) (creator)
- [Claude](https://claude.com/claude-code), Anthropic's AI (bug fixes, privacy improvements, tests and CI)

### Cloudflare Workers (Free plan)

A separate webhook-based Cloudflare deployment is available. It uses a SQLite-backed Durable Object for persistent matchmaking state and Durable Object Alarms for queue and idle-chat cleanup. The Docker and Railway deployment paths remain supported.

See [Cloudflare deployment guide](docs/CLOUDFLARE.md) for setup, required secrets, webhook configuration and GitHub Actions deployment.
