import { BootPayload, IConfigPort } from '../platform/types';

export interface ConfigCache {
  version: string;
  hash: string;
  payload: string;
  /** 落缓存时间，用于判断热度；老缓存没有这个字段，按过期处理 */
  savedAt?: number;
  seasonId?: string;
}

export interface ConfigCacheStore {
  load(): ConfigCache | null;
  save(cache: ConfigCache): void;
}

export interface BootResult {
  source: 'remote' | 'cache' | 'bundled';
  version: string;
  hash: string;
  config: any;
  seasonId?: string;
  serverTime?: number;
  elapsedMs: number;
  /** 本次是直接吃缓存启动、云端校验在后台跑（首屏不等网络） */
  refreshing?: boolean;
}

export interface BootDeps {
  config: IConfigPort;
  cache: ConfigCacheStore;
  /** 随包内置的兜底配置，远端与缓存都没有时用 */
  bundled?: { version: string; payload: string };
  /** boot.get 一口价，有则优先走它，启动只需一次往返 */
  boot?: () => Promise<BootPayload>;
  ping?: () => Promise<{ serverTime: number; seasonId: string; configVersion: string }>;
  /** 缓存多久内直接开局、云端校验放后台；默认 30 分钟，0 表示不启用 */
  cacheTtlMs?: number;
  /** boot.get 失败后的重试间隔，默认 800ms；0 表示不等待（测试用） */
  retryDelayMs?: number;
  log?: (...args: any[]) => void;
}

/** 启动：缓存够新就直接开局（云端校验后台跑）→ 否则 boot.get 一次拉完 → 否则 ping + 清单 + 下载 */
export class BootService {
  constructor(private readonly deps: BootDeps) {}

  async boot(): Promise<BootResult> {
    const started = now();
    const log = this.deps.log ?? (() => {});
    const cached = this.deps.cache.load();

    if (this.deps.boot) {
      // 缓存够新：先开局，云端校验丢后台，首屏 0 等待
      const ttl = this.deps.cacheTtlMs === undefined ? DEFAULT_CACHE_TTL : this.deps.cacheTtlMs;
      if (cached && ttl > 0 && cached.savedAt && now() - cached.savedAt < ttl) {
        const age = now() - cached.savedAt;
        log(`[boot] 缓存 ${cached.version} 还新鲜（${Math.round(age / 1000)}s 前），先开局，云端校验后台跑`);
        this.refreshInBackground(log);
        const res = this.finish('cache', cached.version, cached.hash, cached.payload, cached.seasonId, undefined, started);
        res.refreshing = true;
        return res;
      }

      const payload = await this.fetchBootWithRetry(log);
      if (!payload) {
        return this.fromFallback(undefined, undefined, started, '启动接口不可用（限流或网络异常）');
      }
      log(`[boot] boot.get ok season=${payload.seasonId} version=${payload.config ? payload.config.version : '-'}`);
      if (!payload.config) {
        return this.fromFallback(payload.seasonId, payload.serverTime, started, '远端没有已发布配置');
      }
      const remote = payload.config;
      if (cached && cached.version === remote.version && cached.hash === remote.hash) {
        return this.finish('cache', cached.version, cached.hash, cached.payload, payload.seasonId, payload.serverTime, started);
      }
      this.deps.cache.save({ version: remote.version, hash: remote.hash, payload: remote.payload, savedAt: now(), seasonId: payload.seasonId });
      log(`[boot] 拉取配置 ${remote.version} (${remote.payload.length}B)`);
      return this.finish('remote', remote.version, remote.hash, remote.payload, payload.seasonId, payload.serverTime, started);
    }

    let seasonId: string | undefined;
    let serverTime: number | undefined;

    if (this.deps.ping) {
      const p = await this.deps.ping();
      seasonId = p.seasonId;
      serverTime = p.serverTime;
      log(`[boot] ping ok season=${p.seasonId} version=${p.configVersion}`);
    }

    const result = await this.deps.config.fetchManifest(cached ? { version: cached.version, hash: cached.hash } : undefined);

    if (result.status === 'none') return this.fromFallback(seasonId, serverTime, started, '远端没有已发布配置');
    if (result.status === 'notModified') {
      if (!cached) throw new Error('云端返回 notModified 但本地无缓存');
      log(`[boot] 配置未变 ${cached.version}`);
      return this.finish('cache', cached.version, cached.hash, cached.payload, seasonId, serverTime, started);
    }

    const { manifest } = result;
    const payload = await this.deps.config.download(manifest.hash);
    this.deps.cache.save({ version: manifest.version, hash: manifest.hash, payload, savedAt: now(), seasonId });
    log(`[boot] 拉取配置 ${manifest.version} (${payload.length}B)`);
    return this.finish('remote', manifest.version, manifest.hash, payload, seasonId, serverTime, started);
  }

