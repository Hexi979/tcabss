import { CloudConflictError, ICloudPort } from '../platform/types';
import { SaveQueue } from './saveQueue';

/**
 * T28 断点快照。saveVersion 固定 2：旧版只有 runId/node/hp 的演示存档不带该字段，
 * resume 时会直接忽略，避免把演示数据恢复成玩家局。
 */
export interface RunSnapshot {
  saveVersion?: number;
  runId: string;
  difficulty: number;
  /** 恢复后要进入的节点下标（0~12） */
  node: number;
  hp: number;
  maxHp: number;
  /** 本局累计战斗回合，结算时长与埋点共用 */
  turns: number;
  startedAt: number;
  /** 牌组压缩成 `specId|upgraded|grow`，避免整份 CardDef 撑爆 8KB 存档上限 */
  deck?: string[];
  seed?: number;
  branch?: string | null;
  coin?: number;
  normalBattleWins?: number;
  startStateId?: string | null;
  startStateName?: string;
  startApplied?: boolean;
  /** T44：第 0 节点当前展示的三态 id（断点恢复后保持同一展示面） */
  startOfferIds?: string[];
  attackBonusPct?: number;
  endTurnArmor?: number;
  openingEnergyBonus?: number;
  /** T44 九态新增全局加成（0/缺省 = 未选该轴） */
  firstTurnAttackBonusPct?: number;
  drawPerTurn?: number;
  /** T44 调息：每节点开始回血（跑图层结算） */
  nodeStartHeal?: number;
  /** T44 清心：每场战斗第 1 回合首张牌减免 */
  firstTurnFirstCardDiscount?: number;
  growPerWin?: number;
  /** T44 熟战已叠层数（上限 8） */
  growCount?: number;
  coinPerWin?: number;
  battleTurns?: number;
  /** AdPolicy.snapshot() 的原样结果，由 RunView 解释 */
  adPolicy?: unknown;
  cleared?: boolean;
  dead?: boolean;
  clientUpdatedAt?: number;
  savedAt?: number;
}

export interface CommitPatch {
  hp?: number;
  turns?: number;
  deck?: string[];
}

export interface CommitResult {
  updatedAt: number;
  conflict: boolean;
  queued?: boolean;
}

/** 清档标记：本地先记“这一局已结束”，云端删除失败时仍能压住旧断点 */
export interface RunClearMarker {
  /** 清档发生时间，必须大于该局最后一份快照的 clientUpdatedAt */
  clearAt: number;
  /** 云端删除失败次数，用于退避重试 */
  attempts: number;
  /** 下次允许重试云端删除的时间；0 表示立即可试 */
  nextRetryAt: number;
}

/** 本地断点端口：同步读写，保证切后台/杀进程前已经落盘；云端由 SaveQueue 异步写 */
export interface RunLocalStore {
  load(): RunSnapshot | null;
  save(snapshot: RunSnapshot): void;
  clear(): void;
  /** 写清档标记；不依赖云端删除是否成功 */
  markClear(marker: RunClearMarker): void;
  loadClear(): RunClearMarker | null;
  clearClear(): void;
}

export interface RunSessionDeps {
  cloud: ICloudPort;
  snapshot: RunSnapshot;
  /** 给了队列就走后台写，节点切换不再等云端 */
  queue?: SaveQueue;
  /** 本地断点；有它时先写本地，再异步写云端 */
  local?: RunLocalStore;
  /** 注入时钟，方便测试与防止时间倒退 */
  clock?: () => number;
  log?: (...args: any[]) => void;
}

/** 断点存档：节点末先写本地，再异步写云端；冲突时以云端为准（prev 只回退不参与判定） */
export class RunSession {
  private readonly cloud: ICloudPort;
  private readonly queue?: SaveQueue;
  private readonly local?: RunLocalStore;
  private readonly clock: () => number;
  private readonly log: (...args: any[]) => void;
  private state: RunSnapshot;
  private lastSent = 0;
  private commits = 0;
  private conflicts = 0;
  /** 同一局只清一次档，避免通关页与退出按钮重复触发 save.delete */
  private cleared = false;
  private clearTask: Promise<void> | null = null;

