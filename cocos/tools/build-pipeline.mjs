/**
 * T11 构建管线：自动图集校验 → 分包/远程重排 → 资源版本号 → manifest → 体积门禁。
 *
 * 用法：
 *   node tools/build-pipeline.mjs --dir EscapeAbss/build/wechatgame-t33 \
 *     [--base-url https://.../escape-abss] [--out reports] \
 *     [--main-warn 3.6] [--main-block 4.0] [--skip-postprocess] [--deploy]
 *
 * 退出码：0 通过；1 阻断（图集不合规 / 主包超 4.0MB）；2 告警（主包超 3.6MB）
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const flag = (n) => argv.includes(`--${n}`);

const buildDir = arg('dir', 'EscapeAbss/build/wechatgame');
const baseUrl = arg('base-url', '').replace(/\/+$/, '');
const outDir = arg('out', 'reports');
const warnMb = arg('main-warn', '3.6');
const blockMb = arg('main-block', '4.0');

const run = (tool, args, { allowWarn = false } = {}) => {
  const r = spawnSync(process.execPath, [join(here, tool), ...args], { encoding: 'utf8' });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  if (out) console.log(out);
  if (r.status === 2 && allowWarn) return r.status;
  if (r.status !== 0) {
    process.exit(r.status === 1 ? 1 : 1);
  }
  return 0;
};

// 1. 自动图集与压缩预设
run('check-atlas.mjs', []);

// 2. 分包 / 远程包重排（幂等）
if (!flag('skip-postprocess')) {
  const args = ['--dir', buildDir];
  if (baseUrl) args.push('--base-url', baseUrl);
  run('postprocess-wechat.mjs', args);
}

if (!existsSync(join(buildDir, 'src'))) {
  console.error(`[pipeline] ${buildDir} 不像构建产物目录`);
  process.exit(1);
}

// 3. 资源版本号：对 settings、game.json、全部 config.*.json 与文件清单做内容哈希
const settingsFile = readdirSync(join(buildDir, 'src')).find((f) => /^settings.*\.json$/.test(f));
const configs = [];
const walk = (dir, prefix = '') => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, prefix ? `${prefix}/${name}` : name);
    else {
      const rel = prefix ? `${prefix}/${name}` : name;
      configs.push({ rel, size: statSync(p).size });
    }
  }
};
walk(join(buildDir, 'subpackages'), 'subpackages');
walk(join(buildDir, 'remote'), 'remote');

const hash = createHash('sha256');
// 同一份产物重复跑管线必须得到同一个版本号：先把上次写入的 assetVersion 剔掉再哈希
let settingsCanon = '';
if (settingsFile) {
  const s = JSON.parse(readFileSync(join(buildDir, 'src', settingsFile), 'utf8'));
  if (s.assets) delete s.assets.assetVersion;
  settingsCanon = JSON.stringify(s);
}
hash.update(settingsCanon);
hash.update(readFileSync(join(buildDir, 'game.json'), 'utf8'));
for (const f of [...configs].sort((a, b) => a.rel.localeCompare(b.rel))) {
  hash.update(`${f.rel}:${f.size}`);
  if (/config\..*\.json$/.test(f.rel)) hash.update(readFileSync(join(buildDir, f.rel), 'utf8'));
}
const assetVersion = hash.digest('hex').slice(0, 10);

// 图集是否真正合进包：构建后各 bundle 的 config 出现 cc.SpriteAtlas 类型或 packs 分组即为已合图
let atlasPacked = false;
try {
  for (const f of configs.filter((c) => /config(\..*)?\.json$/.test(c.rel))) {
    const text = readFileSync(join(buildDir, f.rel), 'utf8');
    if (text.includes('cc.SpriteAtlas') || text.includes('"packs"')) { atlasPacked = true; break; }
  }
} catch { /* 忽略 */ }
if (!atlasPacked) {
  console.warn('[pipeline] ⚠ 图集未合并：构建产物里没有 cc.SpriteAtlas，.pac 需要先在编辑器导入一次才会真正合图');
}

// 写入 settings 与 version.json，供客户端/发布脚本读取
if (settingsFile) {
  const p = join(buildDir, 'src', settingsFile);
  const s = JSON.parse(readFileSync(p, 'utf8'));
  s.assets = s.assets || {};
  s.assets.assetVersion = assetVersion;
  writeFileSync(p, JSON.stringify(s, null, 2), 'utf8');
}
const versionDoc = {
  assetVersion,
  builtAt: new Date().toISOString(),
  baseUrl,
  atlasPacked,
  mainWarnMb: Number(warnMb),
  mainBlockMb: Number(blockMb),
};
writeFileSync(join(buildDir, 'version.json'), JSON.stringify(versionDoc, null, 2), 'utf8');
console.log(`[pipeline] 资源版本号 ${assetVersion}`);

// 4. 远程包 manifest（版本号改用资源版本号，不再手填）
const remoteDir = join(buildDir, 'remote', 'art-remote');
if (existsSync(remoteDir)) {
  // manifest 里的 version 必须等于引擎实际使用的包版本（config.<ver>.json 的文件名）
  const cfg = readdirSync(remoteDir).find((f) => /^config\..*\.json$/.test(f));
  const bundleVer = cfg ? cfg.replace(/^config\./, '').replace(/\.json$/, '') : assetVersion;
  run('publish-remote.mjs', [
    '--dir', remoteDir,
    '--out', join(buildDir, 'remote', 'manifest.json'),
    ...(baseUrl ? ['--base', baseUrl] : []),
    '--version', bundleVer,
  ]);
  // 默认部署远程包：每次构建生成的 config.<ver>.json 版本号都会变，
  // 只构建不部署会让真机请求 404 并回退主包（0.1.9/0.1.19 各踩一次）。--skip-deploy 可跳过。
  if (baseUrl && !flag('skip-deploy')) {
    if (!baseUrl) {
      console.error('[pipeline] --deploy 需要同时给 --base-url');
      process.exit(1);
    }
    const r = spawnSync('tcb', ['hosting', 'deploy', join(buildDir, 'remote'), 'escape-abss/remote', '-e', arg('env', 'cloud1-d8g73vasv3c6b1572')], { encoding: 'utf8', shell: process.platform === 'win32' });
    console.log(`${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-3).join('\n'));
    if (r.status !== 0) process.exit(1);
  }
}

// 5. 体积门禁
const warnStatus = run('budget-report.mjs', ['--dir', buildDir, '--out', outDir, '--main-warn', warnMb, '--main-block', blockMb], { allowWarn: true });
writeFileSync(join(buildDir, 'version.json'), JSON.stringify({ ...versionDoc, gate: warnStatus === 2 ? 'warn' : 'ok' }, null, 2), 'utf8');

console.log(`[pipeline] 完成，资源版本号 ${assetVersion}，体积门禁 ${warnStatus === 2 ? 'WARN' : 'OK'}`);
process.exit(warnStatus === 2 ? 2 : 0);
