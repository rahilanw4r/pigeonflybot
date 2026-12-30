import "dotenv/config";
import { createBot } from "./bot.js";
import { loadConfig } from "./config.js";

async function main(): Promise<void> {
  const config = loadConfig();

  if (!config.botToken) {
    console.error(
      "Missing BOT_TOKEN. Copy .env.example to .env and add your token from @BotFather.",
    );
    process.exit(1);
  }

  const { bot, sweepQueue } = createBot(config);
  const sweepTimer = setInterval(() => {
    sweepQueue().catch((err) =>
      console.error("Queue sweep failed:", err instanceof Error ? err.message : err),
    );
  }, 2_000);

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down...`);
    clearInterval(sweepTimer);
    await bot.stop();
    process.exit(0);
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await bot.api.setMyCommands([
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

  console.log(
    `PigeonFly starting (media=${config.allowMedia ? "on" : "mutual"}, deleteOnEnd=${config.deleteOnEnd ? "on" : "off"}, adminBadge=${config.showAdminBadge ? "on" : "off"}, spamShield=${config.spamShieldMessages}, idleTimeoutMin=${Math.round(config.idleTimeoutMs / 60_000)})`,
  );

  await bot.start({
    onStart: (botInfo) => {
      console.log(`Running as @${botInfo.username}`);
    },
  });
}

main().catch((err) => {
  console.error("Fatal error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
