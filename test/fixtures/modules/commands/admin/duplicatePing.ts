// テスト用フィクスチャ: utility/validCommand.ts と同名のコマンド。
// ローダーが重複を検知して、どちらか一方だけを登録することを確認するために使う。
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-ping')
    .setDescription('テスト用の重複コマンドです'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('pong (duplicate)');
  },
};
