import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFramework, deployCommands } from '../../../src/index.js';
import { createDb } from './db/index.js';

const baseDir = path.dirname(fileURLToPath(import.meta.url));

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('[FATAL] DISCORD_TOKEN is not set. Set it in the environment (.env) and restart.');
  process.exit(1);
}

// `--deploy` のときはコマンド登録だけを行って終了する（basic-bot と同じ作法）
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

// DB はフレームワークの外で用意し、context で渡す。
// 接続の後始末は onStop に寄せるので、終了処理が1か所に集まる。
const dbFile = process.env.DATABASE_URL ?? path.join(baseDir, '..', 'data', 'app.db');
const handle = await createDb(dbFile);

const intents = process.env.DISCORD_INTENTS?.split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = createFramework({
  token,
  ...(intents ? { intents } : {}),
  commandsDir: path.join(baseDir, 'commands'),
  eventsDir: path.join(baseDir, 'events'),
  tasksDir: path.join(baseDir, 'tasks'),
  context: { db: handle },
  onStart: () => {
    handle.ensureSchema();
    console.log(`[DB] 準備完了: ${dbFile}`);
  },
  onStop: () => {
    handle.close();
    console.log('[DB] 保存して閉じました');
  },
});

await app.start();
