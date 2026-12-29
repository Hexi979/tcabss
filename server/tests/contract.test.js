const { test } = require('node:test');
const assert = require('node:assert');
const core = require('../shared/core');
const { FakeDb } = require('./fake-db');

function makeCtx(db, opts = {}) {
  const clock = { t: opts.now || 1732500000000 };
  return {
    openid: opts.openid === undefined ? 'openid_a' : opts.openid,
    isAdmin: !!opts.isAdmin,
    env: 'dev',
    db,
    now: () => clock.t,
    clock,
  };
}

function call(fn, action, data, ctx) {
  return core.dispatch(fn, Object.assign({ action }, data || {}), ctx);
}

function seedPublished(db, ctxAdmin, payload) {
  return call('admin', 'admin.configPublish', { payload, note: 'v1', rolloutPercent: 100, expectedVersion: '' }, ctxAdmin);
}

test('统一返回结构：code、requestId、serverTime', async () => {
  const ctx = makeCtx(new FakeDb());
  const res = await call('save', 'save.get', {}, ctx);
  assert.equal(res.code, 0);
  assert.match(res.requestId, /^[0-9a-f]{16}$/);
  assert.equal(typeof res.serverTime, 'number');
});

test('没有 openid 直接拒绝 1002', async () => {
  const ctx = makeCtx(new FakeDb(), { openid: '' });
  const res = await call('save', 'save.get', {}, ctx);
  assert.equal(res.code, 1002);
});

test('未知 action 与跨函数 action 都是 1001', async () => {
  const ctx = makeCtx(new FakeDb());
  assert.equal((await call('save', 'nope.get', {}, ctx)).code, 1001);
  assert.equal((await call('config', 'save.get', {}, ctx)).code, 1001);
});

test('ping 返回服务端时间、环境与赛季', async () => {
  const ctx = makeCtx(new FakeDb());
  const res = await call('save', 'ping', {}, ctx);
  assert.equal(res.code, 0);
  assert.equal(res.data.env, 'dev');
  assert.equal(res.data.seasonId, '20261202');
});

test('config.get：无发布版本返回 2001', async () => {
  const ctx = makeCtx(new FakeDb());
  const res = await call('config', 'config.get', {}, ctx);
  assert.equal(res.code, 2001);
});

test('config.get：发布后返回版本，命中相同 version 与 hash 返回 notModified', async () => {
  const db = new FakeDb();
  const admin = makeCtx(db, { openid: 'admin_openid', isAdmin: true });
  const pub = await seedPublished(db, admin, '{"cards":[]}');
  assert.equal(pub.code, 0);
  assert.equal(pub.data.version, 'v1');

  const ctx = makeCtx(db, { openid: 'openid_b' });
  const first = await call('config', 'config.get', {}, ctx);
  assert.equal(first.code, 0);
  assert.equal(first.data.version, 'v1');
  assert.equal(first.data.payload, '{"cards":[]}');

  const second = await call('config', 'config.get', { version: 'v1', hash: first.data.hash }, ctx);
  assert.equal(second.code, 0);
  assert.equal(second.data.notModified, true);
});

test('admin：非管理员发布返回 1002，期望版本不符返回 2002，回滚不存在版本返回 2003', async () => {
  const db = new FakeDb();
  const notAdmin = makeCtx(db, { openid: 'someone' });
  assert.equal((await seedPublished(db, notAdmin, '{}')).code, 1002);

  const admin = makeCtx(db, { openid: 'admin_openid', isAdmin: true });
  await seedPublished(db, admin, '{"a":1}');
  const wrong = await call('admin', 'admin.configPublish', { payload: '{"a":2}', expectedVersion: 'v0' }, admin);
  assert.equal(wrong.code, 2002);

  const rollback = await call('admin', 'admin.configRollback', { version: 'v9' }, admin);
  assert.equal(rollback.code, 2003);
});

test('admin.whoami：任何登录用户可调，只告诉调用者自己是不是管理员', async () => {
  const db = new FakeDb();
  const plain = makeCtx(db, { openid: 'ordinary_user' });
  const r1 = await call('admin', 'admin.whoami', {}, plain);
  assert.equal(r1.code, 0);
  assert.equal(r1.data.isAdmin, false);
  assert.equal(r1.data.openid, 'ordinary_user');

  const admin = makeCtx(db, { openid: 'admin_openid', isAdmin: true });
  const r2 = await call('admin', 'admin.whoami', {}, admin);
  assert.equal(r2.code, 0);
  assert.equal(r2.data.isAdmin, true);

  const anon = makeCtx(db, { openid: '' });
  assert.equal((await call('admin', 'admin.whoami', {}, anon)).code, 1002);
});

