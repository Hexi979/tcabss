/**
 * T38 激励视频适配层。
 * 四态与 T15 ad_result 对齐：
 *   filled  完整播完，发奖
 *   closed  用户中途关闭，不发奖
 *   no_fill 无合适广告 / 未配置广告位，不发奖
 *   error   加载或播放异常，不发奖
 *
 * 本文件只依赖 platform/types，wx 符号只出现在这里。
 */
import type { IAdPort, RewardedAdOutcome, RewardedAdResult } from './types';

export interface WxRewardedVideoAdLike {
  onLoad?(cb: () => void): void;
  offLoad?(cb: () => void): void;
  onError(cb: (err: any) => void): void;
  offError?(cb: (err: any) => void): void;
  onClose(cb: (res?: { isEnded?: boolean }) => void): void;
  offClose?(cb: (res?: { isEnded?: boolean }) => void): void;
  show(): Promise<void>;
  load?(): Promise<void>;
  destroy?(): void;
}

export interface WxAdApiLike {
  createRewardedVideoAd(opts: { adUnitId: string }): WxRewardedVideoAdLike;
}

export interface WechatAdAdapterOptions {
  /** placement -> 微信广告单元 ID */
  units: Record<string, string>;
  timeoutMs?: number;
  log?: (...args: any[]) => void;
}

interface UnitState {
  ad: WxRewardedVideoAdLike;
  /** 当前一次 show 的收尾函数；事件回调通过它结算 Promise */
  settle: ((result: Omit<RewardedAdResult, 'durationMs'>) => void) | null;
}

/** 关闭回调只分两态：isEnded=true 才算完整播完 */
export function classifyAdClose(res?: { isEnded?: boolean }): 'filled' | 'closed' {
  return res?.isEnded === true ? 'filled' : 'closed';
}

/** 微信广告错误转四态；1004 是“无合适广告”，其余按异常处理 */
export function classifyAdError(err: any): { result: 'no_fill' | 'error'; errCode?: number; errMsg: string } {
  const rawCode = Number(err?.errCode ?? err?.code);
  const errCode = Number.isFinite(rawCode) ? rawCode : undefined;
  const errMsg = String(err?.errMsg ?? err?.message ?? err ?? '广告加载失败');
  if (errCode === 1004 || /no\s*(suitable\s*)?ad|no\s*fill|无合适|无填充|暂无广告/i.test(errMsg)) {
    return { result: 'no_fill', errCode, errMsg };
  }
  return { result: 'error', errCode, errMsg };
}

export class WechatAdAdapter implements IAdPort {
  private readonly units: Record<string, string>;
  private readonly timeoutMs: number;
  private readonly log: (...args: any[]) => void;
  private readonly states = new Map<string, UnitState>();

  constructor(private readonly api: WxAdApiLike, opts: WechatAdAdapterOptions) {
    this.units = Object.assign({}, opts.units);
    this.timeoutMs = Math.max(1000, opts.timeoutMs ?? 10000);
    this.log = opts.log ?? (() => {});
  }

  /** 没有 wx 或没有任何广告单元 ID 时返回 null，由 createPlatform 退回模拟播放 */
  static fromWx(opts: WechatAdAdapterOptions): WechatAdAdapter | null {
    const g: any = typeof globalThis !== 'undefined' ? (globalThis as any) : undefined;
    const api = g?.wx;
    if (!api || typeof api.createRewardedVideoAd !== 'function') return null;
    const units: Record<string, string> = {};
    for (const [placement, id] of Object.entries(opts.units ?? {})) {
      if (typeof id === 'string' && id.trim()) units[placement] = id.trim();
    }
    if (!Object.keys(units).length) return null;
    return new WechatAdAdapter(api, Object.assign({}, opts, { units }));
  }

  show(placement: string): Promise<RewardedAdResult> {
    const unitId = this.units[placement];
    if (!unitId) {
      return Promise.resolve({
        result: 'no_fill',
        rewarded: false,
        durationMs: 0,
        errMsg: `未配置广告位 ${placement}`,
      });
    }

    const unit = this.ensure(unitId);
    if (unit.settle) {
      return Promise.resolve({
        result: 'error',
        rewarded: false,
        durationMs: 0,
        errMsg: '广告请求进行中',
      });
    }

    return new Promise<RewardedAdResult>((resolve) => {
      const startedAt = Date.now();
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      const finish = (result: Omit<RewardedAdResult, 'durationMs'>): void => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        unit.settle = null;
        const final: RewardedAdResult = {
          ...result,
          durationMs: Math.max(0, Date.now() - startedAt),
        };
        this.log(`[ad] ${placement} -> ${final.result}${final.errCode !== undefined ? ` code=${final.errCode}` : ''} ${final.durationMs}ms`);
        resolve(final);
      };

      unit.settle = finish;
      timer = setTimeout(() => {
        finish({ result: 'error', rewarded: false, errCode: -1, errMsg: `广告超时 ${this.timeoutMs}ms` });
      }, this.timeoutMs);

      const showOnce = (): Promise<void> => Promise.resolve(unit.ad.show());
      showOnce().catch((err: any) => {
        const msg = String(err?.errMsg ?? err?.message ?? err ?? '');
        // 微信常见：广告未加载就 show；load 后再试一次。
        if (/not\s*loaded|未加载|no\s*ad/i.test(msg) && typeof unit.ad.load === 'function') {
          Promise.resolve(unit.ad.load())
            .then(() => showOnce())
            .catch((e: any) => finish(Object.assign(classifyAdError(e), { rewarded: false })));
          return;
        }
        finish(Object.assign(classifyAdError(err), { rewarded: false }));
      });
    });
  }

  private ensure(unitId: string): UnitState {
    const cached = this.states.get(unitId);
    if (cached) return cached;

    const ad = this.api.createRewardedVideoAd({ adUnitId: unitId });
    const state: UnitState = { ad, settle: null };
    ad.onError((err: any) => {
      state.settle?.(Object.assign(classifyAdError(err), { rewarded: false }));
    });
    ad.onClose((res?: { isEnded?: boolean }) => {
      const result: RewardedAdOutcome = classifyAdClose(res);
      state.settle?.({ result, rewarded: result === 'filled' });
    });
    ad.onLoad?.(() => {
      this.log(`[ad] unit ${unitId} loaded`);
    });
    this.states.set(unitId, state);
    return state;
  }
}

/** 编辑器/未配置广告位时的模拟播放：默认 filled，可注入四态用于本地验证 */
export class SimulatedAdPort implements IAdPort {
  private readonly queue: RewardedAdOutcome[];
  private readonly delayMs: number;

  constructor(opts: { delayMs?: number; outcomes?: RewardedAdOutcome[] } = {}) {
    this.delayMs = Math.max(0, opts.delayMs ?? 1500);
    this.queue = (opts.outcomes ?? []).slice();
  }

  show(_placement: string): Promise<RewardedAdResult> {
    const result = this.queue.shift() ?? 'filled';
    return new Promise((resolve) => {
      setTimeout(() => {
        resolve({
          result,
          rewarded: result === 'filled',
          durationMs: this.delayMs,
          errMsg: result === 'filled' ? undefined : `模拟 ${result}`,
        });
      }, this.delayMs);
    });
  }
}
