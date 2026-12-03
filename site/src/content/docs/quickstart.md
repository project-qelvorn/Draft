---
title: クイックスタート
description: 導入から /ping が返るまでの最短の導線
---

導入から `/ping` が返るまで、5分を目安にした最短の導線です。

> この内容は `npm create @qelvorn/draft` で生成できます。

### 1. プロジェクトを用意してインストール

前提環境は **Node.js 24.17.0 以上**です。

```bash
mkdir my-bot && cd my-bot
npm init -y
npm pkg set type=module
npm install @qelvorn/draft discord.js
npm install -D tsx typescript @types/node dotenv
npm pkg set scripts.start="tsx src/index.ts" scripts.deploy="tsx src/index.ts --deploy" scripts.dev="tsx watch src/index.ts"
```

`tsconfig.json` も用意します（この設定でないと型チェックが通りません）。

```json
{
  "compilerOptions": {
    "target": "es2022",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "strict": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["src"]
}
```

Discord Developer Portal で Bot を作成し、トークンとアプリケーション ID（CLIENT_ID）を控えておきます。

### 2. フォルダ構成

```
my-bot/
├── .env
└── src/
    ├── index.ts
    ├── commands/
    │   └── utility/
    │       └── ping.ts
    ├── events/
    │   └── ready.ts   （任意。無くても動きます）
    ├── shared/        （共通のガードやミドルウェアの置き場所の目安。任意）
    └── tasks/         （定期処理などのタスクを置く場所。空でも作っておきます）
```

### 3. `.env` を置く

```dotenv
DISCORD_TOKEN=あなたのBotトークン
DISCORD_CLIENT_ID=アプリケーションID
DISCORD_GUILD_ID=開発用サーバーのID（任意。指定すると登録が即時反映されます）
```

### 4. コマンドを置く（`src/commands/utility/ping.ts`）

```ts
import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '@qelvorn/draft';

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Bot の応答速度を確認します'),
  async execute(interaction) {
    await interaction.reply('Pong!');
  },
});
```

ファイル配置がそのまま読み込み対象です。カテゴリ用のサブフォルダは任意で、深さに制限はありません。

イベントも同様に `defineEvent` で定義して `eventsDir` に置きます（任意です。最小構成では `ready.ts` だけあれば十分です）。

```ts
import { Events } from 'discord.js';
import { defineEvent } from '@qelvorn/draft';

export default defineEvent({
  name: Events.ClientReady,
  once: true,
  execute(client) {
    console.log(`ログインしました: ${client.user?.tag}`);
  },
});
```

### 5. 入口を書く（`src/index.ts`）

登録（`--deploy` 時）と起動を1ファイルにまとめた最小形です。

```ts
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
```

### 6. 登録して起動

```bash
npm run deploy  # スラッシュコマンドを Discord に登録
npm start       # 起動
```

開発中は `npm run dev` を使うと、ファイルの変更を検知して自動で再起動します（再ログインに数秒かかります）。

Discord で `/ping` を実行して `Pong!` が返れば完了です。トークンが違うなど起動に失敗した場合は `[FATAL] Startup failed:` と表示されて終了します。もっと大きな構成の例は `examples/basic-bot` を参照してください。
