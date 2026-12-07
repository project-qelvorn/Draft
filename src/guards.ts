import { MessageFlags, type InteractionReplyOptions } from 'discord.js';
import type {
  CooldownSpec,
  CooldownStore,
  GuardResolverInteraction,
  GuardSpec,
  IdListResolver,
} from './client.js';
import type { Middleware } from './context.js';
import { resolvePermissions } from './permissions.js';
import type { Logger } from './logger.js';
import type { MessageResolver, StandardMessageKey } from './messages.js';
import type { RoleRegistry } from './roles.js';

/**
 * 実行メンバーが持っている Discord ロールの ID 一覧。
 * member.roles は GuildMember ではマネージャ（cache を持つ）、
 * API メンバーでは ID の配列になるため、両方の形に対応する。
 */
function memberRoleIds(interaction: { member: unknown }): string[] {
  const member = interaction.member as { roles?: unknown } | null;
  if (!member) return [];
  const roles = member.roles;
  if (Array.isArray(roles)) {
    return roles.filter((id): id is string => typeof id === 'string');
  }
  if (roles !== null && typeof roles === 'object') {
    const manager = roles as { cache?: { keys: () => Iterable<string> } };
    if (manager.cache) {
      return [...manager.cache.keys()];
    }
  }
  return [];
}

/** 実行メンバーが指定した Discord ロールのいずれかを持っているか。 */
function memberHasAnyRole(
  interaction: { member: unknown },
  roleIds: readonly string[],
): boolean {
  const held = memberRoleIds(interaction);
  return roleIds.some((id) => held.includes(id));
}

/**
 * 実行メンバーが、指定した Discord ロール以上の順位（position）のロールを持っているか。
 * 順位はそのサーバーのロール一覧（guild.roles.cache）から引く。
 * 指定したロールがサーバーに無い場合は、その指定は満たせないものとして扱う。
 */
function memberHasRoleOrAbove(
  interaction: { member: unknown; guild?: unknown },
  floorRoleIds: readonly string[],
): boolean {
  const guild = interaction.guild as {
    roles?: { cache?: { get: (id: string) => { position?: unknown } | undefined } };
  } | null;
  const cache = guild?.roles?.cache;
  if (!cache) return false;
  let memberMax = -1;
  for (const id of memberRoleIds(interaction)) {
    const position = cache.get(id)?.position;
    if (typeof position === 'number' && position > memberMax) {
      memberMax = position;
    }
  }
  if (memberMax < 0) return false;
  for (const floorId of floorRoleIds) {
    const floorPosition = cache.get(floorId)?.position;
    if (typeof floorPosition === 'number' && memberMax >= floorPosition) {
      return true;
    }
  }
  return false;
}

export interface GuardDeps {
  /** Bot 全体の役職の登録簿（roles ガードの照合先）。 */
  roles: RoleRegistry;
  logger: Logger;
  messages: MessageResolver;
  /** クールダウンの記録の保存先。未指定はメモリ管理。 */
  cooldownStore?: CooldownStore;
}

/** 既定のクールダン保存先（メモリ上のみ、再起動でリセット）。 */
export function createMemoryCooldownStore(): CooldownStore {
  const data = new Map<string, number[]>();
  return {
    async get(key) {
      return data.get(key);
    },
    async set(key, timestamps) {
      data.set(key, [...timestamps]);
    },
  };
}

/** 拒否理由（標準文面のキーと置換変数）。 */
interface DenyInfo {
  key: StandardMessageKey;
  vars?: Record<string, string | number>;
}

/**
 * ガード1層分の評価結果。通過した場合は、クールダウンの記録など
 * 「通過が確定してから行う処理」を commit として返す（anyOf の試行中に
 * 副作用が起きないようにするため）。
 */
type EvalResult =
  | { ok: true; commit: () => void | Promise<void> }
  | { ok: false; deny: DenyInfo };

/** ガードが interaction に要求する最小限の形（コマンド／コンポーネント共通）。 */
export interface GuardInteractionLike {
  user: { id: string };
  member: unknown;
  memberPermissions: { has: (permission: bigint) => boolean } | null;
  guildId: string | null;
  guild: { id: string } | null;
  inGuild: () => boolean;
  reply?: (options: InteractionReplyOptions) => Promise<unknown>;
}

/** ID 一覧のフィールド（配列または解決関数）を実際の配列へ解決する。 */
async function resolveIdList(
  value: readonly string[] | IdListResolver | undefined,
  info: GuardResolverInteraction,
): Promise<readonly string[] | undefined> {
  if (value === undefined) return undefined;
  return typeof value === 'function' ? value(info) : value;
}

/** ガードの層（仕様とクールダウンのスコープ名）。 */
export interface GuardLayer {
  spec: GuardSpec;
  scope: string;
}