  constructor(deps: RunSessionDeps) {
    this.cloud = deps.cloud;
    this.queue = deps.queue;
    this.local = deps.local;
    this.state = Object.assign({}, deps.snapshot);
    this.clock = deps.clock ?? (() => Date.now());
    this.log = deps.log ?? (() => {});
  }

  get snapshot(): RunSnapshot {
    return Object.assign({}, this.state, { adPolicy: deepCopy(this.state.adPolicy) });
  }

  /** 单调递增的客户端时间戳：重启后也不会比云端旧 */
  private stamp(): number {
    const t = Math.max(this.clock(), this.lastSent + 1);
    this.lastSent = t;
    return t;
  }

  /**
   * 提交一个节点。
   * background=true 且有队列时：本地落盘后立刻返回，场景切换不等云端；
   * 否则保持 await 语义（单机测试与结算前强制落盘用）。
   */
  async commitNode(node: number, patch: CommitPatch = {}, opts: { background?: boolean } = {}): Promise<CommitResult> {
    this.state.node = node;
    if (patch.hp !== undefined) this.state.hp = patch.hp;
    if (patch.turns !== undefined) this.state.turns = patch.turns;
    if (patch.deck !== undefined) this.state.deck = patch.deck.slice();
    return this.persist(opts);
  }

  /** 用整份 RunView 状态覆盖快照；节点切换与切后台都走这里 */
  async commitSnapshot(snapshot: RunSnapshot, opts: { background?: boolean } = {}): Promise<CommitResult> {
    this.state = deepCopy(snapshot);
    this.state.saveVersion = 2;
    this.cleared = false;
    return this.persist(opts);
  }

  private async persist(opts: { background?: boolean }): Promise<CommitResult> {
    this.cleared = false;
    this.state.saveVersion = 2;
    const clientUpdatedAt = this.stamp();
    this.state.clientUpdatedAt = clientUpdatedAt;
    this.state.savedAt = clientUpdatedAt;
    const payload = deepCopy(this.state);

    // 先本地：哪怕随后被系统杀掉，下一次启动也能从本机恢复
    this.saveLocal();

    const input = { schemaVersion: 1, payload, clientUpdatedAt };

    if (opts.background && this.queue) {
      this.commits += 1;
      const pending = this.queue.enqueue(input);
      pending.then(
        (res) => {
          this.log(`[run] 节点 ${this.state.node} 后台已存 updatedAt=${res.updatedAt}`);
        },
        (e) => {
          if (e instanceof CloudConflictError) this.adoptServer(e, this.state.node);
          else this.log(`[run] 节点 ${this.state.node} 后台写失败 ${(e as any)?.message || e}`);
        },
      );
      this.log(`[run] 节点 ${this.state.node} 已写本地并异步入队（待写 ${this.queue.pending}）`);
      return { updatedAt: 0, conflict: false, queued: true };
    }

    try {
      const res = await this.cloud.write(input);
      this.commits += 1;
      this.log(`[run] 节点 ${this.state.node} 已存云端 updatedAt=${res.updatedAt}`);
      return { updatedAt: res.updatedAt, conflict: false };
    } catch (e) {
      if (e instanceof CloudConflictError) return this.adoptServer(e, this.state.node);
      throw e;
    }
  }

  /** 冲突：以云端为准，整份替换本地快照，不做字段级合并 */
  private adoptServer(e: CloudConflictError, node: number): CommitResult {
    const server = JSON.parse(e.serverSave.payload) as RunSnapshot;
    this.state = Object.assign({}, server);
    this.lastSent = Math.max(this.lastSent, e.serverSave.clientUpdatedAt || 0);
    this.saveLocal();
    this.conflicts += 1;
    this.log(`[run] 节点 ${node} 冲突(1009)，已回退到云端 node=${server.node}`);
    return { updatedAt: e.serverSave.updatedAt, conflict: true };
  }

