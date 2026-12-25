/**
 * T15 埋点：TraceLogger。
 * 四类事件（run_start / run_clear / run_fail / ad_result）共用 runId + seq + ts 串成一条链路。
 * 只依赖 platform 层端口（ITelemetryPort / IStoragePort），不出现 wx、localStorage 等宿主符号。
 * 设计要点：
 *   - 全异步：上报失败不抛错、不阻塞主流程，待发队列落本地，下次启动或定时补发；
 *   - 批量：攒到 flushEvery 条或到 flushIntervalMs 就发一次；
 *   - 退避：连续失败按 1s/2s/4s…最多 30s 重试，成功后清零；
 *   - 上限：待发队列最多 maxPending 条，超出丢最旧的（埋点不能把存储撑爆）。
 */
import type { IStoragePort, ITelemetryPort, TraceEvent, TraceEventName, TraceSendResult } from '../platform/types';

/** view 层只通过 app 层获取端口类型，避免 view → platform 的跨层引用。 */
export type { IStoragePort, ITelemetryPort } from '../platform/types';

const PENDING_KEY = 'trace_pending_v1';

export interface RunStartInput {
  difficulty: number;
  /** 起始牌组张数 */
  deck: number;
  seed: number;
  source: 'new' | 'resume';
  node?: number;
  hp?: number;
  maxHp?: number;
}

export interface RunEndInput {
  node: number;
  turns: number;
  hp: number;
  maxHp: number;
  deck: number;
  /** 缺省用 TraceLogger 记录的开局时间算 */
  durationMs?: number;
}

export interface RunFailInput extends RunEndInput {
  failNode: number;
  cause: 'hp' | 'ad_exhausted' | 'quit';
}

export interface AdResultInput {
  /** 广告位：start_refresh / shop_refresh / battle_settle / retry */
  placement: string;
  /** filled=播完拿到奖励；closed=用户中途关闭；no_fill=无填充/被策略拒绝；error=播放出错 */
  result: 'filled' | 'closed' | 'no_fill' | 'error';
  rewarded: boolean;
  durationMs: number;
  /** 本局第几次广告，1 起 */
  roundIndex: number;
}

export interface TraceLoggerOptions {
  telemetry?: ITelemetryPort;
  storage?: IStoragePort;
  /** 客户端版本，落 ver 字段 */
  ver?: string;
  /** 平台标识：wechat / devtools / editor，落 props.platform */
  platform?: string;
  clock?: () => number;
  log?: (...args: any[]) => void;
  /** 攒够多少条发一次，默认 6 */
  flushEvery?: number;
  /** 定时兜底 flush 间隔，默认 15s */
  flushIntervalMs?: number;
  /** 待发队列上限，默认 200 */
  maxPending?: number;
}

export class TraceLogger {
  private readonly telemetry?: ITelemetryPort;
  private readonly storage?: IStoragePort;
  private readonly clock: () => number;
  private readonly log: (...args: any[]) => void;
  private readonly ver: string;
  private readonly platform: string;
  private readonly flushEvery: number;
  private readonly flushIntervalMs: number;
  private readonly maxPending: number;

  private pending: TraceEvent[] = [];
  private runId = '';
  private seq = 0;
  private runStartedAt = 0;
  private runDifficulty = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sending = false;
  private failCount = 0;
  private nextAllowedAt = 0;
  private disposed = false;

  constructor(opts: TraceLoggerOptions = {}) {
    this.telemetry = opts.telemetry;
    this.storage = opts.storage;
    this.clock = opts.clock ?? (() => Date.now());
    this.log = opts.log ?? ((...args: any[]) => console.log(...args));
    this.ver = opts.ver ?? '0.1.0';
    this.platform = opts.platform ?? 'wechat';
    this.flushEvery = Math.max(1, opts.flushEvery ?? 6);
    this.flushIntervalMs = Math.max(1000, opts.flushIntervalMs ?? 15000);
    this.maxPending = Math.max(10, opts.maxPending ?? 200);
    this.restore();
  }

  /** 当前局 runId，未开局为空串 */
  get currentRunId(): string {
    return this.runId;
  }

  /** 待发条数，便于 HUD/自检展示 */
  get pendingCount(): number {
    return this.pending.length;
  }

  /** 开局：生成 runId 并写 run_start；resume 时沿用原有 runId 与起始时间 */
  startRun(input: RunStartInput): string {
    if (input.source === 'new' || !this.runId) {
      this.runId = makeRunId(this.clock());
      this.seq = 0;
      this.runStartedAt = this.clock();
    }
    this.runDifficulty = input.difficulty;
    this.emit('run_start', {
      difficulty: input.difficulty,
      deck: input.deck,
      seed: input.seed,
      source: input.source,
      node: input.node ?? 0,
      hp: input.hp ?? 0,
      maxHp: input.maxHp ?? 0,
    });
    return this.runId;
  }

