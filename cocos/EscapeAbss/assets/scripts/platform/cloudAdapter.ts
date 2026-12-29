/**
 * CloudAdapter：ICloudPort / IConfigPort / IRankPort 的唯一实现入口。
 * 只在这里出现 wx.cloud.callFunction；换宿主（tcb 验证通道、本地假服务）只替换 CallFn。
 */
import {
  BOARD,
  BootPayload,
  CallFn,
  CloudConflictError,
  CloudError,
  CloudEnvelope,
  CloudReadResult,
  CloudSaveDoc,
  CloudWriteInput,
  CloudWriteResult,
  ConfigManifest,
  ICloudPort,
  IConfigPort,
  IRankPort,
  IProfilePort,
  AccountDeleteResult,
  ManifestResult,
  RankListResult,
  RankReport,
  RankSelfResult,
  RankSubmitManyResult,
  RankSubmitResult,
  ITelemetryPort,
  TraceEvent,
  TraceSendResult,
  IAdminPort,
  AdminIdentity,
  AdminSchemaStatus,
  AdminConfigVersion,
  AdminConfigPublishInput,
  AdminConfigPublishResult,
  AdminConfigRollbackResult,
  AdminSeasonResetResult,
  AdminBanInput,
  AdminBanResult,
} from './types';

const FN = {
  save: 'save',
  config: 'config',
  profile: 'profile',
  rank: 'rank',
  log: 'log',
  admin: 'admin',
} as const;

