import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBot } from "../src/bot.js";
import { loadConfig } from "../src/config.js";

type Call = { method: string; payload: any };

function setup() {
  const calls: Call[] = [];
  const created = createBot(loadConfig({ BOT_TOKEN: "1:test", ALLOW_MEDIA: "true" }));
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
    const t = setup();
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
    const t = setup();
    t.matchmaker.enqueue(10);
    t.matchmaker.enqueue(20);
    await t.message(10, 5, { contact: { phone_number: "0", first_name: "x" } });
    await t.message(10, 6, { location: { latitude: 0, longitude: 0 } });
    assert.equal(t.calls.filter((c) => c.method === "copyMessage").length, 0);
  });

  it("ignores a report button left over from an earlier chat", async () => {
    const t = setup();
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
});
