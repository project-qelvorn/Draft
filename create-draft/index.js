#!/usr/bin/env node
// @qelvorn/create-draft — Draft のクイックスタート一式を新しいフォルダに生成する。
// 使い方: npm create @qelvorn/draft [フォルダ名] / npx @qelvorn/create-draft [フォルダ名]
import { cpSync, existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const targetName = process.argv[2] ?? 'my-draft-bot';
const targetDir = path.resolve(process.cwd(), targetName);

if (existsSync(targetDir) && readdirSync(targetDir).length > 0) {
  console.error(`エラー: ${targetName} は既に存在し、空ではありません。中止します。`);
  process.exit(1);
}

const templateDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'template');
cpSync(templateDir, targetDir, { recursive: true });

// npm のパッケージに含められない名前のファイルは、テンプレート側で別名にしておき、ここで戻す
const renames = [
  ['_gitignore', '.gitignore'],
  ['env.example', '.env.example'],
];
for (const [from, to] of renames) {
  const fromPath = path.join(targetDir, from);
  if (existsSync(fromPath)) {
    renameSync(fromPath, path.join(targetDir, to));
  }
}

// package.json の名前をフォルダ名（npm の名前に使える形）に合わせる
const packageJsonPath = path.join(targetDir, 'package.json');
const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
const sanitized = path
  .basename(targetDir)
  .toLowerCase()
  .replace(/[^a-z0-9-]/g, '-')
  .replace(/^-+|-+$/g, '');
packageJson.name = sanitized || 'my-draft-bot';
writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);

console.log(`Draft のプロジェクトを ${targetName} に生成しました。

次の手順:
  cd ${targetName}
  # .env.example を .env にコピーして、Bot のトークンとアプリケーション ID を書く
  npm install
  npm run deploy   # スラッシュコマンドを Discord に登録
  npm start        # 起動（開発中は npm run dev で自動再起動）
`);
