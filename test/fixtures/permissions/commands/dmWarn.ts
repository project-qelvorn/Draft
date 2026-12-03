// テスト用フィクスチャ: allowInDm だけでは表示連動に負けるため警告が出るはず
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-dmwarn')
    .setDescription('DM 警告のテスト用'),
  permissions: ['ManageMessages'],
  allowInDm: true,
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
