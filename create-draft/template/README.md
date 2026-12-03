# my-draft-bot

Draft（`@qelvorn/draft`）で作った Discord Bot です。

## 始め方

1. `.env.example` を `.env` にコピーし、Bot のトークンとアプリケーション ID を書く
2. `npm install`
3. `npm run deploy` でスラッシュコマンドを Discord に登録する
4. `npm start` で起動する（開発中は `npm run dev` でファイル変更時に自動再起動）

コマンドは `src/commands/` に、イベントは `src/events/` にファイルを置くだけで読み込まれます。
