/**
 * T20/T27 广告策略：四个广告位 + 单局 32 次上限，所有计数只在这里发生。
 * 数据来源：assets/resources/config/adslots.json。
 * 起始刷新 1 + 商店刷新 3 + 战斗结算 7 + 单场重挑 21 = 32。
 */
export type AdPlacement = 'start_refresh' | 'shop_refresh' | 'battle_settle' | 'retry';

export interface AdCheck {
  ok: boolean;
  reason?: string;
  /** 该广告位本局剩余次数 */
  remaining: number;
}

export interface AdSlotsConfig {
  version: number;
  totalCap: number;
  caps: Record<AdPlacement, number>;
  retryPerBattle: number;
}

export const AD_PLACEMENTS: AdPlacement[] = ['start_refresh', 'shop_refresh', 'battle_settle', 'retry'];
export let AD_TOTAL_CAP = 32;
export let AD_CAPS: Record<AdPlacement, number> = {
  start_refresh: 1,
  shop_refresh: 3,
  battle_settle: 7,
  retry: 21,
};
export let RETRY_PER_BATTLE = 3;

function emptyCounts(): Record<AdPlacement, number> {
  return {
    start_refresh: 0,
    shop_refresh: 0,
    battle_settle: 0,
    retry: 0,
  };
}

/** 启动加载 adslots.json 后调用；原地替换 caps，保持既有引用有效。 */
export function applyAdSlotsConfig(config: AdSlotsConfig): void {
  if (!config || !Number.isFinite(config.totalCap) || config.totalCap <= 0) {
    throw new Error(`adslots.json totalCap 非法：${String(config?.totalCap)}`);
  }
  let sum = 0;
  for (const placement of AD_PLACEMENTS) {
    const cap = Math.round(Number(config.caps?.[placement]));
    if (!Number.isFinite(cap) || cap < 0) {
      throw new Error(`adslots.json caps.${placement} 非法：${String(config.caps?.[placement])}`);
    }
    AD_CAPS[placement] = cap;
    sum += cap;
  }
  if (sum !== Math.round(config.totalCap)) {
    throw new Error(`adslots.json 分位上限合计 ${sum} 与 totalCap ${config.totalCap} 不一致`);
  }
  if (!Number.isFinite(config.retryPerBattle) || config.retryPerBattle <= 0) {
    throw new Error(`adslots.json retryPerBattle 非法：${String(config.retryPerBattle)}`);
  }
  AD_TOTAL_CAP = Math.round(config.totalCap);
  RETRY_PER_BATTLE = Math.round(config.retryPerBattle);
  if (RETRY_PER_BATTLE > AD_CAPS.retry) {
    throw new Error(`retryPerBattle ${RETRY_PER_BATTLE} 超过 retry 分位上限 ${AD_CAPS.retry}`);
  }
}

export interface AdPolicySnapshot {
  total: number;
  counts: Record<AdPlacement, number>;
  settleByBattle: Array<[number, number]>;
  retryByBattle: Array<[number, number]>;
}

export class AdPolicy {
  private total = 0;
  private counts: Record<AdPlacement, number> = emptyCounts();
  private settleByBattle = new Map<number, number>();
  private retryByBattle = new Map<number, number>();

  /** T28：断点存档只存计数，不存 Map；恢复时再还原 */
  snapshot(): AdPolicySnapshot {
    return {
      total: this.total,
      counts: Object.assign({}, this.counts),
      settleByBattle: [...this.settleByBattle.entries()],
      retryByBattle: [...this.retryByBattle.entries()],
    };
  }

  restore(state?: AdPolicySnapshot | null): void {
    if (!state || !Number.isFinite(state.total)) return;
    this.total = Math.max(0, state.total);
    this.counts = Object.assign(emptyCounts(), state.counts ?? {});
    this.settleByBattle = new Map((state.settleByBattle ?? []).filter(isPair));
    this.retryByBattle = new Map((state.retryByBattle ?? []).filter(isPair));
  }

  get totalUsed(): number {
    return this.total;
  }

  get totalRemaining(): number {
    return Math.max(0, AD_TOTAL_CAP - this.total);
  }

  used(placement: AdPlacement): number {
    return this.counts[placement];
  }

  remaining(placement: AdPlacement): number {
    return Math.max(0, AD_CAPS[placement] - this.counts[placement]);
  }

  /** 单场剩余重挑次数 */
  retryRemaining(battleKey: number): number {
    return Math.max(0, RETRY_PER_BATTLE - (this.retryByBattle.get(battleKey) ?? 0));
  }

  canShow(placement: AdPlacement, battleKey?: number): AdCheck {
    if (this.total >= AD_TOTAL_CAP) {
      return { ok: false, reason: `本局广告已达 ${AD_TOTAL_CAP} 次上限`, remaining: 0 };
    }
    if (this.counts[placement] >= AD_CAPS[placement]) {
      return { ok: false, reason: '该广告位本局次数已用完', remaining: 0 };
    }
    if (placement === 'battle_settle' && battleKey !== undefined) {
      if (this.settleByBattle.has(battleKey)) {
        return { ok: false, reason: '本场结算强化已用过', remaining: this.remaining('battle_settle') };
      }
    }
    if (placement === 'retry') {
      if (battleKey === undefined) {
        return { ok: false, reason: '缺少战斗编号', remaining: 0 };
      }
      if (this.retryRemaining(battleKey) <= 0) {
        return { ok: false, reason: '本场重挑次数已用完', remaining: 0 };
      }
    }
    return { ok: true, remaining: placement === 'retry' && battleKey !== undefined ? this.retryRemaining(battleKey) : this.remaining(placement) };
  }

  /** 成功看完广告后调用；返回 false 表示超限，不应发奖励 */
  consume(placement: AdPlacement, battleKey?: number): boolean {
    if (!this.canShow(placement, battleKey).ok) return false;
    this.total += 1;
    this.counts[placement] += 1;
    if (placement === 'battle_settle' && battleKey !== undefined) {
      this.settleByBattle.set(battleKey, (this.settleByBattle.get(battleKey) ?? 0) + 1);
    }
    if (placement === 'retry' && battleKey !== undefined) {
      this.retryByBattle.set(battleKey, (this.retryByBattle.get(battleKey) ?? 0) + 1);
    }
    return true;
  }
}

function isPair(v: unknown): v is [number, number] {
  return Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]);
}
