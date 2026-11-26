/**
 * platform 入口：宿主探测 + 端口装配。app 层只从这里拿三件套，不关心背后是 wx 还是假服务。
 * 注意：PlatformPorts / PlatformOptions 定义在 types.ts，app 层只允许引用类型，不引入本文件。
 */
import { CloudAdapter } from './cloudAdapter';
import { fakePlatform } from './fakePlatform';
import { BootPayload, PlatformOptions, PlatformPorts } from './types';

export function createPlatform(opts: PlatformOptions = {}): PlatformPorts {
  if (!opts.forceFake) {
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
  return fakePlatform(opts);
}

export { CloudAdapter } from './cloudAdapter';
export { FakeService } from './fakeService';
export * from './types';
