import { createHash, timingSafeEqual } from "node:crypto";
import { createBot } from "./bot.js";
import type { BotConfig } from "./config.js";

function secretsMatch(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

interface DurableStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  setAlarm(time: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}

interface DurableState {
  storage: DurableStorage;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

interface DurableStub { fetch(request: Request): Promise<Response>; }
interface DurableNamespace<T> { idFromName(name: string): unknown; get(id: unknown): DurableStub; }

interface Env {
  BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  ADMIN_IDS?: string;
  SHOW_ADMIN_BADGE?: string;
  ALLOW_MEDIA?: string;
  DELETE_ON_END?: string;
  RATE_LIMIT_MAX?: string;
  RATE_LIMIT_WINDOW_MS?: string;
  REPORT_BAN_THRESHOLD?: string;
  BAN_DURATION_MS?: string;
  MAX_INTERESTS?: string;
  IDLE_TIMEOUT_MINUTES?: string;
  SPAM_SHIELD_MESSAGES?: string;
  MATCHMAKER: DurableNamespace<PigeonFlyCoordinator>;
}

interface StoredMatchmakerState {
  queue: unknown;
  queuedUsers: unknown;
  sessions: unknown;
  interests: unknown;
  lastPartner: unknown;
  rateBuckets: unknown;
  reportersByTarget: unknown;
  bannedUntil: unknown;
  knownUsers?: unknown;
  metrics: unknown;
}

interface StoredCoordinatorState {
  matchmaker: StoredMatchmakerState;
  processedUpdateIds: number[];
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function nonNegativeInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase())
    ? true
    : ["0", "false", "no", "off"].includes(value.trim().toLowerCase())
      ? false
      : fallback;
}

function botConfig(env: Env): BotConfig {
  return {
    botToken: env.BOT_TOKEN,
    adminIds: (env.ADMIN_IDS ?? "")
      .split(",")
      .map((value) => Number.parseInt(value.trim(), 10))
      .filter((value) => Number.isSafeInteger(value) && value > 0),
    showAdminBadge: bool(env.SHOW_ADMIN_BADGE, true),
    allowMedia: bool(env.ALLOW_MEDIA, false),
    deleteOnEnd: bool(env.DELETE_ON_END, true),
    rateLimitMax: positiveInt(env.RATE_LIMIT_MAX, 8),
    rateLimitWindowMs: positiveInt(env.RATE_LIMIT_WINDOW_MS, 10_000),
    reportBanThreshold: positiveInt(env.REPORT_BAN_THRESHOLD, 3),
    banDurationMs: positiveInt(env.BAN_DURATION_MS, 60 * 60 * 1000),
    maxInterests: positiveInt(env.MAX_INTERESTS, 5),
    idleTimeoutMs: nonNegativeInt(env.IDLE_TIMEOUT_MINUTES, 20) * 60_000,
    spamShieldMessages: nonNegativeInt(env.SPAM_SHIELD_MESSAGES, 3),
  };
}

export class PigeonFlyCoordinator {
  private readonly ctx: DurableState;
  private readonly created: ReturnType<typeof createBot>;
  private readonly ready: Promise<void>;
  private readonly processedUpdateIds = new Set<number>();
  private tail: Promise<void> = Promise.resolve();

  constructor(ctx: DurableState, env: Env) {
    this.ctx = ctx;
    this.created = createBot(botConfig(env));
    this.ready = ctx.blockConcurrencyWhile(async () => {
      // Webhook mode does not call bot.start(), so initialize grammY explicitly
      // before handleUpdate() or any Bot API calls that rely on botInfo.
      await this.created.bot.init();
      const saved = await ctx.storage.get<StoredCoordinatorState>("coordinator-state");
      if (saved) {
        // Restore only defined keys so older production snapshots missing newer
        // fields (e.g. knownUsers) migrate cleanly without overwriting defaults.
        const matchmakerState = this.created.matchmaker as unknown as Record<string, unknown>;
        for (const [key, value] of Object.entries(saved.matchmaker)) {
          if (value !== undefined) {
            matchmakerState[key] = value;
          }
        }
        for (const updateId of saved.processedUpdateIds) this.processedUpdateIds.add(updateId);
      } else {
        await this.created.bot.api.setMyCommands([
          { command: "start", description: "Welcome & privacy info" },
          { command: "search", description: "Find a random stranger" },
          { command: "next", description: "Skip to a new stranger" },
          { command: "stop", description: "Leave the chat or cancel search" },
          { command: "icebreaker", description: "Send a conversation starter" },
          { command: "media", description: "Request mutual media unlock" },
          { command: "interests", description: "Set topics to match by interest" },
          { command: "report", description: "Report your current chat partner" },
          { command: "stats", description: "Show live queue and chat counts" },
          { command: "contact", description: "Message the admin/developer" },
          { command: "repo", description: "View source code on GitHub" },
          { command: "help", description: "Show available commands" },
        ]);
      }
    });
  }

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation, operation);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  private snapshot(): StoredMatchmakerState {
    // Matchmaker's private fields are ordinary runtime properties. The snapshot
    // contains IDs, timestamps and moderation metadata only—never message text.
    const state = this.created.matchmaker as unknown as Record<string, unknown>;
    return {
      queue: state.queue,
      queuedUsers: state.queuedUsers,
      sessions: state.sessions,
      interests: state.interests,
      lastPartner: state.lastPartner,
      rateBuckets: state.rateBuckets,
      reportersByTarget: state.reportersByTarget,
      bannedUntil: state.bannedUntil,
      knownUsers: state.knownUsers,
      metrics: state.metrics,
    };
  }

  private async persistAndSchedule(): Promise<void> {
    await this.ctx.storage.put("coordinator-state", {
      matchmaker: this.snapshot(),
      processedUpdateIds: [...this.processedUpdateIds],
    } satisfies StoredCoordinatorState);
    const stats = this.created.matchmaker.getStats();
    if (stats.searching > 0) {
      await this.ctx.storage.setAlarm(Date.now() + 1_000);
    } else if (stats.chatting > 0) {
      await this.ctx.storage.setAlarm(Date.now() + 10_000);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    await this.ready;
    return this.exclusive(async () => {
      let update: unknown;
      try {
        update = await request.json();
      } catch {
        return new Response("Invalid JSON", { status: 400 });
      }
      const updateId = (update as { update_id?: unknown })?.update_id;
      if (typeof updateId === "number" && this.processedUpdateIds.has(updateId)) {
        return new Response("OK");
      }
      try {
        await this.created.bot.handleUpdate(update as Parameters<typeof this.created.bot.handleUpdate>[0]);
        if (typeof updateId === "number" && Number.isSafeInteger(updateId)) {
          this.processedUpdateIds.add(updateId);
          while (this.processedUpdateIds.size > 512) {
            const oldest = this.processedUpdateIds.values().next().value;
            if (oldest === undefined) break;
            this.processedUpdateIds.delete(oldest);
          }
        }
        await this.persistAndSchedule();
        return new Response("OK");
      } catch (error) {
        console.error("Telegram update failed", error instanceof Error ? error.message : "unknown");
        return new Response("Update failed", { status: 500 });
      }
    });
  }

  async alarm(): Promise<void> {
    await this.ready;
    await this.exclusive(async () => {
      await this.created.sweepQueue();
      await this.persistAndSchedule();
    });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "pigeon-fly-bot" });
    }
    if (url.pathname !== "/telegram/webhook") {
      return new Response("Not found", { status: 404 });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    if (!env.BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response("Worker secrets are not configured", { status: 503 });
    }
    if (!secretsMatch(request.headers.get("X-Telegram-Bot-Api-Secret-Token"), env.TELEGRAM_WEBHOOK_SECRET)) {
      return new Response("Unauthorized", { status: 401 });
    }
    const id = env.MATCHMAKER.idFromName("global");
    return env.MATCHMAKER.get(id).fetch(request);
  },
};
