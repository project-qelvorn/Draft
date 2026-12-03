import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../../../src/define.js';

export default defineCommand({
  data: new SlashCommandBuilder().setName('lookup').setDescription('Lookup'),
  execute: async () => {},
  autocomplete: async () => {},
});
