/**
 * 卡池与教学内容出口：
 *   - 32 张卡的定义在 cardPool.ts（T20/T23），启动时从 cards.json 注入。
 *   - 这里保留旧导入路径 STARTER_DECK，避免战斗界面/测试大改。
 *   - DEMO_ENEMIES / LAB_ENEMIES 由 enemies.json 注入，教学单场与木桩不再散在 TS。
 */
import type { EnemyDef } from './types';
import { makeStarterDeck, STARTER_DECK, upgradeCard, cardLabel, CARD_POOL, CARD_BY_ID, makeCard } from './cardPool';

export { STARTER_DECK, makeStarterDeck, upgradeCard, cardLabel, CARD_POOL, CARD_BY_ID, makeCard };
export { DEMO_ENEMIES, LAB_ENEMIES } from './enemies';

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
