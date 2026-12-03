// テスト用フィクスチャ: admin フォルダ共通のミドルウェア
import type { CommandContext } from '../../../../src/context.js';

export default async function mwAdmin(ctx: CommandContext, next: () => Promise<void>) {
  ctx.state.mwAdmin = true;
  await next();
}
