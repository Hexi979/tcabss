import { test } from 'node:test';
import assert from 'node:assert';
import { CloudAdapter } from '../assets/scripts/platform/cloudAdapter';
import { FakeService } from '../assets/scripts/platform/fakeService';
import { CloudConflictError } from '../assets/scripts/platform/types';
import { memoryCacheStore, runFullFlow } from '../assets/scripts/app/flow';
import { RunSession } from '../assets/scripts/app/runSession';
import { RunSaveStore } from '../assets/scripts/app/runSaveStore';
import type { ICloudPort, IStoragePort } from '../assets/scripts/platform/types';

function memoryStorage(): IStoragePort {
  const map = new Map<string, string>();
  return {
    get: (key) => (map.has(key) ? (map.get(key) as string) : null),
    set: (key, value) => { map.set(key, value); },
    remove: (key) => { map.delete(key); },
  };
}

function platformFor(service: FakeService) {
  const cloud = new CloudAdapter(service.transport);
  return {
    mode: 'fake' as const,
    cloud,
    config: cloud,
    rank: cloud,
    boot: () => cloud.boot(),
    ping: () => cloud.ping(),
  };
}

test('CloudAdapter：非 0 code 抛 CloudError，1009 转 CloudConflictError', async () => {
  const service = new FakeService();
  const platform = platformFor(service);
  await platform.cloud.write({ schemaVersion: 1, payload: { node: 3 }, clientUpdatedAt: 1000 });
  await assert.rejects(
    () => platform.cloud.write({ schemaVersion: 1, payload: { node: 1 }, clientUpdatedAt: 900 }),
    (e: any) => e instanceof CloudConflictError && e.code === 1009 && !!e.serverSave,
  );
});

test('完整链路：启动拉配置 → 5 次节点存档 → 通关榜结算', async () => {
  const service = new FakeService();
  const cache = memoryCacheStore();
  const logs: string[] = [];
  const result = await runFullFlow({
    platform: platformFor(service),
    cache,
    runId: 'test-run-1',
    log: (...a: any[]) => logs.push(a.join(' ')),
  });

  assert.equal(result.boot.source, 'remote');
  assert.equal(result.boot.version, 'v1');
  assert.equal(result.boot.seasonId, '20261202');
  assert.equal(result.commits, 5);
  assert.equal(result.conflicts, 0);
  assert.deepEqual(
    result.settlement.map((s) => s.boardId),
    ['clear_time_d1'],
  );
  for (const item of result.settlement) assert.equal(item.result.accepted, true, item.boardId);
  assert.ok(cache.load()?.hash, '配置应写入缓存');
  assert.equal(result.saveQueue.enqueued, 5);
  assert.equal(result.saveQueue.written, 5);
  assert.equal(result.saveQueue.failed, 0);
  assert.ok(logs.some((l) => l.includes('节点 12')));
});

test('第二次启动：命中 notModified，走缓存不重复下载', async () => {
  const service = new FakeService();
  const cache = memoryCacheStore();
  const platform = platformFor(service);
  await runFullFlow({ platform, cache, runId: 'test-run-a', log: () => {} });
  const second = await runFullFlow({ platform, cache, runId: 'test-run-b', log: () => {} });
  assert.equal(second.boot.source, 'cache');
  assert.equal(second.boot.version, 'v1');
});

test('RunSession：冲突时整份回退到云端快照', async () => {
  const service = new FakeService();
  const platform = platformFor(service);
  const t0 = 5000;
  const session = new RunSession({
    cloud: platform.cloud,
    snapshot: { runId: 'r1', difficulty: 1, node: 0, hp: 80, maxHp: 80, turns: 0, startedAt: t0 },
    clock: () => t0,
    log: () => {},
  });
  await session.commitNode(3, { hp: 68 });
  await session.commitNode(6, { hp: 56 });

  // 另一台设备把云端推进到 node 9
  const other = new RunSession({
    cloud: platform.cloud,
    snapshot: { runId: 'r1', difficulty: 1, node: 0, hp: 80, maxHp: 80, turns: 0, startedAt: t0 },
    clock: () => t0 + 9000,
    log: () => {},
  });
  await other.commitNode(9, { hp: 30 });

  const stale = new RunSession({
    cloud: platform.cloud,
    snapshot: { runId: 'r1', difficulty: 1, node: 0, hp: 80, maxHp: 80, turns: 0, startedAt: t0 },
    clock: () => t0 + 3000,
    log: () => {},
  });
  const res = await stale.commitNode(6, { hp: 50 });
  assert.equal(res.conflict, true);
  assert.equal(stale.snapshot.node, 9);
  assert.equal(stale.snapshot.hp, 30);
});

