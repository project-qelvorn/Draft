import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  SlashCommandBuilder,
  type Interaction,
} from 'discord.js';
import type { Command, ContextMenuCommand } from '../src/client.js';
import { defineComponent } from '../src/define.js';
import { createInteractionHandler, type DispatcherOptions } from '../src/dispatcher.js';
import { createFramework, type DraftApp } from '../src/framework.js';
import { createGuardEvaluator, createGuardMiddleware } from '../src/guards.js';
import type { Logger } from '../src/logger.js';
import { createMessageResolver } from '../src/messages.js';
import { RoleRegistry, type RolesConfig } from '../src/roles.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };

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

interface FakeBase {
  userId?: string;
  guildId?: string;
}

function baseFake(app: DraftApp, options: FakeBase = {}) {
  const replies: { content?: string }[] = [];
  const fake = {
    isChatInputCommand: () => false,
    isContextMenuCommand: () => false,
    isAutocomplete: () => false,
    isMessageComponent: () => false,
    isModalSubmit: () => false,
    locale: 'en',
    user: { id: options.userId ?? 'user-1' },
    memberPermissions: { has: () => true },
    member: null as unknown,
    guild: null as unknown,
    inGuild: () => true,
    guildId: options.guildId ?? 'guild-1',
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

describe('サブコマンド', () => {
  function subcommandInteraction(
    app: DraftApp,
    sub: string,
    group: string | null = null,
    userId = 'user-1',
  ) {
    const { fake, replies } = baseFake(app, { userId });
    const interaction = {
      ...fake,
      isChatInputCommand: () => true,
      commandName: 'ticket',
      options: {
        getSubcommandGroup: () => group,
        getSubcommand: () => sub,
      },
    };
    return { interaction: interaction as unknown as Interaction, replies };
  }

  it('サブコマンド名で振り分けられ、グループは "グループ.名前" で引ける', async () => {
    const { app, handler } = setup();
    const calls: string[] = [];
    const command: Command = {
      data: new SlashCommandBuilder().setName('ticket').setDescription('ticket'),
      subcommands: {
        create: async () => {
          calls.push('create');
        },
        'mod.ban': async () => {
          calls.push('mod.ban');
        },
      },
    };
    app.client.commands.set('ticket', command);

    const first = subcommandInteraction(app, 'create');
    await handler(first.interaction);
    const second = subcommandInteraction(app, 'ban', 'mod');
    await handler(second.interaction);
    assert.deepEqual(calls, ['create', 'mod.ban']);
  });

  it('オブジェクト形式のサブコマンドは、専用ガードが追加の層として効く', async () => {
    const { app, handler } = setup({}, { admin: ['boss'] });
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('ticket').setDescription('ticket'),
      subcommands: {
        close: {
          roles: ['admin'],
          execute: async () => {
            executed += 1;
          },
        },
      },
    };
    app.client.commands.set('ticket', command);

    const denied = subcommandInteraction(app, 'close', null, 'user-1');
    await handler(denied.interaction);
    assert.equal(executed, 0);
    assert.match(denied.replies[0]?.content ?? '', /do not have the role/);

    const allowed = subcommandInteraction(app, 'close', null, 'boss');
    await handler(allowed.interaction);
    assert.equal(executed, 1);
  });
});

describe('autocomplete', () => {
  it('対象コマンドの autocomplete が呼ばれ、例外時は空の候補で応答する', async () => {
    const { app, handler } = setup();
    let called = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('search').setDescription('search'),
      execute: async () => {},
      autocomplete: async () => {
        called += 1;
        throw new Error('boom');
      },
    };
    app.client.commands.set('search', command);

    const { fake } = baseFake(app);
    let respondedWith: unknown = null;
    const interaction = {
      ...fake,
      isAutocomplete: () => true,
      commandName: 'search',
      options: {
        getSubcommandGroup: () => null,
        getSubcommand: () => null,
      },
      responded: false,
      respond: async (choices: unknown) => {
        respondedWith = choices;
      },
    };
    await handler(interaction as unknown as Interaction);
    assert.equal(called, 1);
    assert.deepEqual(respondedWith, []);
  });
});

