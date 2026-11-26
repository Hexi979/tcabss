/**
 * 伤害与护甲的唯一结算入口（架构文档 3.4）：
 *   基础值 + 力量 → ×(1+0.25×重伤) → 目标护甲抵扣 → 剩余扣血。
 * hits>1 时每段独立走一遍，护甲分段结算。
 */
export interface DamageInput {
  base: number;
  strength?: number;
  /** 攻击方重伤层数（每层 +25% 输出） */
  attackerWound?: number;
  /** 目标重伤层数（每层 +25% 承伤） */
  targetWound?: number;
  /** 段数：>1 时每段独立扣甲 */
  hits?: number;
  /** 蓄力：伤害 ×2 */
  charge?: number;
  /** 血量低于阈值时翻倍（大石头） */
  enrage?: boolean;
}

export interface DamageOutput {
  perHit: number;
  hits: number;
  total: number;
  absorbed: number;
  hpLost: number;
  armorLeft: number;
  hpLeft: number;
}

/** 单段伤害原始值（护甲之前） */
export function rawDamage(input: DamageInput): number {
  const base = (input.base + (input.strength ?? 0)) * (1 + 0.25 * (input.attackerWound ?? 0));
  const charged = base * (input.charge && input.charge > 0 ? 2 : 1);
  const enraged = input.enrage ? charged * 2 : charged;
  const wounded = enraged * (1 + 0.25 * (input.targetWound ?? 0));
  return Math.max(0, Math.round(wounded));
}

/** 对目标结算 hits 段伤害：每段先扣护甲、再扣血 */
export function applyDamage(hp: number, armor: number, input: DamageInput): DamageOutput {
  const hits = Math.max(1, input.hits ?? 1);
  const perHit = rawDamage({ ...input, hits: 1 });
  let armorLeft = Math.max(0, armor);
  let hpLeft = Math.max(0, hp);
  let absorbed = 0;
  let hpLost = 0;
  for (let i = 0; i < hits; i += 1) {
    const soaked = Math.min(armorLeft, perHit);
    armorLeft -= soaked;
    absorbed += soaked;
    const pierced = perHit - soaked;
    if (pierced > 0) {
      const lost = Math.min(hpLeft, pierced);
      hpLeft -= lost;
      hpLost += lost;
    }
  }
  return { perHit, hits, total: perHit * hits, absorbed, hpLost, armorLeft, hpLeft };
}
