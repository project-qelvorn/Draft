import { SlashCommandBuilder } from 'discord.js';
import { defineParentCommand } from '../../../../src/define.js';

export default defineParentCommand({
  data: new SlashCommandBuilder().setName('solo').setDescription('単体コマンド'),
  execute: () => {},
});
