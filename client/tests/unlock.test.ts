/** T30 验收：通关次数逐批解锁特殊卡；未解锁特殊卡不进商店 / 奖励池；坏存档安全归一。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  availablePoolIds,
  battleRewardPoolIds,
  createUnlockProgress,
  normalizeUnlockProgress,
  recordUnlockClear,
  SPECIAL_PER_CLEAR,
  SPECIAL_PREFIX,
  TOTAL_UNLOCK_CLEARS,
  unlockedSpecialCount,
  unlockedSpecialIds,
  unlockSummary,
} from '../assets/scripts/domain/run/unlock';
import { rollShopOffers } from '../assets/scripts/domain/run/shop';

const STARTER = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'];
const REGULAR = Array.from({ length: 14 }, (_, i) => `R${String(i + 1).padStart(2, '0')}`);
const SPECIAL = Array.from({ length: 10 }, (_, i) => `${SPECIAL_PREFIX}${String(i + 1).padStart(2, '0')}`);
const ALL = [...STARTER, ...REGULAR, ...SPECIAL];

test('开局 0 通关：可见 22 张（8 起始 + 14 常规），无特殊卡进池', () => {
  const p = createUnlockProgress();
  assert.equal(p.clears, 0);
  assert.equal(unlockedSpecialCount(p, SPECIAL.length), 0);
  const pool = availablePoolIds(p, ALL, STARTER, REGULAR);
  assert.deepEqual(pool, [...STARTER, ...REGULAR]);
  assert.equal(pool.length, 22);
  assert.ok(pool.every((id) => !id.startsWith(SPECIAL_PREFIX)));
});

test('逐次通关：每 1 次解锁 2 张，5 次解锁全部 10 张', () => {
  let p = createUnlockProgress();
  const expected = [0, 2, 4, 6, 8, 10];
  for (let clears = 0; clears <= TOTAL_UNLOCK_CLEARS; clears += 1) {
    assert.equal(unlockedSpecialCount(p, SPECIAL.length), expected[clears], `clears=${clears}`);
    p = recordUnlockClear(p);
  }
  // 封顶：超过 5 次不再解锁，clears 不再增长
  const after = recordUnlockClear(p);
  assert.equal(after.clears, TOTAL_UNLOCK_CLEARS);
  assert.equal(unlockedSpecialCount(after, SPECIAL.length), 10);
});

test('解锁顺序稳定：按特殊卡列表前 n 张解锁，不跳号、不乱序', () => {
  let p = createUnlockProgress();
  p = recordUnlockClear(p); // 1 次 → 2 张
  assert.deepEqual(unlockedSpecialIds(p, SPECIAL), ['X01', 'X02']);
  p = recordUnlockClear(p); // 2 次 → 4 张
  assert.deepEqual(unlockedSpecialIds(p, SPECIAL), ['X01', 'X02', 'X03', 'X04']);
  p = recordUnlockClear(p);
  p = recordUnlockClear(p);
  p = recordUnlockClear(p); // 5 次 → 10 张
  assert.deepEqual(unlockedSpecialIds(p, SPECIAL), SPECIAL);
});

test('可用池只含已解锁特殊卡：第 1 次通关后池内出现 X01/X02，其余 X 不进池', () => {
  let p = createUnlockProgress();
  p = recordUnlockClear(p);
  const pool = availablePoolIds(p, ALL, STARTER, REGULAR);
  for (const id of SPECIAL) {
    if (id === 'X01' || id === 'X02') assert.ok(pool.includes(id), `${id} 应进池`);
    else assert.ok(!pool.includes(id), `${id} 未解锁不应进池`);
  }
  assert.equal(pool.length, 24);
});

test('坏存档安全归一：null / 负数 / 超限 / 非数字都夹到合法区间', () => {
  assert.deepEqual(normalizeUnlockProgress(null), createUnlockProgress());
  assert.deepEqual(normalizeUnlockProgress(undefined), createUnlockProgress());
  assert.equal(normalizeUnlockProgress({ clears: -3 }).clears, 0);
  assert.equal(normalizeUnlockProgress({ clears: 99 }).clears, TOTAL_UNLOCK_CLEARS);
  assert.equal(normalizeUnlockProgress({ clears: 'abc' }).clears, 0);
  assert.equal(normalizeUnlockProgress({ clears: 3.6 }).clears, 4);
});

test('重复记录不改变已封顶进度；解锁文案与计数一致', () => {
  let p = normalizeUnlockProgress({ clears: TOTAL_UNLOCK_CLEARS });
  p = recordUnlockClear(p);
  assert.equal(p.clears, TOTAL_UNLOCK_CLEARS);
  assert.match(unlockSummary(p, SPECIAL.length), /特殊卡已解锁 10\/10/);
  const zero = createUnlockProgress();
  assert.match(unlockSummary(zero, SPECIAL.length), /特殊卡已解锁 0\/10/);
});

test('特殊卡总数与每批数量一致：10 张 / 每次 2 张 / 共 5 次封顶', () => {
  assert.equal(SPECIAL.length, TOTAL_UNLOCK_CLEARS * SPECIAL_PER_CLEAR);
});

test('战斗奖励池剔除初始卡组 8 张：0 通关只剩余 14 张常规卡，商店池仍含起始 8 张', () => {
  const zero = createUnlockProgress();
  const reward = battleRewardPoolIds(zero, ALL, STARTER, REGULAR);
  assert.deepEqual(reward, REGULAR);
  assert.equal(reward.length, 14);
  assert.ok(reward.every((id) => !STARTER.includes(id)));
  // 商店 / 其它入口走 availablePoolIds，保持 22 张不变
  assert.equal(availablePoolIds(zero, ALL, STARTER, REGULAR).length, 22);
});

test('战斗奖励池随通关解锁特殊卡：第 1 次通关补入 X01/X02，仍无起始 8 张', () => {
  const one = recordUnlockClear(createUnlockProgress());
  const reward = battleRewardPoolIds(one, ALL, STARTER, REGULAR);
  assert.equal(reward.length, 16);
  assert.ok(reward.includes('X01') && reward.includes('X02'));
  assert.ok(!reward.includes('X03'));
  assert.ok(reward.every((id) => !STARTER.includes(id)));
});

test('二选一实际抽卡：扫描 200 个种子均不出现初始卡组 S1–S8', () => {
  const reward = battleRewardPoolIds(recordUnlockClear(createUnlockProgress()), ALL, STARTER, REGULAR);
  for (let seed = 0; seed < 200; seed += 1) {
    const picks = rollShopOffers(seed, reward, 2, 1);
    assert.equal(picks.length, 2);
    for (const p of picks) assert.ok(!STARTER.includes(p.spec.id), `seed=${seed} 抽到起始卡 ${p.spec.id}`);
  }
});