  /** 通关：节点 12 打完 */
  clearRun(input: RunEndInput): void {
    this.emit('run_clear', this.endProps(input, {}));
  }

  /** 失败：血量归零结束本局，cause 区分是打不过还是广告次数用尽 */
  failRun(input: RunFailInput): void {
    this.emit('run_fail', this.endProps(input, { failNode: input.failNode, cause: input.cause }));
  }

  /** 广告结果：四个广告位每次申请都记一条，rewarded 表示是否真正发奖 */
  adResult(input: AdResultInput): void {
    this.emit('ad_result', {
      placement: input.placement,
      result: input.result,
      rewarded: !!input.rewarded,
      durationMs: Math.max(0, Math.round(input.durationMs)),
      roundIndex: Math.max(1, Math.round(input.roundIndex)),
    });
  }

  /** 主动发一批；调用方无需 await，失败会留在队列里等下次 */
  async flush(): Promise<void> {
    if (this.disposed || this.sending) return;
    if (!this.telemetry || !this.pending.length) return;
    if (this.clock() < this.nextAllowedAt) return;

    this.sending = true;
    const batch = this.pending.slice(0, 50);
    try {
      const res: TraceSendResult = await this.telemetry.send(batch);
      this.pending.splice(0, batch.length);
      this.failCount = 0;
      this.nextAllowedAt = 0;
      this.persist();
      if (res && res.dropped && res.dropped.length) {
        this.log(`[track] 服务端丢弃 ${res.dropped.length} 条，首条原因 ${res.dropped[0].reason}`);
      }
    } catch (e: any) {
      this.failCount += 1;
      const backoffMs = Math.min(2 ** Math.min(this.failCount, 5) * 1000, 30000);
      this.nextAllowedAt = this.clock() + backoffMs;
      this.log(`[track] 上报失败(${this.failCount})，${backoffMs}ms 后重试：${String(e?.message ?? e)}`);
      this.persist();
    } finally {
      this.sending = false;
      this.schedule();
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.persist();
  }

  /** 关界面时调用：尽量把队列发完再停定时器，发不完的留本地下次补发 */
  async close(): Promise<void> {
    await this.flush();
    this.dispose();
  }

  // ---------- 内部 ----------

  private emit(event: TraceEventName, props: Record<string, unknown>): void {
    if (!this.runId) return;
    const ev: TraceEvent = {
      event,
      runId: this.runId,
      seq: (this.seq += 1),
      ts: this.clock(),
      ver: this.ver,
      props: Object.assign({ platform: this.platform }, props),
    };
    this.pending.push(ev);
    if (this.pending.length > this.maxPending) this.pending.splice(0, this.pending.length - this.maxPending);
    this.log(`[track] ${event} #${ev.seq}`, props);
    this.persist();
    if (this.pending.length >= this.flushEvery) void this.flush();
    else this.schedule();
  }

  private endProps(input: RunEndInput, extra: Record<string, unknown>): Record<string, unknown> {
    const duration = input.durationMs ?? (this.runStartedAt ? this.clock() - this.runStartedAt : 0);
    return Object.assign(
      {
        difficulty: this.runDifficulty,
        node: input.node,
        turns: input.turns,
        durationMs: Math.max(0, Math.round(duration)),
        hp: input.hp,
        maxHp: input.maxHp,
        deck: input.deck,
      },
      extra,
    );
  }

  private schedule(): void {
    if (this.disposed || this.timer) return;
    const wait = Math.max(1000, Math.min(this.flushIntervalMs, 60 * 1000));
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, wait);
  }

  /** 待发队列落本地：微信侧 wx.setStorageSync，编辑器侧内存 */
  private persist(): void {
    if (!this.storage) return;
    try {
      if (!this.pending.length) {
        this.storage.remove(PENDING_KEY);
        return;
      }
      this.storage.set(PENDING_KEY, JSON.stringify(this.pending.slice(-this.maxPending)));
    } catch (e) {
      /* 存储异常不致命 */
    }
  }

  private restore(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.get(PENDING_KEY);
      if (!raw) return;
      const list = JSON.parse(raw);
      if (Array.isArray(list)) this.pending = list.filter(isTraceEvent).slice(-this.maxPending);
      if (this.pending.length) this.log(`[track] 恢复待发 ${this.pending.length} 条`);
    } catch (e) {
      this.pending = [];
    }
  }
}

function isTraceEvent(v: any): v is TraceEvent {
  return !!v && typeof v.event === 'string' && typeof v.runId === 'string' && Number.isFinite(v.seq) && Number.isFinite(v.ts);
}

function makeRunId(ts: number): string {
  const t = ts.toString(36);
  const r = Math.floor(Math.random() * 0x10000).toString(36);
  return `r${t}${('00' + r).slice(-3)}`;
}
