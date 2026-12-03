import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Client } from 'discord.js';
import { createFramework } from '../src/framework.js';
import type { Logger } from '../src/logger.js';
import { RoleRegistry, resolveApplicationOwnerIds } from '../src/roles.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };

describe('createFramework の roles 連携', () => {
  it('roles オプションが app.roles に反映され、owner は設定分から始まる', () => {
    const app = createFramework({
      token: 'dummy-token',
      logger: silentLogger,
      autoResolveOwner: false,
      roles: { owner: ['op-owner'], admin: ['a-1'] },
    });
    assert.deepEqual(app.roles.members('owner'), ['op-owner']);
    assert.equal(app.roles.hasAny('op-owner', ['owner']), true);
    assert.equal(app.roles.hasAny('a-1', ['admin']), true);
    app.client.destroy();
  });
});

describe('RoleRegistry', () => {
  it('owner は設定がなくても常に定義済みで、空から始まる', () => {
    const registry = new RoleRegistry();
    assert.equal(registry.isDefined('owner'), true);
    assert.deepEqual(registry.members('owner'), []);
    assert.equal(registry.hasAny('anyone', ['owner']), false);
  });

  it('設定した役職で hasAny が判定でき、add で後から追加できる', () => {
    const registry = new RoleRegistry({ admin: ['a-1'] });
    assert.equal(registry.isDefined('admin'), true);
    assert.equal(registry.isDefined('mod'), false);
    assert.equal(registry.hasAny('a-1', ['admin']), true);
    assert.equal(registry.hasAny('a-1', ['mod', 'admin']), true);
    assert.equal(registry.hasAny('b-2', ['admin']), false);
    registry.add('owner', ['o-1']);
    assert.equal(registry.hasAny('o-1', ['owner']), true);
  });

  it('owner に設定した ID は自動解決分の土台として残る', () => {
    const registry = new RoleRegistry({ owner: ['manual-1'] });
    registry.add('owner', ['auto-1']);
    assert.deepEqual(new Set(registry.members('owner')), new Set(['manual-1', 'auto-1']));
  });
});

describe('RoleRegistry の階層（roleHierarchy）', () => {
  it('下位の要求を上位の役職で満たせるが、逆は満たせない', () => {
    const registry = new RoleRegistry({ admin: ['a-1'], mod: ['m-1'] }, ['admin', 'mod']);
    assert.equal(registry.hasAny('a-1', ['mod']), true);
    assert.equal(registry.hasAny('a-1', ['admin']), true);
    assert.equal(registry.hasAny('m-1', ['admin']), false);
    assert.equal(registry.hasAny('m-1', ['mod']), true);
  });

  it('owner は階層に含まれていなくても最上位として扱う', () => {
    const registry = new RoleRegistry({ owner: ['o-1'], mod: ['m-1'] }, ['admin', 'mod']);
    assert.equal(registry.hasAny('o-1', ['mod']), true);
    assert.equal(registry.hasAny('o-1', ['admin']), true);
  });

  it('階層外の役職は完全一致のみで、階層に名前を挙げた役職は定義済みになる', () => {
    const registry = new RoleRegistry({ vip: ['v-1'], mod: ['m-1'] }, ['admin', 'mod']);
    assert.equal(registry.hasAny('v-1', ['mod']), false);
    assert.equal(registry.hasAny('v-1', ['vip']), true);
    assert.equal(registry.isDefined('admin'), true);
  });

  it('階層を指定しない場合は従来どおり完全一致のみ', () => {
    const registry = new RoleRegistry({ admin: ['a-1'], mod: ['m-1'] });
    assert.equal(registry.hasAny('a-1', ['mod']), false);
  });
});

describe('resolveApplicationOwnerIds', () => {
  function fakeClient(application: unknown): Client {
    return { application } as unknown as Client;
  }

  it('アプリケーション情報が無い場合は空配列', async () => {
    assert.deepEqual(await resolveApplicationOwnerIds(fakeClient(null)), []);
  });

  it('個人所有なら所有者の ID を返す', async () => {
    const client = fakeClient({
      fetch: async () => ({ owner: { id: 'user-1' } }),
    });
    assert.deepEqual(await resolveApplicationOwnerIds(client), ['user-1']);
  });

  it('チーム所有ならチームのオーナーとメンバー全員を返す', async () => {
    const client = fakeClient({
      fetch: async () => ({
        owner: {
          ownerId: 'team-owner',
          members: new Map([
            ['m-1', { user: { id: 'm-1' } }],
            ['m-2', { user: { id: 'm-2' } }],
          ]),
        },
      }),
    });
    const ids = await resolveApplicationOwnerIds(client);
    assert.deepEqual(new Set(ids), new Set(['team-owner', 'm-1', 'm-2']));
  });

  it('所有者が null の場合は空配列', async () => {
    const client = fakeClient({ fetch: async () => ({ owner: null }) });
    assert.deepEqual(await resolveApplicationOwnerIds(client), []);
  });
});
