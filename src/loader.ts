import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ContextMenuCommandBuilder,
  Events,
  SlashCommandBuilder,
  SlashCommandSubcommandBuilder,
} from 'discord.js';
import type {
  BotEvent,
  Command,
  Component,
  ContextMenuCommand,
  ParentCommand,
  Subcommand,
  SubcommandSpec,
  SubcommandModule,
  TaskModule,
  CustomClient,
  GuardSpec,
} from './client.js';
import type { AutocompleteMiddleware, Middleware } from './context.js';
import { isDraftPart } from './define.js';
import { consoleLogger, type Logger } from './logger.js';
import { combinePermissionFlags, resolvePermissions } from './permissions.js';

/**
 * permissions（コマンド自身とフォルダガードの合算）を Discord の
 * default_member_permissions に連動させる。
 * これにより、権限を持たないメンバーにはコマンド自体が表示されなくなる
 * （DM でも表示されなくなる。DM で使わせたい場合は visibleToAll と allowInDm を併用する）。
 * - いずれかの層に visibleToAll: true があれば連動しない
 * - builder に既に値が設定されている場合はそちらを優先し、上書きしない
 * - 不明な権限名がある場合は連動を諦める（実行時ガードが全員拒否するので安全は保たれる）
 */
function applyDefaultMemberPermissions(
  command: Command | ContextMenuCommand,
  filePath: string,
  logger: Logger,
): void {
  const layers: GuardSpec[] = [...(command.folderGuards ?? []), command];
  const syncDisabled =
    layers.some((layer) => layer.visibleToAll) ||
    // anyOf（OR 条件）があると「全員に必要な権限」の形にできないため、連動しない
    layers.some((layer) => layer.anyOf && layer.anyOf.length > 0);
  const allPermissions = layers.flatMap((layer) => layer.permissions ?? []);
  // allowInDm は、表示連動が効いていると DM で Discord 側に弾かれて意味を持たない。
  // 黙って効かない設定になるため、読み込み時に知らせる（挙動自体は変えない）。
  if (!syncDisabled && allPermissions.length > 0 && layers.some((layer) => layer.allowInDm)) {
    logger.warn(
      `[Loader] コマンド "${command.data.name}" (${filePath}) は allowInDm が指定されていますが、permissions の表示連動により DM では Discord 側で弾かれるため効きません。DM で使わせたい場合は visibleToAll: true も指定してください。`,
    );
  }
  if (syncDisabled) return;
  if (allPermissions.length === 0) return;
  const existing = command.data.default_member_permissions;
  if (existing !== undefined && existing !== null) return;
  const { flags, unknown } = resolvePermissions(allPermissions);
  if (unknown.length > 0) {
    logger.error(
      `[Loader] 不明な権限名 "${unknown[0]}" がコマンド "${command.data.name}" に指定されています。表示制御への連動をスキップします（${filePath}）`,
    );
    return;
  }
  command.data.setDefaultMemberPermissions(combinePermissionFlags(flags));
}

/** フォルダ単位のガードとして扱うファイル名か。 */
function isGuardFile(file: string): boolean {
  return file === '_guard.ts' || file === '_guard.js';
}

/** フォルダ単位のミドルウェアとして扱うファイル名か。 */
function isMiddlewareFile(file: string): boolean {
  return file === '_middleware.ts' || file === '_middleware.js';
}

/** フォルダ単位の Autocomplete ミドルウェアとして扱うファイル名か。 */
function isAutocompleteMiddlewareFile(file: string): boolean {
  return file === '_autocomplete.ts' || file === '_autocomplete.js';
}

/** フォルダ形式コマンドの親定義として扱うファイル名か。 */
function isParentCommandFile(file: string): boolean {
  return file === '_command.ts' || file === '_command.js';
}

/** モジュールファイル名から拡張子を除いた名前を返す。 */
function moduleBaseName(file: string): string {
  return file.replace(/\.[^.]+$/, '');
}

/**
 * イベント名の推論に使う既知のイベント名の一覧（discord.js の Events）。
 * 'ready' は clientReady の旧名で、互換のため併せて受け付ける。
 */
const KNOWN_EVENT_NAMES: ReadonlySet<string> = new Set([...Object.values(Events), 'ready']);