export interface GuardRunOptions {
  /** 拒否時の応答方法。Autocomplete では空候補を返すために指定する。 */
  onDeny?: (content: string) => Promise<void>;
  /** Autocomplete のような高頻度処理では cooldown を評価しない。 */
  skipCooldown?: boolean;
}

export interface GuardEvaluator {
  /** 層を順に評価する。拒否時は既定で ephemeral 応答し、Interaction 固有の応答には onDeny を指定する。 */
  runLayers: (
    interaction: GuardInteractionLike,
    layers: GuardLayer[],
    scopeName: string,
    t: (key: StandardMessageKey, vars?: Record<string, string | number>) => string,
    options?: GuardRunOptions,
  ) => Promise<boolean>;
}

/**
 * 宣言的ガードの評価器。コマンドとコンポーネントで共有し、
 * クールダウンの記録もここで一元管理する（メモリ上のみ、再起動でリセット）。
 *
 * 各フィールドは独立した判定軸で、複数指定した場合はすべて満たす必要があり、
 * anyOf だけは「いずれか1つの組をすべて満たせばよい」という代替条件になる。
 * 層（フォルダガード→コマンド自身→サブコマンドなど）はすべて通らないと実行できない。
 */
export function createGuardEvaluator(deps: GuardDeps): GuardEvaluator {
  // クールダウンの実行履歴の保存先（既定はメモリ管理）
  const cooldownStore = deps.cooldownStore ?? createMemoryCooldownStore();

  // 1層分のガードを評価する（応答はしない）。anyOf の組は再帰的に評価する。
  // ID 一覧の解決関数（DB 参照など）が非同期になり得るため、評価自体も非同期。
  const evaluate = async (
    interaction: GuardInteractionLike,
    spec: GuardSpec,
    scope: string,
    scopeName: string,
    skipCooldown: boolean,
  ): Promise<EvalResult> => {
    const commits: (() => void | Promise<void>)[] = [];
    const pass = (): EvalResult => ({
      ok: true,
      commit: async () => {
        for (const commit of commits) await commit();
      },
    });

    if (spec.guildOnly && !interaction.inGuild()) {
      return { ok: false, deny: { key: 'guildOnly' } };
    }

    if (spec.dmOnly && interaction.inGuild()) {
      return { ok: false, deny: { key: 'dmOnly' } };
    }

    // 解決関数・述語へ渡す情報（この層の評価で1回だけ組み立てる）
    const info: GuardResolverInteraction = {
      user: interaction.user,
      guildId: interaction.guildId,
      guild: interaction.guild,
      roleIds: memberRoleIds(interaction),
    };

    if (spec.authorize && !(await spec.authorize(info))) {
      return { ok: false, deny: { key: 'permissionDenied' } };
    }

    const allowedUsers = await resolveIdList(spec.allowedUsers, info);
    if (allowedUsers && allowedUsers.length > 0) {
      if (!allowedUsers.includes(interaction.user.id)) {
        return { ok: false, deny: { key: 'permissionDenied' } };
      }
    }

    if (spec.roles && spec.roles.length > 0) {
      const undefinedRole = spec.roles.find((name) => !deps.roles.isDefined(name));
      if (undefinedRole !== undefined) {
        deps.logger.error(
          `[Guard] 未定義の役職名 "${undefinedRole}" が "${scopeName}" に指定されています。安全のため実行を拒否します。`,
        );
        return { ok: false, deny: { key: 'roleDenied' } };
      }
      if (!deps.roles.hasAny(interaction.user.id, spec.roles)) {
        return { ok: false, deny: { key: 'roleDenied' } };
      }
    }

    const guildRoles = await resolveIdList(spec.guildRoles, info);
    if (guildRoles && guildRoles.length > 0) {
      if (!memberHasAnyRole(interaction, guildRoles)) {
        return { ok: false, deny: { key: 'roleDenied' } };
      }
    }

    const guildRolesOrAbove = await resolveIdList(spec.guildRolesOrAbove, info);
    if (guildRolesOrAbove && guildRolesOrAbove.length > 0) {
      if (!memberHasRoleOrAbove(interaction, guildRolesOrAbove)) {
        return { ok: false, deny: { key: 'roleDenied' } };
      }
    }

    if (spec.permissions && spec.permissions.length > 0) {
      const memberPermissions = interaction.memberPermissions;
      // DM では memberPermissions が無く、通常は権限を満たしようがないため拒否する。
      // allowInDm の場合だけ、DM では権限チェックを行わない（guildOnly が優先）。
      const skipCheck = memberPermissions === null && spec.allowInDm === true;
      let allowed = skipCheck;
      if (memberPermissions) {
        const { flags, unknown } = resolvePermissions(spec.permissions);
        if (unknown.length > 0) {
          deps.logger.error(
            `[Guard] 不明な権限名 "${unknown[0]}" が "${scopeName}" に指定されています。安全のため実行を拒否します。`,
          );
          allowed = false;
        } else {
          allowed = flags.every((flag) => memberPermissions.has(flag));
        }
      }
      if (!allowed) {
        return { ok: false, deny: { key: 'permissionDenied' } };
      }
    }

    if (spec.anyOf && spec.anyOf.length > 0) {
      let firstDeny: DenyInfo | undefined;
      let winner: EvalResult | undefined;
      for (let i = 0; i < spec.anyOf.length; i++) {
        const branch = await evaluate(interaction, spec.anyOf[i] as GuardSpec, `${scope}:any${i}`, scopeName, skipCooldown);
        if (branch.ok) {
          winner = branch;
          break;
        }
        firstDeny ??= branch.deny;
      }
      if (!winner || !winner.ok) {
        // すべて外れた場合は、最初の組の拒否理由を代表にする
        return { ok: false, deny: firstDeny as DenyInfo };
      }
      commits.push(winner.commit);
    }

    if (!skipCooldown && spec.cooldown !== undefined) {
      // 解決関数の場合は、この実行に適用する値をその場で決める
      const cooldownValue =
        typeof spec.cooldown === 'function' ? await spec.cooldown(info) : spec.cooldown;
      if (cooldownValue !== undefined) {
        // 単体・配列を、詳細指定の一覧へ正規化する（配列は複数の上限の同時適用）
        const entries = Array.isArray(cooldownValue) ? cooldownValue : [cooldownValue];
        const multiple = entries.length > 1;
        for (let index = 0; index < entries.length; index++) {
          const entry = entries[index] as number | CooldownSpec;
          // 数値形式は「ユーザーごとに windowSeconds 秒に1回」として正規化する
          const config =
            typeof entry === 'number'
              ? { limit: 1, windowSeconds: entry, scope: 'user' as const }
              : {
                  limit: entry.limit ?? 1,
                  windowSeconds: entry.windowSeconds,
                  scope: entry.scope ?? ('user' as const),
                };
          if (config.windowSeconds <= 0 || config.limit <= 0) continue;
          const unit =
            config.scope === 'global'
              ? 'global'
              : config.scope === 'guild'
                ? `guild:${interaction.guildId ?? `user:${interaction.user.id}`}`
                : config.scope === 'guildUser'
                  ? interaction.guildId
                    ? `guild:${interaction.guildId}:user:${interaction.user.id}`
                    : `user:${interaction.user.id}`
                  : `user:${interaction.user.id}`;
          // 複数の上限は記録キーを分けて、それぞれ独立に数える
          const key = multiple ? `${scope}:${index}:${unit}` : `${scope}:${unit}`;
          const windowMs = config.windowSeconds * 1000;
          const now = Date.now();
          const hits = ((await cooldownStore.get(key)) ?? []).filter((at) => at + windowMs > now);
          if (hits.length >= config.limit) {
            const oldest = Math.min(...hits);
            const seconds = Math.ceil((oldest + windowMs - now) / 1000);
            return { ok: false, deny: { key: 'cooldown', vars: { seconds } } };
          }
          commits.push(async () => {
            const at = Date.now();
            const current = ((await cooldownStore.get(key)) ?? []).filter(
              (t) => t + windowMs > at,
            );
            current.push(at);
            await cooldownStore.set(key, current);
          });
        }
      }
    }

    return pass();
  };

  const runLayers: GuardEvaluator['runLayers'] = async (interaction, layers, scopeName, t, runOptions) => {
    for (const layer of layers) {
      const result = await evaluate(interaction, layer.spec, layer.scope, scopeName, runOptions?.skipCooldown ?? false);
      if (!result.ok) {
        const content = t(result.deny.key, result.deny.vars);
        try {
          if (runOptions?.onDeny) await runOptions.onDeny(content);
          else if (interaction.reply) await interaction.reply({ content, flags: MessageFlags.Ephemeral });
        } catch {
          // 応答自体に失敗してもプロセスは落とさない
        }
        return false;
      }
      await result.commit();
    }
    return true;
  };

  return { runLayers };
}

/**
 * コマンド用の組み込みガードミドルウェア。
 * フォルダ単位のガード（Command.folderGuards）を外側から順に層として判定し、
 * コマンド自身のガードと合わせてすべて通らないと実行しない。
 * 実行順序は app ミドルウェアの後、コマンド個別ミドルウェアの前。
 */
export function createGuardMiddleware(evaluator: GuardEvaluator, globalGuard?: GuardSpec): Middleware {
  return async (ctx, next) => {
    const command = ctx.command;
    const layers: GuardLayer[] = [
      // 全体ガードは最外層として最初に判定する
      ...(globalGuard ? [{ spec: globalGuard, scope: 'global' }] : []),
      ...(command.folderGuards ?? []).map((spec, index) => ({
        spec,
        scope: `${ctx.commandName}:folder${index}`,
      })),
      { spec: command, scope: ctx.commandName },
    ];
    const passed = await evaluator.runLayers(ctx.interaction, layers, ctx.commandName, ctx.t);
    if (!passed) return;
    await next();
  };
}
