// テスト用フィクスチャ: 深い階層に置かれた正常なコマンドモジュール。
// ローダーが再帰的に走査することを確認するために使う。
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-nested')
    .setDescription('テスト用の深い階層のコマンドです'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('nested');
  },
};
