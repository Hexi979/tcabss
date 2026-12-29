/**
 * 《逃出 Abss》云开发 MVP —— 14 个接口的统一实现
 * 纯逻辑：不 import wx-server-sdk，由各云函数注入 { db, openid, isAdmin, now, env }。
 * 这样同一份代码可以在本地假数据库上跑契约测试，也能原样部署。
 */
const crypto = require('crypto');

const COLL = {
  SAVES: 'saves',
  CONFIGS: 'configs',
  ENTRIES: 'leaderboard_entries',
  PLAYERS: 'players',
  RATE: 'rate_limits',
  SNAPSHOTS: 'config_snapshots',
  EVENTS: 'event_logs',
};

const SAVE_MAX_BYTES = 8 * 1024;
const SUPPORTED_SCHEMA = [1];

// 单难度：全局只有一档难度，权重恒为 1.0
const TIER_WEIGHT = { 1: 1.0 };
const SOLO_DIFFICULTY = 1;

// 全游戏仅一个榜：通关时长榜（越短越好）
/**
 * 榜单登记（只保留通关时长榜，单一难度 D1）：
 *   clear_time_d1：D1 最快通关时长（升序，只收节点 12 的通关记录）
 * 其它榜（deepest_node / season_point / clear_time_d2..d6）一律不再登记，提交返回 3004。
 */
const BOARD_DEFS = {
  clear_time_d1: { metric: 'durationMs', field: 'durationMs', order: 'asc', kind: 'clear', difficulty: 1 },
};

const RATE_RULES = {
  'save.get': [10, 60e3],
  'save.put': [10, 60e3],
  'save.delete': [3, 3600e3],
  'config.get': [6, 3600e3],
  'profile.get': [20, 3600e3],
  'profile.deleteAccount': [3, 3600e3],
  'rank.submit': [5, 60e3],
  'rank.submitMany': [5, 60e3],
  'rank.list': [30, 60e3],
  'rank.self': [30, 60e3],
  'log.push': [20, 60e3],
  'boot.get': [6, 3600e3],
  ping: [60, 60e3],
};

const CODES = {
  OK: 0,
  BAD_PARAM: 1001,
  NO_OPENID: 1002,
  SAVE_VERSION: 1003,
  SAVE_TOO_LARGE: 1004,
  TARGET_NOT_FOUND: 1005,
  SAVE_CONFLICT: 1009,
  NO_PUBLISHED_CONFIG: 2001,
  CONFIG_VERSION_CHANGED: 2002,
  CONFIG_NOT_FOUND: 2003,
  RATE_LIMIT: 3001,
  OUT_OF_RANGE: 3002,
  RUN_DUPLICATE: 3003,
  BOARD_UNKNOWN: 3004,
  CURSOR_INVALID: 3005,
  INTERNAL: 5001,
  DB_TIMEOUT: 5002,
};

// ---------- 基础工具 ----------

function ok(ctx, data) {
  return reply(ctx, CODES.OK, 'ok', data);
}

function fail(ctx, code, msg, data) {
  return reply(ctx, code, msg || '', data);
}

function reply(ctx, code, msg, data) {
  return {
    code,
    msg,
    data: data || {},
    requestId: randomId(),
    serverTime: ctx.now(),
  };
}

