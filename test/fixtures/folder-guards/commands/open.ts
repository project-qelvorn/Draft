// テスト用フィクスチャ: フォルダガードの外（ルート直下）のコマンド
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-open')
    .setDescription('誰でも使えるコマンド'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
