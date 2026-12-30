import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBot } from "../src/bot.js";
import { loadConfig } from "../src/config.js";

type Call = { method: string; payload: any };

function setup(envOverrides?: Record<string, string>) {
  const calls: Call[] = [];
  const created = createBot(
    loadConfig({
      BOT_TOKEN: "1:test",
      ALLOW_MEDIA: "false",
      ADMIN_IDS: "999",
      SHOW_ADMIN_BADGE: "true",
      SPAM_SHIELD_MESSAGES: "2",
      ...envOverrides,
    }),
  );
  created.bot.botInfo = { id: 1, is_bot: true, first_name: "t", username: "t_bot" } as any;
  let nextId = 1000;
  created.bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    return { ok: true, result: { message_id: nextId++ } } as any;
  });

  let updateId = 0;
  const from = (id: number) => ({ id, is_bot: false, first_name: "u" });
  const base = (id: number, messageId: number) => ({
    message_id: messageId,
    date: 0,
    chat: { id, type: "private", first_name: "u" },
    from: from(id),
  });
  const send = (update: object) =>
    created.bot.handleUpdate({ update_id: ++updateId, ...update } as any);

  return {
    ...created,
    calls,
    send,
    message: (id: number, messageId: number, extra: object) =>
      send({ message: { ...base(id, messageId), ...extra } }),
    edit: (id: number, messageId: number, text: string) =>
      send({ edited_message: { ...base(id, messageId), edit_date: 1, text } }),
    press: (id: number, data: string) =>
      send({
        callback_query: { id: "q", chat_instance: "c", from: from(id), data, message: base(id, 1) },
      }),
  };
}

