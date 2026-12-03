// テスト用フィクスチャ: visibleToAll（連動しないはず）
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-visible')
    .setDescription('全員に見せるコマンド'),
  permissions: ['ManageMessages'],
  visibleToAll: true,
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
