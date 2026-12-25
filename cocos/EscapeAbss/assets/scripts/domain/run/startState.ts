/**
 * T20/T26 起始状态三选一：数据来自 assets/resources/config/nodes.json「startStates」。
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

export const START_STATES: StartState[] = [];

/** 启动加载 nodes.json 后调用；原地替换，保持既有引用有效。 */
export function applyStartStates(states: StartState[]): void {
  if (!Array.isArray(states) || states.length !== 3) {
    throw new Error(`nodes.json startStates 必须正好 3 项，实际 ${Array.isArray(states) ? states.length : '非数组'}`);
  }
  const valid: StartStateId[] = ['offense', 'tough', 'prepared'];
  const normalized = states.map((state) => {
    if (!state || typeof state.id !== 'string' || valid.indexOf(state.id as StartStateId) < 0) {
      throw new Error(`startStates 出现非法 id：${String(state?.id)}`);
    }
    if (typeof state.name !== 'string' || typeof state.desc !== 'string') {
      throw new Error(`startStates ${state.id} 缺少 name/desc`);
    }
    return { ...state };
  });
  for (const id of valid) {
    if (!normalized.some((s) => s.id === id)) throw new Error(`startStates 缺少 ${id}`);
  }
  START_STATES.splice(0, START_STATES.length, ...normalized);
}

export function startStateById(id: StartStateId): StartState {
  const state = START_STATES.find((s) => s.id === id);
  if (!state) throw new Error(`起始状态未配置：${id}`);
  return state;
}

/** 刷新：三种状态不变，轮换展示顺序，避免看起来“没反应” */
export function rotateStartStates(list: StartState[]): StartState[] {
  return list.length > 1 ? [...list.slice(1), list[0]] : list;
}
