<p align="center">
  <img src="./assets/logo.svg" alt="Draft" width="88" height="88">
</p>

# Draft

> **English summary**: Draft is a lightweight Discord bot framework for TypeScript, built on [discord.js](https://discord.js.org/). Drop files into folders and commands, events, and background tasks are loaded automatically. It provides a middleware pipeline, declarative guards (cooldowns, permissions, bot-wide roles), and multilingual standard messages (English and Japanese built in).
>
> ```bash
> npm install @qelvorn/draft discord.js
> ```
>
> An English quick start is included below; the rest of the documentation is in Japanese. Draft is under development (0.x); the public API may change without notice.

TypeScript 製の軽量な Discord Bot フレームワーク（discord.js ベース）。
ファイルを置くだけでコマンド・イベント・タスクが読み込まれる、薄い設計です。

作者（みらぐ）の個人プロダクトとして、Qelvorn に所属する形で開発しています。

> **注意**: Draft は開発中（0.x）です。公開 API は予告なく変更されることがあります。

## 特徴

- **ファイル配置による自動読み込み**: `commands/<カテゴリ>/*.ts`、`events/*.ts`、`tasks/*.ts` を置くだけで読み込まれます。1つのモジュールが壊れていても全体は落ちません
- **Factory 方式**: `createFramework(options)` で生成し、`app.start()` / `app.stop()` で起動・終了を制御します。フレームワークは勝手に `process.exit` しません（シグナル応答時のみ例外）
- **組み込みディスパッチャ**: コマンドの実行とエラー応答はフレームワークが担います。エラー時に無言になりません
- **コマンド登録ヘルパー**: `deployCommands()` でスラッシュコマンドを一括登録できます
- **ライフサイクルフック**: `onStart` / `onStop` に DB の接続・切断などをぶら下げられます（DB 自体は提供しません）
- **ミドルウェア**: 通常コマンド用と Autocomplete 用に専用パイプラインを用意。App／フォルダ／コマンド単位で共通処理を差し込めます。Guard の後に認可済みの処理を実行します
- **宣言的ガード**: `cooldown`、`permissions`、`guildOnly`、`roles`、`guildRoles`、`allowedUsers` をコマンド定義に書くだけで効きます
- **コンポーネント**: ボタン・セレクトメニュー・モーダルを `components/` に置くと、customId（完全一致／前方一致）で振り分けられます。ガードも効きます
- **サブコマンドと autocomplete**: `subcommands` で振り分け、サブコマンド専用 Guard／Autocomplete Middleware に対応。候補取得にも通常の Guard を適用します。コンテキストメニューコマンドも置けます
- **多言語の標準文面**: エラーやガードの応答は英語・日本語のカタログを内蔵し、実行者のロケールで返ります。上書きや他言語の追加もできます
- **差し替え可能なロガー**: `logger` オプションで出力先を差し替えられます（既定は console）

## クイックスタート

導入から `/ping` が返るまで、5分を目安にした最短の導線です。

> このクイックスタート一式は、生成器（`@qelvorn/create-draft`、`npm create @qelvorn/draft`）でも生成できます（リポジトリの `create-draft/`）。リポジトリ内では `examples/basic-bot` が同じ構成でそのまま試せます（「サンプル」参照）。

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

## Quick Start (English)

The shortest path from installation to a working `/ping`, about five minutes.

> Draft is not published on npm yet (0.1.0, in development). Until it is, `examples/basic-bot` in this repository has the same structure and can be tried as-is (see "Examples"). A scaffolder (`@qelvorn/create-draft`, so `npm create @qelvorn/draft` will generate this quick start) is also in preparation and will be released together with the framework.

### 1. Create the project and install

Requires **Node.js 24.17.0 or later**.

```bash
mkdir my-bot && cd my-bot
npm init -y
npm pkg set type=module
npm install @qelvorn/draft discord.js
npm install -D tsx typescript @types/node dotenv
npm pkg set scripts.start="tsx src/index.ts" scripts.deploy="tsx src/index.ts --deploy" scripts.dev="tsx watch src/index.ts"
```

You also need a `tsconfig.json` (type checking will not pass without these settings):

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

Create a bot in the Discord Developer Portal and note its token and application ID (CLIENT_ID).

### 2. Layout

```
my-bot/
├── .env
└── src/
    ├── index.ts
    ├── commands/
    │   └── utility/
    │       └── ping.ts
    ├── events/
    │   └── ready.ts   (optional; works without it)
    ├── shared/        (a suggested home for shared guards/middleware; optional)
    └── tasks/         (for background tasks; created even when empty)
```

### 3. Add `.env`

```dotenv
DISCORD_TOKEN=your bot token
DISCORD_CLIENT_ID=your application ID
DISCORD_GUILD_ID=development server ID (optional; makes registration apply instantly)
```

### 4. Add a command (`src/commands/utility/ping.ts`)

```ts
import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '@qelvorn/draft';

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Check the bot latency'),
  async execute(interaction) {
    await interaction.reply('Pong!');
  },
});
```

File placement is all there is to loading. Category subfolders are optional and may nest to any depth.

Events work the same way with `defineEvent`, placed in the events directory (optional; `ready.ts` alone is enough for a minimal bot):

```ts
import { Events } from 'discord.js';
import { defineEvent } from '@qelvorn/draft';

export default defineEvent({
  name: Events.ClientReady,
  once: true,
  execute(client) {
    console.log(`Logged in as ${client.user?.tag}`);
  },
});
```

### 5. Write the entry point (`src/index.ts`)

Registration (with `--deploy`) and startup in a single minimal file:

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
    guildId: process.env.DISCORD_GUILD_ID, // omit for global registration (takes time to propagate)
    commandsDir,
  });
  console.log(`Registered ${count} commands`);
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

