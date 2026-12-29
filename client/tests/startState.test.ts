/** T26/T44 验收：九态池数值、三选一展示面、余 6 重抽、六新态战斗钩子与成长/经济。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Battle } from '../assets/scripts/domain/battle/battle';
import { CARD_BY_ID, makeCard, growCard } from '../assets/scripts/domain/battle/cards';
import type { EnemyDef } from '../assets/scripts/domain/battle/types';
import {
  START_STATES,
  START_STATE_IDS,
  drawStartOffer,
  redrawStartOffer,
  startStateById,
} from '../assets/scripts/domain/run/startState';

const dummy = (hp = 99, intents: EnemyDef['intents'] = [{ kind: 'defend', block: 5 }]): EnemyDef => ({
  id: 'dummy',
  name: '木桩',
  maxHp: hp,
  intents,
});

test('起始状态九种，id 与关键数值与设计方案一致', () => {
  assert.equal(START_STATES.length, 9);
  assert.deepEqual(START_STATES.map((s) => s.id), START_STATE_IDS);
  assert.equal(startStateById('offense').attackBonusPct, 0.15);
  assert.equal(startStateById('tough').maxHpBonus, 20);
  assert.equal(startStateById('tough').endTurnArmor, 2);
  assert.equal(startStateById('prepared').openingEnergyBonus, 1);
  assert.equal(startStateById('vanguard').firstTurnAttackBonusPct, 0.4);
  assert.equal(startStateById('insight').drawPerTurn, 6);
  assert.equal(startStateById('recup').endTurnHeal, 3);
  assert.equal(startStateById('focus').firstCardDiscountPerTurn, 1);
  assert.equal(startStateById('veteran').growPerWin, 1);
  assert.equal(startStateById('harvest').startCoinBonus, 30);
  assert.equal(startStateById('harvest').coinPerWin, 6);
});

test('展示面：九态随机三选一，不重复', () => {
  for (let i = 0; i < 50; i += 1) {
    const offer = drawStartOffer();
    assert.equal(offer.length, 3);
    assert.equal(new Set(offer.map((s) => s.id)).size, 3);
    for (const s of offer) assert.ok(START_STATE_IDS.includes(s.id));
  }
});

test('刷新：从余下 6 态重抽三选一，与当前展示面零重叠', () => {
  for (let i = 0; i < 50; i += 1) {
    const offer = drawStartOffer();
    const next = redrawStartOffer(START_STATES, offer);
    assert.equal(next.length, 3);
    assert.equal(new Set(next.map((s) => s.id)).size, 3);
    for (const s of next) assert.ok(!offer.some((o) => o.id === s.id));
  }
});

test('锋芒回归：刀 6 点伤害 +15% 后结算 7 点', () => {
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

test('先锋：首回合刀 6 点 +40% 结算 8 点，第二回合回到 6 点', () => {
  const b = new Battle({
    enemies: [dummy(200, [])],
    deck: [makeCard(CARD_BY_ID['S1'])],
    firstTurnAttackBonusPct: 0.4,
  });
  const playOnce = () => {
    assert.equal(b.selectCard(0).ok, true);
    assert.equal(b.selectZone(0).ok, true);
    assert.equal(b.selectZone(0).ok, true);
  };
  playOnce();
  assert.equal(b.enemies[0].hp, 192);
  b.endTurn();
  assert.equal(b.state.turn, 2);
  const before = b.enemies[0].hp;
  playOnce();
  assert.equal(before - b.enemies[0].hp, 6);
});

test('敏锐：每回合抽 6 张', () => {
  const deck = Array.from({ length: 10 }, () => makeCard(CARD_BY_ID['S1']));
  const b = new Battle({ enemies: [dummy()], deck, drawPerTurn: 6 });
  assert.equal(b.state.hand.length, 6);
  b.endTurn();
  assert.equal(b.state.hand.length, 6);
});

test('调息：回合结束回血 3 且不超上限', () => {
  const b = new Battle({ enemies: [dummy()], deck: [], playerHp: 50, playerMaxHp: 80, endTurnHeal: 3 });
  b.endTurn();
  assert.equal(b.state.player.hp, 53);
  const full = new Battle({ enemies: [dummy()], deck: [], playerHp: 80, playerMaxHp: 80, endTurnHeal: 3 });
  full.endTurn();
  assert.equal(full.state.player.hp, 80);
});

test('清心：每回合首张牌费用 -1，第二张恢复原价', () => {
  const heavy = makeCard(CARD_BY_ID['S2']);
  const b = new Battle({ enemies: [dummy()], deck: [heavy, heavy], firstCardDiscountPerTurn: 1 });
  const first = b.state.hand[0];
  assert.equal(b.costOf(first), Math.max(0, first.cost - 1));
  assert.equal(b.selectCard(0).ok, true);
  assert.equal(b.selectZone(0).ok, true);
  assert.equal(b.selectZone(0).ok, true);
  if (b.state.hand.length) {
    const second = b.state.hand[0];
    assert.equal(b.costOf(second), second.cost);
  }
  b.endTurn();
  assert.equal(b.state.player.firstCardDiscount, 1);
});

test('熟战：growCard 每段伤害 +1 且文案同步', () => {
  const card = makeCard(CARD_BY_ID['S1']);
  const before = card.text ?? '';
  const grown = growCard(card, 1);
  assert.equal(grown.grow, 1);
  const dmg = grown.effects?.find((e) => e.kind === 'damage');
  const base = card.effects?.find((e) => e.kind === 'damage');
  assert.ok(dmg && base && dmg.kind === 'damage' && base.kind === 'damage');
  assert.equal(dmg.amount, base.amount + 1);
  assert.notEqual(grown.text, before);
});

test('坚韧/筹备/残血上限回归', () => {
  const enemy = dummy(99, [{ kind: 'attack', damage: 5 }]);
  const b = new Battle({ enemies: [enemy], deck: [], playerHp: 80, playerMaxHp: 100, endTurnArmor: 2 });
  b.endTurn();
  assert.equal(b.state.player.hp, 77);
  const p = new Battle({ enemies: [dummy()], deck: [], openingEnergyBonus: 1 });
  assert.equal(p.state.player.energy, 4);
  p.endTurn();
  assert.equal(p.state.player.energy, 3);
  const hurt = new Battle({ enemies: [dummy()], deck: [], playerHp: 60, playerMaxHp: 100 });
  assert.equal(hurt.state.player.hp, 60);
  assert.equal(hurt.state.player.maxHp, 100);
});
