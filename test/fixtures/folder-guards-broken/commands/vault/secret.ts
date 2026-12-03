// テスト用フィクスチャ: 壊れたガードの配下にあるため、読み込まれてはいけないコマンド
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-secret')
    .setDescription('秘密のコマンド'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
