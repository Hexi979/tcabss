/**
 * T21 只用起始牌组与三名教学敌人跑通循环；32 张卡与 12 种敌人的完整表在 T20/T23 接 JSON。
 * 数值来源：《逃出 Abss》数值框架与配置表（起始 8 张：刀×3、盾×3、重劈、爆发）。
 */
import type { CardDef, EnemyDef } from './types';

export const STARTER_DECK: CardDef[] = [
  { id: 'S1', name: '刀', type: 'attack', cost: 1, target: 'enemy', damage: 6, hits: 1, text: '造成 6 点伤害' },
  { id: 'S2', name: '刀', type: 'attack', cost: 1, target: 'enemy', damage: 6, hits: 1, text: '造成 6 点伤害' },
  { id: 'S3', name: '刀', type: 'attack', cost: 1, target: 'enemy', damage: 6, hits: 1, text: '造成 6 点伤害' },
  { id: 'S4', name: '盾', type: 'skill', cost: 1, target: 'self', block: 6, text: '获得 6 点护甲' },
  { id: 'S5', name: '盾', type: 'skill', cost: 1, target: 'self', block: 6, text: '获得 6 点护甲' },
  { id: 'S6', name: '盾', type: 'skill', cost: 1, target: 'self', block: 6, text: '获得 6 点护甲' },
  { id: 'S7', name: '重劈', type: 'attack', cost: 2, target: 'enemy', damage: 9, hits: 1, statuses: [{ kind: 'wound', amount: 2, to: 'enemy' }], text: '造成 9 点伤害，重伤 2' },
  { id: 'S8', name: '爆发', type: 'skill', cost: 1, target: 'self', statuses: [{ kind: 'strength', amount: 1, to: 'self' }], text: '获得力量 1' },
];

/** 教学单场：拾荒者 ×3（第 2 节点形态），方便验证三锁定区 */
export const DEMO_ENEMIES: EnemyDef[] = [1, 2, 3].map((n) => ({
  id: `scavenger-${n}`,
  name: `拾荒者${n}`,
  maxHp: 18,
  armor: 0,
  intents: [
    { kind: 'attack', damage: 8, hits: 1, note: '攻击 8' },
    { kind: 'defend', block: 5, note: '防御 5' },
  ],
}));

/** 意图循环展示文案 */
export function intentText(def: EnemyDef, intentIndex: number): string {
  const step = def.intents[intentIndex % def.intents.length];
  if (!step) return '无';
  switch (step.kind) {
    case 'attack':
      return `攻击 ${step.damage}${(step.hits ?? 1) > 1 ? `×${step.hits}` : ''}`;
    case 'defend':
      return `防御 ${step.block ?? 0}`;
    case 'stun':
      return '击晕';
    case 'charge':
      return '蓄力';
    case 'combo':
      return `攻击 ${step.damage ?? 0} + 防御 ${step.block ?? 0}`;
    default:
      return '无';
  }
}
