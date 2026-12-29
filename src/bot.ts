import { Bot, Context, GrammyError, InlineKeyboard, Keyboard } from "grammy";
import type { BotConfig } from "./config.js";
import { Matchmaker } from "./matchmaker.js";

const BTN_FIND = "🔍 Find Stranger";
const BTN_CANCEL = "❌ Cancel Search";
const BTN_NEXT = "⏭ Next";
const BTN_STOP = "🛑 Stop";
const BTN_INTERESTS = "🏷 Interests";
const BTN_REPORT = "⚠️ Report";
const BTN_STATS = "📊 Status";

function idleKeyboard(): Keyboard {
  return new Keyboard()
    .text(BTN_FIND)
    .row()
    .text(BTN_INTERESTS)
    .text(BTN_STATS)
    .resized();
}

function searchingKeyboard(): Keyboard {
  return new Keyboard().text(BTN_CANCEL).row().text(BTN_INTERESTS).resized();
}

function chattingKeyboard(): Keyboard {
  return new Keyboard()
    .text(BTN_NEXT)
    .text(BTN_STOP)
    .row()
    .text(BTN_REPORT)
    .resized();
}

function reportConfirmKeyboard(sessionId: string): InlineKeyboard {
  return new InlineKeyboard()
    // Bound to one chat, so an old button cannot report a later partner.
    .text("Confirm Report & Leave", `report:confirm:${sessionId}`)
    .text("Cancel", "report:cancel");
}

