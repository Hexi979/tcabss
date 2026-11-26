// fixture 自测：证明「该拒的都拒、干净的都放」，即误报率为零
// 运行：node tools/arch-assert/selftest.mjs
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const check = join(here, 'check.mjs');
const fixtures = join(here, 'fixtures');

/** 每个用例：目录名、期望退出码、期望命中的断言与最小条数 */
const CASES = [
  { dir: 'bad-a1', expect: 1, rule: 'A1', min: 2, why: 'app 层出现 wx. 与 window.wx' },
  { dir: 'bad-a2-app-entry', expect: 1, rule: 'A2', min: 1, why: 'app 从 platform 入口拿工厂' },
  { dir: 'bad-a2-domain', expect: 1, rule: 'A2', min: 1, why: 'domain 反向依赖 platform 适配器' },
  { dir: 'bad-a2-view', expect: 1, rule: 'A2', min: 1, why: 'view 直接依赖 platform 适配器' },
  { dir: 'bad-a2-cycle', expect: 1, rule: 'A2', min: 1, why: 'domain 内部 a↔b 成环' },
  { dir: 'good', expect: 0, rule: null, min: 0, why: '分层干净、注释里提到 wx 也不该报' },
];

let failures = 0;
for (const c of CASES) {
  const root = join(fixtures, c.dir);
  if (!existsSync(root)) {
    console.log(`✖ ${c.dir}：fixture 目录不存在`);
    failures += 1;
    continue;
  }
  const r = spawnSync(process.execPath, [check, '--root', root, '--skip-a3', '--json'], { encoding: 'utf8' });
  let report;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    console.log(`✖ ${c.dir}：输出不是 JSON\n${r.stdout}\n${r.stderr}`);
    failures += 1;
    continue;
  }
  const codeOk = r.status === c.expect;
  const ruleOk = c.rule === null ? report.a1.count + report.a2.count === 0 : report[c.rule.toLowerCase()].count >= c.min;
  if (codeOk && ruleOk) {
    console.log(`✔ ${c.dir.padEnd(18)} 退出码 ${r.status}（期望 ${c.expect}）  ${c.why}`);
  } else {
    console.log(
      `✖ ${c.dir.padEnd(18)} 退出码 ${r.status}（期望 ${c.expect}），A1=${report.a1.count} A2=${report.a2.count}（期望 ${c.rule ?? '无'}≥${c.min}）  ${c.why}`,
    );
    for (const v of [...report.a1.violations, ...report.a2.violations]) console.log(`     ${v.file}:${v.line} ${v.detail}`);
    failures += 1;
  }
}

// 真实仓库也必须零违规（误报率零的正面证据）
const repoRoot = join(here, '..', '..');
const real = spawnSync(process.execPath, [check, '--root', repoRoot, '--skip-a3', '--json'], { encoding: 'utf8' });
let realCount = -1;
try {
  const rep = JSON.parse(real.stdout);
  realCount = rep.a1.count + rep.a2.count;
} catch {
  realCount = -1;
}
if (realCount === 0) {
  console.log('✔ 真实仓库静态扫描          0 违规（无误报）');
} else {
  console.log(`✖ 真实仓库静态扫描          违规/解析失败：${realCount}`);
  failures += 1;
}

console.log(failures === 0 ? '\nfixture 自测全部通过：6 个用例，误报 0。' : `\n${failures} 个用例失败。`);
process.exit(failures === 0 ? 0 : 1);