  /** 排空写队列（切后台 / 结算 / 退出前调用）；本地在 commit 时已同步写完 */
  async flush(): Promise<void> {
    if (this.queue) await this.queue.flush();
  }

  /** 切后台时补一次本地落盘，确保当前 UI 状态也进快照 */
  persistLocal(): void {
    this.saveLocal();
  }

  /**
   * 恢复断点：本地与云端各读一份，取 clientUpdatedAt 较新的；本地读失败/断网时仍可继续。
   * 换机场景本地为空，自动回退到云端。
   */
  async resume(): Promise<RunSnapshot | null> {
    const local = this.loadLocal();
    const localClear = this.loadLocalClear();
    let remote: RunSnapshot | null = null;
    let remoteReadOk = true;
    try {
      const res = await this.cloud.read();
      if (res.exists && res.save) {
        const saved = JSON.parse(res.save.payload) as RunSnapshot;
        if (isResumable(saved)) {
          saved.clientUpdatedAt = res.save.clientUpdatedAt || saved.clientUpdatedAt || 0;
          remote = saved;
        } else {
          this.log('[run] 云端存档不是 T28 格式，忽略');
        }
      }
    } catch (e) {
      remoteReadOk = false;
      this.log(`[run] 云端断点读取失败，尝试本地：${(e as any)?.message || e}`);
    }

    // 云端清档墓碑：另一台设备也要立刻知道这局已结束
    if (remote?.cleared) {
      const localAt = local?.clientUpdatedAt ?? 0;
      if (remote.clientUpdatedAt >= localAt) {
        this.log('[run] 云端断点已标记清档，不恢复');
        this.local?.markClear({
          clearAt: remote.clientUpdatedAt || this.clock(),
          attempts: 0,
          nextRetryAt: 0,
        });
        return null;
      }
      remote = null;
    }

    // 本地清档标记优先：云端 remove 失败时，不能让上一局的旧快照重新弹出来
    if (localClear) {
      const remoteAt = remote?.clientUpdatedAt ?? 0;
      if (!remote) {
        // 只有确认云端为空才撤标记；读失败时保留，避免下次联网又捞出旧快照
        if (remoteReadOk) this.local?.clearClear();
        return null;
      } else if (remoteAt <= localClear.clearAt) {
        this.log(`[run] 本地已清档，忽略云端旧断点 node=${remote.node}`);
        await this.retryCloudDelete(localClear);
        return null;
      } else {
        // 另一台设备在清档之后又存了更新的局，按较新一份恢复
        this.log(`[run] 云端断点晚于本地清档 ${remoteAt}>${localClear.clearAt}，采用云端`);
        this.local?.clearClear();
      }
      if (!remote) return null;
    }

    if (!local && !remote) {
      this.log('[run] 本地/云端均无断点，开新局');
      return null;
    }

    const localAt = local?.clientUpdatedAt ?? 0;
    const remoteAt = remote?.clientUpdatedAt ?? 0;
    const picked = !remote || (local && localAt >= remoteAt) ? local : remote;
    if (!picked) return null;

    this.state = deepCopy(picked);
    this.lastSent = Math.max(localAt, remoteAt, 0);
    this.saveLocal();
    this.log(`[run] 恢复断点来源=${picked === local ? 'local' : 'cloud'} node=${picked.node} D${picked.difficulty}`);
    return Object.assign({}, picked);
  }

  /**
   * 结束本局：先写本地清档标记，再清本地与云端断点。
   * 云端删除有限流（save.delete 3 次/小时），失败时保留标记并退避重试，
   * 下一次 resume 会直接忽略旧云端快照，不会再把上一局弹出来。
   */
  clear(): Promise<void> {
    if (this.cleared) return Promise.resolve();
    if (this.clearTask) return this.clearTask;
    this.clearTask = this.doClear().finally(() => {
      this.clearTask = null;
    });
    return this.clearTask;
  }

