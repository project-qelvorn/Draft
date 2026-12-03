import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GatewayIntentBits } from 'discord.js';
import type { Command } from '../src/client.js';
import { CustomClient } from '../src/client.js';
import { createCooldown } from '../src/cooldown.js';
import { createMemoryCooldownStore } from '../src/guards.js';
import type { Logger } from '../src/logger.js';
import {
  attachEvents,
  loadCommandModules,
  loadComponentModules,
  loadEventModules,
} from '../src/loader.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };
const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('createCooldown（単体クールダウン）', () => {
  it('上限まで消費でき、上限を超えると false になる', async () => {
    const cooldown = createCooldown({ limit: 2, windowSeconds: 60 });
    assert.equal(await cooldown.tryConsume('user-1'), true);
    assert.equal(await cooldown.tryConsume('user-1'), true);
    assert.equal(await cooldown.tryConsume('user-1'), false);
    assert.equal(await cooldown.check('user-1'), false);
    assert.equal(await cooldown.check('user-2'), true);
  });

  it('reset で記録が消え、窓を過ぎると再び消費できる', async () => {
    const cooldown = createCooldown({ limit: 1, windowSeconds: 0.05 });
    assert.equal(await cooldown.tryConsume('k'), true);
    assert.equal(await cooldown.tryConsume('k'), false);
    await cooldown.reset('k');
    assert.equal(await cooldown.tryConsume('k'), true);
    await new Promise((resolve) => setTimeout(resolve, 70));
    assert.equal(await cooldown.tryConsume('k'), true);
  });

  it('store を共有する2つのリミッターは共同で数える', async () => {
    const store = createMemoryCooldownStore();
    const a = createCooldown({ limit: 1, windowSeconds: 60, store });
    const b = createCooldown({ limit: 1, windowSeconds: 60, store });
    assert.equal(await a.tryConsume('shared'), true);
    assert.equal(await b.tryConsume('shared'), false);
  });
});

describe('イベントの when と名前推論', () => {
  it('when が false のリスナーは実行されず、true のものだけが実行される', async () => {
    const client = new CustomClient({ intents: [GatewayIntentBits.Guilds] });
    let skipped = 0;
    let ran = 0;
    attachEvents(
      client,
      [
        {
          event: {
            name: 'messageCreate',
            when: () => false,
            execute: () => {
              skipped += 1;
            },
          },
          file: 'a.ts',
        },
        {
          event: {
            name: 'messageCreate',
            when: async () => true,
            execute: () => {
              ran += 1;
            },
          },
          file: 'b.ts',
        },
      ],
      silentLogger,
    );
    client.emit('messageCreate', {} as never);
    await tick();
    assert.equal(skipped, 0);
    assert.equal(ran, 1);
  });

  it('when が例外を投げても実行されず、全体に伝播しない', async () => {
    const client = new CustomClient({ intents: [GatewayIntentBits.Guilds] });
    let ran = 0;
    attachEvents(
      client,
      [
        {
          event: {
            name: 'messageCreate',
            when: () => {
              throw new Error('boom');
            },
            execute: () => {
              ran += 1;
            },
          },
          file: 'a.ts',
        },
      ],
      silentLogger,
    );
    client.emit('messageCreate', {} as never);
    await tick();
    assert.equal(ran, 0);
  });

  it('ファイル名・フォルダ名からイベント名を推論し、特定できないものは読み込まない', async () => {
    const loaded = await loadEventModules(path.join(fixturesDir, 'event-inference'), silentLogger);
    const names = loaded.map((entry) => entry.event.name).sort();
    assert.deepEqual(names, ['customThing', 'guildMemberAdd', 'messageCreate']);
  });
});

describe('コンポーネントの customId 推論', () => {
  it('customId の指定が無い場合はファイル名から推論する', async () => {
    const loaded = await loadComponentModules(
      path.join(fixturesDir, 'component-inference'),
      silentLogger,
    );
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0]?.component.customId, 'approve-button');
  });
});

describe('フォルダ形式のコマンド', () => {
  it('_command.ts と兄弟ファイルからサブコマンド付きコマンドを組み立てる', async () => {
    const loaded = await loadCommandModules(path.join(fixturesDir, 'folder-command'), silentLogger);
    assert.equal(loaded.length, 1);
    const command = loaded[0]?.command as Command;
    assert.equal(command.data.name, 'admin');
    assert.deepEqual(Object.keys(command.subcommands ?? {}).sort(), ['ban', 'kick']);
    const json = command.data.toJSON();
    assert.equal(json.options?.length, 2);
    // サブコマンド側の autocomplete が親へ合成されている
    assert.equal(typeof command.autocomplete, 'function');
  });

  it('execute とサブコマンドが両方あるフォルダは読み込まない', async () => {
    const loaded = await loadCommandModules(
      path.join(fixturesDir, 'folder-command-broken'),
      silentLogger,
    );
    assert.equal(loaded.length, 0);
  });

  it('サブコマンドの無い _command.ts は単体コマンドとして読み込む', async () => {
    const loaded = await loadCommandModules(
      path.join(fixturesDir, 'folder-command-solo'),
      silentLogger,
    );
    assert.equal(loaded.length, 1);
    const command = loaded[0]?.command as Command;
    assert.equal(command.data.name, 'solo');
    assert.equal(typeof command.execute, 'function');
  });
});
