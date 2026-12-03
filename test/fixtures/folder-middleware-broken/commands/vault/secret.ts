// テスト用フィクスチャ: 壊れた _middleware.ts の配下にあるため読み込まれないはずのコマンド
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder().setName('fixture-secret').setDescription('secret'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
