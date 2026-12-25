/**
 * T24 敌人数值：12 种敌人，按《敌人数值配置表》落地血量、护甲与意图循环。
 * 节点组内用 seed 选择变体：普通 B 组（石头贩子×3 / 打铁匠 / 爆者）、精英（看守长 / 大石头 / 铁面）。
 * 同一节点最多 3 敌；多敌各自独立结算。
 */
import type { EnemyDef } from './types';

function def(
  id: string,
  name: string,
  maxHp: number,
  intents: EnemyDef['intents'],
  armor = 0,
  traits?: EnemyDef['traits'],
): EnemyDef {
  return { id, name, maxHp, armor, intents, traits };
}

export const ENEMY_POOL: Record<string, EnemyDef> = {
  rust_deserter: def('rust_deserter', '锈刀逃兵', 30, [
    { kind: 'attack', damage: 5, note: '攻击 5' },
    { kind: 'attack', damage: 7, note: '攻击 7' },
  ]),

  scavenger: def('scavenger', '拾荒者', 18, [
    { kind: 'attack', damage: 8, hits: 1, note: '攻击 8' },
    { kind: 'defend', block: 5, note: '防御 5' },
  ]),

  chain_hound: def('chain_hound', '锁链犬', 34, [
    { kind: 'attack', damage: 5, note: '攻击 5' },
    { kind: 'attack', damage: 6, note: '攻击 6' },
    { kind: 'wound', note: '重伤 1' },
  ]),

  stone_dealer: def('stone_dealer', '石头贩子', 16, [
    { kind: 'attack', damage: 6, note: '攻击 6' },
    { kind: 'attack', damage: 3, note: '攻击 3' },
    { kind: 'attack', damage: 15, note: '攻击 15' },
  ]),

  // 每回合固定 5 护甲用 combo 的 block 表达，初始护甲 5
  blacksmith: def('blacksmith', '打铁匠', 45, [
    { kind: 'combo', damage: 8, block: 5, note: '攻击 8 + 护甲 5' },
  ], 5),

  bomber: def('bomber', '爆者', 40, [
    { kind: 'attack', damage: 12, note: '攻击 12' },
    { kind: 'attack', damage: 2, note: '攻击 2' },
    { kind: 'attack', damage: 24, note: '攻击 24' },
  ]),

  warden: def('warden', '看守长', 66, [
    { kind: 'stun', note: '击晕' },
    { kind: 'attack', damage: 12, note: '攻击 12' },
    { kind: 'attack', damage: 24, note: '攻击 24' },
  ], 0, { strengthOnHit: 1, selfStunOnStun: 1 }),

  boulder: def('boulder', '大石头', 120, [
    { kind: 'combo', damage: 3, hits: 4, note: '攻击 3×4' },
    { kind: 'attack', damage: 3, note: '攻击 3' },
  ], 0, { enrageBelowHp: 20 }),

  // 第三段：攻击 + 防御 12 + 攻击 12，用 extra 表达一回合多个动作
  iron_face: def('iron_face', '铁面', 36, [
    { kind: 'combo', damage: 6, block: 6, note: '攻击 6 + 防御 6' },
    { kind: 'attack', damage: 10, note: '攻击 10' },
    { kind: 'combo', damage: 12, block: 12, extra: [{ kind: 'attack', damage: 12 }], note: '攻击 12 + 防御 12 + 攻击 12' },
  ], 12),

  wisp: def('wisp', '磷火', 22, [
    { kind: 'attack', damage: 6, note: '攻击 6' },
    { kind: 'attack', damage: 3, hits: 3, note: '攻击 3×3' },
  ]),

  // 每 4 回合蓄力：前 3 回合攻击 9，第 4 回合蓄力，下回合攻击 ×2
  night_watch: def('night_watch', '巡夜人', 45, [
    { kind: 'attack', damage: 9, note: '攻击 9' },
    { kind: 'attack', damage: 9, note: '攻击 9' },
    { kind: 'attack', damage: 9, note: '攻击 9' },
    { kind: 'charge', note: '蓄力' },
  ]),

  abyss_body: def('abyss_body', '深渊本体', 100, [
    { kind: 'attack', damage: 10, note: '攻击 10' },
    { kind: 'attack', damage: 12, note: '攻击 12' },
    { kind: 'attack', damage: 14, note: '攻击 14' },
  ], 0, { strengthPerCycle: 1, woundOnHitBelowHalf: 1 }),
};

export const ENEMY_COUNT = Object.keys(ENEMY_POOL).length;

/** 按 id 克隆敌人；同组多只自动加序号，避免三锁定区认不出 */
export function makeEnemies(ids: string[], hpBonus = 0, hpScale = 1): EnemyDef[] {
  const totals: Record<string, number> = {};
  for (const id of ids) totals[id] = (totals[id] ?? 0) + 1;
  return ids.map((id, i) => {
    const base = ENEMY_POOL[id];
    if (!base) throw new Error(`未知敌人 ${id}`);
    return {
      ...base,
      id: `${id}_${i + 1}`,
      name: totals[id] > 1 ? `${base.name}${i + 1}` : base.name,
      // T29：先加节点补正，再乘难度敌人血量系数；整数取整避免血条出现小数
      maxHp: Math.round((base.maxHp + hpBonus) * hpScale),
      intents: base.intents.map((s) => ({ ...s })),
    };
  });
}

/** 同节点变体：seed 决定本局遇到哪一组，组内总血量/强度接近 */
export const NODE_VARIANTS = {
  node1: [['rust_deserter']],
  node2: [['scavenger', 'scavenger']],
  node3: [['chain_hound']],
  node6: [
    ['stone_dealer', 'stone_dealer', 'stone_dealer'],
    ['blacksmith'],
    ['bomber'],
  ],
  node8: [['warden'], ['boulder'], ['iron_face']],
  node9: [['wisp', 'wisp', 'wisp']],
  node10: [['night_watch']],
  node12: [['abyss_body']],
} as const;

export function pickVariant(key: keyof typeof NODE_VARIANTS, seed: number, hpBonus = 0, hpScale = 1): EnemyDef[] {
  const variants = NODE_VARIANTS[key];
  const idx = Math.abs(seed) % variants.length;
  return makeEnemies(variants[idx] as unknown as string[], hpBonus, hpScale);
}
