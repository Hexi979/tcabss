/**
 * platform 层端口定义（与《客户端架构说明与接口定义》5.1 表 7、5.3 表 9 对齐）。
 * 只有 platform 目录允许出现 wx / localStorage 等宿主符号；app 与 domain 只依赖这里的接口。
 */

export type CloudEnvelope<T> = {
  code: number;
  msg: string;
  data: T;
  requestId: string;
  serverTime: number;
};

/** wx.cloud.callFunction 的最小形状，便于注入假实现或 tcb 验证通道 */
export type CallFn = (name: string, data: Record<string, unknown>) => Promise<unknown>;

export interface CloudSaveDoc {
  schemaVersion: number;
  payload: string;
  updatedAt: number;
  clientUpdatedAt: number;
  prevPayload?: string;
  prevSchemaVersion?: number;
  prevUpdatedAt?: number;
}

export interface CloudReadResult {
  exists: boolean;
  save?: CloudSaveDoc;
  serverTime: number;
}

export interface CloudWriteInput {
  schemaVersion: number;
  payload: unknown;
  clientUpdatedAt: number;
}

export interface CloudWriteResult {
  updatedAt: number;
  idempotent?: boolean;
}

/** 整份存档读写：不做字段级合并，远端与本地各持一整份 */
export interface ICloudPort {
  read(): Promise<CloudReadResult>;
  write(input: CloudWriteInput): Promise<CloudWriteResult>;
  remove(): Promise<void>;
}

export interface ConfigManifest {
  version: string;
  hash: string;
  payload: string;
  publishedAt: number;
  rolloutPercent: number;
}

export type ManifestResult =
  | { status: 'ok'; manifest: ConfigManifest }
  | { status: 'notModified'; version: string; hash: string }
  | { status: 'none' };

/** 启动一口价（boot.get）：赛季 + 服务器时间 + 整份配置一次返回 */
export interface BootPayload {
  serverTime: number;
  seasonId: string;
  config: ConfigManifest | null;
}

export interface IConfigPort {
  fetchManifest(cache?: { version: string; hash: string }): Promise<ManifestResult>;
  /** 按 hash 取整份配置；云开发把 payload 内联在 config.get，这里保留签名以便将来换对象存储 */
  download(hash: string): Promise<string>;
  /** 可选：实现后启动只需一次往返 */
  boot?(): Promise<BootPayload>;
}

export interface RankReport {
  runId: string;
  difficulty: number;
  node: number;
  hp: number;
  maxHp: number;
  turns: number;
  durationMs: number;
}

export interface RankEntry {
  rank: number;
  code: string;
  metric: number;
  difficulty: number;
  node: number;
}

export interface RankSubmitResult {
  accepted: boolean;
  point: number;
  best: number;
  rank: number;
  reason?: string;
}

export interface RankListResult {
  boardId: string;
  items: RankEntry[];
  total: number;
  nextCursor: string;
}

export interface RankSelfResult {
  rank: number | null;
  total: number;
  entry: RankEntry | null;
}

/** 批量提交里单榜结果：成功带 accepted/point/rank，失败带 code/msg */
export interface RankSubmitManyItem extends Partial<RankSubmitResult> {
  boardId: string;
  code?: number;
  msg?: string;
}

export interface RankSubmitManyResult {
  results: RankSubmitManyItem[];
  submitted: number;
  failed: number;
}

export interface IRankPort {
  submit(boardId: string, report: RankReport): Promise<RankSubmitResult>;
  list(boardId: string, limit?: number, cursor?: string): Promise<RankListResult>;
  self(boardId: string): Promise<RankSelfResult>;
  /** 可选：一局一次提交多榜 */
  submitMany?(boardIds: string[], report: RankReport): Promise<RankSubmitManyResult>;
}

/** 注销账号返回：本次清理的本人数据条数 */
export interface AccountDeleteResult {
  deleted: {
    entries: number;
    save: boolean;
    player: boolean;
    rateLimits: number;
  };
}

/** 账号与个人信息相关操作 */
export interface IProfilePort {
  /** 注销账号：删除本人存档、榜单记录、玩家档案及本人频控计数 */
  deleteAccount(): Promise<AccountDeleteResult>;
}

/** admin.whoami 返回：当前微信用户是否在服务端 ADMIN_OPENIDS 白名单里 */
export interface AdminIdentity {
  isAdmin: boolean;
  openid?: string;
}

