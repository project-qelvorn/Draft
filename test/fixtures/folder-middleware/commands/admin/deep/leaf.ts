// テスト用フィクスチャ: deep フォルダ配下のコマンド（ミドルウェアが2段付く）
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder().setName('fixture-leaf').setDescription('leaf'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
