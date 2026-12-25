/**
 * T30 卡牌解锁进度的本地落盘：只存累计通关次数，跨局保留；特殊卡按次数逐批解锁。
 * 这里是全工程唯一碰 sys.localStorage 的卡牌解锁代码；领域层只做纯数据变换。
 */
import { sys } from 'cc';
import {
  createUnlockProgress,
  normalizeUnlockProgress,
  type CardUnlockProgress,
} from '../domain/run/unlock';

const KEY = 'abss_card_unlock_v1';

export function loadUnlockProgress(): CardUnlockProgress {
  try {
    const raw = sys.localStorage.getItem(KEY);
    if (!raw) return createUnlockProgress();
    return normalizeUnlockProgress(JSON.parse(raw));
  } catch (e) {
    console.warn('[unlock] 读卡牌解锁进度失败，按初始进度处理', e);
    return createUnlockProgress();
  }
}

export function saveUnlockProgress(progress: CardUnlockProgress): void {
  try {
    sys.localStorage.setItem(KEY, JSON.stringify(normalizeUnlockProgress(progress)));
  } catch (e) {
    console.warn('[unlock] 写卡牌解锁进度失败', e);
  }
}

/** 测试 / 重置账号时清空卡牌解锁进度，不影响难度、配置缓存 */
export function clearUnlockProgress(): void {
  try {
    sys.localStorage.removeItem(KEY);
  } catch (e) {
    console.warn('[unlock] 清空卡牌解锁进度失败', e);
  }
}
