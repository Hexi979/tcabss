/**
 * T26/T44 起始状态九态池：展示三选一，广告刷新每局 1 次、从余下 6 态重抽三选一，原选择保留。
 * 数值来自核心循环设计文档表 7 与《起始状态九种设计方案 V0.1》；九态全局生效到本局结束。
 * client 侧保留内置默认值供单测；Cocos 同名副本改为 nodes.json 配置驱动（applyStartStates 注入）。
 */
export type StartStateId =
  | 'offense' | 'tough' | 'prepared'
  | 'vanguard' | 'insight' | 'recup' | 'focus' | 'veteran' | 'harvest';

export interface StartState {
  id: StartStateId;
  name: string;
  desc: string;
  /** 攻击牌伤害加成，0.15 = +15% */
  attackBonusPct?: number;
  maxHpBonus?: number;
  endTurnArmor?: number;
  openingEnergyBonus?: number;
  /** T44 先锋：每场战斗第 1 回合攻击牌伤害加成 */
  firstTurnAttackBonusPct?: number;
  /** T44 敏锐：每回合抽牌数（缺省 5） */
  drawPerTurn?: number;
  /** T44 调息：每节点开始回血（不超过最大血量，跑图层结算） */
  nodeStartHeal?: number;
  /** T44 清心：每场战斗第 1 回合首张牌费用减免（最低 0） */
  firstTurnFirstCardDiscount?: number;
  /** T44 熟战：每场胜利后随机 1 张攻击牌伤害 +N（本局内，上限 8 层） */
  growPerWin?: number;
  /** T44 丰收：开局金币 / 每胜金币 */
  startCoinBonus?: number;
  coinPerWin?: number;
}

export const START_STATE_IDS: StartStateId[] = [
  'offense', 'tough', 'prepared', 'vanguard', 'insight', 'recup', 'focus', 'veteran', 'harvest',
];

export const START_STATES: StartState[] = [
  {
    id: 'offense',
    name: '锋芒',
    desc: '所有攻击牌伤害 +15%，本局全部战斗生效',
    attackBonusPct: 0.15,
  },
  {
    id: 'tough',
    name: '坚韧',
    desc: '最大血量 +20，每回合结束获得护甲 +2',
    maxHpBonus: 20,
    endTurnArmor: 2,
  },
  {
    id: 'prepared',
    name: '筹备',
    desc: '每场战斗首回合能量 +1',
    openingEnergyBonus: 1,
  },
  {
    id: 'vanguard',
    name: '先锋',
    desc: '每场战斗第 1 回合攻击牌伤害 +40%，本局 8 场开场生效',
    firstTurnAttackBonusPct: 0.4,
  },
  {
    id: 'insight',
    name: '敏锐',
    desc: '每回合抽牌 +1（5 张变 6 张），本局全部战斗生效',
    drawPerTurn: 6,
  },
  {
    id: 'recup',
    name: '调息',
    desc: '每节点开始恢复 5 点血量，不超过最大血量',
    nodeStartHeal: 5,
  },
  {
    id: 'focus',
    name: '清心',
    desc: '每场战斗第一回合打出的第一张牌费用 -1，最低 0 费',
    firstTurnFirstCardDiscount: 1,
  },
  {
    id: 'veteran',
    name: '熟战',
    desc: '每场战斗胜利后随机 1 张攻击牌伤害 +1，最多叠 8 层',
    growPerWin: 1,
  },
  {
    id: 'harvest',
    name: '丰收',
    desc: '开局金币 +30，每场战斗胜利后金币 +6',
    startCoinBonus: 30,
    coinPerWin: 6,
  },
];

export function startStateById(id: StartStateId): StartState {
  const state = START_STATES.find((s) => s.id === id);
  if (!state) throw new Error(`起始状态未配置：${id}`);
  return state;
}

/** T44：从池里随机不重复抽 n 态；exclude 里的 id 不参与（刷新时排除当前展示面） */
export function drawStartStates(pool: StartState[], n: number, exclude: StartStateId[] = []): StartState[] {
  const rest = pool.filter((s) => exclude.indexOf(s.id) < 0);
  if (rest.length < n) {
    throw new Error(`起始状态池不足：需 ${n} 态，排除 ${exclude.length} 态后仅 ${rest.length} 态`);
  }
  const arr = rest.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr.slice(0, n);
}

/** 第 0 节点展示面：九态随机三选一 */
export function drawStartOffer(pool: StartState[] = START_STATES): StartState[] {
  return drawStartStates(pool, 3);
}

/** 广告刷新：从余下 6 态重抽三选一，原展示面整体换掉 */
export function redrawStartOffer(pool: StartState[], current: StartState[]): StartState[] {
  return drawStartStates(pool, 3, current.map((s) => s.id));
}
