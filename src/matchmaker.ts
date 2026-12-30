import { randomUUID } from "node:crypto";

export type UserState = "idle" | "searching" | "chatting";

export interface MatchResult {
  status: "matched" | "waiting" | "already_chatting" | "banned";
  partnerId?: number;
  sharedInterests?: string[];
  banRemainingMs?: number;
}

export interface EndResult {
  ended: boolean;
  partnerId?: number;
  messagesToDelete: Array<{ chatId: number; messageId: number }>;
  wasSearching: boolean;
}

export interface IdleTimeoutResult {
  userA: number;
  userB: number;
  messagesToDelete: Array<{ chatId: number; messageId: number }>;
}

export type ReportReason = "spam" | "harassment" | "severe" | "other";

export const PERMANENT_BAN_SENTINEL = -1;

export interface ReportResult {
  recorded: boolean;
  alreadyReported?: boolean;
  notInChat?: boolean;
  partnerId?: number;
  partnerBanned?: boolean;
  permanent?: boolean;
  banDurationMs?: number;
  reportCount?: number;
  reportThreshold?: number;
  reason?: ReportReason;
}

export interface MediaConsentResult {
  ok: boolean;
  sessionId?: string;
  partnerId?: number;
  unlocked: boolean;
  alreadyConsented?: boolean;
}

export interface ActiveRoomSummary {
  shortId: string;
  ageMs: number;
  idleMs: number;
  mediaUnlocked: boolean;
  messagePairs: number;
}

export interface BotMetrics {
  totalMatches: number;
  totalEnded: number;
  totalIdleTimeouts: number;
  totalSpamBlocked: number;
  totalIcebreakers: number;
  totalMediaUnlocks: number;
}

export interface MatchmakerOptions {
  rateLimitMax: number;
  rateLimitWindowMs: number;
  reportBanThreshold: number;
  banDurationMs: number;
  maxInterests: number;
  /** How long (ms) a user with interests waits for a topic match before falling back to any stranger. */
  interestFallbackMs?: number;
  /** How long (ms) both users must wait before the previous partner may be paired again. */
  repeatCooldownMs?: number;
  /** How long (ms) a silent chat stays open before auto-closing (0 disables). */
  idleTimeoutMs?: number;
  now?: () => number;
}

export interface SweepMatch {
  userA: number;
  userB: number;
  sharedInterests: string[];
}

interface ActiveSession {
  id: string;
  userA: number;
  userB: number;
  sharedInterests: string[];
  startedAt: number;
  lastActivityAt: number;
  /** Maps `${senderId}:${senderMsgId}` -> partner's copied messageId for reply sync. */
  relayMap: Map<string, number>;
  /** Originals and copies on both sides, so they can be deleted on session end. */
  messages: Array<{ chatId: number; messageId: number }>;
  /** Tracks which users have already submitted a report during this session. */
  reportedBy: Set<number>;
  /** Tracks users who accepted mutual media unlock for this session. */
  mediaConsent: Set<number>;
  /** Relayed message count per user in this session (for first-N-messages spam shield). */
  sentCount: Map<number, number>;
}

interface QueueEntry {
  userId: number;
  joinedAt: number;
}

const MAX_TRACKED_MESSAGES_PER_SESSION = 2000;

/**
 * Pure in-memory, zero-content-logging matchmaking engine for anonymous 1-on-1 chats.
 * Stores only transient session pairings, interest tags, rate-limit timestamps, and report counters.
 */
export class Matchmaker {
  private readonly queue: QueueEntry[] = [];
  private readonly queuedUsers = new Set<number>();
  private readonly sessions = new Map<number, ActiveSession>();
  private readonly interests = new Map<number, Set<string>>();
  private readonly lastPartner = new Map<number, number>();
  private readonly rateBuckets = new Map<number, number[]>();
  private readonly reportersByTarget = new Map<number, Set<number>>();
  private readonly bannedUntil = new Map<number, number>();
  /** Numeric Telegram user IDs seen in private chats (no names, usernames, or message content). */
  private readonly knownUsers = new Set<number>();

  private readonly metrics: BotMetrics = {
    totalMatches: 0,
    totalEnded: 0,
    totalIdleTimeouts: 0,
    totalSpamBlocked: 0,
    totalIcebreakers: 0,
    totalMediaUnlocks: 0,
  };

