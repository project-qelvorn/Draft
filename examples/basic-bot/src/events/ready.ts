import { Events } from 'discord.js';
import { defineEvent, type CustomClient } from '../../../../src/index.js';

export default defineEvent({
  name: Events.ClientReady,
  once: true,
  execute(client: CustomClient) {
    // メッセージ内容やペイロードは記録しない（ログイン情報のみ）
    console.log(`[Ready] ログインしました: ${client.user?.tag}（参加サーバー数: ${client.guilds.cache.size}）`);
  },
});
