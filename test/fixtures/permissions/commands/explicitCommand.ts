// テスト用フィクスチャ: builder に直接設定した値が優先されるはず
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-explicit')
    .setDescription('builder 側の設定が優先されるコマンド')
    .setDefaultMemberPermissions(8n),
  permissions: ['ManageMessages'],
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