### 6. Register and start

```bash
npm run deploy  # register the slash commands with Discord
npm start       # start the bot
```

During development, `npm run dev` watches your files and restarts automatically (re-login takes a few seconds).

Run `/ping` in Discord; if it replies `Pong!`, you are done. If startup fails (for example, a wrong token), the process prints `[FATAL] Startup failed:` and exits. For a larger layout, see `examples/basic-bot`.

## ミドルウェアとコンテキスト

```ts
const app = createFramework({
  token,
  middleware: [
    async (ctx, next) => {
      console.log(`[cmd] ${ctx.commandName} by ${ctx.interaction.user.id}`);
      await next();
    },
  ],
});
```

`execute` の第2引数 `ctx` には、interaction、client、共有 `context`、実行専用の `state`、解決済み `locale`、標準文面を引く `t()` が入ります。

フォルダ単位のミドルウェアも使えます。フォルダに `_middleware.ts`（関数、または関数の配列を default export）を置くと、配下の全コマンドに共通処理がかかります（`commands/` 直下に置けばツリー全体が対象）。サブフォルダへ継承され、実行順序は app → 組み込みガード → フォルダ（外側から順）→ コマンド個別 → 本体 です。読み込めない場合は、ガードと同じく配下のコマンド自体を読み込みません（fail-closed）。

```ts
// commands/admin/_middleware.ts
import { defineMiddleware } from '@qelvorn/draft';

export default defineMiddleware(async (ctx, next) => {
  console.log(`[admin] ${ctx.commandName}`);
  await next();
});
```

## Autocomplete の Middleware と Guard

Autocomplete は通常のコマンドと同じ宣言的 Guard を通過します。Interaction の応答仕様が異なるため、Middleware は専用型を使います。

実行順序は **App Autocomplete Middleware → global / folder / command / subcommand Guard → folder Autocomplete Middleware → command autocompleteUse → subcommand autocompleteUse → autocomplete handler** です。

```ts
import { createFramework, defineAutocompleteMiddleware } from '@qelvorn/draft';

const app = createFramework({
  token,
  autocompleteMiddleware: [
    defineAutocompleteMiddleware(async (ctx, next) => {
      ctx.state.startedAt = Date.now();
      await next();
    }),
  ],
});

// 後から追加する場合
app.useAutocomplete(async (ctx, next) => {
  // ctx.interaction は AutocompleteInteraction
  await next();
});
```

コマンドには `autocompleteUse` を指定できます。`guildOnly`、`permissions`、`roles`、`guildRoles`、`allowedUsers`、`authorize`、`anyOf` など、通常の `GuardSpec` がそのまま適用されます。

```ts
export default defineCommand({
  data,
  guildOnly: true,
  authorize: async ({ guildId, user }) =>
    db.canUsePrivateSearch(guildId, user.id),
  autocompleteUse: [
    async (ctx, next) => {
      ctx.state.queryStartedAt = Date.now();
      await next();
    },
  ],
  async autocomplete(interaction) {
    await interaction.respond(/* choices */);
  },
});
```