  private readonly rateLimitMax: number;
  private readonly rateLimitWindowMs: number;
  private readonly reportBanThreshold: number;
  private readonly banDurationMs: number;
  private readonly maxInterests: number;
  private readonly interestFallbackMs: number;
  private readonly repeatCooldownMs: number;
  private readonly idleTimeoutMs: number;
  private readonly now: () => number;

  constructor(options: MatchmakerOptions) {
    this.rateLimitMax = options.rateLimitMax;
    this.rateLimitWindowMs = options.rateLimitWindowMs;
    this.reportBanThreshold = options.reportBanThreshold;
    this.banDurationMs = options.banDurationMs;
    this.maxInterests = options.maxInterests;
    this.interestFallbackMs = options.interestFallbackMs ?? 15_000;
    this.repeatCooldownMs = options.repeatCooldownMs ?? 30_000;
    this.idleTimeoutMs = options.idleTimeoutMs ?? 20 * 60_000;
    this.now = options.now ?? (() => Date.now());
  }

  getUserState(userId: number): UserState {
    if (this.sessions.has(userId)) return "chatting";
    if (this.queuedUsers.has(userId)) return "searching";
    return "idle";
  }

  getPartner(userId: number): number | undefined {
    const session = this.sessions.get(userId);
    if (!session) return undefined;
    return session.userA === userId ? session.userB : session.userA;
  }

  getInterests(userId: number): string[] {
    return Array.from(this.interests.get(userId) ?? []);
  }

