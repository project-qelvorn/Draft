import type { CooldownStore } from './client.js';
import { createMemoryCooldownStore } from './guards.js';

export interface CooldownLimiterOptions {
  /** 窓の中に許可する回数。既定は 1。 */
  limit?: number;
  /** 窓の長さ（秒）。 */
  windowSeconds: number;
  /**
   * 記録の保存先。既定はインメモリ。
   * フレームワークのガードと同じ CooldownStore を渡せば、再起動をまたいだ保持や
   * 複数プロセスでの共有ができる。
   */
  store?: CooldownStore;
}

export interface CooldownLimiter {
  /**
   * 消費できれば記録して true、窓の上限に達していれば false を返す。
   * イベントの自動応答の暴走防止など、ガードの外で使う単体のクールダウン。
   */
  tryConsume(key: string): Promise<boolean>;
  /** 消費せずに、現在消費できるかどうかだけを返す。 */
  check(key: string): Promise<boolean>;
  /** そのキーの記録を消す。 */
  reset(key: string): Promise<void>;
}

/**
 * 単体のクールダウン（スライディングウィンドウ方式）を生成する。
 * コマンドの宣言的ガードと同じ数え方を、イベントやタスクなど
 * ガードの仕組みの外から使うための部品。
 */
export function createCooldown(options: CooldownLimiterOptions): CooldownLimiter {
  const limit = options.limit ?? 1;
  const windowMs = options.windowSeconds * 1000;
  const store = options.store ?? createMemoryCooldownStore();

  const prune = (timestamps: readonly number[], now: number): number[] =>
    timestamps.filter((at) => now - at < windowMs);

  return {
    async tryConsume(key) {
      const now = Date.now();
      const hits = prune((await store.get(key)) ?? [], now);
      if (hits.length >= limit) {
        await store.set(key, hits);
        return false;
      }
      hits.push(now);
      await store.set(key, hits);
      return true;
    },
    async check(key) {
      const now = Date.now();
      const hits = prune((await store.get(key)) ?? [], now);
      return hits.length < limit;
    },
    async reset(key) {
      await store.set(key, []);
    },
  };
}
