/**
 * T14 验收：两段加载、弱网重试、断网回退、版本号缓存命中与失效。
 * 跑法：npm run build && node --test dist/tests/bundleLoader.test.js（或 npm test）
 */
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { BundleLoader, defaultBundleSpecs, BundleSpec } from '../assets/scripts/app/bundleLoader';
import type { IBundleHost, IVersionStore } from '../assets/scripts/platform/types';

interface Call {
  kind: 'subpackage' | 'remote' | 'builtin';
  name: string;
  timeoutMs?: number;
  version?: string;
  baseUrl?: string;
}

/** 可编排行为的假宿主：按次数/名字决定成功或失败 */
function fakeHost(plan: Record<string, Array<'ok' | 'timeout'>> = {}): { host: IBundleHost; calls: Call[] } {
  const calls: Call[] = [];
  const counters: Record<string, number> = {};
  const nextResult = (name: string): 'ok' | 'timeout' => {
    const list = plan[name] ?? ['ok'];
    const i = counters[name] ?? 0;
    counters[name] = i + 1;
    return list[Math.min(i, list.length - 1)];
  };
  const host: IBundleHost = {
    async loadSubpackage(name, opts) {
      calls.push({ kind: 'subpackage', name, timeoutMs: opts.timeoutMs, version: opts.version });
      if (nextResult(name) === 'timeout') throw new Error('subpackage timeout');
    },
    async loadRemote(name, baseUrl, opts) {
      calls.push({ kind: 'remote', name, baseUrl, version: opts.version, timeoutMs: opts.timeoutMs });
      if (nextResult(name) === 'timeout') throw new Error('remote timeout');
    },
    async loadBuiltin(name) {
      calls.push({ kind: 'builtin', name });
      if (nextResult(`builtin:${name}`) === 'timeout') throw new Error('builtin missing');
    },
  };
  return { host, calls };
}

function memoryStore(seed: Record<string, { version: string; baseUrl: string }> = {}): IVersionStore & { data: Record<string, { version: string; baseUrl: string }> } {
  const data = { ...seed };
  return {
    data,
    async get(key) {
      return data[key] ?? null;
    },
    async set(key, value) {
      data[key] = value;
    },
    async remove(key) {
      delete data[key];
    },
  };
}

const BASE = 'https://cloud1-d8g73vasv3c6b1572-1538139679.tcloudbaseapp.com/escape-abss';
const SPECS: BundleSpec[] = defaultBundleSpecs(BASE, { 'art-main': '71a0e', 'art-p1': 'bc192', 'art-p2': '3ebc9', 'art-remote': '6633e' });

test('分段加载：节点 0 拉 art-main + p1，节点 4 拉 p2，节点 8 才拉远程包', async () => {
  const { host, calls } = fakeHost();
  const loader = new BundleLoader({ host, store: memoryStore(), specs: SPECS });

  await loader.preloadForNode(0);
  assert.deepEqual(calls.map((c) => c.name), ['art-main', 'art-p1'], '节点 0 不该提前拉 p2');
  assert.equal(loader.stateOf('art-p1'), 'ready');

  await loader.preloadForNode(3);
  assert.equal(calls.length, 2, '节点 3 仍不需要新包');

  await loader.preloadForNode(4);
  assert.deepEqual(calls.map((c) => c.name), ['art-main', 'art-p1', 'art-p2']);
  assert.equal(loader.stateOf('art-p2'), 'ready');

  await loader.preloadForNode(8);
  assert.deepEqual(calls.map((c) => c.name), ['art-main', 'art-p1', 'art-p2', 'art-remote']);
  const remoteCall = calls[3];
  assert.equal(remoteCall.kind, 'remote');
  assert.equal(remoteCall.baseUrl, BASE);
  assert.equal(remoteCall.version, '6633e');
});

test('弱网：分包首次超时、重试成功，不触发回退', async () => {
  const { host, calls } = fakeHost({ 'art-p1': ['timeout', 'ok'] });
  const loader = new BundleLoader({ host, store: memoryStore(), specs: SPECS });
  const events = await loader.preloadForNode(0);

  assert.equal(events.length, 2);
  const p1 = events.find((e) => e.name === 'art-p1')!;
  assert.equal(p1.state, 'ready');
  assert.equal(p1.attempts, 2, '应该重试一次');
  assert.equal(calls.filter((c) => c.kind === 'builtin').length, 0, '重试成功就不该回退');
  const p1Calls = calls.filter((c) => c.name === 'art-p1');
  assert.ok(p1Calls[1].timeoutMs && p1Calls[1].timeoutMs > (p1Calls[0].timeoutMs ?? 0), '重试超时时间应放宽');
});

