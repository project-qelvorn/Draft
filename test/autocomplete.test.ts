import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SlashCommandBuilder, type Interaction } from 'discord.js';
import type { Command } from '../src/client.js';
import type { AutocompleteMiddleware } from '../src/context.js';
import { createInteractionHandler, type DispatcherOptions } from '../src/dispatcher.js';
import { createFramework, type DraftApp } from '../src/framework.js';
import { createGuardEvaluator } from '../src/guards.js';
import type { Logger } from '../src/logger.js';
import { createMessageResolver } from '../src/messages.js';
import { RoleRegistry } from '../src/roles.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };

function setup(dispatcherOptions: Partial<DispatcherOptions> = {}, roles: Record<string, string[]> = {}) {
  const app = createFramework({ token: 'dummy-token', logger: silentLogger });
  const guardEvaluator = createGuardEvaluator({
    roles: new RoleRegistry(roles), logger: silentLogger, messages: createMessageResolver({}),
  });
  const handler = createInteractionHandler({
    app, appMiddleware: [], autocompleteMiddleware: [], guardEvaluator, logger: silentLogger,
    ...dispatcherOptions,
  });
  return { app, handler };
}

function fakeAutocomplete(app: DraftApp, options: {
  userId?: string; inGuild?: boolean; hasPermission?: boolean;
  subcommand?: string | null; group?: string | null;
} = {}) {
  const responses: unknown[] = [];
  const fake = {
    isChatInputCommand: () => false, isContextMenuCommand: () => false, isAutocomplete: () => true,
    isMessageComponent: () => false, isModalSubmit: () => false,
    commandName: 'search', locale: 'en-US', user: { id: options.userId ?? 'user-1' },
    guildId: (options.inGuild ?? true) ? 'guild-1' : null,
    guild: (options.inGuild ?? true) ? { id: 'guild-1', roles: { cache: new Map() } } : null,
    member: null, memberPermissions: options.inGuild === false ? null : { has: () => options.hasPermission ?? true },
    inGuild: () => options.inGuild ?? true, client: app.client, responded: false,
    options: { getSubcommand: () => options.subcommand ?? null, getSubcommandGroup: () => options.group ?? null },
    respond: async (choices: unknown[]) => { responses.push(choices); fake.responded = true; },
  };
  return { fake, responses };
}

function makeCommand(partial: Partial<Command> = {}): Command {
  return { data: new SlashCommandBuilder().setName('search').setDescription('Search'), autocomplete: async () => {}, execute: async () => {}, ...partial };
}

describe('autocomplete middleware and guards', () => {
  it('runs app, folder, command, and handler middleware in order', async () => {
    const order: string[] = [];
    const appMw: AutocompleteMiddleware = async (_ctx, next) => { order.push('app'); await next(); };
    const folderMw: AutocompleteMiddleware = async (_ctx, next) => { order.push('folder'); await next(); };
    const commandMw: AutocompleteMiddleware = async (_ctx, next) => { order.push('command'); await next(); };
    const { app, handler } = setup({ autocompleteMiddleware: [appMw] });
    app.client.commands.set('search', makeCommand({ folderAutocompleteMiddleware: [folderMw], autocompleteUse: [commandMw], autocomplete: async () => { order.push('handler'); } }));
    const { fake } = fakeAutocomplete(app);
    await handler(fake as unknown as Interaction);
    assert.deepEqual(order, ['app', 'folder', 'command', 'handler']);
    assert.equal(fake.responded, true);
    app.client.destroy();
  });

  it('applies global, folder, command, and subcommand guards and returns empty choices on denial', async () => {
    const { app, handler } = setup({ globalGuard: { guildOnly: true } }, { admin: ['admin-user'], owner: ['owner-user'] });
    let executed = 0;
    app.client.commands.set('search', makeCommand({
      folderGuards: [{ roles: ['admin'] }], roles: ['admin'],
      subcommands: { private: { execute: async () => {}, roles: ['owner'] } },
      autocomplete: async () => { executed += 1; },
    }));
    const { fake, responses } = fakeAutocomplete(app, { userId: 'admin-user', subcommand: 'private' });
    await handler(fake as unknown as Interaction);
    assert.equal(executed, 0); assert.deepEqual(responses, [[]]);
    app.client.destroy();
  });

  it('does not consume command cooldown on repeated autocomplete requests', async () => {
    const { app, handler } = setup(); let executed = 0;
    app.client.commands.set('search', makeCommand({ cooldown: 60, autocomplete: async () => { executed += 1; } }));
    const first = fakeAutocomplete(app); const second = fakeAutocomplete(app);
    await handler(first.fake as unknown as Interaction); await handler(second.fake as unknown as Interaction);
    assert.equal(executed, 2); app.client.destroy();
  });

  it('returns empty choices when middleware short-circuits without responding', async () => {
    const { app, handler } = setup({ autocompleteMiddleware: [async () => {}] });
    app.client.commands.set('search', makeCommand({ autocomplete: async () => { assert.fail('handler must not run'); } }));
    const { fake, responses } = fakeAutocomplete(app);
    await handler(fake as unknown as Interaction);
    assert.deepEqual(responses, [[]]); app.client.destroy();
  });

  it('skips guard evaluation entirely when autocompleteGuard is false', async () => {
    const { app, handler } = setup({ globalGuard: { guildOnly: true } }, { admin: ['admin-user'] });
    let executed = 0;
    app.client.commands.set('search', makeCommand({
      roles: ['admin'], autocompleteGuard: false,
      autocomplete: async () => { executed += 1; },
    }));
    const { fake } = fakeAutocomplete(app, { userId: 'user-1', inGuild: false });
    await handler(fake as unknown as Interaction);
    assert.equal(executed, 1);
    app.client.destroy();
  });

  it('runs subcommand autocomplete middleware after its guard', async () => {
    const order: string[] = []; const { app, handler } = setup({}, { admin: ['admin-user'] });
    app.client.commands.set('search', makeCommand({
      subcommands: { private: { roles: ['admin'], execute: async () => {}, autocompleteUse: [async (_ctx, next) => { order.push('subcommand'); await next(); }] } },
      autocomplete: async () => { order.push('handler'); },
    }));
    const { fake } = fakeAutocomplete(app, { userId: 'admin-user', subcommand: 'private' });
    await handler(fake as unknown as Interaction);
    assert.deepEqual(order, ['subcommand', 'handler']); app.client.destroy();
  });
});