"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runFullFlow = runFullFlow;
exports.memoryCacheStore = memoryCacheStore;
const boot_1 = require("./boot");
const runSession_1 = require("./runSession");
const saveQueue_1 = require("./saveQueue");
const settle_1 = require("./settle");
async function runFullFlow(opts) {
    const log = opts.log ?? ((...args) => console.log(...args));
    const started = Date.now();
    const platform = opts.platform;
    // 1. 启动拉配置：有 boot.get 就一次往返
    const bootSvc = new boot_1.BootService({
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
    const maxHp = 80;
    const nodePlan = opts.nodePlan ?? [0, 3, 6, 9, 12];
    const background = opts.backgroundSave !== false;
    // 2. 逐节点写存档
    const queue = new saveQueue_1.SaveQueue({ cloud: platform.cloud, log });
    const session = new runSession_1.RunSession({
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
    const settlementPromise = new settle_1.SettlementService(platform.rank, log).settle({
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
function memoryCacheStore(initial = null) {
    let cache = initial;
    return {
        load: () => cache,
        save: (c) => {
            cache = c;
        },
    };
}
