---
title: サンプル
description: examples/basic-bot と examples/with-drizzle の案内
---

[本プロジェクトの GitHub リポジトリ](https://github.com/project-qelvorn/draft)の `examples/basic-bot` に最小の Bot があります。このリポジトリでは次のコマンドで試せます（`.env` に `DISCORD_TOKEN` 等を設定してください）。

```bash
npm run dev     # サンプル Bot の起動（watch）
npm run deploy  # サンプル Bot のコマンド登録
```

DB を使う場合は `examples/with-drizzle` がレシピです。Draft は DB を提供しない代わりに、Drizzle の接続を `context` で渡し、後始末を `onStop` に寄せる組み合わせ方を示しています。
