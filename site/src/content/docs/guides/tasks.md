---
title: タスクとライフサイクル
description: タスクモジュールの書き方、onStart / onStop、共有 context
---

## タスクモジュール

`tasksDir` に置いたファイルが、起動時に初期化関数として一度だけ呼ばれます（クイックスタートの構成では `src/tasks`）。定期投稿や日次リセットのような「Bot と一緒に常駐する処理」の置き場所です。

Draft はスケジューラを内蔵していません。「毎日9時に実行」のような時刻の管理はモジュール側の担当で、`setInterval` や node-cron のようなライブラリを中で使います。Draft が受け持つのは「起動時に呼ぶ」「終了時に止める」という接続点だけです（DB を持たず、context で渡すのと同じ考え方）。

```ts
import { defineTask } from '@qelvorn/draft';

export default defineTask((client) => {
  // 起動時に一度だけ実行される
  const timer = setInterval(() => {
    // 繰り返し実行したい処理（client 経由で Discord にアクセスできます）
  }, 60_000);
  // 関数を返すと停止処理として登録され、app.stop() のときに呼ばれます
  return () => clearInterval(timer);
});
```

- 引数は `client` です。呼ばれる時点では Discord へのログイン直前のため、その場でサーバーを触るのではなく、タイマーが発火する頃にはログインが済んでいる前提で書いてください
- 戻り値の関数は `app.stop()` で呼ばれます。タイマーの停止のほか、終了処理の置き場所としても使えます
- 初期化で例外が出たモジュールはエラーログを残して飛ばされ、Bot 全体は起動を続けます

## ライフサイクルフック

`createFramework` の `onStart` / `onStop` に、起動・終了時の処理を書けます。

```ts
const app = createFramework({
  token,
  // ...
  onStart: async (app) => {
    // ログイン後に1回だけ呼ばれる。引数は app 自身（app.client で client に触れる）
  },
  onStop: async () => {
    // 終了時に呼ばれる（SIGTERM / SIGINT の応答を含む）
  },
});
```

DB ハンドルのようにコマンドと共有したいものは、フレームワークの外で作って `context` で渡し、`onStop` で閉じるのが基本形です（実装例は「サンプル」の with-drizzle を参照）。

```ts
const db = createDb();
const app = createFramework({
  token,
  context: { db },
  onStart: async () => {
    await db.ensureSchema();
  },
  onStop: async () => {
    await db.close();
  },
});
```

コマンド側では `ctx.context.db` として受け取れます。
