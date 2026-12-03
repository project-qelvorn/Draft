import { SlashCommandBuilder } from 'discord.js';
import { defineCommand } from '../../../src/define.js';
import ban from './admin-ban.js';
import spec from './admin-spec.js';

const data = new SlashCommandBuilder().setName('admin').setDescription('管理コマンド');
data.addSubcommand(ban.data);
data.addSubcommand((sub) => sub.setName('spec').setDescription('部品スペック'));

export default defineCommand({
  data,
  subcommands: {
    ban: { execute: ban.execute },
    spec,
  },
});