test('Settlement：短时长被夹到 turns×1500，避免被服务端判 3002', async () => {
  const service = new FakeService();
  const platform = platformFor(service);
  const { SettlementService } = await import('../assets/scripts/app/settle');
  const svc = new SettlementService(platform.rank, () => {});
  const report = svc.buildReport({
    run: { runId: 'r2', difficulty: 1, node: 12, hp: 10, maxHp: 80, turns: 10, startedAt: 1_700_000_000_000 },
    cleared: true,
    finishedAt: 1_700_000_001_000,
  });
  assert.equal(report.durationMs, 15000);
});

test('调用次数：合并后一局只打 7 次（boot 1 + 存档 5 + 结算 1）', async () => {
  const service = new FakeService();
  const calls: string[] = [];
  const rawTransport = service.transport;
  service.transport = async (name, data) => {
    calls.push(`${name}.${String(data.action || '')}`);
    return rawTransport(name, data);
  };
  await runFullFlow({ platform: platformFor(service), cache: memoryCacheStore(), runId: 'count-1', log: () => {} });
  assert.deepEqual(calls[0], 'config.boot.get');
  assert.equal(calls.length, 7, calls.join(' | '));
  assert.equal(calls.filter((c) => c === 'rank.rank.submitMany').length, 1);
});

test('缓存够新：直接开局不阻塞，云端校验走后台', async () => {
  const service = new FakeService();
  const cache = memoryCacheStore();
  const platform = platformFor(service);
  await runFullFlow({ platform, cache, runId: 'warm-1', log: () => {} });
  const second = await runFullFlow({ platform, cache, runId: 'warm-2', log: () => {} });
  assert.equal(second.boot.source, 'cache');
  assert.equal(second.boot.refreshing, true);
  assert.ok(second.boot.elapsedMs < 50, `启动应接近 0ms，实际 ${second.boot.elapsedMs}ms`);
});

test('SaveQueue：节点切换不等云端，flush 后全部落盘', async () => {
  const service = new FakeService();
  const platform = platformFor(service);
  const { SaveQueue } = await import('../assets/scripts/app/saveQueue');
  const queue = new SaveQueue({ cloud: platform.cloud });
  const session = new RunSession({
    cloud: platform.cloud,
    queue,
    snapshot: { runId: 'q1', difficulty: 1, node: 0, hp: 80, maxHp: 80, turns: 0, startedAt: 1 },
    log: () => {},
  });
  const first = await session.commitNode(3, { hp: 70 }, { background: true });
  const second = await session.commitNode(6, { hp: 60 }, { background: true });
  assert.equal(first.queued, true);
  assert.equal(second.queued, true);
  assert.equal(queue.pending, 2);

  await session.flush();
  assert.equal(queue.pending, 0);
  const read = await platform.cloud.read();
  assert.equal(read.exists, true);
  assert.equal((JSON.parse(read.save!.payload) as any).node, 6);
});

const t28Snapshot = {
  saveVersion: 2,
  runId: 't28-run',
  difficulty: 6,
  node: 7,
  hp: 33,
  maxHp: 90,
  turns: 18,
  startedAt: 100,
  deck: ['strike|0', 'defend|1'],
  seed: 4242,
  branch: 'shop-first',
  coin: 121,
  normalBattleWins: 4,
  startStateId: 'prepare',
  startApplied: true,
  battleTurns: 18,
};

test('T28：节点末先同步写本地，云端写入仍在队列里', async () => {
  const service = new FakeService();
  const rawTransport = service.transport;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let blocked = false;
  service.transport = async (name, data) => {
    if (!blocked && String((data as any).action) === 'save.put') {
      blocked = true;
      await gate;
    }
    return rawTransport(name, data);
  };
  const cloud = new CloudAdapter(service.transport);
  const { SaveQueue } = await import('../assets/scripts/app/saveQueue');
  const queue = new SaveQueue({ cloud, log: () => {} });
  const local = new RunSaveStore(memoryStorage());
  const session = new RunSession({
    cloud,
    queue,
    local,
    clock: () => 200,
    snapshot: t28Snapshot,
    log: () => {},
  });

  const queued = await session.commitSnapshot({ ...t28Snapshot, node: 8, hp: 21 }, { background: true });
  assert.equal(queued.queued, true);
  const localSnap = local.load();
  assert.equal(localSnap?.node, 8);
  assert.equal(localSnap?.hp, 21);
  assert.ok((localSnap?.deck?.length ?? 0) > 0);

  release();
  await session.flush();
  const cloudSnap = await cloud.read();
  assert.equal(cloudSnap.exists, true);
  assert.equal((JSON.parse(cloudSnap.save!.payload) as any).node, 8);
});

