// テスト用フィクスチャ: anyOf があるため表示連動しないはず
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export default {
  data: new SlashCommandBuilder()
    .setName('fixture-anyof')
    .setDescription('OR 条件のコマンド'),
  anyOf: [{ permissions: ['ManageMessages'] }, { roles: ['admin'] }],
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('ok');
  },
};
