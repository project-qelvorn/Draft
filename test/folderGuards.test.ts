import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCommandModules } from '../src/loader.js';
import type { Logger } from '../src/logger.js';

const baseDir = path.dirname(fileURLToPath(import.meta.url));

function capturingLogger(): Logger & { errors: unknown[][] } {
  const errors: unknown[][] = [];
  return {
    errors,
    info: () => {},
    warn: () => {},
    error: (...args: unknown[]) => {
      errors.push(args);
    },
  };
}

describe('フォルダ単位のガード（_guard.ts）', () => {
  it('配下のコマンドに外側から順に folderGuards が付き、表示連動は層の合算になる', async () => {
    const logger = capturingLogger();
    const loaded = await loadCommandModules(
      path.join(baseDir, 'fixtures', 'folder-guards', 'commands'),
      logger,
    );
    const byName = new Map(loaded.map((entry) => [entry.command.data.name, entry.command]));

    const panel = byName.get('fixture-panel');
    assert.equal(panel?.folderGuards?.length, 1);
    assert.deepEqual(panel?.folderGuards?.[0]?.roles, ['admin']);

    const purge = byName.get('fixture-purge');
    assert.equal(purge?.folderGuards?.length, 2);
    assert.deepEqual(purge?.folderGuards?.[0]?.roles, ['admin']);
    assert.deepEqual(purge?.folderGuards?.[1]?.permissions, ['ManageMessages']);
    // フォルダ層の permissions も表示連動に効く（ManageMessages = 8192）
    assert.equal(purge?.data.default_member_permissions, '8192');

    const open = byName.get('fixture-open');
    assert.equal(open?.folderGuards, undefined);
    assert.equal(logger.errors.length, 0);
  });

  it('壊れた _guard.ts があるフォルダのコマンドは読み込まれない（fail-closed）', async () => {
    const logger = capturingLogger();
    const loaded = await loadCommandModules(
      path.join(baseDir, 'fixtures', 'folder-guards-broken', 'commands'),
      logger,
    );
    assert.equal(loaded.length, 0);
    assert.ok(logger.errors.length >= 1);
  });
});
