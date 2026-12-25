/**
 * T29 难度解锁进度的本地落盘：只存「最高已通关档 + 各档次数」，跨局保留。
 * 这里是全工程唯一碰 sys.localStorage 的难度代码；领域层只做纯数据变换。
 */
import { sys } from 'cc';
import {
  createDifficultyProgress,
  normalizeDifficultyProgress,
} from '../domain/run/difficulty';
import type { DifficultyProgress } from '../domain/run/difficulty';

const KEY = 'abss_difficulty_progress_v1';

export function loadDifficultyProgress(): DifficultyProgress {
  try {
    const raw = sys.localStorage.getItem(KEY);
    if (!raw) return createDifficultyProgress();
    return normalizeDifficultyProgress(JSON.parse(raw));
  } catch (e) {
    console.warn('[difficulty] 读解锁进度失败，按初始进度处理', e);
    return createDifficultyProgress();
  }
}

export function saveDifficultyProgress(progress: DifficultyProgress): void {
  try {
    sys.localStorage.setItem(KEY, JSON.stringify(normalizeDifficultyProgress(progress)));
  } catch (e) {
    console.warn('[difficulty] 写解锁进度失败', e);
  }
}

/** 测试 / 重置账号时清空难度进度，不影响卡牌、配置缓存 */
export function clearDifficultyProgress(): void {
  try {
    sys.localStorage.removeItem(KEY);
  } catch (e) {
    console.warn('[difficulty] 清空解锁进度失败', e);
  }
}
