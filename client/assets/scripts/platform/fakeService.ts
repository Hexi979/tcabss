/**
 * 本地假服务：实现与云端同名 action 的最小语义，供离线开发与单元测试。
 * 它只为「platform 层 → app 流程」链路服务；真实契约以 server/tests 与云端为准。
 */
import { CloudEnvelope, CallFn } from './types';

interface SaveDoc {
  schemaVersion: number;
  payload: string;
  updatedAt: number;
  clientUpdatedAt: number;
  prevPayload?: string;
  prevSchemaVersion?: number;
  prevUpdatedAt?: number;
}

interface Entry {
  boardId: string;
  openid: string;
  seasonId: string;
  metric: number;
  point: number;
  difficulty: number;
  node: number;
  runId: string;
}

export interface FakeServiceOptions {
  openid?: string;
  seasonId?: string;
  startAt?: number;
  /** 预置一份已发布配置 */
  published?: { version: string; payload: string } | null;
}

const ok = <T>(data: T): CloudEnvelope<T> => ({
  code: 0,
  msg: 'ok',
  data,
  requestId: 'fake',
  serverTime: Date.now(),
});

const fail = (code: number, msg: string, data: any = {}): CloudEnvelope<any> => ({
  code,
  msg,
  data,
  requestId: 'fake',
  serverTime: Date.now(),
});

const TIER_WEIGHT: Record<number, number> = { 1: 1 };

export class FakeService {
  now = 0;
  private saves = new Map<string, SaveDoc>();
  private entries: Entry[] = [];
  private config: { version: string; payload: string; hash: string; publishedAt: number; rolloutPercent: number } | null;
  readonly openid: string;
  readonly seasonId: string;
  /** T15：假通道收到的埋点事件，测试里可直接断言链路 */
  readonly events: Array<Record<string, unknown>> = [];

  constructor(opts: FakeServiceOptions = {}) {
    this.openid = opts.openid ?? 'fake-openid';
    this.seasonId = opts.seasonId ?? '20261202';
    this.now = opts.startAt ?? Date.now();
    const published =
      opts.published === null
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

  /** 交给 CloudAdapter 的 CallFn */
  transport: CallFn = async (name: string, data: Record<string, unknown>) => {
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
        const boardIds = Array.isArray(data.boardIds) ? (data.boardIds as string[]) : [];
        const results = boardIds.map((boardId) => {
          const res = this.submitRank(Object.assign({}, data, { boardId }));
          if (res.code === 0) return Object.assign({ boardId }, res.data);
          return { boardId, code: res.code, msg: res.msg };
        });
        return ok({ results, submitted: results.length, failed: results.filter((r: any) => r.code).length });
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
      case 'log.log.push':
        return this.pushEvents(data);
      default:
        return fail(1001, `unknown action ${key}`);
    }
  };

  private readSave() {
    const doc = this.saves.get(this.openid);
    if (!doc) return { exists: false, serverTime: this.now };
    return { exists: true, save: Object.assign({}, doc), serverTime: this.now };
  }

  private putSave(data: Record<string, unknown>) {
    const schemaVersion = Number(data.schemaVersion);
    const payload = String(data.payload);
    const clientUpdatedAt = Number(data.clientUpdatedAt);
    if (schemaVersion !== 1) return fail(1003, '存档版本不支持');
    if (payload.length > 8192) return fail(1004, '存档过大');
    const existing = this.saves.get(this.openid);
    if (existing && clientUpdatedAt < existing.clientUpdatedAt) {
      return fail(1009, '存档冲突', { serverSave: Object.assign({}, existing) });
    }
    const prev = existing
      ? { prevPayload: existing.payload, prevSchemaVersion: existing.schemaVersion, prevUpdatedAt: existing.updatedAt }
      : {};
    const doc: SaveDoc = Object.assign(
      { schemaVersion, payload, updatedAt: this.now, clientUpdatedAt },
      prev,
    );
    this.saves.set(this.openid, doc);
    return ok({ updatedAt: doc.updatedAt });
  }