describe("bot", () => {
  it("relays text and edits, then deletes both sides", async () => {
    const t = setup({ ALLOW_MEDIA: "true" });
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(20);
    await t.message(10, 5, { text: "hi" });
    await t.edit(10, 5, "hello");
    assert.ok(t.calls.some((c) => c.method === "copyMessage" && c.payload.protect_content));
    assert.ok(t.calls.some((c) => c.method === "editMessageText" && c.payload.chat_id === 20));

    await t.message(10, 6, { text: "🛑 Stop" });
    await new Promise((resolve) => setImmediate(resolve));
    const deleted = t.calls.filter((c) => c.method === "deleteMessages");
    assert.deepEqual(deleted.map((c) => c.payload.chat_id).sort(), [10, 20]);
  });

  it("never relays contacts or locations", async () => {
    const t = setup({ ALLOW_MEDIA: "true" });
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(20);
    await t.message(10, 5, { contact: { phone_number: "0", first_name: "x" } });
    await t.message(10, 6, { location: { latitude: 0, longitude: 0 } });
    assert.equal(t.calls.filter((c) => c.method === "copyMessage").length, 0);
  });

  it("ignores a report button left over from an earlier chat", async () => {
    const t = setup({ ALLOW_MEDIA: "true" });
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(20);
    const oldSession = t.matchmaker.getSessionId(10);
    t.matchmaker.endChat(10);
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(30);

    await t.press(10, `report:confirm:${oldSession}`);
    assert.equal(t.matchmaker.getPartner(10), 30);

    await t.press(10, `report:confirm:${t.matchmaker.getSessionId(10)}`);
    assert.equal(t.matchmaker.getUserState(10), "idle");
  });

  it("supports mutual media unlock per session", async () => {
    const t = setup({ ALLOW_MEDIA: "false" });
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(20);
    const sessionId = t.matchmaker.getSessionId(10)!;

    // Locked by default.
    await t.message(10, 1, { sticker: { file_id: "s1" } });
    assert.equal(t.calls.filter((c) => c.method === "copyMessage").length, 0);

    // User 10 requests media unlock; still locked until 20 accepts.
    await t.message(10, 2, { text: "/media", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    await t.message(10, 3, { sticker: { file_id: "s2" } });
    assert.equal(t.calls.filter((c) => c.method === "copyMessage").length, 0);

    // User 20 accepts -> now unlocked for both.
    await t.press(20, `media:accept:${sessionId}`);
    await t.message(10, 4, { sticker: { file_id: "s3" } });
    assert.equal(t.calls.filter((c) => c.method === "copyMessage").length, 1);
  });

  it("blocks links, usernames, and phone numbers in the first N messages", async () => {
    const t = setup({ SPAM_SHIELD_MESSAGES: "2" });
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(20);

    await t.message(10, 1, { text: "check https://spam.example" });
    await t.message(10, 2, { text: "dm me @spambot" });
    await t.message(10, 3, { text: "call +91 98765 43210" });
    assert.equal(t.calls.filter((c) => c.method === "copyMessage").length, 0);
    assert.equal(t.matchmaker.getMetrics().totalSpamBlocked, 3);

    // Two clean messages lift the shield.
    await t.message(10, 4, { text: "hello!" });
    await t.message(10, 5, { text: "how are you?" });
    await t.message(10, 6, { text: "check https://cool.example" });
    assert.equal(t.calls.filter((c) => c.method === "copyMessage").length, 3);
  });

  it("sends icebreakers to both paired users", async () => {
    const t = setup();
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(20);

    await t.message(10, 1, { text: "💬 Icebreaker" });
    const sent = t.calls.filter(
      (c) => c.method === "sendMessage" && String(c.payload.text).includes("Icebreaker:"),
    );
    assert.deepEqual(sent.map((c) => c.payload.chat_id).sort(), [10, 20]);
    assert.equal(t.matchmaker.getMetrics().totalIcebreakers, 1);
  });

  it("shows Admin badge to stranger when matched with an Admin and gates admin commands", async () => {
    const t = setup({ ADMIN_IDS: "999", SHOW_ADMIN_BADGE: "true" });

    // Non-admin running /admincheck gets silently ignored.
    await t.message(10, 1, { text: "/admincheck", entities: [{ type: "bot_command", offset: 0, length: 11 }] });
    assert.equal(t.calls.length, 0);

    // Admin running /admincheck gets confirmation.
    await t.message(999, 1, { text: "/admincheck", entities: [{ type: "bot_command", offset: 0, length: 11 }] });
    assert.ok(
      t.calls.some(
        (c) => c.method === "sendMessage" && c.payload.chat_id === 999 && String(c.payload.text).includes("verified"),
      ),
    );

    // When Admin (999) matches with stranger (10), stranger sees Admin notice.
    t.calls.length = 0;
    await t.message(999, 2, { text: "/search", entities: [{ type: "bot_command", offset: 0, length: 7 }] });
    await t.message(10, 2, { text: "/search", entities: [{ type: "bot_command", offset: 0, length: 7 }] });

    const strangerMsg = t.calls.find(
      (c) => c.method === "sendMessage" && c.payload.chat_id === 10 && String(c.payload.text).includes("Connected"),
    );
    const adminMsg = t.calls.find(
      (c) => c.method === "sendMessage" && c.payload.chat_id === 999 && String(c.payload.text).includes("Connected"),
    );
    assert.ok(strangerMsg && String(strangerMsg.payload.text).includes("PigeonFly Admin"));
    assert.ok(adminMsg && String(adminMsg.payload.text).includes("Admin badge is visible"));
  });

  it("serves /adminstats and /broadcast only to admins and prunes blocked users", async () => {
    const t = setup({ ADMIN_IDS: "999" });

    // Track users 10, 20, and 30 via /start.
    await t.message(10, 1, { text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    await t.message(20, 1, { text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    await t.message(30, 1, { text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    t.calls.length = 0;

    // Non-admins are ignored for /adminstats and /broadcast.
    await t.message(10, 2, { text: "/adminstats", entities: [{ type: "bot_command", offset: 0, length: 11 }] });
    await t.message(10, 3, { text: "/broadcast hi", entities: [{ type: "bot_command", offset: 0, length: 10 }] });
    assert.equal(t.calls.length, 0);

    // Admin sees full stats including known user count (10, 20, 30).
    await t.message(999, 1, { text: "/adminstats", entities: [{ type: "bot_command", offset: 0, length: 11 }] });
    const statsMsg = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 999);
    assert.ok(statsMsg && String(statsMsg.payload.text).includes("Known users: 4"));

    // Simulate user 20 having blocked the bot (403 Forbidden).
    const { GrammyError } = await import("grammy");
    t.bot.api.config.use(async (prev, method, payload) => {
      if (method === "sendMessage" && (payload as any).chat_id === 20) {
        throw new GrammyError("Forbidden", { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }, method, payload);
      }
      return prev(method, payload);
    });

    t.calls.length = 0;
    await t.message(999, 2, { text: "/broadcast Maintenance soon", entities: [{ type: "bot_command", offset: 0, length: 10 }] });

    const deliveredTo = t.calls
      .filter((c) => c.method === "sendMessage" && String(c.payload.text).includes("Maintenance soon"))
      .map((c) => c.payload.chat_id)
      .sort();
    assert.deepEqual(deliveredTo, [10, 30]);

    const summary = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 999);
    assert.ok(summary && String(summary.payload.text).includes("Delivered: 2"));
    assert.ok(summary && String(summary.payload.text).includes("Blocked (removed): 1"));
    assert.equal(t.matchmaker.getKnownUsers().includes(20), false);
  });

  it("includes developer link & Buy Me a Coffee button on /start and supports /contact + /reply", async () => {
    const t = setup({ ADMIN_IDS: "999" });

    // /start includes Developer URL and Buy Me a Coffee inline button.
    await t.message(10, 1, { text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    const startMessages = t.calls.filter((c) => c.method === "sendMessage" && c.payload.chat_id === 10);
    assert.ok(startMessages.some((m) => String(m.payload.text).includes("@RahilAnw4r")));
    assert.ok(
      startMessages.some((m) =>
        JSON.stringify(m.payload.reply_markup ?? {}).includes("buymeacoffee.com/rahilanwar"),
      ),
    );
    assert.ok(
      startMessages.some((m) =>
        JSON.stringify(m.payload.reply_markup ?? {}).includes("t.me/PigeonFly"),
      ),
    );
    assert.ok(
      startMessages.some((m) =>
        JSON.stringify(m.payload.reply_markup ?? {}).includes("t.me/PigeonFlychat"),
      ),
    );

    // /contact with no text shows professional contact & social buttons.
    t.calls.length = 0;
    await t.message(10, 2, { text: "/contact", entities: [{ type: "bot_command", offset: 0, length: 8 }] });
    const contactCall = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 10);
    assert.ok(contactCall);
    const contactMarkup = JSON.stringify(contactCall.payload.reply_markup ?? {});
    for (const expectedUrl of [
      "t.me/RahilAnw4r",
      "x.com/RahilAnw4r",
      "linkedin.com/in/rahilanw4r",
      "instagram.com/RahilAnw4r",
      "github.com/rahilanw4r",
      "buymeacoffee.com/rahilanwar",
      "t.me/PigeonFly",
      "t.me/PigeonFlychat",
    ]) {
      assert.ok(contactMarkup.includes(expectedUrl), `Missing ${expectedUrl}`);
    }

    // /contact <msg> delivers to admin with user ID.
    t.calls.length = 0;
    await t.message(10, 3, { text: "/contact Hey dev, love the bot!", entities: [{ type: "bot_command", offset: 0, length: 8 }] });
    const adminAlert = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 999);
    assert.ok(adminAlert && String(adminAlert.payload.text).includes("Hey dev, love the bot!"));
    assert.ok(adminAlert && String(adminAlert.payload.text).includes("10"));

    // Non-admin cannot use /reply.
    t.calls.length = 0;
    await t.message(10, 4, { text: "/reply 20 spoof", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    assert.equal(t.calls.length, 0);

    // Admin replies back to user 10.
    await t.message(999, 1, { text: "/reply 10 Thanks for the feedback!", entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    const userReply = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 10);
    assert.ok(userReply && String(userReply.payload.text).includes("Thanks for the feedback!"));
  });

  it("alerts admins only when auto-ban threshold is hit and gives banned users appeal info", async () => {
    const t = setup({ ADMIN_IDS: "999", REPORT_BAN_THRESHOLD: "2" });

    // Session 1: user 10 reports user 50 (1/2 -> no admin alert).
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(50);
    const s1 = t.matchmaker.getSessionId(10)!;
    await t.press(10, `report:confirm:${s1}`);
    assert.equal(
      t.calls.some((c) => c.method === "sendMessage" && c.payload.chat_id === 999),
      false,
    );

    // Session 2: user 20 reports user 50 (2/2 -> auto-ban + admin alert + appeal info).
    t.calls.length = 0;
    t.matchmaker.enqueue(20);
    t.matchmaker.enqueue(50);
    const s2 = t.matchmaker.getSessionId(20)!;
    await t.press(20, `report:confirm:${s2}`);

    const adminAlert = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 999);
    assert.ok(adminAlert);
    assert.equal(adminAlert.payload.parse_mode, "HTML");
    assert.ok(String(adminAlert.payload.text).includes("Auto-Ban Triggered"));
    assert.ok(String(adminAlert.payload.text).includes("<code>50</code>"));
    assert.ok(String(adminAlert.payload.text).includes("Reports: 2/2"));
    assert.ok(String(adminAlert.payload.text).includes("<code>/unban 50</code>"));
    assert.ok(String(adminAlert.payload.text).includes("<code>/ban 50 perm</code>"));

    const banMsg = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 50);
    assert.ok(banMsg);
    assert.ok(String(banMsg.payload.text).includes("@RahilAnw4r"));
    assert.ok(String(banMsg.payload.text).includes("/contact"));
  });

  it("immediately permanently bans and alerts admins on severe reports", async () => {
    const t = setup({ ADMIN_IDS: "999", REPORT_BAN_THRESHOLD: "3" });

    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(77);
    const sessionId = t.matchmaker.getSessionId(10)!;

    await t.press(10, `report:reason:severe:${sessionId}`);

    assert.equal(t.matchmaker.getBanRemainingMs(77), Number.POSITIVE_INFINITY);
    assert.equal(t.matchmaker.enqueue(77).status, "banned");

    const adminAlert = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 999);
    assert.ok(adminAlert);
    assert.equal(adminAlert.payload.parse_mode, "HTML");
    assert.ok(String(adminAlert.payload.text).includes("SEVERE REPORT — PERMANENT BAN"));
    assert.ok(String(adminAlert.payload.text).includes("<code>77</code>"));
    assert.ok(String(adminAlert.payload.text).includes("<code>10</code>"));
    assert.ok(String(adminAlert.payload.text).includes("<code>/unban 77</code>"));

    const banMsg = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 77);
    assert.ok(banMsg && String(banMsg.payload.text).includes("permanently restricted"));
    assert.ok(banMsg && String(banMsg.payload.text).includes("@RahilAnw4r"));
  });

  it("supports admin swipe-reply for /unban, /ban, and /contact replies", async () => {
    const t = setup({ ADMIN_IDS: "999" });
    t.matchmaker.banUser(1314461994, Number.POSITIVE_INFINITY);

    const botFrom = { id: 1, is_bot: true, first_name: "PigeonFly", username: "t_bot" };
    const reportReply = {
      message_id: 50,
      from: botFrom,
      text: "🚨 SEVERE REPORT — PERMANENT BAN\nReported User ID: 1314461994\nReporter ID: 7461945822",
    };

    // Swipe-reply /unban without typing user ID.
    await t.message(999, 10, {
      text: "/unban",
      entities: [{ type: "bot_command", offset: 0, length: 6 }],
      reply_to_message: reportReply,
    });
    assert.equal(t.matchmaker.getBanRemainingMs(1314461994), 0);

    // Swipe-reply /ban perm without typing user ID.
    await t.message(999, 11, {
      text: "/ban perm",
      entities: [{ type: "bot_command", offset: 0, length: 4 }],
      reply_to_message: reportReply,
    });
    assert.equal(t.matchmaker.getBanRemainingMs(1314461994), Number.POSITIVE_INFINITY);

    // Swipe-reply plain text to a /contact forward.
    t.calls.length = 0;
    await t.message(999, 12, {
      text: "Got it, thanks for reaching out!",
      reply_to_message: {
        message_id: 51,
        from: botFrom,
        text: "📨 Message via /contact\nFrom user ID: 424242\n\nHello admin!",
      },
    });
    const delivered = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 424242);
    assert.ok(delivered && String(delivered.payload.text).includes("Got it, thanks for reaching out!"));
  });

  it("returns GitHub repo and issues links for /repo", async () => {
    const t = setup();
    await t.message(10, 1, { text: "/repo", entities: [{ type: "bot_command", offset: 0, length: 5 }] });
    const repoCall = t.calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === 10);
    assert.ok(repoCall);
    const markup = JSON.stringify(repoCall.payload.reply_markup ?? {});
    assert.ok(markup.includes("https://github.com/rahilanw4r/pigeonflybot"));
    assert.ok(markup.includes("https://github.com/rahilanw4r/pigeonflybot/issues"));
  });
});
