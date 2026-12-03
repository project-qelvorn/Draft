// テスト用フィクスチャ: 不明な権限名（連動をスキップし、エラーログが出るはず）
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-unknown')
    .setDescription('不明な権限名のコマンド'),
  permissions: ['NoSuchPermission'],
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