フォルダ単位では `_autocomplete.ts`（関数、または関数配列を default export）を置けます。外側のフォルダから順に実行されます。読み込み失敗・形式不正の場合、そのフォルダ配下のコマンドは fail-closed で読み込まれません。サブコマンドモジュールにも `autocompleteUse` を指定できます。

Autocomplete は入力のたびに呼び出されるため、通常の `cooldown` は評価しません。負荷制御が必要な場合は、Autocomplete Middleware 内で短時間キャッシュや専用のレート制御を実装してください。Guard が拒否した場合、または Middleware が `next()` を呼ばずに終了した場合、Draft は未応答の Interaction に空の候補を返します。Middleware やハンドラが既に応答していれば、二重応答は行いません。

## 宣言的ガード

| フィールド | 効果 |
| --- | --- |
| `cooldown: 30` | ユーザーごとに30秒のクールダウン（メモリ管理） |
| `cooldown: { limit: 3, windowSeconds: 60, scope: 'guild' }` | 60秒の窓に3回まで。scope は `user`（既定・全サーバー横断）/ `guildUser`（サーバーごとにそのユーザー）/ `guild`（サーバー全体で共有）/ `global`（Bot 全体で共有） |
| `cooldown: [{ limit: 1, windowSeconds: 10 }, { limit: 100, windowSeconds: 86400 }]` | 配列で複数の上限を同時に課せる（すべて満たす必要があり、それぞれ独立に数える） |
| `permissions: ['ManageMessages']` | 権限を持つメンバーだけ実行可（PermissionFlagsBits のキー名か値）。表示にも連動します（下記） |
| `guildOnly: true` | DM では実行不可 |
| `roles: ['admin']` | 指定した Bot 役職のいずれかを持つユーザーだけ実行可 |
| `guildRoles: ['ロールID']` | そのサーバーで指定した Discord ロールのいずれかを持つメンバーだけ実行可（DM では実行不可） |
| `guildRolesOrAbove: ['ロールID']` | そのサーバーで指定したロール**以上**の順位のロールを持つメンバーだけ実行可（DM では実行不可） |
| `allowedUsers: ['ユーザーID']` | 指定したユーザーだけ実行可 |
| `authorize: async ({ guildId, user }) => db.isAllowed(guildId, user.id)` | 認可の述語。false を返すと実行を拒否する（DB の認可表など任意の判定に使う） |

各フィールドは独立した判定軸で、複数書いた場合はすべて満たす必要があります（リスト内はいずれか1つで可）。`guildRoles` のロール ID はサーバーごとに異なるため、そのロールが存在するサーバーでだけ意味を持ちます。

`guildRoles` / `guildRolesOrAbove` / `allowedUsers` には、配列の代わりに「ID の一覧を返す関数（解決関数）」も書けます。実行のたびに呼ばれるので、DB から引く・サーバーごとに違う一覧を返す、といった動的な指定ができます（非同期関数でも構いません。例外を投げると、その実行はエラーとして扱われます）。解決関数と `authorize` へは、実行者・サーバーに加えて、そのサーバーで実行者が持っているロール ID の一覧（`roleIds`）も渡ります。`cooldown` にも同じ形式の解決関数が書け、その実行に適用する上限（数値・詳細指定・その配列、または無効化する場合は `undefined`）を返せます。

クールダウンの記録は既定ではメモリ管理です（再起動でリセット）。`createFramework` の `cooldownStore` に `CooldownStore`（`get` / `set`）の実装を渡すと、DB などへ記録を残して再起動をまたいだ保持や複数プロセスでの共有ができます。

```ts
{
  // サーバーごとに許可ユーザーを DB から引く
  allowedUsers: async ({ guildId }) => db.getAllowedUsers(guildId),
}
```

全コマンド共通のガードは、`createFramework` の `globalGuard` に書けます（最外層として効きます。表示連動には反映されません）。

```ts
const app = createFramework({
  token,
  globalGuard: { guildOnly: true }, // Bot 全体をサーバー内専用にする
});
```

拒否時は標準文面が ephemeral で返り、本体は実行されません。

### 条件の OR（`anyOf`）

