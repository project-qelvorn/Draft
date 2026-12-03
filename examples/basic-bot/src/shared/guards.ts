import { defineGuard, defineMiddleware } from '../../../../src/index.js';

// 共通のガード／ミドルウェアの置き場所（想定の目安です。場所は任意で、
// どのフォルダのコマンドからでも import して使えます）。
//
// 使い方:
//   import { adminOnly, logExecution } from '../shared/guards.js';
//   export default defineCommand({ data, ...adminOnly, use: [logExecution], execute });

/** Bot 役職 admin を持つ人だけが実行できるガード。 */
export const adminOnly = defineGuard({ roles: ['admin'] });

/** 実行をログに残すミドルウェア。 */
export const logExecution = defineMiddleware(async (ctx, next) => {
  ctx.app.logger.info(`[command] ${ctx.commandName} by ${ctx.interaction.user.id}`);
  await next();
});
