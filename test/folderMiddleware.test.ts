import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SlashCommandBuilder, type Interaction } from 'discord.js';
import type { Command } from '../src/client.js';
import type { Middleware } from '../src/context.js';
import { createInteractionHandler } from '../src/dispatcher.js';
import { createFramework } from '../src/framework.js';
import { createGuardEvaluator, createGuardMiddleware } from '../src/guards.js';
import { loadCommandModules } from '../src/loader.js';
import type { Logger } from '../src/logger.js';
import { createMessageResolver } from '../src/messages.js';
import { RoleRegistry } from '../src/roles.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };
const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'folder-middleware',
  'commands',
);
const brokenDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'folder-middleware-broken',
  'commands',
);
const rootDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'folder-root',
  'commands',
);

describe('フォルダ単位のミドルウェア（_middleware.ts）', () => {
  it('配下のコマンドに外側から順に folderMiddleware が付く', async () => {
    const loaded = await loadCommandModules(fixturesDir, silentLogger);
    const byName = new Map(loaded.map(({ command }) => [command.data.name, command as Command]));

    const open = byName.get('fixture-open');
    assert.ok(open);
    assert.equal(open.folderMiddleware, undefined);

    const panel = byName.get('fixture-panel');
    assert.ok(panel);
    assert.deepEqual(
      (panel.folderMiddleware ?? []).map((mw) => mw.name),
      ['mwAdmin'],
    );

    const leaf = byName.get('fixture-leaf');
    assert.ok(leaf);
    assert.deepEqual(
      (leaf.folderMiddleware ?? []).map((mw) => mw.name),
      ['mwAdmin', 'mwDeep'],
    );
  });

  it('commands 直下の _guard.ts / _middleware.ts は全体（サブフォルダ含む）に効く', async () => {
    const loaded = await loadCommandModules(rootDir, silentLogger);
    const byName = new Map(loaded.map(({ command }) => [command.data.name, command as Command]));

    for (const name of ['fixture-root-plain', 'fixture-root-leaf']) {
      const command = byName.get(name);
      assert.ok(command, name);
      assert.equal(command.folderGuards?.length, 1);
      assert.deepEqual(
        (command.folderMiddleware ?? []).map((mw) => mw.name),
        ['mwRoot'],
      );
    }
  });

  it('壊れた _middleware.ts があるフォルダのコマンドは読み込まれない（fail-closed）', async () => {
    const loaded = await loadCommandModules(brokenDir, silentLogger);
    assert.equal(
      loaded.some(({ command }) => command.data.name === 'fixture-secret'),
      false,
    );
  });

  it('実行順序は app → フォルダ → コマンド個別 → 本体 になる', async () => {
    const app = createFramework({ token: 'dummy-token', logger: silentLogger });
    const evaluator = createGuardEvaluator({
      roles: new RoleRegistry({}),
      logger: silentLogger,
      messages: createMessageResolver({}),
    });
    const order: string[] = [];
    const record =
      (label: string): Middleware =>
      async (_ctx, next) => {
        order.push(label);
        await next();
      };
    const handler = createInteractionHandler({
      app,
      appMiddleware: [record('app')],
      guard: createGuardMiddleware(evaluator),
      guardEvaluator: evaluator,
      logger: silentLogger,
    });
    const command: Command = {
      data: new SlashCommandBuilder().setName('ordered').setDescription('ordered'),
      folderMiddleware: [record('folder')],
      use: [record('command')],
      execute: async () => {
        order.push('execute');
      },
    };
    app.client.commands.set('ordered', command);

    const fake = {
      isChatInputCommand: () => true,
      isContextMenuCommand: () => false,
      isAutocomplete: () => false,
      isMessageComponent: () => false,
      isModalSubmit: () => false,
      commandName: 'ordered',
      locale: 'en',
      user: { id: 'user-1' },
      memberPermissions: { has: () => true },
      member: null,
      guild: null,
      inGuild: () => true,
      guildId: 'guild-1',
      replied: false,
      deferred: false,
      client: app.client,
      reply: async () => {},
      followUp: async () => {},
    };
    await handler(fake as unknown as Interaction);
    assert.deepEqual(order, ['app', 'folder', 'command', 'execute']);
  });
});
