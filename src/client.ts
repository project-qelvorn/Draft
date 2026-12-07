import {
  Client,
  Collection,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type ContextMenuCommandBuilder,
  type ContextMenuCommandInteraction,
  type SlashCommandBuilder,
  type SlashCommandSubcommandBuilder,
} from 'discord.js';
import type {
  AutocompleteContext,
  AutocompleteMiddleware,
  CommandContext,
  ComponentContext,
  ComponentInteraction,
  ComponentMiddleware,
  ContextMenuContext,
  Middleware,
} from './context.js';

/**
 * 宣言的ガードの指定一式。コマンド自身のフィールドとして書くほか、
 * フォルダに置く `_guard.ts` の中身としても使う（フォルダ単位のガード）。
 * 各フィールドは独立した判定軸で、複数書いた場合はすべて満たす必要がある。
 */
/** ガードの解決関数・述語へ渡される最小限の interaction 情報。 */
export interface GuardResolverInteraction {
  user: { id: string };
  guildId: string | null;
  guild: { id: string } | null;
  /** 実行者がそのサーバーで持っている Discord ロールの ID 一覧（DM では空）。 */
  roleIds: readonly string[];
}

/**
 * 認可の述語。false を返すと実行を拒否する。
 * DB の認可表を引くなど、他のフィールドでは表せない判定に使う。
 * 例外を投げると、その実行はエラーとして扱われる。
 */
export type GuardPredicate = (
  interaction: GuardResolverInteraction,
) => boolean | Promise<boolean>;

/**
 * クールダウンの解決関数。実行のたびに呼ばれ、その実行に適用する
 * クールダウン（数値・詳細指定・その配列）を返す。undefined を返すと、
 * その実行ではクールダウンを適用しない。
 */
export type CooldownResolver = (
  interaction: GuardResolverInteraction,
) =>
  | number
  | CooldownSpec
  | readonly (number | CooldownSpec)[]
  | undefined
  | Promise<number | CooldownSpec | readonly (number | CooldownSpec)[] | undefined>;

/**
 * クールダウンの記録（キー → 実行時刻ミリ秒の一覧）の保存先。
 * 既定はメモリ管理（再起動でリセット）。DB などの実装を渡すと、
 * 再起動をまたいだ保持や複数プロセスでの共有ができる。
 */
export interface CooldownStore {
  get(key: string): Promise<readonly number[] | undefined>;
  set(key: string, timestamps: readonly number[]): Promise<void>;
}

/**
 * ID の一覧を動的に解決する関数（DB などから引く場合に使う）。
 * 実行のたびに呼ばれるため、必要なら呼び出し側でキャッシュすること。
 * 例外を投げると、その実行はエラーとして扱われる。
 */
export type IdListResolver = (
  interaction: GuardResolverInteraction,
) => readonly string[] | Promise<readonly string[]>;

/** クールダウンの詳細指定（オブジェクト形式）。 */
export interface CooldownSpec {
  /** 窓の中に許可する実行回数（既定 1）。 */
  limit?: number;
  /** 窓の長さ（秒）。 */
  windowSeconds: number;
  /**
   * 数え方の単位（既定 'user'）。
   * 'user' は全サーバー横断でそのユーザーを数え、'guildUser' はサーバーごとに
   * そのユーザーを数える（DM では 'user' と同じ）。'guild' はサーバー全体で
   * 共有し（DM ではユーザー単位に読み替える）、'global' は Bot 全体で共有する。
   */
  scope?: 'user' | 'guildUser' | 'guild' | 'global';
}

