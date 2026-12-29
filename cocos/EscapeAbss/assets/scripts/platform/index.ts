/**
 * platform 入口：宿主探测 + 端口装配。app 层只从这里拿三件套，不关心背后是 wx 还是假服务。
 * 注意：PlatformPorts / PlatformOptions 定义在 types.ts，app 层只允许引用类型，不引入本文件。
 */
import { CloudAdapter } from './cloudAdapter';
import { fakePlatform } from './fakePlatform';
import { SimulatedAdPort, WechatAdAdapter } from './rewardedAd';
import { BootPayload, PlatformOptions, PlatformPorts } from './types';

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
