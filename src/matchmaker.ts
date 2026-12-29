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

export interface ReportResult {
  recorded: boolean;
  alreadyReported?: boolean;
  notInChat?: boolean;
  partnerId?: number;
  partnerBanned?: boolean;
  banDurationMs?: number;
}

export interface MatchmakerOptions {
  rateLimitMax: number;
  rateLimitWindowMs: number;
  reportBanThreshold: number;
  banDurationMs: number;
  maxInterests: number;
  /** How long (ms) a user with interests waits for a topic match before falling back to any stranger. */
  interestFallbackMs?: number;
  now?: () => number;
}

interface ActiveSession {
  id: string;
  userA: number;
  userB: number;
  sharedInterests: string[];
  startedAt: number;
  /** Maps `${senderId}:${senderMsgId}` -> partner's copied messageId for reply sync. */
  relayMap: Map<string, number>;
  /** All copied message IDs created by the bot, so they can be deleted on session end. */
  botMessages: Array<{ chatId: number; messageId: number }>;
  /** Tracks which users have already submitted a report during this session. */
  reportedBy: Set<number>;
}

interface QueueEntry {
  userId: number;
  joinedAt: number;
}

const MAX_TRACKED_MESSAGES_PER_SESSION = 500;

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
  private sessionCounter = 0;

  private readonly rateLimitMax: number;
  private readonly rateLimitWindowMs: number;
  private readonly reportBanThreshold: number;
  private readonly banDurationMs: number;
  private readonly maxInterests: number;
  private readonly interestFallbackMs: number;
  private readonly now: () => number;

  constructor(options: MatchmakerOptions) {
    this.rateLimitMax = options.rateLimitMax;
    this.rateLimitWindowMs = options.rateLimitWindowMs;
    this.reportBanThreshold = options.reportBanThreshold;
    this.banDurationMs = options.banDurationMs;
    this.maxInterests = options.maxInterests;
    this.interestFallbackMs = options.interestFallbackMs ?? 15_000;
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
    if (!until) return 0;
    const remaining = until - this.now();
    if (remaining <= 0) {
      this.bannedUntil.delete(userId);
      this.reportersByTarget.delete(userId);
      return 0;
    }
    return remaining;
  }

  enqueue(userId: number): MatchResult {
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

    // If already queued, remove and re-try matching cleanly.
    this.removeFromQueue(userId);

    const match = this.findBestCandidate(userId);
    if (match) {
      this.removeFromQueue(match.candidateId);
      this.createSession(userId, match.candidateId, match.sharedInterests);
      return {
        status: "matched",
        partnerId: match.candidateId,
        sharedInterests: match.sharedInterests,
      };
    }

    this.queue.push({ userId, joinedAt: this.now() });
    this.queuedUsers.add(userId);
    return { status: "waiting" };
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

    return {
      ended: true,
      partnerId,
      messagesToDelete: session.botMessages,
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

    if (session.relayMap.size < MAX_TRACKED_MESSAGES_PER_SESSION) {
      session.relayMap.set(`${senderId}:${senderMessageId}`, recipientMessageId);
      session.relayMap.set(`${recipientId}:${recipientMessageId}`, senderMessageId);
    }

    if (session.botMessages.length < MAX_TRACKED_MESSAGES_PER_SESSION) {
      session.botMessages.push({
        chatId: recipientId,
        messageId: recipientMessageId,
      });
    }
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
  reportPartner(reporterId: number): ReportResult {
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

    if (reporters.size >= this.reportBanThreshold) {
      this.bannedUntil.set(partnerId, this.now() + this.banDurationMs);
      return {
        recorded: true,
        partnerId,
        partnerBanned: true,
        banDurationMs: this.banDurationMs,
      };
    }

    return {
      recorded: true,
      partnerId,
      partnerBanned: false,
    };
  }

  banUser(userId: number, durationMs = this.banDurationMs): EndResult {
    this.bannedUntil.set(userId, this.now() + durationMs);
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
    this.sessionCounter += 1;
    const session: ActiveSession = {
      id: `s_${this.sessionCounter}`,
      userA,
      userB,
      sharedInterests,
      startedAt: this.now(),
      relayMap: new Map(),
      botMessages: [],
      reportedBy: new Set(),
    };
    this.sessions.set(userA, session);
    this.sessions.set(userB, session);
    return session;
  }

  private findBestCandidate(
    userId: number,
  ): { candidateId: number; sharedInterests: string[] } | undefined {
    const currentTime = this.now();
    const userInterests = this.interests.get(userId);
    const userLast = this.lastPartner.get(userId);

    let bestShared: { candidateId: number; sharedInterests: string[] } | undefined;
    let bestGeneral: { candidateId: number; sharedInterests: string[] } | undefined;
    let bestRepeatShared: { candidateId: number; sharedInterests: string[] } | undefined;
    let bestRepeatGeneral: { candidateId: number; sharedInterests: string[] } | undefined;

    for (const entry of this.queue) {
      const candidateId = entry.userId;
      if (candidateId === userId) continue;

      if (this.getBanRemainingMs(candidateId) > 0) {
        continue;
      }

      const candidateInterests = this.interests.get(candidateId);
      const shared = this.getSharedInterests(userInterests, candidateInterests);
      const isRepeat =
        userLast === candidateId || this.lastPartner.get(candidateId) === userId;

      if (shared.length > 0) {
        if (!isRepeat) {
          if (!bestShared || shared.length > bestShared.sharedInterests.length) {
            bestShared = { candidateId, sharedInterests: shared };
          }
        } else if (
          !bestRepeatShared ||
          shared.length > bestRepeatShared.sharedInterests.length
        ) {
          bestRepeatShared = { candidateId, sharedInterests: shared };
        }
        continue;
      }

      // If either side has interests set, only match generally once they've waited long enough
      // or if neither side has interests.
      const candidateHasInterests = Boolean(candidateInterests && candidateInterests.size > 0);
      const userHasInterests = Boolean(userInterests && userInterests.size > 0);
      const waitedLongEnough = currentTime - entry.joinedAt >= this.interestFallbackMs;

      const eligibleForGeneral =
        (!userHasInterests && !candidateHasInterests) || waitedLongEnough;

      if (eligibleForGeneral) {
        if (!isRepeat && !bestGeneral) {
          bestGeneral = { candidateId, sharedInterests: [] };
        } else if (isRepeat && !bestRepeatGeneral) {
          bestRepeatGeneral = { candidateId, sharedInterests: [] };
        }
      }
    }

    // Prefer non-repeat topic match, then non-repeat general match.
    // Only allow repeat match if nobody else is available (and there are > 2 total? Actually
    // if only 2 users exist and both hit /next, we avoid immediately pairing them unless the
    // caller explicitly wants that—keeping anti-repeat strict here prevents frustrating loops).
    if (bestShared) return bestShared;
    if (bestGeneral) return bestGeneral;
    // Allow fallback match even for repeat only if queue has >= 2 waiting (won't happen in
    // practice since queue self-matches) — so return undefined to prevent instant re-pair.
    void bestRepeatShared;
    void bestRepeatGeneral;
    return undefined;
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
