import fs from 'node:fs';
import path from 'node:path';
import { ContextMenuCommandBuilder, Events, GatewayIntentBits } from 'discord.js';
import {
  CustomClient,
  type BotEvent,
  type Command,
  type Component,
  type ContextMenuCommand,
  type CooldownStore,
  type GuardSpec,
  type TaskModule,
} from './client.js';
import type { AutocompleteMiddleware, CommandContext, Middleware } from './context.js';
import { createInteractionHandler } from './dispatcher.js';
import { createGuardEvaluator, createGuardMiddleware } from './guards.js';
import {
  attachEvents,
  loadCommandModules,
  loadComponentModules,
  loadTaskModules,
  loadEventModules,
  prepareExplicitCommands,
  prepareExplicitComponents,
  prepareExplicitEvents,
  prepareExplicitTasks,
} from './loader.js';
import { consoleLogger, type Logger } from './logger.js';
import { createMessageResolver, type MessagesConfig } from './messages.js';
import {
  OWNER_ROLE,
  RoleRegistry,
  resolveApplicationOwnerIds,
  type RolesConfig,
} from './roles.js';

export interface FrameworkOptions {
  /** Discord Bot のトークン（必須）。 */
  token: string;
  /**
   * 使用する Gateway Intent。GatewayIntentBits の値、または名前の文字列で指定する。
   * 未設定の場合は Guilds のみ。存在しない名前は警告を出して無視する。
   * 特権 Intent は Discord Developer Portal で有効化されていないとログインに失敗する。
   */
  intents?: readonly (GatewayIntentBits | string)[];
  /** コマンドモジュールの置き場所。未指定の場合は <cwd>/commands。 */
  commandsDir?: string;
  /** イベントモジュールの置き場所。未指定の場合は <cwd>/events。 */
  eventsDir?: string;
  /** タスクモジュールの置き場所。未指定の場合は <cwd>/tasks。 */
  tasksDir?: string;
  /** コンポーネント（ボタン／セレクト／モーダル）モジュールの置き場所。未指定の場合は <cwd>/components。 */
  componentsDir?: string;
  /**
   * コマンドの明示登録。指定した種類については Dir ローダーを使わず、この配列だけを登録する
   * （空配列なら0件）。ローダーは既定のまま第一級で、これはローダーの制約
   * （固定ディレクトリ、全ファイル走査、フォルダ由来の付加情報や推論の規則）が
   * 邪魔になる場合に、制約を受けずに登録するための方法である。
   * フォルダガード／フォルダミドルウェア／Autocomplete フォルダミドルウェアは効かず、サブコマンドはレコード形式で書く。
   */
  commands?: readonly (Command | ContextMenuCommand)[];
  /** イベントの明示登録。commands と同じ置き換えの規則。name の推論は行わないため name は必須。 */
  events?: readonly BotEvent[];
  /** コンポーネントの明示登録。customId の推論は行わないため customId / customIdPrefix は必須。 */
  components?: readonly Component[];
  /** タスクの明示登録。commands と同じ置き換えの規則。 */
  tasks?: readonly TaskModule[];
  /** 起動時ログインのタイムアウト（ミリ秒）。既定は 60,000。 */
  loginTimeoutMs?: number;
  /** フレームワーク標準文面の多言語設定（既定ロケールとロケール別カタログ）。 */
  messages?: MessagesConfig;
  /** コマンド等から参照する共有オブジェクト。client.context としても公開される。 */
  context?: Record<string, unknown>;
  /** app レベルのミドルウェア（登録順に実行される）。app.use() でも追加できる。 */
  middleware?: Middleware[];
  /** Autocomplete 専用の app レベルミドルウェア。app.useAutocomplete() でも追加できる。 */
  autocompleteMiddleware?: AutocompleteMiddleware[];
  /**
   * 全体ガード。全コマンド／Autocomplete／コンポーネント／コンテキストメニューに最外層として効く
   * （例: `{ guildOnly: true }` で Bot 全体をサーバー内専用にする）。
   * 読み込み時に行う permissions の表示連動には反映されない。
   */
  globalGuard?: GuardSpec;
  /**
   * クールダウンの記録の保存先。未指定はメモリ管理（再起動でリセット）。
   * DB などの実装を渡すと、再起動をまたいだ保持や複数プロセスでの共有ができる。
   */
  cooldownStore?: CooldownStore;
  /**
   * Bot 全体の役職定義（役職名 → ユーザー ID の一覧）。Command.roles の照合先。
   * 組み込み役職 'owner' はアプリケーション所有者（チーム所有ならメンバー全員）から
   * ログイン後に自動解決されるため、通常は書く必要がない。
   * 'owner' に ID を書いた場合は自動解決分への追加になる。
   */
  roles?: RolesConfig;
  /**
   * 組み込み役職 'owner' をアプリケーション所有者から自動解決するか（既定 true）。
   * false の場合、'owner' は roles で定義した一覧そのものになる
   * （運用上のオーナーとアプリ所有者を分けたい場合に使う）。
   */
  autoResolveOwner?: boolean;
  /**
   * Bot 役職の階層（上位から順に並べた役職名）。
   * 指定すると、下位の役職を要求するコマンドを上位の役職でも実行できる
   * （例: ['admin', 'mod'] なら roles: ['mod'] を admin も通る）。
   * 未指定の場合は完全一致のみ。'owner' は常に最上位として扱う。
   */
  roleHierarchy?: string[];
  /** ログ出力先。既定は console。 */
  logger?: Logger;
  /** コマンド実行でエラーが発生したときに呼ばれる通知フック（エラー応答は通常どおり行われる）。 */
  onError?: (error: unknown, ctx: CommandContext) => Promise<void> | void;
  /** ログイン成功後に1回呼ばれる。例外が出た場合は起動失敗として扱う。DB 接続などに使う。 */
  onStart?: (app: DraftApp) => Promise<void> | void;
  /** stop() の中で client の破棄前に呼ばれる。例外はログに残し、終了処理は続ける。DB 切断などに使う。 */
  onStop?: (app: DraftApp) => Promise<void> | void;
  /**
   * SIGTERM / SIGINT を受けたら stop() して終了するハンドラを登録するか。
   * 既定は true。このハンドラだけは終了のために process.exit(0) を呼ぶ。
   */
  handleSignals?: boolean;
}

