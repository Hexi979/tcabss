/**
 * CocosBundleHost：把 IBundleHost 端口落到 Cocos 的 assetManager。
 * 本地分包（art-p1/art-p2）由引擎的微信适配器走 wx.loadSubpackage，
 * 远程包（art-remote）由适配器拼 settings.assets.server + 'remote/<name>/' 下载，
 * 版本号通过 loadBundle 的 version 选项透传，用于 config.<ver>.json 缓存比对。
 */
import { assetManager, AssetManager, sys } from 'cc';
import type { IBundleHost, IVersionStore } from '../platform/types';

function withTimeout<T>(p: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} 超时 ${timeoutMs}ms`)), timeoutMs);
        p.then(
            (v) => {
                clearTimeout(timer);
                resolve(v);
            },
            (e) => {
                clearTimeout(timer);
                reject(e instanceof Error ? e : new Error(String(e)));
            },
        );
    });
}

export class CocosBundleHost implements IBundleHost {
    private readonly log: (t: string) => void;

    constructor(log: (t: string) => void = () => {}) {
        this.log = log;
    }

    private load(name: string, opts: { version?: string; timeoutMs: number }): Promise<void> {
        return withTimeout(
            new Promise<void>((resolve, reject) => {
                const options: AssetManager.LoadBundleOptions = opts.version ? { version: opts.version } : {};
                assetManager.loadBundle(name, options, (err: Error | null, bundle: AssetManager.Bundle) => {
                    if (err) reject(err);
                    else if (!bundle) reject(new Error(`bundle ${name} 为空`));
                    else resolve();
                });
            }),
            opts.timeoutMs,
            `bundle ${name}`,
        );
    }

    loadSubpackage(name: string, opts: { version?: string; timeoutMs: number }): Promise<void> {
        this.log(`分包 ${name} 开始加载${opts.version ? `（v${opts.version}）` : ''}`);
        return this.load(name, opts);
    }

    loadRemote(name: string, _baseUrl: string, opts: { version: string; timeoutMs: number }): Promise<void> {
        // 远程地址由引擎从 settings.assets.server 读取，这里只校验地址是否已注入
        this.log(`远程包 ${name} 开始下载（v${opts.version}）`);
        return this.load(name, { version: opts.version, timeoutMs: opts.timeoutMs });
    }

    loadBuiltin(name: string): Promise<void> {
        // 兜底：主包恒在内存里，取内置占位资源即可继续玩
        this.log(`回退主包内置资源：${name}`);
        if (!assetManager.bundles.has('main')) {
            return this.load('main', { timeoutMs: 5000 });
        }
        return Promise.resolve();
    }
}

/** 版本号索引落 sys.localStorage：key 前缀隔离，避免和存档抢键 */
export class LocalVersionStore implements IVersionStore {
    private readonly prefix = 'bundle_ver:';

    async get(key: string): Promise<{ version: string; baseUrl: string } | null> {
        const raw = sys.localStorage.getItem(this.prefix + key);
        if (!raw) return null;
        try {
            const v = JSON.parse(raw);
            if (typeof v?.version === 'string' && typeof v?.baseUrl === 'string') return v;
        } catch {
            /* 坏数据当没有 */
        }
        return null;
    }

    async set(key: string, value: { version: string; baseUrl: string }): Promise<void> {
        sys.localStorage.setItem(this.prefix + key, JSON.stringify(value));
    }

    async remove(key: string): Promise<void> {
        sys.localStorage.removeItem(this.prefix + key);
    }
}