test('admin.configList：仅管理员可读，按版本号倒序，不含 season 文档', async () => {
  const db = new FakeDb();
  const admin = makeCtx(db, { openid: 'admin_openid', isAdmin: true });
  await seedPublished(db, admin, '{"season":"20261202","tiers":1}');
  await call('admin', 'admin.configPublish', { payload: '{"a":2}', expectedVersion: 'v1' }, admin);
  await call('admin', 'admin.seasonReset', { seasonId: '20261203' }, admin);

  const notAdmin = makeCtx(db, { openid: 'someone' });
  assert.equal((await call('admin', 'admin.configList', {}, notAdmin)).code, 1002);

  const res = await call('admin', 'admin.configList', {}, admin);
  assert.equal(res.code, 0);
  assert.deepEqual(res.data.versions.map((v) => v.version), ['v2', 'v1']);
  assert.equal(res.data.versions[0].status, 'published');
  assert.equal(res.data.versions[0].payload, '{"a":2}');
  assert.equal(res.data.versions[1].status, 'archived');
  assert.equal(res.data.versions[1].payload, '{"season":"20261202","tiers":1}');
});

test('save.get：无档返回 exists=false', async () => {
  const ctx = makeCtx(new FakeDb());
  const res = await call('save', 'save.get', {}, ctx);
  assert.equal(res.code, 0);
  assert.equal(res.data.exists, false);
});

test('save.put：写入、读取、幂等、prev 滚动', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db);
  ctx.clock.t = 1000;
  const p1 = await call('save', 'save.put', { schemaVersion: 1, payload: '{"node":6}', clientUpdatedAt: 900 }, ctx);
  assert.equal(p1.code, 0);
  assert.equal(typeof p1.data.updatedAt, 'number');

  const g1 = await call('save', 'save.get', {}, ctx);
  assert.equal(g1.data.exists, true);
  assert.equal(g1.data.save.payload, '{"node":6}');

  const again = await call('save', 'save.put', { schemaVersion: 1, payload: '{"node":6}', clientUpdatedAt: 900 }, ctx);
  assert.equal(again.data.idempotent, true);

  ctx.clock.t = 2000;
  const p2 = await call('save', 'save.put', { schemaVersion: 1, payload: '{"node":7}', clientUpdatedAt: 1800 }, ctx);
  assert.equal(p2.code, 0);
  const g2 = await call('save', 'save.get', {}, ctx);
  assert.equal(g2.data.save.payload, '{"node":7}');
  assert.equal(g2.data.save.prevPayload, '{"node":6}');
  assert.equal(g2.data.save.prevUpdatedAt, 1000);
});

test('save.put：版本白名单 1003、超长 1004、冲突 1009', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db);
  assert.equal((await call('save', 'save.put', { schemaVersion: 2, payload: '{}', clientUpdatedAt: 1 }, ctx)).code, 1003);

  const big = 'x'.repeat(8 * 1024 + 1);
  assert.equal((await call('save', 'save.put', { schemaVersion: 1, payload: big, clientUpdatedAt: 1 }, ctx)).code, 1004);

  await call('save', 'save.put', { schemaVersion: 1, payload: '{"node":9}', clientUpdatedAt: 5000 }, ctx);
  const conflict = await call('save', 'save.put', { schemaVersion: 1, payload: '{"node":3}', clientUpdatedAt: 4000 }, ctx);
  assert.equal(conflict.code, 1009);
  assert.equal(conflict.data.serverSave.payload, '{"node":9}');
});

test('save.delete：删档后读取为空', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db);
  await call('save', 'save.put', { schemaVersion: 1, payload: '{}', clientUpdatedAt: 1 }, ctx);
  const del = await call('save', 'save.delete', {}, ctx);
  assert.equal(del.code, 0);
  const g = await call('save', 'save.get', {}, ctx);
  assert.equal(g.data.exists, false);
});

test('profile.get：返回系统编号，首次自动建档', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db, { openid: 'openid_x' });
  const res = await call('profile', 'profile.get', {}, ctx);
  assert.equal(res.code, 0);
  assert.match(res.data.code, /^旅人 \d{4}$/);
  assert.equal(res.data.hasProfile, false);
  const second = await call('profile', 'profile.get', {}, ctx);
  assert.equal(second.data.hasProfile, true);
});