/** フォルダの相対パス（'.' / 'admin' / 'admin/deep'）から、ルートからそのフォルダまでの列を作る。 */
function folderChain(folder: string): string[] {
  if (folder === '.') return ['.'];
  const parts = folder.split(path.sep);
  const chain = ['.'];
  for (let i = 1; i <= parts.length; i++) {
    chain.push(parts.slice(0, i).join(path.sep));
  }
  return chain;
}

/** ファイル名の一覧から、読み込み対象のモジュールファイルだけを残す。 */
function filterModuleFiles(files: string[]): string[] {
  return files.filter((file) => {
    if (file.endsWith('.d.ts') || file.endsWith('.js.map')) return false;
    if (file.endsWith('.js')) {
      // .ts / .js の二重読み込みを避けるため、同名ペアでは .ts を優先する
      const tsFileExists = files.includes(file.replace(/\.js$/, '.ts'));
      return !tsFileExists;
    }
    return file.endsWith('.ts');
  });
}

/**
 * ディレクトリ直下のモジュールファイルの一覧を返す。
 * 型定義ファイル（.d.ts）は対象外。
 */
export function listModuleFiles(dir: string): string[] {
  return filterModuleFiles(fs.readdirSync(dir));
}

export interface LoadedCommand {
  /** スラッシュコマンドかコンテキストメニューコマンドかは data の型で判別する。 */
  command: Command | ContextMenuCommand;
  /** commands ルートからの相対フォルダ（例: utility、utility/deep） */
  folder: string;
  /** モジュールファイル名（例: ping.ts） */
  file: string;
}

interface ModuleFileEntry {
  filePath: string;
  /** ルートからの相対フォルダ（直下は '.'） */
  folder: string;
  file: string;
}

/**
 * ルート配下を再帰的に走査し、モジュールファイルの一覧を決まった順序で返す。
 * commands / events / tasks の各ローダーが共通で使う（走査方法は3種で同一）。
 */
function walkModuleFiles(root: string): ModuleFileEntry[] {
  const entries: ModuleFileEntry[] = [];
  const walk = (dir: string): void => {
    const dirEntries = fs.readdirSync(dir, { withFileTypes: true });
    const folder = path.relative(root, dir) || '.';
    const fileNames = dirEntries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort();
    for (const file of filterModuleFiles(fileNames)) {
      entries.push({ filePath: path.join(dir, file), folder, file });
    }
    const dirNames = dirEntries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const name of dirNames) {
      walk(path.join(dir, name));
    }
  };
  walk(root);
  return entries;
}

/**
 * commands ルート配下を再帰的に走査し、有効なコマンドモジュールをすべて読み込む。
 * フォルダの深さは任意（直下のファイルも対象）。
 *
 * - 1つのモジュールの読み込み失敗で全体が落ちないよう、ファイル単位で例外を隔離する
 * - "data" と "execute" を持たないモジュールは警告を出してスキップする
 * - 同名のコマンドが複数ある場合は、先に読み込んだものを優先し、後発は警告してスキップする
 * - ルートが存在しない場合は空配列を返す
 */