/** admin.schemaStatus 返回：各集合文档数（集合不存在为 'missing'） */
export interface AdminSchemaStatus {
  status: Record<string, number | 'missing'>;
}

export interface AdminConfigVersion {
  version: string;
  status: string;
  hash: string;
  payload: string;
  publishedAt: number;
  rolloutPercent?: number;
  note?: string;
}

export interface AdminConfigPublishInput {
  payload: string;
  expectedVersion?: string;
  rolloutPercent?: number;
  note?: string;
}

export interface AdminConfigPublishResult {
  version: string;
  hash: string;
  publishedAt: number;
}

export interface AdminConfigRollbackResult {
  version: string;
  publishedAt: number;
}

export interface AdminSeasonResetResult {
  seasonId: string;
  previousSeasonId: string;
  archivedCount: number;
}

export interface AdminBanInput {
  openid: string;
  days?: number;
  reason?: string;
}

export interface AdminBanResult {
  bannedUntil: number;
}

/**
 * 隐藏管理入口端口：仅云模式提供；服务端按 ADMIN_OPENIDS 校验，
 * 非管理员调用管理动作返回 1002「非管理员」。whoami 任何登录用户可调。
 */
export interface IAdminPort {
  whoami(): Promise<AdminIdentity>;
  schemaStatus(): Promise<AdminSchemaStatus>;
  configList(): Promise<{ versions: AdminConfigVersion[] }>;
  configPublish(input: AdminConfigPublishInput): Promise<AdminConfigPublishResult>;
  configRollback(version: string): Promise<AdminConfigRollbackResult>;
  seasonReset(seasonId?: string): Promise<AdminSeasonResetResult>;
  banPlayer(input: AdminBanInput): Promise<AdminBanResult>;
}

/** 弹窗输入选项：placeholder 仅微信输入框生效，defaultValue 作为预填内容 */
export interface DialogPromptOptions {
  placeholder?: string;
  defaultValue?: string;
  confirmText?: string;
}

/** 宿主弹窗端口：管理面板需要人工输入 payload / 版本号 / openid 等 */
export interface IDialogPort {
  alert(title: string, content: string): Promise<void>;
  confirm(title: string, content: string, confirmText?: string): Promise<boolean>;
  prompt(title: string, options?: DialogPromptOptions): Promise<string | null>;
}

/** 调试日志落盘：HUD 诊断用。宿主侧写 wx.setStorageSync，编辑器/测试里落内存 */
export interface IDebugPort {
  saveLog(key: string, text: string): void;
}

/**
 * 激励视频四态，与 T15 `ad_result` 的字段一致。
 * filled=完整播完并应发奖；closed=用户中途关闭；no_fill=无填充/无可用广告；error=加载或播放出错。
 */
export type RewardedAdOutcome = 'filled' | 'closed' | 'no_fill' | 'error';

export interface RewardedAdResult {
  result: RewardedAdOutcome;
  rewarded: boolean;
  durationMs: number;
  errCode?: number;
  errMsg?: string;
}

/** 激励视频播放端口：RunView 只依赖这个接口，wx API 只在 platform 适配层出现 */
export interface IAdPort {
  show(placement: string): Promise<RewardedAdResult>;
}

