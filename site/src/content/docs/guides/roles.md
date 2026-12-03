---
title: Bot 役職（roles）
description: Bot 固有の役職、組み込み owner、roleHierarchy による階層
---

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
