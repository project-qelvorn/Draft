import { Events } from 'discord.js';
import { defineEvent } from '@qelvorn/draft';

export default defineEvent({
  name: Events.ClientReady,
  once: true,
  execute(client) {
    console.log(`ログインしました: ${client.user?.tag}`);
  },
});