/** Intent の指定（値または名前）を GatewayIntentBits の配列に解決する。 */
function resolveIntents(
  input: readonly (GatewayIntentBits | string)[] | undefined,
  logger: Logger,
): GatewayIntentBits[] {
  if (!input || input.length === 0) {
    return [GatewayIntentBits.Guilds];
  }

  const intents: GatewayIntentBits[] = [];
  for (const item of input) {
    if (typeof item === 'number') {
      intents.push(item);
      continue;
    }
    const value = (GatewayIntentBits as Record<string, unknown>)[item];
    if (typeof value === 'number') {
      intents.push(value as GatewayIntentBits);
    } else {
      logger.warn(`[WARNING] 不明な Intent 名 "${item}" が含まれています。無視します。`);
    }
  }

  return intents.length > 0 ? intents : [GatewayIntentBits.Guilds];
}

export class DraftApp {
  readonly client: CustomClient;
  readonly context: Record<string, unknown>;
  readonly logger: Logger;
  /** Bot 全体の役職の登録簿。'owner' はログイン後に自動解決されて追加される。 */
  readonly roles: RoleRegistry;

  private readonly options: FrameworkOptions;
  private readonly appMiddleware: Middleware[];
  private readonly autocompleteMiddleware: AutocompleteMiddleware[];
  private readonly taskStops: (() => void)[] = [];
  private started = false;
  private shuttingDown = false;
  private readonly onSigterm = () => void this.handleSignal('SIGTERM');
  private readonly onSigint = () => void this.handleSignal('SIGINT');