通常、複数のフィールドは「すべて満たす」（AND）ですが、`anyOf` に条件の組を並べると「いずれか1つの組をすべて満たせばよい」（OR）になります。

```ts
export default defineCommand({
  data: /* ... */,
  // Bot 役職 admin を持つか、ManageMessages 権限を持つか、どちらかで実行できる
  anyOf: [
    { roles: ['admin'] },
    { permissions: ['ManageMessages'] },
  ],
});
```

- `anyOf` と自身の他のフィールド（`guildOnly` 等）は AND で組み合わさります。組の中にさらに `anyOf` を書くこともできます
- どの組も満たさなかった場合は、**最初の組**の拒否理由が表示されます
- `anyOf` を使うコマンドは、`permissions` の表示連動の対象外です（OR 条件は「全員に必要な権限」の形にできないため）

### フォルダ単位のガード（`_guard.ts`）

コマンドフォルダに `_guard.ts` を置くと、そのフォルダ（とサブフォルダ）の全コマンドに追加のガードがかかります。`commands/` 直下に置けば、ツリー全体が対象になります。

```ts
// commands/admin/_guard.ts
import { defineGuard } from '@qelvorn/draft';

export default defineGuard({
  roles: ['admin'],
});
```

- フォルダのガードとコマンド自身のガードは**混ざらず、両方通らないと実行できません**。例えばフォルダが `roles: ['admin']`、コマンドが `roles: ['mod']` なら、admin かつ mod の人だけが実行できます
- サブフォルダにも継承され、外側から内側へ順に判定されます。`_guard.ts` に書けるのはガードのフィールドだけです
- `permissions` の表示連動には、フォルダ分とコマンド分を合わせた権限が使われます
- `_guard.ts` が読み込めない・形式が不正な場合は、制限が黙って外れるのを防ぐため、そのフォルダのコマンド自体を読み込みません（エラーログが出ます）

### 共通のガード／ミドルウェア（`shared/`）

`defineGuard` や `defineMiddleware` が返すのは値なので、共通定義を1ファイルに切り出して、どのフォルダのコマンドからでも import して使えます。テンプレートとサンプルには目安として `src/shared/` が用意されていますが、置き場所は任意です（フォルダの仕組みとは独立しています）。

```ts
// shared/guards.ts
export const adminOnly = defineGuard({ roles: ['admin'] });

// commands/a/b/reset.ts でも commands/c/purge.ts でも
export default defineCommand({
  data,
  ...adminOnly,   // ガードは展開して取り込む
  use: [logMw],   // ミドルウェアはそのまま渡す
  execute,
});
```

### permissions の表示連動

`permissions` を書いたコマンドは、読み込み時に Discord の `default_member_permissions` へ自動で連動し、**権限を持たないメンバーにはコマンド自体が表示されなくなります**（登録経路は問いません）。例外は次のとおりです。

- `visibleToAll: true` を付けると連動しません。全員に表示され、実行だけガードで弾きます
- builder に `setDefaultMemberPermissions()` で直接値を設定した場合は、そちらが優先されます
- 不明な権限名がある場合は連動をスキップします（実行時ガードが全員拒否するので安全は保たれます）

連動したコマンドは DM でも表示されなくなります。DM で使わせたい場合は `visibleToAll: true` と `allowInDm: true` を併用してください（`allowInDm` は DM での権限チェックを素通しします。`guildOnly: true` がある場合はそちらが優先されます）。`allowInDm` だけを指定すると連動に負けて効かないため、その場合は読み込み時に警告ログが出ます（自動で `visibleToAll` が付くことはありません）。

### ガードの外で使うクールダウン（`createCooldown`）

イベントの自動応答の暴走防止など、ガードの仕組みの外で数えたい場合は、単体のクールダウン部品が使えます。数え方はガードのクールダウンと同じスライディングウィンドウ方式で、`store` に `CooldownStore` を渡せば記録を共有・永続化できます。

```ts
import { createCooldown } from '@qelvorn/draft';

const replyCooldown = createCooldown({ limit: 1, windowSeconds: 60 });

// イベントハンドラの中などで
if (await replyCooldown.tryConsume(message.author.id)) {
  await message.reply('...');
}
```

## Bot 役職（roles）

サーバーの権限（`permissions`）とは別軸の、Bot 固有の役職です。役職は `createFramework` の `roles` で「役職名 → ユーザー ID の一覧」として定義します。

