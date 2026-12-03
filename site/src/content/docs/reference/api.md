---
title: 主なオプションと API
description: createFramework のオプション、define ヘルパー、deployCommands
---

| オプション | 内容 |
| --- | --- |
| `token` | Bot トークン（必須） |
| `intents` | Gateway Intent（値または名前の文字列。未指定は Guilds のみ） |
| `commandsDir` / `eventsDir` / `tasksDir` | モジュールの置き場所（未指定は `<cwd>/commands` 等） |
| `commands` / `events` / `components` / `tasks` | 明示登録（指定した種類はローダーを使わず配列だけを登録する。ローダーの制約を受けない登録方法。詳細は「サブコマンドと autocomplete」ガイドの明示登録の節） |
| `loginTimeoutMs` | ログインのタイムアウト（既定 60,000ms） |
| `messages` | 標準文面の多言語設定（`defaultLocale` とロケール別 `catalogs`） |
| `middleware` | 通常の app レベルミドルウェア（`app.use()` でも追加可）。Autocomplete には適用されません |
| `autocompleteMiddleware` | Autocomplete 専用の app レベルミドルウェア（`app.useAutocomplete()` でも追加可） |
| `globalGuard` | 全コマンド（Autocomplete を含む）／コンポーネント／コンテキストメニューに効く全体ガード（最外層。表示連動には反映されない） |
| `cooldownStore` | クールダウンの記録の保存先（未指定はメモリ管理） |
| `roles` | Bot 全体の役職定義（役職名 → ユーザー ID の一覧。組み込みの `owner` は自動解決） |
| `autoResolveOwner` | `owner` 役職をアプリ所有者から自動解決するか（既定 true） |
| `logger` | ログ出力先（既定は console） |
| `onError` | コマンドエラー時の通知フック |
| `context` | コマンド等と共有するオブジェクト |
| `onStart` / `onStop` | ライフサイクルフック |
| `handleSignals` | SIGTERM / SIGINT で自動終了するか（既定 true） |

## イベント（BotEvent）

| フィールド | 内容 |
| --- | --- |
| `name` | イベント名。省略した場合は親フォルダ名 → ファイル名の順に、discord.js の既知のイベント名と一致するものが推論される |
| `when` | 受信条件（述語）。false の場合はそのリスナーだけがスキップされる |
| `once` | 一度だけ受けるか |
| `execute` | ハンドラ。例外はリスナー単位で隔離され、エラーログに残る |

同じイベント名のファイルを複数置くと、全部が登録されます。

## その他のエクスポート

| 名前 | 内容 |
| --- | --- |
| `createCooldown({ limit, windowSeconds, store })` | ガードの外で使う単体のクールダウン（`tryConsume` / `check` / `reset`） |
| `defineSubcommand` / `defineParentCommand` | フォルダ形式のサブコマンド／親コマンドの定義ヘルパー。フォルダに `_command.ts` を置くとフォルダ自体が1コマンドになり、兄弟ファイルがサブコマンドになる |
| `defineGuard` / `defineMiddleware` / `defineAutocompleteMiddleware` | 共通定義を値として切り出すヘルパー。Autocomplete 専用 Middleware は専用ヘルパーを使う |
| `definePart(value)` | 部品マーカーを付けるヘルパー。マーカー付きモジュールはコマンドローダーが警告なしでスキップするため、部品ファイルを `commands/` 直下に置いて親が import して組み立てられる。マーカーは non-enumerable な `Symbol.for('@qelvorn/draft.part')` で、`isDraftPart` / `PART_MARKER` も export される |
