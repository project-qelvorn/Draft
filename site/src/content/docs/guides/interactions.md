---
title: サブコマンドと autocomplete
description: subcommands による振り分け、autocomplete ハンドラ、コンテキストメニューコマンド
---

## サブコマンド

コマンドに `subcommands` を指定すると、実行されたサブコマンドに応じてハンドラが振り分けられます。キーはサブコマンド名で、グループ配下は `グループ名.サブコマンド名` と書きます。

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

コマンド共通のガードとミドルウェアを通った後に振り分けられます。オブジェクト形式で書いたサブコマンドのガードは、追加の層として判定されます（専用ミドルウェア `use` も書けます）。

### フォルダ形式

サブコマンドが多いコマンドは、フォルダ形式でも書けます。フォルダに `_command.ts`（親の定義、`defineParentCommand`）を置くとそのフォルダ自体が1コマンドになり、兄弟ファイル（`defineSubcommand`）がそれぞれサブコマンドになります。サブコマンド名の正は各ファイルの builder で、サブコマンド側の `autocomplete` は親へ合成されます。親に execute とサブコマンドが両方ある場合は読み込まれません（Discord では親コマンド自体は実行できないため）。

## autocomplete

`autocomplete` フィールドには、入力候補のハンドラを書けます。ハンドラは Autocomplete 専用のパイプライン（app の AutocompleteMiddleware → ガード → フォルダの `_autocomplete.ts` → コマンド／サブコマンドの `autocompleteUse`）を通った後に呼ばれます。ガードではクールダウンは評価されず、拒否された場合は空の候補で応答します。コマンドに `autocompleteGuard: false` を付けると、そのコマンドでは全体ガードを含むガード評価を丸ごと省略できます（重い解決関数を付けていて応答速度を優先したい場合）。例外が出た場合もログに残し、空の候補で応答します。

```ts
export default defineCommand({
  data: builder,
  autocomplete: async (interaction) => {
    const focused = interaction.options.getFocused();
    await interaction.respond([{ name: focused, value: focused }]);
  },
  execute: async (interaction) => {
    /* ... */
  },
});
```

## コンテキストメニューコマンド

ユーザー／メッセージを右クリックして実行するコマンドも、`commands/` に `ContextMenuCommandBuilder` を `data` に持つモジュールを置くだけで使えます（`defineContextMenuCommand`）。スラッシュコマンドとは名前が同じでも共存できます。ガードは効きますが、ミドルウェアは通りません。
