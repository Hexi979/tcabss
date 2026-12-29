"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BootService = void 0;
/** 启动：缓存够新就直接开局（云端校验后台跑）→ 否则 boot.get 一次拉完 → 否则 ping + 清单 + 下载 */
class BootService {
    constructor(deps) {
        this.deps = deps;
    }
    async boot() {
        const started = now();
        const log = this.deps.log ?? (() => { });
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
            const payload = await this.deps.boot();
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
        let seasonId;
        let serverTime;
        if (this.deps.ping) {
            const p = await this.deps.ping();
            seasonId = p.seasonId;
            serverTime = p.serverTime;
            log(`[boot] ping ok season=${p.seasonId} version=${p.configVersion}`);
        }
        const result = await this.deps.config.fetchManifest(cached ? { version: cached.version, hash: cached.hash } : undefined);
        if (result.status === 'none')
            return this.fromFallback(seasonId, serverTime, started, '远端没有已发布配置');
        if (result.status === 'notModified') {
            if (!cached)
                throw new Error('云端返回 notModified 但本地无缓存');
            log(`[boot] 配置未变 ${cached.version}`);
            return this.finish('cache', cached.version, cached.hash, cached.payload, seasonId, serverTime, started);
        }
        const { manifest } = result;
        const payload = await this.deps.config.download(manifest.hash);
        this.deps.cache.save({ version: manifest.version, hash: manifest.hash, payload, savedAt: now(), seasonId });
        log(`[boot] 拉取配置 ${manifest.version} (${payload.length}B)`);
        return this.finish('remote', manifest.version, manifest.hash, payload, seasonId, serverTime, started);
    }
    /** 后台校验：不阻塞首屏，失败只记日志；拉到新版本就刷缓存，下次启动生效 */
    refreshInBackground(log) {
        const boot = this.deps.boot;
        if (!boot)
            return;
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
            }
            else {
                log(`[boot] 后台校验：${remote.version} 已是最新`);
            }
        })
            .catch((e) => log(`[boot] 后台校验失败 ${e?.message || e}`));
    }
    fromFallback(seasonId, serverTime, started = now(), reason = '') {
        const cached = this.deps.cache.load();
        if (cached) {
            if (reason)
                (this.deps.log ?? (() => { }))(`[boot] ${reason}，用本地缓存 ${cached.version}`);
            return this.finish('cache', cached.version, cached.hash, cached.payload, seasonId, serverTime, started);
        }
        if (this.deps.bundled) {
            (this.deps.log ?? (() => { }))(`[boot] ${reason}，用随包配置`);
            return this.finish('bundled', this.deps.bundled.version, 'bundled', this.deps.bundled.payload, seasonId, serverTime, started);
        }
        throw new Error('没有任何可用配置');
    }
    finish(source, version, hash, payload, seasonId, serverTime, started) {
        let config;
        try {
            config = JSON.parse(payload);
        }
        catch (e) {
            throw new Error(`配置不是合法 JSON: ${e.message}`);
        }
        return {
            source,
            version,
            hash,
            config,
            seasonId: seasonId,
            serverTime,
            elapsedMs: now() - started,
        };
    }
}
exports.BootService = BootService;
function now() {
    return typeof Date !== 'undefined' ? Date.now() : 0;
}
const DEFAULT_CACHE_TTL = 30 * 60 * 1000;