```ts
const app = createFramework({
  token,
  roles: {
    admin: ['111111111111111111', '222222222222222222'],
  },
});
```

- 組み込み役職 **`owner`** は、アプリケーション所有者（Bot のメタデータ）からログイン後に自動解決されるため、定義は不要です。チーム所有の Bot ではチームのオーナーとメンバー全員が含まれます。`roles` に `owner` を書いた場合は、自動解決分への追加になります
- 運用上のオーナーとアプリ所有者を分けたい場合は `autoResolveOwner: false` を指定してください。その場合 `owner` は `roles` で定義した一覧そのものになります
- コマンド側は `roles: ['owner', 'admin']` のように書き、**いずれか1つ**を持っていれば実行できます
- 役職に上下関係がある場合は `roleHierarchy`（上位から順に並べた役職名）を定義すると、下位の役職を要求するコマンドを上位の役職でも実行できるようになります。`owner` は階層に書かなくても常に最上位です。階層に無い役職は完全一致でのみ判定します

```ts
const app = createFramework({
  token,
  roles: { admin: ['…'], mod: ['…'] },
  roleHierarchy: ['admin', 'mod'], // roles: ['mod'] のコマンドを admin も実行できる
});
```

- 定義されていない役職名をコマンドに書くと、エラーログを出して全員を拒否します（安全側）
- サーバーオーナー（`guild.ownerId`）やサーバー管理者（Administrator 権限）は役職とは別物です。管理者は `permissions: ['Administrator']` で判定してください

## 標準文面の多言語対応

```ts
createFramework({
  token,
  messages: {
    defaultLocale: 'ja',
    catalogs: { fr: { guildOnly: '…' } }, // 他言語の追加や上書き
  },
});
```

対象はフレームワークの標準文面（コマンドエラー、クールダウン、権限不足、サーバー限定、役職不足）だけです。自分のコマンド文面の翻訳は利用者側のコードで扱います。

## イベント

`events/` フォルダにモジュールを置くと、Discord のイベント（`messageCreate`、`guildMemberAdd` など）を受けられます。同じイベント名のファイルを複数置けば、全部が登録されて全部が呼ばれます。1ファイルに1つの動作を分けて書くのが基本形です。

```ts
import { defineEvent } from '@qelvorn/draft';

export default defineEvent({
  name: 'messageCreate',
  // 受信条件。false ならこのリスナーだけが黙ってスキップされる
  when: (message) => !message.author.bot && message.content.includes('おはよう'),
  async execute(message) {
    await message.reply('おはようございます！');
  },
});
```

- `when` は条件分岐のための述語です。条件ごとにファイルを分ければ、ハンドラの中に分岐を並べる必要がなくなります。`when` が例外を投げた場合はエラーログを残し、実行しない側に倒れます
- `name` は省略できます。省略した場合は、親フォルダ名 → ファイル名の順に、discord.js の既知のイベント名と一致するものが推論されます（例: `events/messageCreate.ts`、`events/messageCreate/audit.ts`）。一致しない名前は整理用の名前として扱われ、推論されません。どちらでも特定できないモジュールは読み込まれません
- イベントの処理で例外が出ても、他のリスナーや Bot 全体には伝播しません（エラーログに残ります）

## コンポーネント（ボタン・セレクト・モーダル）

`components/` フォルダにモジュールを置くと、customId で振り分けられます。`customId`（完全一致）か `customIdPrefix`（前方一致）のどちらか一方を指定します。どちらも省略した場合は、ファイル名が customId（完全一致）として使われます。両方に一致するものがある場合は完全一致が優先され、前方一致では長い接頭辞が優先されます。Draft に登録のない customId は無視されるため、利用者側のリスナーと共存できます。

```ts
import { defineComponent } from '@qelvorn/draft';

export default defineComponent({
  customIdPrefix: 'ticket:close:',
  roles: ['admin'],
  async execute(interaction, ctx) {
    // ctx.customId に押されたボタンの customId がそのまま入る
    await interaction.reply('チケットを閉じました');
  },
});
```

ガードのフィールド（`roles`、`permissions`、`cooldown` など）もそのまま書けます（そのコンポーネント専用の層として判定されます）。コンポーネント専用のミドルウェアは `use` に書きます。app レベルのミドルウェアはコンポーネントには通りません。

入口で `componentsDir` を渡してください（未指定の場合は `<cwd>/components` が使われますが、存在しなくても警告は出ません）。

