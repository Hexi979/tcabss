/**
 * T11 体积报告：按主包 / 分包 / 远程包统计，执行主包预算门禁。
 * 主包 > main-warn（默认 3.6MB）告警（exit 2），> main-block（默认 4.0MB）阻断（exit 1）。
 *
 * 用法：
 *   node tools/budget-report.mjs --dir EscapeAbss/build/wechatgame-t33 [--main-warn 3.6] [--main-block 4.0] [--out reports]
 * 产物：<out>/build-report.json 与 <out>/build-report.md
 */
import { readdirSync, readFileSync, statSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, basename, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};

const buildDir = arg('dir', 'EscapeAbss/build/wechatgame');
const warnMb = Number(arg('main-warn', '3.6'));
const blockMb = Number(arg('main-block', '4.0'));
const outDir = arg('out', 'reports');

if (!existsSync(buildDir)) {
  console.error(`[budget] 找不到构建目录 ${buildDir}`);
  process.exit(1);
}

const MB = 1024 * 1024;
const walk = (dir, prefix = '') => {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (st.isDirectory()) out.push(...walk(p, rel));
    else out.push({ path: rel, bytes: st.size });
  }
  return out;
};

const all = walk(buildDir);
const isMain = (p) => !p.startsWith('subpackages/') && !p.startsWith('remote/');
const isRemote = (p) => p.startsWith('remote/');

const sum = (items, pred) => items.filter((f) => pred(f.path)).reduce((n, f) => n + f.bytes, 0);

// 分包
const subDirs = existsSync(join(buildDir, 'subpackages'))
  ? readdirSync(join(buildDir, 'subpackages')).filter((n) => statSync(join(buildDir, 'subpackages', n)).isDirectory())
  : [];
const subpackages = subDirs.map((name) => ({
  name,
  bytes: sum(all, (p) => p.startsWith(`subpackages/${name}/`)),
}));

const mainBytes = sum(all, isMain);
const remoteBytes = sum(all, isRemote);
const subTotal = subpackages.reduce((n, s) => n + s.bytes, 0);
const totalBytes = mainBytes + subTotal;

// 大文件（含目录归属）
const topFiles = all
  .filter((f) => !isRemote(f.path))
  .sort((a, b) => b.bytes - a.bytes)
  .slice(0, 15)
  .map((f) => ({
    path: f.path,
    kb: Math.round((f.bytes / 1024) * 10) / 10,
    package: f.path.startsWith('subpackages/') ? f.path.split('/')[1] : 'main',
  }));

// 未进图集的大图（源码侧扫描，给出后续压缩清单）
const LOOSE_WARN_KB = 512;
const atlasDirs = new Set();
const artPackPath = arg('art-pack', 'EscapeAbss/assets/art/art-pack.json');
let looseImages = [];
if (existsSync(artPackPath)) {
  const pack = JSON.parse(readFileSync(artPackPath, 'utf8'));
  for (const a of Object.values(pack.atlases || {})) atlasDirs.add(a.dir);
  const root = dirname(artPackPath);
  const scan = (dir, prefix = '') => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { scan(p, prefix ? `${prefix}/${name}` : name); continue; }
      if (!/\.(png|jpg|jpeg)$/i.test(name)) continue;
      const rel = prefix ? `${prefix}/${name}` : name;
      if ([...atlasDirs].some((d) => rel.startsWith(d))) continue;
      const kb = statSync(p).size / 1024;
      if (kb > LOOSE_WARN_KB) looseImages.push({ path: rel, kb: Math.round(kb) });
    }
  };
  scan(root);
  looseImages = looseImages.sort((a, b) => b.kb - a.kb).slice(0, 20);
}

const mainMb = mainBytes / MB;
const status = mainMb > blockMb ? 'block' : mainMb > warnMb ? 'warn' : 'ok';

let gitRev = '';
try {
  gitRev = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
} catch { /* 非 git 环境忽略 */ }

const report = {
  generatedAt: new Date().toISOString(),
  gitRev,
  buildDir,
  budgets: { mainWarnMb: warnMb, mainBlockMb: blockMb },
  status,
  main: { bytes: mainBytes, mb: +mainMb.toFixed(2) },
  subpackages: subpackages.map((s) => ({ ...s, mb: +(s.bytes / MB).toFixed(2) })),
  subTotalMb: +(subTotal / MB).toFixed(2),
  totalMb: +(totalBytes / MB).toFixed(2),
  remote: { bytes: remoteBytes, mb: +(remoteBytes / MB).toFixed(2) },
  topFiles,
  looseImages,
};

mkdirSync(outDir, { recursive: true });
const base = `build-report-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
writeFileSync(join(outDir, `${base}.json`), JSON.stringify(report, null, 2), 'utf8');

const lines = [];
lines.push(`# 构建体积报告（${status.toUpperCase()}）`);
lines.push('');
lines.push(`- 生成时间：${report.generatedAt}`);
lines.push(`- 构建目录：${buildDir}`);
lines.push(`- Git：${gitRev || '(未取到)'}`);
lines.push(`- 门禁：主包 > ${warnMb} MB 告警，> ${blockMb} MB 阻断`);
lines.push('');
lines.push('| 包 | 体积 | 占合计 |');
lines.push('| --- | --- | --- |');
lines.push(`| 主包 | ${report.main.mb} MB | ${((mainBytes / totalBytes) * 100).toFixed(1)}% |`);
for (const s of report.subpackages) lines.push(`| 分包 ${s.name} | ${s.mb} MB | ${((s.bytes / totalBytes) * 100).toFixed(1)}% |`);
lines.push(`| 分包合计 | ${report.subTotalMb} MB | ${((subTotal / totalBytes) * 100).toFixed(1)}% |`);
lines.push(`| 上传包合计（不含远程） | ${report.totalMb} MB | 100% |`);
lines.push(`| 远程包（CDN，不计入包体） | ${report.remote.mb} MB | — |`);
lines.push('');
lines.push('## 最大的 15 个文件');
lines.push('');
lines.push('| 文件 | 包 | KB |');
lines.push('| --- | --- | --- |');
for (const f of topFiles) lines.push(`| ${f.path} | ${f.package} | ${f.kb} |`);
lines.push('');
if (looseImages.length) {
  lines.push(`## 未进图集的大图（> ${LOOSE_WARN_KB} KB，按体积降序，前 ${looseImages.length} 张）`);
  lines.push('');
  lines.push('这些图直接按 PNG 出包，是后续压缩/图集化的优先对象：');
  lines.push('');
  lines.push('| 文件 | KB |');
  lines.push('| --- | --- |');
  for (const f of looseImages) lines.push(`| ${f.path} | ${f.kb} |`);
  lines.push('');
}
lines.push(`## 结论：${status === 'ok' ? '主包在预算内' : status === 'warn' ? `主包 ${report.main.mb} MB，已超 ${warnMb} MB 告警线` : `主包 ${report.main.mb} MB，已超 ${blockMb} MB 阻断线`}`);
writeFileSync(join(outDir, `${base}.md`), lines.join('\n'), 'utf8');

console.log(`[budget] 主包 ${report.main.mb} MB / 分包 ${report.subTotalMb} MB / 合计 ${report.totalMb} MB / 远程 ${report.remote.mb} MB`);
console.log(`[budget] 门禁 ${warnMb}~${blockMb} MB -> ${status}`);
console.log(`[budget] 报告 ${join(outDir, `${base}.md`)}`);
process.exit(status === 'block' ? 1 : status === 'warn' ? 2 : 0);
