import { SlashCommandBuilder } from 'discord.js';
import { defineParentCommand } from '../../../../src/define.js';

export default defineParentCommand({
  data: new SlashCommandBuilder().setName('bad').setDescription('execute とサブコマンドの両持ち'),
  execute: () => {},
});
