"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CloudAdapter = void 0;
/**
 * CloudAdapter：ICloudPort / IConfigPort / IRankPort 的唯一实现入口。
 * 只在这里出现 wx.cloud.callFunction；换宿主（tcb 验证通道、本地假服务）只替换 CallFn。
 */
const types_1 = require("./types");
const FN = {
    save: 'save',
    config: 'config',
    profile: 'profile',
    rank: 'rank',
};
const RETRYABLE = new Set([5001, 5002]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class CloudAdapter {
    constructor(call, opts = {}) {
        this.call = call;
        this.timeoutMs = opts.timeoutMs ?? 8000;
        this.retries = opts.retries ?? 2;
        this.log = opts.log ?? (() => { });
    }
    /** 小游戏运行时：从全局 wx 取通道；非微信环境返回 null，由调用方回退 Fake */
    static fromWx(opts = {}) {
        const g = typeof globalThis !== 'undefined' ? globalThis : undefined;
        const cloud = g && g.wx && g.wx.cloud;
        if (!cloud || typeof cloud.callFunction !== 'function')
            return null;
        const call = (name, data) => cloud.callFunction({ name, data }).then((res) => (res && res.result !== undefined ? res.result : res));
        return new CloudAdapter(call, opts);
    }
    async invoke(fn, action, data) {
        let lastError;
        for (let attempt = 0; attempt <= this.retries; attempt += 1) {
            try {
                const raw = await this.withTimeout(this.call(fn, Object.assign({ action }, data)));
                const envelope = unwrap(raw);
                if (envelope.code !== 0)
                    throw toError(envelope);
                return envelope.data;
            }
            catch (e) {
                lastError = e;
                const retryable = e instanceof types_1.CloudError ? RETRYABLE.has(e.code) : isTransportError(e);
                if (!retryable || attempt === this.retries)
                    break;
                this.log(`[cloud] retry ${fn}.${action} attempt=${attempt + 1}`);
                await sleep(300 * (attempt + 1));
            }
        }
        throw lastError;
    }
    withTimeout(p) {
        if (!this.timeoutMs)
            return p;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new types_1.CloudError(-1, `调用超时 ${this.timeoutMs}ms`)), this.timeoutMs);
            p.then((v) => {
                clearTimeout(timer);
                resolve(v);
            }, (e) => {
                clearTimeout(timer);
                reject(e);
            });
        });
    }
    // ---- ICloudPort：整份存档读写 ----
    async read() {
        return this.invoke(FN.save, 'save.get', {});
    }
    async write(input) {
        const payload = typeof input.payload === 'string' ? input.payload : JSON.stringify(input.payload);
        try {
            return await this.invoke(FN.save, 'save.put', {
                schemaVersion: input.schemaVersion,
                payload,
                clientUpdatedAt: input.clientUpdatedAt,
            });
        }
        catch (e) {
            if (e instanceof types_1.CloudError && e.code === 1009 && e.data && e.data.serverSave) {
                throw new types_1.CloudConflictError({ serverSave: e.data.serverSave });
            }
            throw e;
        }
    }
    async remove() {
        await this.invoke(FN.save, 'save.delete', {});
    }
    // ---- IConfigPort ----
    /**
     * 启动一口价：一次拿到赛季、服务器时间与整份配置，替代原先的 ping + config.get + config.get。
     * 配置未发布时 config 为 null，由上层用缓存兜底。
     */
    async boot() {
        const res = await this.invoke(FN.config, 'boot.get', {});
        return {
            serverTime: res.serverTime,
            seasonId: res.seasonId,
            config: res.config ?? null,
        };
    }
    async fetchManifest(cache) {
        const data = cache ? { version: cache.version, hash: cache.hash } : {};
        try {
            const res = await this.invoke(FN.config, 'config.get', data);
            if (res && res.notModified)
                return { status: 'notModified', version: res.version, hash: res.hash };
            return {
                status: 'ok',
                manifest: {
                    version: res.version,
                    hash: res.hash,
                    payload: res.payload,
                    publishedAt: res.publishedAt,
                    rolloutPercent: res.rolloutPercent,
                },
            };
        }
        catch (e) {
            if (e instanceof types_1.CloudError && e.code === 2001)
                return { status: 'none' };
            throw e;
        }
    }
    async download(hash) {
        // 云开发把整份 payload 内联在 config.get；带 hash 时若命中会返回 notModified，故此处不带缓存参数
        const res = await this.invoke(FN.config, 'config.get', { expectHash: hash });
        if (res.hash && res.hash !== hash)
            throw new types_1.CloudError(2002, '配置版本已变化');
        return res.payload;
    }
    // ---- IRankPort ----
    async submit(boardId, report) {
        const data = Object.assign({ boardId }, report);
        const res = await this.invoke(FN.rank, 'rank.submit', data);
        return res;
    }
    /**
     * 一局一次提交多个榜：把多次往返合成 1 次。
     * 单榜失败不影响其它榜，调用方按 boardId 对回结果。
     */
    async submitMany(boardIds, report) {
        const data = Object.assign({ boardIds }, report);
        return this.invoke(FN.rank, 'rank.submitMany', data);
    }
    async list(boardId, limit, cursor) {
        const res = await this.invoke(FN.rank, 'rank.list', {
            boardId,
            limit: limit ?? 20,
            cursor: cursor ?? '',
        });
        return res;
    }
    async self(boardId) {
        return this.invoke(FN.rank, 'rank.self', { boardId });
    }
    /** 启动阶段用：一次拿服务器时间、配置版本、赛季 */
    async ping() {
        return this.invoke(FN.save, 'ping', {});
    }
    // ---- IProfilePort：账号与个人信息 ----
    /** 注销账号：删除本人存档、榜单记录、玩家档案及本人频控计数 */
    async deleteAccount() {
        return this.invoke(FN.profile, 'profile.deleteAccount', {});
    }
}
exports.CloudAdapter = CloudAdapter;
function unwrap(raw) {
    if (raw && raw.result !== undefined && raw.code === undefined)
        return raw.result;
    return raw;
}
function toError(env) {
    return new types_1.CloudError(env.code, env.msg, env.data);
}
function isTransportError(e) {
    if (!e)
        return false;
    if (e instanceof types_1.CloudError)
        return false;
    const msg = String(e.message || e);
    return /timeout|超时|network|request:fail|socket|ECONN/i.test(msg);
}
