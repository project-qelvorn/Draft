import { PermissionFlagsBits } from 'discord.js';

/**
 * Command.permissions の各要素（PermissionFlagsBits のキー名、またはその値）を
 * 権限フラグに解決する。解決できない名前は unknown に集めて返す。
 */
export function resolvePermissions(permissions: readonly (string | bigint)[]): {
  flags: bigint[];
  unknown: string[];
} {
  const flags: bigint[] = [];
  const unknown: string[] = [];
  for (const required of permissions) {
    if (typeof required === 'bigint') {
      flags.push(required);
      continue;
    }
    const flag = (PermissionFlagsBits as Record<string, unknown>)[required];
    if (typeof flag === 'bigint') {
      flags.push(flag);
    } else {
      unknown.push(required);
    }
  }
  return { flags, unknown };
}

/** 権限フラグ群を1つのビットフィールドに合成する（「すべて必要」の意味になる）。 */
export function combinePermissionFlags(flags: readonly bigint[]): bigint {
  return flags.reduce((acc, flag) => acc | flag, 0n);
}
