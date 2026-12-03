import type {
  AnySelectMenuInteraction,
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  ContextMenuCommandInteraction,
  ModalSubmitInteraction,
} from 'discord.js';
import type { Component, Command, ContextMenuCommand, CustomClient } from './client.js';
import type { DraftApp } from './framework.js';
import type { StandardMessageKey } from './messages.js';

/** すべての実行コンテキストに共通する部分。 */
export interface BaseContext {
  /** Discord client（commands コレクションと context を保持する）。 */
  client: CustomClient;
  /** アプリケーション本体。 */
  app: DraftApp;
  /** FrameworkOptions.context で渡した共有オブジェクト（client.context と同一）。 */
  context: Record<string, unknown>;
  /** この実行専用の作業領域。ミドルウェア間の受け渡しに使う。 */
  state: Record<string, unknown>;
  /** 解決済みロケール（例: 'ja', 'en'）。標準文面の選択に使われる。 */
  locale: string;
  /** フレームワーク標準文面を取得する（この実行のロケールで解決される）。 */
  t: (key: StandardMessageKey, vars?: Record<string, string | number>) => string;
}

/**
 * コマンド実行時のコンテキスト。ミドルウェアと execute の第2引数に渡される。
 */
export interface CommandContext extends BaseContext {
  /** 実行中の interaction。 */
  interaction: ChatInputCommandInteraction;
  /** 実行対象のコマンドモジュール。 */
  command: Command;
  /** 実行対象のコマンド名。 */
  commandName: string;
}

/**
 * ミドルウェア。next() を呼ぶと後段（次のミドルウェア→ガード→execute）が実行される。
 * next() を呼ばなければそこで処理が止まる（拒否応答などはミドルウェア側で行う）。
 */
export type Middleware = (
  ctx: CommandContext,
  next: () => Promise<void>,
) => Promise<void> | void;

/** ボタン・セレクトメニュー・モーダルの interaction の総称。 */
export type ComponentInteraction =
  | ButtonInteraction
  | AnySelectMenuInteraction
  | ModalSubmitInteraction;

/** コンポーネント実行時のコンテキスト。 */
export interface ComponentContext extends BaseContext {
  /** 実行中の interaction（ボタン／セレクトメニュー／モーダル）。 */
  interaction: ComponentInteraction;
  /** 実行対象のコンポーネントモジュール。 */
  component: Component;
  /** 押されたコンポーネントの customId（そのままの値）。 */
  customId: string;
}

/** コンポーネント専用のミドルウェア。 */
export type ComponentMiddleware = (
  ctx: ComponentContext,
  next: () => Promise<void>,
) => Promise<void> | void;

/** コンテキストメニューコマンド実行時のコンテキスト。 */
export interface ContextMenuContext extends BaseContext {
  /** 実行中の interaction。 */
  interaction: ContextMenuCommandInteraction;
  /** 実行対象のコマンドモジュール。 */
  command: ContextMenuCommand;
  /** 実行対象のコマンド名。 */
  commandName: string;
}

/** autocomplete 実行時のコンテキスト。 */
export interface AutocompleteContext extends BaseContext {
  /** 実行中の interaction。 */
  interaction: AutocompleteInteraction;
  /** 対象のコマンドモジュール。 */
  command: Command;
  /** 対象のコマンド名。 */
  commandName: string;
}

/** Autocomplete 専用ミドルウェア。next() を呼ばない場合は後続処理を中断する。 */
export type AutocompleteMiddleware = (
  ctx: AutocompleteContext,
  next: () => Promise<void>,
) => Promise<void> | void;
