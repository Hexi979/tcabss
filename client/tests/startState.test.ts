/** T26 验收：起始状态三态数值、全局生效与广告刷新每局 1 次。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Battle } from '../assets/scripts/domain/battle/battle';
import { CARD_BY_ID, makeCard } from '../assets/scripts/domain/battle/cards';
import type { EnemyDef } from '../assets/scripts/domain/battle/types';
import { START_STATES, rotateStartStates, startStateById } from '../assets/scripts/domain/run/startState';

const dummy = (hp = 99, intents: EnemyDef['intents'] = [{ kind: 'defend', block: 5 }]): EnemyDef => ({
  id: 'dummy',
  name: '木桩',
  maxHp: hp,
  intents,
});

test('起始状态三种，效果与表 7 一致', () => {
  assert.equal(START_STATES.length, 3);
  const offense = startStateById('offense');
  assert.equal(offense.name, '锋芒');
  assert.equal(offense.attackBonusPct, 0.15);
  const tough = startStateById('tough');
  assert.equal(tough.name, '坚韧');
  assert.equal(tough.maxHpBonus, 20);
  assert.equal(tough.endTurnArmor, 2);
  const prepared = startStateById('prepared');
  assert.equal(prepared.name, '筹备');
  assert.equal(prepared.openingEnergyBonus, 1);
});

test('刷新只轮换顺序，三种状态不丢失、条目不变', () => {
  const after = rotateStartStates(START_STATES);
  assert.equal(after.length, 3);
  assert.deepEqual(new Set(after.map((s) => s.id)), new Set(['offense', 'tough', 'prepared']));
  assert.notDeepEqual(after.map((s) => s.id), START_STATES.map((s) => s.id));
});

test('锋芒：刀 6 点伤害 +15% 后结算 7 点', () => {
  const b = new Battle({
    enemies: [dummy(30)],
    deck: [makeCard(CARD_BY_ID['S1'])],
    attackBonusPct: 0.15,
  });
  assert.equal(b.selectCard(0).ok, true);
  assert.equal(b.selectZone(0).ok, true);
  assert.equal(b.selectZone(0).ok, true);
  assert.equal(b.enemies[0].hp, 23);
});

test('坚韧：每回合结束先 +2 甲，再吃敌人 5 点攻击，只掉 3 血', () => {
  const enemy = dummy(99, [{ kind: 'attack', damage: 5 }]);
  const b = new Battle({ enemies: [enemy], deck: [], playerHp: 80, playerMaxHp: 100, endTurnArmor: 2 });
  assert.equal(b.state.player.maxHp, 100);
  b.endTurn();
  assert.equal(b.state.player.hp, 77);
  assert.equal(b.state.player.armor, 0);
});

test('筹备：首回合能量 4，第二回合回到 3', () => {
  const b = new Battle({ enemies: [dummy()], deck: [], openingEnergyBonus: 1 });
  assert.equal(b.state.player.energy, 4);
  b.endTurn();
  assert.equal(b.state.player.energy, 3);
});

test('开局残血：playerHp 与 playerMaxHp 分离，血条上限不缩水', () => {
  const b = new Battle({ enemies: [dummy()], deck: [], playerHp: 60, playerMaxHp: 100 });
  assert.equal(b.state.player.hp, 60);
  assert.equal(b.state.player.maxHp, 100);
});