  setInterests(userId: number, rawTags: string[]): string[] {
    const normalized = new Set<string>();
    for (const raw of rawTags) {
      const cleaned = raw
        .trim()
        .toLowerCase()
        .replace(/^#+/, "")
        .replace(/[^a-z0-9_-]/g, "");
      if (cleaned.length >= 2 && cleaned.length <= 24) {
        normalized.add(cleaned);
      }
      if (normalized.size >= this.maxInterests) break;
    }
    if (normalized.size === 0) {
      this.interests.delete(userId);
      return [];
    }
    this.interests.set(userId, normalized);
    return Array.from(normalized);
  }

  clearInterests(userId: number): void {
    this.interests.delete(userId);
  }

  getBanRemainingMs(userId: number): number {
    const until = this.bannedUntil.get(userId);
    if (until === undefined || until === 0) return 0;
    if (until === PERMANENT_BAN_SENTINEL) return Number.POSITIVE_INFINITY;
    const remaining = until - this.now();
    if (remaining <= 0) {
      this.bannedUntil.delete(userId);
      this.reportersByTarget.delete(userId);
      return 0;
    }
    return remaining;
  }

  registerUser(userId: number): void {
    if (Number.isSafeInteger(userId) && userId > 0) {
      this.knownUsers.add(userId);
    }
  }

  removeKnownUser(userId: number): boolean {
    return this.knownUsers.delete(userId);
  }

  getKnownUsers(): number[] {
    return Array.from(this.knownUsers);
  }

  getKnownUserCount(): number {
    return this.knownUsers.size;
  }

  enqueue(userId: number): MatchResult {
    this.registerUser(userId);
    const banRemainingMs = this.getBanRemainingMs(userId);
    if (banRemainingMs > 0) {
      return { status: "banned", banRemainingMs };
    }

    if (this.sessions.has(userId)) {
      return {
        status: "already_chatting",
        partnerId: this.getPartner(userId),
      };
    }

    // Searching again while queued keeps the original place and wait time.
    const queued = this.queue.find((entry) => entry.userId === userId);
    const entry = queued ?? { userId, joinedAt: this.now() };

    const match = this.findBestCandidate(entry);
    if (match) {
      this.removeFromQueue(userId);
      this.removeFromQueue(match.candidateId);
      this.createSession(userId, match.candidateId, match.sharedInterests);
      return {
        status: "matched",
        partnerId: match.candidateId,
        sharedInterests: match.sharedInterests,
      };
    }

    if (!queued) {
      this.queue.push(entry);
      this.queuedUsers.add(userId);
    }
    return { status: "waiting" };
  }

  /**
   * Pairs users already in the queue who have become eligible since they joined
   * (interest fallback or repeat cooldown elapsed). Call this periodically.
   */
  sweep(): SweepMatch[] {
    const matches: SweepMatch[] = [];
    for (const entry of [...this.queue]) {
      if (!this.queuedUsers.has(entry.userId)) continue;
      const match = this.findBestCandidate(entry);
      if (!match) continue;
      this.removeFromQueue(entry.userId);
      this.removeFromQueue(match.candidateId);
      this.createSession(entry.userId, match.candidateId, match.sharedInterests);
      matches.push({
        userA: entry.userId,
        userB: match.candidateId,
        sharedInterests: match.sharedInterests,
      });
    }
    return matches;
  }

  /**
   * Ends active sessions that have been inactive for at least `idleTimeoutMs`.
   */
  sweepIdle(): IdleTimeoutResult[] {
    if (this.idleTimeoutMs <= 0) return [];
    const currentTime = this.now();
    const seen = new Set<string>();
    const expired: ActiveSession[] = [];

    for (const session of this.sessions.values()) {
      if (seen.has(session.id)) continue;
      seen.add(session.id);
      if (currentTime - session.lastActivityAt >= this.idleTimeoutMs) {
        expired.push(session);
      }
    }

    return expired.map((session) => {
      this.sessions.delete(session.userA);
      this.sessions.delete(session.userB);
      this.lastPartner.set(session.userA, session.userB);
      this.lastPartner.set(session.userB, session.userA);
      this.metrics.totalEnded += 1;
      this.metrics.totalIdleTimeouts += 1;
      return {
        userA: session.userA,
        userB: session.userB,
        messagesToDelete: session.messages,
      };
    });
  }

  getSessionId(userId: number): string | undefined {
    return this.sessions.get(userId)?.id;
  }

  isMediaUnlocked(userId: number, globalAllowMedia: boolean): boolean {
    if (globalAllowMedia) return true;
    const session = this.sessions.get(userId);
    if (!session) return false;
    return session.mediaConsent.size >= 2;
  }

  grantMediaConsent(userId: number): MediaConsentResult {
    const session = this.sessions.get(userId);
    if (!session) {
      return { ok: false, unlocked: false };
    }

    const partnerId = session.userA === userId ? session.userB : session.userA;
    if (session.mediaConsent.has(userId)) {
      return {
        ok: true,
        sessionId: session.id,
        partnerId,
        unlocked: session.mediaConsent.size >= 2,
        alreadyConsented: true,
      };
    }

    session.mediaConsent.add(userId);
    session.lastActivityAt = this.now();
    const unlocked = session.mediaConsent.size >= 2;
    if (unlocked) {
      this.metrics.totalMediaUnlocks += 1;
    }

    return {
      ok: true,
      sessionId: session.id,
      partnerId,
      unlocked,
    };
  }

  declineMediaUnlock(userId: number): { ok: boolean; partnerId?: number } {
    const session = this.sessions.get(userId);
    if (!session) return { ok: false };
    const partnerId = session.userA === userId ? session.userB : session.userA;
    session.mediaConsent.clear();
    return { ok: true, partnerId };
  }

  getSentCount(userId: number): number {
    const session = this.sessions.get(userId);
    if (!session) return 0;
    return session.sentCount.get(userId) ?? 0;
  }

  recordSpamBlocked(): void {
    this.metrics.totalSpamBlocked += 1;
  }

  recordIcebreaker(userId: number): boolean {
    const session = this.sessions.get(userId);
    if (!session) return false;
    session.lastActivityAt = this.now();
    this.metrics.totalIcebreakers += 1;
    return true;
  }

  touchSession(userId: number): void {
    const session = this.sessions.get(userId);
    if (session) {
      session.lastActivityAt = this.now();
    }
  }

  endChat(userId: number): EndResult {
    const wasSearching = this.removeFromQueue(userId);
    const session = this.sessions.get(userId);
    if (!session) {
      return { ended: false, messagesToDelete: [], wasSearching };
    }

    const partnerId = session.userA === userId ? session.userB : session.userA;
    this.sessions.delete(session.userA);
    this.sessions.delete(session.userB);

    this.lastPartner.set(session.userA, session.userB);
    this.lastPartner.set(session.userB, session.userA);
    this.metrics.totalEnded += 1;

    return {
      ended: true,
      partnerId,
      messagesToDelete: session.messages,
      wasSearching,
    };
  }

  /**
   * Records a relayed message mapping so replies and auto-delete work cleanly.
   * Never stores message content.
   */
  recordRelayedMessage(
    senderId: number,
    senderMessageId: number,
    recipientId: number,
    recipientMessageId: number,
  ): void {
    const session = this.sessions.get(senderId);
    if (!session) return;

    session.lastActivityAt = this.now();
    session.sentCount.set(senderId, (session.sentCount.get(senderId) ?? 0) + 1);

    session.relayMap.set(`${senderId}:${senderMessageId}`, recipientMessageId);
    session.relayMap.set(`${recipientId}:${recipientMessageId}`, senderMessageId);

    session.messages.push(
      { chatId: senderId, messageId: senderMessageId },
      { chatId: recipientId, messageId: recipientMessageId },
    );
    // Keep the newest messages if a chat runs very long.
    const overflow = session.messages.length - MAX_TRACKED_MESSAGES_PER_SESSION;
    if (overflow > 0) session.messages.splice(0, overflow);
  }

  /**
   * Given a messageId that `senderId` is replying to, returns the corresponding
   * messageId in `partnerId`'s chat (if known for this session).
   */
  resolveReplyMessageId(senderId: number, repliedMessageId: number): number | undefined {
    const session = this.sessions.get(senderId);
    if (!session) return undefined;
    return session.relayMap.get(`${senderId}:${repliedMessageId}`);
  }

  /**
   * Sliding-window rate limiter. Returns true if the message is allowed.
   */
  checkRateLimit(userId: number): boolean {
    const currentTime = this.now();
    const cutoff = currentTime - this.rateLimitWindowMs;
    const timestamps = (this.rateBuckets.get(userId) ?? []).filter((t) => t > cutoff);

    if (timestamps.length >= this.rateLimitMax) {
      this.rateBuckets.set(userId, timestamps);
      return false;
    }

    timestamps.push(currentTime);
    this.rateBuckets.set(userId, timestamps);
    return true;
  }

  /**
   * Records a report from `reporterId` against their current chat partner.
   * Unique reports from different users accumulate toward a temporary ban.
   */
  reportPartner(reporterId: number, reason: ReportReason = "other"): ReportResult {
    const session = this.sessions.get(reporterId);
    if (!session) {
      return { recorded: false, notInChat: true };
    }

    if (session.reportedBy.has(reporterId)) {
      return { recorded: false, alreadyReported: true };
    }

    const partnerId = session.userA === reporterId ? session.userB : session.userA;
    session.reportedBy.add(reporterId);

    let reporters = this.reportersByTarget.get(partnerId);
    if (!reporters) {
      reporters = new Set<number>();
      this.reportersByTarget.set(partnerId, reporters);
    }
    reporters.add(reporterId);

    // Severe safety reports (CSAM / sexual harassment) trigger an immediate permanent ban
    // pending moderator review via /unban.
    if (reason === "severe") {
      this.bannedUntil.set(partnerId, PERMANENT_BAN_SENTINEL);
      return {
        recorded: true,
        partnerId,
        partnerBanned: true,
        permanent: true,
        banDurationMs: Number.POSITIVE_INFINITY,
        reportCount: reporters.size,
        reportThreshold: this.reportBanThreshold,
        reason,
      };
    }

    if (reporters.size >= this.reportBanThreshold) {
      // Do not downgrade an existing permanent ban to a temporary ban.
      if (this.bannedUntil.get(partnerId) !== PERMANENT_BAN_SENTINEL) {
        this.bannedUntil.set(partnerId, this.now() + this.banDurationMs);
      }
      return {
        recorded: true,
        partnerId,
        partnerBanned: true,
        permanent: this.bannedUntil.get(partnerId) === PERMANENT_BAN_SENTINEL,
        banDurationMs:
          this.bannedUntil.get(partnerId) === PERMANENT_BAN_SENTINEL
            ? Number.POSITIVE_INFINITY
            : this.banDurationMs,
        reportCount: reporters.size,
        reportThreshold: this.reportBanThreshold,
        reason,
      };
    }

    return {
      recorded: true,
      partnerId,
      partnerBanned: false,
      permanent: false,
      reportCount: reporters.size,
      reportThreshold: this.reportBanThreshold,
      reason,
    };
  }

  banUser(userId: number, durationMs = this.banDurationMs): EndResult {
    this.bannedUntil.set(
      userId,
      Number.isFinite(durationMs) ? this.now() + durationMs : PERMANENT_BAN_SENTINEL,
    );
    return this.endChat(userId);
  }

  unbanUser(userId: number): boolean {
    const hadBan = this.bannedUntil.delete(userId);
    this.reportersByTarget.delete(userId);
    return hadBan;
  }

  getActiveBans(): Array<{ userId: number; remainingMs: number }> {
    const active: Array<{ userId: number; remainingMs: number }> = [];
    for (const userId of Array.from(this.bannedUntil.keys())) {
      const remainingMs = this.getBanRemainingMs(userId);
      if (remainingMs > 0) {
        active.push({ userId, remainingMs });
      }
    }
    return active;
  }

  getActiveRoomsSummary(): ActiveRoomSummary[] {
    const currentTime = this.now();
    const seen = new Set<string>();
    const rooms: ActiveRoomSummary[] = [];

    for (const session of this.sessions.values()) {
      if (seen.has(session.id)) continue;
      seen.add(session.id);
      rooms.push({
        shortId: session.id.slice(0, 8),
        ageMs: currentTime - session.startedAt,
        idleMs: currentTime - session.lastActivityAt,
        mediaUnlocked: session.mediaConsent.size >= 2,
        messagePairs: Math.floor(session.messages.length / 2),
      });
    }
    return rooms;
  }

  getMetrics(): BotMetrics {
    return { ...this.metrics };
  }

  getStats(): { searching: number; chatting: number; activeRooms: number } {
    const activeRooms = this.sessions.size / 2;
    return {
      searching: this.queue.length,
      chatting: this.sessions.size,
      activeRooms,
    };
  }

  private removeFromQueue(userId: number): boolean {
    if (!this.queuedUsers.delete(userId)) return false;
    const idx = this.queue.findIndex((entry) => entry.userId === userId);
    if (idx !== -1) {
      this.queue.splice(idx, 1);
    }
    return true;
  }

  private createSession(userA: number, userB: number, sharedInterests: string[]): ActiveSession {
    const startedAt = this.now();
    const session: ActiveSession = {
      id: randomUUID(),
      userA,
      userB,
      sharedInterests,
      startedAt,
      lastActivityAt: startedAt,
      relayMap: new Map(),
      messages: [],
      reportedBy: new Set(),
      mediaConsent: new Set(),
      sentCount: new Map(),
    };
    this.sessions.set(userA, session);
    this.sessions.set(userB, session);
    this.metrics.totalMatches += 1;
    return session;
  }

  /**
   * Picks the best partner for `seeker`. Order of preference: most shared
   * interests, then anyone eligible, then (after a cooldown) the previous partner.
   */
  private findBestCandidate(
    seeker: QueueEntry,
  ): { candidateId: number; sharedInterests: string[] } | undefined {
    const currentTime = this.now();
    const userInterests = this.interests.get(seeker.userId);

    let bestShared: { candidateId: number; sharedInterests: string[] } | undefined;
    let general: number | undefined;
    let repeat: { candidateId: number; sharedInterests: string[] } | undefined;

    // A user with interests accepts a non-matching partner only after waiting.
    const acceptsAnyone = (entry: QueueEntry): boolean =>
      !this.interests.has(entry.userId) ||
      currentTime - entry.joinedAt >= this.interestFallbackMs;

    for (const entry of this.queue) {
      const candidateId = entry.userId;
      if (candidateId === seeker.userId) continue;
      if (this.getBanRemainingMs(candidateId) > 0) continue;

      const shared = this.getSharedInterests(userInterests, this.interests.get(candidateId));
      const eligible = shared.length > 0 || (acceptsAnyone(seeker) && acceptsAnyone(entry));
      if (!eligible) continue;

      const isRepeat =
        this.lastPartner.get(seeker.userId) === candidateId ||
        this.lastPartner.get(candidateId) === seeker.userId;

      if (isRepeat) {
        const waited = currentTime - Math.max(seeker.joinedAt, entry.joinedAt);
        if (waited >= this.repeatCooldownMs) {
          repeat ??= { candidateId, sharedInterests: shared };
        }
      } else if (shared.length > 0) {
        if (!bestShared || shared.length > bestShared.sharedInterests.length) {
          bestShared = { candidateId, sharedInterests: shared };
        }
      } else {
        general ??= candidateId;
      }
    }

    if (bestShared) return bestShared;
    if (general !== undefined) return { candidateId: general, sharedInterests: [] };
    return repeat;
  }

  private getSharedInterests(
    a: Set<string> | undefined,
    b: Set<string> | undefined,
  ): string[] {
    if (!a || !b || a.size === 0 || b.size === 0) return [];
    const shared: string[] = [];
    for (const tag of a) {
      if (b.has(tag)) shared.push(tag);
    }
    return shared;
  }
}
