import { Bot, Context, GrammyError, InlineKeyboard, Keyboard } from "grammy";
import type { BotConfig } from "./config.js";
import { Matchmaker, type ReportReason } from "./matchmaker.js";

const BTN_FIND = "🔍 Find Stranger";
const BTN_CANCEL = "❌ Cancel Search";
const BTN_NEXT = "⏭ Next";
const BTN_STOP = "🛑 Stop";
const BTN_INTERESTS = "🏷 Interests";
const BTN_REPORT = "⚠️ Report";
const BTN_STATS = "📊 Status";
const BTN_ICEBREAKER = "💬 Icebreaker";
const BTN_MEDIA = "📎 Media";

const ICEBREAKERS = [
  "What's a small thing that genuinely made your week better?",
  "If you could teleport anywhere for one dinner tonight, where are we going?",
  "What's your most controversial food opinion?",
  "What song have you been replaying lately?",
  "Are you more of a late-night overthinker or an early-morning person?",
  "What's a movie or show you wish you could watch for the first time again?",
  "If you had a whole free weekend with zero obligations, what would you do?",
  "What's the last rabbit hole you fell down online?",
  "Tea, coffee, or pure chaos?",
  "What's one skill you'd love to master instantly?",
  "What's a comfort hobby you always come back to?",
  "Would you rather know every language on Earth or play every instrument?",
];

const URL_REGEX = /(?:https?:\/\/|www\.|t\.me\/|telegram\.me\/)\S+/i;
const USERNAME_REGEX = /(?:^|\s)@[a-zA-Z][a-zA-Z0-9_]{3,}\b/;
const PHONE_REGEX = /(?:\+?\d[\s\-().]*){7,}/;

export function containsBlockedContactInfo(text: string): boolean {
  return URL_REGEX.test(text) || USERNAME_REGEX.test(text) || PHONE_REGEX.test(text);
}

function idleKeyboard(): Keyboard {
  return new Keyboard()
    .text(BTN_FIND)
    .row()
    .text(BTN_INTERESTS)
    .text(BTN_STATS)
    .resized();
}

function searchingKeyboard(): Keyboard {
  return new Keyboard()
    .text(BTN_CANCEL)
    .row()
    .text(BTN_INTERESTS)
    .text(BTN_STATS)
    .resized();
}

function chattingKeyboard(): Keyboard {
  return new Keyboard()
    .text(BTN_NEXT)
    .text(BTN_STOP)
    .row()
    .text(BTN_ICEBREAKER)
    .text(BTN_MEDIA)
    .row()
    .text(BTN_REPORT)
    .resized();
}

const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  spam: "Spam / Links",
  harassment: "Harassment / Abuse",
  severe: "🚨 Sexual Harassment / CSAM",
  other: "Other",
};

function reportConfirmKeyboard(sessionId: string): InlineKeyboard {
  return new InlineKeyboard()
    // Bound to one chat, so an old button cannot report a later partner.
    .text("Spam / Links", `report:reason:spam:${sessionId}`)
    .text("Harassment", `report:reason:harassment:${sessionId}`)
    .row()
    .text("🚨 Sexual / CSAM", `report:reason:severe:${sessionId}`)
    .text("Other", `report:reason:other:${sessionId}`)
    .row()
    .text("Cancel", "report:cancel");
}

function mediaUnlockKeyboard(sessionId: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("Accept Media", `media:accept:${sessionId}`)
    .text("Keep Text-Only", `media:decline:${sessionId}`);
}

const DEVELOPER_HANDLE = "@RahilAnw4r";
const DEVELOPER_URL = "https://t.me/RahilAnw4r";
const CHANNEL_URL = "https://t.me/PigeonFly";
const CHAT_GROUP_URL = "https://t.me/PigeonFlychat";
const X_URL = "https://x.com/RahilAnw4r";
const LINKEDIN_URL = "https://www.linkedin.com/in/rahilanw4r";
const INSTAGRAM_URL = "https://instagram.com/RahilAnw4r";
const GITHUB_URL = "https://github.com/rahilanw4r";
const REPO_URL = "https://github.com/rahilanw4r/pigeonflybot";
const REPO_ISSUES_URL = "https://github.com/rahilanw4r/pigeonflybot/issues";
const BUY_ME_A_COFFEE_URL = "https://buymeacoffee.com/rahilanwar";

function supportLinksKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .url("📣 Updates Channel", CHANNEL_URL)
    .url("💬 Community Chat", CHAT_GROUP_URL)
    .row()
    .url("🕊 Message Developer", DEVELOPER_URL)
    .row()
    .url("☕ Buy Me a Coffee", BUY_ME_A_COFFEE_URL);
}

function contactLinksKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .url("🕊 Telegram", DEVELOPER_URL)
    .url("𝕏 X", X_URL)
    .row()
    .url("💼 LinkedIn", LINKEDIN_URL)
    .url("📸 Instagram", INSTAGRAM_URL)
    .row()
    .url("💻 GitHub", GITHUB_URL)
    .url("☕ Buy Me a Coffee", BUY_ME_A_COFFEE_URL)
    .row()
    .url("📣 Updates Channel", CHANNEL_URL)
    .url("💬 Community Chat", CHAT_GROUP_URL);
}

function repoLinksKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .url("⭐ Star / View Repo", REPO_URL)
    .row()
    .url("🐛 Report Issue", REPO_ISSUES_URL)
    .url("☕ Buy Me a Coffee", BUY_ME_A_COFFEE_URL);
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) return "permanent";
  const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes >= 60) {
    const hours = Math.ceil(minutes / 60);
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  if (minutes > 0) {
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  return `${seconds} second${seconds === 1 ? "" : "s"}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function extractTargetUserId(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const match = text.match(/(?:Reported User ID|From user ID|User ID):\s*(\d+)/);
  if (!match) return undefined;
  const id = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function extractContactUserId(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const match = text.match(/From user ID:\s*(\d+)/);
  if (!match) return undefined;
  const id = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function isBlockedByUserError(err: unknown): boolean {
  return err instanceof GrammyError && err.error_code === 403;
}

export interface CreatedBot {
  bot: Bot;
  matchmaker: Matchmaker;
  /** Matches queued users who became eligible and closes idle chats. */
  sweepQueue: () => Promise<void>;
}

export function createBot(config: BotConfig): CreatedBot {
  const bot = new Bot(config.botToken);
  const adminSet = new Set(config.adminIds);
  let showAdminBadge = config.showAdminBadge;
  const isAdmin = (userId: number | undefined): boolean =>
    userId !== undefined && adminSet.has(userId);

  const matchmaker = new Matchmaker({
    rateLimitMax: config.rateLimitMax,
    rateLimitWindowMs: config.rateLimitWindowMs,
    reportBanThreshold: config.reportBanThreshold,
    banDurationMs: config.banDurationMs,
    maxInterests: config.maxInterests,
    idleTimeoutMs: config.idleTimeoutMs,
  });

  // Only allow private 1-on-1 chats with the bot.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== "private") {
      return;
    }
    if (ctx.from?.id) {
      matchmaker.registerUser(ctx.from.id);
    }
    await next();
  });

  async function safeSend(
    chatId: number,
    text: string,
    extra?: Parameters<typeof bot.api.sendMessage>[2],
  ): Promise<boolean> {
    try {
      await bot.api.sendMessage(chatId, text, extra);
      return true;
    } catch (err) {
      if (isBlockedByUserError(err)) {
        return false;
      }
      console.error("Failed to send message:", err instanceof Error ? err.message : err);
      return false;
    }
  }

  async function cleanupMessages(
    messages: Array<{ chatId: number; messageId: number }>,
  ): Promise<void> {
    if (!config.deleteOnEnd || messages.length === 0) return;
    const byChat = new Map<number, number[]>();
    for (const { chatId, messageId } of messages) {
      const ids = byChat.get(chatId) ?? [];
      ids.push(messageId);
      byChat.set(chatId, ids);
    }
    // Telegram accepts up to 100 message IDs per deleteMessages call.
    for (const [chatId, ids] of byChat) {
      for (let i = 0; i < ids.length; i += 100) {
        await bot.api
          .deleteMessages(chatId, ids.slice(i, i + 100))
          .catch((err) =>
            console.error("Failed to delete messages:", err instanceof Error ? err.message : err),
          );
      }
    }
  }

  function buildMatchMessage(
    sharedInterests: string[],
    partnerIsAdmin: boolean,
    selfIsAdmin: boolean,
  ): string {
    const sharedText =
      sharedInterests.length > 0
        ? `\nShared interests: ${sharedInterests.map((t) => `#${t}`).join(" ")}`
        : "";
    let badgeText = "";
    if (showAdminBadge) {
      if (partnerIsAdmin && selfIsAdmin) {
        badgeText = "\n\n🛡 Both participants are PigeonFly Admins.";
      } else if (partnerIsAdmin) {
        badgeText = "\n\n🛡 Notice: You are chatting with a PigeonFly Admin.";
      } else if (selfIsAdmin) {
        badgeText = "\n\n🛡 Your Admin badge is visible to this stranger.";
      }
    }
    return (
      `Connected to a stranger! Say hi.${sharedText}${badgeText}\n\n` +
      `Your identity is hidden.\n` +
      `• /icebreaker — Send a conversation starter\n` +
      `• /media — Request mutual media unlock\n` +
      `• /next — Skip to a new stranger\n` +
      `• /stop — Leave the chat`
    );
  }

  async function notifyMatched(
    userA: number,
    userB: number,
    sharedInterests: string[],
  ): Promise<void> {
    const adminA = isAdmin(userA);
    const adminB = isAdmin(userB);
    const messageA = buildMatchMessage(sharedInterests, adminB, adminA);
    const messageB = buildMatchMessage(sharedInterests, adminA, adminB);

    const [okA, okB] = await Promise.all([
      safeSend(userA, messageA, { reply_markup: chattingKeyboard() }),
      safeSend(userB, messageB, { reply_markup: chattingKeyboard() }),
    ]);

    if (!okA || !okB) {
      // One user blocked the bot while waiting; end immediately and re-notify the reachable one.
      matchmaker.endChat(userA);
      if (okA && !okB) {
        await safeSend(
          userA,
          "The stranger became unavailable. Tap Find Stranger to try again.",
          { reply_markup: idleKeyboard() },
        );
      } else if (!okA && okB) {
        await safeSend(
          userB,
          "The stranger became unavailable. Tap Find Stranger to try again.",
          { reply_markup: idleKeyboard() },
        );
      }
    }
  }

  async function handleSearch(ctx: Context): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const result = matchmaker.enqueue(userId);
    if (result.status === "banned") {
      const remaining = result.banRemainingMs ?? 0;
      const reasonLine = Number.isFinite(remaining)
        ? `You are temporarily restricted from matching due to reports. Try again in ${formatDuration(remaining)}.`
        : "Your account has been permanently restricted due to a serious safety violation.";
      await ctx.reply(
        `${reasonLine}\n\n` +
          `If you believe this was a mistake, contact ${DEVELOPER_HANDLE} or use /contact.`,
        { reply_markup: idleKeyboard() },
      );
      return;
    }

    if (result.status === "already_chatting") {
      await ctx.reply(
        "You are already in a chat. Tap Next to skip or Stop to leave.",
        { reply_markup: chattingKeyboard() },
      );
      return;
    }

    if (result.status === "matched" && result.partnerId !== undefined) {
      await notifyMatched(userId, result.partnerId, result.sharedInterests ?? []);
      return;
    }

    const stats = matchmaker.getStats();
    const userInterests = matchmaker.getInterests(userId);
    const interestLine =
      userInterests.length > 0
        ? `\nLooking for: ${userInterests.map((t) => `#${t}`).join(" ")} (will fall back to any stranger after about 5s)`
        : "";
    await ctx.reply(
      `Searching for a stranger...${interestLine}\n\n` +
        `• Waiting in queue: ${stats.searching}\n` +
        `• Active chats: ${stats.activeRooms}`,
      { reply_markup: searchingKeyboard() },
    );
  }

  async function handleStop(ctx: Context, silentIfIdle = false): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const end = matchmaker.endChat(userId);
    if (end.ended && end.partnerId !== undefined) {
      await Promise.all([
        ctx.reply("You left the chat.", { reply_markup: idleKeyboard() }),
        safeSend(end.partnerId, "The stranger left the chat.", {
          reply_markup: idleKeyboard(),
        }),
      ]);
      await cleanupMessages(end.messagesToDelete);
      return;
    }

    if (end.wasSearching) {
      await ctx.reply("Search canceled.", { reply_markup: idleKeyboard() });
      return;
    }

    if (!silentIfIdle) {
      await ctx.reply("You are not in a chat right now.", {
        reply_markup: idleKeyboard(),
      });
    }
  }

  async function handleNext(ctx: Context): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const end = matchmaker.endChat(userId);
    if (end.ended && end.partnerId !== undefined) {
      await safeSend(end.partnerId, "The stranger left the chat.", {
        reply_markup: idleKeyboard(),
      });
      await cleanupMessages(end.messagesToDelete);
    }

    await handleSearch(ctx);
  }

  async function handleInterests(ctx: Context, rawArgs?: string): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const arg = (rawArgs ?? "").trim();
    if (!arg) {
      const current = matchmaker.getInterests(userId);
      const currentLine =
        current.length > 0
          ? `Your current interests: ${current.map((t) => `#${t}`).join(" ")}`
          : "You have no interests set (matching with anyone).";
      await ctx.reply(
        `${currentLine}\n\n` +
          `Set up to ${config.maxInterests} topics like this:\n` +
          `/interests music gaming movies\n\n` +
          `Clear them with:\n/interests clear`,
      );
      return;
    }

    if (arg.toLowerCase() === "clear" || arg.toLowerCase() === "none") {
      matchmaker.clearInterests(userId);
      await ctx.reply("Interests cleared. You will now match with any stranger.");
      return;
    }

    const tags = arg.split(/[\s,]+/);
    const saved = matchmaker.setInterests(userId, tags);
    if (saved.length === 0) {
      await ctx.reply(
        "No valid tags found. Use 2–24 letter/number tags, e.g. /interests coding music",
      );
      return;
    }

    await ctx.reply(
      `Saved interests: ${saved.map((t) => `#${t}`).join(" ")}\n` +
        `Next time you search, I'll look for someone with matching topics first.`,
    );
  }

  async function handleStats(ctx: Context): Promise<void> {
    const stats = matchmaker.getStats();
    await ctx.reply(
      `Live status:\n` +
        `• Waiting in queue: ${stats.searching}\n` +
        `• Active chats: ${stats.activeRooms}`,
    );
  }

  async function handleIcebreaker(ctx: Context): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const partnerId = matchmaker.getPartner(userId);
    if (partnerId === undefined) {
      await ctx.reply("Connect with a stranger first to drop an icebreaker!", {
        reply_markup: keyboardFor(userId),
      });
      return;
    }

    if (!matchmaker.checkRateLimit(userId)) {
      await ctx.reply("Slow down a bit before sending another icebreaker.");
      return;
    }

    const prompt = ICEBREAKERS[Math.floor(Math.random() * ICEBREAKERS.length)];
    matchmaker.recordIcebreaker(userId);
    const text = `💬 Icebreaker:\n"${prompt}"`;
    await Promise.all([
      ctx.reply(text),
      safeSend(partnerId, text),
    ]);
  }

  async function handleMediaRequest(ctx: Context): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const partnerId = matchmaker.getPartner(userId);
    const sessionId = matchmaker.getSessionId(userId);
    if (partnerId === undefined || !sessionId) {
      await ctx.reply("Connect with a stranger first to unlock media.", {
        reply_markup: keyboardFor(userId),
      });
      return;
    }

    if (matchmaker.isMediaUnlocked(userId, config.allowMedia)) {
      await ctx.reply("📎 Media is already unlocked for this chat! (Contacts, locations & polls stay blocked.)");
      return;
    }

    const consent = matchmaker.grantMediaConsent(userId);
    if (consent.unlocked) {
      const msg = "📎 Media unlocked for this chat! (Contacts, locations & polls stay blocked.)";
      await Promise.all([ctx.reply(msg), safeSend(partnerId, msg)]);
      return;
    }

    if (consent.alreadyConsented) {
      await ctx.reply("Waiting for the stranger to accept media unlock...");
      return;
    }

    await ctx.reply("Media unlock requested! Waiting for the stranger to accept.");
    await safeSend(
      partnerId,
      "📎 The stranger wants to unlock media (photos, stickers, voice notes) for this chat. Allow it?",
      { reply_markup: mediaUnlockKeyboard(sessionId) },
    );
  }

  async function handleReportPrompt(ctx: Context): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const sessionId = matchmaker.getSessionId(userId);
    if (!sessionId) {
      await ctx.reply("You can only report someone while in an active chat.");
      return;
    }

    await ctx.reply(
      "Why are you reporting this stranger?\n" +
        "Choose a reason below (this will also leave the chat).\n\n" +
        "🚨 Sexual / CSAM triggers an immediate permanent ban pending admin review.",
      { reply_markup: reportConfirmKeyboard(sessionId) },
    );
  }

  function keyboardFor(userId: number | undefined): Keyboard {
    const state = userId === undefined ? "idle" : matchmaker.getUserState(userId);
    if (state === "chatting") return chattingKeyboard();
    return state === "searching" ? searchingKeyboard() : idleKeyboard();
  }

  bot.command("start", async (ctx) => {
    const mediaNote = config.allowMedia
      ? "Text & media allowed — forwarding stays locked."
      : "Text-only by default — both users can unlock media with /media.";
    const idleNote =
      config.idleTimeoutMs > 0
        ? `Silent chats auto-close after ${formatDuration(config.idleTimeoutMs)}.`
        : "No automatic idle timeout.";

    await ctx.reply(
      "Welcome to PigeonFly 🕊\n" +
        "Two strangers. One private chat. Zero identity leak.\n\n" +
        "• No username, name, phone, or profile ever shared.\n" +
        "• Messages live in memory only — nothing saved or logged.\n" +
        `• ${mediaNote}\n` +
        `• ${config.deleteOnEnd ? "Messages auto-wipe on both sides when the chat ends." : "Use Telegram's clear chat anytime."}\n` +
        `• ${idleNote}\n\n` +
        `Developer: ${DEVELOPER_HANDLE}\n` +
        "• /help — View all commands\n" +
        "• /contact — Message the admin/developer\n\n" +
        "Tap Find Stranger and send a note!",
      { reply_markup: keyboardFor(ctx.from?.id) },
    );

    await ctx.reply(
      "Have feedback or want to help keep the servers running?",
      { reply_markup: supportLinksKeyboard() },
    );
  });

  bot.command("help", async (ctx) => {
    await ctx.reply(
      "Commands:\n" +
        "/search — Find a random stranger\n" +
        "/next — Skip to a new stranger\n" +
        "/stop — Leave the chat or cancel search\n" +
        "/icebreaker — Send a conversation starter\n" +
        "/media — Request mutual media unlock for this chat\n" +
        "/interests [tags|clear] — Match by shared topics\n" +
        "/report — Report your current partner\n" +
        "/stats — Show live queue & room counts\n" +
        "/contact [message] — Message the admin/developer\n" +
        "/repo — View source code & contribute on GitHub",
    );
  });

  async function handleContact(ctx: Context, rawArgs?: string): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const text = (rawArgs ?? "").trim();
    if (!text) {
      await ctx.reply(
        "🕊 PigeonFly — Contact & Support\n\n" +
          "Have a question, feedback, bug report, or collaboration idea?\n\n" +
          "• Message through this bot:\n" +
          "<code>/contact Your message here</code>\n" +
          `• Or reach the developer directly: ${DEVELOPER_HANDLE}\n\n` +
          "Connect, follow updates, or support server costs below:",
        { parse_mode: "HTML", reply_markup: contactLinksKeyboard() },
      );
      return;
    }

    if (adminSet.size === 0) {
      await ctx.reply(
        `In-bot messaging isn't configured yet — please message the developer directly at ${DEVELOPER_HANDLE}.`,
        { reply_markup: contactLinksKeyboard() },
      );
      return;
    }

    if (!matchmaker.checkRateLimit(userId)) {
      await ctx.reply("Slow down a bit before sending another message.");
      return;
    }

    const forwardText =
      `📨 Message via /contact\n` +
      `From user ID: <code>${userId}</code>\n\n` +
      `${escapeHtml(text)}\n\n` +
      `Reply with:\n<code>/reply ${userId} </code>`;

    let delivered = 0;
    for (const adminId of adminSet) {
      const ok = await safeSend(adminId, forwardText, { parse_mode: "HTML" });
      if (ok) delivered += 1;
    }

    if (delivered > 0) {
      await ctx.reply(
        "Sent to the admin/developer! They'll reply here when available.\n" +
          `You can also message directly: ${DEVELOPER_HANDLE}`,
      );
    } else {
      await ctx.reply(
        `Couldn't deliver right now — please message the developer directly at ${DEVELOPER_HANDLE}.`,
        { reply_markup: supportLinksKeyboard() },
      );
    }
  }

  bot.command("search", handleSearch);
  bot.command("find", handleSearch);
  bot.command("next", handleNext);
  bot.command("stop", (ctx) => handleStop(ctx));
  bot.command("leave", (ctx) => handleStop(ctx));
  bot.command("stats", handleStats);
  bot.command("icebreaker", handleIcebreaker);
  bot.command("media", handleMediaRequest);
  bot.command("report", handleReportPrompt);
  bot.command("contact", (ctx) => handleContact(ctx, ctx.match));
  bot.command("repo", async (ctx) => {
    await ctx.reply(
      "💻 PigeonFly is open source!\n\n" +
        "Feel free to inspect the code, star the repo, fork it, report issues, or contribute improvements on GitHub.",
      { reply_markup: repoLinksKeyboard() },
    );
  });
  bot.command("interests", (ctx) => handleInterests(ctx, ctx.match));

  // Admin-only moderation & diagnostic commands (strictly gated by ADMIN_IDS env var).
  bot.command("reply", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const raw = (ctx.match ?? "").trim();
    const replied = ctx.message?.reply_to_message;
    const repliedTargetId =
      replied?.from?.id === ctx.me.id ? extractTargetUserId(replied.text) : undefined;

    let targetId: number | undefined;
    let replyText = "";
    const explicitMatch = raw.match(/^(\d+)\s+([\s\S]+)$/);
    if (explicitMatch) {
      targetId = Number.parseInt(explicitMatch[1], 10);
      replyText = explicitMatch[2].trim();
    } else if (repliedTargetId && raw) {
      targetId = repliedTargetId;
      replyText = raw;
    }

    if (!targetId || !Number.isFinite(targetId) || targetId <= 0 || !replyText) {
      await ctx.reply("Usage: /reply <userId> <message>\nOr swipe-reply to a /contact message or report alert.");
      return;
    }
    const ok = await safeSend(targetId, `🕊 Message from PigeonFly Admin:\n\n${replyText}`);
    await ctx.reply(
      ok
        ? `Reply sent to <code>${targetId}</code>.`
        : `Couldn't deliver reply to <code>${targetId}</code> (user may have blocked the bot).`,
      { parse_mode: "HTML" },
    );
  });

  bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const stats = matchmaker.getStats();
    const bans = matchmaker.getActiveBans();
    await ctx.reply(
      "🛡 Admin Panel — PigeonFly\n\n" +
        `• Waiting in queue: ${stats.searching}\n` +
        `• Active rooms: ${stats.activeRooms}\n` +
        `• Active bans: ${bans.length}\n` +
        `• Admin badge visible: ${showAdminBadge ? "on" : "off"}\n` +
        `• Global media: ${config.allowMedia ? "on" : "mutual unlock"}\n` +
        `• Auto-delete on end: ${config.deleteOnEnd ? "yes" : "no"}\n` +
        `• Spam shield first N msgs: ${config.spamShieldMessages}\n` +
        `• Idle timeout: ${config.idleTimeoutMs > 0 ? formatDuration(config.idleTimeoutMs) : "off"}\n\n` +
        "Admin Commands:\n" +
        "/admincheck — Verify admin access\n" +
        "/adminstats — Full admin statistics\n" +
        "/broadcast <message> — Send announcement to all users\n" +
        "/reply <userId> <message> — Reply to a /contact message\n" +
        "/adminbadge [on|off] — Toggle badge shown to strangers\n" +
        "/rooms — Anonymous active room summary\n" +
        "/metrics — Anonymous session counters\n" +
        "/bans — List active bans\n" +
        "/ban <userId> [minutes] — Temp ban user\n" +
        "/unban <userId> — Remove ban",
    );
  });

  async function handleAdminStats(ctx: Context): Promise<void> {
    if (!isAdmin(ctx.from?.id)) return;
    const stats = matchmaker.getStats();
    const m = matchmaker.getMetrics();
    const bans = matchmaker.getActiveBans();
    const knownCount = matchmaker.getKnownUserCount();
    await ctx.reply(
      "📊 Admin Statistics — PigeonFly\n\n" +
        `• Known users: ${knownCount}\n` +
        `• Waiting in queue: ${stats.searching}\n` +
        `• Active rooms: ${stats.activeRooms} (${stats.chatting} chatting)\n` +
        `• Active bans: ${bans.length}\n\n` +
        "Lifetime Counters (since tracking started):\n" +
        `• Matches made: ${m.totalMatches}\n` +
        `• Chats ended: ${m.totalEnded}\n` +
        `• Idle timeouts: ${m.totalIdleTimeouts}\n` +
        `• Spam shield blocks: ${m.totalSpamBlocked}\n` +
        `• Icebreakers sent: ${m.totalIcebreakers}\n` +
        `• Mutual media unlocks: ${m.totalMediaUnlocks}\n\n` +
        "Config:\n" +
        `• Admin badge: ${showAdminBadge ? "on" : "off"}\n` +
        `• Media: ${config.allowMedia ? "global on" : "mutual unlock"}\n` +
        `• Auto-delete on end: ${config.deleteOnEnd ? "on" : "off"}\n` +
        `• Spam shield: first ${config.spamShieldMessages} msgs\n` +
        `• Idle timeout: ${config.idleTimeoutMs > 0 ? formatDuration(config.idleTimeoutMs) : "off"}`,
    );
  }

  bot.command("adminstats", handleAdminStats);
  bot.command("astats", handleAdminStats);

  bot.command("broadcast", async (ctx) => {
    const senderId = ctx.from?.id;
    if (!isAdmin(senderId)) return;

    const text = (ctx.match ?? "").trim();
    if (!text) {
      await ctx.reply(
        `Usage: /broadcast <message>\n\n` +
          `Sends an announcement to all known users (${matchmaker.getKnownUserCount()} currently tracked).`,
      );
      return;
    }

    const targets = matchmaker.getKnownUsers().filter((id) => id !== senderId);
    const payload = `📢 Announcement from PigeonFly:\n\n${text}`;
    let sent = 0;
    let blocked = 0;
    let failed = 0;

    for (const userId of targets) {
      try {
        await bot.api.sendMessage(userId, payload);
        sent += 1;
      } catch (err) {
        if (isBlockedByUserError(err)) {
          blocked += 1;
          matchmaker.removeKnownUser(userId);
        } else {
          failed += 1;
          console.error("Broadcast send failed:", err instanceof Error ? err.message : err);
        }
      }
    }

    await ctx.reply(
      `📢 Broadcast complete.\n` +
        `• Delivered: ${sent}\n` +
        `• Blocked (removed): ${blocked}\n` +
        `• Failed: ${failed}`,
    );
  });

  bot.command("admincheck", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    await ctx.reply(
      `✅ Admin access verified.\n` +
        `• Configured admins: ${adminSet.size}\n` +
        `• Known users: ${matchmaker.getKnownUserCount()}\n` +
        `• Admin badge on match: ${showAdminBadge ? "enabled" : "disabled"}\n` +
        `• Bot privacy mode: zero message logging`,
    );
  });

  bot.command("adminbadge", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const mode = (ctx.match ?? "").trim().toLowerCase();
    if (mode === "on" || mode === "true" || mode === "1") {
      showAdminBadge = true;
      await ctx.reply("🛡 Admin badge is now ON — strangers will see when matched with an Admin.");
      return;
    }
    if (mode === "off" || mode === "false" || mode === "0") {
      showAdminBadge = false;
      await ctx.reply("🛡 Admin badge is now OFF — you will match as a regular stranger.");
      return;
    }
    await ctx.reply(
      `Admin badge is currently ${showAdminBadge ? "ON" : "OFF"}.\nUsage: /adminbadge on | off`,
    );
  });

  bot.command("rooms", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const rooms = matchmaker.getActiveRoomsSummary();
    if (rooms.length === 0) {
      await ctx.reply("No active rooms right now.");
      return;
    }
    const lines = rooms.map(
      (r) =>
        `• #${r.shortId} — age ${formatDuration(r.ageMs)}, idle ${formatDuration(r.idleMs)}, msgs ${r.messagePairs}, media ${r.mediaUnlocked || config.allowMedia ? "on" : "locked"}`,
    );
    await ctx.reply(`Active rooms (${rooms.length}, anonymous):\n${lines.join("\n")}`);
  });

  bot.command("metrics", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const m = matchmaker.getMetrics();
    await ctx.reply(
      "📈 Anonymous Metrics (since restart):\n" +
        `• Known users: ${matchmaker.getKnownUserCount()}\n` +
        `• Matches made: ${m.totalMatches}\n` +
        `• Chats ended: ${m.totalEnded}\n` +
        `• Idle timeouts: ${m.totalIdleTimeouts}\n` +
        `• Spam shield blocks: ${m.totalSpamBlocked}\n` +
        `• Icebreakers sent: ${m.totalIcebreakers}\n` +
        `• Mutual media unlocks: ${m.totalMediaUnlocks}`,
    );
  });

  bot.command("bans", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const bans = matchmaker.getActiveBans();
    if (bans.length === 0) {
      await ctx.reply("No active bans right now.");
      return;
    }
    const lines = bans.map(
      (b) => `• <code>${b.userId}</code> — ${formatDuration(b.remainingMs)} remaining`,
    );
    await ctx.reply(`Active bans (${bans.length}):\n${lines.join("\n")}`, {
      parse_mode: "HTML",
    });
  });

  bot.command("ban", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const parts = (ctx.match ?? "").trim().split(/\s+/).filter(Boolean);
    const replied = ctx.message?.reply_to_message;
    const repliedTargetId =
      replied?.from?.id === ctx.me.id ? extractTargetUserId(replied.text) : undefined;

    let targetId: number | undefined;
    let durationArg = "";
    const firstIsId = /^\d{5,}$/.test(parts[0] ?? "");
    if (firstIsId) {
      targetId = Number.parseInt(parts[0], 10);
      durationArg = (parts[1] ?? "").toLowerCase();
    } else if (repliedTargetId) {
      targetId = repliedTargetId;
      durationArg = (parts[0] ?? "").toLowerCase();
    } else if (parts[0]) {
      targetId = Number.parseInt(parts[0], 10);
      durationArg = (parts[1] ?? "").toLowerCase();
    }

    if (!targetId || !Number.isFinite(targetId) || targetId <= 0) {
      await ctx.reply("Usage: /ban <userId> [minutes|perm]\nOr swipe-reply to a report alert or /contact message.");
      return;
    }
    const isPermanent = durationArg === "perm" || durationArg === "permanent";
    const minutes = durationArg ? Number.parseInt(durationArg, 10) : 0;
    const durationMs = isPermanent
      ? Number.POSITIVE_INFINITY
      : Number.isFinite(minutes) && minutes > 0
        ? minutes * 60_000
        : config.banDurationMs;

    const end = matchmaker.banUser(targetId, durationMs);
    if (end.ended && end.partnerId !== undefined) {
      await safeSend(end.partnerId, "The stranger left the chat.", {
        reply_markup: idleKeyboard(),
      });
      await cleanupMessages(end.messagesToDelete);
    }
    const durationText = formatDuration(durationMs);
    const notice = isPermanent
      ? "Your account has been permanently restricted."
      : `Your account has been temporarily restricted for ${durationText}.`;
    await safeSend(
      targetId,
      `${notice}\n\nIf you believe this was a mistake, contact ${DEVELOPER_HANDLE} or use /contact.`,
      { reply_markup: idleKeyboard() },
    );
    await ctx.reply(
      isPermanent
        ? `Permanently banned <code>${targetId}</code>.`
        : `Banned <code>${targetId}</code> for ${durationText}.`,
      { parse_mode: "HTML" },
    );
  });

  bot.command("unban", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const rawArg = (ctx.match ?? "").trim();
    const replied = ctx.message?.reply_to_message;
    const repliedTargetId =
      replied?.from?.id === ctx.me.id ? extractTargetUserId(replied.text) : undefined;
    const targetId = rawArg ? Number.parseInt(rawArg, 10) : repliedTargetId;
    if (!targetId || !Number.isFinite(targetId) || targetId <= 0) {
      await ctx.reply("Usage: /unban <userId>\nOr swipe-reply /unban to a report alert or /contact message.");
      return;
    }
    const removed = matchmaker.unbanUser(targetId);
    await ctx.reply(
      removed
        ? `Unbanned <code>${targetId}</code> and cleared their report count.`
        : `User <code>${targetId}</code> was not banned.`,
      { parse_mode: "HTML" },
    );
  });

  bot.callbackQuery(/^media:accept:(.+)$/, async (ctx) => {
    const userId = ctx.from.id;
    const sessionId = matchmaker.getSessionId(userId);
    if (!sessionId || ctx.match?.[1] !== sessionId) {
      await ctx.answerCallbackQuery({ text: "That media request expired." });
      await ctx.editMessageText("This media request has expired.").catch(() => undefined);
      return;
    }

    const consent = matchmaker.grantMediaConsent(userId);
    await ctx.answerCallbackQuery();
    if (consent.unlocked && consent.partnerId !== undefined) {
      await ctx
        .editMessageText("📎 Media unlocked for this chat!")
        .catch(() => undefined);
      await safeSend(
        consent.partnerId,
        "📎 Both accepted — media is now unlocked for this chat! (Contacts, locations & polls stay blocked.)",
      );
      return;
    }

    await ctx
      .editMessageText("Accepted! Waiting for the stranger to accept too.")
      .catch(() => undefined);
  });

  bot.callbackQuery(/^media:decline:(.+)$/, async (ctx) => {
    const userId = ctx.from.id;
    const sessionId = matchmaker.getSessionId(userId);
    if (!sessionId || ctx.match?.[1] !== sessionId) {
      await ctx.answerCallbackQuery({ text: "That media request expired." });
      await ctx.editMessageText("This media request has expired.").catch(() => undefined);
      return;
    }

    const declined = matchmaker.declineMediaUnlock(userId);
    await ctx.answerCallbackQuery({ text: "Keeping chat text-only." });
    await ctx.editMessageText("Media stayed locked (text-only).").catch(() => undefined);
    if (declined.partnerId !== undefined) {
      await safeSend(declined.partnerId, "The stranger prefers to keep this chat text-only.");
    }
  });

  bot.callbackQuery("report:cancel", async (ctx) => {
    await ctx.answerCallbackQuery({ text: "Report canceled." });
    await ctx.editMessageText("Report canceled.").catch(() => undefined);
  });

  async function handleReportSubmit(
    ctx: Context,
    reason: ReportReason,
    targetSessionId?: string,
  ): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const sessionId = matchmaker.getSessionId(userId);
    if (sessionId && targetSessionId && targetSessionId !== sessionId) {
      await ctx.answerCallbackQuery({ text: "That report button is from an earlier chat." });
      await ctx.editMessageText("This report has expired.").catch(() => undefined);
      return;
    }

    const report = matchmaker.reportPartner(userId, reason);
    await ctx.answerCallbackQuery();

    if (report.notInChat) {
      await ctx.editMessageText("You are no longer in a chat.").catch(() => undefined);
      return;
    }

    if (report.alreadyReported) {
      await ctx.editMessageText("You already reported this stranger.").catch(() => undefined);
      return;
    }

    const reasonLabel = REPORT_REASON_LABELS[reason];
    const end = matchmaker.endChat(userId);
    await ctx
      .editMessageText(`Thanks — report submitted (${reasonLabel}). You left the chat.`)
      .catch(() => undefined);
    await ctx.reply("Tap Find Stranger whenever you want to chat again.", {
      reply_markup: idleKeyboard(),
    });

    if (end.partnerId !== undefined) {
      if (report.partnerBanned) {
        const isPermanent = Boolean(report.permanent);
        const durationText = formatDuration(report.banDurationMs ?? 0);
        const banNotice = isPermanent
          ? "The chat ended. Your account has been permanently restricted due to a serious safety report."
          : `The chat ended. Your account has been temporarily restricted for ${durationText} due to reports.`;

        await safeSend(
          end.partnerId,
          `${banNotice}\n\nIf you believe this was a mistake, contact ${DEVELOPER_HANDLE} or use /contact.`,
          { reply_markup: idleKeyboard() },
        );

        const countText = `${report.reportCount ?? config.reportBanThreshold}/${report.reportThreshold ?? config.reportBanThreshold}`;
        const adminAlert = isPermanent
          ? `🚨 SEVERE REPORT — PERMANENT BAN\n` +
            `Reported User ID: <code>${end.partnerId}</code>\n` +
            `Reporter ID: <code>${userId}</code>\n` +
            `Reason: ${reasonLabel}\n` +
            `Reports: ${countText}\n\n` +
            `If false report, unban with:\n` +
            `<code>/unban ${end.partnerId}</code>`
          : `🚫 Auto-Ban Triggered\n` +
            `User ID: <code>${end.partnerId}</code>\n` +
            `Reason: ${reasonLabel}\n` +
            `Reports: ${countText}\n` +
            `Duration: ${durationText}\n\n` +
            `Quick actions:\n` +
            `<code>/unban ${end.partnerId}</code>\n` +
            `<code>/ban ${end.partnerId} perm</code>`;

        await Promise.all(
          Array.from(adminSet).map((adminId) =>
            safeSend(adminId, adminAlert, { parse_mode: "HTML" }),
          ),
        );
      } else {
        await safeSend(end.partnerId, "The stranger left the chat.", {
          reply_markup: idleKeyboard(),
        });
      }
    }

    await cleanupMessages(end.messagesToDelete);
  }

  bot.callbackQuery(/^report:reason:(spam|harassment|severe|other):(.+)$/, async (ctx) => {
    const reason = ctx.match[1] as ReportReason;
    const sessionId = ctx.match[2];
    await handleReportSubmit(ctx, reason, sessionId);
  });

  bot.callbackQuery(/^report:confirm(?::(.+))?$/, async (ctx) => {
    await handleReportSubmit(ctx, "other", ctx.match?.[1]);
  });

  // Handle keyboard button presses before relaying chat messages.
  bot.hears(BTN_FIND, handleSearch);
  bot.hears(BTN_CANCEL, (ctx) => handleStop(ctx));
  bot.hears(BTN_NEXT, handleNext);
  bot.hears(BTN_STOP, (ctx) => handleStop(ctx));
  bot.hears(BTN_INTERESTS, (ctx) => handleInterests(ctx));
  bot.hears(BTN_ICEBREAKER, handleIcebreaker);
  bot.hears(BTN_MEDIA, handleMediaRequest);
  bot.hears(BTN_REPORT, handleReportPrompt);
  bot.hears(BTN_STATS, handleStats);

  // Relay messages between paired strangers.
  bot.on("message", async (ctx) => {
    const userId = ctx.from?.id;
    const message = ctx.message;
    if (!userId || !message) return;

    // Allow admins to swipe-reply directly to /contact forwards with plain text.
    if (
      isAdmin(userId) &&
      message.reply_to_message?.from?.id === ctx.me.id &&
      message.text !== undefined &&
      !message.text.startsWith("/")
    ) {
      const contactTargetId = extractContactUserId(message.reply_to_message.text);
      if (contactTargetId) {
        const ok = await safeSend(
          contactTargetId,
          `🕊 Message from PigeonFly Admin:\n\n${message.text}`,
        );
        await ctx.reply(
          ok
            ? `Reply sent to <code>${contactTargetId}</code>.`
            : `Couldn't deliver reply to <code>${contactTargetId}</code> (user may have blocked the bot).`,
          { parse_mode: "HTML" },
        );
        return;
      }
    }

    const partnerId = matchmaker.getPartner(userId);
    if (partnerId === undefined) {
      const state = matchmaker.getUserState(userId);
      if (state === "searching") {
        await ctx.reply("Still searching for a stranger... Tap Cancel Search to stop.", {
          reply_markup: searchingKeyboard(),
        });
      } else {
        await ctx.reply("You're not connected yet. Tap Find Stranger to start!", {
          reply_markup: idleKeyboard(),
        });
      }
      return;
    }

    // Ignore unsupported commands sent during chat.
    if (message.text?.startsWith("/")) {
      await ctx.reply("Unknown command. Use /next, /stop, /icebreaker, /media, /report, or /help.");
      return;
    }

    // Enforce text-only mode unless globally enabled or mutually unlocked for this chat.
    const isTextMessage = typeof message.text === "string";
    const mediaAllowed = matchmaker.isMediaUnlocked(userId, config.allowMedia);
    if (!mediaAllowed && !isTextMessage) {
      await ctx.reply(
        "This chat is text-only right now. Tap 📎 Media (or run /media) to ask your partner to unlock media together.",
      );
      return;
    }

    // These can reveal who or where the sender is, even with media enabled.
    if (message.contact || message.location || message.venue || message.poll) {
      await ctx.reply("Contacts, locations and polls aren't sent, to keep you anonymous.");
      return;
    }

    // Anti-spam shield: block links, @usernames, and phone numbers in the first N messages.
    if (
      message.text !== undefined &&
      !isAdmin(userId) &&
      config.spamShieldMessages > 0 &&
      matchmaker.getSentCount(userId) < config.spamShieldMessages &&
      containsBlockedContactInfo(message.text)
    ) {
      matchmaker.recordSpamBlocked();
      const remaining = config.spamShieldMessages - matchmaker.getSentCount(userId);
      await ctx.reply(
        `🛡 For privacy & anti-spam, links, @usernames, and phone numbers are blocked in your first ${config.spamShieldMessages} messages (${remaining} left).`,
      );
      return;
    }

    // Sliding-window anti-spam check.
    if (!matchmaker.checkRateLimit(userId)) {
      await ctx.reply("Slow down a bit — you're sending messages too fast.");
      return;
    }

    // Show typing indicator to the partner briefly.
    void bot.api.sendChatAction(partnerId, "typing").catch(() => undefined);

    const replyToId = message.reply_to_message?.message_id;
    const partnerReplyId = replyToId
      ? matchmaker.resolveReplyMessageId(userId, replyToId)
      : undefined;

    try {
      const copied = await bot.api.copyMessage(
        partnerId,
        userId,
        message.message_id,
        {
          protect_content: true,
          ...(partnerReplyId
            ? { reply_parameters: { message_id: partnerReplyId, allow_sending_without_reply: true } }
            : {}),
        },
      );
      matchmaker.recordRelayedMessage(
        userId,
        message.message_id,
        partnerId,
        copied.message_id,
      );
    } catch (err) {
      if (isBlockedByUserError(err)) {
        const end = matchmaker.endChat(userId);
        await ctx.reply("The stranger disconnected from the bot.", {
          reply_markup: idleKeyboard(),
        });
        await cleanupMessages(end.messagesToDelete);
        return;
      }
      console.error("Failed to relay message:", err instanceof Error ? err.message : err);
      await ctx.reply("Couldn't deliver that message. Please try again.");
    }
  });

  // Mirror edits to the partner's copy.
  bot.on("edited_message", async (ctx) => {
    const userId = ctx.from.id;
    const edited = ctx.editedMessage;
    const partnerId = matchmaker.getPartner(userId);
    if (partnerId === undefined) return;
    const copyId = matchmaker.resolveReplyMessageId(userId, edited.message_id);
    if (copyId === undefined || !matchmaker.checkRateLimit(userId)) return;

    const mediaAllowed = matchmaker.isMediaUnlocked(userId, config.allowMedia);
    try {
      if (edited.text !== undefined) {
        if (
          !isAdmin(userId) &&
          config.spamShieldMessages > 0 &&
          matchmaker.getSentCount(userId) <= config.spamShieldMessages &&
          containsBlockedContactInfo(edited.text)
        ) {
          matchmaker.recordSpamBlocked();
          return;
        }
        await bot.api.editMessageText(partnerId, copyId, edited.text, {
          entities: edited.entities,
        });
        matchmaker.touchSession(userId);
      } else if (mediaAllowed && edited.caption !== undefined) {
        await bot.api.editMessageCaption(partnerId, copyId, {
          caption: edited.caption,
          caption_entities: edited.caption_entities,
        });
        matchmaker.touchSession(userId);
      }
    } catch (err) {
      console.error("Failed to relay edit:", err instanceof Error ? err.message : err);
    }
  });

  async function sweepQueue(): Promise<void> {
    for (const { userA, userB, sharedInterests } of matchmaker.sweep()) {
      await notifyMatched(userA, userB, sharedInterests);
    }

    for (const expired of matchmaker.sweepIdle()) {
      const msg = "Chat ended due to inactivity. Tap Find Stranger to connect again.";
      await Promise.all([
        safeSend(expired.userA, msg, { reply_markup: idleKeyboard() }),
        safeSend(expired.userB, msg, { reply_markup: idleKeyboard() }),
      ]);
      await cleanupMessages(expired.messagesToDelete);
    }
  }

  bot.catch((err) => {
    console.error("Bot error:", err.error instanceof Error ? err.error.message : err.error);
  });

  return { bot, matchmaker, sweepQueue };
}