/** 极小键值存储：埋点待发队列落盘用。宿主侧 wx.get/setStorageSync，编辑器落内存 */
export interface IStoragePort {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/**
 * T15 埋点事件：客户端只发这四类，服务端 log.push 落入 event_logs。
 * 一局共用同一个 runId，seq 局内自增，ts 为客户端毫秒时间戳。
 */
export type TraceEventName = 'run_start' | 'run_clear' | 'run_fail' | 'ad_result';

export interface TraceEvent {
  event: TraceEventName;
  runId: string;
  seq: number;
  ts: number;
  /** 客户端版本，便于按版本切数据 */
  ver: string;
  /** 事件私有字段，按事件表约定 */
  props: Record<string, unknown>;
}

export interface TraceSendResult {
  accepted: number;
  dropped: Array<{ index: number; reason: string }>;
  serverTime: number;
}

/** 埋点上报端口：批量异步，失败由上层队列重试，不影响主流程 */
export interface ITelemetryPort {
  send(events: TraceEvent[]): Promise<TraceSendResult>;
}

/** 资源包加载端口：分包（本地 subpackage）、远程包（对象存储/CDN）、主包兜底都从这走 */
export interface IBundleHost {
  /** 加载本地分包，引擎内部走 wx.loadSubpackage；超时由宿主实现抛错 */
  loadSubpackage(name: string, opts: { version?: string; timeoutMs: number }): Promise<void>;
  /** 加载远程包：baseUrl 指向对象存储/CDN 的根，宿主自行拼 remote/<name>/ */
  loadRemote(name: string, baseUrl: string, opts: { version: string; timeoutMs: number }): Promise<void>;
  /** 回退：加载主包里内置的兜底资源，保证弱网/断网也能进局 */
  loadBuiltin(name: string): Promise<void>;
}

/** 版本号缓存：只存极小的一份索引，用来判断「这版已经拉过了」 */
export interface IVersionStore {
  get(key: string): Promise<{ version: string; baseUrl: string } | null>;
  set(key: string, value: { version: string; baseUrl: string }): Promise<void>;
  remove(key: string): Promise<void>;
}

/** 上层只依赖这组端口，不关心背后是云开发还是假服务 */
export interface PlatformPorts {
  mode: 'cloud' | 'fake';
  cloud: ICloudPort;
  config: IConfigPort;
  rank: IRankPort;
  /** 账号与个人信息操作（注销账号等） */
  profile?: IProfilePort;
  /** T15 埋点上报，缺失时 app 层自动降级为只打印 */
  telemetry?: ITelemetryPort;
  /** 埋点待发队列的本地存储 */
  storage?: IStoragePort;
  /** 调试日志落盘，缺失时上层自动跳过 */
  debug?: IDebugPort;
  /** T38 激励视频四态播放；缺失时上层退回模拟播放 */
  ad?: IAdPort;
  /** boot.get 一口价；有则启动只打一次云函数 */
  boot?: () => Promise<BootPayload>;
  /** 隐藏管理入口端口：仅云模式提供（本地/假服务模式缺失，入口不出现） */
  admin?: IAdminPort;
  ping: () => Promise<{ serverTime: number; env: string; configVersion: string; seasonId: string; openid?: string }>;
}

/** createPlatform 的可选参数 */
export interface PlatformOptions {
  /** 云开发环境 ID；不填则用小游戏配置里的默认环境 */
  envId?: string;
  /** 是否强制假服务（编辑器里没有 wx 时自动回退） */
  forceFake?: boolean;
  /**
   * 未同意隐私协议时的本地模式：不初始化 wx.cloud、不联网/不上报，
   * 云能力（存档/榜单/远程配置/埋点）走内存假实现；本地存储仍持久化，进度只存本机。
   */
  localOnly?: boolean;
  /** T38 四个广告位单元 ID；为空时退回模拟播放 */
  adUnits?: Record<string, string>;
  log?: (...args: any[]) => void;
}

/** 服务端返回非 0 code 时抛出，保留原始 code 与 data，调用方按 code 分支处理 */
export class CloudError extends Error {
  readonly code: number;
  readonly data: any;

  constructor(code: number, msg: string, data?: any) {
    super(msg || `cloud error ${code}`);
    this.name = 'CloudError';
    this.code = code;
    this.data = data ?? {};
  }
}

/** 1009：本地存档比云端旧，data.serverSave 是云端那一份 */
export class CloudConflictError extends CloudError {
  readonly serverSave: CloudSaveDoc;

  constructor(data: { serverSave: CloudSaveDoc }) {
    super(1009, '存档冲突', data);
    this.name = 'CloudConflictError';
    this.serverSave = data.serverSave;
  }
}

/** 与服务端 BOARD_DEFS 一一对应：只保留通关时长榜（D1） */
export const BOARD = {
  clearTime: (difficulty: number) => `clear_time_d${difficulty}`,
  clearTimes: ['clear_time_d1'],
  deepestNode: 'deepest_node',
  seasonPoint: 'season_point',
  all: ['clear_time_d1'],
  /** 当前实际提交的榜（只保留通关时长榜） */
  submit: ['clear_time_d1'],
} as const;

/** 一局固定提交的榜：D1 通关才提交通关时长榜，其余情况不提交 */
export function boardsForRun(difficulty: number, cleared: boolean): string[] {
  return cleared && difficulty === 1 ? [...BOARD.submit] : [];
}
