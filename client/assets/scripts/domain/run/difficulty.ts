/**
 * T29 六档难度：系数完全取自《数值框架与配置表》「难度档位系数」。
 * D1 初始解锁；D2 通关 1 次解锁；D3~D6 必须依次通关上一档。
 * 四组系数分别作用于敌人血量、敌人意图伤害、商店价格、角色最大血量。
 * 纯领域层：解锁进度只做数据变换，落盘由 view / platform 负责。
 */

export interface DifficultyTier {
  id: number;
  name: string;
  /** 解锁条件文案，与设计文档表 9 一致 */
  unlock: string;
  /** 敌人血量系数 */
  enemyHpScale: number;
  /** 敌人意图攻击伤害系数 */
  intentDamageScale: number;
  /** 商店卡牌与删卡价格系数 */
  shopPriceScale: number;
  /** 角色最大血量系数 */
  playerHpScale: number;
  /** D6：第 10 节点由普通战改为精英战 */
  node10Elite?: boolean;
}

export const MAX_DIFFICULTY = 6;
export const DEFAULT_PLAYER_MAX_HP = 80;

export const DIFFICULTY_TIERS: DifficultyTier[] = [
  {
    id: 1,
    name: 'D1 基础',
    unlock: '初始解锁',
    enemyHpScale: 1,
    intentDamageScale: 1,
    shopPriceScale: 1,
    playerHpScale: 1,
  },
  {
    id: 2,
    name: 'D2 熟练',
    unlock: '通关任意难度 1 次',
    enemyHpScale: 1,
    intentDamageScale: 1,
    shopPriceScale: 1.2,
    playerHpScale: 1,
  },
  {
    id: 3,
    name: 'D3 进阶',
    unlock: '通关 D2 1 次',
    enemyHpScale: 1.1,
    intentDamageScale: 1,
    shopPriceScale: 1.2,
    playerHpScale: 1,
  },
  {
    id: 4,
    name: 'D4 困难',
    unlock: '通关 D3 1 次',
    enemyHpScale: 1.1,
    intentDamageScale: 1.1,
    shopPriceScale: 1.2,
    playerHpScale: 1,
  },
  {
    id: 5,
    name: 'D5 专家',
    unlock: '通关 D4 1 次',
    enemyHpScale: 1.1,
    intentDamageScale: 1.1,
    shopPriceScale: 1.2,
    playerHpScale: 0.9,
  },
  {
    id: 6,
    name: 'D6 极限',
    unlock: '通关 D5 1 次',
    enemyHpScale: 1.1,
    intentDamageScale: 1.1,
    shopPriceScale: 1.2,
    playerHpScale: 0.9,
    node10Elite: true,
  },
];

/** 非法档位夹到 1~6，避免坏存档把整局打崩 */
export function normalizeDifficultyId(id: number): number {
  const n = Math.round(Number(id));
  if (!Number.isFinite(n)) return 1;
  return Math.min(MAX_DIFFICULTY, Math.max(1, n));
}

export function difficultyTier(id: number): DifficultyTier {
  const safe = normalizeDifficultyId(id);
  return DIFFICULTY_TIERS[safe - 1];
}

export interface DifficultyProgress {
  version: 1;
  /** 已通关的最高档；0 表示还没有通关记录 */
  highestCleared: number;
  /** 各档通关次数，仅用于展示，不参与解锁 */
  clears: Record<string, number>;
}

export function createDifficultyProgress(): DifficultyProgress {
  return { version: 1, highestCleared: 0, clears: {} };
}

/** 从 localStorage / 云端读到的任意值恢复成合法进度 */
export function normalizeDifficultyProgress(raw: unknown): DifficultyProgress {
  const src = raw && typeof raw === 'object' ? (raw as Partial<DifficultyProgress>) : {};
  const highest = Math.min(
    MAX_DIFFICULTY,
    Math.max(0, Math.round(Number(src.highestCleared) || 0)),
  );
  const clears: Record<string, number> = {};
  if (src.clears && typeof src.clears === 'object') {
    for (let id = 1; id <= MAX_DIFFICULTY; id += 1) {
      const n = Math.max(0, Math.round(Number((src.clears as Record<string, number>)[String(id)]) || 0));
      if (n > 0) clears[String(id)] = n;
    }
  }
  return { version: 1, highestCleared: highest, clears };
}

/** D1 永远解锁；之后只开放到「最高已通关档 + 1」 */
export function unlockedMaxDifficulty(progress: DifficultyProgress): number {
  return Math.min(MAX_DIFFICULTY, Math.max(1, progress.highestCleared + 1));
}

export function isDifficultyUnlocked(id: number, progress: DifficultyProgress): boolean {
  return normalizeDifficultyId(id) <= unlockedMaxDifficulty(progress);
}

/**
 * 记录一次通关。只能记录当前已解锁档位，防止绕过 UI 跳档解锁。
 * 失败、退出、未到首领都不应调用本函数。
 */
export function recordDifficultyClear(progress: DifficultyProgress, id: number): DifficultyProgress {
  const safe = normalizeDifficultyId(id);
  const current = normalizeDifficultyProgress(progress);
  if (!isDifficultyUnlocked(safe, current)) return current;
  const clears = { ...current.clears };
  const key = String(safe);
  clears[key] = (clears[key] ?? 0) + 1;
  return {
    version: 1,
    highestCleared: Math.max(current.highestCleared, safe),
    clears,
  };
}

/** 开始页默认选中已解锁最高档 */
export function defaultDifficulty(progress: DifficultyProgress): number {
  return unlockedMaxDifficulty(progress);
}

export function scaledEnemyHp(base: number, tier: DifficultyTier): number {
  return Math.round(base * tier.enemyHpScale);
}

export function scaledIntentDamage(base: number, tier: DifficultyTier): number {
  return Math.round(base * tier.intentDamageScale);
}

export function scaledShopPrice(base: number, tier: DifficultyTier): number {
  return Math.round(base * tier.shopPriceScale);
}

/** 先叠加起始状态加成，再乘角色血量系数；D5/D6 基础 80 得 72 */
export function scaledPlayerMaxHp(base: number, bonus: number, tier: DifficultyTier): number {
  return Math.round((base + bonus) * tier.playerHpScale);
}

export function difficultySummary(tier: DifficultyTier): string {
  return `敌血 ${tier.enemyHpScale.toFixed(2)} · 意图 ${tier.intentDamageScale.toFixed(2)} · 商店 ${tier.shopPriceScale.toFixed(2)} · 血量 ${tier.playerHpScale.toFixed(2)}`;
}