describe('コンポーネント', () => {
  function buttonInteraction(app: DraftApp, customId: string, userId = 'user-1') {
    const { fake, replies } = baseFake(app, { userId });
    const interaction = {
      ...fake,
      isMessageComponent: () => true,
      customId,
    };
    return { interaction: interaction as unknown as Interaction, replies };
  }

  it('customId の完全一致と前方一致（長い接頭辞優先）で振り分けられる', async () => {
    const { app, handler } = setup();
    const calls: string[] = [];
    app.client.components.push(
      defineComponent({
        customIdPrefix: 'ticket:',
        execute: async () => {
          calls.push('prefix-short');
        },
      }),
      defineComponent({
        customIdPrefix: 'ticket:close:',
        execute: async () => {
          calls.push('prefix-long');
        },
      }),
      defineComponent({
        customId: 'ticket:close:1',
        execute: async () => {
          calls.push('exact');
        },
      }),
    );

    await handler(buttonInteraction(app, 'ticket:close:1').interaction);
    await handler(buttonInteraction(app, 'ticket:close:2').interaction);
    await handler(buttonInteraction(app, 'ticket:open').interaction);
    assert.deepEqual(calls, ['exact', 'prefix-long', 'prefix-short']);
  });

  it('登録のない customId は黙って無視され、ガードはコンポーネントにも効く', async () => {
    const { app, handler } = setup();
    let executed = 0;
    app.client.components.push(
      defineComponent({
        customId: 'secret-button',
        allowedUsers: ['boss'],
        execute: async () => {
          executed += 1;
        },
      }),
    );

    const unknown = buttonInteraction(app, 'something-else');
    await handler(unknown.interaction);
    assert.equal(unknown.replies.length, 0);

    const denied = buttonInteraction(app, 'secret-button', 'user-1');
    await handler(denied.interaction);
    assert.equal(executed, 0);
    assert.match(denied.replies[0]?.content ?? '', /do not have permission/);

    const allowed = buttonInteraction(app, 'secret-button', 'boss');
    await handler(allowed.interaction);
    assert.equal(executed, 1);
  });
});

describe('クールダウン（オブジェクト形式）', () => {
  function chatInteraction(app: DraftApp, userId: string, guildId = 'guild-1') {
    const { fake, replies } = baseFake(app, { userId, guildId });
    const interaction = {
      ...fake,
      isChatInputCommand: () => true,
      commandName: 'limited',
    };
    return { interaction: interaction as unknown as Interaction, replies };
  }

  it('limit と windowSeconds で「窓の中の回数」を数える', async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('limited').setDescription('limited'),
      cooldown: { limit: 3, windowSeconds: 60 },
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('limited', command);

    for (let i = 0; i < 3; i++) {
      await handler(chatInteraction(app, 'user-1').interaction);
    }
    assert.equal(executed, 3);

    const fourth = chatInteraction(app, 'user-1');
    await handler(fourth.interaction);
    assert.equal(executed, 3);
    assert.match(fourth.replies[0]?.content ?? '', /second/);
  });

  it("scope: 'guildUser' ではサーバーごとにそのユーザーを数える", async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('limited').setDescription('limited'),
      cooldown: { limit: 2, windowSeconds: 60, scope: 'guildUser' },
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('limited', command);

    await handler(chatInteraction(app, 'user-a', 'guild-1').interaction);
    await handler(chatInteraction(app, 'user-a', 'guild-1').interaction);
    assert.equal(executed, 2);

    // 同じサーバーでは上限に達している
    const third = chatInteraction(app, 'user-a', 'guild-1');
    await handler(third.interaction);
    assert.equal(executed, 2);
    assert.match(third.replies[0]?.content ?? '', /second/);

    // 別のサーバーでは同じユーザーでも数え直しになる
    await handler(chatInteraction(app, 'user-a', 'guild-2').interaction);
    assert.equal(executed, 3);

    // 同じサーバーの別ユーザーにも影響しない
    await handler(chatInteraction(app, 'user-b', 'guild-1').interaction);
    assert.equal(executed, 4);
  });

  it("scope: 'guild' ではサーバー全体で共有され、別のサーバーには影響しない", async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('limited').setDescription('limited'),
      cooldown: { limit: 2, windowSeconds: 60, scope: 'guild' },
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('limited', command);

    await handler(chatInteraction(app, 'user-a', 'guild-1').interaction);
    await handler(chatInteraction(app, 'user-a', 'guild-1').interaction);
    assert.equal(executed, 2);

    // 同じサーバーの別ユーザーは、サーバー単位の上限に引っかかる
    const other = chatInteraction(app, 'user-b', 'guild-1');
    await handler(other.interaction);
    assert.equal(executed, 2);
    assert.match(other.replies[0]?.content ?? '', /second/);

    // 別のサーバーでは数え直しになる
    await handler(chatInteraction(app, 'user-b', 'guild-2').interaction);
    assert.equal(executed, 3);
  });
});