## サブコマンドと autocomplete

`subcommands` を指定すると、実行されたサブコマンドに応じてハンドラが振り分けられます。キーはサブコマンド名で、グループ配下は `グループ名.サブコマンド名` と書きます。コマンド共通のガードとミドルウェアを通った後に振り分けられ、オブジェクト形式で書いたサブコマンドのガードは追加の層として判定されます。

```ts
export default defineCommand({
  data: builder, // addSubcommand で create / close を定義しておく
  subcommands: {
    create: async (interaction) => {
      /* ... */
    },
    close: {
      roles: ['admin'],
      execute: async (interaction) => {
        /* ... */
      },
    },
  },
});
```

サブコマンドが多いコマンドは、フォルダ形式でも書けます。フォルダに `_command.ts`（親の定義）を置くとそのフォルダ自体が1コマンドになり、兄弟ファイルがそれぞれサブコマンドになります（`defineParentCommand` / `defineSubcommand`）。サブコマンド名の正は各ファイルの builder です。サブコマンドファイルに書いた `autocomplete` は親へ合成されます。親に execute とサブコマンドが両方ある場合は読み込まれません（Discord では親コマンド自体は実行できないため）。サブコマンドファイルが無い `_command.ts` は、execute を持つ通常のコマンドとして読み込まれます。

### ローダーのままファイル分割する（部品の自動認識と `definePart`）

フォルダ形式にしたくない場合は、ローダーを使ったまま、親と部品を `commands/` の直下に平たく並べることもできます。

- `data` が `SlashCommandSubcommandBuilder` のモジュール（`defineSubcommand` 形式）は、ローダーが「部品」として自動認識します。単体コマンドとして登録されず、警告も出ません。親コマンドが import して `addSubcommand` と `subcommands` レコードで組み立てます
- builder を持たない `SubcommandSpec` だけの部品には、合図がありません。そのままだと壊れたコマンドと区別できないため警告対象になりますが、`definePart` で包むと部品マーカーが付き、同じく警告なしでスキップされます

```ts
// commands/admin-spec.ts（部品：親が import して組み立てる）
import { definePart } from '@qelvorn/draft';

export default definePart({
  roles: ['admin'],
  execute: async (interaction) => {
    /* ... */
  },
});
```

部品マーカーは外部から見えない形（non-enumerable な Symbol）で付くため、部品を `subcommands` レコードへそのまま入れても実行時の動作に影響しません。マーカーの無い不完全なモジュールは、従来どおり警告が出ます。

`autocomplete` フィールドには、入力候補のハンドラを書けます。ハンドラは Autocomplete 専用のパイプライン（app の AutocompleteMiddleware → ガード → フォルダの `_autocomplete.ts` → コマンド／サブコマンドの `autocompleteUse`）を通った後に呼ばれます。ガードではクールダウンは評価されず、拒否された場合は空の候補で応答します。コマンドに `autocompleteGuard: false` を付けると、そのコマンドでは全体ガードを含むガード評価を丸ごと省略できます（重い解決関数を付けていて応答速度を優先したい場合）。例外が出た場合もログに残し、空の候補で応答します。

コンテキストメニューコマンド（ユーザー／メッセージを右クリックして実行）も、`commands/` に `ContextMenuCommandBuilder` を `data` に持つモジュールを置くだけで使えます（`defineContextMenuCommand`）。ガードは効きますが、ミドルウェアは通りません。

## タスク（定期処理・バックグラウンド処理）

`tasks/` に置いたモジュールは、起動時に一度だけ呼ばれます（引数は client）。定期投稿や日次リセットのような「Bot と一緒に常駐する処理」の置き場所です。

Draft はスケジューラを内蔵していません。「毎日9時に実行」のような時刻の管理はモジュールの側の担当で、`setInterval` や node-cron のようなライブラリを中で使います。Draft が受け持つのは接続点だけです（DB を持たず context で渡すのと同じ考え方）。

```ts
import { defineTask } from '@qelvorn/draft';

export default defineTask((client) => {
  // 起動時に一度だけ実行される
  const timer = setInterval(() => {
    // 繰り返し実行したい処理
  }, 60_000);

  // 関数を返すと停止処理として登録され、app.stop() のときに呼ばれる
  return () => clearInterval(timer);
});
```