export interface GuardSpec {
  /**
   * クールダウン。組み込みガードが検査する。
   * 数値なら「ユーザーごとに N 秒に1回」。オブジェクトなら
   * 「windowSeconds 秒の窓の中に limit 回まで」を scope の単位で数える。
   * 配列にすると複数の上限を同時に課せる（すべて満たす必要がある）。
   * 解決関数（実行のたびに値を決める関数）も書ける。
   */
  cooldown?: number | CooldownSpec | readonly (number | CooldownSpec)[] | CooldownResolver;
  /**
   * 必要な権限（PermissionFlagsBits のキー名、またはその値）。すべて満たす場合のみ実行される。
   * 読み込み時に Discord の default_member_permissions へも連動し、権限を持たないメンバーには
   * コマンド自体が表示されなくなる（builder に直接設定した値があればそちらが優先）。
   */
  permissions?: (string | bigint)[];
  /** true の場合、permissions があっても表示連動を行わず、コマンドを全員に表示する（実行はガードが弾く）。 */
  visibleToAll?: boolean;
  /** true の場合、DM では permissions のチェックを行わない（guildOnly: true の場合はそちらが優先）。 */
  allowInDm?: boolean;
  /** true の場合、DM では実行できない。 */
  guildOnly?: boolean;
  /** true の場合、サーバー内では実行できない（DM 専用）。 */
  dmOnly?: boolean;
  /**
   * 実行に必要な Bot 役職（FrameworkOptions.roles で定義。組み込みの 'owner' も使える）。
   * いずれか1つを持っていれば実行できる。サーバーの権限とは別軸の、Bot 固有の役職。
   */
  roles?: string[];
  /**
   * そのサーバーで持っている必要がある Discord ロールの ID。
   * いずれか1つを持っていれば実行できる。DM では実行できない。
   * ロール ID はサーバーごとに異なるため、そのロールが存在するサーバーでだけ意味を持つ。
   * ID の一覧を返す解決関数（DB などから引く形）も書ける。
   */
  guildRoles?: readonly string[] | IdListResolver;
  /**
   * そのサーバーで、指定した Discord ロール以上の順位（position）のロールを
   * 持っている必要がある。いずれか1つを下限として満たせば実行できる。
   * サーバーのロール階層を使うため、DM では実行できない。
   * 指定したロールがサーバーに無い場合は、その指定は満たせないものとして扱う。
   * ID の一覧を返す解決関数も書ける。
   */
  guildRolesOrAbove?: readonly string[] | IdListResolver;
  /**
   * 実行できるユーザーの ID。指定したユーザーだけが実行できる。
   * ID の一覧を返す解決関数（DB などから引く形）も書ける。
   */
  allowedUsers?: readonly string[] | IdListResolver;
  /**
   * 認可の述語。false を返すと実行を拒否する。
   * 「そのサーバー × そのユーザー」のような認可を DB から判定する場合に使う。
   * 他のフィールドとは AND で組み合わさる。
   */
  authorize?: GuardPredicate;
  /**
   * 代替条件の組（OR）。いずれか1つの組の条件をすべて満たせば通過する。
   * 自身の他のフィールドとは AND で組み合わさる。組の中にさらに anyOf を書くこともできる。
   * 例: `anyOf: [{ roles: ['admin'] }, { permissions: ['ManageMessages'] }]`
   * （Bot 役職 admin を持つか、ManageMessages 権限を持つか、どちらかで実行できる）
   * anyOf を使う場合、permissions の表示連動は効かない。
   */
  anyOf?: GuardSpec[];
}

/** サブコマンドの処理関数。 */
export type SubcommandHandler = (
  interaction: ChatInputCommandInteraction,
  ctx: CommandContext,
) => Promise<void> | void;

/**
 * サブコマンドの定義（オブジェクト形式）。
 * ガードのフィールドを書けば、そのサブコマンド専用の層として判定される。
 */
export interface SubcommandSpec extends GuardSpec {
  execute: SubcommandHandler;
  /** このサブコマンド専用のミドルウェア。サブコマンドのガードの後段に実行される。 */
  use?: Middleware[];
  /** Autocomplete 専用ミドルウェア。サブコマンドの認可後に実行される。 */
  autocompleteUse?: AutocompleteMiddleware[];
}

/**
 * サブコマンドの指定。処理関数そのものか、ガード付きの定義オブジェクト。
 * キーはサブコマンド名。グループ配下は "グループ名.サブコマンド名" と書く。
 */
export type Subcommand = SubcommandHandler | SubcommandSpec;