test('断网：两次都失败后回退主包内置资源，标记 fallback 而不是 failed', async () => {
  const { host, calls } = fakeHost({ 'art-p1': ['timeout', 'timeout'], 'art-p2': ['timeout', 'timeout'] });
  const loader = new BundleLoader({ host, store: memoryStore(), specs: SPECS });
  await loader.preloadForNode(4);

  assert.equal(loader.stateOf('art-p1'), 'fallback');
  assert.equal(loader.stateOf('art-p2'), 'fallback');
  assert.deepEqual(
    calls.filter((c) => c.kind === 'builtin').map((c) => c.name),
    ['art-p1', 'art-p2'],
    '失败的两个包应回退到内置资源',
  );
  assert.ok(
    loader.history.filter((e) => e.name !== 'art-main').every((e) => e.state === 'fallback' && !!e.error),
    '两个失败包的历史都应标 fallback 并带原因',
  );
});

test('回退也失败时才是 failed（主包缺兜底资源）', async () => {
  const { host } = fakeHost({ 'art-p1': ['timeout', 'timeout'], 'builtin:art-p1': ['timeout'] });
  const loader = new BundleLoader({ host, store: memoryStore(), specs: SPECS });
  await loader.preloadForNode(0);
  assert.equal(loader.stateOf('art-p1'), 'failed');
});

test('版本号缓存命中：同版本同地址直接走缓存，不再下载', async () => {
  const store = memoryStore({ 'art-remote': { version: '6633e', baseUrl: BASE } });
  const { host, calls } = fakeHost();
  const loader = new BundleLoader({ host, store, specs: SPECS });
  await loader.preloadForNode(8);

  assert.equal(loader.stateOf('art-remote'), 'cache-hit');
  assert.equal(calls.filter((c) => c.kind === 'remote').length, 1);
  const remoteCall = calls.find((c) => c.kind === 'remote')!;
  assert.equal(remoteCall.version, '6633e', '命中缓存也要把版本号交给宿主做校验');
});

test('版本号变化：缓存失效，重新拉远程包并回写索引', async () => {
  const store = memoryStore({ 'art-remote': { version: '000000', baseUrl: BASE } });
  const { host, calls } = fakeHost();
  const specs = defaultBundleSpecs(BASE, { 'art-main': '71a0e', 'art-p1': 'bc192', 'art-p2': '3ebc9', 'art-remote': '6633e' });
  const loader = new BundleLoader({ host, store, specs });
  await loader.preloadForNode(8);

  assert.equal(loader.stateOf('art-remote'), 'ready');
  assert.equal(calls.filter((c) => c.kind === 'remote').length, 1, '版本变化后才真正下载一次');
  assert.equal(store.data['art-remote'].version, '6633e', '拉完应把新版本写回索引');
});

test('缓存索引说命中但本地已失效：自动清索引并重新拉取', async () => {
  const store = memoryStore({ 'art-remote': { version: '6633e', baseUrl: BASE } });
  const { host, calls } = fakeHost({ 'art-remote': ['timeout', 'ok'] });
  const loader = new BundleLoader({ host, store, specs: SPECS });
  await loader.preloadForNode(8);

  assert.equal(loader.stateOf('art-remote'), 'ready', '第一次失败后应重试成功');
  assert.equal(calls.filter((c) => c.kind === 'remote').length, 2);
  assert.equal(store.data['art-remote'].version, '6633e');
});
test('并发 preload 同一节点：每个包只 loadBundle 一次', async () => {
  const calls: string[] = [];
  const host: IBundleHost = {
    async loadSubpackage(name) {
      calls.push(name);
      await new Promise((r) => setTimeout(r, 5));
    },
    async loadRemote(name) {
      calls.push(name);
    },
    async loadBuiltin(name) {
      calls.push(name);
    },
  };
  const loader = new BundleLoader({ host, store: memoryStore(), specs: SPECS });
  await Promise.all([loader.preloadForNode(0), loader.preloadForNode(0)]);
  assert.deepEqual(calls, ['art-main', 'art-p1'], '并发调用不应重复加载');
});