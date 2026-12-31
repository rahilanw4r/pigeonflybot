<h1 align="center"><img src=".github/assets/header.svg" width="100%" alt="PigeonFly: Anonymous chats on Telegram" /></h1>

<!--
  PigeonFly Bot - project README
  Keep setup commands and configuration details in sync with the repository.
-->

<div align="center">



  ### A stranger is just a conversation you haven't had yet.

  An open-source Telegram bot for random, anonymous one-to-one conversations.
  Built with TypeScript and [grammY](https://grammy.dev/).

  <p>
    <a href="https://t.me/PigeonFlyBot"><img src="https://img.shields.io/badge/Chat%20on%20Telegram-Open%20Bot-2AABEE?style=for-the-badge&logo=telegram&logoColor=white" alt="Open PigeonFly on Telegram"></a>
    <a href="https://github.com/rahilanw4r/pigeonflybot"><img src="https://img.shields.io/badge/GitHub-View%20Source-181717?style=for-the-badge&logo=github&logoColor=white" alt="View source on GitHub"></a>
  </p>

  <p>
    <a href="#-get-started">Get started</a> ·
    <a href="#-features">Features</a> ·
    <a href="#-deployment">Deployment</a> ·
    <a href="#-community--links">Community</a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/TypeScript-Ready-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
    <img src="https://img.shields.io/badge/Platform-Telegram-2AABEE?style=flat-square&logo=telegram&logoColor=white" alt="Telegram">
    <img src="https://img.shields.io/badge/License-MIT-green?style=flat-square" alt="License">
  </p>

</div>

---

## Start here

**Use it**

1. Open [@PigeonFlyBot](https://t.me/PigeonFlyBot) on Telegram.
2. Press **Start** and follow the buttons.

**Get the code**

```bash
git clone https://github.com/rahilanw4r/pigeonflybot.git
cd pigeonflybot
```

See "Get started" to run your own.

## What is PigeonFly?

PigeonFly connects you with a random person on Telegram for a private, one-to-one conversation. No profiles to browse and no phone numbers to exchange - just join the queue and start talking.

Privacy is a core design goal: the bot relays messages without exposing the other person's Telegram identity, and conversation messages are not stored or logged by the application.

> **Important:** This is an anonymous chat experience, not end-to-end encrypted messaging. Read the [Privacy Note](#-privacy) to understand the limits.

## ✨ Features

| Feature | What it does |
| --- | --- |
| Random matching | Join a queue and get paired with another available user. |
| Identity protection | Messages are relayed without showing the sender's Telegram identity. |
| No message logging | Conversation contents are not written to logs or stored on disk. |
| Chat cleanup | The bot attempts to delete conversation messages when a chat ends. |
| Interest matching | Find people with shared topics using `/interests`. |
| Anti-repeat matching | Helps avoid immediately matching with the same person again. |
| Replies and edits | Reply to messages and edit text across the anonymous chat. |
| Safety controls | Rate limits, reporting, temporary cooldown bans, and spam protection. |
| Mutual media unlock | Media is enabled only after both participants agree. |
| Icebreakers | Get a conversation starter when you don't know what to say. |
| Idle timeout | Inactive chats are closed automatically. |
| Admin tools | Moderation and diagnostics for configured administrators. |

## 🚀 Get started

You can run your own PigeonFly instance. You need **Node.js**, **npm**, and a Telegram bot token.

### 1. Create a Telegram bot

Open [@BotFather](https://t.me/BotFather), send `/newbot`, follow the prompts, and copy the token it gives you.

### 2. Get the source code

```bash
git clone https://github.com/rahilanw4r/pigeonflybot.git
cd pigeonflybot
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure your environment

Copy the example environment file:

```bash
cp .env.example .env
```

Open `.env` and add your bot token:

```env
BOT_TOKEN=your_telegram_bot_token
```

Keep your token private. Never commit your `.env` file or share your bot token publicly.

### 5. Start the bot

For development:

```bash
npm run dev
```

For a production build:

```bash
npm run build
npm start
```

That's it - your bot should now be running.

## 💬 Bot commands

| Command | Description |
| --- | --- |
| `/start` | Open the welcome screen and privacy summary. |
| `/search` | Find a random stranger. |
| `/next` | Leave the current chat and find someone new. |
| `/stop` | End the current chat or cancel a search. |
| `/icebreaker` | Send a conversation starter to both users. |
| `/media` | Request mutual media access. |
| `/interests` | Match by shared topics; use `/interests clear` to reset. |
| `/report` | Report your current conversation partner. |
| `/stats` | View live queue and active chat counts. |
| `/contact` | Contact the developer or view support links. |
| `/repo` | Open the source repository. |
| `/help` | Show the command list. |

## ☁️ Deployment

Choose the deployment option that fits your setup.

### Docker

Build and run the container:

```bash
docker build -t pigeonflybot .
docker run -d --name pigeonflybot --env-file .env --restart unless-stopped pigeonflybot
```

### Railway

1. Create a project on [Railway](https://railway.app/).
2. Deploy from this GitHub repository.
3. Set `BOT_TOKEN` in the service variables. Add `ADMIN_IDS` if needed.
4. Deploy the service.

The repository includes `railway.json` and a `Dockerfile` for deployment.

### Cloudflare Workers

A separate webhook-based Cloudflare deployment is available. It uses a SQLite-backed Durable Object for matchmaking state and Durable Object Alarms for queue and idle-chat cleanup.

Follow the **[Cloudflare deployment guide](docs/CLOUDFLARE.md)** for secrets, webhook setup, and GitHub Actions deployment.

## 🛠️ Useful scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Run with live reload using `tsx watch`. |
| `npm run build` | Compile TypeScript into `dist/`. |
| `npm run typecheck` | Run TypeScript checks without emitting files. |
| `npm test` | Run the unit test suite. |
| `npm start` | Start the compiled bot from `dist/index.js`. |

## 🔐 Admin configuration

Set `ADMIN_IDS` in your environment to a comma-separated list of Telegram user IDs. Admin commands are hidden from and unavailable to non-admin users.

| Command | Description |
| --- | --- |
| `/admin` | Show live room, queue, and ban counts, feature flags, and admin commands. |
| `/admincheck` | Check admin access and badge status. |
| `/adminstats` / `/astats` | Show detailed operational statistics and configuration. |
| `/broadcast <message>` | Send an announcement to known users. |
| `/reply <userId> <message>` | Reply to a user's contact message. |
| `/adminbadge [on\|off]` | Toggle the admin badge shown to chat partners. |
| `/rooms` | Inspect active anonymous rooms. |
| `/metrics` | View anonymous operational counters. |
| `/bans` | List active temporary and permanent bans. |
| `/ban <userId> [minutes\|perm]` | Temporarily or permanently ban a user and end their active chat. |
| `/unban <userId>` | Remove a ban and clear the user's report counter. |

## 🔐 Privacy

PigeonFly is designed to reduce the personal information strangers see about each other:

- Messages are relayed using Telegram's `copyMessage` behavior, without a normal forwarded-from identity header.
- The bot uses protected content to restrict forwarding and saving where Telegram supports it.
- Active pairings are kept in memory in the standard bot deployment.
- The application does not store or log message contents.

**Know the limits:** Telegram's Bot API delivers messages to the bot server in plaintext over HTTPS so the bot can relay them. This is not end-to-end encryption. Telegram controls whether deletion is possible; the bot can only attempt deletion, and Telegram's Bot API limits deletion of messages to those less than 48 hours old.

Read the full **[Privacy Policy](PRIVACY.md)**.

## 🤝 Community & links

Questions, suggestions, bug reports, or ideas? Join the community or reach out.

<div align="center">

  <a href="https://t.me/PigeonFlyBot"><img src="https://img.shields.io/badge/Try%20the%20Bot-Telegram-2AABEE?style=for-the-badge&logo=telegram&logoColor=white" alt="Try the bot"></a>
  <a href="https://t.me/PigeonFly"><img src="https://img.shields.io/badge/Updates-Channel-229ED9?style=for-the-badge&logo=telegram&logoColor=white" alt="Updates channel"></a>
  <a href="https://t.me/PigeonFlychat"><img src="https://img.shields.io/badge/Join-Community-229ED9?style=for-the-badge&logo=telegram&logoColor=white" alt="Community chat"></a>
  <a href="https://github.com/rahilanw4r/pigeonflybot"><img src="https://img.shields.io/badge/Star%20the-Repository-181717?style=for-the-badge&logo=github&logoColor=white" alt="Star the repository"></a>
  <a href="https://buymeacoffee.com/rahilanwar"><img src="https://img.shields.io/badge/Support%20the%20Project-Buy%20Me%20a%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=1c1917" alt="Buy me a coffee"></a>

  <br>

  **Developer: [Rahil Anwar](https://github.com/rahilanw4r)**

  <a href="https://t.me/RahilAnw4r">Telegram</a> ·
  <a href="https://x.com/RahilAnw4r">X</a> ·
  <a href="https://www.linkedin.com/in/rahilanw4r">LinkedIn</a> ·
  <a href="https://instagram.com/RahilAnw4r">Instagram</a>

  For feedback, help, support, feature requests, or suggestions, reach out through any of the links above.

</div>

## Contributing

Contributions, bug reports, and feature suggestions are welcome.

1. Fork the repository.
2. Create a focused change.
3. Run `npm run typecheck` and `npm test`.
4. Open a pull request with a clear description of the change.

For bugs or ideas, **[open an issue](https://github.com/rahilanw4r/pigeonflybot/issues)**.

## License

This project is open source. See the **[LICENSE](LICENSE)** file for details.

<p align="center"><img src=".github/assets/footer.svg" width="100%" alt="Made by Rahil Anwar" /></p>
