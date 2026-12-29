export interface BotConfig {
  botToken: string;
  adminIds: number[];
  showAdminBadge: boolean;
  allowMedia: boolean;
  deleteOnEnd: boolean;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  reportBanThreshold: number;
  banDurationMs: number;
  maxInterests: number;
  idleTimeoutMs: number;
  spamShieldMessages: number;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(normalized)) return true;
  if (["false", "0", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseAdminIds(value: string | undefined): number[] {
  if (!value) return [];
  const ids = new Set<number>();
  for (const part of value.split(",")) {
    const parsed = Number.parseInt(part.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      ids.add(parsed);
    }
  }
  return Array.from(ids);
}

function parseNonNegativeInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  const botToken = env.BOT_TOKEN?.trim() ?? "";
  const idleMinutes = parseNonNegativeInt(env.IDLE_TIMEOUT_MINUTES, 20);

  return {
    botToken,
    adminIds: parseAdminIds(env.ADMIN_IDS),
    showAdminBadge: parseBool(env.SHOW_ADMIN_BADGE, true),
    allowMedia: parseBool(env.ALLOW_MEDIA, false),
    deleteOnEnd: parseBool(env.DELETE_ON_END, true),
    rateLimitMax: parsePositiveInt(env.RATE_LIMIT_MAX, 8),
    rateLimitWindowMs: parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 10_000),
    reportBanThreshold: parsePositiveInt(env.REPORT_BAN_THRESHOLD, 3),
    banDurationMs: parsePositiveInt(env.BAN_DURATION_MS, 60 * 60 * 1000),
    maxInterests: parsePositiveInt(env.MAX_INTERESTS, 5),
    idleTimeoutMs: idleMinutes * 60_000,
    spamShieldMessages: parseNonNegativeInt(env.SPAM_SHIELD_MESSAGES, 3),
  };
}