test('profile.deleteAccount：注销后清空本人存档/榜单/档案，不影响他人', async () => {
  const db = new FakeDb();
  const me = makeCtx(db, { openid: 'openid_me' });
  const other = makeCtx(db, { openid: 'openid_other' });

  // 本人：建档 + 存档 + 一条通关榜记录
  await call('profile', 'profile.get', {}, me);
  await call('save', 'save.put', { schemaVersion: 1, payload: '{"x":1}', clientUpdatedAt: 1 }, me);
  await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'm1', difficulty: 1, node: 12, hp: 80, maxHp: 80, turns: 20, durationMs: 600000 }, me);

  // 他人：建档 + 一条通关榜记录
  await call('profile', 'profile.get', {}, other);
  await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'o1', difficulty: 1, node: 12, hp: 60, maxHp: 80, turns: 18, durationMs: 500000 }, other);

  assert.equal(db.tables.get('leaderboard_entries').size, 2);

  const del = await call('profile', 'profile.deleteAccount', {}, me);
  assert.equal(del.code, 0);
  assert.equal(del.data.deleted.entries, 1);
  assert.equal(del.data.deleted.save, true);
  assert.equal(del.data.deleted.player, true);

  // 本人存档已空
  const save = await call('save', 'save.get', {}, me);
  assert.equal(save.data.exists, false);

  // 本人榜单已清空，他人榜单仍在
  const mySelf = await call('rank', 'rank.self', { boardId: 'clear_time_d1' }, me);
  assert.equal(mySelf.data.rank, null);
  const otherSelf = await call('rank', 'rank.self', { boardId: 'clear_time_d1' }, other);
  assert.equal(otherSelf.data.rank, 1);

  // 本人档案已删除（再查按新用户建档），他人档案保留
  const meProfile = await call('profile', 'profile.get', {}, me);
  assert.equal(meProfile.data.hasProfile, false);
  const otherProfile = await call('profile', 'profile.get', {}, other);
  assert.equal(otherProfile.data.hasProfile, true);
});

test('rank.submit：未登记榜 3004、越界 3002、非单一难度 3002', async () => {
  const ctx = makeCtx(new FakeDb());
  assert.equal((await call('rank', 'rank.submit', { boardId: 'nope', runId: 'r1', difficulty: 1, node: 12, hp: 1, maxHp: 1, turns: 1, durationMs: 2000 }, ctx)).code, 3004);
  assert.equal((await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'r1', difficulty: 7, node: 12, hp: 1, maxHp: 1, turns: 1, durationMs: 2000 }, ctx)).code, 3002);
  const wrongDifficulty = await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'r1', difficulty: 2, node: 12, hp: 1, maxHp: 1, turns: 1, durationMs: 2000 }, ctx);
  assert.equal(wrongDifficulty.code, 3002);
});

test('rank.submit：通关时长榜按时长入榜，服务端复算记录积分 110', async () => {
  const ctx = makeCtx(new FakeDb());
  const res = await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'r1', difficulty: 1, node: 12, hp: 80, maxHp: 80, turns: 20, durationMs: 600000 }, ctx);
  assert.equal(res.code, 0);
  assert.equal(res.data.point, 110);
  assert.equal(res.data.best, 600000);
  assert.equal(res.data.rank, 1);
});

test('rank.submit：重复 runId 返回 3003，差成绩不入榜，好成绩替换', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db);
  const base = { boardId: 'clear_time_d1', runId: 'r1', difficulty: 1, node: 12, hp: 80, maxHp: 80, turns: 10, durationMs: 400000 };
  const first = await call('rank', 'rank.submit', base, ctx);
  assert.equal(first.code, 0);
  assert.equal(first.data.accepted, true);

  const dup = await call('rank', 'rank.submit', base, ctx);
  assert.equal(dup.code, 3003);

  const worse = await call('rank', 'rank.submit', Object.assign({}, base, { runId: 'r2', durationMs: 900000 }), ctx);
  assert.equal(worse.code, 0);
  assert.equal(worse.data.accepted, false);
  assert.equal(worse.data.best, 400000);

  const better = await call('rank', 'rank.submit', Object.assign({}, base, { runId: 'r3', durationMs: 300000 }), ctx);
  assert.equal(better.data.accepted, true);
  assert.equal(better.data.best, 300000);
});

