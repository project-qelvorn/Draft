// テスト用フィクスチャ: サブフォルダのコマンド（ルートの _ ファイルも継承する）
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder().setName('fixture-root-leaf').setDescription('leaf'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
