import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { defineCommand } from '../../../../../src/index.js';

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Bot の応答速度を確認します'),
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply(`Pong! (${interaction.client.ws.ping}ms)`);
  },
});
