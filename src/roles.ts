import type { Client } from 'discord.js';

/**
 * Bot 全体の役職定義（役職名 → ユーザー ID の一覧）。
 * createFramework の roles オプションの形。
 * サーバーの権限（permissions）とは別軸で、Bot 固有の役職を表す。
 */
export type RolesConfig = Record<string, readonly string[]>;

/** 組み込み役職 'owner' の名前。アプリケーション所有者から自動解決される。 */
export const OWNER_ROLE = 'owner';

/**
 * Bot 全体の役職の登録簿。宣言的ガードはここを参照して判定する。
 * 'owner' は組み込みで常に定義済み（中身はログイン後に自動解決で追加される）。
 * options で 'owner' に ID を書いた場合は、自動解決分への追加として扱う。
 *
 * 階層（hierarchy、上位から順に並べた役職名）を渡すと、下位の役職の要求を
 * 上位の役職でも満たせるようになる（例: 階層が ['admin', 'mod'] なら、
 * roles: ['mod'] のコマンドを admin も実行できる）。
 * 階層に無い役職は、従来どおり完全一致でのみ判定する。
 * 'owner' は階層に含まれていなくても最上位として扱う。
 */
export class RoleRegistry {
  private readonly roles = new Map<string, Set<string>>();
  private readonly ranks = new Map<string, number>();

  constructor(config: RolesConfig = {}, hierarchy: readonly string[] = []) {
    for (const [name, ids] of Object.entries(config)) {
      this.roles.set(name, new Set(ids));
    }
    if (!this.roles.has(OWNER_ROLE)) {
      this.roles.set(OWNER_ROLE, new Set());
    }
    hierarchy.forEach((name, index) => {
      this.ranks.set(name, index);
      if (!this.roles.has(name)) {
        this.roles.set(name, new Set());
      }
    });
  }

  /** 役職の階層順位（小さいほど上位）。階層外は undefined、'owner' は最上位。 */
  private rankOf(name: string): number | undefined {
    const rank = this.ranks.get(name);
    if (rank !== undefined) return rank;
    return name === OWNER_ROLE ? -1 : undefined;
  }

  /** ユーザーが持っている役職名の一覧。 */
  private rolesOf(userId: string): string[] {
    const held: string[] = [];
    for (const [name, ids] of this.roles) {
      if (ids.has(userId)) held.push(name);
    }
    return held;
  }

  /** 役職が定義されているか（'owner' は常に true）。 */
  isDefined(name: string): boolean {
    return this.roles.has(name);
  }

  /** 役職にユーザー ID を追加する（自動解決した owner の取り込み用）。 */
  add(name: string, ids: readonly string[]): void {
    let set = this.roles.get(name);
    if (!set) {
      set = new Set();
      this.roles.set(name, set);
    }
    for (const id of ids) set.add(id);
  }

  /**
   * ユーザーが指定した役職のいずれかを持っているか。
   * 階層が定義されている場合は、要求した役職より上位の役職でも満たせる。
   */
  hasAny(userId: string, names: readonly string[]): boolean {
    const held = this.rolesOf(userId);
    for (const name of names) {
      if (held.includes(name)) return true;
      const requiredRank = this.rankOf(name);
      if (requiredRank === undefined) continue;
      for (const heldName of held) {
        const heldRank = this.rankOf(heldName);
        if (heldRank !== undefined && heldRank < requiredRank) return true;
      }
    }
    return false;
  }

  /** 役職のメンバー一覧。 */
  members(name: string): readonly string[] {
    return [...(this.roles.get(name) ?? [])];
  }
}

/**
 * アプリケーションのメタデータから Bot オーナーのユーザー ID を解決する。
 * 個人所有なら所有者本人、チーム所有ならチームのオーナーとメンバー全員を返す。
 * アプリケーション情報が無い場合は空配列を返す（fetch の例外は呼び出し側で扱う）。
 */
export async function resolveApplicationOwnerIds(client: Client): Promise<string[]> {
  const application = client.application;
  if (!application) return [];
  const fetched = await application.fetch();
  const owner = fetched.owner;
  if (!owner) return [];
  // Team には members と ownerId がある（User には無い）ことで見分ける
  if ('members' in owner) {
    const ids = new Set<string>();
    if (owner.ownerId) ids.add(owner.ownerId);
    for (const member of owner.members.values()) {
      ids.add(member.user.id);
    }
    return [...ids];
  }
  return [owner.id];
}
