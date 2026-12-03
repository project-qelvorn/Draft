import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCommandModules } from '../src/loader.js';
import type { Logger } from '../src/logger.js';

const fixturesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'permissions',
  'commands',
);

function capturingLogger(): Logger & { errors: unknown[][]; warns: unknown[][] } {
  const errors: unknown[][] = [];
  const warns: unknown[][] = [];
  return {
    errors,
    warns,
    info: () => {},
    warn: (...args: unknown[]) => {
      warns.push(args);
    },
    error: (...args: unknown[]) => {
      errors.push(args);
    },
  };
}

describe('permissions の表示連動（default_member_permissions）', () => {
  it('permissions がビット合成されて builder に設定される', async () => {
    const logger = capturingLogger();
    const loaded = await loadCommandModules(fixturesDir, logger);
    const byName = new Map(loaded.map((entry) => [entry.command.data.name, entry.command]));

    // ManageMessages = 8192
    assert.equal(byName.get('fixture-mod')?.data.default_member_permissions, '8192');
    // Administrator(8) | ManageMessages(8192) = 8200
    assert.equal(byName.get('fixture-admin')?.data.default_member_permissions, '8200');
    assert.equal(logger.errors.length, 1); // 不明な権限名の分だけ
  });

  it('visibleToAll は連動せず、builder の明示設定は優先される', async () => {
    const loaded = await loadCommandModules(fixturesDir, capturingLogger());
    const byName = new Map(loaded.map((entry) => [entry.command.data.name, entry.command]));

    assert.equal(byName.get('fixture-visible')?.data.default_member_permissions, undefined);
    assert.equal(byName.get('fixture-explicit')?.data.default_member_permissions, '8');
  });

  it('allowInDm だけで visibleToAll が無いと、効かない旨の警告を出す', async () => {
    const logger = capturingLogger();
    await loadCommandModules(fixturesDir, logger);
    const dmWarnings = logger.warns.filter((args) =>
      String(args[0]).includes('fixture-dmwarn'),
    );
    assert.equal(dmWarnings.length, 1);
    assert.match(String(dmWarnings[0]?.[0]), /visibleToAll/);
    // 警告は出すが、連動自体は従来どおり効く
    const loaded = await loadCommandModules(fixturesDir, capturingLogger());
    const byName = new Map(loaded.map((entry) => [entry.command.data.name, entry.command]));
    assert.equal(byName.get('fixture-dmwarn')?.data.default_member_permissions, '8192');
  });

  it('anyOf があるコマンドは連動しない', async () => {
    const loaded = await loadCommandModules(fixturesDir, capturingLogger());
    const byName = new Map(loaded.map((entry) => [entry.command.data.name, entry.command]));
    assert.equal(byName.get('fixture-anyof')?.data.default_member_permissions, undefined);
  });

  it('不明な権限名は連動をスキップし、エラーログを出す', async () => {
    const logger = capturingLogger();
    const loaded = await loadCommandModules(fixturesDir, logger);
    const byName = new Map(loaded.map((entry) => [entry.command.data.name, entry.command]));

    assert.equal(byName.get('fixture-unknown')?.data.default_member_permissions, undefined);
    assert.equal(logger.errors.length, 1);
    assert.match(String(logger.errors[0]?.[0]), /NoSuchPermission/);
  });
});
