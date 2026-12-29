/** T21 战斗循环的纯领域类型：不依赖引擎与平台，可在 Node 里直接跑。 */

export type CardType = 'attack' | 'skill';
export type TargetKind = 'enemy' | 'self';
export type StatusKind = 'strength' | 'wound' | 'vigor' | 'thorns';

export interface StatusGrant {
  kind: StatusKind;
  amount: number;
  to: 'self' | 'enemy';
}

/**
 * T23 卡牌效果指令。所有卡牌都通过效果执行器结算，UI 只读 text。
 * 伤害类 amount 为单段基础值，hits>1 时每段独立扣甲。
 */
export type CardEffect =
  | { kind: 'damage'; amount: number; hits?: number; all?: boolean; wound?: number }
  | { kind: 'block'; amount: number }
  | { kind: 'draw'; amount: number }
  | { kind: 'discard'; amount: number }
  | { kind: 'status'; status: StatusKind; amount: number; to: 'self' | 'target' | 'allEnemies' }
  | { kind: 'selfDamage'; amount: number }
  | { kind: 'pendingEnergy'; amount: number }
  | { kind: 'firstCardDiscount'; amount: number }
  | { kind: 'doubleNextAttack' }
  | { kind: 'guardPerTurn'; block: number; selfDamage: number }
  | { kind: 'damagePerTurn'; factor: number; all?: boolean }
  | { kind: 'strengthIfEnemyAttacking'; amount: number }
  | { kind: 'bloodrage' }
  | { kind: 'stunAll'; amount: number };

export interface CardDef {
  id: string;
  /** 指向卡池里的配置行；缺省用 id（升级时据此找回强化后数值） */
  specId?: string;
  name: string;
  type: CardType;
  cost: number;
  target: TargetKind;
  /** 已强化标记，仅影响展示与升级幂等 */
  upgraded?: boolean;
  /** T44 熟战：本局成长叠层（攻击牌伤害 +grow） */
  grow?: number;
  /** T23 数据驱动效果；旧测试卡可继续用 damage/block 等旧字段 */
  effects?: CardEffect[];
  /** 单段伤害；hits>1 时每段独立结算护甲（旧字段，保留兼容） */
  damage?: number;
  hits?: number;
  block?: number;
  draw?: number;
  statuses?: StatusGrant[];
  text?: string;
}

export type IntentKind = 'attack' | 'defend' | 'stun' | 'charge' | 'combo' | 'wound';

/** 复合意图里的单个动作（铁面第三段：攻击 + 防御 + 攻击） */
export interface IntentAction {
  kind: 'attack' | 'defend' | 'stun' | 'charge' | 'wound';
  damage?: number;
  hits?: number;
  block?: number;
}

export interface IntentStep {
  kind: IntentKind;
  damage?: number;
  hits?: number;
  block?: number;
  note?: string;
  /** 主动作之后追加的动作，按顺序结算 */
  extra?: IntentAction[];
}

export interface EnemyTraits {
  /** 每次受到攻击，自身力量 +n（看守长） */
  strengthOnHit?: number;
  /** 血量低于该值时伤害翻倍（大石头） */
  enrageBelowHp?: number;
  /** 每次完整走完意图循环，力量 +n（深渊本体） */
  strengthPerCycle?: number;
  /** 生命低于 50% 时，每次攻击命中给玩家重伤 +n（深渊本体） */
  woundOnHitBelowHalf?: number;
  /** 使用击晕意图时自身获得击晕 n 层（看守长） */
  selfStunOnStun?: number;
}

export interface EnemyDef {
  id: string;
  name: string;
  maxHp: number;
  armor?: number;
  intents: IntentStep[];
  traits?: EnemyTraits;
}

export interface EnemyState {
  def: EnemyDef;
  hp: number;
  maxHp: number;
  armor: number;
  strength: number;
  wound: number;
  /** 自身被击晕的回合数：>0 时跳过下一次行动 */
  stun: number;
  /** 蓄力层数：下一次攻击 ×2，结算后清零 */
  charge: number;
  intentIndex: number;
  alive: boolean;
}

export interface PlayerState {
  hp: number;
  maxHp: number;
  armor: number;
  energy: number;
  strength: number;
  wound: number;
  /** 活力：下回合开始额外能量，结算后清零 */
  vigor: number;
  /** 反伤：受到攻击时对攻击者的固定反伤 */
  thorns: number;
  /** 眩晕：下回合能量 -n，结算后清零 */
  stun: number;
  /** T23：每回合开始获得的护甲（血盾） */
  guardPerTurn: number;
  /** T23：每回合开始失去的生命（血盾） */
  guardSelfDamage: number;
  /** T23：下回合额外能量（借还） */
  pendingEnergy: number;
  /** T23：下回合首张牌费用减免的剩余层数 */
  nextFirstCardDiscount: number;
  /** T23：本回合首张牌费用减免，出牌后清零 */
  firstCardDiscount: number;
  /** T23：下一张攻击牌结算两次（双刃） */
  doubleNextAttack: boolean;
  /** T23：本回合已失去生命次数（狂血/统计） */
  hpLossCount: number;
  /** T23：本回合每次失去生命时加力量（狂血） */
  bloodrage: boolean;
}

export type BattlePhase = 'player' | 'enemy' | 'victory' | 'defeat';

export interface Selection {
  mode: 'idle' | 'card' | 'armed';
  handIndex: number | null;
  zone: number | null;
}

export interface BattleState {
  turn: number;
  phase: BattlePhase;
  player: PlayerState;
  enemies: EnemyState[];
  drawPile: CardDef[];
  hand: CardDef[];
  played: CardDef[];
  selection: Selection;
  log: string[];
  /** 结束原因：victory / hp / fuse */
  endReason?: 'victory' | 'hp' | 'fuse';
}

export interface ActionResult {
  ok: boolean;
  reason?: string;
  state: BattleState;
}