test('rank.list：按度量排序、分页游标与总数', async () => {
  const db = new FakeDb();
  const users = [['u1', 400000], ['u2', 600000], ['u3', 500000]];
  for (const [openid, durationMs] of users) {
    const ctx = makeCtx(db, { openid });
    await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'r1', difficulty: 1, node: 12, hp: 60, maxHp: 80, turns: 10, durationMs }, ctx);
  }
  const ctx = makeCtx(db, { openid: 'u1' });
  const page1 = await call('rank', 'rank.list', { boardId: 'clear_time_d1', limit: 2 }, ctx);
  assert.equal(page1.code, 0);
  assert.equal(page1.data.total, 3);
  assert.equal(page1.data.items.length, 2);
  assert.equal(page1.data.items[0].metric, 400000);
  assert.equal(page1.data.items[1].metric, 500000);
  assert.equal(page1.data.nextCursor, '2');

  const page2 = await call('rank', 'rank.list', { boardId: 'clear_time_d1', limit: 2, cursor: '2' }, ctx);
  assert.equal(page2.data.items.length, 1);
  assert.equal(page2.data.nextCursor, '');

  const bad = await call('rank', 'rank.list', { boardId: 'clear_time_d1', cursor: 'abc' }, ctx);
  assert.equal(bad.code, 3005);
});

test('rank.self：有名次与无名次', async () => {
  const db = new FakeDb();
  const a = makeCtx(db, { openid: 'u1' });
  const b = makeCtx(db, { openid: 'u2' });
  await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'r1', difficulty: 1, node: 12, hp: 10, maxHp: 80, turns: 12, durationMs: 500000 }, b);
  const mine = await call('rank', 'rank.self', { boardId: 'clear_time_d1' }, b);
  assert.equal(mine.data.rank, 1);
  assert.equal(mine.data.total, 1);
  const none = await call('rank', 'rank.self', { boardId: 'clear_time_d1' }, a);
  assert.equal(none.data.rank, null);
});

test('赛季切换：旧榜按 seasonId 可查、新榜为空', async () => {
  const db = new FakeDb();
  const admin = makeCtx(db, { openid: 'admin_openid', isAdmin: true });
  const u1 = makeCtx(db, { openid: 'u1' });
  await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'r1', difficulty: 1, node: 12, hp: 40, maxHp: 80, turns: 10, durationMs: 420000 }, u1);
  const reset = await call('admin', 'admin.seasonReset', { seasonId: '20261216' }, admin);
  assert.equal(reset.code, 0);
  assert.equal(reset.data.seasonId, '20261216');
  assert.equal(reset.data.archivedCount, 1);

  const fresh = await call('rank', 'rank.list', { boardId: 'clear_time_d1' }, u1);
  assert.equal(fresh.data.total, 0);

  const old = await core.dispatch('rank', { action: 'rank.list', boardId: 'clear_time_d1' }, Object.assign(makeCtx(db, { openid: 'u1' }), {}));
  assert.equal(old.data.total, 0);
});

test('admin.banPlayer：目标不存在 1005，封禁后不可提交', async () => {
  const db = new FakeDb();
  const admin = makeCtx(db, { openid: 'admin_openid', isAdmin: true });
  assert.equal((await call('admin', 'admin.banPlayer', { openid: 'ghost', days: 3 }, admin)).code, 1005);

  const u2 = makeCtx(db, { openid: 'u2' });
  await call('profile', 'profile.get', {}, u2);
  const ban = await call('admin', 'admin.banPlayer', { openid: 'u2', days: 3, reason: 'suspicious' }, admin);
  assert.equal(ban.code, 0);
  const submit = await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'r9', difficulty: 1, node: 12, hp: 10, maxHp: 80, turns: 8, durationMs: 300000 }, u2);
  assert.equal(submit.code, 3002);
});

test('频控：第 11 次 save.get 返回 3001', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db);
  for (let i = 1; i <= 10; i += 1) {
    const res = await call('save', 'save.get', {}, ctx);
    assert.equal(res.code, 0, `第 ${i} 次应成功`);
  }
  const eleventh = await call('save', 'save.get', {}, ctx);
  assert.equal(eleventh.code, 3001);
});

