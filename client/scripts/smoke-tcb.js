/**
 * 真机替代验证：用 tcb CLI 充当 wx.cloud.callFunction 的传输层，
 * 把 CloudAdapter + 启动拉配置 / 逐节点存档 / 结算提交榜 跑在真实云环境上。
 * 用法：node scripts/smoke-tcb.js [envId]
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { CloudAdapter } = require('../dist/assets/scripts/platform/cloudAdapter');
const { runFullFlow, memoryCacheStore } = require('../dist/assets/scripts/app/flow');

const ENV = process.argv[2] || 'cloud1-d8g73vasv3c6b1572';
const TCB = process.env.TCB_BIN || 'tcb';

function callTcb(args) {
  if (process.platform === 'win32') {
    const line = [TCB].concat(args).map((a) => (/[^\w.:\\/@-]/.test(a) ? `"${a}"` : a)).join(' ');
    const res = spawnSync(process.env.ComSpec || 'cmd.exe', ['/c', line], { encoding: 'utf8' });
    return res.stdout || '';
  }
  return execFileSync(TCB, args, { encoding: 'utf8' });
}

async function callFn(name, data) {
  const dir = path.join(__dirname, '..', '.tmp');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `smoke-${name}-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(data), 'utf8');
  const raw = callTcb(['fn', 'invoke', name, '-e', ENV, '-d', `@${file}`, '--json']);
  try {
    fs.unlinkSync(file);
  } catch (e) {}
  const start = raw.indexOf('{');
  if (start < 0) throw new Error('tcb 无输出: ' + raw.slice(-400));
  const outer = JSON.parse(raw.slice(start));
  const ret = outer && outer.data && outer.data.RetMsg;
  if (!ret) throw new Error('缺少 RetMsg: ' + raw.slice(-400));
  const envelope = JSON.parse(ret);
  return envelope;
}

async function main() {
  const cloud = new CloudAdapter(callFn, { timeoutMs: 60000, retries: 1, log: (...a) => console.log(...a) });
  const platform = { mode: 'cloud', cloud, config: cloud, rank: cloud, ping: () => cloud.ping() };
  const cache = memoryCacheStore();

  const started = Date.now();
  const result = await runFullFlow({
    platform,
    cache,
    runId: `smoke-${started}`,
    difficulty: 1,
    nodePlan: [0, 3, 6, 9, 12],
    hpPerNode: 4,
    cleared: true,
    log: (...a) => console.log(...a),
  });

  console.log('--- 结果 ---');
  console.log(JSON.stringify({
    boot: { source: result.boot.source, version: result.boot.version, seasonId: result.boot.seasonId, elapsedMs: result.boot.elapsedMs },
    commits: result.commits,
    conflicts: result.conflicts,
    settlement: result.settlement,
    elapsedMs: result.elapsedMs,
  }, null, 2));

  const self = await cloud.self('season_point');
  console.log('个人通关榜名次:', JSON.stringify(self));
}

main().catch((e) => {
  console.error('smoke 失败:', e && e.message, e && e.data ? JSON.stringify(e.data) : '');
  process.exit(1);
});
