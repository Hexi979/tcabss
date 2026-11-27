/** T22 验收：13 节点可枚举、8 场战斗、5~8 两种排列不改类型与数量。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { buildRoute, routeStats, BRANCH_AT } from '../assets/scripts/domain/run/route';

test('13 节点：1 起始 + 8 战斗 + 3 篝火 + 1 商店', () => {
  const route = buildRoute('shop-first');
  assert.equal(route.length, 13);
  assert.deepEqual(route.map((n) => n.index), Array.from({ length: 13 }, (_, i) => i));
  const s = routeStats(route);
  assert.deepEqual(s, { total: 13, battles: 8, camps: 3, shops: 1, start: 1 });
  assert.equal(route[0].kind, 'start');
  assert.equal(route[12].kind, 'boss');
  assert.equal(route[12].enemies.length, 1);
  assert.equal(route[2].enemies.length, 2, '第 2 节点应 2 只同屏');
  assert.equal(route[6].enemies.length, 3, 'B 组应 3 只同屏');
});

test('两种排列：只换 5~8 顺序，类型与数量完全一致', () => {
  const a = buildRoute('shop-first');
  const b = buildRoute('battle-first');
  assert.deepEqual(routeStats(a), routeStats(b));
  for (const i of [0, 1, 2, 3, 4, 9, 10, 11, 12]) {
    assert.equal(a[i].kind, b[i].kind, `节点 ${i} 不应改变`);
    assert.equal(a[i].enemies.length, b[i].enemies.length);
  }
  const kindsA = a.slice(BRANCH_AT, BRANCH_AT + 4).map((n) => n.kind);
  const kindsB = b.slice(BRANCH_AT, BRANCH_AT + 4).map((n) => n.kind);
  assert.deepEqual(kindsA, ['shop', 'battle', 'camp', 'elite']);
  assert.deepEqual(kindsB, ['battle', 'camp', 'elite', 'shop']);
  // 战斗场的敌人配置随位置移动，但总数不变
  const battleCount = (r: typeof a) => r.filter((n) => n.kind === 'battle' || n.kind === 'elite' || n.kind === 'boss').length;
  assert.equal(battleCount(a), 8);
  assert.equal(battleCount(b), 8);
});

test('精英与首领各 1 名，且全路线敌人不超过 3 只同屏', () => {
  for (const branch of ['shop-first', 'battle-first'] as const) {
    const route = buildRoute(branch);
    assert.equal(route.filter((n) => n.kind === 'elite').length, 1);
    assert.equal(route.filter((n) => n.kind === 'boss').length, 1);
    for (const n of route) assert.ok(n.enemies.length <= 3, `节点 ${n.index} 敌人过多`);
  }
});
test('节点标题与下标一致（两种排列都不能错位）', () => {
  for (const branch of ['shop-first', 'battle-first'] as const) {
    const route = buildRoute(branch);
    for (const n of route.slice(1)) {
      assert.ok(n.title.startsWith(`第 ${n.index} 节点`), `节点 ${n.index} 标题错位：${n.title}`);
    }
    assert.equal(route[5].title.includes('第 5 节点'), true);
  }
});