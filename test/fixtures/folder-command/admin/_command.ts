import { SlashCommandBuilder } from 'discord.js';
import { defineParentCommand } from '../../../../src/define.js';

export default defineParentCommand({
  data: new SlashCommandBuilder().setName('admin').setDescription('管理用コマンド'),
});
