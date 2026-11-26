"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FakeService = void 0;
const ok = (data) => ({
    code: 0,
    msg: 'ok',
    data,
    requestId: 'fake',
    serverTime: Date.now(),
});
const fail = (code, msg, data = {}) => ({
    code,
    msg,
    data,
    requestId: 'fake',
    serverTime: Date.now(),
});
const TIER_WEIGHT = { 1: 1 };
class FakeService {
    constructor(opts = {}) {
        this.now = 0;
        this.saves = new Map();
        this.entries = [];
        /** 交给 CloudAdapter 的 CallFn */
        this.transport = async (name, data) => {
            const action = String(data.action || '');
            const key = `${name}.${action}`;
            switch (key) {
                case 'save.ping':
                    return ok({
                        serverTime: this.now,
                        env: 'fake',
                        configVersion: this.config ? this.config.version : '',
                        seasonId: this.seasonId,
                        openid: this.openid,
                    });
                case 'save.save.get':
                    return ok(this.readSave());
                case 'save.save.put':
                    return this.putSave(data);
                case 'save.save.delete':
                    this.saves.delete(this.openid);
                    return ok({ deleted: true });
                case 'config.config.get':
                    return this.getConfig(data);
                case 'config.boot.get':
                    return ok({
                        serverTime: this.now,
                        seasonId: this.seasonId,
                        openid: this.openid,
                        config: this.config ? Object.assign({}, this.config) : null,
                    });
                case 'rank.rank.submit':
                    return this.submitRank(data);
                case 'rank.rank.submitMany': {
                    const boardIds = Array.isArray(data.boardIds) ? data.boardIds : [];
                    const results = boardIds.map((boardId) => {
                        const res = this.submitRank(Object.assign({}, data, { boardId }));
                        if (res.code === 0)
                            return Object.assign({ boardId }, res.data);
                        return { boardId, code: res.code, msg: res.msg };
                    });
                    return ok({ results, submitted: results.length, failed: results.filter((r) => r.code).length });
                }
                case 'rank.rank.list':
                    return this.listRank(data);
                case 'rank.rank.self':
                    return this.selfRank(data);
                case 'profile.profile.deleteAccount': {
                    const entries = this.entries.filter((e) => e.openid === this.openid).length;
                    this.entries = this.entries.filter((e) => e.openid !== this.openid);
                    this.saves.delete(this.openid);
                    return ok({ deleted: { entries, save: true, player: true, rateLimits: 0 } });
                }
                default:
                    return fail(1001, `unknown action ${key}`);
            }
        };
        this.openid = opts.openid ?? 'fake-openid';
        this.seasonId = opts.seasonId ?? '20261202';
        this.now = opts.startAt ?? Date.now();
        const published = opts.published === null
            ? null
            : opts.published ?? { version: 'v1', payload: JSON.stringify({ source: 'fake', cards: 32 }) };
        this.config = published
            ? {
                version: published.version,
                payload: published.payload,
                hash: `h-${published.version}`,
                publishedAt: this.now,
                rolloutPercent: 100,
            }
            : null;
    }
    readSave() {
        const doc = this.saves.get(this.openid);
        if (!doc)
            return { exists: false, serverTime: this.now };
        return { exists: true, save: Object.assign({}, doc), serverTime: this.now };
    }
    putSave(data) {
        const schemaVersion = Number(data.schemaVersion);
        const payload = String(data.payload);
        const clientUpdatedAt = Number(data.clientUpdatedAt);
        if (schemaVersion !== 1)
            return fail(1003, '存档版本不支持');
        if (payload.length > 8192)
            return fail(1004, '存档过大');
        const existing = this.saves.get(this.openid);
        if (existing && clientUpdatedAt < existing.clientUpdatedAt) {
            return fail(1009, '存档冲突', { serverSave: Object.assign({}, existing) });
        }
        const prev = existing
            ? { prevPayload: existing.payload, prevSchemaVersion: existing.schemaVersion, prevUpdatedAt: existing.updatedAt }
            : {};
        const doc = Object.assign({ schemaVersion, payload, updatedAt: this.now, clientUpdatedAt }, prev);
        this.saves.set(this.openid, doc);
        return ok({ updatedAt: doc.updatedAt });
    }
    getConfig(data) {
        if (!this.config)
            return fail(2001, '配置尚未发布');
        if (data.version === this.config.version && data.hash === this.config.hash) {
            return ok({ notModified: true, version: this.config.version, hash: this.config.hash });
        }
        return ok(Object.assign({ notModified: false }, this.config));
    }
    pointOf(d) {
        const difficulty = Number(d.difficulty);
        const node = Number(d.node);
        const hp = Number(d.hp);
        const maxHp = Number(d.maxHp);
        const progress = Math.min(1, node / 12);
        const hpRatio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
        const w = TIER_WEIGHT[difficulty] ?? 1;
        return Math.round(100 * w * (0.65 * progress + 0.35 * hpRatio) + (node >= 12 ? 10 : 0));
    }
    metricOf(_boardId, d) {
        return Number(d.durationMs);
    }
    less(_boardId, a, b) {
        // 通关时长越小越好
        return a < b;
    }
    submitRank(data) {
        const boardId = String(data.boardId);
        const runId = String(data.runId);
        if (this.entries.some((e) => e.boardId === boardId && e.runId === runId))
            return fail(3003, '重复提交');
        const metric = this.metricOf(boardId, data);
        const mine = this.entries.find((e) => e.boardId === boardId);
        let accepted = false;
        if (!mine)
            accepted = true;
        else if (this.less(boardId, metric, mine.metric)) {
            this.entries = this.entries.filter((e) => !(e.boardId === boardId && e.openid === this.openid));
            accepted = true;
        }
        if (accepted) {
            this.entries.push({
                boardId,
                openid: this.openid,
                seasonId: this.seasonId,
                metric,
                point: this.pointOf(data),
                difficulty: Number(data.difficulty),
                node: Number(data.node),
                runId,
            });
        }
        const sorted = this.sorted(boardId);
        const idx = sorted.findIndex((e) => e.boardId === boardId);
        return ok({
            accepted,
            point: this.pointOf(data),
            best: mine && !accepted ? mine.metric : metric,
            rank: idx >= 0 ? idx + 1 : 0,
            reason: accepted ? '' : 'notBest',
        });
    }
    sorted(boardId) {
        return this.entries
            .filter((e) => e.boardId === boardId)
            .sort((a, b) => (this.less(boardId, a.metric, b.metric) ? -1 : 1));
    }
    listRank(data) {
        const boardId = String(data.boardId);
        const limit = Math.min(Number(data.limit ?? 20), 50);
        const skip = Number(data.cursor || 0) || 0;
        const all = this.sorted(boardId);
        const items = all.slice(skip, skip + limit).map((e, i) => ({
            rank: skip + i + 1,
            code: '旅人 0001',
            metric: e.metric,
            difficulty: e.difficulty,
            node: e.node,
        }));
        return ok({
            boardId,
            items,
            total: all.length,
            nextCursor: skip + items.length < all.length ? String(skip + items.length) : '',
        });
    }
    selfRank(data) {
        const boardId = String(data.boardId);
        const all = this.sorted(boardId);
        const idx = all.findIndex((e) => e.openid === this.openid);
        if (idx < 0)
            return ok({ rank: null, total: all.length, entry: null });
        return ok({
            rank: idx + 1,
            total: all.length,
            entry: { rank: idx + 1, code: '旅人 0001', metric: all[idx].metric, difficulty: all[idx].difficulty, node: all[idx].node },
        });
    }
}
exports.FakeService = FakeService;
