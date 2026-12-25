/**
 * 一条完整链路：启动拉配置 → 逐节点写存档（后台队列）→ 结算一次批量提交榜。
 * 游戏里由 GameEntry / RunScene 调三段服务，这里把它们串起来便于自测与真机验收。
 */
import type { PlatformPorts } from '../platform/types';
import { BootResult, BootService, ConfigCacheStore } from './boot';
import { RunSession } from './runSession';
import { SaveQueue } from './saveQueue';
import { SettlementBoardResult, SettlementService } from './settle';
import { DEFAULT_PLAYER_MAX_HP, difficultyTier, scaledPlayerMaxHp } from '../domain/run/difficulty';

export interface FlowOptions {
  platform: PlatformPorts;
  cache: ConfigCacheStore;
  bounded?: { version: string; payload: string };
  difficulty?: number;
  /** 要落存档的节点，默认 0/3/6/9/12 */
  nodePlan?: number[];
  /** 模拟掉血，用来验证积分公式的血量比项 */
  hpPerNode?: number;
  cleared?: boolean;
  runId?: string;
  /** 节点存档是否走后台队列，默认 true */
  backgroundSave?: boolean;
  log?: (...args: any[]) => void;
}

export interface FlowResult {
  boot: BootResult;
  commits: number;
  conflicts: number;
  settlement: SettlementBoardResult[];
  saveQueue: { enqueued: number; written: number; failed: number };
  elapsedMs: number;
}

export async function runFullFlow(opts: FlowOptions): Promise<FlowResult> {
  const log = opts.log ?? ((...args: any[]) => console.log(...args));
  const started = Date.now();
  const platform = opts.platform;

  // 1. 启动拉配置：有 boot.get 就一次往返
  const bootSvc = new BootService({
    config: platform.config,
    cache: opts.cache,
    bundled: opts.bounded,
    boot: platform.boot,
    ping: platform.ping,
    log,
  });
  const bootStarted = Date.now();
  const boot = await bootSvc.boot();
  log(`[flow] 启动就绪 ${boot.version} 用时 ${Date.now() - bootStarted}ms`);

  const difficulty = opts.difficulty ?? 1;
  const maxHp = scaledPlayerMaxHp(DEFAULT_PLAYER_MAX_HP, 0, difficultyTier(difficulty));
  const nodePlan = opts.nodePlan ?? [0, 3, 6, 9, 12];
  const background = opts.backgroundSave !== false;

  // 2. 逐节点写存档
  const queue = new SaveQueue({ cloud: platform.cloud, log });
  const session = new RunSession({
    cloud: platform.cloud,
    queue,
    snapshot: {
      runId: opts.runId ?? `run-${started}`,
      difficulty,
      node: 0,
      hp: maxHp,
      maxHp,
      turns: 0,
      startedAt: started,
      seed: started % 100000,
    },
    log,
  });

  for (const node of nodePlan) {
    const hp = Math.max(1, maxHp - node * (opts.hpPerNode ?? 4));
    await session.commitNode(node, { hp, turns: node * 2 }, { background });
  }

  // 3. 结算与存档排空并行：结算不依赖归档，先提交榜、再等队列写完
  const snapshot = session.snapshot;
  const settleStarted = Date.now();
  const settlementPromise = new SettlementService(platform.rank, log).settle({
    run: snapshot,
    cleared: opts.cleared ?? true,
    finishedAt: Date.now(),
  });
  await session.flush();
  const settlement = await settlementPromise;
  log(`[flow] 结算用时 ${Date.now() - settleStarted}ms`);

  return {
    boot,
    commits: session.commitCount,
    conflicts: session.conflictCount,
    settlement,
    saveQueue: {
      enqueued: queue.snapshot.enqueued,
      written: queue.snapshot.written,
      failed: queue.snapshot.failed,
    },
    elapsedMs: Date.now() - started,
  };
}

/** 内存缓存实现，小游戏里换成 cc.sys.localStorage 包装即可 */
export function memoryCacheStore(initial: { version: string; hash: string; payload: string } | null = null): ConfigCacheStore {
  let cache = initial;
  return {
    load: () => cache,
    save: (c) => {
      cache = c;
    },
  };
}
