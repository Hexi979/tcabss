/**
 * T30 卡牌解锁池：起始 8 张 + 常规 14 张开局即可见；特殊卡（X 前缀）随通关次数逐批解锁。
 * 规则：每通关 1 次解锁 2 张特殊卡，通关 5 次解锁全部 10 张；失败、退出不计入解锁次数。
 * 纯领域层：只做进度与卡池集合的纯数据变换，落盘由 view / platform 负责。
 */

/** 特殊卡 ID 前缀，与 cards.json 的 X01–X10 对应 */
export const SPECIAL_PREFIX = 'X';
/** 每通关 1 次解锁的特殊卡数量 */
export const SPECIAL_PER_CLEAR = 2;
/** 解锁全部特殊卡所需的通关次数 */
export const TOTAL_UNLOCK_CLEARS = 5;

export interface CardUnlockProgress {
  version: 1;
  /** 累计通关次数，0..5；仅用于解锁，不代表难度进度 */
  clears: number;
}

export function createUnlockProgress(): CardUnlockProgress {
  return { version: 1, clears: 0 };
}

/** 从 localStorage / 云端读到的任意值恢复成合法解锁进度；坏值夹到 0..5 */
export function normalizeUnlockProgress(raw: unknown): CardUnlockProgress {
  const src = raw && typeof raw === 'object' ? (raw as Partial<CardUnlockProgress>) : {};
  const clears = Math.min(
    TOTAL_UNLOCK_CLEARS,
    Math.max(0, Math.round(Number(src.clears) || 0)),
  );
  return { version: 1, clears };
}

/** 已解锁的特殊卡数量；特殊卡总数为 0 时返回 0 */
export function unlockedSpecialCount(progress: CardUnlockProgress, specialTotal: number): number {
  const total = Math.max(0, Math.round(specialTotal) || 0);
  return Math.min(total, normalizeUnlockProgress(progress).clears * SPECIAL_PER_CLEAR);
}

/** 记录一次通关：次数 +1，封顶 TOTAL_UNLOCK_CLEARS；返回新进度（幂等、不改入参） */
export function recordUnlockClear(progress: CardUnlockProgress): CardUnlockProgress {
  const cur = normalizeUnlockProgress(progress);
  return { version: 1, clears: Math.min(TOTAL_UNLOCK_CLEARS, cur.clears + 1) };
}

/**
 * 按解锁顺序取已解锁的特殊卡 ID。
 * @param progress 解锁进度
 * @param specialIds 全量特殊卡 ID，按设计上的解锁顺序排列（如 X01..X10）
 */
export function unlockedSpecialIds(progress: CardUnlockProgress, specialIds: string[]): string[] {
  const n = unlockedSpecialCount(progress, specialIds.length);
  return specialIds.slice(0, n);
}

/**
 * 商店 / 战斗奖励可用卡池：起始 + 常规 + 已解锁特殊。
 * 未解锁的特殊卡不会进入抽卡池，避免玩家提前拿到锁定内容。
 *
 * @param progress 解锁进度
 * @param allIds 全量卡 ID（用于识别特殊卡）
 * @param starterIds 起始卡 ID
 * @param regularIds 常规卡 ID
 */
export function availablePoolIds(
  progress: CardUnlockProgress,
  allIds: string[],
  starterIds: string[],
  regularIds: string[],
): string[] {
  const special = allIds.filter((id) => typeof id === 'string' && id.startsWith(SPECIAL_PREFIX));
  return [...starterIds, ...regularIds, ...unlockedSpecialIds(progress, special)];
}

/**
 * 战斗胜利奖励（卡牌二选一）可用卡池：在 availablePoolIds 基础上剔除初始卡组 8 张，
 * 只出常规卡 + 已解锁特殊卡。商店等其它入口仍走 availablePoolIds，不受影响。
 */
export function battleRewardPoolIds(
  progress: CardUnlockProgress,
  allIds: string[],
  starterIds: string[],
  regularIds: string[],
): string[] {
  const starter = new Set(starterIds);
  return availablePoolIds(progress, allIds, starterIds, regularIds).filter((id) => !starter.has(id));
}

/** 文案：当前解锁进度，供结算 / 开始页展示 */
export function unlockSummary(progress: CardUnlockProgress, specialTotal: number): string {
  const unlocked = unlockedSpecialCount(progress, specialTotal);
  return `特殊卡已解锁 ${unlocked}/${specialTotal} · 再通关 ${Math.max(0, TOTAL_UNLOCK_CLEARS - progress.clears)} 次全解`;
}
