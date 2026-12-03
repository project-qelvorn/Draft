import {
  MessageFlags,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type ContextMenuCommandInteraction,
  type Interaction,
  type InteractionReplyOptions,
} from 'discord.js';
import type { Component, GuardSpec, SubcommandSpec } from './client.js';
import type {
  AutocompleteContext,
  ComponentContext,
  ComponentInteraction,
  ContextMenuContext,
  CommandContext,
  AutocompleteMiddleware,
  Middleware,
} from './context.js';
import type { DraftApp } from './framework.js';
import type { GuardEvaluator } from './guards.js';
import { consoleLogger, type Logger } from './logger.js';
import { createMessageResolver, type MessagesConfig } from './messages.js';

export interface DispatcherOptions {
  /** アプリケーション本体（ctx.app として渡される）。 */
  app: DraftApp;
  /** app レベルのミドルウェア（FrameworkOptions.middleware と app.use() の蓄積先そのもの）。 */
  appMiddleware: Middleware[];
  /** Autocomplete に適用する App レベルの専用ミドルウェア。 */
  autocompleteMiddleware?: AutocompleteMiddleware[];
  /** 組み込みガード（宣言的フィールドの検査）。app ミドルウェアの後段に差し込まれる。 */
  guard?: Middleware;
  /** ガードの評価器（サブコマンドやコンテキストメニューの層判定に使う）。 */
  guardEvaluator?: GuardEvaluator;
  /**
   * 全体ガード（すべてのコマンド／Autocomplete／コンポーネント／コンテキストメニューに効く最外層）。
   * コマンドについては guard ミドルウェア側でも同じものが判定される。
   */
  globalGuard?: GuardSpec;
  /** ログ出力先。 */
  logger?: Logger;
  /** 標準文面の設定。 */
  messages?: MessagesConfig;
  /** FrameworkOptions.context の共有オブジェクト。 */
  context?: Record<string, unknown>;
  /** コマンド実行でエラーが発生したときに呼ばれる通知フック。 */
  onError?: (error: unknown, ctx: CommandContext) => Promise<void> | void;
}

/**
 * interaction のディスパッチャ。
 * Draft が内部で InteractionCreate に取り付けるため、利用者が用意する必要はない。
 *
 * 対象は4種類:
 * - チャットインプットコマンド（サブコマンド振り分けを含む）
 *   実行順序: app ミドルウェア → 組み込みガード → コマンド個別ミドルウェア
 *   →（サブコマンドのガード → サブコマンド個別ミドルウェア）→ ハンドラ
 * - コンテキストメニューコマンド（ガードのみ。ミドルウェアは通らない）
 * - コンポーネント（ボタン／セレクト／モーダル。ガード → コンポーネント個別ミドルウェア → ハンドラ）
 * - autocomplete（App Middleware → Guard → Folder Middleware → Command Middleware → Handler）
 *
 * どこで例外が出てもここで捕捉し、プロセスを落とさずに標準文面で応答する。
 */
