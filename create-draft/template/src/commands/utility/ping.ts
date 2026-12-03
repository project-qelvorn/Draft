import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '@qelvorn/draft';

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Bot の応答速度を確認します'),
  async execute(interaction) {
    await interaction.reply('Pong!');
  },
});