export async function loadCommandModules(
  commandsRoot: string,
  logger: Logger = consoleLogger,
): Promise<LoadedCommand[]> {
  const loaded: LoadedCommand[] = [];
  if (!fs.existsSync(commandsRoot)) {
    return loaded;
  }

  const seen = new Map<string, string>();

  const entries = walkModuleFiles(commandsRoot);
  const guardFiles = new Map<string, string>();
  const middlewareFiles = new Map<string, string>();
  const autocompleteMiddlewareFiles = new Map<string, string>();
  const parentFiles = new Map<string, string>();
  for (const entry of entries) {
    if (isGuardFile(entry.file)) {
      guardFiles.set(entry.folder, entry.filePath);
    }
    if (isMiddlewareFile(entry.file)) {
      middlewareFiles.set(entry.folder, entry.filePath);
    }
    if (isAutocompleteMiddlewareFile(entry.file)) {
      autocompleteMiddlewareFiles.set(entry.folder, entry.filePath);
    }
    if (isParentCommandFile(entry.file)) {
      parentFiles.set(entry.folder, entry.filePath);
    }
  }

  // フォルダミドルウェアの読み込み結果をフォルダごとにキャッシュする。
  // 戻り値が null の場合は「壊れている・形式が不正」で、配下のコマンドは読み込まない。
  const middlewareCache = new Map<string, Middleware[] | null>();
  const loadMiddleware = async (folder: string): Promise<Middleware[] | null> => {
    const cached = middlewareCache.get(folder);
    if (cached !== undefined) return cached;
    const middlewarePath = middlewareFiles.get(folder);
    if (!middlewarePath) return null;
    let middlewares: Middleware[] | null = null;
    try {
      const middlewareModule = await import(pathToFileURL(middlewarePath).href);
      const data = middlewareModule.default || middlewareModule;
      if (typeof data === 'function') {
        middlewares = [data as Middleware];
      } else if (Array.isArray(data) && data.every((item) => typeof item === 'function')) {
        middlewares = data as Middleware[];
      } else {
        logger.error(
          `[Loader] フォルダミドルウェアの形式が不正です（関数または関数の配列ではありません）: ${middlewarePath}`,
        );
      }
    } catch (err) {
      logger.error(`[Loader] フォルダミドルウェアの読み込みに失敗しました: ${middlewarePath}`, err);
    }
    middlewareCache.set(folder, middlewares);
    return middlewares;
  };

  // Autocomplete 専用フォルダミドルウェア。形式不正・読み込み失敗は fail-closed。
  const autocompleteMiddlewareCache = new Map<string, AutocompleteMiddleware[] | null>();
  const loadAutocompleteMiddleware = async (folder: string): Promise<AutocompleteMiddleware[] | null> => {
    const cached = autocompleteMiddlewareCache.get(folder);
    if (cached !== undefined) return cached;
    const middlewarePath = autocompleteMiddlewareFiles.get(folder);
    if (!middlewarePath) return null;
    let middlewares: AutocompleteMiddleware[] | null = null;
    try {
      const middlewareModule = await import(pathToFileURL(middlewarePath).href);
      const data = middlewareModule.default || middlewareModule;
      if (typeof data === 'function') middlewares = [data as AutocompleteMiddleware];
      else if (Array.isArray(data) && data.every((item) => typeof item === 'function')) middlewares = data as AutocompleteMiddleware[];
      else logger.error(`[Loader] Autocomplete フォルダミドルウェアの形式が不正です: ${middlewarePath}`);
    } catch (err) {
      logger.error(`[Loader] Autocomplete フォルダミドルウェアの読み込みに失敗しました: ${middlewarePath}`, err);
    }
    autocompleteMiddlewareCache.set(folder, middlewares);
    return middlewares;
  };
  // フォルダガードの読み込み結果をフォルダごとにキャッシュする
  const guardCache = new Map<string, GuardSpec | null>();
  const loadGuard = async (folder: string): Promise<GuardSpec | null> => {
    const cached = guardCache.get(folder);
    if (cached !== undefined) return cached;
    const guardPath = guardFiles.get(folder);
    if (!guardPath) return null;
    let spec: GuardSpec | null = null;
    try {
      const guardModule = await import(pathToFileURL(guardPath).href);
      const guardData = guardModule.default || guardModule;
      if (guardData !== null && typeof guardData === 'object' && !Array.isArray(guardData)) {
        spec = guardData as GuardSpec;
      } else {
        logger.error(
          `[Loader] フォルダガードの形式が不正です（オブジェクトではありません）: ${guardPath}`,
        );
      }
    } catch (err) {
      logger.error(`[Loader] フォルダガードの読み込みに失敗しました: ${guardPath}`, err);
    }
    guardCache.set(folder, spec);
    return spec;
  };

  // 祖先フォルダの _guard.ts / _middleware.ts を外側から順に集める。
  // 読み込めないものがある場合は、制限や共通処理が黙って外れるのを防ぐため
  // null を返し、呼び出し側はそのコマンドを読み込まない（fail-closed）。
  const collectLayers = async (
    folder: string,
    filePathForLog: string,
  ): Promise<{
    folderGuards: GuardSpec[];
    folderMiddleware: Middleware[];
    folderAutocompleteMiddleware: AutocompleteMiddleware[];
  } | null> => {
    const folderGuards: GuardSpec[] = [];
    for (const ancestor of folderChain(folder)) {
      if (!guardFiles.has(ancestor)) continue;
      const spec = await loadGuard(ancestor);
      if (spec === null) {
        logger.error(
          `[Loader] フォルダガードを読み込めないため、このコマンドを読み込みません: ${filePathForLog}`,
        );
        return null;
      }
      folderGuards.push(spec);
    }
    const folderMiddleware: Middleware[] = [];
    for (const ancestor of folderChain(folder)) {
      if (!middlewareFiles.has(ancestor)) continue;
      const middlewares = await loadMiddleware(ancestor);
      if (middlewares === null) {
        logger.error(
          `[Loader] フォルダミドルウェアを読み込めないため、このコマンドを読み込みません: ${filePathForLog}`,
        );
        return null;
      }
      folderMiddleware.push(...middlewares);
    }
    const folderAutocompleteMiddleware: AutocompleteMiddleware[] = [];
    for (const ancestor of folderChain(folder)) {
      if (!autocompleteMiddlewareFiles.has(ancestor)) continue;
      const middlewares = await loadAutocompleteMiddleware(ancestor);
      if (middlewares === null) {
        logger.error(`[Loader] Autocomplete フォルダミドルウェアを読み込めないため、このコマンドを読み込みません: ${filePathForLog}`);
        return null;
      }
      folderAutocompleteMiddleware.push(...middlewares);
    }
    return { folderGuards, folderMiddleware, folderAutocompleteMiddleware };
  };

  const registerLoaded = (
    command: Command | ContextMenuCommand,
    folder: string,
    file: string,
    filePath: string,
    layers: {
      folderGuards: GuardSpec[];
      folderMiddleware: Middleware[];
      folderAutocompleteMiddleware: AutocompleteMiddleware[];
    },
  ): void => {
    if (layers.folderGuards.length > 0) {
      command.folderGuards = layers.folderGuards;
    }
    if (layers.folderMiddleware.length > 0 && command.data instanceof SlashCommandBuilder) {
      (command as Command).folderMiddleware = layers.folderMiddleware;
    }
    if (layers.folderAutocompleteMiddleware.length > 0 && command.data instanceof SlashCommandBuilder) {
      (command as Command).folderAutocompleteMiddleware = layers.folderAutocompleteMiddleware;
    }
    applyDefaultMemberPermissions(command, filePath, logger);
    loaded.push({ command, folder, file });
  };

  // フォルダ形式のコマンド（`_command.ts` のあるフォルダ）を組み立てる。
  // 兄弟ファイルはサブコマンドとして読み、現行の内部表現（Command + subcommands）に変換する。
  const assembleFolderCommand = async (folder: string): Promise<void> => {
    const parentPath = parentFiles.get(folder) as string;
    const layers = await collectLayers(folder, parentPath);
    if (layers === null) return;

    let parent: ParentCommand;
    try {
      const parentModule = await import(pathToFileURL(parentPath).href);
      const parentData = parentModule.default || parentModule;
      if (
        !parentData ||
        typeof parentData !== 'object' ||
        !(parentData.data instanceof SlashCommandBuilder)
      ) {
        logger.error(
          `[Loader] 親コマンドの形式が不正です（data は SlashCommandBuilder でなければなりません）: ${parentPath}`,
        );
        return;
      }
      parent = parentData as ParentCommand;
    } catch (err) {
      logger.error(`[Loader] 親コマンドの読み込みに失敗しました: ${parentPath}`, err);
      return;
    }

    const subcommands: Record<string, Subcommand> = {};
    const subAutocompletes = new Map<string, SubcommandModule['autocomplete']>();
    for (const entry of entries) {
      if (entry.folder !== folder) continue;
      if (isGuardFile(entry.file) || isMiddlewareFile(entry.file) || isAutocompleteMiddlewareFile(entry.file) || isParentCommandFile(entry.file)) {
        continue;
      }
      try {
        const subModule = await import(pathToFileURL(entry.filePath).href);
        const subData = subModule.default || subModule;
        if (isDraftPart(subData)) {
          logger.info(
            `[Loader] 部品として認識しました（サブコマンドとしては組み立てません）: ${entry.filePath}`,
          );
          continue;
        }
        if (
          !subData ||
          typeof subData !== 'object' ||
          !(subData.data instanceof SlashCommandSubcommandBuilder) ||
          typeof subData.execute !== 'function'
        ) {
          logger.error(
            `[Loader] サブコマンドの形式が不正です（data と execute が必要です）: ${entry.filePath}`,
          );
          continue;
        }
        const module = subData as SubcommandModule;
        const name = module.data.name;
        if (subcommands[name]) {
          logger.warn(
            `[WARNING] サブコマンド名 "${name}" が重複しています。${entry.filePath} をスキップします。`,
          );
          continue;
        }
        parent.data.addSubcommand(module.data);
        const spec = { ...module } as SubcommandSpec &
          Partial<Pick<SubcommandModule, 'data' | 'autocomplete'>>;
        delete spec.data;
        delete spec.autocomplete;
        subcommands[name] = spec;
        if (module.autocomplete) {
          subAutocompletes.set(name, module.autocomplete);
        }
      } catch (err) {
        logger.error(`[Loader] サブコマンドの読み込みに失敗しました: ${entry.filePath}`, err);
      }
    }

    const subNames = Object.keys(subcommands);
    let command: Command;
    if (subNames.length > 0) {
      if (parent.execute) {
        logger.error(
          `[Loader] _command.ts に execute とサブコマンドが両方あります。Discord では親コマンド自体は実行できないため、このコマンドを読み込みません: ${parentPath}`,
        );
        return;
      }
      command = { ...parent, subcommands };
      delete command.execute;
      if (subAutocompletes.size > 0 && !command.autocomplete) {
        command.autocomplete = async (interaction, ctx) => {
          const sub = interaction.options.getSubcommand(false);
          const fn = sub ? subAutocompletes.get(sub) : undefined;
          if (fn) {
            await fn(interaction, ctx);
          }
        };
      }
    } else {
      if (!parent.execute) {
        logger.warn(
          `[WARNING] ${parentPath} の親コマンドには "execute" もサブコマンドもありません。`,
        );
        return;
      }
      command = { ...parent };
    }

    const seenKey = `chat:${command.data.name}`;
    const firstPath = seen.get(seenKey);
    if (firstPath) {
      logger.warn(
        `[WARNING] コマンド名 "${command.data.name}" が重複しています。${parentPath} をスキップします（先に読み込んだ ${firstPath} を優先）。`,
      );
      return;
    }
    seen.set(seenKey, parentPath);
    registerLoaded(command, folder, path.basename(parentPath), parentPath, layers);
  };

  for (const { filePath, folder, file } of entries) {
    if (isGuardFile(file) || isMiddlewareFile(file) || isAutocompleteMiddlewareFile(file)) continue;
    if (isParentCommandFile(file)) {
      await assembleFolderCommand(folder);
      continue;
    }
    // コマンドフォルダの配下にあるファイルは、組み立て側で処理する（ここでは扱わない）。
    // コマンドフォルダより深い階層のファイルは対象外として知らせる。
    const enclosing = folderChain(folder).find((ancestor) => parentFiles.has(ancestor));
    if (enclosing !== undefined) {
      if (folder !== enclosing) {
        logger.warn(
          `[WARNING] コマンドフォルダ内のサブフォルダは対象外です: ${filePath}`,
        );
      }
      continue;
    }
    // 1つのモジュールの読み込み失敗で全体が落ちないよう、個別に捕捉する
    try {
      const layers = await collectLayers(folder, filePath);
      if (layers === null) continue;

      const commandModule = await import(pathToFileURL(filePath).href);
      const commandData = commandModule.default || commandModule;

      // 部品マーカー（definePart）の認識:
      // マーカー付きモジュールは、他のモジュールから import されて組み立てられる
      // 部品なので、警告なしでスキップする。マーカーの無い不完全なモジュールは
      // 壊れたコマンドと区別できないため、従来どおり警告対象のままにする。
      if (isDraftPart(commandData)) {
        logger.info(`[Loader] 部品として認識しました（単体では登録しません）: ${filePath}`);
        continue;
      }

      // サブコマンド部品（defineSubcommand 形式）の認識:
      // data が SlashCommandSubcommandBuilder のモジュールは「部品」であり、
      // 単体コマンドとして登録しない。親コマンドが import して組み立てる前提で、
      // 警告も出さない（合図のある部品と、壊れたコマンドとを区別できるため）。
      if (
        commandData &&
        typeof commandData === 'object' &&
        commandData.data instanceof SlashCommandSubcommandBuilder
      ) {
        logger.info(
          `[Loader] サブコマンド部品として認識しました（単体では登録しません）: ${filePath}`,
        );
        continue;
      }

      if (
        !('data' in commandData && ('execute' in commandData || 'subcommands' in commandData))
      ) {
        logger.warn(`[WARNING] ${filePath} のコマンドには "data" または "execute" プロパティがありません。`);
        continue;
      }

      const command = commandData as Command | ContextMenuCommand;
      // data が ContextMenuCommandBuilder ならコンテキストメニューコマンドとして扱う。
      // 同名でも種類が違えば別コマンドとして共存できるため、重複判定は種類ごとに分ける。
      const kind = command.data instanceof ContextMenuCommandBuilder ? 'context' : 'chat';
      const seenKey = `${kind}:${command.data.name}`;
      const firstPath = seen.get(seenKey);
      if (firstPath) {
        logger.warn(
          `[WARNING] コマンド名 "${command.data.name}" が重複しています。${filePath} をスキップします（先に読み込んだ ${firstPath} を優先）。`,
        );
        continue;
      }
      seen.set(seenKey, filePath);
      registerLoaded(command, folder, file, filePath, layers);
    } catch (err) {
      logger.warn(`[WARNING] コマンドの読み込みに失敗しました: ${filePath}`, err);
    }
  }

  return loaded;
}