const RETRYABLE = new Set([5001, 5002]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface CloudAdapterOptions {
  /** 单次调用超时，默认 8s */
  timeoutMs?: number;
  /** 传输层错误重试次数，默认 2 次 */
  retries?: number;
  log?: (...args: any[]) => void;
}

export class CloudAdapter implements ICloudPort, IConfigPort, IRankPort, IProfilePort, ITelemetryPort, IAdminPort {
  private readonly call: CallFn;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly log: (...args: any[]) => void;

  constructor(call: CallFn, opts: CloudAdapterOptions = {}) {
    this.call = call;
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.retries = opts.retries ?? 2;
    this.log = opts.log ?? (() => {});
  }

  /** 小游戏运行时：从全局 wx 取通道；非微信环境返回 null，由调用方回退 Fake */
  static fromWx(opts: CloudAdapterOptions = {}): CloudAdapter | null {
    const g: any = typeof globalThis !== 'undefined' ? (globalThis as any) : undefined;
    const cloud = g && g.wx && g.wx.cloud;
    if (!cloud || typeof cloud.callFunction !== 'function') return null;
    const call: CallFn = (name, data) =>
      cloud.callFunction({ name, data }).then((res: any) => (res && res.result !== undefined ? res.result : res));
    return new CloudAdapter(call, opts);
  }

  private async invoke<T>(fn: string, action: string, data: Record<string, unknown>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const raw = await this.withTimeout(this.call(fn, Object.assign({ action }, data)));
        const envelope = unwrap<T>(raw);
        if (envelope.code !== 0) throw toError(envelope);
        return envelope.data;
      } catch (e) {
        lastError = e;
        const retryable = e instanceof CloudError ? RETRYABLE.has(e.code) : isTransportError(e);
        if (!retryable || attempt === this.retries) break;
        this.log(`[cloud] retry ${fn}.${action} attempt=${attempt + 1}`);
        await sleep(300 * (attempt + 1));
      }
    }
    throw lastError;
  }

  private withTimeout<T>(p: Promise<T>): Promise<T> {
    if (!this.timeoutMs) return p;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new CloudError(-1, `调用超时 ${this.timeoutMs}ms`)), this.timeoutMs);
      p.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        },
      );
    });
  }

  // ---- ICloudPort：整份存档读写 ----

  async read(): Promise<CloudReadResult> {
    return this.invoke<CloudReadResult>(FN.save, 'save.get', {});
  }

  async write(input: CloudWriteInput): Promise<CloudWriteResult> {
    const payload = typeof input.payload === 'string' ? input.payload : JSON.stringify(input.payload);
    try {
      return await this.invoke<CloudWriteResult>(FN.save, 'save.put', {
        schemaVersion: input.schemaVersion,
        payload,
        clientUpdatedAt: input.clientUpdatedAt,
      });
    } catch (e) {
      if (e instanceof CloudError && e.code === 1009 && e.data && e.data.serverSave) {
        throw new CloudConflictError({ serverSave: e.data.serverSave as CloudSaveDoc });
      }
      throw e;
    }
  }

  async remove(): Promise<void> {
    await this.invoke<{ deleted: boolean }>(FN.save, 'save.delete', {});
  }

  // ---- IConfigPort ----

  /**
   * 启动一口价：一次拿到赛季、服务器时间与整份配置，替代原先的 ping + config.get + config.get。
   * 配置未发布时 config 为 null，由上层用缓存兜底。
   */
  async boot(): Promise<BootPayload> {
    const res = await this.invoke<{ serverTime: number; seasonId: string; config: ConfigManifest | null }>(
      FN.config,
      'boot.get',
      {},
    );
    return {
      serverTime: res.serverTime,
      seasonId: res.seasonId,
      config: res.config ?? null,
    };
  }

  async fetchManifest(cache?: { version: string; hash: string }): Promise<ManifestResult> {
    const data = cache ? { version: cache.version, hash: cache.hash } : {};
    try {
      const res = await this.invoke<any>(FN.config, 'config.get', data);
      if (res && res.notModified) return { status: 'notModified', version: res.version, hash: res.hash };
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
    } catch (e) {
      if (e instanceof CloudError && e.code === 2001) return { status: 'none' };
      throw e;
    }
  }

  async download(hash: string): Promise<string> {
    // 云开发把整份 payload 内联在 config.get；带 hash 时若命中会返回 notModified，故此处不带缓存参数
    const res = await this.invoke<{ payload: string; hash: string }>(FN.config, 'config.get', { expectHash: hash });
    if (res.hash && res.hash !== hash) throw new CloudError(2002, '配置版本已变化');
    return res.payload;
  }

  // ---- IRankPort ----

  async submit(boardId: string, report: RankReport): Promise<RankSubmitResult> {
    const data: Record<string, unknown> = Object.assign({ boardId }, report as unknown as Record<string, unknown>);
    const res = await this.invoke<RankSubmitResult>(FN.rank, 'rank.submit', data);
    return res;
  }

  /**
   * 一局一次提交多个榜：把多次往返合成 1 次。
   * 单榜失败不影响其它榜，调用方按 boardId 对回结果。
   */
  async submitMany(boardIds: string[], report: RankReport): Promise<RankSubmitManyResult> {
    const data: Record<string, unknown> = Object.assign(
      { boardIds },
      report as unknown as Record<string, unknown>,
    );
    return this.invoke<RankSubmitManyResult>(FN.rank, 'rank.submitMany', data);
  }

  async list(boardId: string, limit?: number, cursor?: string): Promise<RankListResult> {
    const res = await this.invoke<RankListResult>(FN.rank, 'rank.list', {
      boardId,
      limit: limit ?? 20,
      cursor: cursor ?? '',
    });
    return res;
  }

  async self(boardId: string): Promise<RankSelfResult> {
    return this.invoke<RankSelfResult>(FN.rank, 'rank.self', { boardId });
  }

  /** 启动阶段用：一次拿服务器时间、配置版本、赛季 */
  async ping(): Promise<{ serverTime: number; env: string; configVersion: string; seasonId: string; openid?: string }> {
    return this.invoke(FN.save, 'ping', {});
  }

  // ---- IProfilePort：账号与个人信息 ----

  /** 注销账号：删除本人存档、榜单记录、玩家档案及本人频控计数 */
  async deleteAccount(): Promise<AccountDeleteResult> {
    return this.invoke<AccountDeleteResult>(FN.profile, 'profile.deleteAccount', {});
  }

  // ---- ITelemetryPort：T15 埋点批量上报 ----
  /** 单次最多 50 条，超过由客户端分批；失败抛出交由 TraceLogger 退避重试 */
  async send(events: TraceEvent[]): Promise<TraceSendResult> {
    const batch = events.slice(0, 50);
    return this.invoke<TraceSendResult>(FN.log, 'log.push', { events: batch });
  }

  // ---- IAdminPort：隐藏管理入口（服务端按 ADMIN_OPENIDS 校验，非管理员 1002） ----

  /** 身份自检：任何登录用户可调，返回 isAdmin 决定是否展示入口 */
  async whoami(): Promise<AdminIdentity> {
    return this.invoke<AdminIdentity>(FN.admin, 'admin.whoami', {});
  }

  async schemaStatus(): Promise<AdminSchemaStatus> {
    return this.invoke<AdminSchemaStatus>(FN.admin, 'admin.schemaStatus', {});
  }

  async configList(): Promise<{ versions: AdminConfigVersion[] }> {
    return this.invoke<{ versions: AdminConfigVersion[] }>(FN.admin, 'admin.configList', {});
  }

  async configPublish(input: AdminConfigPublishInput): Promise<AdminConfigPublishResult> {
    const data: Record<string, unknown> = { payload: input.payload };
    if (input.expectedVersion !== undefined) data.expectedVersion = input.expectedVersion;
    if (input.rolloutPercent !== undefined) data.rolloutPercent = input.rolloutPercent;
    if (input.note !== undefined) data.note = input.note;
    return this.invoke<AdminConfigPublishResult>(FN.admin, 'admin.configPublish', data);
  }

  async configRollback(version: string): Promise<AdminConfigRollbackResult> {
    return this.invoke<AdminConfigRollbackResult>(FN.admin, 'admin.configRollback', { version });
  }

  async seasonReset(seasonId?: string): Promise<AdminSeasonResetResult> {
    const data: Record<string, unknown> = {};
    if (seasonId) data.seasonId = seasonId;
    return this.invoke<AdminSeasonResetResult>(FN.admin, 'admin.seasonReset', data);
  }

  async banPlayer(input: AdminBanInput): Promise<AdminBanResult> {
    const data: Record<string, unknown> = { openid: input.openid };
    if (input.days !== undefined) data.days = input.days;
    if (input.reason !== undefined) data.reason = input.reason;
    return this.invoke<AdminBanResult>(FN.admin, 'admin.banPlayer', data);
  }
}

function unwrap<T>(raw: any): CloudEnvelope<T> {
  if (raw && raw.result !== undefined && raw.code === undefined) return raw.result as CloudEnvelope<T>;
  return raw as CloudEnvelope<T>;
}

function toError<T>(env: CloudEnvelope<T>): CloudError {
  return new CloudError(env.code, env.msg, env.data);
}

function isTransportError(e: any): boolean {
  if (!e) return false;
  if (e instanceof CloudError) return false;
  const msg = String(e.message || e);
  return /timeout|超时|network|request:fail|socket|ECONN/i.test(msg);
}