function randomId() {
  return crypto.randomBytes(8).toString('hex');
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function userCode(openid) {
  const h = crypto.createHash('md5').update(String(openid)).digest('hex');
  const n = parseInt(h.slice(0, 6), 16) % 10000;
  return '旅人 ' + String(n).padStart(4, '0');
}

function roundHalfUp(x) {
  return Math.floor(x + 0.5);
}

function isMissing(err) {
  if (!err) return false;
  const code = err.errCode !== undefined ? err.errCode : err.code;
  if (code === -1 || code === 'DATABASE_DOCUMENT_NOT_EXIST') return true;
  const msg = String(err.message || err.errMsg || '');
  return /not exist|not found|DOCUMENT_NOT_FOUND/i.test(msg);
}

async function getDoc(ctx, coll, id) {
  try {
    const res = await ctx.db.collection(coll).doc(id).get();
    return res && res.data ? res.data : null;
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
}

async function setDoc(ctx, coll, id, data) {
  // 真实云开发不允许在 set 的 data 里带 _id（-501007），_id 由 doc(id) 决定；
  // 本地假库里读回时由 getDoc 补上。
  const clean = Object.assign({}, data);
  delete clean._id;
  await ctx.db.collection(coll).doc(id).set({ data: clean });
}

async function addDoc(ctx, coll, data) {
  const res = await ctx.db.collection(coll).add({ data });
  return res && res._id ? res._id : (data._id || null);
}

async function removeDoc(ctx, coll, id) {
  try {
    await ctx.db.collection(coll).doc(id).remove();
  } catch (e) {
    if (!isMissing(e)) throw e;
  }
}

async function query(ctx, coll, where, opts) {
  const o = opts || {};
  let q = ctx.db.collection(coll).where(where);
  if (o.orderBy) q = q.orderBy(o.orderBy[0], o.orderBy[1]);
  if (o.skip) q = q.skip(o.skip);
  if (o.limit) q = q.limit(o.limit);
  const res = await q.get();
  return res && res.data ? res.data : [];
}

async function count(ctx, coll, where) {
  const res = await ctx.db.collection(coll).where(where).count();
  return res && typeof res.total === 'number' ? res.total : 0;
}

async function checkRate(ctx, action) {
  const rule = RATE_RULES[action];
  if (!rule) return true;
  const [limit, windowMs] = rule;
  const win = Math.floor(ctx.now() / windowMs);
  const id = `${ctx.openid}:${action}:${win}`;
  const doc = await getDoc(ctx, COLL.RATE, id);
  const next = (doc && doc.count ? doc.count : 0) + 1;
  await setDoc(ctx, COLL.RATE, id, {
    action,
    windowStart: win * windowMs,
    count: next,
    expireAt: (win + 1) * windowMs,
  });
  return next <= limit;
}

// ---------- 业务计算 ----------

function computePoint(input) {
  const { difficulty, node, hp, maxHp } = input;
  const w = TIER_WEIGHT[difficulty] || 1.0;
  const progress = Math.min(Math.max(node / 12, 0), 1);
  const hpRatio = node >= 12 && maxHp > 0 ? Math.min(Math.max(hp / maxHp, 0), 1) : 0;
  const base = 100 * w * (0.65 * progress + 0.35 * hpRatio);
  const clearBonus = node >= 12 ? 10 : 0;
  return roundHalfUp(base) + clearBonus;
}

async function currentSeason(ctx) {
  const doc = await getDoc(ctx, COLL.CONFIGS, 'season');
  if (doc && doc.seasonId) return doc;
  return { seasonId: '20261202', startAt: 0, endAt: 0 };
}

function boardMetric(def, input) {
  if (def.field === 'node') return input.node;
  if (def.field === 'point') return computePoint(input);
  return input.durationMs;
}

function better(def, next, prev) {
  if (prev === undefined || prev === null) return true;
  return def.order === 'asc' ? next < prev : next > prev;
}

// ---------- 参数校验 ----------

function num(v) {
  return typeof v === 'number' && isFinite(v);
}

function validateSavePut(data) {
  if (!data || typeof data.payload !== 'string') return CODES.BAD_PARAM;
  if (!num(data.schemaVersion) || SUPPORTED_SCHEMA.indexOf(data.schemaVersion) === -1) return CODES.SAVE_VERSION;
  const bytes = Buffer.byteLength(data.payload, 'utf8');
  if (bytes > SAVE_MAX_BYTES) return CODES.SAVE_TOO_LARGE;
  if (!num(data.clientUpdatedAt)) return CODES.BAD_PARAM;
  return CODES.OK;
}

function validateRun(data, def) {
  if (!data || typeof data.runId !== 'string' || !data.runId) return CODES.BAD_PARAM;
  // 当前只开放 D1，D2 至 D6 暂不接收成绩
  if (!num(data.difficulty) || data.difficulty !== SOLO_DIFFICULTY) return CODES.OUT_OF_RANGE;
  // clear_time_dN 只收该难度的成绩，避免以后串榜
  if (def && def.difficulty && data.difficulty !== def.difficulty) return CODES.OUT_OF_RANGE;
  if (!num(data.node) || data.node < 0 || data.node > 12) return CODES.OUT_OF_RANGE;
  if (def && def.kind === 'progress' && data.node < 1) return CODES.OUT_OF_RANGE;
  if (!num(data.maxHp) || data.maxHp <= 0) return CODES.OUT_OF_RANGE;
  if (!num(data.hp) || data.hp < 0 || data.hp > data.maxHp) return CODES.OUT_OF_RANGE;
  if (!num(data.turns) || data.turns < 1 || data.turns > 99) return CODES.OUT_OF_RANGE;
  if (!num(data.durationMs) || data.durationMs <= 0) return CODES.OUT_OF_RANGE;
  if (data.durationMs < data.turns * 1500) return CODES.OUT_OF_RANGE;
  return CODES.OK;
}

// ---------- 接口实现 ----------

async function saveGet(ctx, data) {
  if (!(await checkRate(ctx, 'save.get'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  const doc = await getDoc(ctx, COLL.SAVES, ctx.openid);
  if (!doc) return ok(ctx, { exists: false, serverTime: ctx.now() });
  const save = {
    schemaVersion: doc.schemaVersion,
    payload: doc.payload,
    updatedAt: doc.updatedAt,
    clientUpdatedAt: doc.clientUpdatedAt,
  };
  if (doc.prevPayload) {
    save.prevPayload = doc.prevPayload;
    save.prevSchemaVersion = doc.prevSchemaVersion;
    save.prevUpdatedAt = doc.prevUpdatedAt;
  }
  return ok(ctx, { exists: true, save, serverTime: ctx.now() });
}

async function savePut(ctx, data) {
  if (!(await checkRate(ctx, 'save.put'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  const invalid = validateSavePut(data);
  if (invalid !== CODES.OK) {
    if (invalid === CODES.SAVE_VERSION) return fail(ctx, invalid, 'schemaVersion 不在白名单');
    if (invalid === CODES.SAVE_TOO_LARGE) return fail(ctx, invalid, '存档超过 8 KB');
    return fail(ctx, invalid, '参数缺失或类型错误');
  }
  const existing = await getDoc(ctx, COLL.SAVES, ctx.openid);
  if (existing) {
    if (data.clientUpdatedAt < existing.clientUpdatedAt) {
      return fail(ctx, CODES.SAVE_CONFLICT, '云端有更新的存档', {
        serverSave: {
          schemaVersion: existing.schemaVersion,
          payload: existing.payload,
          updatedAt: existing.updatedAt,
          clientUpdatedAt: existing.clientUpdatedAt,
        },
      });
    }
    if (data.clientUpdatedAt === existing.clientUpdatedAt && data.payload === existing.payload) {
      return ok(ctx, { updatedAt: existing.updatedAt, idempotent: true });
    }
  }
  const now = ctx.now();
  const doc = {
    schemaVersion: data.schemaVersion,
    payload: data.payload,
    updatedAt: now,
    clientUpdatedAt: data.clientUpdatedAt,
    size: Buffer.byteLength(data.payload, 'utf8'),
  };
  if (existing) {
    doc.prevPayload = existing.payload;
    doc.prevSchemaVersion = existing.schemaVersion;
    doc.prevUpdatedAt = existing.updatedAt;
  }
  await setDoc(ctx, COLL.SAVES, ctx.openid, doc);
  return ok(ctx, { updatedAt: now });
}

async function saveDelete(ctx) {
  if (!(await checkRate(ctx, 'save.delete'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  await removeDoc(ctx, COLL.SAVES, ctx.openid);
  return ok(ctx, { deleted: true });
}

async function configGet(ctx, data) {
  if (!(await checkRate(ctx, 'config.get'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  const rows = await query(ctx, COLL.CONFIGS, { status: 'published' }, { orderBy: ['publishedAt', 'desc'], limit: 1 });
  const item = rows[0];
  if (!item) return fail(ctx, CODES.NO_PUBLISHED_CONFIG, '无已发布配置');
  const reqVersion = data && typeof data.version === 'string' ? data.version : '';
  if (reqVersion && reqVersion === item.version && data.hash === item.hash) {
    return ok(ctx, { notModified: true, version: item.version, serverTime: ctx.now() });
  }
  return ok(ctx, {
    notModified: false,
    version: item.version,
    payload: item.payload,
    hash: item.hash,
    publishedAt: item.publishedAt,
    rolloutPercent: item.rolloutPercent,
    serverTime: ctx.now(),
  });
}

async function profileGet(ctx) {
  if (!(await checkRate(ctx, 'profile.get'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  const doc = await getDoc(ctx, COLL.PLAYERS, ctx.openid);
  const now = ctx.now();
  if (!doc) {
    await setDoc(ctx, COLL.PLAYERS, ctx.openid, { code: userCode(ctx.openid), createdAt: now, lastSeenAt: now, bannedUntil: 0 });
    return ok(ctx, { hasProfile: false, code: userCode(ctx.openid), bannedUntil: 0, lastSeenAt: now });
  }
  await setDoc(ctx, COLL.PLAYERS, ctx.openid, Object.assign({}, doc, { code: userCode(ctx.openid), lastSeenAt: now }));
  return ok(ctx, {
    hasProfile: true,
    code: userCode(ctx.openid),
    bannedUntil: doc.bannedUntil || 0,
    lastSeenAt: doc.lastSeenAt || 0,
  });
}

/**
 * 注销账号：删除本人存档、榜单记录、玩家档案及本人频控计数。
 * 不删除全局配置、赛季快照；其它玩家数据不受影响。
 * 注销后再次进入游戏会按新用户重新建档。
 */
async function accountDelete(ctx) {
  if (!(await checkRate(ctx, 'profile.deleteAccount'))) return fail(ctx, CODES.RATE_LIMIT, '操作过于频繁');

  const entries = await query(ctx, COLL.ENTRIES, { openid: ctx.openid }, {});
  for (const e of entries) await removeDoc(ctx, COLL.ENTRIES, e._id);

  await removeDoc(ctx, COLL.SAVES, ctx.openid);
  await removeDoc(ctx, COLL.PLAYERS, ctx.openid);

  const rateDocs = await query(ctx, COLL.RATE, {}, {});
  let rateCount = 0;
  const prefix = ctx.openid + ':';
  for (const r of rateDocs) {
    if (typeof r._id === 'string' && r._id.indexOf(prefix) === 0) {
      await removeDoc(ctx, COLL.RATE, r._id);
      rateCount += 1;
    }
  }

  return ok(ctx, {
    deleted: {
      entries: entries.length,
      save: true,
      player: true,
      rateLimits: rateCount,
    },
  });
}

async function rankSubmit(ctx, data) {
  if (!(await checkRate(ctx, 'rank.submit'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  return submitOne(ctx, data);
}

/** 单榜提交（不含频控），供 rank.submit 与 rank.submitMany 共用 */
async function submitOne(ctx, data) {
  const board = data && data.boardId;
  const def = BOARD_DEFS[board];
  if (!def) return fail(ctx, CODES.BOARD_UNKNOWN, '榜单未登记');
  const invalid = validateRun(data, def);
  if (invalid !== CODES.OK) return fail(ctx, invalid, '成绩数值越界');

  const player = await getDoc(ctx, COLL.PLAYERS, ctx.openid);
  if (player && player.bannedUntil && player.bannedUntil > ctx.now()) {
    return fail(ctx, CODES.OUT_OF_RANGE, '账号已被限制提交');
  }
  if (def.kind === 'clear' && data.node < 12) {
    return fail(ctx, CODES.OUT_OF_RANGE, '通关时长榜只收通关记录');
  }

  const season = await currentSeason(ctx);
  const point = computePoint(data);
  const metric = boardMetric(def, data);

  const dups = await query(ctx, COLL.ENTRIES, { boardId: board, openid: ctx.openid, runId: data.runId }, { limit: 1 });
  if (dups.length) {
    return fail(ctx, CODES.RUN_DUPLICATE, '该局已提交过');
  }

  const mine = await query(ctx, COLL.ENTRIES, { boardId: board, openid: ctx.openid, seasonId: season.seasonId }, {});
  let best = mine[0];
  let accepted = false;
  if (!best) {
    best = await createEntry(ctx, board, season.seasonId, data, metric, point);
    accepted = true;
  } else if (better(def, metric, best.metric)) {
    await removeDoc(ctx, COLL.ENTRIES, best._id);
    best = await createEntry(ctx, board, season.seasonId, data, metric, point);
    accepted = true;
  }

  const rank = await rankOf(ctx, board, season.seasonId, best.metric);
  return ok(ctx, {
    accepted,
    best: best.metric,
    rank,
    seasonId: season.seasonId,
    point,
    reason: accepted ? '' : 'notBest',
  });
}

/**
 * 一局一次调用提交多个榜，省掉客户端三次往返。
 * 每榜结果独立：成功的给完整数据，失败的给 {code, msg}，不因一个榜失败丢掉其它榜。
 */
async function rankSubmitMany(ctx, data) {
  if (!(await checkRate(ctx, 'rank.submitMany'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  const boardIds = Array.isArray(data && data.boardIds) ? data.boardIds : [];
  if (!boardIds.length) return fail(ctx, CODES.BAD_PARAM, '缺少 boardIds');
  if (boardIds.length > 8) return fail(ctx, CODES.BAD_PARAM, '一次最多 8 个榜');

  const results = [];
  for (const boardId of boardIds) {
    const res = await submitOne(ctx, Object.assign({}, data, { boardId }));
    if (res.code === CODES.OK) {
      results.push(Object.assign({ boardId }, res.data));
    } else {
      results.push({ boardId, code: res.code, msg: res.msg });
    }
  }
  const failed = results.filter((r) => r.code && r.code !== CODES.OK).length;
  return ok(ctx, { results, submitted: results.length, failed });
}

async function createEntry(ctx, board, seasonId, data, metric, point) {
  const doc = {
    boardId: board,
    seasonId,
    openid: ctx.openid,
    runId: data.runId,
    metric,
    point,
    difficulty: data.difficulty,
    node: data.node,
    turns: data.turns,
    durationMs: data.durationMs,
    createdAt: ctx.now(),
  };
  doc._id = await addDoc(ctx, COLL.ENTRIES, doc);
  return doc;
}

async function rankOf(ctx, board, seasonId, metric) {
  const def = BOARD_DEFS[board];
  const op = def.order === 'asc' ? '_lt' : '_gt';
  const where = { boardId: board, seasonId };
  where.metric = {};
  where.metric[op] = metric;
  return (await count(ctx, COLL.ENTRIES, where)) + 1;
}

function parseCursor(cursor) {
  if (cursor === undefined || cursor === null || cursor === '') return 0;
  const n = Number(cursor);
  if (!isFinite(n) || n < 0 || Math.floor(n) !== n) return null;
  return n;
}

async function rankList(ctx, data) {
  if (!(await checkRate(ctx, 'rank.list'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  const board = data && data.boardId;
  const def = BOARD_DEFS[board];
  if (!def) return fail(ctx, CODES.BOARD_UNKNOWN, '榜单未登记');
  const limit = Math.min(Math.max(Number(data.limit) || 20, 1), 50);
  const skip = parseCursor(data.cursor);
  if (skip === null) return fail(ctx, CODES.CURSOR_INVALID, '分页游标失效');
  const season = await currentSeason(ctx);
  const rows = await query(
    ctx,
    COLL.ENTRIES,
    { boardId: board, seasonId: season.seasonId },
    { orderBy: [def.metric, def.order], skip, limit }
  );
  const total = await count(ctx, COLL.ENTRIES, { boardId: board, seasonId: season.seasonId });
  const items = rows.map((r, i) => ({
    rank: skip + i + 1,
    code: userCode(r.openid),
    metric: r.metric,
    difficulty: r.difficulty,
    node: r.node,
  }));
  const nextCursor = skip + items.length < total ? String(skip + items.length) : '';
  return ok(ctx, { boardId: board, items, nextCursor, total });
}

async function rankSelf(ctx, data) {
  if (!(await checkRate(ctx, 'rank.self'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  const board = data && data.boardId;
  const def = BOARD_DEFS[board];
  if (!def) return fail(ctx, CODES.BOARD_UNKNOWN, '榜单未登记');
  const season = await currentSeason(ctx);
  const rows = await query(ctx, COLL.ENTRIES, { boardId: board, seasonId: season.seasonId, openid: ctx.openid }, { limit: 1 });
  const row = rows[0];
  if (!row) return ok(ctx, { rank: null, entry: null });
  const total = await count(ctx, COLL.ENTRIES, { boardId: board, seasonId: season.seasonId });
  const rank = await rankOf(ctx, board, season.seasonId, row.metric);
  return ok(ctx, {
    rank,
    total,
    entry: { metric: row.metric, difficulty: row.difficulty, node: row.node, code: userCode(ctx.openid) },
  });
}

async function ping(ctx) {
  if (!(await checkRate(ctx, 'ping'))) return fail(ctx, CODES.RATE_LIMIT, '提交过于频繁');
  const season = await currentSeason(ctx);
  const rows = await query(ctx, COLL.CONFIGS, { status: 'published' }, { orderBy: ['publishedAt', 'desc'], limit: 1 });
  return ok(ctx, {
    serverTime: ctx.now(),
    env: ctx.env || '',
    configVersion: rows[0] ? rows[0].version : '',
    seasonId: season.seasonId,
    openid: ctx.openid,
  });
}

/**
 * 启动一口价：一次拿到赛季、服务器时间与整份配置。
 * 冷启动原本要 ping + config.get + config.get 三次，合并后一次即可开局。
 * 配置未发布时 config 为 null，客户端用本地缓存兜底。
 */
async function bootGet(ctx) {
  if (!(await checkRate(ctx, 'boot.get'))) return fail(ctx, CODES.RATE_LIMIT, '请求过于频繁');
  const season = await currentSeason(ctx);
  const rows = await query(ctx, COLL.CONFIGS, { status: 'published' }, { orderBy: ['publishedAt', 'desc'], limit: 1 });
  const row = rows[0];
  return ok(ctx, {
    serverTime: ctx.now(),
    seasonId: season.seasonId,
    openid: ctx.openid,
    config: row
      ? {
          version: row.version,
          hash: row.hash,
          payload: row.payload,
          publishedAt: row.publishedAt,
          rolloutPercent: row.rolloutPercent,
        }
      : null,
  });
}

async function adminPublish(ctx, data) {
  if (!ctx.isAdmin) return fail(ctx, CODES.NO_OPENID, '非管理员');
  if (!data || typeof data.payload !== 'string') return fail(ctx, CODES.BAD_PARAM, '参数缺失');
  const rows = await query(ctx, COLL.CONFIGS, { status: 'published' }, { orderBy: ['publishedAt', 'desc'], limit: 1 });
  const current = rows[0];
  if (data.expectedVersion !== undefined && data.expectedVersion !== '' && current && data.expectedVersion !== current.version) {
    return fail(ctx, CODES.CONFIG_VERSION_CHANGED, '版本已被改动');
  }
  for (const row of rows) {
    await setDoc(ctx, COLL.CONFIGS, row._id, Object.assign({}, row, { status: 'archived' }));
  }
  const seq = current ? parseInt(String(current.version).replace(/^v/, ''), 10) + 1 : 1;
  const version = 'v' + seq;
  const now = ctx.now();
  const doc = {
    version,
    payload: data.payload,
    hash: sha256(data.payload),
    status: 'published',
    rolloutPercent: num(data.rolloutPercent) ? data.rolloutPercent : 100,
    note: typeof data.note === 'string' ? data.note : '',
    publishedAt: now,
  };
  await setDoc(ctx, COLL.CONFIGS, version, doc);
  return ok(ctx, { version, hash: doc.hash, publishedAt: now });
}

async function adminRollback(ctx, data) {
  if (!ctx.isAdmin) return fail(ctx, CODES.NO_OPENID, '非管理员');
  const version = data && data.version;
  if (!version) return fail(ctx, CODES.BAD_PARAM, '参数缺失');
  const target = await getDoc(ctx, COLL.CONFIGS, version);
  if (!target) return fail(ctx, CODES.CONFIG_NOT_FOUND, '版本不存在');
  const rows = await query(ctx, COLL.CONFIGS, { status: 'published' }, { limit: 50 });
  for (const row of rows) {
    await setDoc(ctx, COLL.CONFIGS, row._id, Object.assign({}, row, { status: 'archived' }));
  }
  const now = ctx.now();
  await setDoc(ctx, COLL.CONFIGS, version, Object.assign({}, target, { status: 'published', publishedAt: now }));
  return ok(ctx, { version, publishedAt: now });
}

async function adminSeasonReset(ctx, data) {
  if (!ctx.isAdmin) return fail(ctx, CODES.NO_OPENID, '非管理员');
  if (data && data.boardId && !BOARD_DEFS[data.boardId]) return fail(ctx, CODES.BOARD_UNKNOWN, '榜单未登记');
  const season = await currentSeason(ctx);
  const nextId = data && data.seasonId ? String(data.seasonId) : nextSeasonId(season.seasonId);
  const archivedCount = await count(ctx, COLL.ENTRIES, { seasonId: season.seasonId });
  await setDoc(ctx, COLL.CONFIGS, 'season', {
    seasonId: nextId,
    startAt: ctx.now(),
    endAt: ctx.now() + 14 * 24 * 3600e3,
    previousSeasonId: season.seasonId,
  });
  return ok(ctx, { seasonId: nextId, previousSeasonId: season.seasonId, archivedCount });
}

function nextSeasonId(prev) {
  const base = 14 * 24 * 3600e3;
  const t = Date.now() + base;
  const d = new Date(t);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  const id = `${yyyy}${mm}${dd}`;
  return id === prev ? String(Number(id) + 1) : id;
}

async function adminBan(ctx, data) {
  if (!ctx.isAdmin) return fail(ctx, CODES.NO_OPENID, '非管理员');
  const target = data && data.openid;
  if (!target) return fail(ctx, CODES.BAD_PARAM, '参数缺失');
  const player = await getDoc(ctx, COLL.PLAYERS, target);
  if (!player) return fail(ctx, CODES.TARGET_NOT_FOUND, '目标玩家不存在');
  const days = num(data.days) && data.days > 0 ? Math.min(data.days, 3650) : 7;
  const until = ctx.now() + days * 24 * 3600e3;
  await setDoc(ctx, COLL.PLAYERS, target, Object.assign({}, player, { bannedUntil: until, banReason: data.reason || '' }));
  return ok(ctx, { bannedUntil: until });
}

// 一次性初始化：建 7 个集合（T15 新增 event_logs）。已存在视为成功，不报错。
// bootstrap 阶段允许无管理员身份执行（仅建集合、幂等、无破坏性），方便环境初次拉起。
async function adminInitSchema(ctx) {
  const names = Object.values(COLL);
  const created = [];
  const existing = [];
  const failed = [];
  for (const name of names) {
    try {
      if (typeof ctx.db.createCollection === 'function') {
        await ctx.db.createCollection(name);
      }
      created.push(name);
    } catch (e) {
      const msg = String((e && (e.errMsg || e.message)) || e);
      if (/exist|已存在|-502001|-501001/i.test(msg)) existing.push(name);
      else failed.push({ name, message: msg });
    }
  }
  return ok(ctx, { created, existing, failed, expected: names.length });
}

// 初始化自检：6 个集合是否可读，各自条数
async function adminSchemaStatus(ctx) {
  if (!ctx.isAdmin) return fail(ctx, CODES.NO_OPENID, '非管理员');
  const status = {};
  for (const name of Object.values(COLL)) {
    try {
      status[name] = await count(ctx, name, {});
    } catch (e) {
      status[name] = 'missing';
    }
  }
  return ok(ctx, { status });
}

// 身份自检：任何已登录用户可调，只回答「你是不是 ADMIN_OPENIDS 里的管理员」。
// 客户端据此决定是否展示隐藏管理入口；非管理员只拿到 isAdmin=false，不泄露任何配置。
async function adminWhoami(ctx) {
  return ok(ctx, { isAdmin: !!ctx.isAdmin, openid: ctx.openid });
}

// 配置版本列表（含 payload，仅管理员可读）：供管理面板核对线上版本与选择回滚目标。
// 注意过滤掉 seasonReset 写在 configs 集合里的 season 文档（它没有 version 字段）。
async function adminConfigList(ctx) {
  if (!ctx.isAdmin) return fail(ctx, CODES.NO_OPENID, '非管理员');
  const rows = await query(ctx, COLL.CONFIGS, {}, { limit: 100 });
  const seqOf = (v) => parseInt(String(v).replace(/^v/, ''), 10) || 0;
  const versions = rows
    .filter((r) => r && typeof r.version === 'string')
    .sort((a, b) => seqOf(b.version) - seqOf(a.version))
    .map((r) => ({
      version: r.version,
      status: r.status,
      hash: r.hash,
      payload: r.payload,
      publishedAt: r.publishedAt,
      rolloutPercent: r.rolloutPercent,
      note: r.note || '',
    }));
  return ok(ctx, { versions });
}

// ---------- T15 埋点：四个事件 + 局内链路 ----------

/** 只收这四类事件；新增事件必须先改这里，防止客户端乱塞字段 */
const TRACE_EVENTS = ['run_start', 'run_clear', 'run_fail', 'ad_result'];
const TRACE_BATCH_MAX = 50;
const TRACE_PROPS_MAX = 1024;
const TRACE_TS_TOLERANCE = 7 * 24 * 3600e3;

/**
 * 批量上报：一局四类事件（run_start / run_clear / run_fail / ad_result）共用一个 runId，
 * seq 局内自增，服务端按 receivedAt 入库，按 runId 即可回放整条链路。
 */
async function logPush(ctx, data) {
  if (!(await checkRate(ctx, 'log.push'))) return fail(ctx, CODES.RATE_LIMIT, '上报过于频繁');
  const list = data && Array.isArray(data.events) ? data.events : [];
  if (!list.length) return fail(ctx, CODES.BAD_PARAM, '缺少 events');
  if (list.length > TRACE_BATCH_MAX) return fail(ctx, CODES.BAD_PARAM, `单批最多 ${TRACE_BATCH_MAX} 条`);

  const now = ctx.now();
  const dropped = [];
  let accepted = 0;
  for (let i = 0; i < list.length; i += 1) {
    const ev = list[i];
    const invalid = invalidTraceEvent(ev, now);
    if (invalid) {
      dropped.push({ index: i, reason: invalid });
      continue;
    }
    const props = ev.props && typeof ev.props === 'object' ? ev.props : {};
    let serialized;
    try {
      serialized = JSON.stringify(props);
    } catch (e) {
      dropped.push({ index: i, reason: 'props_not_serializable' });
      continue;
    }
    if (serialized.length > TRACE_PROPS_MAX) {
      dropped.push({ index: i, reason: 'props_too_large' });
      continue;
    }
    const platform = typeof props.platform === 'string' ? props.platform.slice(0, 16) : 'unknown';
    await addDoc(ctx, COLL.EVENTS, {
      openid: ctx.openid,
      event: ev.event,
      runId: String(ev.runId).slice(0, 64),
      seq: Number(ev.seq),
      ts: Number(ev.ts),
      ver: String(ev.ver || '').slice(0, 16),
      platform,
      props,
      receivedAt: now,
      env: ctx.env || '',
    });
    accepted += 1;
  }
  return ok(ctx, { accepted, dropped, serverTime: now });
}

function invalidTraceEvent(ev, now) {
  if (!ev || typeof ev !== 'object') return 'event_invalid';
  if (TRACE_EVENTS.indexOf(ev.event) === -1) return 'event_not_allowed';
  if (typeof ev.runId !== 'string' || !ev.runId || ev.runId.length > 64) return 'run_id_invalid';
  const seq = Number(ev.seq);
  if (!Number.isInteger(seq) || seq <= 0 || seq > 1e6) return 'seq_invalid';
  const ts = Number(ev.ts);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > TRACE_TS_TOLERANCE) return 'ts_invalid';
  return '';
}

const ACTIONS = {
  'save.get': saveGet,
  'save.put': savePut,
  'save.delete': saveDelete,
  'config.get': configGet,
  'boot.get': bootGet,
  'profile.get': profileGet,
  'profile.deleteAccount': accountDelete,
  'rank.submit': rankSubmit,
  'rank.submitMany': rankSubmitMany,
  'rank.list': rankList,
  'rank.self': rankSelf,
  'log.push': logPush,
  ping,
  'admin.whoami': adminWhoami,
  'admin.configList': adminConfigList,
  'admin.configPublish': adminPublish,
  'admin.configRollback': adminRollback,
  'admin.seasonReset': adminSeasonReset,
  'admin.banPlayer': adminBan,
  'admin.initSchema': adminInitSchema,
  'admin.schemaStatus': adminSchemaStatus,
};

const FUNCTION_ACTIONS = {
  save: ['save.get', 'save.put', 'save.delete', 'ping'],
  config: ['config.get', 'boot.get'],
  profile: ['profile.get', 'profile.deleteAccount'],
  rank: ['rank.submit', 'rank.submitMany', 'rank.list', 'rank.self'],
  log: ['log.push'],
  admin: ['admin.whoami', 'admin.configList', 'admin.configPublish', 'admin.configRollback', 'admin.seasonReset', 'admin.banPlayer', 'admin.initSchema', 'admin.schemaStatus'],
};

async function dispatch(fnName, event, ctx) {
  const allowed = FUNCTION_ACTIONS[fnName] || [];
  if (!ctx.openid) return fail(ctx, CODES.NO_OPENID, '未取得用户标识');
  const action = event && event.action;
  if (!action) return fail(ctx, CODES.BAD_PARAM, '缺少 action');
  if (allowed.indexOf(action) === -1) return fail(ctx, CODES.BAD_PARAM, '动作不属于该云函数');
  try {
    return await ACTIONS[action](ctx, event);
  } catch (e) {
    return fail(ctx, CODES.INTERNAL, '云函数内部错误', { detail: String(e && e.message || e) });
  }
}

module.exports = {
  COLL, CODES, BOARD_DEFS, TIER_WEIGHT, FUNCTION_ACTIONS, ACTIONS,
  computePoint, userCode, dispatch, sha256,
};
