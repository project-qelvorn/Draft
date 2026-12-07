---
title: 宣言的ガード
description: cooldown、permissions、roles などの宣言的ガードと表示連動、anyOf、フォルダ単位のガード
---

| フィールド | 効果 |
| --- | --- |
| `cooldown: 30` | ユーザーごとに30秒のクールダウン（メモリ管理） |
| `cooldown: { limit: 3, windowSeconds: 60, scope: 'guild' }` | 60秒の窓に3回まで。scope は `user`（既定・全サーバー横断）/ `guildUser`（サーバーごとにそのユーザー）/ `guild`（サーバー全体で共有）/ `global`（Bot 全体で共有） |
| `cooldown: [{ limit: 1, windowSeconds: 10 }, { limit: 100, windowSeconds: 86400 }]` | 配列で複数の上限を同時に課せる（すべて満たす必要があり、それぞれ独立に数える） |
| `permissions: ['ManageMessages']` | 権限を持つメンバーだけ実行可（PermissionFlagsBits のキー名か値）。表示にも連動します（下記） |
| `guildOnly: true` | DM では実行不可 |
| `dmOnly: true` | サーバー内では実行不可（DM 専用） |
| `roles: ['admin']` | 指定した Bot 役職のいずれかを持つユーザーだけ実行可 |
| `guildRoles: ['ロールID']` | そのサーバーで指定した Discord ロールのいずれかを持つメンバーだけ実行可（DM では実行不可） |
| `guildRolesOrAbove: ['ロールID']` | そのサーバーで指定したロール**以上**の順位のロールを持つメンバーだけ実行可（DM では実行不可） |
| `allowedUsers: ['ユーザーID']` | 指定したユーザーだけ実行可 |
| `authorize: async ({ guildId, user }) => db.isAllowed(guildId, user.id)` | 認可の述語。false を返すと実行を拒否する（DB の認可表など任意の判定に使う） |

各フィールドは独立した判定軸で、複数書いた場合はすべて満たす必要があります（リスト内はいずれか1つで可）。`guildRoles` のロール ID はサーバーごとに異なるため、そのロールが存在するサーバーでだけ意味を持ちます。

`guildRoles` / `guildRolesOrAbove` / `allowedUsers` には、配列の代わりに「ID の一覧を返す関数（解決関数）」も書けます。実行のたびに呼ばれるので、DB から引く・サーバーごとに違う一覧を返す、といった動的な指定ができます（非同期関数でも構いません。例外を投げると、その実行はエラーとして扱われます）。解決関数と `authorize` へは、実行者・サーバーに加えて、そのサーバーで実行者が持っているロール ID の一覧（`roleIds`）も渡ります。`cooldown` にも同じ形式の解決関数が書け、その実行に適用する上限（数値・詳細指定・その配列、または無効化する場合は `undefined`）を返せます。

クールダウンの記録は既定ではメモリ管理です（再起動でリセット）。`createFramework` の `cooldownStore` に `CooldownStore`（`get` / `set`）の実装を渡すと、DB などへ記録を残して再起動をまたいだ保持や複数プロセスでの共有ができます。

```ts
{
  // サーバーごとに許可ユーザーを DB から引く
  allowedUsers: async ({ guildId }) => db.getAllowedUsers(guildId),
}
```

全コマンド共通のガードは、`createFramework` の `globalGuard` に書けます（最外層として効きます。表示連動には反映されません）。

```ts
const app = createFramework({
  token,
  globalGuard: { guildOnly: true }, // Bot 全体をサーバー内専用にする
});
```

拒否時は標準文面が ephemeral で返り、本体は実行されません。

### 条件の OR（`anyOf`）

通常、複数のフィールドは「すべて満たす」（AND）ですが、`anyOf` に条件の組を並べると「いずれか1つの組をすべて満たせばよい」（OR）になります。

```ts
export default defineCommand({
  data: /* ... */,
  // Bot 役職 admin を持つか、ManageMessages 権限を持つか、どちらかで実行できる
  anyOf: [
    { roles: ['admin'] },
    { permissions: ['ManageMessages'] },
  ],
});
```

- `anyOf` と自身の他のフィールド（`guildOnly` 等）は AND で組み合わさります。組の中にさらに `anyOf` を書くこともできます
- どの組も満たさなかった場合は、**最初の組**の拒否理由が表示されます
- `anyOf` を使うコマンドは、`permissions` の表示連動の対象外です（OR 条件は「全員に必要な権限」の形にできないため）

### フォルダ単位のガード（`_guard.ts`）

コマンドフォルダに `_guard.ts` を置くと、そのフォルダ（とサブフォルダ）の全コマンドに追加のガードがかかります。`commands/` 直下に置けば、ツリー全体が対象になります。

```ts
// commands/admin/_guard.ts
import { defineGuard } from '@qelvorn/draft';

export default defineGuard({
  roles: ['admin'],
});
```

- フォルダのガードとコマンド自身のガードは**混ざらず、両方通らないと実行できません**。例えばフォルダが `roles: ['admin']`、コマンドが `roles: ['mod']` なら、admin かつ mod の人だけが実行できます
- サブフォルダにも継承され、外側から内側へ順に判定されます。`_guard.ts` に書けるのはガードのフィールドだけです
- `permissions` の表示連動には、フォルダ分とコマンド分を合わせた権限が使われます
- `_guard.ts` が読み込めない・形式が不正な場合は、制限が黙って外れるのを防ぐため、そのフォルダのコマンド自体を読み込みません（エラーログが出ます）

### permissions の表示連動

`permissions` を書いたコマンドは、読み込み時に Discord の `default_member_permissions` へ自動で連動し、**権限を持たないメンバーにはコマンド自体が表示されなくなります**（登録経路は問いません）。例外は次のとおりです。

- `visibleToAll: true` を付けると連動しません。全員に表示され、実行だけガードで弾きます
- builder に `setDefaultMemberPermissions()` で直接値を設定した場合は、そちらが優先されます
- 不明な権限名がある場合は連動をスキップします（実行時ガードが全員拒否するので安全は保たれます）

連動したコマンドは DM でも表示されなくなります。DM で使わせたい場合は `visibleToAll: true` と `allowInDm: true` を併用してください（`allowInDm` は DM での権限チェックを素通しします。`guildOnly: true` がある場合はそちらが優先されます）。`allowInDm` だけを指定すると連動に負けて効かないため、その場合は読み込み時に警告ログが出ます（自動で `visibleToAll` が付くことはありません）。

## ガードの外で使うクールダウン

イベントの自動応答の暴走防止など、ガードの仕組みの外で数えたい場合は、単体の `createCooldown` が使えます。数え方はガードのクールダウンと同じスライディングウィンドウ方式で、`store` に `CooldownStore` を渡せば記録を共有・永続化できます。

```ts
const replyCooldown = createCooldown({ limit: 1, windowSeconds: 60 });
if (await replyCooldown.tryConsume(message.author.id)) {
  await message.reply('...');
}
```
