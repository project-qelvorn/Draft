---
title: コンポーネント
description: ボタン・セレクトメニュー・モーダルの振り分け（customId ルーティング）とガード
---

ボタン・セレクトメニュー・モーダルは、`components/` フォルダにモジュールを置くと customId で振り分けられます。入口で `componentsDir` を渡してください（未指定の場合は `<cwd>/components`）。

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

`customId` と `customIdPrefix` のどちらも省略した場合は、ファイル名が customId（完全一致）として使われます。

## 振り分けの規則

- `customId`（完全一致）か `customIdPrefix`（前方一致）のどちらか一方を指定します
- 両方に一致するものがある場合は、完全一致が優先されます。前方一致同士では、長い接頭辞が優先されます
- Draft に登録のない customId は無視されます（利用者側のリスナーと共存できます）

## ガードとミドルウェア

ガードのフィールド（`roles`、`permissions`、`cooldown` など）がそのまま書け、そのコンポーネント専用の層として判定されます。コンポーネント専用のミドルウェアは `use` に書きます。app レベルのミドルウェアはコンポーネントには通りません。
