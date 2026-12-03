import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ContextMenuCommandBuilder, SlashCommandBuilder } from 'discord.js';
import { ApplicationCommandType, PermissionFlagsBits } from 'discord.js';
import type { BotEvent, Command, Component, ContextMenuCommand } from '../src/client.js';
import { createFramework } from '../src/framework.js';
import type { Logger } from '../src/logger.js';
import {
  loadCommandModules,
  prepareExplicitCommands,
  prepareExplicitComponents,
  prepareExplicitEvents,
  prepareExplicitTasks,
} from '../src/loader.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };
const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

function capturingLogger() {
  const warnings: string[] = [];
  const logger: Logger = {
    info: () => {},
    warn: (msg: string) => warnings.push(String(msg)),
    error: () => {},
  };
  return { logger, warnings };
}

function slashCommand(name: string, extra: Partial<Command> = {}): Command {
  return {
    data: new SlashCommandBuilder().setName(name).setDescription(`${name} の説明`),
    execute: () => {},
    ...extra,
  } as Command;
}

describe('明示登録（prepareExplicit*）', () => {
  it('コマンドの重複を検知し、permissions の表示連動が適用される', () => {
    const { logger, warnings } = capturingLogger();
    const loaded = prepareExplicitCommands(
      [
        slashCommand('ping', { permissions: ['Administrator'] }),
        slashCommand('ping'),
        {
          data: new ContextMenuCommandBuilder()
            .setName('ping')
            .setType(ApplicationCommandType.User),
          execute: () => {},
        } as ContextMenuCommand,
      ],
      logger,
    );
    // 同名でも種類が違えば共存し、同種の重複は後発が落ちる
    assert.equal(loaded.length, 2);
    assert.equal(warnings.length, 1);
    const ping = loaded[0]?.command as Command;
    assert.equal(
      ping.data.default_member_permissions,
      String(PermissionFlagsBits.Administrator),
    );
  });

  it('形式が不正なコマンドは警告してスキップする', () => {
    const { logger, warnings } = capturingLogger();
    const loaded = prepareExplicitCommands(
      [{ data: new SlashCommandBuilder().setName('x').setDescription('x') } as Command],
      logger,
    );
    assert.equal(loaded.length, 0);
    assert.equal(warnings.length, 1);
  });

  it('name の無いイベントは推論せず警告してスキップする', () => {
    const { logger, warnings } = capturingLogger();
    const loaded = prepareExplicitEvents(
      [
        { execute: () => {} } as BotEvent,
        { name: 'messageCreate', execute: () => {} } as BotEvent,
      ],
      logger,
    );
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0]?.event.name, 'messageCreate');
    assert.equal(warnings.length, 1);
  });

  it('customId の無いコンポーネントは推論せず警告してスキップし、重複も検知する', () => {
    const { logger, warnings } = capturingLogger();
    const loaded = prepareExplicitComponents(
      [
        { execute: () => {} } as Component,
        { customId: 'ok-button', execute: () => {} } as Component,
        { customId: 'ok-button', execute: () => {} } as Component,
        { customIdPrefix: 'ticket:', execute: () => {} } as Component,
      ],
      logger,
    );
    assert.equal(loaded.length, 2);
    assert.equal(warnings.length, 2);
  });

  it('タスクは関数だけを受け付け、関数でないものは警告してスキップする', () => {
    const { logger, warnings } = capturingLogger();
    const loaded = prepareExplicitTasks(
      [() => {}, 'not-a-function' as never],
      logger,
    );
    assert.equal(loaded.length, 1);
    assert.equal(warnings.length, 1);
  });
});