export interface LoadedEvent {
  event: BotEvent;
  /** モジュールファイル名（例: ready.ts） */
  file: string;
}

/**
 * events ルート配下を再帰的に走査し、有効なイベントモジュールを読み込む。
 * 読み込み失敗はファイル単位で隔離し、"name" を持たないモジュールはスキップする。
 */
export async function loadEventModules(
  eventsRoot: string,
  logger: Logger = consoleLogger,
): Promise<LoadedEvent[]> {
  const loaded: LoadedEvent[] = [];
  if (!fs.existsSync(eventsRoot)) {
    return loaded;
  }

  for (const { filePath, folder, file } of walkModuleFiles(eventsRoot)) {
    try {
      const eventModule = await import(pathToFileURL(filePath).href);
      const event = eventModule.default || eventModule;

      if (!event || typeof event !== 'object' || typeof event.execute !== 'function') {
        logger.warn(`[WARNING] ${filePath} のイベントには "execute" プロパティがありません。`);
        continue;
      }
      // name が無い場合は、親フォルダ名 → ファイル名の順に、既知のイベント名と
      // 一致するものを推論する。一致しない名前は整理用の名前として扱い、推論しない。
      if (typeof event.name !== 'string' || event.name.length === 0) {
        const folderName = folder === '.' ? undefined : folder.split(path.sep).pop();
        if (folderName && KNOWN_EVENT_NAMES.has(folderName)) {
          event.name = folderName;
        } else if (KNOWN_EVENT_NAMES.has(moduleBaseName(file))) {
          event.name = moduleBaseName(file);
        }
      }
      if (typeof event.name !== 'string' || event.name.length === 0) {
        logger.warn(
          `[WARNING] ${filePath} のイベントには "name" プロパティがなく、ファイル名・フォルダ名からも推論できません。`,
        );
        continue;
      }
      loaded.push({ event: event as BotEvent, file });
    } catch (err) {
      logger.warn(`[WARNING] イベントの読み込みに失敗しました: ${filePath}`, err);
    }
  }

  return loaded;
}