function formatDuration(ms: number): string {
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

function isBlockedByUserError(err: unknown): boolean {
  return err instanceof GrammyError && err.error_code === 403;
}

export interface CreatedBot {
  bot: Bot;
  matchmaker: Matchmaker;
  /** Matches queued users who became eligible while waiting. */
  sweepQueue: () => Promise<void>;
}

export function createBot(config: BotConfig): CreatedBot {
  const bot = new Bot(config.botToken);
  const adminSet = new Set(config.adminIds);
  const isAdmin = (userId: number | undefined): boolean =>
    userId !== undefined && adminSet.has(userId);
  const matchmaker = new Matchmaker({
    rateLimitMax: config.rateLimitMax,
    rateLimitWindowMs: config.rateLimitWindowMs,
    reportBanThreshold: config.reportBanThreshold,
    banDurationMs: config.banDurationMs,
    maxInterests: config.maxInterests,
  });

  // Only allow private 1-on-1 chats with the bot.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== "private") {
      return;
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

  async function notifyMatched(
    userA: number,
    userB: number,
    sharedInterests: string[],
  ): Promise<void> {
    const sharedText =
      sharedInterests.length > 0
        ? `\nShared interests: ${sharedInterests.map((t) => `#${t}`).join(" ")}`
        : "";
    const message =
      `Connected to a stranger! Say hi.${sharedText}\n\n` +
      `Your identity is hidden. Use /next for a new stranger or /stop to leave.`;

    const [okA, okB] = await Promise.all([
      safeSend(userA, message, { reply_markup: chattingKeyboard() }),
      safeSend(userB, message, { reply_markup: chattingKeyboard() }),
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
      await ctx.reply(
        `You are temporarily restricted from matching due to reports. Try again in ${formatDuration(result.banRemainingMs ?? 0)}.`,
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

    const userInterests = matchmaker.getInterests(userId);
    const interestLine =
      userInterests.length > 0
        ? `\nLooking for: ${userInterests.map((t) => `#${t}`).join(" ")} (will fall back to any stranger after about 15s)`
        : "";
    await ctx.reply(
      `Searching for a stranger...${interestLine}`,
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
      void cleanupMessages(end.messagesToDelete);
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
      void cleanupMessages(end.messagesToDelete);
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

  async function handleReportPrompt(ctx: Context): Promise<void> {
    const userId = ctx.from?.id;
    if (!userId) return;

    const sessionId = matchmaker.getSessionId(userId);
    if (!sessionId) {
      await ctx.reply("You can only report someone while in an active chat.");
      return;
    }

    await ctx.reply(
      "Report this stranger for spam or abuse and leave the chat?",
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
      : "Text-only vibes — forwarding stays locked.";

    await ctx.reply(
      "Yo, welcome to TwoGoatsOneChatBot 🐐🐐\n" +
        "Two random goats. One private chat. Zero identity leak.\n\n" +
        "• No username, name, phone, or profile ever shared.\n" +
        "• Messages live in memory only — nothing saved or logged.\n" +
        `• ${mediaNote}\n` +
        `• ${config.deleteOnEnd ? "Messages auto-wipe on both sides when the chat ends." : "Use Telegram's clear chat anytime."}\n\n` +
        "Tap Find Stranger and meet a fellow goat!",
      { reply_markup: keyboardFor(ctx.from?.id) },
    );
  });

  bot.command("help", async (ctx) => {
    await ctx.reply(
      "Commands:\n" +
        "/search — Find a random stranger\n" +
        "/next — Skip to a new stranger\n" +
        "/stop — Leave the chat or cancel search\n" +
        "/interests [tags|clear] — Match by shared topics\n" +
        "/report — Report your current partner\n" +
        "/stats — Show live queue & room counts",
    );
  });

  bot.command("search", handleSearch);
  bot.command("find", handleSearch);
  bot.command("next", handleNext);
  bot.command("stop", (ctx) => handleStop(ctx));
  bot.command("leave", (ctx) => handleStop(ctx));
  bot.command("stats", handleStats);
  bot.command("report", handleReportPrompt);
  bot.command("interests", (ctx) => handleInterests(ctx, ctx.match));

  // Admin-only moderation commands (configured via ADMIN_IDS env var).
  bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const stats = matchmaker.getStats();
    const bans = matchmaker.getActiveBans();
    await ctx.reply(
      "Admin Panel — TwoGoatsOneChatBot\n\n" +
        `• Waiting in queue: ${stats.searching}\n` +
        `• Active rooms: ${stats.activeRooms}\n` +
        `• Active bans: ${bans.length}\n` +
        `• Media allowed: ${config.allowMedia ? "yes" : "no"}\n` +
        `• Auto-delete on end: ${config.deleteOnEnd ? "yes" : "no"}\n\n` +
        "Commands:\n" +
        "/bans — List active bans\n" +
        "/ban <userId> [minutes] — Temp ban user\n" +
        "/unban <userId> — Remove ban",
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
      (b) => `• ${b.userId} — ${formatDuration(b.remainingMs)} remaining`,
    );
    await ctx.reply(`Active bans (${bans.length}):\n${lines.join("\n")}`);
  });

  bot.command("ban", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const parts = (ctx.match ?? "").trim().split(/\s+/).filter(Boolean);
    const targetId = Number.parseInt(parts[0] ?? "", 10);
    if (!Number.isFinite(targetId) || targetId <= 0) {
      await ctx.reply("Usage: /ban <userId> [minutes]");
      return;
    }
    const minutes = parts[1] ? Number.parseInt(parts[1], 10) : 0;
    const durationMs =
      Number.isFinite(minutes) && minutes > 0
        ? minutes * 60_000
        : config.banDurationMs;

    const end = matchmaker.banUser(targetId, durationMs);
    if (end.ended && end.partnerId !== undefined) {
      await safeSend(end.partnerId, "The stranger left the chat.", {
        reply_markup: idleKeyboard(),
      });
      void cleanupMessages(end.messagesToDelete);
    }
    await safeSend(
      targetId,
      `Your account has been temporarily restricted for ${formatDuration(durationMs)}.`,
      { reply_markup: idleKeyboard() },
    );
    await ctx.reply(`Banned ${targetId} for ${formatDuration(durationMs)}.`);
  });

  bot.command("unban", async (ctx) => {
    if (!isAdmin(ctx.from?.id)) return;
    const targetId = Number.parseInt((ctx.match ?? "").trim(), 10);
    if (!Number.isFinite(targetId) || targetId <= 0) {
      await ctx.reply("Usage: /unban <userId>");
      return;
    }
    const removed = matchmaker.unbanUser(targetId);
    await ctx.reply(
      removed
        ? `Unbanned ${targetId} and cleared their report count.`
        : `User ${targetId} was not banned.`,
    );
  });

  bot.callbackQuery("report:cancel", async (ctx) => {
    await ctx.answerCallbackQuery({ text: "Report canceled." });
    await ctx.editMessageText("Report canceled.").catch(() => undefined);
  });

  bot.callbackQuery(/^report:confirm(?::(.+))?$/, async (ctx) => {
    const userId = ctx.from.id;
    const sessionId = matchmaker.getSessionId(userId);
    if (sessionId && ctx.match?.[1] !== sessionId) {
      await ctx.answerCallbackQuery({ text: "That report button is from an earlier chat." });
      await ctx.editMessageText("This report has expired.").catch(() => undefined);
      return;
    }
    const report = matchmaker.reportPartner(userId);
    await ctx.answerCallbackQuery();

    if (report.notInChat) {
      await ctx.editMessageText("You are no longer in a chat.").catch(() => undefined);
      return;
    }

    if (report.alreadyReported) {
      await ctx.editMessageText("You already reported this stranger.").catch(() => undefined);
      return;
    }

    const end = matchmaker.endChat(userId);
    await ctx
      .editMessageText("Thanks — report submitted. You left the chat.")
      .catch(() => undefined);
    await ctx.reply("Tap Find Stranger whenever you want to chat again.", {
      reply_markup: idleKeyboard(),
    });

    if (end.partnerId !== undefined) {
      if (report.partnerBanned) {
        await safeSend(
          end.partnerId,
          `The chat ended. Your account has been temporarily restricted for ${formatDuration(report.banDurationMs ?? 0)} due to reports.`,
          { reply_markup: idleKeyboard() },
        );
      } else {
        await safeSend(end.partnerId, "The stranger left the chat.", {
          reply_markup: idleKeyboard(),
        });
      }
    }

    void cleanupMessages(end.messagesToDelete);
  });

  // Handle keyboard button presses before relaying chat messages.
  bot.hears(BTN_FIND, handleSearch);
  bot.hears(BTN_CANCEL, (ctx) => handleStop(ctx));
  bot.hears(BTN_NEXT, handleNext);
  bot.hears(BTN_STOP, (ctx) => handleStop(ctx));
  bot.hears(BTN_INTERESTS, (ctx) => handleInterests(ctx));
  bot.hears(BTN_REPORT, handleReportPrompt);
  bot.hears(BTN_STATS, handleStats);

  // Relay messages between paired strangers.
  bot.on("message", async (ctx) => {
    const userId = ctx.from?.id;
    const message = ctx.message;
    if (!userId || !message) return;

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
      await ctx.reply("Unknown command. Use /next, /stop, /report, or /help.");
      return;
    }

    // Enforce text-only mode if media is disabled.
    const isTextMessage = typeof message.text === "string";
    if (!config.allowMedia && !isTextMessage) {
      await ctx.reply("Only text messages are allowed in this chat.");
      return;
    }

    // These can reveal who or where the sender is, even with media enabled.
    if (message.contact || message.location || message.venue || message.poll) {
      await ctx.reply("Contacts, locations and polls aren't sent, to keep you anonymous.");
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
        void cleanupMessages(end.messagesToDelete);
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

    try {
      if (edited.text !== undefined) {
        await bot.api.editMessageText(partnerId, copyId, edited.text, {
          entities: edited.entities,
        });
      } else if (config.allowMedia && edited.caption !== undefined) {
        await bot.api.editMessageCaption(partnerId, copyId, {
          caption: edited.caption,
          caption_entities: edited.caption_entities,
        });
      }
    } catch (err) {
      console.error("Failed to relay edit:", err instanceof Error ? err.message : err);
    }
  });

  async function sweepQueue(): Promise<void> {
    for (const { userA, userB, sharedInterests } of matchmaker.sweep()) {
      await notifyMatched(userA, userB, sharedInterests);
    }
  }

  bot.catch((err) => {
    console.error("Bot error:", err.error instanceof Error ? err.error.message : err.error);
  });

  return { bot, matchmaker, sweepQueue };
}
