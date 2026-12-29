/**
 * T23 卡池：32 张可进牌组（8 起始 + 14 常规 + 10 首领解锁特殊）。
 * 数值来源：《逃出 Abss》数值框架与配置表「卡牌数值配置表」。
 * 每张卡用效果指令描述，Battle 交给 effects.ts 执行；升级不新增卡种，只替换为强化后数值。
 */
import type { CardDef, CardEffect, CardType, TargetKind } from './types';

export interface CardSpec {
  id: string;
  name: string;
  type: CardType;
  cost: number;
  target: TargetKind;
  text: string;
  upgradedText: string;
  effects: CardEffect[];
  upgradedEffects: CardEffect[];
}

const dmg = (amount: number, extra: Partial<Extract<CardEffect, { kind: 'damage' }>> = {}): CardEffect => ({
  kind: 'damage',
  amount,
  ...extra,
});
const block = (amount: number): CardEffect => ({ kind: 'block', amount });
const draw = (amount: number): CardEffect => ({ kind: 'draw', amount });
const selfStatus = (status: 'strength' | 'vigor' | 'thorns', amount: number): CardEffect => ({
  kind: 'status',
  status,
  amount,
  to: 'self',
});

export const CARD_POOL: CardSpec[] = [
  // ---- 起始 8 张：4 攻 / 4 技 ----
  {
    id: 'S1', name: '刀', type: 'attack', cost: 1, target: 'enemy',
    text: '造成 6 点伤害', upgradedText: '造成 9 点伤害',
    effects: [dmg(6)], upgradedEffects: [dmg(9)],
  },
  {
    id: 'S2', name: '刀', type: 'attack', cost: 1, target: 'enemy',
    text: '造成 6 点伤害', upgradedText: '造成 9 点伤害',
    effects: [dmg(6)], upgradedEffects: [dmg(9)],
  },
  {
    id: 'S3', name: '刀', type: 'attack', cost: 1, target: 'enemy',
    text: '造成 6 点伤害', upgradedText: '造成 9 点伤害',
    effects: [dmg(6)], upgradedEffects: [dmg(9)],
  },
  {
    id: 'S4', name: '盾', type: 'skill', cost: 1, target: 'self',
    text: '获得 6 点护甲', upgradedText: '获得 9 点护甲',
    effects: [block(6)], upgradedEffects: [block(9)],
  },
  {
    id: 'S5', name: '盾', type: 'skill', cost: 1, target: 'self',
    text: '获得 6 点护甲', upgradedText: '获得 9 点护甲',
    effects: [block(6)], upgradedEffects: [block(9)],
  },
  {
    id: 'S6', name: '盾', type: 'skill', cost: 1, target: 'self',
    text: '获得 6 点护甲', upgradedText: '获得 9 点护甲',
    effects: [block(6)], upgradedEffects: [block(9)],
  },
  {
    id: 'S7', name: '重劈', type: 'attack', cost: 2, target: 'enemy',
    text: '造成 9 点伤害，重伤 2', upgradedText: '造成 13 点伤害，重伤 2',
    effects: [dmg(9, { wound: 2 })], upgradedEffects: [dmg(13, { wound: 2 })],
  },
  {
    id: 'S8', name: '爆发', type: 'skill', cost: 1, target: 'self',
    text: '获得力量 1', upgradedText: '获得力量 2',
    effects: [selfStatus('strength', 1)], upgradedEffects: [selfStatus('strength', 2)],
  },

  // ---- 常规 14 张 ----
  {
    id: 'R01', name: '蓄势', type: 'skill', cost: 1, target: 'self',
    text: '获得活力 1（下回合能量 +1）', upgradedText: '获得活力 2（下回合能量 +2）',
    effects: [selfStatus('vigor', 1)], upgradedEffects: [selfStatus('vigor', 2)],
  },
  {
    id: 'R02', name: '反甲', type: 'skill', cost: 1, target: 'self',
    text: '获得反伤 4（受攻击时反伤）', upgradedText: '获得反伤 6',
    effects: [selfStatus('thorns', 4)], upgradedEffects: [selfStatus('thorns', 6)],
  },
  {
    id: 'R03', name: '双击', type: 'attack', cost: 1, target: 'enemy',
    text: '造成 5×2 点伤害', upgradedText: '造成 7×2 点伤害',
    effects: [dmg(5, { hits: 2 })], upgradedEffects: [dmg(7, { hits: 2 })],
  },
  {
    id: 'R04', name: '拆解', type: 'skill', cost: 0, target: 'self',
    text: '抽 2 张，随机弃 1 张', upgradedText: '抽 2 张，随机弃 1 张',
    effects: [draw(2), { kind: 'discard', amount: 1 }],
    upgradedEffects: [draw(2), { kind: 'discard', amount: 1 }],
  },
  {
    id: 'R05', name: '啄击', type: 'attack', cost: 1, target: 'enemy',
    text: '造成 3×3 点伤害', upgradedText: '造成 4×3 点伤害',
    effects: [dmg(3, { hits: 3 })], upgradedEffects: [dmg(4, { hits: 3 })],
  },
  {
    id: 'R06', name: '抽击', type: 'attack', cost: 1, target: 'enemy',
    text: '造成 6 点伤害，抽 1 张', upgradedText: '造成 9 点伤害，抽 1 张',
    effects: [dmg(6), draw(1)], upgradedEffects: [dmg(9), draw(1)],
  },
  {
    id: 'R07', name: '撕咬', type: 'attack', cost: 1, target: 'enemy',
    text: '造成 6 点伤害，重伤 1', upgradedText: '造成 9 点伤害，重伤 1',
    effects: [dmg(6, { wound: 1 })], upgradedEffects: [dmg(9, { wound: 1 })],
  },
  {
    id: 'R08', name: '焦躁', type: 'attack', cost: 1, target: 'enemy',
    text: '造成 9 点伤害，自身失去 2 生命', upgradedText: '造成 12 点伤害，自身失去 2 生命',
    effects: [dmg(9), { kind: 'selfDamage', amount: 2 }],
    upgradedEffects: [dmg(12), { kind: 'selfDamage', amount: 2 }],
  },
  {
    id: 'R09', name: '铁壁', type: 'skill', cost: 2, target: 'self',
    text: '获得 10 点护甲', upgradedText: '获得 15 点护甲',
    effects: [block(10)], upgradedEffects: [block(15)],
  },
  {
    id: 'R10', name: '滑步', type: 'skill', cost: 0, target: 'self',
    text: '获得 4 点护甲', upgradedText: '获得 6 点护甲',
    effects: [block(4)], upgradedEffects: [block(6)],
  },
  {
    id: 'R11', name: '双刃', type: 'skill', cost: 2, target: 'self',
    text: '下一张攻击牌结算两次', upgradedText: '下一张攻击牌结算两次',
    effects: [{ kind: 'doubleNextAttack' }], upgradedEffects: [{ kind: 'doubleNextAttack' }],
  },
  {
    id: 'R12', name: '稳住', type: 'skill', cost: 1, target: 'self',
    text: '获得 5 点护甲，下回合首张牌费用 -1', upgradedText: '获得 6 点护甲，下回合首张牌费用 -1',
    effects: [block(5), { kind: 'firstCardDiscount', amount: 1 }],
    upgradedEffects: [block(6), { kind: 'firstCardDiscount', amount: 1 }],
  },
  {
    id: 'R13', name: '计算', type: 'skill', cost: 1, target: 'self',
    text: '抽 2 张', upgradedText: '抽 2 张',
    effects: [draw(2)], upgradedEffects: [draw(2)],
  },
  {
    id: 'R14', name: '借力', type: 'skill', cost: 1, target: 'self',
    text: '敌方意图为攻击时，获得力量 2', upgradedText: '敌方意图为攻击时，获得力量 3',
    effects: [{ kind: 'strengthIfEnemyAttacking', amount: 2 }],
    upgradedEffects: [{ kind: 'strengthIfEnemyAttacking', amount: 3 }],
  },

  // ---- 首领解锁特殊 10 张 ----
  {
    id: 'X01', name: '血盾', type: 'skill', cost: 2, target: 'self',
    text: '每回合开始获得 5 点护甲，失去 2 生命', upgradedText: '每回合开始获得 8 点护甲，失去 2 生命',
    effects: [{ kind: 'guardPerTurn', block: 5, selfDamage: 2 }],
    upgradedEffects: [{ kind: 'guardPerTurn', block: 8, selfDamage: 2 }],
  },
  {
    id: 'X02', name: '扫击', type: 'attack', cost: 2, target: 'self',
    text: '对所有敌人造成 6 点伤害', upgradedText: '对所有敌人造成 9 点伤害',
    effects: [dmg(6, { all: true })], upgradedEffects: [dmg(9, { all: true })],
  },
  {
    id: 'X03', name: '借还', type: 'skill', cost: 1, target: 'self',
    text: '下回合能量 +2', upgradedText: '下回合能量 +3',
    effects: [{ kind: 'pendingEnergy', amount: 2 }],
    upgradedEffects: [{ kind: 'pendingEnergy', amount: 3 }],
  },
  {
    id: 'X04', name: '血契', type: 'skill', cost: 1, target: 'self',
    text: '失去 5 生命，抽 3 张', upgradedText: '失去 5 生命，抽 3 张',
    effects: [{ kind: 'selfDamage', amount: 5 }, draw(3)],
    upgradedEffects: [{ kind: 'selfDamage', amount: 5 }, draw(3)],
  },
  {
    id: 'X05', name: '回响', type: 'skill', cost: 2, target: 'self',
    text: '对所有敌人造成击晕 1', upgradedText: '对所有敌人造成击晕 2',
    effects: [{ kind: 'stunAll', amount: 1 }],
    upgradedEffects: [{ kind: 'stunAll', amount: 2 }],
  },
  {
    id: 'X06', name: '破晓', type: 'attack', cost: 3, target: 'enemy',
    text: '造成 回合数×3 点伤害', upgradedText: '造成 回合数×4 点伤害',
    effects: [{ kind: 'damagePerTurn', factor: 3 }],
    upgradedEffects: [{ kind: 'damagePerTurn', factor: 4 }],
  },
  {
    id: 'X07', name: '应急', type: 'skill', cost: 3, target: 'self',
    text: '获得 30 点护甲', upgradedText: '获得 45 点护甲',
    effects: [block(30)], upgradedEffects: [block(45)],
  },
  {
    id: 'X08', name: '大力', type: 'attack', cost: 3, target: 'enemy',
    text: '造成 24 点伤害', upgradedText: '造成 36 点伤害',
    effects: [dmg(24)], upgradedEffects: [dmg(36)],
  },
  {
    id: 'X09', name: '陷阱', type: 'skill', cost: 0, target: 'enemy',
    text: '对目标造成重伤 1', upgradedText: '对目标造成重伤 2',
    effects: [{ kind: 'status', status: 'wound', amount: 1, to: 'target' }],
    upgradedEffects: [{ kind: 'status', status: 'wound', amount: 2, to: 'target' }],
  },
  {
    id: 'X10', name: '狂血', type: 'skill', cost: 3, target: 'self',
    text: '本回合每失去一次生命，获得力量 1', upgradedText: '本回合每失去一次生命，获得力量 1',
    effects: [{ kind: 'bloodrage' }], upgradedEffects: [{ kind: 'bloodrage' }],
  },
];