/**
 * フォルダ形式のサブコマンドファイルの契約。
 * `_command.ts` のあるフォルダに置くと、そのフォルダのコマンドのサブコマンドとして
 * ローダーが組み立てる。サブコマンド名の正は data（builder）である。
 */
export interface SubcommandModule extends SubcommandSpec {
  data: SlashCommandSubcommandBuilder;
  /** このサブコマンドに対する autocomplete。親側に合成されて登録される。 */
  autocomplete?: (
    interaction: AutocompleteInteraction,
    ctx: AutocompleteContext,
  ) => Promise<void> | void;
}

/**
 * フォルダ形式の親コマンド定義（`_command.ts` の中身）。
 * サブコマンドファイルが1つ以上ある場合は execute を持てない（Discord の仕様）。
 * サブコマンドファイルが無い場合は、execute を持つ通常のコマンドとして組み立てられる。
 */
export interface ParentCommand extends GuardSpec {
  data: SlashCommandBuilder;
  execute?: (
    interaction: ChatInputCommandInteraction,
    ctx: CommandContext,
  ) => Promise<void> | void;
  /** このコマンド専用のミドルウェア。組み込みガードの後段に実行される。 */
  use?: Middleware[];
  /** Autocomplete 専用ミドルウェア。 */
  autocompleteUse?: AutocompleteMiddleware[];
  /**
   * autocomplete でガードを評価するか（既定は評価する）。
   * false にすると、そのコマンドの autocomplete では全体ガードを含む全層の
   * ガード評価を省略する（AutocompleteMiddleware は通常どおり通る）。
   * 解決関数（DB 参照など）が重く、候補の応答速度を優先したい場合に使う。
   */
  autocompleteGuard?: boolean;
  autocomplete?: (
    interaction: AutocompleteInteraction,
    ctx: AutocompleteContext,
  ) => Promise<void> | void;
}

/**
 * コマンドモジュールの契約。
 * commandsDir 配下に置くモジュールは、この形のオブジェクトを default export する。
 * ガードのフィールド（GuardSpec）は書くだけで組み込みミドルウェアが検査する。
 */
export interface Command extends GuardSpec {
  data: SlashCommandBuilder;
  /**
   * コマンド本体の処理。subcommands を指定した場合は使われない
   * （execute か subcommands のどちらかが必要）。
   */
  execute?: (
    interaction: ChatInputCommandInteraction,
    ctx: CommandContext,
  ) => Promise<void> | void;
  /**
   * サブコマンドへの振り分け。指定すると、実行されたサブコマンドに応じて
   * 対応するハンドラが呼ばれる。コマンド自体のガードとミドルウェアは共通で先に通り、
   * サブコマンド側のガード（オブジェクト形式で書いた場合）は追加の層として判定される。
   */
  subcommands?: Record<string, Subcommand>;
  /**
   * autocomplete のハンドラ。対象オプションの入力中に呼ばれる。
   * App / フォルダ / コマンド / サブコマンドの Guard と AutocompleteMiddleware を通過した後に呼ばれる。
   * 例外が出た場合はログに残し、空の候補で応答する。
   */
  autocomplete?: (
    interaction: AutocompleteInteraction,
    ctx: AutocompleteContext,
  ) => Promise<void> | void;
  /** このコマンド専用のミドルウェア。組み込みガードの後段に実行される。 */
  use?: Middleware[];
  /** Autocomplete 専用ミドルウェア。組み込みガードの後段に実行される。 */
  autocompleteUse?: AutocompleteMiddleware[];
  /**
   * autocomplete でガードを評価するか（既定は評価する）。
   * false にすると、そのコマンドの autocomplete では全体ガードを含む全層の
   * ガード評価を省略する（AutocompleteMiddleware は通常どおり通る）。
   * 解決関数（DB 参照など）が重く、候補の応答速度を優先したい場合に使う。
   */
  autocompleteGuard?: boolean;
  /**
   * フォルダ単位のガード（`_guard.ts` の内容、外側のフォルダから順に並ぶ）。
   * フレームワークが読み込み時に付与するもので、利用者は書かない。
   * コマンド自身のガードとは別々に判定され、すべて通らないと実行できない。
   */
  folderGuards?: GuardSpec[];
  /**
   * フォルダ単位のミドルウェア（`_middleware.ts` の内容、外側のフォルダから順に並ぶ）。
   * フレームワークが読み込み時に付与するもので、利用者は書かない。
   * 組み込みガードの後、コマンド個別のミドルウェアの前に実行される。
   */
  folderMiddleware?: Middleware[];
  /** フォルダ単位の Autocomplete 専用ミドルウェア（外側のフォルダから順）。 */
  folderAutocompleteMiddleware?: AutocompleteMiddleware[];
}