/** 読み込んだイベントを client に購読させる。 */
export function attachEvents(
  client: CustomClient,
  events: LoadedEvent[],
  logger: Logger = consoleLogger,
): void {
  for (const { event, file } of events) {
    const name = event.name;
    if (!name) continue;
    // when が false の場合はこのリスナーだけをスキップする。
    // when / execute の例外はここで捕捉し、他のリスナーや全体に伝播させない。
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- イベント引数は可変長で型が不定
    const handler = async (...args: any[]): Promise<void> => {
      try {
        if (event.when && !(await event.when(...args))) {
          return;
        }
        await event.execute(...args);
      } catch (err) {
        logger.error(`[ERROR] イベント "${name}" の処理中にエラーが発生しました:`, err);
      }
    };
    if (event.once) {
      client.once(name, handler);
    } else {
      client.on(name, handler);
    }
    logger.info(`[Loader] イベントを読み込みました: ${name} (${file})`);
  }
}

export interface LoadedTask {
  init: TaskModule;
  /** モジュールファイル名（例: daily.ts） */
  file: string;
}

/**
 * tasks ルート配下を再帰的に走査し、初期化関数を読み込む。
 * 実行（client への引き渡し）は呼び出し側が行う。
 */
export async function loadTaskModules(
  tasksRoot: string,
  logger: Logger = consoleLogger,
): Promise<LoadedTask[]> {
  const loaded: LoadedTask[] = [];
  if (!fs.existsSync(tasksRoot)) {
    return loaded;
  }

  for (const { filePath, file } of walkModuleFiles(tasksRoot)) {
    try {
      const taskModule = await import(pathToFileURL(filePath).href);
      const init = taskModule.default || taskModule;

      if (typeof init !== 'function') {
        logger.warn(`[WARNING] ${filePath} には有効な初期化関数 (export default) が存在しません。`);
        continue;
      }
      loaded.push({ init: init as TaskModule, file });
    } catch (err) {
      logger.warn(`[WARNING] タスクの読み込みに失敗しました: ${filePath}`, err);
    }
  }

  return loaded;
}