  /**
   * boot.get 失败先退避重试一次；仍失败返回 null，交给 fromFallback 吃缓存/随包配置。
   * 真机踩过：连续快速重开触发云函数“请求过于频繁”，一次失败就把整个开局流程中断。
   */
  private async fetchBootWithRetry(log: (...args: any[]) => void): Promise<BootPayload | null> {
    const boot = this.deps.boot!;
    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await boot();
      } catch (e: any) {
        lastError = String(e?.message ?? e);
        if (attempt === 0) {
          const wait = this.deps.retryDelayMs === undefined ? 800 : this.deps.retryDelayMs;
          log(`[boot] boot.get 第 1 次失败：${lastError}，${wait}ms 后重试`);
          if (wait > 0) await sleep(wait);
        }
      }
    }
    log(`[boot] boot.get 重试仍失败：${lastError}`);
    return null;
  }

  /** 后台校验：不阻塞首屏，失败只记日志；拉到新版本就刷缓存，下次启动生效 */
  private refreshInBackground(log: (...args: any[]) => void): void {
    const boot = this.deps.boot;
    if (!boot) return;
    Promise.resolve()
      .then(() => boot())
      .then((payload) => {
        if (!payload.config) {
          log('[boot] 后台校验：远端无已发布配置');
          return;
        }
        const remote = payload.config;
        const cached = this.deps.cache.load();
        this.deps.cache.save({
          version: remote.version,
          hash: remote.hash,
          payload: remote.payload,
          savedAt: now(),
          seasonId: payload.seasonId,
        });
        if (!cached || cached.hash !== remote.hash) {
          log(`[boot] 后台校验：发现新版本 ${remote.version}，下次启动生效`);
        } else {
          log(`[boot] 后台校验：${remote.version} 已是最新`);
        }
      })
      .catch((e) => log(`[boot] 后台校验失败 ${(e as any)?.message || e}`));
  }

  private fromFallback(seasonId?: string, serverTime?: number, started = now(), reason = ''): BootResult {
    const cached = this.deps.cache.load();
    if (cached) {
      if (reason) (this.deps.log ?? (() => {}))(`[boot] ${reason}，用本地缓存 ${cached.version}`);
      return this.finish('cache', cached.version, cached.hash, cached.payload, seasonId, serverTime, started);
    }
    if (this.deps.bundled) {
      (this.deps.log ?? (() => {}))(`[boot] ${reason}，用随包配置`);
      return this.finish('bundled', this.deps.bundled.version, 'bundled', this.deps.bundled.payload, seasonId, serverTime, started);
    }
    throw new Error('没有任何可用配置');
  }

  private finish(
    source: BootResult['source'],
    version: string,
    hash: string,
    payload: string,
    seasonId: number | undefined | string,
    serverTime: number | undefined,
    started: number,
  ): BootResult {
    let config: any;
    try {
      config = JSON.parse(payload);
    } catch (e) {
      throw new Error(`配置不是合法 JSON: ${(e as Error).message}`);
    }
    return {
      source,
      version,
      hash,
      config,
      seasonId: seasonId as string | undefined,
      serverTime,
      elapsedMs: now() - started,
    };
  }
}

function now(): number {
  return typeof Date !== 'undefined' ? Date.now() : 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const DEFAULT_CACHE_TTL = 30 * 60 * 1000;
