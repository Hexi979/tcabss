/**
 * 校验 settings 里声明的 server / remoteBundles / subpackages 与实际产物、线上文件一致。
 * 直接读构建产物，不猜路径：分包与远程包地址都从 settings.assets 里取。
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'EscapeAbss/build/wechatgame';
const srcDir = join(dir, 'src');
const settingsFile = readdirSync(srcDir).find((f) => /^settings[^/]*\.json$/.test(f));
if (!settingsFile) throw new Error('找不到 settings');

const assets = JSON.parse(readFileSync(join(srcDir, settingsFile), 'utf8')).assets ?? {};
const server = String(assets.server ?? '');
const subs = assets.subpackages ?? [];
const remotes = assets.remoteBundles ?? [];
const vers = assets.bundleVers ?? {};
const gameJson = JSON.parse(readFileSync(join(dir, 'game.json'), 'utf8'));

const rows = [];
const fail = [];
const ok = (cond, msg, extra = '') => {
  rows.push(`${cond ? '✓' : '✗'} ${msg}${extra ? `  ${extra}` : ''}`);
  if (!cond) fail.push(msg);
};

ok(!!server, 'settings.assets.server 已配置', server);
ok(subs.length === 2, '两个普通分包已声明', subs.join(' / '));

for (const name of subs) {
  const declared = (gameJson.subpackages ?? []).find((s) => s.name === name);
  ok(!!declared, `game.json 有分包 ${name}`, declared?.root ?? '');
  if (!declared) continue;
  const root = join(dir, declared.root);
  ok(existsSync(join(root, 'game.js')), `${name} 有 game.js 入口`);
  const ver = vers[name];
  const cfg = join(root, `config.${ver}.json`);
  ok(existsSync(cfg), `${name} config 文件名与 bundleVers 对齐`, `config.${ver}.json`);
}

for (const name of remotes) {
  const ver = vers[name];
  const url = `${server}remote/${name}/config.${ver}.json`;
  const script = join(dir, 'src', 'bundle-scripts', name, `index.${ver}.js`);
  ok(existsSync(script), `远程包 ${name} 脚本留在本地 src/bundle-scripts`, existsSync(script) ? `index.${ver}.js` : '缺失（引擎回调会不返回）');
  ok(!existsSync(join(dir, 'remote', name, `index.${ver}.js`)), `远程包 ${name} 脚本没有推到 CDN`);
  try {
    const r = await fetch(url);
    ok(r.ok, `远程包 ${name} config 可下载`, `HTTP ${r.status}`);
    const cfg = await r.json();
    const cfgName = cfg.bundle ?? cfg.name;
    ok(cfgName === name, `远程包 ${name} config 内容归属正确`, String(cfgName));
  } catch (e) {
    ok(false, `远程包 ${name} 下载失败`, e.message);
  }
  const local = join(dir, 'remote', name);
  ok(existsSync(local), `本地 remote/${name} 已产出`);
}

console.log(rows.join('\n'));
console.log(fail.length ? `\n${fail.length} 项不符合` : '\n全部一致');
process.exit(fail.length ? 1 : 0);
