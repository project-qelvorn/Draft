import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createFramework } from '../src/framework.js';
import type { Logger } from '../src/logger.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };

it('ログインに失敗した場合も、起動済みタスクの停止処理を実行する', async () => {
  let stopped = 0;
  const app = createFramework({
    token: 'test-token',
    logger: silentLogger,
    handleSignals: false,
    tasks: [() => () => { stopped += 1; }],
  });

  app.client.login = async () => {
    throw new Error('login failed');
  };

  await assert.rejects(app.start(), /login failed/);
  assert.equal(stopped, 1);

  // 失敗経路で cleanup 済みなので、後から stop() しても二重実行されない。
  await app.stop();
  assert.equal(stopped, 1);
});
