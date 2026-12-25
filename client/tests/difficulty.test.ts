/** T29 验收：六档系数、逐档解锁、四组参数落到路线/战斗/商店/角色血量。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Battle } from '../assets/scripts/domain/battle/battle';
import type { CardDef, EnemyDef } from '../assets/scripts/domain/battle/types';
import {
  createDifficultyProgress,
  DEFAULT_PLAYER_MAX_HP,
  DIFFICULTY_TIERS,
  difficultyTier,
  isDifficultyUnlocked,
  normalizeDifficultyProgress,
  recordDifficultyClear,
  scaledEnemyHp,
  scaledIntentDamage,
  scaledPlayerMaxHp,
  scaledShopPrice,
  unlockedMaxDifficulty,
} from '../assets/scripts/domain/run/difficulty';
import { buildRoute, routeStats } from '../assets/scripts/domain/run/route';
import { CARD_PRICE, deletePrice, rollShopOffers, ShopState } from '../assets/scripts/domain/run/shop';

const DECK: CardDef[] = [{ id: 't-atk', name: '刀', type: 'attack', cost: 1, target: 'enemy', damage: 6 }];

test('六档系数严格按表：D1-D6 四组参数逐档步进', () => {
  assert.equal(DIFFICULTY_TIERS.length, 6);
  const rows = DIFFICULTY_TIERS.map((t) => [
    t.id, t.enemyHpScale, t.intentDamageScale, t.shopPriceScale, t.playerHpScale, !!t.node10Elite,
  ]);
  assert.deepEqual(rows, [
    [1, 1, 1, 1, 1, false],
    [2, 1, 1, 1.2, 1, false],
    [3, 1.1, 1, 1.2, 1, false],
    [4, 1.1, 1.1, 1.2, 1, false],
    [5, 1.1, 1.1, 1.2, 0.9, false],
    [6, 1.1, 1.1, 1.2, 0.9, true],
  ]);
});

test('六档逐档解锁：D1 初始，D2 首通，D3-D6 依次通关上一档', () => {
  let p = createDifficultyProgress();
  assert.equal(unlockedMaxDifficulty(p), 1);
  assert.equal(isDifficultyUnlocked(2, p), false);

  const ignored = recordDifficultyClear(p, 2);
  assert.equal(unlockedMaxDifficulty(ignored), 1, '未解锁档不能跳级写进度');

  p = recordDifficultyClear(p, 1);
  assert.equal(unlockedMaxDifficulty(p), 2);
  assert.equal(p.clears['1'], 1);

  p = recordDifficultyClear(p, 2);
  assert.equal(unlockedMaxDifficulty(p), 3);
  p = recordDifficultyClear(p, 3);
  assert.equal(unlockedMaxDifficulty(p), 4);
  p = recordDifficultyClear(p, 4);
  assert.equal(unlockedMaxDifficulty(p), 5);
  p = recordDifficultyClear(p, 5);
  assert.equal(unlockedMaxDifficulty(p), 6);
  assert.equal(isDifficultyUnlocked(6, p), true);

  const repeated = recordDifficultyClear(p, 1);
  assert.equal(repeated.highestCleared, 5, '重复打低档不跳级');
  assert.equal(repeated.clears['1'], 2);
});

test('坏存档夹取到 D1-D6，默认档取最高已解锁', () => {
  assert.deepEqual(normalizeDifficultyProgress(null), createDifficultyProgress());
  const p = normalizeDifficultyProgress({ highestCleared: 99, clears: { 1: 3, 9: -2 } });
  assert.equal(p.highestCleared, 6);
  assert.equal(p.clears['1'], 3);
  assert.equal(p.clears['9'], undefined);
  assert.equal(unlockedMaxDifficulty(p), 6);
});

test('四组系数落到数值：敌血、意图、商店、角色血量', () => {
  assert.equal(scaledEnemyHp(30, difficultyTier(1)), 30);
  assert.equal(scaledEnemyHp(30, difficultyTier(3)), 33);
  assert.equal(scaledEnemyHp(100, difficultyTier(6)), 110);

  assert.equal(scaledIntentDamage(5, difficultyTier(3)), 5);
  assert.equal(scaledIntentDamage(5, difficultyTier(4)), 6);
  assert.equal(scaledIntentDamage(12, difficultyTier(4)), 13);

  assert.equal(scaledShopPrice(35, difficultyTier(2)), 42);
  assert.equal(scaledShopPrice(45, difficultyTier(6)), 54);
  assert.equal(deletePrice(0, 1), 100);
  assert.equal(deletePrice(0, 2), 120);

  assert.equal(scaledPlayerMaxHp(DEFAULT_PLAYER_MAX_HP, 0, difficultyTier(5)), 72);
  assert.equal(scaledPlayerMaxHp(DEFAULT_PLAYER_MAX_HP, 20, difficultyTier(5)), 90);
});

test('路线按难度生效：D3 敌人血量 1.10，D6 第 10 节点改精英', () => {
  const d1 = buildRoute('shop-first', 0, 1);
  const d3 = buildRoute('shop-first', 0, 3);
  const d6 = buildRoute('shop-first', 0, 6);
  assert.equal(d1[12].enemies[0].maxHp, 100);
  assert.equal(d3[12].enemies[0].maxHp, 110);
  assert.equal(d1[10].kind, 'battle');
  assert.equal(d6[10].kind, 'elite');
  assert.ok(d6[10].title.includes('D6'));
  for (const r of [d1, d3, d6]) {
    assert.deepEqual(routeStats(r), { total: 13, battles: 8, camps: 3, shops: 1, start: 1 });
    for (const n of r) assert.ok(n.enemies.length <= 3);
  }
});

test('商店卡价与删卡价按 D 档乘系数', () => {
  const offers = rollShopOffers(12345, undefined, 5, 2);
  for (const o of offers) {
    assert.equal(o.price, Math.round(CARD_PRICE[o.spec.id] * 1.2));
  }
  const s = new ShopState(7, undefined, 2);
  assert.equal(s.nextDeletePrice(), 120);
  s.markDeleted();
  assert.equal(s.nextDeletePrice(), 180);
});

test('战斗意图系数只放大攻击：5 点攻击在 D4 变 6 点', () => {
  const enemy: EnemyDef = { id: 'e1', name: '意图测试', maxHp: 100, intents: [{ kind: 'attack', damage: 5 }] };
  const base = new Battle({ enemies: [enemy], deck: DECK, playerHp: 80, playerMaxHp: 80, seed: 1 });
  base.endTurn();
  assert.equal(base.state.player.hp, 75);

  const d4 = new Battle({
    enemies: [enemy],
    deck: DECK,
    playerHp: 80,
    playerMaxHp: 80,
    intentDamageScale: difficultyTier(4).intentDamageScale,
    seed: 1,
  });
  d4.endTurn();
  assert.equal(d4.state.player.hp, 74);
});
