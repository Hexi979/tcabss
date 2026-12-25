/** T24 验收：12 种敌人的血量/护甲/意图循环、多敌同屏、蓄力/击晕/复合意图。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Battle } from '../assets/scripts/domain/battle/battle';
import { ENEMY_COUNT, ENEMY_POOL, makeEnemies } from '../assets/scripts/domain/battle/enemies';
import { intentText } from '../assets/scripts/domain/battle/cards';
import { buildRoute } from '../assets/scripts/domain/run/route';

const battleOf = (ids: string[], playerHp = 200) =>
  new Battle({ enemies: makeEnemies(ids), deck: [], playerHp });

test('敌人表：12 种、血量/初始护甲与配置表一致', () => {
  assert.equal(ENEMY_COUNT, 12);
  const expect: Record<string, [number, number]> = {
    rust_deserter: [30, 0],
    scavenger: [18, 0],
    chain_hound: [34, 0],
    stone_dealer: [16, 0],
    blacksmith: [45, 5],
    bomber: [40, 0],
    warden: [66, 0],
    boulder: [120, 0],
    iron_face: [36, 12],
    wisp: [22, 0],
    night_watch: [45, 0],
    abyss_body: [100, 0],
  };
  for (const [id, [hp, armor]] of Object.entries(expect)) {
    const def = ENEMY_POOL[id];
    assert.ok(def, `缺少敌人 ${id}`);
    assert.equal(def.maxHp, hp, `${def.name} 血量`);
    assert.equal(def.armor ?? 0, armor, `${def.name} 初始护甲`);
    assert.ok(def.intents.length >= 1);
  }
});

test('节点接入：固定节点与 B 组/精英变体按 seed 选取，同屏不超过 3', () => {
  const r0 = buildRoute('shop-first', 0);
  assert.equal(r0[1].enemies[0].name, '锈刀逃兵');
  assert.equal(r0[2].enemies.length, 2);
  assert.deepEqual(r0[2].enemies.map((e) => e.name), ['拾荒者1', '拾荒者2']);
  assert.equal(r0[3].enemies[0].name, '锁链犬');
  assert.equal(r0[6].enemies.length, 3);
  assert.equal(r0[6].enemies[0].name, '石头贩子1');
  assert.equal(r0[8].enemies[0].name, '看守长');
  assert.equal(r0[9].enemies.length, 3);
  assert.equal(r0[10].enemies[0].name, '巡夜人');
  assert.equal(r0[12].enemies[0].name, '深渊本体');
  assert.equal(r0[12].enemies[0].maxHp, 100);

  assert.equal(buildRoute('shop-first', 1)[6].enemies[0].name, '打铁匠');
  assert.equal(buildRoute('shop-first', 2)[6].enemies[0].name, '爆者');
  assert.equal(buildRoute('shop-first', 1)[8].enemies[0].name, '大石头');
  assert.equal(buildRoute('shop-first', 2)[8].enemies[0].name, '铁面');
  for (const seed of [0, 1, 2, 3]) {
    for (const n of buildRoute('shop-first', seed)) assert.ok(n.enemies.length <= 3);
  }
});

test('锁链犬第三意图：不给伤害，给玩家重伤 +1', () => {
  const b = battleOf(['chain_hound']);
  b.endTurn();
  assert.equal(b.state.player.hp, 195);
  b.endTurn();
  assert.equal(b.state.player.hp, 189);
  assert.equal(b.state.player.wound, 0);
  b.endTurn();
  assert.equal(b.state.player.hp, 189);
  assert.equal(b.state.player.wound, 1);
});

test('看守长：击晕扣下回合 1 能量，自身按表获得击晕 1 并跳过下一次行动', () => {
  const b = battleOf(['warden']);
  b.endTurn();
  assert.equal(b.state.player.energy, 2, '击晕后下回合能量 3-1');
  assert.equal(b.enemies[0].stun, 1);
  assert.equal(b.enemies[0].intentIndex, 1);
  b.endTurn();
  assert.equal(b.enemies[0].stun, 0);
  assert.equal(b.enemies[0].intentIndex, 1, '被击晕跳过行动，意图不前进');
  assert.equal(b.state.player.energy, 3);
  b.endTurn();
  assert.equal(b.enemies[0].intentIndex, 2);
  assert.equal(b.state.player.hp, 200 - 12);
});

test('铁面：第三意图一回合结算 攻击12 + 防御12 + 攻击12', () => {
  const b = battleOf(['iron_face'], 100);
  assert.equal(b.enemies[0].armor, 12);
  b.endTurn();
  assert.equal(b.state.player.hp, 94);
  assert.equal(b.enemies[0].armor, 6);
  b.endTurn();
  assert.equal(b.state.player.hp, 84);
  b.endTurn();
  assert.equal(b.state.player.hp, 60, '第三意图合计 24 伤害');
  assert.equal(b.enemies[0].armor, 12);
  assert.equal(intentText(ENEMY_POOL.iron_face, 2), '攻击 12 + 防御 12 + 攻击 12');
});

test('大石头：3×4 四段独立扣甲；血量低于 20 后攻击翻倍', () => {
  const b = battleOf(['boulder'], 100);
  b.endTurn();
  assert.equal(b.state.player.hp, 88, '3×4 合计 12');
  b.enemies[0].hp = 10;
  b.enemies[0].intentIndex = 1;
  b.endTurn();
  assert.equal(b.state.player.hp, 82, '低血攻击 3 → 6');
});

test('巡夜人：第 4 回合蓄力不攻击，下回合攻击 9×2', () => {
  const b = battleOf(['night_watch'], 200);
  for (let i = 0; i < 4; i += 1) b.endTurn();
  assert.equal(b.state.player.hp, 173, '前三回合各 9，第四回合蓄力 0');
  assert.equal(b.enemies[0].charge, 1);
  b.endTurn();
  assert.equal(b.state.player.hp, 155, '蓄力后 18');
  assert.equal(b.enemies[0].charge, 0);
});

test('深渊本体：每轮力量 +1；半血后攻击附带玩家重伤 1', () => {
  const b = battleOf(['abyss_body'], 200);
  b.endTurn();
  b.endTurn();
  b.endTurn();
  assert.equal(b.enemies[0].strength, 1);
  assert.equal(b.state.player.hp, 164);
  b.enemies[0].hp = 40;
  b.enemies[0].intentIndex = 0;
  b.endTurn();
  assert.equal(b.state.player.hp, 153, '10 + 力量 1');
  assert.equal(b.state.player.wound, 1);
});

test('打铁匠：初始 5 甲，每回合攻击 8 后固定 5 甲', () => {
  const b = battleOf(['blacksmith'], 200);
  assert.equal(b.enemies[0].armor, 5);
  b.endTurn();
  assert.equal(b.state.player.hp, 192);
  assert.equal(b.enemies[0].armor, 5);
  b.endTurn();
  assert.equal(b.enemies[0].armor, 5);
});

test('多敌同屏：三只磷火各自独立行动、各自独立血量与意图', () => {
  const b = battleOf(['wisp', 'wisp', 'wisp'], 200);
  assert.equal(b.enemies.length, 3);
  assert.deepEqual(b.enemies.map((e) => e.def.name), ['磷火1', '磷火2', '磷火3']);
  b.endTurn();
  assert.equal(b.state.player.hp, 182, '三只各 6');
  for (const e of b.enemies) assert.equal(e.hp, 22);
  b.enemies[1].hp = 0;
  b.enemies[1].alive = false;
  b.endTurn();
  assert.equal(b.state.player.hp, 164, '第二意图 3×3，两只合计 18');
});

test('12 种敌人意图文案均可渲染，复合/多段/重伤不丢段数', () => {
  assert.equal(intentText(ENEMY_POOL.wisp, 1), '攻击 3×3');
  assert.equal(intentText(ENEMY_POOL.chain_hound, 2), '重伤 1');
  assert.equal(intentText(ENEMY_POOL.night_watch, 3), '蓄力');
  assert.equal(intentText(ENEMY_POOL.boulder, 0), '攻击 3×4');
  for (const id of Object.keys(ENEMY_POOL)) {
    for (let i = 0; i < ENEMY_POOL[id].intents.length; i += 1) {
      assert.ok(intentText(ENEMY_POOL[id], i).length > 0);
    }
  }
});