describe('明示登録とローダーの置き換え（DraftApp.start）', () => {
  async function startedApp(options: Parameters<typeof createFramework>[0]) {
    const app = createFramework({ logger: silentLogger, handleSignals: false, ...options });
    // ログインだけを差し替えて、登録処理そのものを実地に通す
    (app.client as unknown as { login: () => Promise<string> }).login = async () => 'dummy';
    await app.start();
    return app;
  }

  it('commands を指定すると Dir ローダーは使われず、明示したものだけが登録される', async () => {
    const app = await startedApp({
      token: 'dummy-token',
      commandsDir: path.join(fixturesDir, 'modules', 'commands'),
      eventsDir: path.join(fixturesDir, 'modules', 'events'),
      commands: [slashCommand('explicit-only')],
      events: [],
      components: [],
      tasks: [],
    });
    assert.deepEqual([...app.client.commands.keys()], ['explicit-only']);
    await app.stop();
  });

  it('空配列を指定すると0件になる（ローダーへフォールバックしない）', async () => {
    const app = await startedApp({
      token: 'dummy-token',
      commandsDir: path.join(fixturesDir, 'modules', 'commands'),
      eventsDir: path.join(fixturesDir, 'modules', 'events'),
      commands: [],
      events: [],
      components: [],
      tasks: [],
    });
    assert.equal(app.client.commands.size, 0);
    await app.stop();
  });

  it('イベント／コンポーネント／タスクも明示登録で動く', async () => {
    let eventRan = 0;
    let taskStarted = 0;
    let taskStopped = 0;
    const app = await startedApp({
      token: 'dummy-token',
      commandsDir: path.join(fixturesDir, 'modules', 'commands'),
      eventsDir: path.join(fixturesDir, 'modules', 'events'),
      commands: [],
      events: [
        {
          name: 'messageCreate',
          execute: () => {
            eventRan += 1;
          },
        },
      ],
      components: [{ customId: 'explicit-button', execute: () => {} }],
      tasks: [
        () => {
          taskStarted += 1;
          return () => {
            taskStopped += 1;
          };
        },
      ],
    });
    app.client.emit('messageCreate', {} as never);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(eventRan, 1);
    assert.equal(app.client.components.length, 1);
    assert.equal(app.client.components[0]?.customId, 'explicit-button');
    assert.equal(taskStarted, 1);
    await app.stop();
    assert.equal(taskStopped, 1);
  });
});

describe('ローダーによるサブコマンド部品の認識', () => {
  it('defineSubcommand 形式の部品は単体登録されず、親が import 組み立てできる', async () => {
    const { logger, warnings } = capturingLogger();
    const loaded = await loadCommandModules(path.join(fixturesDir, 'subcommand-parts'), logger);
    assert.equal(loaded.length, 1);
    const command = loaded[0]?.command as Command;
    assert.equal(command.data.name, 'admin');
    assert.deepEqual(Object.keys(command.subcommands ?? {}).sort(), ['ban', 'spec']);
    // 部品（admin-ban / admin-spec）については警告が出ない
    assert.ok(!warnings.some((w) => w.includes('admin-ban')));
    assert.ok(!warnings.some((w) => w.includes('admin-spec')));
    // 合図の無い brokenSpec は従来どおり警告対象
    assert.ok(warnings.some((w) => w.includes('brokenSpec')));
    // マーカー付き部品を subcommands レコードへそのまま入れても実行に影響しない
    const spec = command.subcommands?.spec as { execute?: unknown; roles?: string[] };
    assert.equal(typeof spec?.execute, 'function');
    assert.deepEqual(spec?.roles, ['admin']);
  });
});

describe('部品マーカー（definePart）', () => {
  it('マーカーは non-enumerable で、spread に漏れない', async () => {
    const { definePart, isDraftPart, PART_MARKER } = await import('../src/define.js');
    const part = definePart({ execute: () => {}, roles: ['admin'] });
    assert.equal(isDraftPart(part), true);
    const descriptor = Object.getOwnPropertyDescriptor(part, PART_MARKER);
    assert.equal(descriptor?.enumerable, false);
    assert.deepEqual(Object.keys(part).sort(), ['execute', 'roles']);
    const spread = { ...part };
    assert.equal(isDraftPart(spread), false);
    assert.equal(isDraftPart({ execute: () => {} }), false);
    // Symbol.for のため、キーはどこからでも再取得できる
    assert.equal(Symbol.for('@qelvorn/draft.part'), PART_MARKER);
  });
});
