/**
 * T22 局内路线：13 个节点（第 0 起始 + 第 1~12 正式），类型与数量固定。
 * 第 5~8 节点提供两种排列（商店优先 / 战斗优先），只改顺序，不改类型与总场数。
 * 纯领域层：不引用引擎与平台，单测可直接枚举。
 */
import type { EnemyDef } from '../battle/types';
import { DEMO_ENEMIES } from '../battle/cards';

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

/** 聚落普通战：按人数取拾荒者，名字带序号便于三锁定区辨认 */
function gang(count: number, hpBonus = 0): EnemyDef[] {
  return DEMO_ENEMIES.slice(0, count).map((e, i) => ({
    ...e,
    id: `${e.id}_${i + 1}`,
    name: count > 1 ? `拾荒者${i + 1}` : '拾荒者',
    maxHp: e.maxHp + hpBonus,
  }));
}

const ELITE: EnemyDef = {
  id: 'elite_warden',
  name: '铁门看守',
  maxHp: 44,
  intents: [
    { kind: 'attack', damage: 10 },
    { kind: 'defend', block: 8 },
    { kind: 'attack', damage: 12 },
  ],
};

const BOSS: EnemyDef = {
  id: 'boss_abss',
  name: 'Abss 守门人',
  maxHp: 92,
  intents: [
    { kind: 'attack', damage: 12 },
    { kind: 'defend', block: 10 },
    { kind: 'combo', damage: 7, hits: 2 },
  ],
};

export function buildRoute(branch: RouteBranch = 'shop-first'): RouteNode[] {
  const route: RouteNode[] = [];
  const push = (kind: NodeKind, title: string, desc: string, enemies: EnemyDef[] = []) => {
    route.push({ index: route.length, kind, title, desc, enemies });
  };

  push('start', '起始状态', '三选一，本局基调');
  push('battle', '第 1 节点 · 普通战', '拾荒者 1 只', gang(1));
  push('battle', '第 2 节点 · 普通战', '拾荒者 2 只同屏', gang(2));
  push('battle', '第 3 节点 · 普通战', '拾荒者 1 只', gang(1, 2));
  push('camp', '第 4 节点 · 篝火', '回血 20% 或强化（强化待 T23）');

  // 5~8 的分支只换顺序：商店 / 普通战(B 组 3 只) / 篝火 / 精英
  // 标题必须按实际下标生成，否则战斗优先排列会把“第 6 节点”放到第 5 位
  const mid: Array<[NodeKind, string, string, EnemyDef[]]> = [
    ['shop', '商店', '6 货位，购买下一场生效（T23）', []],
    ['battle', '普通战', 'B 组 3 只同屏', gang(3)],
    ['camp', '篝火', '回血 20% 或强化', []],
    ['elite', '精英战', '铁门看守', [ELITE]],
  ];
  const reordered = branch === 'battle-first' ? [mid[1], mid[2], mid[3], mid[0]] : mid;
  for (const [kind, name, desc, enemies] of reordered) push(kind, `第 ${route.length} 节点 · ${name}`, desc, enemies);

  push('battle', '第 9 节点 · 普通战', 'C 组 3 只同屏', gang(3, 2));
  push('battle', '第 10 节点 · 普通战', 'C 组 1 只', gang(1, 6));
  push('camp', '第 11 节点 · 篝火', '决战前回血', []);
  push('boss', '第 12 节点 · 首领战', 'Abss 守门人', [BOSS]);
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
