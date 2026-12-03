// テスト用フィクスチャ: permissions のみ（表示連動が効くはず）
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-mod')
    .setDescription('モデレーター用コマンド'),
  permissions: ['ManageMessages'],
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
