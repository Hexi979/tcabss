/**
 * 资源包加载器（T14）：两段式加载 + 版本号缓存 + 弱网/断网回退。
 *
 * 段落划分（对应 art-pack.json）：第 0 节点前 art-p1、第 4 节点前 art-p2、第 8 节点前 art-remote。
 * 每段策略：本地分包优先 → 远程包按版本号拉取 → 失败重试一次 → 仍失败则回退主包内置资源并降级。
 * 版本号命中缓存时跳过下载（对应「缓存版本号」），版本变化才重新拉。
 */
import type { IBundleHost, IVersionStore } from '../platform/types';

export type BundleKind = 'subpackage' | 'remote' | 'builtin';
export type BundleState = 'idle' | 'loading' | 'ready' | 'cache-hit' | 'fallback' | 'failed';

export interface BundleSpec {
  name: string;
  kind: BundleKind;
  /** 从第几节点开始需要它；0 表示启动即需要 */
  fromNode: number;
  /** 远程包必填：对象存储/CDN 根地址 */
  baseUrl?: string;
  /** 远程包必填：远端版本号（manifest 里的 version） */
  version?: string;
}

export interface BundleEvent {
  name: string;
  state: BundleState;
  attempts: number;
  elapsedMs: number;
  error?: string;
}

export interface BundleLoaderOptions {
  host: IBundleHost;
  store: IVersionStore;
  specs: BundleSpec[];
  /** 单次加载超时，默认 8s；重试用 retryTimeoutMs */
  timeoutMs?: number;
  retryTimeoutMs?: number;
  /** 弱网/断网降级回调：宿主可以在这里把 HUD 切成占位图 */
  onEvent?: (e: BundleEvent) => void;
  log?: (...args: any[]) => void;
}

export class BundleLoader {
  private readonly host: IBundleHost;
  private readonly store: IVersionStore;
  private readonly specs: BundleSpec[];
  private readonly timeoutMs: number;
  private readonly retryTimeoutMs: number;
  private readonly onEvent?: (e: BundleEvent) => void;
  private readonly log: (...args: any[]) => void;
  private readonly states = new Map<string, BundleState>();
  private readonly events: BundleEvent[] = [];
  /** 同一个包正在加载时复用同一个 Promise，杜绝并发 preload 各自 loadBundle 一次 */
  private readonly inflight = new Map<string, Promise<BundleEvent>>();

  constructor(opts: BundleLoaderOptions) {
    this.host = opts.host;
    this.store = opts.store;
    this.specs = opts.specs;
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.retryTimeoutMs = opts.retryTimeoutMs ?? 12000;
    this.onEvent = opts.onEvent;
    this.log = opts.log ?? (() => {});
    for (const s of this.specs) this.states.set(s.name, 'idle');
  }

  get history(): BundleEvent[] {
    return this.events.slice();
  }

  stateOf(name: string): BundleState {
    return this.states.get(name) ?? 'idle';
  }

  /** 进入第 node 节点前，把 fromNode <= node 且未就绪的包按顺序补齐 */
  async preloadForNode(node: number): Promise<BundleEvent[]> {
    const pending = this.specs.filter((s) => s.fromNode <= node && this.states.get(s.name) === 'idle');
    const done: BundleEvent[] = [];
    for (const spec of pending) {
      done.push(await this.loadOne(spec));
    }
    return done;
  }

  private emit(e: BundleEvent): BundleEvent {
    this.states.set(e.name, e.state);
    this.events.push(e);
    this.onEvent?.(e);
    this.log(`[bundle] ${e.name} -> ${e.state}（第 ${e.attempts} 次，${e.elapsedMs}ms）${e.error ? ` 原因 ${e.error}` : ''}`);
    return e;
  }

  private loadOne(spec: BundleSpec): Promise<BundleEvent> {
    const running = this.inflight.get(spec.name);
    if (running) return running;
    const p = this.doLoad(spec).finally(() => this.inflight.delete(spec.name));
    this.inflight.set(spec.name, p);
    return p;
  }

