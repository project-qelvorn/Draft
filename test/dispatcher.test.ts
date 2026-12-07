import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Interaction,
} from 'discord.js';
import type { Command } from '../src/client.js';
import type { CommandContext, Middleware } from '../src/context.js';
import { createInteractionHandler, type DispatcherOptions } from '../src/dispatcher.js';
import { createFramework, type DraftApp } from '../src/framework.js';
import { createGuardEvaluator, createGuardMiddleware } from '../src/guards.js';
import type { Logger } from '../src/logger.js';
import { createMessageResolver } from '../src/messages.js';
import { RoleRegistry, type RolesConfig } from '../src/roles.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };

interface FakeOptions {
  commandName?: string;
  locale?: string;
  userId?: string;
  inGuild?: boolean;
  hasPermission?: boolean;
  /** true の場合、DM 相当として memberPermissions を null にする。 */
  noMemberPermissions?: boolean;
  /** メンバーが持っている Discord ロールの ID（未指定なら member 自体を null にする）。 */
  memberRoles?: string[];
  /** サーバーのロール順位（ロール ID → position）。guildRolesOrAbove の判定用。 */
  guildRolePositions?: Record<string, number>;
}

function fakeInteraction(app: DraftApp, options: FakeOptions = {}) {
  const replies: { content?: string }[] = [];
  const fake = {
    isChatInputCommand: () => true,
    commandName: options.commandName ?? 'test',
    locale: options.locale ?? 'en',
    user: { id: options.userId ?? 'user-1' },
    memberPermissions: options.noMemberPermissions
      ? null
      : { has: () => options.hasPermission ?? true },
    member: options.memberRoles ? { roles: options.memberRoles } : null,
    guild: options.guildRolePositions
      ? {
          roles: {
            cache: new Map(
              Object.entries(options.guildRolePositions).map(([id, position]) => [
                id,
                { position },
              ]),
            ),
          },
        }
      : null,
    inGuild: () => options.inGuild ?? true,
    guildId: (options.inGuild ?? true) ? 'guild-1' : null,
    replied: false,
    deferred: false,
    client: app.client,
    reply: async (payload: { content?: string }) => {
      replies.push(payload);
      fake.replied = true;
    },
    followUp: async (payload: { content?: string }) => {
      replies.push(payload);
    },
  };
  return { fake, replies };
}

function makeCommand(partial: Partial<Command> & { name: string }): Command {
  const { name, ...rest } = partial;
  return {
    data: new SlashCommandBuilder().setName(name).setDescription('test command'),
    execute: async () => {},
    ...rest,
  };
}

function setup(dispatcherOptions: Partial<DispatcherOptions> = {}, rolesConfig: RolesConfig = {}) {
  const app = createFramework({ token: 'dummy-token', logger: silentLogger });
  const guardEvaluator = createGuardEvaluator({
    roles: new RoleRegistry(rolesConfig),
    logger: silentLogger,
    messages: createMessageResolver({}),
  });
  const guard = createGuardMiddleware(guardEvaluator);
  const handler = createInteractionHandler({
    app,
    appMiddleware: [],
    guard,
    guardEvaluator,
    logger: silentLogger,
    ...dispatcherOptions,
  });
  return { app, handler };
}

