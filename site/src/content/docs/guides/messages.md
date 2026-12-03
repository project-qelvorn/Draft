---
title: 標準文面の多言語対応
description: 標準文面のカタログ、ロケール解決、上書きと他言語の追加
---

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
