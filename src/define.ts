import type {
  BotEvent,
  Command,
  Component,
  ContextMenuCommand,
  ParentCommand,
  SubcommandModule,
  TaskModule,
  GuardSpec,
} from './client.js';
import type { AutocompleteMiddleware, Middleware } from './context.js';

/**
 * コマンドモジュールを定義する。
 * 型補完とバリデーションの入口として、オブジェクトをそのまま返す。
 */
export function defineCommand(command: Command): Command {
  return command;
}

/** コンテキストメニューコマンドモジュールを定義する。 */
export function defineContextMenuCommand(command: ContextMenuCommand): ContextMenuCommand {
  return command;
}

/** コンポーネント（ボタン／セレクト／モーダル）モジュールを定義する。 */
export function defineComponent(component: Component): Component {
  return component;
}

/** フォルダ単位のガード（`_guard.ts` の中身）を定義する。 */
export function defineGuard(spec: GuardSpec): GuardSpec {
  return spec;
}

/** ミドルウェア（フォルダ単位の `_middleware.ts` など）を定義する。 */
export function defineMiddleware(middleware: Middleware): Middleware {
  return middleware;
}

/** Autocomplete 専用ミドルウェアを定義する。 */
export function defineAutocompleteMiddleware(middleware: AutocompleteMiddleware): AutocompleteMiddleware {
  return middleware;
}

/** フォルダ形式のサブコマンドファイルを定義する。 */
export function defineSubcommand(module: SubcommandModule): SubcommandModule {
  return module;
}

/** フォルダ形式の親コマンド（`_command.ts` の中身）を定義する。 */
export function defineParentCommand(command: ParentCommand): ParentCommand {
  return command;
}

/** イベントモジュールを定義する。 */
export function defineEvent(event: BotEvent): BotEvent {
  return event;
}

/** タスクモジュール（初期化関数）を定義する。 */
export function defineTask(init: TaskModule): TaskModule {
  return init;
}

/**
 * 部品マーカーのキー。Symbol.for を使うため、パッケージが二重に
 * 読み込まれても同じキーで照合できる。
 */
export const PART_MARKER: symbol = Symbol.for('@qelvorn/draft.part');

/**
 * その値が部品マーカー付きかどうかを返す。
 * コマンドローダーが「部品」と「壊れたモジュール」を区別するために使う。
 */
export function isDraftPart(value: unknown): boolean {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    (value as Record<symbol, unknown>)[PART_MARKER] === true
  );
}

/**
 * 部品（他のモジュールから import されて組み立てられる断片）を定義する。
 * 返した値には外部から見えない部品マーカー（non-enumerable）が付く。
 * コマンドローダーはマーカー付きモジュールを「部品」として警告なしで
 * スキップするため、builder を持たない SubcommandSpec だけのファイル等を
 * commands/ 直下に置いて、親コマンドが import して組み立てる使い方ができる。
 * マーカーは non-enumerable なので、spread や subcommands レコードへの
 * 組み込みに漏れることはない。
 */
export function definePart<T>(part: T): T {
  if (part !== null && (typeof part === 'object' || typeof part === 'function')) {
    Object.defineProperty(part, PART_MARKER, {
      value: true,
      enumerable: false,
      writable: false,
      configurable: true,
    });
  }
  return part;
}