export const CARD_BY_ID: Record<string, CardSpec> = Object.fromEntries(CARD_POOL.map((c) => [c.id, c]));
export const CARD_COUNT = CARD_POOL.length;
export const STARTER_IDS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'];

export function makeCard(spec: CardSpec, upgraded = false): CardDef {
  const effects = (upgraded ? spec.upgradedEffects : spec.effects).map((e) => ({ ...e }));
  return {
    id: spec.id,
    specId: spec.id,
    name: spec.name,
    type: spec.type,
    cost: spec.cost,
    target: spec.target,
    upgraded,
    effects,
    text: upgraded ? spec.upgradedText : spec.text,
  };
}

export function makeStarterDeck(): CardDef[] {
  return STARTER_IDS.map((id) => makeCard(CARD_BY_ID[id]));
}

/** 把一张牌替换为强化版；已强化则原样返回副本（幂等） */
export function upgradeCard(card: CardDef): CardDef {
  if (card.upgraded) return { ...card, effects: card.effects?.map((e) => ({ ...e })) };
  const spec = CARD_BY_ID[card.specId ?? card.id];
  if (!spec) return { ...card, effects: card.effects?.map((e) => ({ ...e })) };
  return makeCard(spec, true);
}

/** 卡牌展示文案：名称 + 费用 + 效果，强化牌加“+” */
export function cardLabel(card: CardDef): string {
  return `${card.name}${card.upgraded ? '+' : ''} · ${card.cost} 费 · ${card.text ?? ''}`;
}

/**
 * T44 熟战：本局内成长，攻击牌每段伤害 +n（不改动 spec，只改实例）。
 * 展示文案同步把「造成 X 点」里的数值逐段 +n，保持手牌/结算面板读数一致。
 */
export function growCard(card: CardDef, n = 1): CardDef {
  const effects = (card.effects ?? []).map((e) => (e.kind === 'damage' ? { ...e, amount: e.amount + n } : { ...e }));
  const grow = (card.grow ?? 0) + n;
  const text = (card.text ?? '').replace(/(\d+)(?= 点)/g, (m) => String(Number(m) + n));
  return {
    ...card,
    effects,
    grow,
    damage: card.damage !== undefined ? card.damage + n : card.damage,
    text,
  };
}

export const STARTER_DECK: CardDef[] = makeStarterDeck();
