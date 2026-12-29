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
    { command: "search", description: "Find a random stranger" },
    { command: "next", description: "Skip to a new stranger" },
    { command: "stop", description: "Leave the chat or cancel search" },
    { command: "interests", description: "Set topics to match by interest" },
    { command: "report", description: "Report your current chat partner" },
    { command: "stats", description: "Show live queue and chat counts" },
    { command: "help", description: "Show available commands" },
  ]);

  console.log(
    `TwoGoatsOneChatBot starting (media=${config.allowMedia ? "on" : "off"}, deleteOnEnd=${config.deleteOnEnd ? "on" : "off"})`,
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
