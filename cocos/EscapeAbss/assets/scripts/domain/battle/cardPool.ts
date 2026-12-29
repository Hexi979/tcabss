/**
 * T20/T23 卡池：32 张可进牌组（8 起始 + 14 常规 + 10 首领解锁特殊）。
 * 数值来源：assets/resources/config/cards.json「cards」表，运行时由 GameConfig 注入。
 * 每张卡用效果指令描述，Battle 交给 effects.ts 执行；升级不新增卡种，只替换为强化后数值。
 *
 * 领域层 API 保持不变：CARD_POOL / CARD_BY_ID / STARTER_IDS / STARTER_DECK 仍是可直接读取的导出，
 * 但内容会在启动加载 JSON 后原地填充，避免各处 import 拿到旧快照。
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

export interface CardsConfig {
  version: number;
  starterIds: string[];
  cards: CardSpec[];
}

export const CARD_POOL: CardSpec[] = [];
export const CARD_BY_ID: Record<string, CardSpec> = {};
export let CARD_COUNT = 0;
export const STARTER_IDS: string[] = [];
export const STARTER_DECK: CardDef[] = [];

function cloneEffect(effect: CardEffect): CardEffect {
  return { ...effect };
}

function cloneSpec(spec: CardSpec): CardSpec {
  return {
    ...spec,
    effects: (spec.effects ?? []).map(cloneEffect),
    upgradedEffects: (spec.upgradedEffects ?? []).map(cloneEffect),
  };
}

function assertCard(spec: CardSpec, index: number): void {
  if (!spec || typeof spec.id !== 'string' || !spec.id) {
    throw new Error(`cards.json 第 ${index} 张卡缺少 id`);
  }
  if (typeof spec.name !== 'string' || !spec.name) {
    throw new Error(`卡牌 ${spec.id} 缺少 name`);
  }
  if (spec.type !== 'attack' && spec.type !== 'skill') {
    throw new Error(`卡牌 ${spec.id} type 非法：${String(spec.type)}`);
  }
  if (spec.target !== 'enemy' && spec.target !== 'self') {
    throw new Error(`卡牌 ${spec.id} target 非法：${String(spec.target)}`);
  }
  if (!Number.isFinite(spec.cost) || spec.cost < 0) {
    throw new Error(`卡牌 ${spec.id} cost 非法：${String(spec.cost)}`);
  }
  if (!Array.isArray(spec.effects) || !Array.isArray(spec.upgradedEffects)) {
    throw new Error(`卡牌 ${spec.id} effects/upgradedEffects 必须是数组`);
  }
}

/** 启动加载 cards.json 后调用；原地替换，保持所有既有 import 引用有效。 */
export function applyCardsConfig(config: CardsConfig): void {
  if (!config || !Array.isArray(config.cards) || config.cards.length === 0) {
    throw new Error('cards.json 缺少 cards 数组');
  }

  const seen = new Set<string>();
  const normalized = config.cards.map((raw, i) => {
    assertCard(raw, i);
    if (seen.has(raw.id)) throw new Error(`cards.json 存在重复卡牌 id：${raw.id}`);
    seen.add(raw.id);
    return cloneSpec(raw);
  });

  CARD_POOL.splice(0, CARD_POOL.length, ...normalized);
  for (const key of Object.keys(CARD_BY_ID)) delete CARD_BY_ID[key];
  for (const spec of normalized) CARD_BY_ID[spec.id] = spec;
  CARD_COUNT = normalized.length;

  const starterIds = Array.isArray(config.starterIds) ? config.starterIds : [];
  if (starterIds.length === 0) throw new Error('cards.json 缺少 starterIds');
  for (const id of starterIds) {
    if (!CARD_BY_ID[id]) throw new Error(`起始牌组引用了不存在的卡牌：${id}`);
  }
  STARTER_IDS.splice(0, STARTER_IDS.length, ...starterIds);
  STARTER_DECK.splice(0, STARTER_DECK.length, ...makeStarterDeck());
}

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
