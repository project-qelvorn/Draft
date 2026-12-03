// テスト用フィクスチャ: deep フォルダ共通のミドルウェア
import type { CommandContext } from '../../../../../src/context.js';

export default async function mwDeep(ctx: CommandContext, next: () => Promise<void>) {
  ctx.state.mwDeep = true;
  await next();
}
