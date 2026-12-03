import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFramework, deployCommands } from '../../../src/index.js';

const baseDir = path.dirname(fileURLToPath(import.meta.url));

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('[FATAL] DISCORD_TOKEN is not set. Set it in the environment (.env) and restart.');
  process.exit(1);
}

// `npm run deploy` のときはコマンド登録だけを行って終了する
if (process.argv.includes('--deploy')) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  if (!clientId) {
    console.error('[FATAL] DISCORD_CLIENT_ID is not set.');
    process.exit(1);
  }
  const guildId = process.env.DISCORD_GUILD_ID;
  const count = await deployCommands({
    token,
    clientId,
    ...(guildId ? { guildId } : {}),
    commandsDir: path.join(baseDir, 'commands'),
  });
  console.log(`✅ ${count} 件のコマンドを登録しました`);
  process.exit(0);
}

const intents = process.env.DISCORD_INTENTS?.split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = createFramework({
  token,
  ...(intents ? { intents } : {}),
  commandsDir: path.join(baseDir, 'commands'),
  eventsDir: path.join(baseDir, 'events'),
  tasksDir: path.join(baseDir, 'tasks'),
  ...(process.env.LOGIN_TIMEOUT_MS ? { loginTimeoutMs: Number(process.env.LOGIN_TIMEOUT_MS) } : {}),
});

await app.start();
