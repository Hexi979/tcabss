/**
 * T25 商店：5 个卡牌货位 + 1 个删卡位，金币与价格按数值表 D1 基准。
 * 纯领域层：不引用引擎，单测可直接验证货位、价格、购买与删卡递增。
 */
import { CARD_POOL, type CardSpec } from '../battle/cardPool';
import { difficultyTier, scaledShopPrice } from './difficulty';

export const SHOP_CARD_SLOTS = 5;
export const MAX_DECK_SIZE = 20;
export const DELETE_BASE_PRICE = 100;
export const DELETE_STEP = 50;
export const MAX_DELETES = 3;

/** 常规卡价格：卡牌数值配置表「价格（枚）」列 */
export const CARD_PRICE: Record<string, number> = {
  R01: 35, R02: 37, R03: 39, R04: 41, R05: 43, R06: 45, R07: 35,
  R08: 37, R09: 39, R10: 41, R11: 43, R12: 45, R13: 44, R14: 36,
  X01: 89, X02: 61, X03: 43, X04: 63, X05: 54,
  X06: 155, X07: 146, X08: 143, X09: 66, X10: 121,
};

/** T30 解锁前只上常规 14 张；特殊卡等解锁后再加入池 */
export const SHOP_REGULAR_IDS = CARD_POOL.filter((c) => c.id.startsWith('R')).map((c) => c.id);

export interface ShopOffer {
  spec: CardSpec;
  price: number;
  sold: boolean;
}

/** 普通战金币逐场 35→45，六场合计 240；精英 90；首领 0 */
export const NORMAL_COIN = [35, 37, 39, 41, 43, 45];
export const ELITE_COIN = 90;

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
    const spec = CARD_POOL.find((c) => c.id === id)!;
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
