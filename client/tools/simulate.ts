/**
 * A3「脱离平台可跑通一局」的可执行实现。
 * 注入 FakePlatform（内存存档 / 内存云 / 假榜单），循环跑完整链路：启动拉配置 → 5 次节点存档 → 通关榜结算。
 * 用法：node dist/tools/simulate.js --runs 200 --platform fake [--timeout 3000] [--json]
 * 退出码：0 全部通过；1 有失败局；2 参数错误（例如 platform 不是 fake）。
 */
import { fakePlatform } from '../assets/scripts/platform/fakePlatform';
import { memoryCacheStore, runFullFlow } from '../assets/scripts/app/flow';

interface Failure {
  run: number;
  reason: string;
}

function flag(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  const value = idx >= 0 ? process.argv[idx + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

/** 单局超时守卫：链路卡住时按失败计入，避免整条 CI 挂死 */
function withTimeout<T>(p: Promise<T>, ms: number, run: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`第 ${run} 局 ${ms}ms 未结束（疑似死循环/等待未结束的 Promise）`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

async function main(): Promise<void> {
  const runs = Number(flag('runs', '200'));
  const platformName = flag('platform', 'fake');
  const timeout = Number(flag('timeout', '3000'));
  const jsonOnly = hasFlag('json');

  if (!Number.isFinite(runs) || runs <= 0) {
    console.error('[simulate] --runs 必须是正整数');
    process.exit(2);
  }
  if (platformName !== 'fake') {
    console.error(`[simulate] 目前只支持 --platform fake（收到 ${platformName}）`);
    process.exit(2);
  }

  const failures: Failure[] = [];
  const nodePlan = [0, 3, 6, 9, 12];
  let commits = 0;
  let maxRunMs = 0;
  const startedAt = Date.now();

  for (let i = 1; i <= runs; i++) {
    const runStarted = Date.now();
    try {
      const platform = fakePlatform({ log: () => {} });
      const result = await withTimeout(
        runFullFlow({
          platform,
          cache: memoryCacheStore(),
          runId: `sim-${startedAt}-${i}`,
          nodePlan,
          cleared: true,
          log: () => {},
        }),
        timeout,
        i,
      );
      commits += result.commits;
      maxRunMs = Math.max(maxRunMs, Date.now() - runStarted);

      if (result.commits !== nodePlan.length) {
        failures.push({ run: i, reason: `存档提交次数 ${result.commits} ≠ ${nodePlan.length}，链路未跑完` });
        continue;
      }
      if (result.conflicts !== 0) {
        failures.push({ run: i, reason: `出现 ${result.conflicts} 次存档冲突，假平台下不应发生` });
        continue;
      }
      if (result.saveQueue.failed !== 0 || result.saveQueue.written !== result.saveQueue.enqueued) {
        failures.push({
          run: i,
          reason: `存档队列 enqueued=${result.saveQueue.enqueued} written=${result.saveQueue.written} failed=${result.saveQueue.failed}`,
        });
        continue;
      }
      // 一局提交三个榜：clear_time_d1（通关）+ deepest_node + season_point
      if (result.settlement.length !== 3 || result.settlement[0].boardId !== 'clear_time_d1') {
        failures.push({ run: i, reason: `结算榜数 ${result.settlement.length} ≠ 3 或首榜不是 clear_time_d1` });
        continue;
      }
      const rejected = result.settlement.filter((s) => !s.result.accepted);
      if (rejected.length > 0) {
        failures.push({
          run: i,
          reason: `榜单未被接受：${rejected.map((s) => `${s.boardId}(${s.result.reason ?? 'no-reason'})`).join(', ')}`,
        });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.name + ': ' + e.message : String(e);
      failures.push({ run: i, reason: `抛出异常 ${msg}` });
    }
  }

  const totalMs = Date.now() - startedAt;
  const summary = {
    platform: platformName,
    runs,
    ok: failures.length === 0,
    failed: failures.length,
    commits,
    avgRunMs: Math.round(totalMs / runs),
    maxRunMs,
    totalMs,
    failures: failures.slice(0, 10),
  };

  if (jsonOnly) {
    console.log(JSON.stringify(summary));
  } else {
    console.log(
      `[simulate] 假平台 ${runs} 局：${failures.length === 0 ? '全部通过' : `${failures.length} 局失败`}，` +
        `平均 ${summary.avgRunMs}ms/局，最长 ${maxRunMs}ms，累计 ${commits} 次存档提交`,
    );
    for (const f of summary.failures) console.log(`  ✖ 第 ${f.run} 局：${f.reason}`);
    if (failures.length > summary.failures.length) console.log(`  … 其余 ${failures.length - summary.failures.length} 局省略`);
  }

  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('[simulate] 未捕获异常', e);
  process.exit(1);
});
