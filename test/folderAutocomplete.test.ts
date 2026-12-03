import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Command } from '../src/client.js';
import { loadCommandModules } from '../src/loader.js';
import type { Logger } from '../src/logger.js';

const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };
const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'folder-autocomplete', 'commands');

describe('フォルダ単位の Autocomplete Middleware（_autocomplete.ts）', () => {
  it('配下のコマンドに folderAutocompleteMiddleware を付与する', async () => {
    const loaded = await loadCommandModules(fixturesDir, silentLogger);
    const command = loaded.find(({ command }) => command.data.name === 'lookup')?.command as Command | undefined;
    assert.ok(command);
    assert.deepEqual(command.folderAutocompleteMiddleware?.map((middleware) => middleware.name), ['autocompleteFolder']);
  });
});