export interface LoadedComponent {
  component: Component;
  /** モジュールファイル名（例: ticketClose.ts） */
  file: string;
}

/**
 * components ルート配下を再帰的に走査し、コンポーネントモジュールを読み込む。
 * - customId（完全一致）と customIdPrefix（前方一致）はどちらか一方だけを指定する
 * - 完全一致の customId が重複した場合は、先に読み込んだものを優先し、後発は警告してスキップする
 * - ルートが存在しない場合は空配列を返す
 */
export async function loadComponentModules(
  componentsRoot: string,
  logger: Logger = consoleLogger,
): Promise<LoadedComponent[]> {
  const loaded: LoadedComponent[] = [];
  if (!fs.existsSync(componentsRoot)) {
    return loaded;
  }

  const seenExact = new Map<string, string>();
  for (const { filePath, file } of walkModuleFiles(componentsRoot)) {
    try {
      const componentModule = await import(pathToFileURL(filePath).href);
      const componentData = componentModule.default || componentModule;

      if (!componentData || typeof componentData !== 'object' || !('execute' in componentData)) {
        logger.warn(`[WARNING] ${filePath} のコンポーネントには "execute" プロパティがありません。`);
        continue;
      }
      const component = componentData as Component;
      const hasExact = typeof component.customId === 'string' && component.customId.length > 0;
      const hasPrefix =
        typeof component.customIdPrefix === 'string' && component.customIdPrefix.length > 0;
      if (hasExact && hasPrefix) {
        logger.warn(
          `[WARNING] ${filePath} のコンポーネントは customId と customIdPrefix のどちらか一方だけを指定してください。スキップします。`,
        );
        continue;
      }
      // どちらも指定が無い場合は、ファイル名を customId（完全一致）として推論する。
      let effectiveExact = hasExact;
      if (!hasExact && !hasPrefix) {
        component.customId = moduleBaseName(file);
        effectiveExact = true;
      }
      if (effectiveExact) {
        const firstPath = seenExact.get(component.customId as string);
        if (firstPath) {
          logger.warn(
            `[WARNING] customId "${component.customId}" が重複しています。${filePath} をスキップします（先に読み込んだ ${firstPath} を優先）。`,
          );
          continue;
        }
        seenExact.set(component.customId as string, filePath);
      }
      loaded.push({ component, file });
    } catch (err) {
      logger.warn(`[WARNING] コンポーネントの読み込みに失敗しました: ${filePath}`, err);
    }
  }

  return loaded;
}

