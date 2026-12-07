/**
 * フレームワーク標準文面（コマンドエラー、ガードの拒否理由など）の多言語対応。
 * 既定で英語と日本語のカタログを持ち、利用者はロケールごとの上書きや
 * 新しいロケールの追加ができる。
 */

/** 標準文面のキー。 */
export type StandardMessageKey =
  | 'commandError'
  | 'cooldown'
  | 'permissionDenied'
  | 'guildOnly'
  | 'dmOnly'
  | 'roleDenied';

/** 1ロケール分の標準文面。`{name}` 形式のプレースホルダを vars で置換する。 */
export type FrameworkMessages = Record<StandardMessageKey, string>;

export const builtinMessages: Record<string, FrameworkMessages> = {
  en: {
    commandError: 'An error occurred while executing this command.',
    cooldown: 'Please wait {seconds} more second(s) before using this command again.',
    permissionDenied: 'You do not have permission to use this command.',
    guildOnly: 'This command can only be used in a server.',
    dmOnly: 'This command can only be used in DMs.',
    roleDenied: 'You do not have the role required to use this command.',
  },
  ja: {
    commandError: 'コマンドの実行中にエラーが発生しました。',
    cooldown: 'このコマンドはあと {seconds} 秒待ってから実行してください。',
    permissionDenied: 'このコマンドを実行する権限がありません。',
    guildOnly: 'このコマンドはサーバー内でのみ使用できます。',
    dmOnly: 'このコマンドはDMでのみ使用できます。',
    roleDenied: 'このコマンドの実行に必要な役職がありません。',
  },
};

export interface MessagesConfig {
  /** ロケールを解決できなかった場合のフォールバック。既定は 'en'。 */
  defaultLocale?: string;
  /** ロケールごとの文面上書き・追加（組み込みカタログにマージされる）。 */
  catalogs?: Record<string, Partial<FrameworkMessages>>;
}

export interface MessageResolver {
  /** Discord のロケール文字列（例: 'ja', 'en-US'）を、使用するカタログのロケールに解決する。 */
  resolveLocale: (rawLocale: string | undefined) => string;
  /** 文面を取得し、プレースホルダを置換して返す。 */
  resolve: (
    locale: string,
    key: StandardMessageKey,
    vars?: Record<string, string | number>,
  ) => string;
}

function localeCandidates(raw: string): string[] {
  const normalized = raw.replace('_', '-');
  const lang = normalized.split('-')[0] as string;
  return normalized === lang ? [normalized] : [normalized, lang];
}

export function createMessageResolver(config: MessagesConfig = {}): MessageResolver {
  const defaultLocale = config.defaultLocale ?? 'en';
  const userCatalogs = config.catalogs ?? {};

  const hasLocale = (locale: string): boolean =>
    locale in builtinMessages || locale in userCatalogs;

  const resolveLocale = (rawLocale: string | undefined): string => {
    if (rawLocale) {
      for (const candidate of localeCandidates(rawLocale)) {
        if (hasLocale(candidate)) return candidate;
      }
    }
    for (const candidate of localeCandidates(defaultLocale)) {
      if (hasLocale(candidate)) return candidate;
    }
    return 'en';
  };

  const resolve = (
    locale: string,
    key: StandardMessageKey,
    vars?: Record<string, string | number>,
  ): string => {
    const merged: Partial<FrameworkMessages> = {
      ...builtinMessages[locale],
      ...userCatalogs[locale],
    };
    const template = merged[key] ?? (builtinMessages['en'] as FrameworkMessages)[key];
    return applyVars(template, vars);
  };

  return { resolveLocale, resolve };
}

function applyVars(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