test('T28：云端读失败时用本地断点继续，不阻塞开局', async () => {
  const failCloud: ICloudPort = {
    read: async () => { throw new Error('offline'); },
    write: async () => ({ updatedAt: 1 }),
    remove: async () => {},
  };
  const local = new RunSaveStore(memoryStorage());
  local.save({ ...t28Snapshot, clientUpdatedAt: 300 });
  const session = new RunSession({
    cloud: failCloud,
    local,
    clock: () => 200,
    snapshot: { ...t28Snapshot, node: 0, hp: 90 },
    log: () => {},
  });
  const restored = await session.resume();
  assert.equal(restored?.node, 7);
  assert.equal(restored?.hp, 33);
  assert.equal(session.snapshot.runId, 't28-run');
});

test('T28：换机本地为空时从云端恢复，清档同时清本地', async () => {
  const service = new FakeService();
  const platform = platformFor(service);
  const writer = new RunSession({
    cloud: platform.cloud,
    snapshot: t28Snapshot,
    log: () => {},
  });
  await writer.commitSnapshot({ ...t28Snapshot, node: 9, hp: 12 });
  await writer.flush();

  const local = new RunSaveStore(memoryStorage());
  const reader = new RunSession({
    cloud: platform.cloud,
    local,
    snapshot: { ...t28Snapshot, node: 0, hp: 90 },
    log: () => {},
  });
  const restored = await reader.resume();
  assert.equal(restored?.node, 9);
  assert.equal(restored?.hp, 12);

  await reader.clear();
  assert.equal(local.load(), null);
  assert.equal(local.loadClear(), null, '云端删除成功应清掉本地标记');
  const cloudAfter = await platform.cloud.read();
  assert.equal(cloudAfter.exists, false);
});

test('T28：旧版演示云存档没有 saveVersion，不能恢复成玩家局', async () => {
  const service = new FakeService();
  const platform = platformFor(service);
  await platform.cloud.write({
    schemaVersion: 1,
    payload: { runId: 'legacy', difficulty: 1, node: 12, hp: 32, maxHp: 80, turns: 24, startedAt: 1 },
    clientUpdatedAt: 900,
  });
  const session = new RunSession({
    cloud: platform.cloud,
    local: new RunSaveStore(memoryStorage()),
    snapshot: t28Snapshot,
    log: () => {},
  });
  assert.equal(await session.resume(), null);
});

test('T28：通关清档云端删除失败时，本地标记压住旧云端断点且只删一次', async () => {
  const service = new FakeService();
  const platform = platformFor(service);
  const writer = new RunSession({
    cloud: platform.cloud,
    clock: () => 100,
    snapshot: { ...t28Snapshot, node: 0, hp: 90 },
    log: () => {},
  });
  await writer.commitSnapshot({ ...t28Snapshot, node: 12, hp: 12, cleared: false });
  await writer.flush();

  const local = new RunSaveStore(memoryStorage());
  let removeCalls = 0;
  const cloud: ICloudPort = {
    read: () => platform.cloud.read(),
    write: (input) => platform.cloud.write(input),
    remove: async () => {
      removeCalls += 1;
      throw new Error('提交过于频繁');
    },
  };
  const session = new RunSession({ cloud, local, clock: () => 200, snapshot: t28Snapshot, log: () => {} });

  await session.clear();
  await session.clear();
  assert.equal(removeCalls, 1, '重复 clear 不能重复消耗 save.delete 限流');
  assert.equal(local.load(), null);
  assert.ok(local.loadClear(), '云端删除失败必须留下清档标记');
  const tombstone = await platform.cloud.read();
  assert.equal(tombstone.exists, true);
  assert.equal((JSON.parse(tombstone.save!.payload) as any).cleared, true, '删除被限流时应写清档墓碑');

  // 旧云端仍是 node=12，但清档标记更新，不能再弹断点
  const restored = await session.resume();
  assert.equal(restored, null);
  assert.equal(removeCalls, 1, '退避期内不应再次调用删除');
});

test('T28：新一局写入后清档标记作废，可以正常保存和恢复', async () => {
  const service = new FakeService();
  const platform = platformFor(service);
  const local = new RunSaveStore(memoryStorage());
  const cloud: ICloudPort = {
    read: () => platform.cloud.read(),
    write: (input) => platform.cloud.write(input),
    remove: async () => { throw new Error('提交过于频繁'); },
  };
  const session = new RunSession({ cloud, local, clock: () => 400, snapshot: t28Snapshot, log: () => {} });
  await session.clear();
  assert.ok(local.loadClear());

  await session.commitSnapshot({ ...t28Snapshot, node: 0, hp: 90, clientUpdatedAt: undefined });
  assert.equal(local.loadClear(), null, '新快照应清掉旧清档标记');
  assert.equal(local.load()?.node, 0);
});
