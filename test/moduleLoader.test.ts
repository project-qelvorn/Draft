import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GatewayIntentBits } from 'discord.js';
import { CustomClient } from '../src/client.js';
import { createFramework } from '../src/framework.js';
import { loadTaskModules, loadModules } from '../src/loader.js';
import type { Logger } from '../src/logger.js';

// フィクスチャのモジュールツリー（commands/<カテゴリ>/* と events/* を含む）
const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'modules',
);

function silentLogger(): Logger & { warns: unknown[][] } {
  const warns: unknown[][] = [];
  return {
    warns,
    info: () => {},
    warn: (...args: unknown[]) => {
      warns.push(args);
    },
    error: () => {},
  };
}

describe('loadModules', () => {
  it('正常なコマンドを登録し、壊れたモジュールがあっても例外を投げず、イベントを購読する', async () => {
    // オフラインで Client を構築するだけ（ログインはしない）
    const client = new CustomClient({ intents: [GatewayIntentBits.Guilds] });
    try {
      // brokenCommand.ts が import 時に例外を投げるが、loadModules 全体は失敗しない
      await assert.doesNotReject(() => loadModules(client, fixturesDir));

      // 正常なコマンドが client.commands に登録されている
      assert.ok(client.commands.has('fixture-ping'));

      // 正常なイベントのリスナーが取り付けられている
      assert.equal(client.listenerCount('fixtureEvent'), 1);
    } finally {
      client.destroy();
    }
  });

  it('同名コマンドは重複して登録されない', async () => {
    const client = new CustomClient({ intents: [GatewayIntentBits.Guilds] });
    try {
      await loadModules(client, fixturesDir);
      // utility と admin に同名の fixture-ping があるが、登録は1件だけ
      // （もう1件は深い階層の fixture-nested）
      assert.equal(client.commands.size, 2);
      assert.ok(client.commands.has('fixture-ping'));
      assert.ok(client.commands.has('fixture-nested'));
    } finally {
      client.destroy();
    }
  });

  it('深い階層のコマンドとサブフォルダのイベントも再帰的に読み込む', async () => {
    const client = new CustomClient({ intents: [GatewayIntentBits.Guilds] });
    try {
      await loadModules(client, fixturesDir);
      assert.ok(client.commands.has('fixture-nested'));
      assert.equal(client.listenerCount('fixtureNestedEvent'), 1);
    } finally {
      client.destroy();
    }
  });

  it('警告は差し替えたロガーへ出る', async () => {
    const client = new CustomClient({ intents: [GatewayIntentBits.Guilds] });
    const logger = silentLogger();
    try {
      await loadModules(client, fixturesDir, logger);
      // 重複コマンドの警告が logger.warn に届いている
      assert.ok(
        logger.warns.some((args) => String(args[0]).includes('重複')),
        '重複の警告がロガーに届くこと',
      );
    } finally {
      client.destroy();
    }
  });
});

describe('loadTaskModules', () => {
  it('タスクモジュールを読み込み、停止コールバックを受け取れる形になっている', async () => {
    const tasks = await loadTaskModules(path.join(fixturesDir, 'tasks'));
    assert.equal(tasks.length, 1);
    const stop = tasks[0]?.init(new CustomClient({ intents: [GatewayIntentBits.Guilds] }));
    assert.equal(typeof stop, 'function');
  });
});

describe('createFramework', () => {
  it('token がなければ例外を投げる', () => {
    // @ts-expect-error token の必須チェックを確認する
    assert.throws(() => createFramework({}), /token is required/);
    assert.throws(() => createFramework({ token: '' }), /token is required/);
  });

  it('オフラインで app を構築でき、start 前の stop は何もしない', async () => {
    const app = createFramework({ token: 'dummy-token' });
    try {
      assert.ok(app.client.commands);
      assert.deepEqual(app.context, {});
      await assert.doesNotReject(() => app.stop());
    } finally {
      app.client.destroy();
    }
  });
});
