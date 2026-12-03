// テスト用フィクスチャ: commands 直下に置いた全体ミドルウェア
import type { CommandContext } from '../../../src/context.js';

export default async function mwRoot(ctx: CommandContext, next: () => Promise<void>) {
  ctx.state.mwRoot = true;
  await next();
}
