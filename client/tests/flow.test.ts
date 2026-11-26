import { test } from 'node:test';
import assert from 'node:assert';
import { CloudAdapter } from '../assets/scripts/platform/cloudAdapter';
import { FakeService } from '../assets/scripts/platform/fakeService';
import { CloudConflictError } from '../assets/scripts/platform/types';
import { memoryCacheStore, runFullFlow } from '../assets/scripts/app/flow';
import { RunSession } from '../assets/scripts/app/runSession';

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
    ['clear_time_d1', 'deepest_node', 'season_point'],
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