  private async doLoad(spec: BundleSpec): Promise<BundleEvent> {
    const started = Date.now();
    // 先占位，避免节点 0 与节点 3 并发 preload 时同一个包被 loadBundle 两次
    this.states.set(spec.name, 'loading');
    let cached: { version: string; baseUrl: string } | null = null;
    try {
      cached = await this.store.get(spec.name);
    } catch {
      cached = null;
    }

    // 版本号命中：本地已经有这版，直接走宿主加载（不再产生下载）
    const versionMatched = !!(cached && spec.version && cached.version === spec.version && cached.baseUrl === (spec.baseUrl ?? ''));
    if (versionMatched) {
      try {
        if (spec.kind === 'subpackage') await this.host.loadSubpackage(spec.name, { version: spec.version, timeoutMs: this.timeoutMs });
        else if (spec.kind === 'remote') await this.host.loadRemote(spec.name, spec.baseUrl ?? '', { version: spec.version ?? '', timeoutMs: this.timeoutMs });
        else await this.host.loadBuiltin(spec.name);
        return this.emit({ name: spec.name, state: 'cache-hit', attempts: 1, elapsedMs: Date.now() - started });
      } catch (e) {
        // 缓存索引说命中但本地已失效：删掉索引，落回正常下载路径
        this.log(`[bundle] ${spec.name} 缓存失效，重新拉取：${(e as Error).message}`);
        try {
          await this.store.remove(spec.name);
        } catch {
          /* 索引删不掉不影响主流程 */
        }
      }
    }

    const attempts = [this.timeoutMs, this.retryTimeoutMs];
    let lastError = '';
    for (let i = 0; i < attempts.length; i += 1) {
      try {
        if (spec.kind === 'subpackage') {
          await this.host.loadSubpackage(spec.name, { version: spec.version, timeoutMs: attempts[i] });
        } else if (spec.kind === 'remote') {
          await this.host.loadRemote(spec.name, spec.baseUrl ?? '', { version: spec.version ?? '', timeoutMs: attempts[i] });
        } else {
          await this.host.loadBuiltin(spec.name);
        }
        if (spec.kind === 'remote' && spec.version && spec.baseUrl) {
          await this.store.set(spec.name, { version: spec.version, baseUrl: spec.baseUrl }).catch(() => undefined);
        }
        return this.emit({ name: spec.name, state: 'ready', attempts: i + 1, elapsedMs: Date.now() - started });
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        this.log(`[bundle] ${spec.name} 第 ${i + 1} 次失败：${lastError}`);
      }
    }

    // 两次都失败 → 回退主包内置资源；回退也失败才算彻底失败
    try {
      await this.host.loadBuiltin(spec.name);
      return this.emit({ name: spec.name, state: 'fallback', attempts: attempts.length, elapsedMs: Date.now() - started, error: lastError });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return this.emit({
        name: spec.name,
        state: 'failed',
        attempts: attempts.length,
        elapsedMs: Date.now() - started,
        error: `${lastError} / 回退失败：${msg}`,
      });
    }
  }
}

/** 默认分段方案：与 assets/art/ARTPACK.md 的加载时机一致 */
export function defaultBundleSpecs(baseUrl: string, versions: Record<string, string> = {}): BundleSpec[] {
  return [
    // 首屏 UI 与通用控件，启动即需要；放在独立分包只为把主包压回 1.85MB
    { name: 'art-main', kind: 'subpackage', fromNode: 0, version: versions['art-main'] },
    { name: 'art-p1', kind: 'subpackage', fromNode: 0, version: versions['art-p1'] },
    { name: 'art-p2', kind: 'subpackage', fromNode: 4, version: versions['art-p2'] },
    // 版本号缺失时不要瞎填：交给引擎按自己的 settings 拼 config.<ver>.json
    { name: 'art-remote', kind: 'remote', fromNode: 8, baseUrl, version: versions['art-remote'] },
  ];
}
