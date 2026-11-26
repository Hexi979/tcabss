/** T21 战斗循环的纯领域类型：不依赖引擎与平台，可在 Node 里直接跑。 */

export type CardType = 'attack' | 'skill';
export type TargetKind = 'enemy' | 'self';
export type StatusKind = 'strength' | 'wound' | 'vigor' | 'thorns';

export interface StatusGrant {
  kind: StatusKind;
  amount: number;
  to: 'self' | 'enemy';
}

export interface CardDef {
  id: string;
  name: string;
  type: CardType;
  cost: number;
  target: TargetKind;
  /** 单段伤害；hits>1 时每段独立结算护甲 */
  damage?: number;
  hits?: number;
  block?: number;
  draw?: number;
  statuses?: StatusGrant[];
  text?: string;
}

export type IntentKind = 'attack' | 'defend' | 'stun' | 'charge' | 'combo';

export interface IntentStep {
  kind: IntentKind;
  damage?: number;
  hits?: number;
  block?: number;
  note?: string;
}

export interface EnemyTraits {
  /** 每次受到攻击，自身力量 +n（看守长） */
  strengthOnHit?: number;
  /** 血量低于该值时伤害翻倍（大石头） */
  enrageBelowHp?: number;
  /** 每次完整走完意图循环，力量 +n（深渊本体） */
  strengthPerCycle?: number;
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