  constructor(options: FrameworkOptions) {
    if (!options?.token) {
      throw new Error('[Draft] FrameworkOptions.token is required.');
    }
    this.options = options;
    this.logger = options.logger ?? consoleLogger;
    this.roles = new RoleRegistry(options.roles ?? {}, options.roleHierarchy ?? []);
    this.context = options.context ?? {};
    this.appMiddleware = [...(options.middleware ?? [])];
    this.autocompleteMiddleware = [...(options.autocompleteMiddleware ?? [])];
    this.client = new CustomClient({ intents: resolveIntents(options.intents, this.logger) });
    this.client.context = this.context;
  }

  /** app レベルのミドルウェアを追加する（追加順に実行される）。 */
  use(middleware: Middleware): this {
    this.appMiddleware.push(middleware);
    return this;
  }

  /** Autocomplete 専用の app レベルミドルウェアを追加する。 */
  useAutocomplete(middleware: AutocompleteMiddleware): this {
    this.autocompleteMiddleware.push(middleware);
    return this;
  }

  /** 登録済みタスクの停止処理を一度ずつ実行する。 */
  private stopTasks(): void {
    for (const stop of this.taskStops.splice(0)) {
      try {
        stop();
      } catch (err) {
        this.logger.error('[Draft] タスクの停止中にエラーが発生しました:', err);
      }
    }
  }

