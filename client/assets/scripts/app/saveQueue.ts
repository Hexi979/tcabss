/**
 * 存档写队列：节点切换不阻塞等云端，串行排队、失败退避重试。
 * 关键约束：
 * 1. 串行 —— 同一份存档不能并发写，否则 1009 自己打自己；
 * 2. 可 flush —— 切后台 / 结算前必须把它排空；
 * 3. 冲突即止 —— 1009 交给上层决定回退，不在队列里自行重放。
 */
import { CloudConflictError, CloudError, CloudWriteInput, CloudWriteResult, ICloudPort } from '../platform/types';

export interface SaveQueueDeps {
  cloud: ICloudPort;
  /** 传输层失败重试次数，默认 2 */
  retries?: number;
  log?: (...args: any[]) => void;
  /** 单条永久失败时的兜底（默认只记日志） */
  onDrop?: (input: CloudWriteInput, error: unknown) => void;
}

export interface SaveQueueStats {
  enqueued: number;
  written: number;
  failed: number;
  pending: number;
}

export class SaveQueue {
  private readonly cloud: ICloudPort;
  private readonly retries: number;
  private readonly log: (...args: any[]) => void;
  private readonly onDrop?: (input: CloudWriteInput, error: unknown) => void;
  private chain: Promise<void> = Promise.resolve();
  private stats: SaveQueueStats = { enqueued: 0, written: 0, failed: 0, pending: 0 };

  constructor(deps: SaveQueueDeps) {
    this.cloud = deps.cloud;
    this.retries = deps.retries ?? 2;
    this.log = deps.log ?? (() => {});
    this.onDrop = deps.onDrop;
  }

  get pending(): number {
    return this.stats.pending;
  }

  get snapshot(): SaveQueueStats {
    return Object.assign({}, this.stats);
  }

  /** 入队一份整档写入；返回的 Promise 在该次写入真正完成/失败时结算 */
  enqueue(input: CloudWriteInput): Promise<CloudWriteResult> {
    this.stats.enqueued += 1;
    this.stats.pending += 1;
    const task = this.chain.then(() => this.writeWithRetry(input));
    this.chain = task.then(
      () => {
        this.stats.pending -= 1;
        this.stats.written += 1;
      },
      () => {
        this.stats.pending -= 1;
        this.stats.failed += 1;
      },
    );
    return task;
  }

  /** 排空队列：切后台、结算前、退出前调用 */
  async flush(): Promise<void> {
    await this.chain;
  }

  private async writeWithRetry(input: CloudWriteInput): Promise<CloudWriteResult> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const res = await this.cloud.write(input);
        this.log(`[queue] 写入完成 updatedAt=${res.updatedAt} 重试=${attempt}`);
        return res;
      } catch (e) {
        lastError = e;
        if (e instanceof CloudConflictError) throw e; // 冲突交上层，别在队列里重放
        const retriable = e instanceof CloudError ? e.code === 5001 || e.code === 5002 : true;
        if (!retriable || attempt === this.retries) break;
        this.log(`[queue] 第 ${attempt + 1} 次失败，退避重试`);
        await sleep(300 * (attempt + 1));
      }
    }
    if (this.onDrop) this.onDrop(input, lastError);
    this.log(`[queue] 丢弃一次存档写入：${(lastError as any)?.message || lastError}`);
    throw lastError;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
