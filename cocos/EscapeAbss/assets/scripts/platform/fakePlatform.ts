import { CloudAdapter } from './cloudAdapter';
import { FakeService } from './fakeService';
import type { PlatformOptions, PlatformPorts } from './types';

/** 全假环境：编辑器预览、单元测试、断网兜底 */
export function fakePlatform(opts: PlatformOptions = {}): PlatformPorts {
  const service = new FakeService({
    published: { version: 'v1', payload: JSON.stringify({ source: 'fake', cards: 32 }) },
  });
  const cloud = new CloudAdapter(service.transport, { log: opts.log });
  const memStore = new Map<string, string>();
  return {
    mode: 'fake',
    cloud,
    config: cloud,
    rank: cloud,
    profile: cloud,
    boot: () => cloud.boot(),
    ping: () => cloud.ping(),
    debug: {
      saveLog(key: string, text: string): void {
        memStore.set(key, text);
      },
    },
  };
}