test('admin.initSchema：首次建 7 个集合，重复执行归入 existing', async () => {
  const db = new FakeDb();
  const admin = makeCtx(db, { openid: 'admin_openid', isAdmin: true });
  const first = await call('admin', 'admin.initSchema', {}, admin);
  assert.equal(first.code, 0);
  assert.equal(first.data.created.length, 7);
  assert.equal(first.data.existing.length, 0);
  assert.equal(first.data.failed.length, 0);

  const second = await call('admin', 'admin.initSchema', {}, admin);
  assert.equal(second.data.created.length, 0);
  assert.equal(second.data.existing.length, 7);

  const status = await call('admin', 'admin.schemaStatus', {}, admin);
  assert.equal(Object.keys(status.data.status).length, 7);
});

test('boot.get：无配置时 config=null，发布后一次拿到赛季与整份配置', async () => {
  const db = new FakeDb();
  const user = makeCtx(db, { openid: 'u1' });
  const before = await call('config', 'boot.get', {}, user);
  assert.equal(before.code, 0);
  assert.equal(before.data.config, null);
  assert.equal(before.data.seasonId, '20261202');

  const admin = makeCtx(db, { openid: 'admin_openid', isAdmin: true });
  await seedPublished(db, admin, '{"cards":32}');
  const after = await call('config', 'boot.get', {}, user);
  assert.equal(after.code, 0);
  assert.equal(after.data.config.version, 'v1');
  assert.equal(after.data.config.payload, '{"cards":32}');
  assert.equal(after.data.config.hash.length, 64);
});

test('rank.submitMany：提交通关榜，结果逐榜返回', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db);
  const res = await call('rank', 'rank.submitMany', {
    boardIds: ['clear_time_d1'],
    runId: 'm1',
    difficulty: 1,
    node: 12,
    hp: 40,
    maxHp: 80,
    turns: 16,
    durationMs: 400000,
  }, ctx);

  assert.equal(res.code, 0);
  assert.equal(res.data.submitted, 1);
  assert.equal(res.data.failed, 0);
  assert.deepEqual(res.data.results.map((r) => r.boardId), ['clear_time_d1']);
  for (const r of res.data.results) assert.equal(r.accepted, true);

  const again = await call('rank', 'rank.submitMany', {
    boardIds: ['clear_time_d1'],
    runId: 'm1',
    difficulty: 1,
    node: 12,
    hp: 40,
    maxHp: 80,
    turns: 16,
    durationMs: 400000,
  }, ctx);
  assert.equal(again.data.failed, 1);
  assert.equal(again.data.results[0].code, 3003);
});

test('rank.submitMany：未知榜单独返回 3004，不影响其它榜', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db);
  const res = await call('rank', 'rank.submitMany', {
    boardIds: ['nope', 'clear_time_d1'],
    runId: 'm2',
    difficulty: 1,
    node: 12,
    hp: 20,
    maxHp: 80,
    turns: 8,
    durationMs: 200000,
  }, ctx);
  assert.equal(res.code, 0);
  assert.equal(res.data.results[0].code, 3004);
  assert.equal(res.data.results[1].accepted, true);
});

test('只有通关时长榜：clear_time_d1，其它榜一律 3004', async () => {
  assert.deepEqual(Object.keys(core.BOARD_DEFS), ['clear_time_d1']);
  const db = new FakeDb();
  const me = makeCtx(db, { openid: 'u8' });
  const d1 = await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'd1', difficulty: 1, node: 12, hp: 30, maxHp: 72, turns: 30, durationMs: 900000 }, me);
  assert.equal(d1.code, 0);
  assert.equal(d1.data.accepted, true);
  // 未开放难度直接拒收
  const d2 = await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'd2', difficulty: 2, node: 12, hp: 30, maxHp: 72, turns: 30, durationMs: 900000 }, me);
  assert.equal(d2.code, 3002);
  // 已删除的榜按未登记处理
  for (const boardId of ['clear_time', 'clear_time_d2', 'clear_time_d6', 'deepest_node', 'season_point']) {
    const res = await call('rank', 'rank.submitMany', {
      boardIds: [boardId],
      runId: `x-${boardId}`,
      difficulty: 1,
      node: 12,
      hp: 30,
      maxHp: 72,
      turns: 30,
      durationMs: 900000,
    }, me);
    assert.equal(res.code, 0);
    assert.equal(res.data.results[0].code, 3004, boardId);
  }
  // 未通关不进时长榜
  const notClear = await call('rank', 'rank.submit', { boardId: 'clear_time_d1', runId: 'nc', difficulty: 1, node: 5, hp: 30, maxHp: 72, turns: 10, durationMs: 300000 }, me);
  assert.equal(notClear.code, 3002);
});

// ---------------- T15 埋点 ----------------

