/** T21 验收：抽牌、两段式点按、三锁定区、意图、护甲、胜负与防卡死。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Battle } from '../assets/scripts/domain/battle/battle';
import { DEMO_ENEMIES, STARTER_DECK } from '../assets/scripts/domain/battle/cards';
import { applyDamage, rawDamage } from '../assets/scripts/domain/battle/damage';
import type { CardDef, EnemyDef } from '../assets/scripts/domain/battle/types';

const ATTACK: CardDef = { id: 't-atk', name: '刀', type: 'attack', cost: 1, target: 'enemy', damage: 6 };
const GUARD: CardDef = { id: 't-def', name: '盾', type: 'skill', cost: 1, target: 'self', block: 6 };

function oneEnemy(hp = 30, intents: EnemyDef['intents'] = [{ kind: 'attack', damage: 8 }]): EnemyDef {
  return { id: 'e1', name: '测试敌', maxHp: hp, intents };
}

function fresh(opts: Partial<ConstructorParameters<typeof Battle>[0]> = {}): Battle {
  return new Battle({ enemies: [oneEnemy()], deck: [ATTACK, ATTACK, GUARD, GUARD, ATTACK], ...opts });
}

test('开局：抽 5 张、能量 3、三名敌人在场', () => {
  const b = new Battle({ enemies: DEMO_ENEMIES, deck: STARTER_DECK, seed: 7 });
  assert.equal(b.state.hand.length, 5);
  assert.equal(b.state.player.energy, 3);
  assert.equal(b.state.phase, 'player');
  assert.equal(b.state.enemies.length, 3);
  assert.ok(b.state.hand.every((c) => STARTER_DECK.some((d) => d.id === c.id)));
});

test('两段式点按：选牌 → 选区高亮 → 再点同区释放', () => {
  const b = fresh();
  const idx = b.state.hand.findIndex((c) => c.target === 'enemy');
  assert.ok(idx >= 0);

  assert.equal(b.selectCard(idx).ok, true);
  assert.equal(b.state.selection.mode, 'card');

  assert.equal(b.selectZone(0).ok, true);
  assert.equal(b.state.selection.mode, 'armed');
  assert.equal(b.state.selection.zone, 0);

  const before = b.state.enemies[0].hp;
  assert.equal(b.selectZone(0).ok, true);
  assert.equal(b.state.enemies[0].hp, before - 6);
  assert.equal(b.state.player.energy, 2);
  assert.equal(b.state.selection.mode, 'idle');
  assert.equal(b.state.hand.length, 4);
  assert.equal(b.state.played.length, 1);
});

test('未选牌时点锁定区不生效；选中攻击牌后点空区也不生效', () => {
  const b = fresh({ enemies: [oneEnemy(), { ...oneEnemy(), id: 'dead', maxHp: 1 }] });
  assert.equal(b.selectZone(0).ok, false);
  b.state.enemies[1].alive = false;
  b.state.enemies[1].hp = 0;

  const idx = b.state.hand.findIndex((c) => c.target === 'enemy');
  b.selectCard(idx);
  const res = b.selectZone(1);
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /没有敌人/);
  assert.equal(b.state.selection.mode, 'card', '空区不应释放，牌仍保持选中');
});

test('无目标技能：同一张牌连点两次释放，护甲 +6', () => {
  const b = fresh();
  const idx = b.state.hand.findIndex((c) => c.target === 'self');
  b.selectCard(idx);
  assert.equal(b.state.selection.mode, 'card');
  assert.equal(b.selectCard(idx).ok, true);
  assert.equal(b.state.player.armor, 6);
  assert.equal(b.state.player.energy, 2);
});

test('能量不足：拒绝出牌且不消耗手牌，选择状态回到 idle', () => {
  const b = fresh();
  b.state.player.energy = 0;
  const idx = b.state.hand.findIndex((c) => c.target === 'enemy');
  b.selectCard(idx);
  b.selectZone(0);
  const res = b.selectZone(0);
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /能量不足/);
  assert.equal(b.state.hand.length, 5);
  assert.equal(b.state.selection.mode, 'idle');
});

test('护甲：先扣甲再扣血，剩余伤害才进血量', () => {
  const b = fresh();
  b.state.player.armor = 6;
  b.state.player.hp = 50;
  const res = applyDamage(50, 6, { base: 8 });
  assert.equal(res.absorbed, 6);
  assert.equal(res.hpLost, 2);
  assert.equal(res.hpLeft, 48);
});

test('玩家护甲在敌方回合扛完、下回合开始清零', () => {
  const b = fresh();
  b.state.player.armor = 10;
  b.state.player.hp = 50;
  b.endTurn();
  assert.equal(b.state.player.hp, 50, '8 伤害被 10 甲全部吸收');
});

test('意图循环：攻击 8 → 防御 5 → 回到攻击 8', () => {
  const b = fresh({ enemies: [oneEnemy(30, [{ kind: 'attack', damage: 8 }, { kind: 'defend', block: 5 }])] });
  b.state.player.armor = 10;
  b.state.player.hp = 60;
  b.endTurn();
  assert.equal(b.state.player.hp, 60, '第一回合攻击 8 被 10 甲吸收');
  assert.equal(b.state.enemies[0].armor, 0);
  assert.equal(b.state.player.armor, 0, '新回合护甲清零');
  // 第二轮：防御 5，玩家不掉血
  b.endTurn();
  assert.equal(b.state.enemies[0].armor, 5);
  assert.equal(b.state.player.hp, 60);
  // 第三轮：攻击 8，先吃 0 甲 → 掉 8
  b.endTurn();
  assert.equal(b.state.player.hp, 52);
});

test('多段伤害：每段独立扣护甲', () => {
  const res = applyDamage(20, 6, { base: 3, hits: 3 });
  assert.equal(res.absorbed, 6);
  assert.equal(res.hpLost, 3);
  assert.equal(res.hpLeft, 17);
});

test('伤害公式：基础+力量 → ×重伤 → 扣甲 → 扣血', () => {
  assert.equal(rawDamage({ base: 6, strength: 2, targetWound: 2 }), 12);
  const res = applyDamage(30, 4, { base: 6, strength: 2, targetWound: 2 });
  assert.equal(res.perHit, 12);
  assert.equal(res.absorbed, 4);
  assert.equal(res.hpLost, 8);
});

test('胜利：最后一个敌人倒下立刻进入 victory，不再接受出牌', () => {
  const b = new Battle({ enemies: [oneEnemy(6)], deck: [ATTACK] });
  const idx = b.state.hand.findIndex((c) => c.target === 'enemy');
  b.selectCard(idx);
  b.selectZone(0);
  b.selectZone(0);
  assert.equal(b.state.phase, 'victory');
  assert.equal(b.state.endReason, 'victory');
  assert.equal(b.selectCard(0).ok, false);
});

test('失败：玩家血量归零进入 defeat', () => {
  const b = fresh({ playerHp: 3 });
  b.state.player.armor = 0;
  b.endTurn();
  assert.equal(b.state.phase, 'defeat');
  assert.equal(b.state.endReason, 'hp');
});

test('防死循环：回合超过 99 熔断判失败', () => {
  const b = new Battle({ enemies: [oneEnemy(30, [{ kind: 'defend', block: 0 }])], deck: [] });
  for (let i = 0; i < 99; i += 1) {
    assert.equal(b.state.phase, 'player');
    b.endTurn();
  }
  assert.equal(b.state.phase, 'defeat');
  assert.equal(b.state.endReason, 'fuse');
  assert.equal(b.state.turn, 100);
});

test('整场可打完：自动出牌 200 个种子全部收敛，无异常', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const b = new Battle({ enemies: DEMO_ENEMIES, deck: STARTER_DECK, seed });
    let guard = 0;
    while (b.state.phase === 'player' && guard < 120) {
      guard += 1;
      // 简单 AI：先打攻击牌到第一个活敌，没攻击牌就打技能，能量不够就结束回合
      let played = false;
      for (let i = 0; i < b.state.hand.length; i += 1) {
        const card = b.state.hand[i];
        if (card.cost > b.state.player.energy) continue;
        if (card.target === 'enemy') {
          const zone = b.state.enemies.findIndex((e) => e.alive);
          if (zone < 0) break;
          b.selectCard(i);
          b.selectZone(zone);
          const res = b.selectZone(zone);
          assert.equal(res.ok, true);
          played = true;
        } else {
          b.selectCard(i);
          b.selectCard(i);
          played = true;
        }
        break;
      }
      if (!played || b.state.player.energy <= 0) b.endTurn();
      if (b.state.turn > 99) break;
    }
    assert.ok(b.state.phase === 'victory' || b.state.phase === 'defeat', `种子 ${seed} 没有收尾`);
  }
});
test('敌人护甲进入敌人阶段清零，不会无限叠加', () => {
  const enemy: EnemyDef = { id: 'e2', name: '叠甲敌', maxHp: 99, intents: [{ kind: 'attack', damage: 2 }, { kind: 'defend', block: 5 }] };
  const b = new Battle({ enemies: [enemy], deck: STARTER_DECK, seed: 3 });
  // 第 1 回合敌人攻击，第 2 回合防御得 5 甲（玩家回合可见），第 3 回合开头清零后攻击
  b.endTurn();
  b.endTurn();
  assert.equal(b.state.enemies[0].armor, 5, '防御后玩家回合应看到 5 甲');
  b.endTurn();
  assert.equal(b.state.enemies[0].armor, 0, '进入敌人阶段应清零');
});
test('起始状态修饰：血量、起始力量、起始护甲可注入', () => {
  const b = new Battle({ enemies: [oneEnemy(30)], deck: STARTER_DECK, playerHp: 55, startStrength: 1, startArmor: 4, seed: 5 });
  assert.equal(b.state.player.hp, 55);
  assert.equal(b.state.player.maxHp, 55);
  assert.equal(b.state.player.strength, 1);
  assert.equal(b.state.player.armor, 4);
});