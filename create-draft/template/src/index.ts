import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFramework, deployCommands } from '@qelvorn/draft';

const baseDir = path.dirname(fileURLToPath(import.meta.url));
const token = process.env.DISCORD_TOKEN!;
const commandsDir = path.join(baseDir, 'commands');

if (process.argv.includes('--deploy')) {
  const count = await deployCommands({
    token,
    clientId: process.env.DISCORD_CLIENT_ID!,
    guildId: process.env.DISCORD_GUILD_ID, // 省略時はグローバル登録（反映に時間がかかります）
    commandsDir,
  });
  console.log(`${count} 件のコマンドを登録しました`);
  process.exit(0);
}

const app = createFramework({
  token,
  intents: ['Guilds'],
  commandsDir,
  eventsDir: path.join(baseDir, 'events'),
  tasksDir: path.join(baseDir, 'tasks'),
});

try {
  await app.start();
} catch (err) {
  console.error('[FATAL] Startup failed:', err);
  process.exit(1);
}
