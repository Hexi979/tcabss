/**
 * T14 远程包真机网络烟测：拿线上静态托管的真实地址跑一遍加载器，
 * 覆盖正常 / 弱网（首包超时后重试成功）/ 断网（全部失败回退）三种路径。
 * 跑法：npm run build && node dist/tools/bundleSmoke.js
 */
import { BundleLoader, defaultBundleSpecs, BundleSpec } from '../assets/scripts/app/bundleLoader';
import type { IBundleHost, IVersionStore } from '../assets/scripts/platform/types';

const BASE = process.env.BUNDLE_BASE ?? 'https://cloud1-d8g73vasv3c6b1572-1538139679.tcloudbaseapp.com/escape-abss';
const REMOTE_VERSION = process.env.REMOTE_VERSION ?? '6633e';

type Net = 'online' | 'slow' | 'offline';

function httpHost(net: Net): { host: IBundleHost; log: string[] } {
  const log: string[] = [];
  const hits: Record<string, number> = {};
  const download = async (url: string, timeoutMs: number): Promise<number> => {
    if (net === 'offline') throw new Error('离线：请求未发出');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return (await r.arrayBuffer()).byteLength;
    } finally {
      clearTimeout(timer);
    }
  };

  const host: IBundleHost = {
    async loadSubpackage(name, opts) {
      // 分包在线上就是包内文件，这里模拟「读本地包索引」的耗时
      const n = (hits[name] = (hits[name] ?? 0) + 1);
      log.push(`分包 ${name} v${opts.version ?? '-'} 第${n}次`);
      if (net === 'offline') throw new Error('离线：分包不可用');
      // 弱网：每个分包第一次都超时，重试（超时上限放宽）才成功
      if (net === 'slow' && n === 1) throw new Error(`分包 ${name} 超时 ${opts.timeoutMs}ms`);
      if (opts.timeoutMs < 3000) throw new Error(`分包 ${name} 超时上限过短 ${opts.timeoutMs}ms`);
    },
    async loadRemote(name, baseUrl, opts) {
      log.push(`远程 ${name} v${opts.version} 超时上限 ${opts.timeoutMs}ms`);
      const url = `${baseUrl}/remote/${name}/config.${opts.version}.json`;
      const size = await download(url, opts.timeoutMs);
      if (size <= 0) throw new Error('空响应');
      await download(`${baseUrl}/remote/${name}/index.${opts.version}.js`, opts.timeoutMs);
    },
    async loadBuiltin(name) {
      log.push(`回退主包 ${name}`);
      if (net === 'offline' && name === 'art-p1') return; // 主包在本地，恒可用
    },
  };
  return { host, log };
}

function store(): IVersionStore & { data: Record<string, { version: string; baseUrl: string }> } {
  const data: Record<string, { version: string; baseUrl: string }> = {};
  return {
    data,
    async get(k) {
      return data[k] ?? null;
    },
    async set(k, v) {
      data[k] = v;
    },
    async remove(k) {
      delete data[k];
    },
  };
}

const SPECS: BundleSpec[] = defaultBundleSpecs(BASE, {
  'art-p1': 'bc192',
  'art-p2': '3ebc9',
  'art-remote': REMOTE_VERSION,
});

async function run(label: string, net: Net) {
  const { host, log } = httpHost(net);
  const s = store();
  const loader = new BundleLoader({ host, store: s, specs: SPECS, timeoutMs: net === 'slow' ? 2000 : 8000, retryTimeoutMs: 12000 });
  const t0 = Date.now();
  await loader.preloadForNode(0);
  await loader.preloadForNode(4);
  await loader.preloadForNode(8);
  const states = ['art-p1', 'art-p2', 'art-remote'].map((n) => `${n}=${loader.stateOf(n)}`);
  console.log(`\n[${label}] ${Date.now() - t0}ms`);
  console.log('  状态：', states.join('  '));
  console.log('  调用：', log.join(' | '));
  return loader;
}

(async () => {
  console.log(`目标 ${BASE}  remote v${REMOTE_VERSION}`);

  const normal = await run('正常网络', 'online');
  const slow = await run('弱网（首包超时）', 'slow');
  const offline = await run('断网', 'offline');

  const checks: Array<[string, boolean]> = [
    ['正常：三段都 ready', normal.stateOf('art-p1') === 'ready' && normal.stateOf('art-p2') === 'ready' && normal.stateOf('art-remote') === 'ready'],
    ['弱网：p1 重试后仍 ready', slow.stateOf('art-p1') === 'ready'],
    ['弱网：远程包 ready', slow.stateOf('art-remote') === 'ready'],
    ['断网：p1 回退', offline.stateOf('art-p1') === 'fallback'],
    ['断网：p2 回退或失败不崩', offline.stateOf('art-p2') === 'fallback' || offline.stateOf('art-p2') === 'failed'],
    ['断网：远程包回退', offline.stateOf('art-remote') === 'fallback' || offline.stateOf('art-remote') === 'failed'],
  ];
  let pass = 0;
  for (const [name, ok] of checks) {
    console.log(`${ok ? '✓' : '✗'} ${name}`);
    if (ok) pass += 1;
  }
  console.log(`\n${pass}/${checks.length} 通过`);
  process.exit(pass === checks.length ? 0 : 1);
})();
