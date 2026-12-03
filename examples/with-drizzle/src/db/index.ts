import fs from 'node:fs';
import path from 'node:path';
import { drizzle, type SQLJsDatabase } from 'drizzle-orm/sql-js';
import initSqlJs from 'sql.js';
import * as schema from './schema.js';

export type AppDb = SQLJsDatabase<typeof schema>;

/**
 * DB ハンドル一式。Draft の context にこの形で渡し、
 * 起動時（onStart）に ensureSchema、終了時（onStop）に close を呼ぶ。
 *
 * ドライバは CSA-Raba（実プロジェクト）で使われている drizzle-orm + sql.js。
 * sql.js は SQLite を WASM で動かすためメモリ上で動作し、ファイルへの
 * 永続化は export() の書き出しが要る。その「保存して閉じる」置き場所として
 * onStop が効く、というのがこのレシピの要点。
 */
export interface DbHandle {
  db: AppDb;
  /** テーブルが無ければ作る（onStart から呼ぶ）。 */
  ensureSchema: () => void;
  /** 現在の内容をファイルへ書き出す。書き込みのたびに呼ぶ。 */
  save: () => void;
  /** 保存してから閉じる（onStop から呼ぶ）。 */
  close: () => void;
}

export async function createDb(filePath: string): Promise<DbHandle> {
  const SQL = await initSqlJs();
  const buffer = fs.existsSync(filePath) ? fs.readFileSync(filePath) : undefined;
  const sqlite = new SQL.Database(buffer);
  const db = drizzle(sqlite, { schema });

  const save = () => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(sqlite.export()));
  };

  return {
    db,
    ensureSchema() {
      // サンプルでは CREATE TABLE IF NOT EXISTS で済ませる。
      // 実プロジェクトでは drizzle-kit でマイグレーションを生成して当てること。
      sqlite.run(`CREATE TABLE IF NOT EXISTS counters (
        user_id TEXT PRIMARY KEY,
        count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )`);
    },
    save,
    close() {
      save();
      sqlite.close();
    },
  };
}

/** コマンド側で context から型付きでハンドルを取り出すためのヘルパー。 */
export function getDbHandle(context: Record<string, unknown>): DbHandle {
  const handle = context.db as DbHandle | undefined;
  if (!handle) {
    throw new Error('context.db に DbHandle が入っていません。createFramework の context を確認してください。');
  }
  return handle;
}
