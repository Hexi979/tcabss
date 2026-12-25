/** T25 验收：商店 5 卡位 + 删卡位、价格、购买与删卡递增、金币曲线。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  battleCoin,
  CARD_PRICE,
  DELETE_STEP,
  ELITE_COIN,
  MAX_DECK_SIZE,
  MAX_DELETES,
  NORMAL_COIN,
  ShopState,
  deletePrice,
  rollShopOffers,
} from '../assets/scripts/domain/run/shop';

test('商店一次出 5 个不重复卡位，同种子稳定、不同种子可变化', () => {
  const a = rollShopOffers(12345);
  const b = rollShopOffers(12345);
  const c = rollShopOffers(54321);
  assert.equal(a.length, 5);
  assert.deepEqual(a.map((o) => o.spec.id), b.map((o) => o.spec.id));
  assert.equal(new Set(a.map((o) => o.spec.id)).size, 5);
  assert.notDeepEqual(a.map((o) => o.spec.id), c.map((o) => o.spec.id));
  for (const offer of a) {
    assert.ok(offer.price >= 35 && offer.price <= 45, `${offer.spec.name} 价格 ${offer.price}`);
    assert.equal(offer.price, CARD_PRICE[offer.spec.id]);
    assert.equal(offer.sold, false);
  }
});

test('普通六场金币 35→45 合计 240，加精英 90 共 330', () => {
  assert.deepEqual(NORMAL_COIN, [35, 37, 39, 41, 43, 45]);
  const normal = NORMAL_COIN.reduce((s, v) => s + v, 0);
  assert.equal(normal, 240);
  assert.equal(ELITE_COIN, 90);
  assert.equal(normal + ELITE_COIN, 330);
  for (let i = 0; i < 6; i += 1) assert.equal(battleCoin('battle', i), NORMAL_COIN[i]);
  assert.equal(battleCoin('elite', 0), 90);
  assert.equal(battleCoin('boss', 0), 0);
});

test('删卡价首次 100，每次递增 50，最多 3 次', () => {
  assert.equal(deletePrice(0), 100);
  assert.equal(deletePrice(1), 150);
  assert.equal(deletePrice(2), 200);
  assert.equal(DELETE_STEP, 50);
  const s = new ShopState(7);
  assert.equal(s.nextDeletePrice(), 100);
  s.markDeleted();
  assert.equal(s.nextDeletePrice(), 150);
  s.markDeleted();
  assert.equal(s.nextDeletePrice(), 200);
  s.markDeleted();
  assert.equal(s.deleteCount, MAX_DELETES);
  assert.equal(s.canDelete(999, 10), false, '三次后不能再删');
});

test('购买扣价、标记售出；金币不足、重复购买、牌组满 20 均拒绝', () => {
  const s = new ShopState(99);
  const offer = s.offers[0];
  const coin = offer.price + 10;
  assert.equal(s.buy(0, coin, 8), true);
  assert.equal(offer.sold, true);
  assert.equal(s.buy(0, coin, 8), false, '同一货位不能重复买');
  assert.equal(s.buy(1, s.offers[1].price - 1, 8), false, '金币不足');
  assert.equal(s.buy(1, 9999, MAX_DECK_SIZE), false, '牌组达到软上限');
  assert.equal(s.offers[1].sold, false, '失败不应标记售出');
});

test('战斗奖励抽 2 张：不重复，少于商店 5 个货位', () => {
  const a = rollShopOffers(7788, undefined, 2);
  const b = rollShopOffers(7788, undefined, 2);
  assert.equal(a.length, 2);
  assert.deepEqual(a.map((o) => o.spec.id), b.map((o) => o.spec.id));
  assert.equal(new Set(a.map((o) => o.spec.id)).size, 2);
});

test('广告刷新只重抽未售货位，已售与删卡次数/价格保持不变', () => {
  const s = new ShopState(42);
  s.markDeleted();
  s.buy(1, 999, 8);
  const sold = s.offers[1];
  const beforeDelete = s.nextDeletePrice();
  const beforeIds = s.offers.filter((o, i) => i !== 1).map((o) => o.spec.id);
  assert.equal(s.refresh(777), true);
  assert.equal(s.offers[1], sold, '已售货位对象不变');
  assert.equal(s.offers[1].sold, true);
  assert.equal(s.nextDeletePrice(), beforeDelete, '删卡价格不因刷新变化');
  assert.equal(s.deleteCount, 1);
  assert.equal(s.unsoldCount(), 4);
  assert.equal(s.offers.filter((o) => !o.sold).length, 4);
  assert.equal(new Set(s.offers.filter((o) => !o.sold).map((o) => o.spec.id)).size, 4);
  const afterIds = s.offers.filter((o, i) => i !== 1).map((o) => o.spec.id);
  assert.notDeepEqual(afterIds, beforeIds, '未售货位应换一批');
});

test('删卡校验：金币不足、牌组只剩 1 张、超过 3 次均拒绝', () => {
  const s = new ShopState(3);
  assert.equal(s.canDelete(99, 8), false, '首次 100，金币 99 不够');
  assert.equal(s.canDelete(100, 8), true);
  assert.equal(s.canDelete(100, 1), false, '不能把牌组删空');
  s.markDeleted();
  assert.equal(s.canDelete(149, 8), false, '第二次 150');
  assert.equal(s.canDelete(150, 8), true);
});
