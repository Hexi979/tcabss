/**
 * T20/T25 商店：5 个卡牌货位 + 1 个删卡位，金币与价格按数值表 D1 基准。
 * 数据来源：assets/resources/config/cards.json「shop」段，运行时由 GameConfig 注入。
 * 纯领域层：不引用引擎，单测可直接验证货位、价格、购买与删卡递增。
 */
import { CARD_POOL, CARD_BY_ID, type CardSpec } from '../battle/cardPool';
import { difficultyTier, scaledShopPrice } from './difficulty';

export interface ShopConfig {
  cardSlots: number;
  maxDeckSize: number;
  deleteBasePrice: number;
  deleteStep: number;
  maxDeletes: number;
  cardPrices: Record<string, number>;
  regularIds: string[];
  normalCoin: number[];
  eliteCoin: number;
}

export let SHOP_CARD_SLOTS = 5;
export let MAX_DECK_SIZE = 20;
export let DELETE_BASE_PRICE = 100;
export let DELETE_STEP = 50;
export let MAX_DELETES = 3;

/** 常规卡价格：卡牌数值配置表「价格（枚）」列 */
export const CARD_PRICE: Record<string, number> = {};

/** T30 解锁前只上常规 14 张；特殊卡等解锁后再加入池 */
export const SHOP_REGULAR_IDS: string[] = [];

export let ELITE_COIN = 90;
export const NORMAL_COIN: number[] = [];

/** 启动加载 cards.json 后调用；原地替换，保持既有引用有效。 */
export function applyShopConfig(config: ShopConfig): void {
  if (!config || typeof config !== 'object') throw new Error('cards.json 缺少 shop 配置');

  const positiveInt = (value: unknown, name: string): number => {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n) || n <= 0) throw new Error(`cards.json shop.${name} 非法：${String(value)}`);
    return n;
  };

  SHOP_CARD_SLOTS = positiveInt(config.cardSlots, 'cardSlots');
  MAX_DECK_SIZE = positiveInt(config.maxDeckSize, 'maxDeckSize');
  DELETE_BASE_PRICE = positiveInt(config.deleteBasePrice, 'deleteBasePrice');
  DELETE_STEP = positiveInt(config.deleteStep, 'deleteStep');
  MAX_DELETES = positiveInt(config.maxDeletes, 'maxDeletes');

  for (const key of Object.keys(CARD_PRICE)) delete CARD_PRICE[key];
  const prices = config.cardPrices ?? {};
  for (const id of Object.keys(prices)) {
    const price = prices[id];
    if (!CARD_BY_ID[id]) throw new Error(`cards.json shop.cardPrices 引用了未知卡牌 ${id}`);
    const n = Math.round(Number(price));
    if (!Number.isFinite(n) || n < 0) throw new Error(`卡牌 ${id} 价格非法：${String(price)}`);
    CARD_PRICE[id] = n;
  }

  const regularIds = Array.isArray(config.regularIds) && config.regularIds.length > 0
    ? config.regularIds
    : CARD_POOL.filter((c) => c.id.startsWith('R')).map((c) => c.id);
  for (const id of regularIds) {
    if (!CARD_BY_ID[id]) throw new Error(`cards.json shop.regularIds 引用了未知卡牌 ${id}`);
  }
  SHOP_REGULAR_IDS.splice(0, SHOP_REGULAR_IDS.length, ...regularIds);

  const normalCoin = (config.normalCoin ?? []).map((n) => Math.round(Number(n)));
  if (normalCoin.length === 0 || normalCoin.some((n) => !Number.isFinite(n) || n < 0)) {
    throw new Error('cards.json shop.normalCoin 必须是非负数数组');
  }
  NORMAL_COIN.splice(0, NORMAL_COIN.length, ...normalCoin);
  ELITE_COIN = Math.round(Number(config.eliteCoin));
  if (!Number.isFinite(ELITE_COIN) || ELITE_COIN < 0) {
    throw new Error(`cards.json shop.eliteCoin 非法：${String(config.eliteCoin)}`);
  }
}

export interface ShopOffer {
  spec: CardSpec;
  price: number;
  sold: boolean;
}

/** 普通战金币逐场 35→45，六场合计 240；精英 90；首领 0 */
export function battleCoin(kind: string, normalBattleIndex: number): number {
  if (kind === 'elite') return ELITE_COIN;
  if (kind === 'boss') return 0;
  return NORMAL_COIN[Math.min(Math.max(0, normalBattleIndex), NORMAL_COIN.length - 1)];
}

export function deletePrice(count: number, difficulty = 1): number {
  return scaledShopPrice(DELETE_BASE_PRICE + DELETE_STEP * Math.max(0, count), difficultyTier(difficulty));
}

/** 固定种子的无重复抽卡；同局商店重开货位不变；战斗奖励可只抽 2 张 */
export function rollShopOffers(
  seed: number,
  poolIds: string[] = SHOP_REGULAR_IDS,
  count = SHOP_CARD_SLOTS,
  difficulty = 1,
): ShopOffer[] {
  const pool = [...poolIds];
  let state = seed >>> 0;
  const next = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const picked: string[] = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i += 1) {
    const j = i + Math.floor(next() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
    picked.push(pool[i]);
  }
  return picked.map((id) => {
    const spec = CARD_BY_ID[id];
    if (!spec) throw new Error(`商店抽到未知卡牌 ${id}`);
    return { spec, price: scaledShopPrice(CARD_PRICE[id] ?? 40, difficultyTier(difficulty)), sold: false };
  });
}

/** 商店会话：货位售出状态、删卡次数与购买/删卡校验 */
export class ShopState {
  readonly offers: ShopOffer[];
  deleteCount = 0;
  private readonly difficulty: number;

  constructor(seed: number, poolIds: string[] = SHOP_REGULAR_IDS, difficulty = 1) {
    this.difficulty = difficulty;
    this.offers = rollShopOffers(seed, poolIds, SHOP_CARD_SLOTS, difficulty);
  }

  /** 广告刷新：只重抽未售出的卡牌货位，已售货位与删卡次数/价格保持不变 */
  refresh(seed: number, poolIds: string[] = SHOP_REGULAR_IDS): boolean {
    const unsoldIndexes = this.offers.map((o, i) => (o.sold ? -1 : i)).filter((i) => i >= 0);
    if (unsoldIndexes.length === 0) return false;
    const soldIds = this.offers.filter((o) => o.sold).map((o) => o.spec.id);
    const fresh = rollShopOffers(seed, poolIds.filter((id) => soldIds.indexOf(id) < 0), SHOP_CARD_SLOTS, this.difficulty);
    unsoldIndexes.forEach((slot, k) => {
      const next = fresh[k % fresh.length];
      this.offers[slot] = { spec: next.spec, price: next.price, sold: false };
    });
    return true;
  }

  unsoldCount(): number {
    return this.offers.filter((o) => !o.sold).length;
  }

  buy(index: number, coin: number, deckSize: number): boolean {
    const offer = this.offers[index];
    if (!offer || offer.sold) return false;
    if (offer.price > coin) return false;
    if (deckSize >= MAX_DECK_SIZE) return false;
    offer.sold = true;
    return true;
  }

  nextDeletePrice(): number {
    return deletePrice(this.deleteCount, this.difficulty);
  }

  canDelete(coin: number, deckSize: number): boolean {
    return this.deleteCount < MAX_DELETES && deckSize > 1 && this.nextDeletePrice() <= coin;
  }

  markDeleted(): void {
    this.deleteCount = Math.min(MAX_DELETES, this.deleteCount + 1);
  }
}