呼ばれる時点では Discord へのログイン直前のため、その場でサーバーを触るのではなく、タイマーが発火する頃にはログインが済んでいる前提で書いてください。初期化で例外が出たモジュールはエラーログを残して飛ばされ、Bot 全体は起動を続けます。

## 明示登録（上級編）

フォルダに置くローダーが既定であり推奨です。ここで説明するのはローダーの代替ではなく、**ローダーの制約（固定ディレクトリ、全ファイルの走査、フォルダ由来の付加情報や名前推論の規則）を受けずに登録する方法**です。制約が邪魔になる場合の抜け道として使ってください。

`createFramework` に `commands` / `events` / `components` / `tasks` の配列を渡すと、指定した種類については Dir ローダーを使わず、その配列だけが登録されます（種類ごとの置き換えで、ローダーと合算はしません。空配列なら0件です）。未指定の種類は従来どおりローダーで読み込まれます。

```ts
import ping from './modules/ping.js';
import ready from './modules/ready.js';

const app = createFramework({
  token: process.env.DISCORD_TOKEN!,
  commands: [ping],
  events: [ready],
});
```

- 明示登録ではフォルダ由来のもの（フォルダガード／フォルダミドルウェア、イベント名や customId の推論、フォルダ形式サブコマンドの組み立て）は効きません。必要なものは各モジュールの中身に書いてください（サブコマンドはレコード形式＋ import による組み立て）
- 推論なしでは成立しないモジュール（`name` の無いイベント、`customId` / `customIdPrefix` の無いコンポーネント）は、警告を出してスキップします
- 重複検知と permissions の表示連動は、ローダー経路と同じ処理で適用されます
- `deployCommands` にも同じ `commands` 配列を渡せます。同じ配列を使えば、起動時とデプロイ時でコマンド一覧がズレません

## 主なオプション（createFramework）

| オプション | 内容 |
| --- | --- |
| `token` | Bot トークン（必須） |
| `intents` | Gateway Intent（値または名前の文字列。未指定は Guilds のみ） |
| `commandsDir` / `eventsDir` / `tasksDir` / `componentsDir` | モジュールの置き場所（未指定は `<cwd>/commands` 等） |
| `commands` / `events` / `components` / `tasks` | 明示登録（指定した種類はローダーを使わず配列だけを登録。詳細は「明示登録（上級編）」） |
| `loginTimeoutMs` | ログインのタイムアウト（既定 60,000ms） |
| `messages` | 標準文面の多言語設定（`defaultLocale` とロケール別 `catalogs`） |
| `middleware` | app レベルのミドルウェア（`app.use()` でも追加可） |
| `globalGuard` | 全コマンド／コンポーネント／コンテキストメニューに効く全体ガード（最外層。表示連動には反映されない） |
| `cooldownStore` | クールダウンの記録の保存先（未指定はメモリ管理） |
| `roles` | Bot 全体の役職定義（役職名 → ユーザー ID の一覧。組み込みの `owner` は自動解決） |
| `autoResolveOwner` | `owner` 役職をアプリ所有者から自動解決するか（既定 true） |
| `logger` | ログ出力先（既定は console） |
| `onError` | コマンドエラー時の通知フック |
| `context` | コマンド等と共有するオブジェクト |
| `onStart` / `onStop` | ライフサイクルフック |
| `handleSignals` | SIGTERM / SIGINT で自動終了するか（既定 true） |

## サンプル

`examples/basic-bot` に最小の Bot があります。このリポジトリでは次のコマンドで試せます（`.env` に `DISCORD_TOKEN` 等を設定してください）。

```bash
npm run dev     # サンプル Bot の起動（watch）
npm run deploy  # サンプル Bot のコマンド登録
```

DB を使う場合は `examples/with-drizzle` がレシピです。Draft は DB を提供しない代わりに、Drizzle の接続を `context` で渡し、後始末を `onStop` に寄せる組み合わせ方を示しています。

## 開発

```bash
npm run build       # tsc で dist/ へビルド（型定義付き）
npm run type-check  # 型チェック
npm run lint        # ESLint
npm test            # node:test によるテスト
```

## ライセンス

Apache License 2.0（詳細は [LICENSE](./LICENSE) を参照）

---

Draft は Discord Inc. と提携しておらず、同社による承認を受けたものではありません。
"Discord" は Discord Inc. の商標です。