/**
 * 明示登録されたコマンドモジュールを、ローダー経路と同じ LoadedCommand の形に整える。
 * 重複検知と permissions の表示連動はローダー経路と共有の処理を使う。
 * フォルダ由来の情報（folderGuards / folderMiddleware）は明示登録では効かないため、
 * 付いていた場合は取り除く。
 */
export function prepareExplicitCommands(
  modules: readonly (Command | ContextMenuCommand)[],
  logger: Logger = consoleLogger,
): LoadedCommand[] {
  const loaded: LoadedCommand[] = [];
  const seen = new Map<string, string>();
  for (const mod of modules) {
    if (
      !mod ||
      typeof mod !== 'object' ||
      !('data' in mod) ||
      !mod.data ||
      !('execute' in mod || 'subcommands' in mod)
    ) {
      logger.warn(
        '[WARNING] 明示登録されたコマンドの形式が不正です（data と execute / subcommands が必要です）。スキップします。',
      );
      continue;
    }
    const command = mod as Command | ContextMenuCommand;
    delete command.folderGuards;
    if (command.data instanceof SlashCommandBuilder) {
      delete (command as Command).folderMiddleware;
    }
    const kind = command.data instanceof ContextMenuCommandBuilder ? 'context' : 'chat';
    const seenKey = `${kind}:${command.data.name}`;
    const first = seen.get(seenKey);
    if (first) {
      logger.warn(
        `[WARNING] コマンド名 "${command.data.name}" が重複しています。明示登録の後発をスキップします（先に登録された ${first} を優先）。`,
      );
      continue;
    }
    seen.set(seenKey, '明示登録');
    applyDefaultMemberPermissions(command, '(explicit registration)', logger);
    loaded.push({ command, folder: '.', file: `explicit:${command.data.name}` });
  }
  return loaded;
}

