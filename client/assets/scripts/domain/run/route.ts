/**
 * T22/T24 局内路线：13 个节点（第 0 起始 + 第 1~12 正式），类型与数量固定。
 * 第 5~8 节点提供两种排列（商店优先 / 战斗优先），只改顺序，不改类型与总场数。
 * T24：战斗节点接 12 种敌人表，B 组与精英按 seed 选变体。
 * 纯领域层：不引用引擎与平台，单测可直接枚举。
 */
import type { EnemyDef } from '../battle/types';
import { makeEnemies, pickVariant } from '../battle/enemies';
import { difficultyTier } from './difficulty';

export type NodeKind = 'start' | 'battle' | 'camp' | 'shop' | 'elite' | 'boss';
export type RouteBranch = 'shop-first' | 'battle-first';

export interface RouteNode {
  /** 0 起始，1~12 正式 */
  index: number;
  kind: NodeKind;
  title: string;
  desc: string;
  /** 战斗类节点才有敌人；camp/shop/start 为空数组 */
  enemies: EnemyDef[];
}

export const BRANCH_LABEL: Record<RouteBranch, string> = {
  'shop-first': '商店优先',
  'battle-first': '战斗优先',
};

export function buildRoute(branch: RouteBranch = 'shop-first', seed = 0, difficulty = 1): RouteNode[] {
  const route: RouteNode[] = [];
  const tier = difficultyTier(difficulty);
  const hpScale = tier.enemyHpScale;
  const push = (kind: NodeKind, title: string, desc: string, enemies: EnemyDef[] = []) => {
    route.push({ index: route.length, kind, title, desc, enemies });
  };

  push('start', '起始状态', '三选一，本局基调');
  push('battle', '第 1 节点 · 普通战', '锈刀逃兵 1 只', makeEnemies(['rust_deserter'], 0, hpScale));
  push('battle', '第 2 节点 · 普通战', '拾荒者 2 只同屏', makeEnemies(['scavenger', 'scavenger'], 0, hpScale));
  push('battle', '第 3 节点 · 普通战', '锁链犬 1 只', makeEnemies(['chain_hound'], 0, hpScale));
  push('camp', '第 4 节点 · 篝火', '回血 20% 或强化 1 张牌');

  // 5~8 的分支只换顺序：商店 / 普通战(B 组) / 篝火 / 精英
  const bEnemies = pickVariant('node6', seed, 0, hpScale);
  const eliteEnemies = pickVariant('node8', seed, 0, hpScale);
  const bDesc = bEnemies.length > 1 ? `B 组 ${bEnemies.length} 只同屏` : bEnemies[0].name;
  const mid: Array<[NodeKind, string, string, EnemyDef[]]> = [
    ['shop', '商店', '6 货位，购买下一场生效（T25）', []],
    ['battle', '普通战', bDesc, bEnemies],
    ['camp', '篝火', '回血 20% 或强化', []],
    ['elite', '精英战', eliteEnemies[0].name, eliteEnemies],
  ];
  const reordered = branch === 'battle-first' ? [mid[1], mid[2], mid[3], mid[0]] : mid;
  for (const [kind, name, desc, enemies] of reordered) push(kind, `第 ${route.length} 节点 · ${name}`, desc, enemies);

  push('battle', '第 9 节点 · 普通战', '磷火 3 只同屏', pickVariant('node9', seed, 0, hpScale));
  if (tier.node10Elite) {
    const d6Elite = pickVariant('node8', seed + 1, 0, hpScale);
    push('elite', '第 10 节点 · 精英战（D6）', `${d6Elite[0].name} · D6 将普通战替换为精英战`, d6Elite);
  } else {
    push('battle', '第 10 节点 · 普通战', '巡夜人 1 只', pickVariant('node10', seed, 0, hpScale));
  }
  push('camp', '第 11 节点 · 篝火', '决战前回血或强化', []);
  push('boss', '第 12 节点 · 首领战', '深渊本体', pickVariant('node12', seed, 0, hpScale));
  return route;
}

export interface RouteStats {
  total: number;
  battles: number;
  camps: number;
  shops: number;
  start: number;
}

export function routeStats(route: RouteNode[]): RouteStats {
  return {
    total: route.length,
    battles: route.filter((n) => n.kind === 'battle' || n.kind === 'elite' || n.kind === 'boss').length,
    camps: route.filter((n) => n.kind === 'camp').length,
    shops: route.filter((n) => n.kind === 'shop').length,
    start: route.filter((n) => n.kind === 'start').length,
  };
}

/** 分支只在第 5~8 节点出现，段首（第 5 节点前）选择 */
export const BRANCH_AT = 5;
