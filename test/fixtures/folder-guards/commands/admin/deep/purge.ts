// テスト用フィクスチャ: 2層のフォルダガードが積み上がるコマンド
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-purge')
    .setDescription('一括削除'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
