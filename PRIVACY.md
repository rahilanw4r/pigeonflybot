# Privacy Policy — PigeonFly (`@PigeonFlyBot`)

**Effective Date:** December 30, 2026  
**Last Updated:** December 30, 2026  
**Bot:** [@PigeonFlyBot](https://t.me/PigeonFlyBot)  
**Source Code:** [github.com/rahilanw4r/pigeonflybot](https://github.com/rahilanw4r/pigeonflybot)

PigeonFly is built around one principle: **strangers should be able to talk without exposing who they are or leaving a trail behind.** This Privacy Policy explains—honestly and in plain language—what we do **not** collect, what temporary technical data exists in memory while the bot runs, and how your privacy is protected.

---

## 1. What We Do NOT Collect, Save, or See

PigeonFly does **not** have a database, does **not** write chat logs to disk, and does **not** use analytics, ads, or third-party trackers. Specifically, we **do not** collect, store, sell, or share:

- **Chat messages or media content** — text, photos, stickers, voice notes, video notes, captions, or files
- **Names or usernames** — your Telegram first name, last name, `@username`, bio, or profile photo
- **Contact information** — phone numbers or email addresses
- **Location data** — GPS coordinates, venues, or live locations
- **Social graphs or persistent chat history** — no saved list of who you talked to across restarts
- **Advertising or tracking identifiers** — no cookies, pixels, or cross-service profiling

---

## 2. Protections Built Into Every Chat

- **Identity Isolation:** Messages are relayed through Telegram's `copyMessage` API so your partner never receives a "Forwarded from" header, name, `@username`, phone number, or Telegram ID.
- **Forward & Save Protection:** Relayed messages are sent with `protect_content: true` to block forwarding and saving inside Telegram.
- **Identity Leak Guard:** Contacts, locations, venues, and polls are never relayed—even if media mode is enabled—to prevent accidental personal disclosure.
- **Text-Only by Default:** Non-text media is disabled by default unless explicitly enabled by the server operator (`ALLOW_MEDIA=true`).
- **Auto-Delete on End:** When a chat ends (`/stop`, `/next`, or report), PigeonFly attempts to delete the relayed messages on both sides (including your originals) when `DELETE_ON_END=true`. Telegram's Bot API only permits bots to delete messages that are less than 48 hours old.
- **Session-Bound Reports:** Report confirmation buttons are tied to a random session UUID so an old button from a previous chat cannot accidentally report a later partner.

---

## 3. Temporary In-Memory Data (Needed Only to Run the Bot)

To pair users, prevent spam, and keep the bot running smoothly, PigeonFly holds a minimal set of **non-content technical data strictly in RAM (server memory)**. None of it is written to a database or disk, and all of it is wiped whenever the bot restarts:

| Temporary Data | Why It Exists | When It Cleared |
| --- | --- | --- |
| Telegram numeric User ID | Route messages between paired users, enforce rate limits, and apply cooldown bans | Dropped from sessions when a chat ends; all RAM wiped on restart |
| Random session UUID & message ID pairs | Map replies, mirror edits, and auto-delete messages when a chat ends (capped at the newest 2,000 messages per session) | Deleted immediately when the chat ends |
| Interest tags (`/interests`) | Match you with strangers who chose the same topics | Overwritten or deleted via `/interests clear`, or wiped on restart |
| Last partner ID | Avoid pairing the same two strangers back-to-back within the 30-second cooldown | Replaced on next chat or wiped on restart |
| Rate-limit timestamps | Prevent spam bursts (sliding window) | Expired automatically after the window passes or wiped on restart |
| Report counts & temporary ban expiry | Apply temporary cooldown bans after repeated unique reports (or admin moderation) | Expired automatically when the ban duration ends, via `/unban`, or on restart |

**Never stored:** Message text, captions, media bytes, names, usernames, phone numbers, email addresses, or locations.

---

## 4. Technical Transparency (How Telegram Bots Work)

We believe in being completely honest about the platform's limits:

- When you message **any** standard Telegram bot, Telegram's servers transmit your update over HTTPS to the bot server in plaintext so the bot can read commands and relay messages to your partner.
- PigeonFly **never stores, logs, inspects, or archives message content**—it relays the message immediately using `copyMessage` and forgets it.
- PigeonFly is **not** end-to-end encrypted (E2EE). True E2EE between strangers would require a separate client-side encrypted app or Telegram Mini App.
- Because PigeonFly runs on **Telegram**, your use of the Telegram app itself is governed by [Telegram's Privacy Policy](https://telegram.org/privacy).

---

## 5. Moderation & Safety

To keep the community safe from spam and abuse:

- Users can report their current partner with `/report`. Unique reports from different users accumulate in memory until a threshold is reached (`REPORT_BAN_THRESHOLD`), triggering a temporary cooldown ban (`BAN_DURATION_MS`).
- Optional bot administrators (configured via `ADMIN_IDS`) can view aggregate counts (`/admin`), see active temporary numeric-ID bans (`/bans`), or temporarily ban/unban a numeric user ID (`/ban`, `/unban`). Administrators **cannot** read chat transcripts or view message history because none exist.
- Only minimal error diagnostics (error messages, never chat content) are written to server console logs if a Telegram API request fails.

---

## 6. Third-Party Services & Hosting

- **Telegram Bot API:** Required to receive and relay messages.
- **Hosting Provider:** Whichever server hosts the bot instance processes updates strictly in memory as described above. This Privacy Policy page itself is hosted on **GitHub Pages** and loads zero trackers, cookies, analytics, or external scripts.

---

## 7. Children's Privacy

PigeonFly is intended only for users who meet Telegram's minimum age requirements and is not directed at children under 13 (or the minimum digital consent age in your country). Because we do not collect personal information or account profiles, we do not knowingly collect data from children.

---

## 8. Your Control & Data Rights

You are always in control:

- **`/stop`** — Immediately end your current chat and trigger auto-deletion of tracked messages on both sides.
- **`/interests clear`** — Remove your temporary interest tags from memory.
- **Block or stop the bot in Telegram** — Prevents any future messages from being sent to you; any active chat is automatically ended if Telegram reports the bot was blocked.

---

## 9. Open Source Verification

PigeonFly's full source code is publicly auditable so you don't have to take our word for it:
[https://github.com/rahilanw4r/pigeonflybot](https://github.com/rahilanw4r/pigeonflybot)

---

## 10. Changes to This Policy

If the bot's behavior or data handling ever changes, we will update this document and the **Last Updated** date above.

---

## 11. Help, Support, Feedback & Contact

If you enjoy PigeonFly, please consider giving the repository a **★ star on GitHub**! For help, feedback, privacy questions, or security reports:

- **GitHub:** [github.com/rahilanw4r/pigeonflybot](https://github.com/rahilanw4r/pigeonflybot) (open an issue for bugs or privacy disclosures)
- **Telegram:** [@RahilAnw4r](https://t.me/RahilAnw4r)
- **X (Twitter):** [@RahilAnw4r](https://x.com/RahilAnw4r)
- **LinkedIn:** [linkedin.com/in/rahilanw4r](https://www.linkedin.com/in/rahilanw4r)
- **Support the project:** [Buy Me a Coffee](https://buymeacoffee.com/rahilanwar)
