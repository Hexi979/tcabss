/** 启动限流兜底：boot.get 失败退避重试一次，仍失败吃本地缓存/随包配置，不中断开局。 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { BootService, ConfigCache } from '../assets/scripts/app/boot';
import type { BootPayload, IConfigPort } from '../assets/scripts/platform/types';

const PAYLOAD = JSON.stringify({ version: 'v2', cards: [] });

function memCache(initial: ConfigCache | null = null) {
  let cur = initial;
  return {
    load: () => cur,
    save: (c: ConfigCache) => {
      cur = c;
    },
  };
}

const configStub = {} as IConfigPort;

function bootOf(fn: () => Promise<BootPayload>) {
  return fn;
}

test('boot.get 连续失败：退避重试一次后吃本地缓存', async () => {
  const logs: string[] = [];
  let calls = 0;
  const cache = memCache({ version: 'v2', hash: 'h2', payload: PAYLOAD, savedAt: 0, seasonId: '20261202' });
  const svc = new BootService({
    config: configStub,
    cache,
    boot: bootOf(async () => {
      calls += 1;
      throw new Error('请求过于频繁');
    }),
    retryDelayMs: 0,
    cacheTtlMs: 0,
    log: (...a: any[]) => logs.push(a.join(' ')),
  });
  const r = await svc.boot();
  assert.equal(calls, 2, '应重试一次');
  assert.equal(r.source, 'cache');
  assert.equal(r.version, 'v2');
  assert.equal(r.config.version, 'v2');
  assert.ok(logs.some((l) => l.includes('请求过于频繁')), '日志应保留失败原因');
});

test('boot.get 失败且无缓存：用随包配置继续开局', async () => {
  const svc = new BootService({
    config: configStub,
    cache: memCache(null),
    bundled: { version: 'v1', payload: JSON.stringify({ version: 'v1' }) },
    boot: bootOf(async () => {
      throw new Error('rate limit');
    }),
    retryDelayMs: 0,
    log: () => {},
  });
  const r = await svc.boot();
  assert.equal(r.source, 'bundled');
  assert.equal(r.config.version, 'v1');
});

test('boot.get 第一次失败、第二次成功：正常走远端', async () => {
  let calls = 0;
  const svc = new BootService({
    config: configStub,
    cache: memCache(null),
    boot: bootOf(async () => {
      calls += 1;
      if (calls === 1) throw new Error('timeout');
      return {
        seasonId: 's1',
        serverTime: 100,
        config: { version: 'v3', hash: 'h3', payload: PAYLOAD, publishedAt: 100, rolloutPercent: 100 },
      };
    }),
    retryDelayMs: 0,
    log: () => {},
  });
  const r = await svc.boot();
  assert.equal(calls, 2);
  assert.equal(r.source, 'remote');
  assert.equal(r.version, 'v3');
});
