import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * サンプル用スキーマ。ユーザーごとの /count 実行回数を保持するだけの最小構成。
 * 実プロジェクトではテーブルをここに追加していく。
 */
export const counters = sqliteTable('counters', {
  userId: text('user_id').primaryKey(), // Discord ユーザー ID
  count: integer('count').default(0).notNull(),
  updatedAt: text('updated_at')
    .$defaultFn(() => new Date().toISOString())
    .notNull(),
});