describe('dispatcher + middleware + guards', () => {
  it('ミドルウェアが app → コマンド の順に実行され、ctx が execute に渡る', async () => {
    const order: string[] = [];
    const appMw: Middleware = async (ctx, next) => {
      order.push('app');
      ctx.state.fromApp = true;
      await next();
    };
    const { app, handler } = setup({ appMiddleware: [appMw] });
    let seenCtx: CommandContext | undefined;
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        use: [
          async (_ctx, next) => {
            order.push('command');
            await next();
          },
        ],
        execute: async (_interaction: ChatInputCommandInteraction, ctx: CommandContext) => {
          order.push('execute');
          seenCtx = ctx;
        },
      }),
    );
    const { fake } = fakeInteraction(app, { locale: 'ja' });
    await handler(fake as unknown as Interaction);
    assert.deepEqual(order, ['app', 'command', 'execute']);
    assert.equal(seenCtx?.state.fromApp, true);
    assert.equal(seenCtx?.locale, 'ja');
    assert.equal(seenCtx?.commandName, 'test');
    app.client.destroy();
  });

  it('クールダウン中は標準文面（日本語）で拒否し、execute は走らない', async () => {
    const { app, handler } = setup();
    let executions = 0;
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        cooldown: 60,
        execute: async () => {
          executions += 1;
        },
      }),
    );
    const first = fakeInteraction(app, { locale: 'ja' });
    await handler(first.fake as unknown as Interaction);
    const second = fakeInteraction(app, { locale: 'ja' });
    await handler(second.fake as unknown as Interaction);
    assert.equal(executions, 1);
    assert.equal(second.replies.length, 1);
    assert.match(second.replies[0]?.content ?? '', /あと \d+ 秒/);
    app.client.destroy();
  });

  it('権限がなければ拒否し、あれば実行する', async () => {
    const { app, handler } = setup();
    let executions = 0;
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        permissions: ['ManageMessages'],
        execute: async () => {
          executions += 1;
        },
      }),
    );
    const denied = fakeInteraction(app, { hasPermission: false, locale: 'en-US' });
    await handler(denied.fake as unknown as Interaction);
    assert.equal(executions, 0);
    assert.match(denied.replies[0]?.content ?? '', /do not have permission/);
    const allowed = fakeInteraction(app, { hasPermission: true });
    await handler(allowed.fake as unknown as Interaction);
    assert.equal(executions, 1);
    app.client.destroy();
  });

  it('guildOnly は DM で拒否し、roles は役職のないユーザーを拒否する', async () => {
    const { app, handler } = setup({}, { admin: ['admin-1'], owner: ['owner-1'] });
    let executions = 0;
    const counting = async () => {
      executions += 1;
    };
    app.client.commands.set('test', makeCommand({ name: 'test', guildOnly: true, execute: counting }));
    const dm = fakeInteraction(app, { inGuild: false });
    await handler(dm.fake as unknown as Interaction);
    assert.equal(executions, 0);
    assert.match(dm.replies[0]?.content ?? '', /only be used in a server/);

    app.client.commands.set('test', makeCommand({ name: 'test', roles: ['admin'], execute: counting }));
    const stranger = fakeInteraction(app, { userId: 'someone' });
    await handler(stranger.fake as unknown as Interaction);
    assert.equal(executions, 0);
    assert.match(stranger.replies[0]?.content ?? '', /role required/);
    const admin = fakeInteraction(app, { userId: 'admin-1' });
    await handler(admin.fake as unknown as Interaction);
    assert.equal(executions, 1);

    // 複数の役職を並べた場合は、いずれか1つを持っていれば通る
    app.client.commands.set('test', makeCommand({ name: 'test', roles: ['admin', 'owner'], execute: counting }));
    const owner = fakeInteraction(app, { userId: 'owner-1' });
    await handler(owner.fake as unknown as Interaction);
    assert.equal(executions, 2);

    // 未定義の役職名は安全のため全員拒否する
    app.client.commands.set('test', makeCommand({ name: 'test', roles: ['no-such-role'], execute: counting }));
    const adminAgain = fakeInteraction(app, { userId: 'admin-1' });
    await handler(adminAgain.fake as unknown as Interaction);
    assert.equal(executions, 2);
    app.client.destroy();
  });

  it('dmOnly はサーバー内で拒否し、DM で実行する', async () => {
    const { app, handler } = setup();
    let executions = 0;
    const counting = async () => {
      executions += 1;
    };
    app.client.commands.set('test', makeCommand({ name: 'test', dmOnly: true, execute: counting }));
    const guild = fakeInteraction(app, {});
    await handler(guild.fake as unknown as Interaction);
    assert.equal(executions, 0);
    assert.match(guild.replies[0]?.content ?? '', /only be used in DMs/);

    const dm = fakeInteraction(app, { inGuild: false, locale: 'ja' });
    await handler(dm.fake as unknown as Interaction);
    assert.equal(executions, 1);

    // サーバー内では日本語の文面でも拒否する
    const guildJa = fakeInteraction(app, { locale: 'ja' });
    await handler(guildJa.fake as unknown as Interaction);
    assert.equal(executions, 1);
    assert.match(guildJa.replies[0]?.content ?? '', /DMでのみ使用できます/);
    app.client.destroy();
  });

  it('permissions は DM で拒否するが、allowInDm では DM のチェックを素通りする', async () => {
    const { app, handler } = setup();
    let executions = 0;
    const counting = async () => {
      executions += 1;
    };
    app.client.commands.set(
      'test',
      makeCommand({ name: 'test', permissions: ['ManageMessages'], execute: counting }),
    );
    const dm = fakeInteraction(app, { inGuild: false, noMemberPermissions: true });
    await handler(dm.fake as unknown as Interaction);
    assert.equal(executions, 0);
    assert.match(dm.replies[0]?.content ?? '', /do not have permission/);

    app.client.commands.set(
      'test',
      makeCommand({ name: 'test', permissions: ['ManageMessages'], allowInDm: true, execute: counting }),
    );
    const dmAllowed = fakeInteraction(app, { inGuild: false, noMemberPermissions: true });
    await handler(dmAllowed.fake as unknown as Interaction);
    assert.equal(executions, 1);

    // guildOnly が付いている場合は allowInDm より guildOnly が優先される
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        permissions: ['ManageMessages'],
        allowInDm: true,
        guildOnly: true,
        execute: counting,
      }),
    );
    const dmGuildOnly = fakeInteraction(app, { inGuild: false, noMemberPermissions: true });
    await handler(dmGuildOnly.fake as unknown as Interaction);
    assert.equal(executions, 1);
    app.client.destroy();
  });

  it('guildRoles はサーバーのロールで判定し、allowedUsers はユーザーで判定する', async () => {
    const { app, handler } = setup({}, { admin: ['admin-1'] });
    let executions = 0;
    const counting = async () => {
      executions += 1;
    };

    // guildRoles: ロールを持っていないメンバーは拒否、持っていれば実行
    app.client.commands.set(
      'test',
      makeCommand({ name: 'test', guildRoles: ['role-mod'], execute: counting }),
    );
    const noRole = fakeInteraction(app, { memberRoles: ['role-other'] });
    await handler(noRole.fake as unknown as Interaction);
    assert.equal(executions, 0);
    assert.match(noRole.replies[0]?.content ?? '', /role required/);
    const withRole = fakeInteraction(app, { memberRoles: ['role-mod', 'role-other'] });
    await handler(withRole.fake as unknown as Interaction);
    assert.equal(executions, 1);
    // DM（member がいない）では guildRoles を満たせない
    const dm = fakeInteraction(app, { inGuild: false, noMemberPermissions: true });
    await handler(dm.fake as unknown as Interaction);
    assert.equal(executions, 1);

    // allowedUsers: 指定外のユーザーは拒否、指定したユーザーは実行
    app.client.commands.set(
      'test',
      makeCommand({ name: 'test', allowedUsers: ['vip-1'], execute: counting }),
    );
    const stranger = fakeInteraction(app, { userId: 'someone' });
    await handler(stranger.fake as unknown as Interaction);
    assert.equal(executions, 1);
    assert.match(stranger.replies[0]?.content ?? '', /do not have permission/);
    const vip = fakeInteraction(app, { userId: 'vip-1' });
    await handler(vip.fake as unknown as Interaction);
    assert.equal(executions, 2);

    // roles と guildRoles を両方書いたら、両方満たす必要がある（AND）
    app.client.commands.set(
      'test',
      makeCommand({ name: 'test', roles: ['admin'], guildRoles: ['role-mod'], execute: counting }),
    );
    const botAdminOnly = fakeInteraction(app, { userId: 'admin-1', memberRoles: [] });
    await handler(botAdminOnly.fake as unknown as Interaction);
    assert.equal(executions, 2);
    const both = fakeInteraction(app, { userId: 'admin-1', memberRoles: ['role-mod'] });
    await handler(both.fake as unknown as Interaction);
    assert.equal(executions, 3);
    app.client.destroy();
  });

  it('folderGuards はコマンド自身のガードと別々に判定される（両方必要）', async () => {
    const { app, handler } = setup({}, { admin: ['both-1', 'admin-only'], mod: ['both-1'] });
    let executions = 0;
    const counting = async () => {
      executions += 1;
    };
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        folderGuards: [{ roles: ['admin'] }],
        roles: ['mod'],
        execute: counting,
      }),
    );
    // フォルダ層（admin）だけではコマンド自身の mod が足りない
    const adminOnly = fakeInteraction(app, { userId: 'admin-only' });
    await handler(adminOnly.fake as unknown as Interaction);
    assert.equal(executions, 0);
    // 両方の役職を持つユーザーだけが実行できる
    const both = fakeInteraction(app, { userId: 'both-1' });
    await handler(both.fake as unknown as Interaction);
    assert.equal(executions, 1);
    app.client.destroy();
  });

  it('guildRolesOrAbove は下限ロール以上の順位のロールで通過する', async () => {
    const { app, handler } = setup();
    let executions = 0;
    const counting = async () => {
      executions += 1;
    };
    // guildRolesOrAbove: 下限ロール以上の順位のロールを持っていれば通過
    app.client.commands.set(
      'test',
      makeCommand({ name: 'test', guildRolesOrAbove: ['role-mod'], execute: counting }),
    );
    const positions = { 'role-mod': 5, 'role-high': 10, 'role-low': 1 };
    const above = fakeInteraction(app, { memberRoles: ['role-high'], guildRolePositions: positions });
    await handler(above.fake as unknown as Interaction);
    assert.equal(executions, 1);
    const atFloor = fakeInteraction(app, { memberRoles: ['role-mod'], guildRolePositions: positions });
    await handler(atFloor.fake as unknown as Interaction);
    assert.equal(executions, 2);
    const below = fakeInteraction(app, { memberRoles: ['role-low'], guildRolePositions: positions });
    await handler(below.fake as unknown as Interaction);
    assert.equal(executions, 2);
    assert.match(below.replies[0]?.content ?? '', /role required/);
    // 下限ロール自体がサーバーに無い場合は満たせない
    const noFloor = fakeInteraction(app, {
      memberRoles: ['role-high'],
      guildRolePositions: { 'role-high': 10 },
    });
    await handler(noFloor.fake as unknown as Interaction);
    assert.equal(executions, 2);
    app.client.destroy();
  });

  it('anyOf はいずれか1つの組を満たせば通過し、自身のフィールドとは AND になる', async () => {
    const { app, handler } = setup({}, { admin: ['admin-1'] });
    let executions = 0;
    const counting = async () => {
      executions += 1;
    };
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        anyOf: [{ roles: ['admin'] }, { permissions: ['ManageMessages'] }],
        execute: counting,
      }),
    );
    // 役職の組で通過
    const byRole = fakeInteraction(app, { userId: 'admin-1', hasPermission: false });
    await handler(byRole.fake as unknown as Interaction);
    assert.equal(executions, 1);
    // 権限の組で通過
    const byPerm = fakeInteraction(app, { userId: 'someone', hasPermission: true });
    await handler(byPerm.fake as unknown as Interaction);
    assert.equal(executions, 2);
    // どちらも満たさない場合は、最初の組の拒否理由（役職不足）で拒否される
    const neither = fakeInteraction(app, { userId: 'someone', hasPermission: false });
    await handler(neither.fake as unknown as Interaction);
    assert.equal(executions, 2);
    assert.match(neither.replies[0]?.content ?? '', /role required/);

    // 自身の guildOnly とは AND: anyOf を満たしても DM では実行できない
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        guildOnly: true,
        anyOf: [{ roles: ['admin'] }],
        execute: counting,
      }),
    );
    const dm = fakeInteraction(app, { userId: 'admin-1', inGuild: false, noMemberPermissions: true });
    await handler(dm.fake as unknown as Interaction);
    assert.equal(executions, 2);
    app.client.destroy();
  });

  it('execute の例外は標準文面で応答し、onError が呼ばれる', async () => {
    const errors: unknown[] = [];
    const { app, handler } = setup({
      onError: (error) => {
        errors.push(error);
      },
    });
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        execute: async () => {
          throw new Error('boom');
        },
      }),
    );
    const { fake, replies } = fakeInteraction(app, { locale: 'ja' });
    await handler(fake as unknown as Interaction);
    assert.equal(errors.length, 1);
    assert.match(replies[0]?.content ?? '', /エラーが発生しました/);
    app.client.destroy();
  });

  it('文面カタログの上書きが効く', async () => {
    const { app, handler } = setup({
      messages: { catalogs: { ja: { commandError: 'カスタムエラー' } } },
    });
    app.client.commands.set(
      'test',
      makeCommand({
        name: 'test',
        execute: async () => {
          throw new Error('boom');
        },
      }),
    );
    const { fake, replies } = fakeInteraction(app, { locale: 'ja' });
    await handler(fake as unknown as Interaction);
    assert.equal(replies[0]?.content, 'カスタムエラー');
    app.client.destroy();
  });
});
