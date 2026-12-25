import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdPolicy, AD_TOTAL_CAP } from '../assets/scripts/domain/run/adPolicy';

test('AdPolicy 四类广告次数上限为 1/3/7/21', () => {
  const p = new AdPolicy();
  assert.equal(p.remaining('start_refresh'), 1);
  assert.equal(p.remaining('shop_refresh'), 3);
  assert.equal(p.remaining('battle_settle'), 7);
  assert.equal(p.remaining('retry'), 21);
  assert.equal(p.totalRemaining, AD_TOTAL_CAP);
});

test('AdPolicy 起始状态刷新每局只能 1 次', () => {
  const p = new AdPolicy();
  assert.equal(p.consume('start_refresh'), true);
  assert.equal(p.canShow('start_refresh').ok, false);
  assert.equal(p.consume('start_refresh'), false);
});

test('AdPolicy 商店刷新每局 3 次', () => {
  const p = new AdPolicy();
  for (let i = 0; i < 3; i += 1) assert.equal(p.consume('shop_refresh'), true);
  assert.equal(p.canShow('shop_refresh').ok, false);
  assert.equal(p.consume('shop_refresh'), false);
});

test('AdPolicy 战斗结算每场 1 次，7 场共 7 次', () => {
  const p = new AdPolicy();
  const nodes = [1, 2, 3, 6, 7, 9, 10];
  nodes.forEach((n) => assert.equal(p.consume('battle_settle', n), true));
  assert.equal(p.canShow('battle_settle', 1).ok, false);
  assert.equal(p.remaining('battle_settle'), 0);
});

test('AdPolicy 失败重挑每场 3 次，7 场共 21 次', () => {
  const p = new AdPolicy();
  const nodes = [1, 2, 3, 6, 7, 9, 10];
  nodes.forEach((n) => {
    for (let i = 0; i < 3; i += 1) assert.equal(p.consume('retry', n), true);
    assert.equal(p.canShow('retry', n).ok, false);
  });
  assert.equal(p.totalUsed, 21);
});

test('AdPolicy 四类全部用满合计 32 次，第 33 次拒绝', () => {
  const p = new AdPolicy();
  p.consume('start_refresh');
  for (let i = 0; i < 3; i += 1) p.consume('shop_refresh');
  [1, 2, 3, 6, 7, 9, 10].forEach((n) => p.consume('battle_settle', n));
  [1, 2, 3, 6, 7, 9, 10].forEach((n) => {
    for (let i = 0; i < 3; i += 1) p.consume('retry', n);
  });
  assert.equal(p.totalUsed, AD_TOTAL_CAP);
  assert.equal(p.canShow('start_refresh').ok, false);
  assert.equal(p.canShow('retry', 1).ok, false);
  assert.equal(p.consume('shop_refresh'), false);
});
