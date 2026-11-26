import { CloudConflictError, ICloudPort } from '../platform/types';
import { SaveQueue } from './saveQueue';

export interface RunSnapshot {
  runId: string;
  difficulty: number;
  node: number;
  hp: number;
  maxHp: number;
  turns: number;
  startedAt: number;
  deck?: string[];
  seed?: number;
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

export interface RunSessionDeps {
  cloud: ICloudPort;
  snapshot: RunSnapshot;
  /** 给了队列就走后台写，节点切换不再等云端 */
  queue?: SaveQueue;
  /** 注入时钟，方便测试与防止时间倒退 */
  clock?: () => number;
  log?: (...args: any[]) => void;
}

/** 断点存档：每过一个节点把整份快照写云端；冲突时以云端为准（prev 只回退不参与判定） */
export class RunSession {
  private readonly cloud: ICloudPort;
  private readonly queue?: SaveQueue;
  private readonly clock: () => number;
  private readonly log: (...args: any[]) => void;
  private state: RunSnapshot;
  private lastSent = 0;
  private commits = 0;
  private conflicts = 0;

  constructor(deps: RunSessionDeps) {
    this.cloud = deps.cloud;
    this.queue = deps.queue;
    this.state = Object.assign({}, deps.snapshot);
    this.clock = deps.clock ?? (() => Date.now());
    this.log = deps.log ?? (() => {});
  }

  get snapshot(): RunSnapshot {
    return Object.assign({}, this.state);
  }

  /** 单调递增的客户端时间戳：重启后也不会比云端旧 */
  private stamp(): number {
    const t = Math.max(this.clock(), this.lastSent + 1);
    this.lastSent = t;
    return t;
  }

  /**
   * 提交一个节点。
   * background=true 且有队列时：入队后立刻返回，场景切换不等云端；
   * 否则保持 await 语义（单机测试与结算前强制落盘用）。
   */
  async commitNode(node: number, patch: CommitPatch = {}, opts: { background?: boolean } = {}): Promise<CommitResult> {
    this.state.node = node;
    if (patch.hp !== undefined) this.state.hp = patch.hp;
    if (patch.turns !== undefined) this.state.turns = patch.turns;
    if (patch.deck !== undefined) this.state.deck = patch.deck.slice();

    const clientUpdatedAt = this.stamp();
    const payload = deepCopy(this.state);
    const input = { schemaVersion: 1, payload, clientUpdatedAt };

    if (opts.background && this.queue) {
      this.commits += 1;
      const pending = this.queue.enqueue(input);
      pending.then(
        (res) => {
          this.log(`[run] 节点 ${node} 后台已存 updatedAt=${res.updatedAt}`);
        },
        (e) => {
          if (e instanceof CloudConflictError) this.adoptServer(e, node);
          else this.log(`[run] 节点 ${node} 后台写失败 ${(e as any)?.message || e}`);
        },
      );
      this.log(`[run] 节点 ${node} 已入队（待写 ${this.queue.pending}）`);
      return { updatedAt: 0, conflict: false, queued: true };
    }

    try {
      const res = await this.cloud.write(input);
      this.commits += 1;
      this.log(`[run] 节点 ${node} 已存云端 updatedAt=${res.updatedAt}`);
      return { updatedAt: res.updatedAt, conflict: false };
    } catch (e) {
      if (e instanceof CloudConflictError) return this.adoptServer(e, node);
      throw e;
    }
  }

  /** 冲突：以云端为准，整份替换本地快照，不做字段级合并 */
  private adoptServer(e: CloudConflictError, node: number): CommitResult {
    const server = JSON.parse(e.serverSave.payload) as RunSnapshot;
    this.state = Object.assign({}, server);
    this.lastSent = Math.max(this.lastSent, e.serverSave.clientUpdatedAt || 0);
    this.conflicts += 1;
    this.log(`[run] 节点 ${node} 冲突(1009)，已回退到云端 node=${server.node}`);
    return { updatedAt: e.serverSave.updatedAt, conflict: true };
  }

  /** 排空写队列（切后台 / 结算 / 退出前调用） */
  async flush(): Promise<void> {
    if (this.queue) await this.queue.flush();
  }

  /** 从云端恢复断点；没有存档返回 null */
  async resume(): Promise<RunSnapshot | null> {
    const res = await this.cloud.read();
    if (!res.exists || !res.save) {
      this.log('[run] 云端无存档，开新局');
      return null;
    }
    const saved = JSON.parse(res.save.payload) as RunSnapshot;
    this.state = saved;
    this.lastSent = res.save.clientUpdatedAt || 0;
    this.log(`[run] 恢复到节点 ${saved.node}`);
    return Object.assign({}, saved);
  }

  get commitCount(): number {
    return this.commits;
  }

  get conflictCount(): number {
    return this.conflicts;
  }
}

function deepCopy<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}