/**
 * コンテキストメニューコマンド（ユーザー／メッセージを右クリックして実行するコマンド）の契約。
 * commandsDir 配下に置くモジュールが ContextMenuCommandBuilder を data に持つ場合に、
 * スラッシュコマンドとは別に振り分けられる。ガードは効くが、ミドルウェアは通らない。
 */
export interface ContextMenuCommand extends GuardSpec {
  data: ContextMenuCommandBuilder;
  execute: (
    interaction: ContextMenuCommandInteraction,
    ctx: ContextMenuContext,
  ) => Promise<void> | void;
  /** フォルダ単位のガード。フレームワークが読み込み時に付与するもので、利用者は書かない。 */
  folderGuards?: GuardSpec[];
}

/**
 * コンポーネント（ボタン／セレクトメニュー／モーダル）の契約。
 * componentsDir 配下に置くモジュールは、この形のオブジェクトを default export する。
 * customId（完全一致）か customIdPrefix（前方一致）のどちらか一方を指定する。
 * 両方に一致するものがある場合は完全一致が優先され、前方一致では長いものが優先される。
 * ガードのフィールドも書ける（そのコンポーネント専用の層として判定される）。
 */
export interface Component extends GuardSpec {
  /** 対象の customId（完全一致）。 */
  customId?: string;
  /** 対象の customId の接頭辞（前方一致）。動的な ID（例: "ticket:close:"）に使う。 */
  customIdPrefix?: string;
  execute: (
    interaction: ComponentInteraction,
    ctx: ComponentContext,
  ) => Promise<void> | void;
  /** このコンポーネント専用のミドルウェア。組み込みガードの後段に実行される。 */
  use?: ComponentMiddleware[];
}

/**
 * イベントモジュールの契約。
 * eventsDir 配下に置くモジュールは、この形のオブジェクトを default export する。
 */
export interface BotEvent {
  /**
   * イベント名（例: 'messageCreate'）。
   * 省略した場合は、ファイル名または親フォルダ名が discord.js の既知のイベント名と
   * 一致すれば、そこから推論される。どちらでも特定できないモジュールは読み込まれない。
   */
  name?: string;
  once?: boolean;
  /**
   * 受信条件。false を返すと、このリスナーだけが黙ってスキップされる
   * （他のモジュールには影響しない）。複数ファイルに分けた動作ごとの条件分岐に使う。
   * 例外が出た場合はエラーログを残し、実行しない側に倒れる。
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  when?: (...args: any[]) => boolean | Promise<boolean>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  execute: (...args: any[]) => Promise<void> | void;
}

/**
 * タスクモジュールの契約。
 * tasksDir 配下に置くモジュールは、client を受け取る初期化関数を default export する。
 * 戻り値として関数を返すと、app.stop() のときにその関数が呼ばれる（タイマーの停止用）。
 */
export type TaskModule = (client: CustomClient) => (() => void) | void;

/**
 * Draft が生成する discord.js Client。
 * 読み込んだコマンドのコレクションと、利用者の共有 context を保持する。
 */
export class CustomClient extends Client {
  public commands: Collection<string, Command> = new Collection();
  public contextMenuCommands: Collection<string, ContextMenuCommand> = new Collection();
  /** 読み込んだコンポーネント（customId の照合順に走査される）。 */
  public components: Component[] = [];
  public context: Record<string, unknown> = {};
}
