import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { eq, sql } from 'drizzle-orm';
import { defineCommand, type CommandContext } from '../../../../../src/index.js';
import { getDbHandle } from '../../db/index.js';
import { counters } from '../../db/schema.js';

export default defineCommand({
  data: new SlashCommandBuilder()
    .setName('count')
    .setDescription('実行した回数を数えます（DB 保存のデモ）'),
  async execute(interaction: ChatInputCommandInteraction, ctx: CommandContext) {
    // DB はフレームワークではなく context 経由で受け取る（Draft は DB を提供しない）
    const { db, save } = getDbHandle(ctx.context);
    const userId = interaction.user.id;

    await db
      .insert(counters)
      .values({ userId, count: 1 })
      .onConflictDoUpdate({
        target: counters.userId,
        set: { count: sql`${counters.count} + 1`, updatedAt: new Date().toISOString() },
      });
    save(); // sql.js はメモリ動作のため、書き込みのたびにファイルへ書き出す

    const rows = await db.select().from(counters).where(eq(counters.userId, userId));
    await interaction.reply(`これまでに ${rows[0]?.count ?? 0} 回実行しました`);
  },
});
