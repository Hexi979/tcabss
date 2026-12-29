/**
 * 卡池与教学内容出口：
 *   - 32 张卡的定义在 cardPool.ts（T23）。
 *   - 这里保留旧导入路径 STARTER_DECK，避免战斗界面/测试大改。
 *   - DEMO_ENEMIES 只用于教学单场与爬塔普通战占位，12 种敌人在 T24 接表。
 */
import type { EnemyDef } from './types';
import { makeStarterDeck, STARTER_DECK, upgradeCard, cardLabel, CARD_POOL, CARD_BY_ID, makeCard, growCard } from './cardPool';

export { STARTER_DECK, makeStarterDeck, upgradeCard, cardLabel, CARD_POOL, CARD_BY_ID, makeCard, growCard };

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

/** T23 卡牌演练：三只高血量木桩，只防御不还手，用来逐张验证 32 张卡的效果 */
export const LAB_ENEMIES: EnemyDef[] = [1, 2, 3].map((n) => ({
  id: `dummy-${n}`,
  name: `木桩${n}`,
  maxHp: 300,
  armor: 0,
  intents: [{ kind: 'defend', block: 0, note: '不还手' }],
}));

/** 意图循环展示文案（支持复合意图与额外动作） */
export function intentText(def: EnemyDef, intentIndex: number): string {
  const step = def.intents[intentIndex % def.intents.length];
  if (!step) return '无';
  const parts: string[] = [];
  const actionText = (kind: string, damage = 0, hits = 1, block = 0): string => {
    if (kind === 'attack') return `攻击 ${damage}${hits > 1 ? `×${hits}` : ''}`;
    if (kind === 'defend') return `防御 ${block}`;
    if (kind === 'stun') return '击晕';
    if (kind === 'charge') return '蓄力';
    if (kind === 'wound') return '重伤 1';
    return '无';
  };
  if (step.kind === 'attack') parts.push(actionText('attack', step.damage, step.hits));

  if (step.kind === 'combo') {
    parts.push(actionText('attack', step.damage, step.hits));
    if (step.block && step.block > 0) parts.push(actionText('defend', 0, 1, step.block));
  }
  if (step.kind === 'defend') parts.push(actionText('defend', 0, 1, step.block));
  if (step.kind === 'stun' || step.kind === 'charge' || step.kind === 'wound') parts.push(actionText(step.kind));
  for (const extra of step.extra ?? []) {
    parts.push(actionText(extra.kind, extra.damage, extra.hits, extra.block));
  }
  return parts.join(' + ') || '无';
}
