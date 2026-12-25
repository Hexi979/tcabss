/**
 * T26 起始状态三选一：数值来自核心循环设计文档表 7。
 * 三态全局生效到本局结束；广告刷新每局 1 次，只换展示顺序，原选择保留。
 */
export type StartStateId = 'offense' | 'tough' | 'prepared';

export interface StartState {
  id: StartStateId;
  name: string;
  desc: string;
 /** 攻击牌伤害加成，0.15 = +15% */
  attackBonusPct?: number;
  maxHpBonus?: number;
  endTurnArmor?: number;
  openingEnergyBonus?: number;
}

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
];

export function startStateById(id: StartStateId): StartState {
  return START_STATES.find((s) => s.id === id)!;
}

/** 刷新：三种状态不变，轮换展示顺序，避免看起来“没反应” */
export function rotateStartStates(list: StartState[]): StartState[] {
  return list.length > 1 ? [...list.slice(1), list[0]] : list;
}
