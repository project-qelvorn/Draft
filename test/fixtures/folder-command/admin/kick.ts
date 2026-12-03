import { SlashCommandSubcommandBuilder } from 'discord.js';
import { defineSubcommand } from '../../../../src/define.js';

export default defineSubcommand({
  data: new SlashCommandSubcommandBuilder().setName('kick').setDescription('キックする'),
  execute: () => {},
  autocomplete: () => {},
});