  /**
   * モジュールの読み込みと Discord へのログインを行う。
   * 失敗した場合は例外を投げる（フレームワークは勝手に process.exit しない）。
   */
  async start(): Promise<void> {
    if (this.started) {
      throw new Error('[Draft] start() has already been called.');
    }

    const cwd = process.cwd();
    const commandsDir = this.options.commandsDir ?? path.join(cwd, 'commands');
    const eventsDir = this.options.eventsDir ?? path.join(cwd, 'events');
    const tasksDir = this.options.tasksDir ?? path.join(cwd, 'tasks');
    const componentsDir = this.options.componentsDir ?? path.join(cwd, 'components');

    // 指定されたディレクトリが無い場合は、無言で0件にならないよう警告する。
    // ただし tasksDir / componentsDir は「未指定なら使わない」が普通の使い方なので、
    // 明示された場合だけ警告する（未指定の既定値では警告しない）。
    for (const [label, dir] of [
      ...(this.options.commands === undefined ? [['commandsDir', commandsDir] as const] : []),
      ...(this.options.events === undefined ? [['eventsDir', eventsDir] as const] : []),
      ...(this.options.tasksDir !== undefined && this.options.tasks === undefined
        ? [['tasksDir', tasksDir] as const]
        : []),
      ...(this.options.componentsDir !== undefined && this.options.components === undefined
        ? [['componentsDir', componentsDir] as const]
        : []),
    ] as const) {
      if (!fs.existsSync(dir)) {
        this.logger.warn(`[WARNING] ${label} が存在しません: ${dir}（該当モジュールは読み込まれません）`);
      }
    }

    const loadedCommands =
      this.options.commands !== undefined
        ? prepareExplicitCommands(this.options.commands, this.logger)
        : await loadCommandModules(commandsDir, this.logger);
    for (const { command, folder, file } of loadedCommands) {
      if (command.data instanceof ContextMenuCommandBuilder) {
        this.client.contextMenuCommands.set(
          command.data.name,
          command as ContextMenuCommand,
        );
        this.logger.info(`[Loader] コンテキストメニューコマンドを読み込みました: ${command.data.name} (${folder}/${file})`);
      } else {
        this.client.commands.set(command.data.name, command as Command);
        this.logger.info(`[Loader] コマンドを読み込みました: ${command.data.name} (${folder}/${file})`);
      }
    }

    const loadedComponents =
      this.options.components !== undefined
        ? prepareExplicitComponents(this.options.components, this.logger)
        : await loadComponentModules(componentsDir, this.logger);
    for (const { component, file } of loadedComponents) {
      this.client.components.push(component);
      const target = component.customId ?? `${component.customIdPrefix}*`;
      this.logger.info(`[Loader] コンポーネントを読み込みました: ${target} (${file})`);
    }

    attachEvents(
      this.client,
      this.options.events !== undefined
        ? prepareExplicitEvents(this.options.events, this.logger)
        : await loadEventModules(eventsDir, this.logger),
      this.logger,
    );

    // コマンドのディスパッチャはフレームワーク内部で取り付ける
    const guardEvaluator = createGuardEvaluator({
      roles: this.roles,
      logger: this.logger,
      messages: createMessageResolver(this.options.messages ?? {}),
      ...(this.options.cooldownStore ? { cooldownStore: this.options.cooldownStore } : {}),
    });
    const guard = createGuardMiddleware(guardEvaluator, this.options.globalGuard);
    this.client.on(
      Events.InteractionCreate,
      createInteractionHandler({
        app: this,
        appMiddleware: this.appMiddleware,
        autocompleteMiddleware: this.autocompleteMiddleware,
        guard,
        guardEvaluator,
        logger: this.logger,
        context: this.context,
        ...(this.options.globalGuard ? { globalGuard: this.options.globalGuard } : {}),
        ...(this.options.messages ? { messages: this.options.messages } : {}),
        ...(this.options.onError ? { onError: this.options.onError } : {}),
      }),
    );

    const loadedTasks =
      this.options.tasks !== undefined
        ? prepareExplicitTasks(this.options.tasks, this.logger)
        : await loadTaskModules(tasksDir, this.logger);
    for (const { init, file } of loadedTasks) {
      try {
        const stop = init(this.client);
        if (typeof stop === 'function') {
          this.taskStops.push(stop);
        }
        this.logger.info(`⏰ タスクを起動しました: ${file}`);
      } catch (err) {
        this.logger.error(`[ERROR] タスク [${file}] の初期化に失敗しました:`, err);
      }
    }

    // Discord ログイン（起動時にいつまでもぶら下がらないようタイムアウト付き）
    const loginTimeoutMs = this.options.loginTimeoutMs ?? 60_000;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.client.login(this.options.token),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Login timed out after ${loginTimeoutMs}ms`)),
            loginTimeoutMs,
          );
          timer.unref();
        }),
      ]);
    } catch (err) {
      // ログイン失敗時も、ログイン前に起動したタスクを必ず停止してから client を片付ける。
      this.stopTasks();
      try {
        await this.client.destroy();
      } catch {
        // 片付けのエラーは無視する
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }

    // 組み込み役職 'owner' を、アプリケーションのメタデータ（所有者）から自動解決する。
    // 失敗しても起動は続け、'owner' は options で設定された分のみで判定する（fail-closed）。
    // autoResolveOwner: false の場合は解決自体を行わず、設定分のみが 'owner' になる。
    if (this.options.autoResolveOwner ?? true) {
      try {
        const ownerIds = await resolveApplicationOwnerIds(this.client);
        this.roles.add(OWNER_ROLE, ownerIds);
      } catch (err) {
        this.logger.warn(
          '[Draft] アプリケーション所有者の自動解決に失敗しました。owner 役職は設定分のみで判定します:',
          err,
        );
      }
    }

    this.started = true;
    if (this.options.handleSignals !== false) {
      process.on('SIGTERM', this.onSigterm);
      process.on('SIGINT', this.onSigint);
    }

    try {
      await this.options.onStart?.(this);
    } catch (err) {
      // onStart の失敗は起動失敗として扱い、ログイン済みの client を片付けてから投げ直す
      await this.stop();
      throw err;
    }
  }

  /** 終了処理。複数回呼んでも安全（2回目以降は何もしない）。 */
  async stop(): Promise<void> {
    if (!this.started) return;
    this.started = false;

    process.removeListener('SIGTERM', this.onSigterm);
    process.removeListener('SIGINT', this.onSigint);

    try {
      await this.options.onStop?.(this);
    } catch (err) {
      this.logger.error('[Draft] onStop でエラーが発生しました:', err);
    }

    this.stopTasks();

    try {
      await this.client.destroy();
    } catch {
      // 終了中のエラーは無視する
    }
  }

  private async handleSignal(signal: string): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    this.logger.info(`[Shutdown] Received ${signal}, shutting down...`);
    await this.stop();
    process.exit(0);
  }
}

/** Draft アプリケーションを生成する。 */
export function createFramework(options: FrameworkOptions): DraftApp {
  return new DraftApp(options);
}
