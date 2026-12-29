/**
 * T20/T26/T44 起始状态九态池：数据来自 assets/resources/config/nodes.json「startStates」（9 项）。
 * 展示三选一（九态随机不重复抽 3）；广告刷新每局 1 次，从余下 6 态重抽三选一，原选择保留。
 * 九态全局生效到本局结束。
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

export const START_STATES: StartState[] = [];

/** 启动加载 nodes.json 后调用；原地替换，保持既有引用有效。 */
export function applyStartStates(states: StartState[]): void {
  if (!Array.isArray(states) || states.length !== START_STATE_IDS.length) {
    throw new Error(`nodes.json startStates 必须正好 ${START_STATE_IDS.length} 项，实际 ${Array.isArray(states) ? states.length : '非数组'}`);
  }
  const normalized = states.map((state) => {
    if (!state || typeof state.id !== 'string' || START_STATE_IDS.indexOf(state.id as StartStateId) < 0) {
      throw new Error(`startStates 出现非法 id：${String(state?.id)}`);
    }
    if (typeof state.name !== 'string' || typeof state.desc !== 'string') {
      throw new Error(`startStates ${state.id} 缺少 name/desc`);
    }
    return { ...state };
  });
  for (const id of START_STATE_IDS) {
    if (!normalized.some((s) => s.id === id)) throw new Error(`startStates 缺少 ${id}`);
  }
  START_STATES.splice(0, START_STATES.length, ...normalized);
}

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
