import path from 'node:path';
import { REST, Routes } from 'discord.js';
import type { Command, ContextMenuCommand } from './client.js';
import { loadCommandModules, prepareExplicitCommands } from './loader.js';
import type { Logger } from './logger.js';

export interface DeployOptions {
  /** Discord Bot のトークン（必須）。 */
  token: string;
  /** Discord アプリケーションのクライアント ID（必須）。 */
  clientId: string;
  /** 指定するとそのギルドに即時反映で登録する。未指定の場合はグローバル登録。 */
  guildId?: string;
  /** コマンドモジュールの置き場所。未指定の場合は <cwd>/commands。 */
  commandsDir?: string;
  /**
   * コマンドの明示登録。指定した場合は commandsDir ローダーを使わず、この配列だけを登録する。
   * createFramework の commands と同じ配列を渡せば、起動時とデプロイ時で一覧がズレない。
   */
  commands?: readonly (Command | ContextMenuCommand)[];
  /** ログ出力先。未指定の場合は console。 */
  logger?: Logger;
}

/**
 * コマンドモジュールを集めて Discord に登録する。
 * 登録は一括 PUT（既存のコマンド定義を丸ごと置き換える）。
 * 戻り値は登録したコマンドの件数。失敗した場合は例外を投げる。
 */
export async function deployCommands(options: DeployOptions): Promise<number> {
  if (!options?.token || !options?.clientId) {
    throw new Error('[Draft] deployCommands requires token and clientId.');
  }

  const commandsDir = options.commandsDir ?? path.join(process.cwd(), 'commands');
  const loaded =
    options.commands !== undefined
      ? prepareExplicitCommands(options.commands, options.logger)
      : await loadCommandModules(commandsDir, options.logger);
  const body = loaded.map(({ command }) => command.data.toJSON());

  const rest = new REST().setToken(options.token);
  if (options.guildId) {
    await rest.put(Routes.applicationGuildCommands(options.clientId, options.guildId), { body });
  } else {
    await rest.put(Routes.applicationCommands(options.clientId), { body });
  }

  return body.length;
}