/**
 * 明示登録されたイベントモジュールを整える。
 * 名前推論は行わないため、name の無いモジュールは警告してスキップする。
 */
export function prepareExplicitEvents(
  modules: readonly BotEvent[],
  logger: Logger = consoleLogger,
): LoadedEvent[] {
  const loaded: LoadedEvent[] = [];
  for (const event of modules) {
    if (!event || typeof event !== 'object' || typeof event.execute !== 'function') {
      logger.warn(
        '[WARNING] 明示登録されたイベントの形式が不正です（execute が必要です）。スキップします。',
      );
      continue;
    }
    if (typeof event.name !== 'string' || event.name.length === 0) {
      logger.warn(
        '[WARNING] 明示登録されたイベントには "name" がありません。明示登録ではファイル名・フォルダ名からの推論を行わないため、スキップします。',
      );
      continue;
    }
    loaded.push({ event, file: `explicit:${event.name}` });
  }
  return loaded;
}

/**
 * 明示登録されたコンポーネントモジュールを整える。
 * customId の推論は行わないため、customId / customIdPrefix のどちらも無い
 * モジュールは警告してスキップする。
 */
export function prepareExplicitComponents(
  modules: readonly Component[],
  logger: Logger = consoleLogger,
): LoadedComponent[] {
  const loaded: LoadedComponent[] = [];
  const seenExact = new Map<string, string>();
  for (const component of modules) {
    if (!component || typeof component !== 'object' || typeof component.execute !== 'function') {
      logger.warn(
        '[WARNING] 明示登録されたコンポーネントの形式が不正です（execute が必要です）。スキップします。',
      );
      continue;
    }
    const hasExact = typeof component.customId === 'string' && component.customId.length > 0;
    const hasPrefix =
      typeof component.customIdPrefix === 'string' && component.customIdPrefix.length > 0;
    if (hasExact && hasPrefix) {
      logger.warn(
        '[WARNING] 明示登録されたコンポーネントは customId と customIdPrefix のどちらか一方だけを指定してください。スキップします。',
      );
      continue;
    }
    if (!hasExact && !hasPrefix) {
      logger.warn(
        '[WARNING] 明示登録されたコンポーネントには customId / customIdPrefix がありません。明示登録ではファイル名からの推論を行わないため、スキップします。',
      );
      continue;
    }
    if (hasExact) {
      const first = seenExact.get(component.customId as string);
      if (first) {
        logger.warn(
          `[WARNING] customId "${component.customId}" が重複しています。明示登録の後発をスキップします。`,
        );
        continue;
      }
      seenExact.set(component.customId as string, '明示登録');
    }
    loaded.push({ component, file: `explicit:${component.customId ?? component.customIdPrefix}` });
  }
  return loaded;
}

/** 明示登録されたタスクモジュールを整える。関数でないものは警告してスキップする。 */
export function prepareExplicitTasks(
  modules: readonly TaskModule[],
  logger: Logger = consoleLogger,
): LoadedTask[] {
  const loaded: LoadedTask[] = [];
  for (const init of modules) {
    if (typeof init !== 'function') {
      logger.warn(
        '[WARNING] 明示登録されたタスクの形式が不正です（初期化関数ではありません）。スキップします。',
      );
      continue;
    }
    loaded.push({ init, file: 'explicit' });
  }
  return loaded;
}

/**
 * baseDir/commands と baseDir/events を読み込み、client に登録する。
 * DraftApp.start() が使う内部経路で、テストからも利用する。
 */
export async function loadModules(
  client: CustomClient,
  baseDir: string,
  logger: Logger = consoleLogger,
): Promise<void> {
  const foldersPath = path.join(baseDir, 'commands');
  for (const { command, folder, file } of await loadCommandModules(foldersPath, logger)) {
    if (command.data instanceof ContextMenuCommandBuilder) {
      client.contextMenuCommands.set(command.data.name, command as ContextMenuCommand);
      logger.info(`[Loader] コンテキストメニューコマンドを読み込みました: ${command.data.name} (${folder}/${file})`);
    } else {
      client.commands.set(command.data.name, command as Command);
      logger.info(`[Loader] コマンドを読み込みました: ${command.data.name} (${folder}/${file})`);
    }
  }

  attachEvents(client, await loadEventModules(path.join(baseDir, 'events'), logger), logger);
}