export function createInteractionHandler(options: DispatcherOptions) {
  const logger = options.logger ?? consoleLogger;
  const resolver = createMessageResolver(options.messages ?? {});
  const sharedContext = options.context ?? {};

  const replyError = async (
    interaction: ChatInputCommandInteraction | ContextMenuCommandInteraction | ComponentInteraction,
    content: string,
  ): Promise<void> => {
    const payload: InteractionReplyOptions = {
      content,
      flags: MessageFlags.Ephemeral,
    };
    try {
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload);
      } else {
        await interaction.reply(payload);
      }
    } catch {
      // エラー応答自体に失敗してもプロセスは落とさない
    }
  };

  const handleCommand = async (interaction: ChatInputCommandInteraction): Promise<void> => {
    const client = options.app.client;
    const command = client.commands.get(interaction.commandName);
    if (!command) {
      logger.error(`[Interaction] 未登録のコマンドが呼ばれました: ${interaction.commandName}`);
      return;
    }

    const locale = resolver.resolveLocale(interaction.locale);
    const ctx: CommandContext = {
      interaction,
      client,
      app: options.app,
      command,
      commandName: interaction.commandName,
      context: sharedContext,
      state: {},
      locale,
      t: (key, vars) => resolver.resolve(locale, key, vars),
    };

    // サブコマンドの振り分けは、コマンド共通のミドルウェアを通った後に行う
    const dispatchFinal = async (): Promise<void> => {
      if (!command.subcommands) {
        if (!command.execute) {
          throw new Error(`[Draft] コマンド "${command.data.name}" に execute も subcommands もありません。`);
        }
        await command.execute(interaction, ctx);
        return;
      }
      const group = interaction.options.getSubcommandGroup(false);
      const sub = interaction.options.getSubcommand(false);
      const key = group ? `${group}.${sub}` : sub;
      const entry = (key && command.subcommands[key]) || (sub && command.subcommands[sub]);
      if (!entry) {
        throw new Error(
          `[Draft] コマンド "${command.data.name}" にサブコマンド "${key}" のハンドラがありません。`,
        );
      }
      if (typeof entry === 'function') {
        await entry(interaction, ctx);
        return;
      }
      const spec = entry as SubcommandSpec;
      if (options.guardEvaluator) {
        const scopeName = `${ctx.commandName} ${key}`;
        const passed = await options.guardEvaluator.runLayers(
          interaction,
          [{ spec, scope: scopeName }],
          scopeName,
          ctx.t,
        );
        if (!passed) return;
      }
      const subChain = spec.use ?? [];
      const runSub = async (index: number): Promise<void> => {
        if (index < subChain.length) {
          const middleware = subChain[index] as Middleware;
          await middleware(ctx, () => runSub(index + 1));
          return;
        }
        await spec.execute(interaction, ctx);
      };
      await runSub(0);
    };

    const chain: Middleware[] = [
      ...options.appMiddleware,
      ...(options.guard ? [options.guard] : []),
      ...(command.folderMiddleware ?? []),
      ...(command.use ?? []),
    ];

    const run = async (index: number): Promise<void> => {
      if (index < chain.length) {
        const middleware = chain[index] as Middleware;
        await middleware(ctx, () => run(index + 1));
        return;
      }
      await dispatchFinal();
    };

    try {
      await run(0);
    } catch (error) {
      logger.error(
        `[Interaction] コマンドの実行中にエラーが発生しました: ${interaction.commandName}`,
        error,
      );
      try {
        await options.onError?.(error, ctx);
      } catch {
        // 通知フックのエラーは無視する
      }
      await replyError(interaction, ctx.t('commandError'));
    }
  };

  const handleContextMenu = async (
    interaction: ContextMenuCommandInteraction,
  ): Promise<void> => {
    const client = options.app.client;
    const command = client.contextMenuCommands.get(interaction.commandName);
    if (!command) {
      logger.error(`[Interaction] 未登録のコンテキストメニューコマンドが呼ばれました: ${interaction.commandName}`);
      return;
    }

    const locale = resolver.resolveLocale(interaction.locale);
    const ctx: ContextMenuContext = {
      interaction,
      client,
      app: options.app,
      command,
      commandName: interaction.commandName,
      context: sharedContext,
      state: {},
      locale,
      t: (key, vars) => resolver.resolve(locale, key, vars),
    };

    try {
      if (options.guardEvaluator) {
        const layers = [
          ...(options.globalGuard ? [{ spec: options.globalGuard, scope: 'global' }] : []),
          ...(command.folderGuards ?? []).map((spec, index) => ({
            spec,
            scope: `${ctx.commandName}:folder${index}`,
          })),
          { spec: command, scope: ctx.commandName },
        ];
        const passed = await options.guardEvaluator.runLayers(
          interaction,
          layers,
          ctx.commandName,
          ctx.t,
        );
        if (!passed) return;
      }
      await command.execute(interaction, ctx);
    } catch (error) {
      logger.error(
        `[Interaction] コンテキストメニューコマンドの実行中にエラーが発生しました: ${interaction.commandName}`,
        error,
      );
      await replyError(interaction, ctx.t('commandError'));
    }
  };

  const handleAutocomplete = async (interaction: AutocompleteInteraction): Promise<void> => {
    const client = options.app.client;
    const command = client.commands.get(interaction.commandName);
    if (!command?.autocomplete) return;
    const locale = resolver.resolveLocale(interaction.locale);
    const ctx: AutocompleteContext = { interaction, client, app: options.app, command, commandName: interaction.commandName, context: sharedContext, state: {}, locale, t: (key, vars) => resolver.resolve(locale, key, vars) };
    const respondEmpty = async (): Promise<void> => {
      if (interaction.responded) return;
      try { await interaction.respond([]); } catch { /* 応答失敗でプロセスを落とさない */ }
    };
    try {
      const group = interaction.options.getSubcommandGroup(false);
      const sub = interaction.options.getSubcommand(false);
      const subcommandKey = group && sub ? `${group}.${sub}` : sub;
      const entry = (subcommandKey && command.subcommands?.[subcommandKey]) || (sub && command.subcommands?.[sub]);
      const subcommandSpec = entry && typeof entry !== 'function' ? entry : undefined;
      const scopeName = subcommandKey ? `${ctx.commandName} ${subcommandKey}` : ctx.commandName;
      const runAfterAppMiddleware = async (): Promise<void> => {
        if (options.guardEvaluator && command.autocompleteGuard !== false) {
          const layers = [
            ...(options.globalGuard ? [{ spec: options.globalGuard, scope: 'global' }] : []),
            ...(command.folderGuards ?? []).map((spec, index) => ({ spec, scope: `${ctx.commandName}:folder${index}` })),
            { spec: command, scope: ctx.commandName },
            ...(subcommandSpec ? [{ spec: subcommandSpec, scope: scopeName }] : []),
          ];
          const passed = await options.guardEvaluator.runLayers(interaction, layers, scopeName, ctx.t, { skipCooldown: true, onDeny: respondEmpty });
          if (!passed) return;
        }
        const chain: AutocompleteMiddleware[] = [
          ...(command.folderAutocompleteMiddleware ?? []),
          ...(command.autocompleteUse ?? []),
          ...(subcommandSpec?.autocompleteUse ?? []),
        ];
        const runCommandMiddleware = async (index: number): Promise<void> => {
          if (index < chain.length) { await chain[index]?.(ctx, () => runCommandMiddleware(index + 1)); return; }
          await command.autocomplete?.(interaction, ctx);
        };
        await runCommandMiddleware(0);
      };
      const appChain = options.autocompleteMiddleware ?? [];
      const runAppMiddleware = async (index: number): Promise<void> => {
        if (index < appChain.length) { await appChain[index]?.(ctx, () => runAppMiddleware(index + 1)); return; }
        await runAfterAppMiddleware();
      };
      await runAppMiddleware(0);
      await respondEmpty();
    } catch (error) {
      logger.error(`[Interaction] autocomplete の実行中にエラーが発生しました: ${interaction.commandName}`, error);
      await respondEmpty();
    }
  };

  const findComponent = (customId: string): Component | undefined => {
    const components = options.app.client.components;
    const exact = components.find((component) => component.customId === customId);
    if (exact) return exact;
    let best: Component | undefined;
    for (const component of components) {
      if (component.customIdPrefix && customId.startsWith(component.customIdPrefix)) {
        if (!best || (component.customIdPrefix.length > (best.customIdPrefix?.length ?? 0))) {
          best = component;
        }
      }
    }
    return best;
  };

  const handleComponent = async (interaction: ComponentInteraction): Promise<void> => {
    const component = findComponent(interaction.customId);
    if (!component) {
      // Draft に登録のない customId は、利用者側のリスナーの管轄かもしれないので黙って離れる
      return;
    }

    const locale = resolver.resolveLocale(interaction.locale);
    const ctx: ComponentContext = {
      interaction,
      client: options.app.client,
      app: options.app,
      component,
      customId: interaction.customId,
      context: sharedContext,
      state: {},
      locale,
      t: (key, vars) => resolver.resolve(locale, key, vars),
    };

    try {
      if (options.guardEvaluator) {
        const scopeName = `component:${interaction.customId}`;
        const passed = await options.guardEvaluator.runLayers(
          interaction,
          [
            ...(options.globalGuard ? [{ spec: options.globalGuard, scope: 'global' }] : []),
            { spec: component, scope: scopeName },
          ],
          scopeName,
          ctx.t,
        );
        if (!passed) return;
      }
      const chain = component.use ?? [];
      const run = async (index: number): Promise<void> => {
        if (index < chain.length) {
          const middleware = chain[index] as NonNullable<(typeof chain)[number]>;
          await middleware(ctx, () => run(index + 1));
          return;
        }
        await component.execute(interaction, ctx);
      };
      await run(0);
    } catch (error) {
      logger.error(
        `[Interaction] コンポーネントの実行中にエラーが発生しました: ${interaction.customId}`,
        error,
      );
      await replyError(interaction, ctx.t('commandError'));
    }
  };

  return async (interaction: Interaction): Promise<void> => {
    if (interaction.isChatInputCommand()) {
      await handleCommand(interaction);
      return;
    }
    if (interaction.isContextMenuCommand()) {
      await handleContextMenu(interaction);
      return;
    }
    if (interaction.isAutocomplete()) {
      await handleAutocomplete(interaction);
      return;
    }
    if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
      await handleComponent(interaction as ComponentInteraction);
    }
  };
}
