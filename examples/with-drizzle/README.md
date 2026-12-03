# examples/with-drizzle

Draft に Drizzle ORM を組み合わせるレシピです。

**Draft は DB を提供しません。** その代わり、DB の接続を「フレームワークの外で作って `context` で渡し、後始末を `onStop` に寄せる」形が標準の組み合わせ方になります。このサンプルはその型を示すためのものです。

ドライバ構成（drizzle-orm + sql.js、SQLite）は、実プロジェクト CSA-Raba で使われているものを踏襲しています。

## 何をしているか

| 場所 | 役割 |
| --- | --- |
| `src/db/schema.ts` | Drizzle のテーブル定義（サンプルは `counters` のみ） |
| `src/db/index.ts` | 接続の生成（`createDb`）、保存（`save`）、終了（`close`）を1つのハンドルにまとめる |
| `src/index.ts` | ハンドルを `context: { db: handle }` で渡し、`onStart` でテーブル準備、`onStop` で保存して閉じる |
| `src/commands/utility/count.ts` | `ctx.context` からハンドルを取り出し、実行回数を DB に記録する `/count` |

## sql.js 特有の注意

sql.js は SQLite を WASM で動かすため、DB はメモリ上にあります。ファイルへ残すには `sqlite.export()` の書き出しが必要です。このサンプルでは書き込みのたびに `save()` を呼び、終了時にも `onStop` 経由で `close()`（保存＋クローズ）します。

better-sqlite3 等のファイル直結ドライバに替える場合、`save()` は不要になり、`close()` は接続を閉じるだけになります。ハンドルの形（`{ db, close }` を context で渡す）はそのまま使えます。

## 動かし方

依存パッケージ（自分のプロジェクト側で入れます）:

```bash
npm install drizzle-orm sql.js discord.js @qelvorn/draft
npm install -D drizzle-kit @types/sql.js tsx typescript dotenv
```

`.env` に `DISCORD_TOKEN`、`DISCORD_CLIENT_ID`、必要なら `DISCORD_GUILD_ID` と `DATABASE_URL`（既定は `examples/with-drizzle/data/app.db`）を設定し、このリポジトリ内では次のように実行します（このリポジトリ内のサンプルは相対パスで本体を参照しています）。

```bash
npx tsx examples/with-drizzle/src/index.ts --deploy  # コマンド登録
npx tsx examples/with-drizzle/src/index.ts           # 起動
```

`/count` を実行するたびに回数が増え、Bot を再起動しても続きから数えます。

## マイグレーションについて

サンプルでは `CREATE TABLE IF NOT EXISTS` で済ませています。実プロジェクトでは drizzle-kit でマイグレーションを生成し、起動時またはデプロイ時に当てる運用にしてください（`drizzle.config.ts` は CSA-Raba のものが参考になります）。
