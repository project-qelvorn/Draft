// テスト用フィクスチャ: 複数の permissions（ビット合成されるはず）
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-admin')
    .setDescription('管理者用コマンド'),
  permissions: ['Administrator', 'ManageMessages'],
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