describe('クールダウンの解決関数と複数の上限', () => {
  function chatInteraction(app: DraftApp, userId: string, guildId = 'guild-1') {
    const { fake, replies } = baseFake(app, { userId, guildId });
    const interaction = {
      ...fake,
      isChatInputCommand: () => true,
      commandName: 'limited',
    };
    return { interaction: interaction as unknown as Interaction, replies };
  }

  it('解決関数でサーバーごとに上限を変え、undefined で無効化できる', async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('limited').setDescription('limited'),
      cooldown: ({ guildId }) => (guildId === 'guild-1' ? { limit: 1, windowSeconds: 60 } : undefined),
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('limited', command);

    await handler(chatInteraction(app, 'user-1', 'guild-1').interaction);
    assert.equal(executed, 1);
    await handler(chatInteraction(app, 'user-1', 'guild-1').interaction);
    assert.equal(executed, 1);

    // guild-2 では解決関数が undefined を返すため、制限なし
    await handler(chatInteraction(app, 'user-1', 'guild-2').interaction);
    await handler(chatInteraction(app, 'user-1', 'guild-2').interaction);
    assert.equal(executed, 3);
  });

  it('配列で複数の上限を同時に課せる（それぞれ独立に数える）', async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('limited').setDescription('limited'),
      cooldown: [
        { limit: 2, windowSeconds: 60 },
        { limit: 3, windowSeconds: 60, scope: 'guild' },
      ],
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('limited', command);

    await handler(chatInteraction(app, 'user-a').interaction);
    await handler(chatInteraction(app, 'user-a').interaction);
    assert.equal(executed, 2);
    // user-a は自分の上限（2回）に達する
    await handler(chatInteraction(app, 'user-a').interaction);
    assert.equal(executed, 2);
    // user-b は自分の上限には達していないが、サーバー全体の上限（3回）で止まるのは2回目
    await handler(chatInteraction(app, 'user-b').interaction);
    assert.equal(executed, 3);
    await handler(chatInteraction(app, 'user-b').interaction);
    assert.equal(executed, 3);
  });
});

