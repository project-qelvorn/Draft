// テスト用フィクスチャ: フォルダガードの配下のコマンド（自身にガードはない）
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-panel')
    .setDescription('管理パネル'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