  private async doClear(): Promise<void> {
    this.cleared = true;
    const clearAt = this.stamp();
    this.local?.markClear({ clearAt, attempts: 0, nextRetryAt: 0 });

    // 先把还在路上的节点写入排空，否则 remove 之后旧队列可能把断点又写回来
    try {
      if (this.queue) await this.queue.flush();
    } catch (e) {
      this.log(`[run] 清档前排空失败 ${(e as any)?.message || e}`);
    }
    try {
      this.local?.clear();
    } catch (e) {
      this.log(`[run] 本地断点清理失败 ${(e as any)?.message || e}`);
    }

    try {
      await this.cloud.remove();
      this.local?.clearClear();
      this.log('[run] 断点已清本地与云端');
    } catch (e) {
      const marker: RunClearMarker = {
        clearAt,
        attempts: 1,
        nextRetryAt: this.clock() + retryDelay(1),
      };
      this.local?.markClear(marker);
      this.log(`[run] 云端断点清理失败 ${(e as any)?.message || e}，已保留本地清档标记，稍后重试`);
      // 删除被限流时退化写“已清档”墓碑，保证换机也不会捞回上一局
      await this.writeCloudTombstone(clearAt);
    }
  }

  private async writeCloudTombstone(clearAt: number): Promise<void> {
    const tombstone: RunSnapshot = Object.assign({}, this.state, {
      saveVersion: 2,
      cleared: true,
      dead: false,
      clientUpdatedAt: clearAt,
      savedAt: clearAt,
    });
    try {
      await this.cloud.write({ schemaVersion: 1, payload: tombstone, clientUpdatedAt: clearAt });
      this.log('[run] 云端已写入清档墓碑');
    } catch (e) {
      this.log(`[run] 云端清档墓碑写入失败 ${(e as any)?.message || e}`);
    }
  }

  /** 清档标记存在时，按退避时间补删云端；删除期间不让新一局先写进去 */
  private async retryCloudDelete(marker: RunClearMarker): Promise<void> {
    if (this.clock() < marker.nextRetryAt) return;
    try {
      await this.cloud.remove();
      this.local?.clearClear();
      this.log('[run] 云端旧断点补删成功');
    } catch (e) {
      const attempts = marker.attempts + 1;
      this.local?.markClear({
        clearAt: marker.clearAt,
        attempts,
        nextRetryAt: this.clock() + retryDelay(attempts),
      });
      this.log(`[run] 云端旧断点补删失败 ${(e as any)?.message || e}`);
    }
  }

  private loadLocalClear(): RunClearMarker | null {
    try {
      return this.local?.loadClear() ?? null;
    } catch (e) {
      this.log(`[run] 本地清档标记读取失败 ${(e as any)?.message || e}`);
      return null;
    }
  }

  private loadLocal(): RunSnapshot | null {
    try {
      return this.local?.load() ?? null;
    } catch (e) {
      this.log(`[run] 本地断点读取失败 ${(e as any)?.message || e}`);
      return null;
    }
  }

  private saveLocal(): void {
    try {
      this.local?.save(this.state);
    } catch (e) {
      this.log(`[run] 本地断点写入失败 ${(e as any)?.message || e}`);
    }
  }

  get commitCount(): number {
    return this.commits;
  }

  get conflictCount(): number {
    return this.conflicts;
  }
}

function isResumable(snapshot: RunSnapshot | null | undefined): snapshot is RunSnapshot {
  if (!snapshot || snapshot.saveVersion !== 2) return false;
  if (typeof snapshot.runId !== 'string' || !Number.isFinite(snapshot.node)) return false;
  return snapshot.node >= 0 && snapshot.node <= 12;
}

function deepCopy<T>(v: T): T {
  if (v === undefined) return v;
  return JSON.parse(JSON.stringify(v));
}

/** 云端删除失败退避：1 分钟、5 分钟、15 分钟，之后每小时一次 */
function retryDelay(attempts: number): number {
  const minutes = [1, 5, 15, 60][Math.min(Math.max(attempts, 1), 4) - 1];
  return minutes * 60_000;
}
