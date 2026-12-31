/**
 * platform 入口：宿主探测 + 端口装配。app 层只从这里拿三件套，不关心背后是 wx 还是假服务。
 * 注意：PlatformPorts / PlatformOptions 定义在 types.ts，app 层只允许引用类型，不引入本文件。
 */
import { CloudAdapter } from './cloudAdapter';
import { fakePlatform } from './fakePlatform';
import { SimulatedAdPort, WechatAdAdapter } from './rewardedAd';
import { BootPayload, PlatformOptions, PlatformPorts } from './types';

/** 《逃出深渊》游戏圈首页「游戏内打开」openlink（2026-12-30 在 MP 后台生成） */
export const GAME_CLUB_HOME_OPENLINK =
  '-SSEykJvFV3pORt5kTNpS2LiKrXAL2mneb-yIVFOyavTZgNIIx0_ykq4VJlorP-6aqzHOCXlc07qnqrtMYnw-avCgA5aEF3cIyVK0IMxRi-Ggse4mpPZOLCMlna1ngs2WoarTYI0M6XWi-8NY2IJYvZnciP2DFqbwDcvkFJevgbnwuMrvX6Pk3AAHjrIzIAYFamWEtZ0zCvio-Kbqh4X7gB25f3qir21t8SlGCTGEvSA15PBkAMJQzVbuFO1yzirUziKOE9mGhCbZU2cwIlBGStxbytKINxnX3_O_-Qf-wgYjwoXJatIZrTNF9_BLDsQHCqNMA6A-1zkrp6SgDTOyA';

export interface OpenGameCircleResult {
  ok: boolean;
  reason?: string;
}

/**
 * 打开游戏圈首页：微信内用 wx.createPageManager 加载 MP 生成的 openlink。
 * 非微信环境（编辑器预览 / 单机版）会返回 ok=false，不抛异常，方便页面统一降级。
 */
export function openGameCircle(openlink: string = GAME_CLUB_HOME_OPENLINK): Promise<OpenGameCircleResult> {
  const g: any = globalThis as any;
  const wxApi = g.wx;
  const pageManager = typeof wxApi?.createPageManager === 'function' ? wxApi.createPageManager() : null;
  if (!pageManager || typeof pageManager.load !== 'function' || typeof pageManager.show !== 'function') {
    return Promise.resolve({ ok: false, reason: '当前环境不支持游戏圈' });
  }
  try {
    return Promise.resolve(pageManager.load({ openlink }))
      .then(() => {
        pageManager.show();
        return { ok: true };
      })
      .catch((err: any) => ({
        ok: false,
        reason: String(err?.errMsg ?? err?.message ?? err ?? '打开游戏圈失败'),
      }));
  } catch (err: any) {
    return Promise.resolve({
      ok: false,
      reason: String(err?.errMsg ?? err?.message ?? err ?? '打开游戏圈失败'),
    });
  }
}

export function createPlatform(opts: PlatformOptions = {}): PlatformPorts {
  if (!opts.forceFake && !opts.localOnly) {
    const cloud = CloudAdapter.fromWx({ log: opts.log });
    if (cloud) {
      const g: any = globalThis as any;
      if (opts.envId && g.wx && g.wx.cloud && typeof g.wx.cloud.init === 'function') {
        try {
          g.wx.cloud.init({ env: opts.envId, traceUser: true });
        } catch (e) {
          if (opts.log) opts.log('[platform] wx.cloud.init 失败', e);
        }
      }
      return {
        mode: 'cloud',
        cloud,
        config: cloud,
        rank: cloud,
        profile: cloud,
        telemetry: cloud,
        admin: cloud,
        ad: WechatAdAdapter.fromWx({
          units: opts.adUnits ?? {},
          log: opts.log,
        }) ?? (() => {
          opts.log?.('[ad] 未配置广告位 ID，使用模拟激励视频');
          return new SimulatedAdPort({ delayMs: 1500 });
        })(),
        storage: {
          get(key: string): string | null {
            try {
              const v = g.wx.getStorageSync(key);
              return typeof v === 'string' ? v : v == null ? null : String(v);
            } catch (e) {
              return null;
            }
          },
          set(key: string, value: string): void {
            try {
              g.wx.setStorageSync(key, value);
            } catch (e) {
              /* 存储满或被禁用时静默降级，不影响游戏 */
            }
          },
          remove(key: string): void {
            try {
              g.wx.removeStorageSync(key);
            } catch (e) {
              /* 同上 */
            }
          },
        },
        boot: () => cloud.boot(),
        ping: () => cloud.ping(),
        debug: {
          saveLog(key: string, text: string): void {
            try {
              g.wx.setStorageSync(key, text);
            } catch (e) {
              /* 掉盘不致命，调试用途 */
            }
          },
        },
      };
    }
  }
  const ports = fakePlatform(opts);

  // 隐私协议未同意的本地模式：云端口保持内存假实现（不 init 云、不联网），
  // 但本地存档/设置仍写 wx 存储，杀进程后进度不丢；这些数据不出设备、不上传。
  if (opts.localOnly) {
    const g: any = globalThis as any;
    if (g.wx && typeof g.wx.getStorageSync === 'function' && typeof g.wx.setStorageSync === 'function') {
      ports.storage = {
        get(key: string): string | null {
          try {
            const v = g.wx.getStorageSync(key);
            return typeof v === 'string' ? v : v == null ? null : String(v);
          } catch (e) {
            return null;
          }
        },
        set(key: string, value: string): void {
          try {
            g.wx.setStorageSync(key, value);
          } catch (e) {
            /* 存储不可用时静默降级 */
          }
        },
        remove(key: string): void {
          try {
            g.wx.removeStorageSync(key);
          } catch (e) {
            /* 忽略 */
          }
        },
      };
      ports.debug = {
        saveLog(key: string, text: string): void {
          try {
            g.wx.setStorageSync(key, text);
          } catch (e) {
            /* 调试日志失败不影响游戏 */
          }
        },
      };
    }

    // 榜单与埋点在本地模式下不产生任何联网/假成功：提交直接拒绝，列表为空。
    ports.rank = {
      async submit() {
        return { accepted: false, point: 0, best: 0, rank: 0, reason: 'local_only' };
      },
      async submitMany(boards: string[]) {
        return {
          submitted: 0,
          failed: boards.length,
          results: boards.map((boardId) => ({
            boardId,
            accepted: false,
            point: 0,
            best: 0,
            rank: 0,
            reason: 'local_only',
          })),
        };
      },
      async list(boardId: string) {
        // 端口要求带 boardId 回显；本地模式不联网，只回空榜。
        return { boardId, items: [], total: 0, nextCursor: '' };
      },
      async self(_boardId: string) {
        return { rank: null, total: 0, entry: null };
      },
    };
    ports.telemetry = {
      async send() {
        return { accepted: 0, dropped: [], serverTime: 0 };
      },
    };
  }
  return ports;
}

export { CloudAdapter } from './cloudAdapter';
export { FakeService } from './fakeService';
export { createDialogPort } from './dialogs';
export * from './types';