describe('クールダウンの保存先（CooldownStore）', () => {
  it('ストアを共有すれば、評価器を作り直しても（再起動相当）記録が残る', async () => {
    const backing = new Map<string, number[]>();
    const store = {
      async get(key: string) {
        return backing.get(key);
      },
      async set(key: string, timestamps: readonly number[]) {
        backing.set(key, [...timestamps]);
      },
    };

    const build = () => {
      const app = createFramework({ token: 'dummy-token', logger: silentLogger });
      const evaluator = createGuardEvaluator({
        roles: new RoleRegistry({}),
        logger: silentLogger,
        messages: createMessageResolver({}),
        cooldownStore: store,
      });
      const handler = createInteractionHandler({
        app,
        appMiddleware: [],
        guard: createGuardMiddleware(evaluator),
        guardEvaluator: evaluator,
        logger: silentLogger,
      });
      let executed = 0;
      const command: Command = {
        data: new SlashCommandBuilder().setName('limited').setDescription('limited'),
        cooldown: 60,
        execute: async () => {
          executed += 1;
        },
      };
      app.client.commands.set('limited', command);
      return { app, handler, count: () => executed };
    };

    const first = build();
    const run = async (session: ReturnType<typeof build>) => {
      const { fake } = baseFake(session.app, {});
      await session.handler({ ...fake, isChatInputCommand: () => true, commandName: 'limited' } as unknown as Interaction);
    };

    await run(first);
    assert.equal(first.count(), 1);

    // 評価器とハンドラを作り直しても、同じストアを見ているためクールダウンが効く
    const second = build();
    await run(second);
    assert.equal(second.count(), 0);
  });
});

describe('ID 一覧の解決関数（DB 駆動）', () => {
  it('allowedUsers に関数を渡すと、実行のたびに解決される', async () => {
    const { app, handler } = setup();
    let executed = 0;
    let allowed = ['user-ok'];
    const command: Command = {
      data: new SlashCommandBuilder().setName('dynamic').setDescription('dynamic'),
      allowedUsers: async () => allowed,
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('dynamic', command);

    const run = async (userId: string) => {
      const { fake } = baseFake(app, { userId });
      await handler({ ...fake, isChatInputCommand: () => true, commandName: 'dynamic' } as unknown as Interaction);
    };

    await run('user-ok');
    assert.equal(executed, 1);
    await run('user-ng');
    assert.equal(executed, 1);

    // 一覧が変われば（DB の更新に相当）次の実行から反映される
    allowed = ['user-ng'];
    await run('user-ng');
    assert.equal(executed, 2);
  });

  it('guildRoles の解決関数で、サーバーごとに違うロールを要求できる', async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('dynamic').setDescription('dynamic'),
      guildRoles: ({ guildId }) => (guildId === 'guild-1' ? ['role-1'] : ['role-2']),
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('dynamic', command);

    const run = async (guildId: string, roleId: string) => {
      const { fake } = baseFake(app, { guildId });
      const interaction = {
        ...fake,
        member: { roles: { cache: new Map([[roleId, {}]]) } },
        isChatInputCommand: () => true,
        commandName: 'dynamic',
      };
      await handler(interaction as unknown as Interaction);
    };

    await run('guild-1', 'role-1');
    assert.equal(executed, 1);
    // guild-2 では role-2 が必要で、role-1 では通らない
    await run('guild-2', 'role-1');
    assert.equal(executed, 1);
    await run('guild-2', 'role-2');
    assert.equal(executed, 2);
  });
});

describe('述語フィールド authorize', () => {
  it('サーバー × ユーザーの認可を述語で判定できる', async () => {
    const { app, handler } = setup();
    let executed = 0;
    // DB の認可表の代わり（guildId × userId で許可が決まる）
    const grants = new Set(['guild-1:user-1']);
    const command: Command = {
      data: new SlashCommandBuilder().setName('pred').setDescription('pred'),
      authorize: async ({ guildId, user }) => grants.has(`${guildId}:${user.id}`),
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('pred', command);

    const run = async (userId: string, guildId: string) => {
      const { fake } = baseFake(app, { userId, guildId });
      await handler({ ...fake, isChatInputCommand: () => true, commandName: 'pred' } as unknown as Interaction);
    };

    await run('user-1', 'guild-1');
    assert.equal(executed, 1);
    await run('user-1', 'guild-2');
    assert.equal(executed, 1);
    await run('user-2', 'guild-1');
    assert.equal(executed, 1);
  });

  it('解決情報の roleIds で、実行者のサーバーロールを述語から参照できる', async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('pred').setDescription('pred'),
      authorize: ({ roleIds }) => roleIds.includes('role-9'),
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('pred', command);

    const run = async (roleIds: string[]) => {
      const { fake } = baseFake(app, {});
      const interaction = {
        ...fake,
        member: { roles: { cache: new Map(roleIds.map((id) => [id, {}])) } },
        isChatInputCommand: () => true,
        commandName: 'pred',
      };
      await handler(interaction as unknown as Interaction);
    };

    await run(['role-9']);
    assert.equal(executed, 1);
    await run(['role-1']);
    assert.equal(executed, 1);
  });

  it('anyOf の組の中でも使える', async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('pred').setDescription('pred'),
      anyOf: [{ authorize: () => false }, { allowedUsers: ['user-1'] }],
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('pred', command);

    const run = async (userId: string) => {
      const { fake } = baseFake(app, { userId });
      await handler({ ...fake, isChatInputCommand: () => true, commandName: 'pred' } as unknown as Interaction);
    };

    await run('user-1');
    assert.equal(executed, 1);
    await run('user-2');
    assert.equal(executed, 1);
  });
});

