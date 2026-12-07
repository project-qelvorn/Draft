# Changelog

このプロジェクトの変更履歴を記録します。

形式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/) に従い、バージョニングは [Semantic Versioning](https://semver.org/lang/ja/) に従います。

## [Unreleased]

## [0.1.1] - 2026-12-07

### Added

- 宣言的ガードに `dmOnly` を追加（`guildOnly` の対。true の場合、サーバー内では実行できず DM 専用になる）。標準文面にも `dmOnly` キー（en / ja）を追加

## [0.1.0] - 2026-12-03

既存のテンプレート構成から、npm 配布可能な単一パッケージ `@qelvorn/draft` へ再編した最初のリリース。

### Added

- `createFramework()` / `DraftApp`：Factory 方式によるアプリケーション生成、`start()` / `stop()`、ライフサイクルフック、SIGTERM / SIGINT による自動終了
- `defineCommand()` / `defineEvent()` / `defineTask()`：型付きモジュール定義ヘルパー
- `deployCommands()`：スラッシュコマンドの一括登録
- ファイル配置ローダー：commands / events / tasks の再帰走査、モジュール単位の障害隔離
- 明示登録：`commands` / `events` / `components` / `tasks` 配列による登録
- コマンド、イベント、コンポーネント、タスクの各種ローダー機能
- サブコマンド部品の自動認識（`defineSubcommand` 形式のファイルを部品として扱い、単体では登録しない）
- イベントの受信条件 `when` とリスナー単位の例外隔離
- イベント名の推論とコンポーネントの `customId` 推論
- サブコマンドとサブコマンドグループ、およびフォルダ形式による定義
- Autocomplete 専用パイプラインとガード・ミドルウェア
- `autocompleteGuard: false` による、コマンド単位での autocomplete のガード評価の無効化
- コンポーネント（ボタン・セレクトメニュー・モーダル）のディスパッチ
- ミドルウェアパイプラインとフォルダ単位の `_middleware.ts`
- 宣言的ガードとフォルダ単位の `_guard.ts`
- 全体ガード `globalGuard`
- Bot 全体の役職 `roles` と組み込み役職 `owner`
- `roleHierarchy` による Bot 役職の階層
- `guildRoles` / `guildRolesOrAbove` / `allowedUsers` によるアクセス制御
- 任意の認可判定を行う `authorize` と条件の OR を実現する `anyOf`
- クールダウン機能：複数の制限、スコープ指定、動的な解決関数、`CooldownStore` による保存先の差し替え
- 単体のクールダウン部品 `createCooldown`
- `defineGuard()` / `defineMiddleware()` / `defineAutocompleteMiddleware()` / `definePart()` などの定義ヘルパー
- 標準文面の多言語カタログ：英語・日本語を内蔵し、上書きと他言語の追加に対応
- Logger interface：`info` / `warn` / `error` のみ、既定は console、差し替え可能
- `onError` フックによるコマンドエラー通知
- `examples/basic-bot` と `examples/with-drizzle`
- `@qelvorn/create-draft` によるプロジェクト生成とクイックスタート
- npm workspaces の導入
- README の英語版クイックスタートと英語要約
- ロゴマーク `assets/logo.svg`
- 共通定義の配置先 `src/shared/` のサンプル

### Changed

- アプリケーションとフレームワークを分離し、グローバルな Client 生成を廃止
- 設定は options を主とし、環境変数は補助的に扱う構成へ変更
- 定期実行モジュールの名称を cron から task へ変更
  - `cronsDir` → `tasksDir`
  - `defineCron()` → `defineTask()`
  - `CronModule` → `TaskModule`
  - `cron/` → `tasks/`
- 必要 Node.js バージョンを 24.17.0 以上に変更
- ライセンスを MIT から Apache License 2.0 に変更
- `ownerOnly` / `ownerIds` を廃止し、`roles` と組み込み役職 `owner` に統一
- `cooldown` を拡張し、数値・オブジェクト・配列・解決関数による指定に対応
- `permissions` を Discord の `default_member_permissions` と連動
- サンプル Bot を本体から `examples/basic-bot` へ移設
- タスクの停止処理を共通化し、起動失敗時にも適切に実行されるよう修正
- README とクイックスタートの構成・説明を更新

### Removed

- `ownerOnly` / `ownerIds`（`roles` 方式への移行）

### Fixed

- ログイン失敗時に起動済みタスクが停止されない問題
- `tasksDir` 未指定時に存在しないディレクトリへの警告が出る問題
- autocomplete のガード拒否時に候補が返されないケースへの対応
- その他、ローダーやイベント処理に関する不具合の修正