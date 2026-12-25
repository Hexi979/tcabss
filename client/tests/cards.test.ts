/** T23 验收：32 张卡全部可打出、关键效果语义、强化数值与篝火强化入口。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Battle } from '../assets/scripts/domain/battle/battle';
import { LAB_ENEMIES } from '../assets/scripts/domain/battle/cards';
import { CARD_BY_ID, CARD_POOL, makeCard, makeStarterDeck, upgradeCard } from '../assets/scripts/domain/battle/cardPool';
import { effectTags, effectsOf, resolveEffects } from '../assets/scripts/domain/battle/effects';
import type { BattleState, CardDef, EnemyDef } from '../assets/scripts/domain/battle/types';

function enemy(hp = 300, intents: EnemyDef['intents'] = [{ kind: 'defend', block: 0 }]): EnemyDef {
  return { id: 'dummy', name: '木桩', maxHp: hp, intents };
}

function play(b: Battle, card: CardDef, zone: number | null = 0): void {
  b.state.hand = [card];
  b.state.player.energy = 10;
  b.selectCard(0);
  if (card.target === 'enemy') {
    b.selectZone(zone ?? 0);
    b.selectZone(zone ?? 0);
  } else {
    b.selectCard(0);
  }
}

test('卡池：32 张、ID 唯一、费用分布 0费3 / 1费19 / 2费6 / 3费4', () => {
  assert.equal(CARD_POOL.length, 32);
  assert.equal(new Set(CARD_POOL.map((c) => c.id)).size, 32);
  const counts = [0, 0, 0, 0];
  for (const c of CARD_POOL) counts[c.cost] += 1;
  assert.deepEqual(counts, [3, 19, 6, 4]);
  assert.deepEqual(makeStarterDeck().map((c) => c.id), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8']);
});

test('32 张卡都能从手牌打出，不抛异常、不卡阶段', () => {
  for (const spec of CARD_POOL) {
    const card = makeCard(spec);
    const b = new Battle({ enemies: LAB_ENEMIES, deck: [card], playerHp: 100, maxEnergy: 10, seed: 1 });
    play(b, card);
    assert.equal(b.state.phase, 'player', `${card.name} 打出后仍应可继续`);
    assert.equal(b.state.played.length, 1, `${card.name} 应进入已出牌区`);
    assert.equal(b.state.hand.length, 0, `${card.name} 应从手牌移除`);
    assert.ok(effectTags(card).length > 0, `${card.name} 应有可展示的效果标签`);
  }
});

test('强化数值按配置表替换：刀9 / 重劈13 / 铁壁15 / 大力36 / 应急45 / 血盾8', () => {
  const dmg = (c: CardDef): number => {
    const e = (c.effects ?? []).find((x) => x.kind === 'damage');
    return e && e.kind === 'damage' ? e.amount : -1;
  };
  const block = (c: CardDef): number => {
    const e = (c.effects ?? []).find((x) => x.kind === 'block');
    return e && e.kind === 'block' ? e.amount : -1;
  };
  assert.equal(dmg(upgradeCard(makeCard(CARD_BY_ID['S1']))), 9);
  assert.equal(dmg(upgradeCard(makeCard(CARD_BY_ID['S7']))), 13);
  assert.equal(block(upgradeCard(makeCard(CARD_BY_ID['R09']))), 15);
  assert.equal(dmg(upgradeCard(makeCard(CARD_BY_ID['X08']))), 36);
  assert.equal(block(upgradeCard(makeCard(CARD_BY_ID['X07']))), 45);
  const guard = (makeCard(CARD_BY_ID['X01']).effects ?? [])[0];
  assert.equal(guard.kind, 'guardPerTurn');
  assert.equal(guard.kind === 'guardPerTurn' ? guard.block : -1, 5);
  const upgraded = (upgradeCard(makeCard(CARD_BY_ID['X01'])).effects ?? [])[0];
  assert.equal(upgraded.kind === 'guardPerTurn' ? upgraded.block : -1, 8);
  assert.equal(upgradeCard(upgradeCard(makeCard(CARD_BY_ID['S1']))).upgraded, true, '重复强化幂等');
});

test('多段伤害：3×3 对 6 甲合计只掉 3 血', () => {
  const e = enemy(30);
  const card = makeCard(CARD_BY_ID['R05']);
  const b = new Battle({ enemies: [{ ...e, armor: 6 }], deck: [card], seed: 2 });
  play(b, card);
  assert.equal(b.state.enemies[0].armor, 0);
  assert.equal(b.state.enemies[0].hp, 27);
});

test('重伤：重劈 9 伤 + 重伤2，后续刀 6 打出 9 点', () => {
  const e = enemy(30);
  const b = new Battle({ enemies: [e], deck: [makeCard(CARD_BY_ID['S7']), makeCard(CARD_BY_ID['S1'])], seed: 3 });
  play(b, makeCard(CARD_BY_ID['S7']));
  assert.equal(b.state.enemies[0].hp, 21);
  assert.equal(b.state.enemies[0].wound, 2);
  play(b, makeCard(CARD_BY_ID['S1']));
  assert.equal(b.state.enemies[0].hp, 12);
});

test('AOE：扫击对所有敌人各 6 点', () => {
  const b = new Battle({ enemies: LAB_ENEMIES, deck: [makeCard(CARD_BY_ID['X02'])], seed: 4 });
  play(b, makeCard(CARD_BY_ID['X02']));
  assert.deepEqual(b.state.enemies.map((e) => e.hp), [294, 294, 294]);
});

test('双刃：先打双刃，下一张刀结算两次（6×2）', () => {
  const b = new Battle({ enemies: [enemy(30)], deck: [makeCard(CARD_BY_ID['R11']), makeCard(CARD_BY_ID['S1'])], playerHp: 100, seed: 5 });
  play(b, makeCard(CARD_BY_ID['R11']));
  assert.equal(b.state.player.doubleNextAttack, true);
  play(b, makeCard(CARD_BY_ID['S1']));
  assert.equal(b.state.enemies[0].hp, 18);
  assert.equal(b.state.player.doubleNextAttack, false, '双刃只作用于下一张攻击牌');
});

test('借还：下回合能量 3+2=5', () => {
  const b = new Battle({ enemies: [enemy()], deck: [makeCard(CARD_BY_ID['X03'])], playerHp: 100, seed: 6 });
  play(b, makeCard(CARD_BY_ID['X03']));
  b.endTurn();
  assert.equal(b.state.player.energy, 5);
});

test('稳住：下回合首张牌费用 -1，只减免第一张', () => {
  const b = new Battle({ enemies: [enemy()], deck: [makeCard(CARD_BY_ID['R12']), makeCard(CARD_BY_ID['S1'])], playerHp: 100, seed: 7 });
  play(b, makeCard(CARD_BY_ID['R12']));
  b.endTurn();
  const knife = makeCard(CARD_BY_ID['S1']);
  assert.equal(b.costOf(knife), 0, '刀原费 1，减免 1 后为 0');
  b.state.hand = [knife];
  b.state.player.energy = 3;
  b.selectCard(0);
  b.selectZone(0);
  b.selectZone(0);
  assert.equal(b.state.player.energy, 3, '减免后不消耗能量');
  assert.equal(b.state.player.firstCardDiscount, 0, '减免已被首张牌消耗');
});

test('血盾：每回合开始 +5 甲、失去 2 生命', () => {
  const b = new Battle({ enemies: [enemy()], deck: [makeCard(CARD_BY_ID['X01'])], playerHp: 100, seed: 8 });
  play(b, makeCard(CARD_BY_ID['X01']));
  b.endTurn();
  assert.equal(b.state.player.armor, 5);
  assert.equal(b.state.player.hp, 98);
});

test('反甲：敌人攻击 8，玩家掉 8，敌人反伤 4', () => {
  const atk = enemy(300, [{ kind: 'attack', damage: 8 }]);
  const b = new Battle({ enemies: [atk], deck: [makeCard(CARD_BY_ID['R02'])], playerHp: 100, seed: 9 });
  play(b, makeCard(CARD_BY_ID['R02']));
  b.endTurn();
  assert.equal(b.state.player.hp, 92);
  assert.equal(b.state.enemies[0].hp, 296);
});

test('破晓：第 1 回合造成 3 点，回合数×3', () => {
  const b = new Battle({ enemies: [enemy(300)], deck: [makeCard(CARD_BY_ID['X06'])], playerHp: 100, seed: 10 });
  play(b, makeCard(CARD_BY_ID['X06']));
  assert.equal(b.state.enemies[0].hp, 297);
});

test('狂血：出牌后每次失去生命 +1 力量', () => {
  const b = new Battle({ enemies: [enemy(300, [{ kind: 'attack', damage: 8 }])], deck: [makeCard(CARD_BY_ID['X10']), makeCard(CARD_BY_ID['R08'])], playerHp: 100, seed: 11 });
  play(b, makeCard(CARD_BY_ID['X10']));
  assert.equal(b.state.player.bloodrage, true);
  play(b, makeCard(CARD_BY_ID['R08']));
  assert.equal(b.state.player.strength, 1, '焦躁自损 2 触发 1 次力量');
  b.endTurn();
  assert.equal(b.state.player.strength, 2, '敌人攻击再损失 1 次生命，再 +1');
});

test('借力：敌方意图为攻击时 +2 力量，防御时不触发', () => {
  const atk = new Battle({ enemies: [enemy(300, [{ kind: 'attack', damage: 8 }])], deck: [makeCard(CARD_BY_ID['R14'])], playerHp: 100, seed: 12 });
  play(atk, makeCard(CARD_BY_ID['R14']));
  assert.equal(atk.state.player.strength, 2);
  const def = new Battle({ enemies: [enemy(300, [{ kind: 'defend', block: 0 }])], deck: [makeCard(CARD_BY_ID['R14'])], playerHp: 100, seed: 13 });
  play(def, makeCard(CARD_BY_ID['R14']));
  assert.equal(def.state.player.strength, 0);
});

test('回响：全体击晕，敌人下回合跳过行动', () => {
  const atk = enemy(300, [{ kind: 'attack', damage: 8 }]);
  const b = new Battle({ enemies: [atk], deck: [makeCard(CARD_BY_ID['X05'])], playerHp: 100, seed: 14 });
  play(b, makeCard(CARD_BY_ID['X05']));
  assert.equal(b.state.enemies[0].stun, 1);
  b.endTurn();
  assert.equal(b.state.player.hp, 100, '被击晕的敌人不应造成伤害');
});

test('旧字段卡继续可用：damage/block/statuses 自动转效果指令', () => {
  const legacy: CardDef = { id: 'legacy', name: '旧刀', type: 'attack', cost: 1, target: 'enemy', damage: 6, statuses: [{ kind: 'wound', amount: 1, to: 'enemy' }] };
  const eff = effectsOf(legacy);
  assert.equal(eff.length, 2);
  const state = { player: { strength: 0, armor: 0, hp: 20, maxHp: 20, wound: 0, hpLossCount: 0, bloodrage: false }, enemies: [] } as unknown as BattleState;
  let hits = 0;
  resolveEffects(eff, { state, target: null, hit: () => { hits += 1; }, draw: () => {}, discard: () => {}, log: () => {} });
  assert.equal(hits, 0, '无目标时伤害不结算');
});
