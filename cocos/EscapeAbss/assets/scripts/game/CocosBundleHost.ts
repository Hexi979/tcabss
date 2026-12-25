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

    async loadSubpackage(name: string, opts: { version?: string; timeoutMs: number }): Promise<void> {
        this.log(`分包 ${name} 开始加载${opts.version ? `（v${opts.version}）` : ''}`);
        await this.preloadWechatSubpackage(name);
        try {
            await this.load(name, opts);
        } catch (err) {
            await this.diagnoseWechatPackage(name, err);
            throw err;
        }
    }

    /**
     * 真机偶发 wx.loadSubpackage 已 success，但 config.json 尚未可被文件系统读取。
     * 这里先主动加载并等待文件可见，避免引擎紧接着读配置直接进入回退。
     */
    private async preloadWechatSubpackage(name: string): Promise<void> {
        const wxApi = (globalThis as any).wx;
        if (!wxApi || typeof wxApi.loadSubpackage !== 'function') return;

        await new Promise<void>((resolve) => {
            let settled = false;
            const finish = () => {
                if (!settled) {
                    settled = true;
                    resolve();
                }
            };
            try {
                const task = wxApi.loadSubpackage({
                    name,
                    success: () => {
                        this.log(`微信分包 ${name} loadSubpackage success`);
                        finish();
                    },
                    fail: (res: any) => {
                        this.log(`微信分包 ${name} loadSubpackage fail: ${res?.errMsg || res}`);
                        finish();
                    },
                });
                if (task && typeof task.onProgressUpdate === 'function') {
                    task.onProgressUpdate(() => undefined);
                }
            } catch (e) {
                this.log(`微信分包 ${name} loadSubpackage 异常：${e?.message || e}`);
                finish();
            }
            setTimeout(finish, 8000);
        });

        const configPath = `subpackages/${name}/config.json`;
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
            if (this.wechatFileExists(configPath)) return;
            await new Promise((resolve) => setTimeout(resolve, 250));
        }
        this.log(`微信分包 ${name} 等待 ${configPath} 可见超时`);
    }

    private wechatFileExists(path: string): boolean {
        const wxApi = (globalThis as any).wx;
        const fs = wxApi?.getFileSystemManager?.();
        if (!fs || typeof fs.accessSync !== 'function') return true;
        try {
            fs.accessSync(path);
            return true;
        } catch {
            return false;
        }
    }

    private async diagnoseWechatPackage(name: string, err: unknown): Promise<void> {
        const wxApi = (globalThis as any).wx;
        const fs = wxApi?.getFileSystemManager?.();
        if (!fs || typeof fs.readdirSync !== 'function') return;
        const root = `subpackages/${name}`;
        try {
            const entries = fs.readdirSync(root);
            this.log(`[art-diag] ${root} entries=${JSON.stringify(entries)}`);
        } catch (e: any) {
            this.log(`[art-diag] ${root} readdir failed: ${e?.message || e}`);
        }
        try {
            const parentEntries = fs.readdirSync('subpackages');
            this.log(`[art-diag] subpackages entries=${JSON.stringify(parentEntries)}`);
        } catch (e: any) {
            this.log(`[art-diag] subpackages readdir failed: ${e?.message || e}`);
        }
        this.log(`[art-diag] ${name} load error: ${(err as any)?.message || err}`);
    }

    private loadUrl(url: string, opts: { version?: string; timeoutMs: number }): Promise<void> {
        return withTimeout(
            new Promise<void>((resolve, reject) => {
                const options: AssetManager.LoadBundleOptions = opts.version ? { version: opts.version } : {};
                assetManager.loadBundle(url, options, (err: Error | null, bundle: AssetManager.Bundle) => {
                    if (err) reject(err);
                    else if (!bundle) reject(new Error(`bundle ${url} 为空`));
                    else resolve();
                });
            }),
            opts.timeoutMs,
            `bundle ${url}`,
        );
    }

    loadRemote(name: string, baseUrl: string, opts: { version: string; timeoutMs: number }): Promise<void> {
        // 直接传远程绝对 URL，避免 settings 未注入时退化成 assets/<name> 的本地读文件。
        const root = baseUrl.replace(/\/+$/, '');
        const url = root ? `${root}/remote/${name}` : name;
        this.log(`远程包 ${name} 开始下载（v${opts.version}）`);
        return this.loadUrl(url, { version: opts.version, timeoutMs: opts.timeoutMs });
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
