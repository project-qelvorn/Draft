// テスト用フィクスチャ: admin フォルダ配下のコマンド
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder().setName('fixture-panel').setDescription('panel'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