describe('全体ガード（globalGuard）', () => {
  it('コンポーネントにも最外層として効く', async () => {
    const { app, handler } = setup({ globalGuard: { allowedUsers: ['user-1'] } });
    let executed = 0;
    const component: Component = {
      customId: 'gbtn',
      execute: async () => {
        executed += 1;
      },
    };
    app.client.components.push(component);

    const run = async (userId: string) => {
      const { fake, replies } = baseFake(app, { userId });
      await handler({ ...fake, isMessageComponent: () => true, customId: 'gbtn' } as unknown as Interaction);
      return replies;
    };

    await run('user-1');
    assert.equal(executed, 1);
    const denied = await run('user-2');
    assert.equal(executed, 1);
    assert.match(denied[0]?.content ?? '', /permission/);
  });

  it('コマンドでは guildOnly の全体ガードが DM を拒否する', async () => {
    const app = createFramework({ token: 'dummy-token', logger: silentLogger });
    const evaluator = createGuardEvaluator({
      roles: new RoleRegistry({}),
      logger: silentLogger,
      messages: createMessageResolver({}),
    });
    const handler = createInteractionHandler({
      app,
      appMiddleware: [],
      guard: createGuardMiddleware(evaluator, { guildOnly: true }),
      guardEvaluator: evaluator,
      globalGuard: { guildOnly: true },
      logger: silentLogger,
    });
    let executed = 0;
    const command: Command = {
      data: new SlashCommandBuilder().setName('anywhere').setDescription('anywhere'),
      execute: async () => {
        executed += 1;
      },
    };
    app.client.commands.set('anywhere', command);

    const run = async (inGuild: boolean) => {
      const { fake, replies } = baseFake(app, {});
      await handler({ ...fake, isChatInputCommand: () => true, commandName: 'anywhere', inGuild: () => inGuild } as unknown as Interaction);
      return replies;
    };

    const dm = await run(false);
    assert.equal(executed, 0);
    assert.match(dm[0]?.content ?? '', /server/);
    await run(true);
    assert.equal(executed, 1);
  });
});

describe('コンテキストメニューコマンド', () => {
  it('名前で振り分けられ、ガードも効く', async () => {
    const { app, handler } = setup();
    let executed = 0;
    const command: ContextMenuCommand = {
      data: new ContextMenuCommandBuilder().setName('Inspect').setType(ApplicationCommandType.User),
      allowedUsers: ['boss'],
      execute: async () => {
        executed += 1;
      },
    };
    app.client.contextMenuCommands.set('Inspect', command);

    const make = (userId: string) => {
      const { fake, replies } = baseFake(app, { userId });
      const interaction = {
        ...fake,
        isContextMenuCommand: () => true,
        commandName: 'Inspect',
      };
      return { interaction: interaction as unknown as Interaction, replies };
    };

    const denied = make('user-1');
    await handler(denied.interaction);
    assert.equal(executed, 0);
    assert.match(denied.replies[0]?.content ?? '', /do not have permission/);

    const allowed = make('boss');
    await handler(allowed.interaction);
    assert.equal(executed, 1);
  });
});
