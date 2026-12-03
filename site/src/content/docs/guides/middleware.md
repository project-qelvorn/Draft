---
title: ミドルウェアとコンテキスト
description: ミドルウェアの実行順序、コンテキスト、エラーハンドリングとロガー
---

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

## フォルダ単位のミドルウェア（`_middleware.ts`）

フォルダに `_middleware.ts`（関数、または関数の配列を default export）を置くと、配下の全コマンドに共通処理がかかります（`commands/` 直下に置けばツリー全体が対象）。サブフォルダへ継承され、実行順序は app → 組み込みガード → フォルダ（外側から順）→ コマンド個別 → 本体 です。読み込めない場合は、ガードと同じく配下のコマンド自体を読み込みません（fail-closed）。

```ts
// commands/admin/_middleware.ts
import { defineMiddleware } from '@qelvorn/draft';

export default defineMiddleware(async (ctx, next) => {
  console.log(`[admin] ${ctx.commandName}`);
  await next();
});
```

## Autocomplete 専用ミドルウェア

Autocomplete は通常の `Middleware` と異なり、`AutocompleteContext` と `next()` を受け取ります。App には `autocompleteMiddleware` / `app.useAutocomplete()`、コマンドとサブコマンドには `autocompleteUse`、フォルダには `_autocomplete.ts` を指定します。実行順序・Guard・空候補へのフォールバックは「サブコマンドと Autocomplete」を参照してください。

```ts
import { defineAutocompleteMiddleware } from '@qelvorn/draft';

export default defineAutocompleteMiddleware(async (ctx, next) => {
  ctx.state.startedAt = Date.now();
  await next();
});
```

## 共通のガード／ミドルウェア

`defineGuard` や `defineMiddleware` が返すのは値なので、共通定義を1ファイルに切り出して、どのフォルダのコマンドからでも import して使えます。目安としてテンプレートには `src/shared/` が用意されていますが、置き場所は任意で、フォルダの仕組みとは独立しています。ガードはコマンド定義へ展開して取り込み、ミドルウェアは `use` に渡します。
