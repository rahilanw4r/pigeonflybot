import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Matchmaker } from "../src/matchmaker.js";

function createMatchmaker(overrides?: {
  now?: () => number;
  interestFallbackMs?: number;
  reportBanThreshold?: number;
  banDurationMs?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}) {
  return new Matchmaker({
    rateLimitMax: overrides?.rateLimitMax ?? 3,
    rateLimitWindowMs: overrides?.rateLimitWindowMs ?? 1000,
    reportBanThreshold: overrides?.reportBanThreshold ?? 2,
    banDurationMs: overrides?.banDurationMs ?? 60_000,
    maxInterests: 5,
    interestFallbackMs: overrides?.interestFallbackMs ?? 15_000,
    now: overrides?.now,
  });
}

describe("Matchmaker", () => {
  it("pairs two waiting strangers and tracks stats", () => {
    const mm = createMatchmaker();

    assert.deepEqual(mm.enqueue(1), { status: "waiting" });
    assert.equal(mm.getUserState(1), "searching");

    const res = mm.enqueue(2);
    assert.equal(res.status, "matched");
    assert.equal(res.partnerId, 1);
    assert.equal(mm.getPartner(1), 2);
    assert.equal(mm.getPartner(2), 1);
    assert.deepEqual(mm.getStats(), { searching: 0, chatting: 2, activeRooms: 1 });
  });

  it("avoids re-matching the same two strangers immediately after ending chat", () => {
    const mm = createMatchmaker();
    mm.enqueue(1);
    mm.enqueue(2);
    mm.endChat(1);

    assert.equal(mm.enqueue(1).status, "waiting");
    // Only user 1 is in queue, and they just talked to user 2.
    assert.equal(mm.enqueue(2).status, "waiting");
    assert.deepEqual(mm.getStats(), { searching: 2, chatting: 0, activeRooms: 0 });

    // A third stranger should match cleanly with user 1.
    const res = mm.enqueue(3);
    assert.equal(res.status, "matched");
    assert.equal(res.partnerId, 1);
  });

  it("matches by shared interests first and falls back after timeout", () => {
    let time = 0;
    const mm = createMatchmaker({ now: () => time, interestFallbackMs: 10_000 });

    mm.setInterests(1, ["#Music", "Gaming"]);
    mm.setInterests(2, ["cooking"]);
    mm.setInterests(3, ["gaming", "movies"]);

    assert.equal(mm.enqueue(1).status, "waiting");
    // Different interests and hasn't waited long enough yet.
    assert.equal(mm.enqueue(2).status, "waiting");

    // User 3 shares #gaming with user 1.
    const match = mm.enqueue(3);
    assert.equal(match.status, "matched");
    assert.equal(match.partnerId, 1);
    assert.deepEqual(match.sharedInterests, ["gaming"]);

    // User 2 is still waiting; after fallback window, user 4 (no interests) matches with user 2.
    time = 11_000;
    const fallbackMatch = mm.enqueue(4);
    assert.equal(fallbackMatch.status, "matched");
    assert.equal(fallbackMatch.partnerId, 2);
  });

  it("maps relayed message IDs for reply sync and auto-delete cleanup", () => {
    const mm = createMatchmaker();
    mm.enqueue(1);
    mm.enqueue(2);

    mm.recordRelayedMessage(1, 101, 2, 202);
    assert.equal(mm.resolveReplyMessageId(2, 202), 101);
    assert.equal(mm.resolveReplyMessageId(1, 101), 202);

    const end = mm.endChat(1);
    assert.equal(end.ended, true);
    assert.equal(end.partnerId, 2);
    assert.deepEqual(end.messagesToDelete, [
      { chatId: 1, messageId: 101 },
      { chatId: 2, messageId: 202 },
    ]);
  });

  it("enforces sliding-window rate limits", () => {
    let time = 1_000;
    const mm = createMatchmaker({
      now: () => time,
      rateLimitMax: 2,
      rateLimitWindowMs: 500,
    });

    assert.equal(mm.checkRateLimit(1), true);
    assert.equal(mm.checkRateLimit(1), true);
    assert.equal(mm.checkRateLimit(1), false);

    time = 1_600;
    assert.equal(mm.checkRateLimit(1), true);
  });

  it("prevents duplicate reports per session and bans after threshold", () => {
    let time = 0;
    const mm = createMatchmaker({
      now: () => time,
      reportBanThreshold: 2,
      banDurationMs: 30_000,
    });

    // Session 1: user 1 reports user 99.
    mm.enqueue(1);
    mm.enqueue(99);
    const first = mm.reportPartner(1);
    assert.equal(first.recorded, true);
    assert.equal(first.partnerBanned, false);

    // Duplicate report in same session is ignored.
    const dup = mm.reportPartner(1);
    assert.equal(dup.recorded, false);
    assert.equal(dup.alreadyReported, true);
    mm.endChat(1);

    // Session 2: user 2 also reports user 99 -> triggers temporary ban.
    mm.enqueue(2);
    mm.enqueue(99);
    const second = mm.reportPartner(2);
    assert.equal(second.recorded, true);
    assert.equal(second.partnerBanned, true);
    mm.endChat(2);

    // User 99 is banned until banDurationMs elapses.
    assert.equal(mm.enqueue(99).status, "banned");
    time = 31_000;
    assert.equal(mm.enqueue(99).status, "waiting");
  });

  it("supports admin manual ban, active ban listing, and unban", () => {
    let time = 0;
    const mm = createMatchmaker({ now: () => time, banDurationMs: 60_000 });

    mm.enqueue(10);
    mm.enqueue(20);
    const end = mm.banUser(20, 45_000);
    assert.equal(end.ended, true);
    assert.equal(end.partnerId, 10);

    const bans = mm.getActiveBans();
    assert.equal(bans.length, 1);
    assert.equal(bans[0].userId, 20);
    assert.equal(bans[0].remainingMs, 45_000);
    assert.equal(mm.enqueue(20).status, "banned");

    assert.equal(mm.unbanUser(20), true);
    assert.equal(mm.unbanUser(20), false);
    assert.equal(mm.getActiveBans().length, 0);
    assert.equal(mm.enqueue(20).status, "waiting");
  });

  it("matches two waiting users with different interests after the fallback", () => {
    let time = 0;
    const mm = createMatchmaker({ now: () => time, interestFallbackMs: 10_000 });
    mm.setInterests(1, ["music"]);
    mm.setInterests(2, ["cooking"]);
    mm.enqueue(1);
    mm.enqueue(2);

    time = 9_000;
    assert.deepEqual(mm.sweep(), []);
    mm.enqueue(1); // tapping search again must not reset the wait
    time = 10_000;
    assert.deepEqual(mm.sweep(), [{ userA: 1, userB: 2, sharedInterests: [] }]);
  });

  it("re-pairs the only two users after the repeat cooldown", () => {
    let time = 0;
    const mm = createMatchmaker({ now: () => time });
    mm.enqueue(1);
    mm.enqueue(2);
    mm.endChat(1);
    mm.enqueue(1);
    mm.enqueue(2);

    time = 29_000;
    assert.equal(mm.sweep().length, 0);
    time = 30_000;
    assert.equal(mm.sweep().length, 1);
    assert.equal(mm.getPartner(1), 2);
  });

  it("closes idle chats after timeout and tracks anonymous metrics & rooms", () => {
    let time = 0;
    const mm = new Matchmaker({
      rateLimitMax: 5,
      rateLimitWindowMs: 1_000,
      reportBanThreshold: 2,
      banDurationMs: 60_000,
      maxInterests: 5,
      idleTimeoutMs: 10_000,
      now: () => time,
    });

    mm.enqueue(1);
    mm.enqueue(2);
    mm.recordRelayedMessage(1, 10, 2, 20);
    assert.equal(mm.getActiveRoomsSummary().length, 1);
    assert.equal(mm.getActiveRoomsSummary()[0].messagePairs, 1);

    time = 9_000;
    assert.equal(mm.sweepIdle().length, 0);
    time = 10_000;
    const expired = mm.sweepIdle();
    assert.equal(expired.length, 1);
    assert.equal(mm.getUserState(1), "idle");
    assert.equal(mm.getMetrics().totalIdleTimeouts, 1);
    assert.equal(mm.getMetrics().totalMatches, 1);
    assert.equal(mm.getMetrics().totalEnded, 1);
  });
});