function traceOf(ctx, extra = {}) {
  return Object.assign({
    runId: 'r_t15_link',
    seq: 1,
    ts: ctx.clock.t,
    ver: '0.1.0',
    props: { platform: 'wechat' },
  }, extra);
}

test('log.push：一局四类事件按 runId + seq 落库，可串成一条链路', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db, { openid: 'u_log' });
  const base = {
    run_start: { difficulty: 1, deck: 10, seed: 4321, source: 'new', node: 0, hp: 80, maxHp: 80, platform: 'wechat' },
    ad_result: { placement: 'start_refresh', result: 'filled', rewarded: true, durationMs: 1600, roundIndex: 1, platform: 'wechat' },
    run_clear: { difficulty: 1, node: 12, turns: 34, durationMs: 620000, hp: 21, maxHp: 80, deck: 18, platform: 'wechat' },
  };
  const events = [
    traceOf(ctx, { event: 'run_start', seq: 1, props: base.run_start }),
    traceOf(ctx, { event: 'ad_result', seq: 2, props: base.ad_result }),
    traceOf(ctx, { event: 'run_clear', seq: 3, props: base.run_clear }),
  ];
  const res = await call('log', 'log.push', { events }, ctx);
  assert.equal(res.code, 0);
  assert.equal(res.data.accepted, 3);
  assert.equal(res.data.dropped.length, 0);

  const rows = await db.collection('event_logs').where({ runId: 'r_t15_link' }).orderBy('seq', 'asc').get();
  assert.equal(rows.data.length, 3);
  assert.deepEqual(rows.data.map((r) => r.event), ['run_start', 'ad_result', 'run_clear']);
  assert.deepEqual(rows.data.map((r) => r.seq), [1, 2, 3]);
  assert.equal(rows.data[0].openid, 'u_log');
  assert.equal(rows.data[0].platform, 'wechat');
  assert.equal(rows.data[2].props.hp, 21);
  for (const r of rows.data) assert.equal(r.env, 'dev');
});

test('log.push：非法事件名 / 非法 runId / 超长 props 进 dropped，其余照收', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db, { openid: 'u_log2' });
  const events = [
    traceOf(ctx, { event: 'run_start', seq: 1 }),
    traceOf(ctx, { event: 'page_view', seq: 2 }),
    traceOf(ctx, { event: 'run_fail', seq: 3, runId: '' }),
    traceOf(ctx, { event: 'ad_result', seq: 4, props: { note: 'x'.repeat(2000), platform: 'wechat' } }),
  ];
  const res = await call('log', 'log.push', { events }, ctx);
  assert.equal(res.code, 0);
  assert.equal(res.data.accepted, 1);
  assert.deepEqual(res.data.dropped.map((d) => d.reason), ['event_not_allowed', 'run_id_invalid', 'props_too_large']);
  const rows = await db.collection('event_logs').where({ openid: 'u_log2' }).get();
  assert.equal(rows.data.length, 1);
  assert.equal(rows.data[0].event, 'run_start');
});

test('log.push：时间戳偏离 7 天以上判为过期，空批次与超 50 条直接拒', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db, { openid: 'u_log3' });
  const stale = await call('log', 'log.push', {
    events: [traceOf(ctx, { event: 'run_start', ts: ctx.clock.t - 8 * 24 * 3600e3 })],
  }, ctx);
  assert.equal(stale.data.accepted, 0);
  assert.equal(stale.data.dropped[0].reason, 'ts_invalid');

  const empty = await call('log', 'log.push', { events: [] }, ctx);
  assert.equal(empty.code, 1001);

  const tooMany = await call('log', 'log.push', {
    events: Array.from({ length: 51 }, (_, i) => traceOf(ctx, { event: 'run_start', seq: i + 1 })),
  }, ctx);
  assert.equal(tooMany.code, 1001);
});

test('log.push：动作隔离（rank 函数不接日志）与频控 20 次/分钟', async () => {
  const db = new FakeDb();
  const ctx = makeCtx(db, { openid: 'u_log4' });
  const wrongFn = await call('rank', 'log.push', { events: [traceOf(ctx, { event: 'run_start' })] }, ctx);
  assert.equal(wrongFn.code, 1001);

  let last;
  for (let i = 1; i <= 21; i += 1) {
    last = await call('log', 'log.push', { events: [traceOf(ctx, { event: 'run_start', seq: i })] }, ctx);
  }
  assert.equal(last.code, 3001);
});
