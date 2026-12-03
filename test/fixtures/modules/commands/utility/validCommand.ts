// テスト用フィクスチャ: 正常なコマンドモジュール
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-ping')
    .setDescription('テスト用の正常なコマンドです'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('pong');
  },
};