  private getConfig(data: Record<string, unknown>) {
    if (!this.config) return fail(2001, '配置尚未发布');
    if (data.version === this.config.version && data.hash === this.config.hash) {
      return ok({ notModified: true, version: this.config.version, hash: this.config.hash });
    }
    return ok(Object.assign({ notModified: false }, this.config));
  }

  private pointOf(d: Record<string, unknown>) {
    const difficulty = Number(d.difficulty);
    const node = Number(d.node);
    const hp = Number(d.hp);
    const maxHp = Number(d.maxHp);
    const progress = Math.min(1, node / 12);
    const hpRatio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
    const w = TIER_WEIGHT[difficulty] ?? 1;
    return Math.round(100 * w * (0.65 * progress + 0.35 * hpRatio) + (node >= 12 ? 10 : 0));
  }

  private metricOf(boardId: string, d: Record<string, unknown>) {
    if (boardId === 'deepest_node') return Number(d.node);
    if (boardId === 'season_point') return this.pointOf(d);
    return Number(d.durationMs);
  }

  private less(boardId: string, a: number, b: number) {
    // clear_time_dN 越小越好，deepest_node / season_point 越大越好
    return boardId.startsWith('clear_time') ? a < b : a > b;
  }

  private submitRank(data: Record<string, unknown>) {
    const boardId = String(data.boardId);
    const runId = String(data.runId);
    if (this.entries.some((e) => e.boardId === boardId && e.runId === runId)) return fail(3003, '重复提交');
    const metric = this.metricOf(boardId, data);
    const mine = this.entries.find((e) => e.boardId === boardId);
    let accepted = false;
    if (!mine) accepted = true;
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

  private sorted(boardId: string) {
    return this.entries
      .filter((e) => e.boardId === boardId)
      .sort((a, b) => (this.less(boardId, a.metric, b.metric) ? -1 : 1));
  }

  private listRank(data: Record<string, unknown>) {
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

  private selfRank(data: Record<string, unknown>) {
    const boardId = String(data.boardId);
    const all = this.sorted(boardId);
    const idx = all.findIndex((e) => e.openid === this.openid);
    if (idx < 0) return ok({ rank: null, total: all.length, entry: null });
    return ok({
      rank: idx + 1,
      total: all.length,
      entry: { rank: idx + 1, code: '旅人 0001', metric: all[idx].metric, difficulty: all[idx].difficulty, node: all[idx].node },
    });
  }

  /** T15 假上报：白名单 + 基本字段校验，通过的事件进内存数组，供测试串链路 */
  private pushEvents(data: Record<string, unknown>) {
    const list = Array.isArray(data.events) ? (data.events as Array<Record<string, unknown>>) : [];
    const dropped: Array<{ index: number; reason: string }> = [];
    const names = ['run_start', 'run_clear', 'run_fail', 'ad_result'];
    list.slice(0, 50).forEach((ev, index) => {
      if (!ev || names.indexOf(String(ev.event)) === -1) dropped.push({ index, reason: 'event_not_allowed' });
      else if (!ev.runId || String(ev.runId).length > 64) dropped.push({ index, reason: 'run_id_invalid' });
      else if (!Number.isFinite(Number(ev.seq)) || Number(ev.seq) <= 0) dropped.push({ index, reason: 'seq_invalid' });
      else if (!Number.isFinite(Number(ev.ts))) dropped.push({ index, reason: 'ts_invalid' });
      else this.events.push(Object.assign({ openid: this.openid, receivedAt: this.now }, ev));
    });
    if (list.length > 50) {
      for (let i = 50; i < list.length; i += 1) dropped.push({ index: i, reason: 'batch_too_large' });
    }
    return ok({ accepted: list.slice(0, 50).length - dropped.filter((d) => d.index < 50).length, dropped, serverTime: this.now });
  }
}
