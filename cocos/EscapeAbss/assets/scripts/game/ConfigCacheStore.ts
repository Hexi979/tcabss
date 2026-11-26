/**
 * Cocos 侧的配置缓存：cc.sys.localStorage 实现 ConfigCacheStore。
 * platform/app 两层不认识 cc，只有这个文件桥接宿主存储。
 */
import { sys } from 'cc';
import { ConfigCache, ConfigCacheStore } from '../app/boot';

const KEY = 'abss_cfg_cache';

export function createCocosCache(): ConfigCacheStore {
  return {
    load(): ConfigCache | null {
      try {
        const raw = sys.localStorage.getItem(KEY);
        return raw ? (JSON.parse(raw) as ConfigCache) : null;
      } catch (e) {
        return null;
      }
    },
    save(cache: ConfigCache): void {
      try {
        sys.localStorage.setItem(KEY, JSON.stringify(cache));
      } catch (e) {
        console.warn('[cache] 写本地缓存失败', e);
      }
    },
  };
}
