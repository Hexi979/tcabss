#!/usr/bin/env node
/**
 * 《逃出 Abss》提交前架构断言（对应《客户端架构说明与接口定义》§8.1）
 *   A1 平台接口只出现在适配层
 *   A2 依赖方向单向、无环
 *   A3 脱离平台可跑通一局
 *
 * 用法：
 *   node tools/arch-assert/check.mjs                 # 全量扫，跑 A3
 *   node tools/arch-assert/check.mjs --staged         # 只报本次暂存文件的违规（钩子用）
 *   node tools/arch-assert/check.mjs --skip-a3        # 只做静态断言
 *   node tools/arch-assert/check.mjs --json           # 机器可读
 *   node tools/arch-assert/check.mjs --root <dir>     # 指定仓库根（fixture / demo 用）
 * 环境变量：ARCH_A3_CMD 覆盖 A3 命令；ARCH_SKIP_A3=1 跳过 A3
 *
 * 退出码：0 全部通过；1 有违规；2 环境错误（找不到扫描目录等）
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

// ---------- 参数 ----------
const argv = process.argv.slice(2);
const hasFlag = (n) => argv.includes(`--${n}`);
const flagValue = (n, def) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};

const repoRoot = resolve(flagValue('root', process.cwd()));
const onlyStaged = hasFlag('staged');
const skipA3 = hasFlag('skip-a3') || process.env.ARCH_SKIP_A3 === '1';
const jsonMode = hasFlag('json');
const useColor = !jsonMode && process.stdout.isTTY === true;
const c = (code, s) => (useColor ? `\u001b[${code}m${s}\u001b[0m` : s);
const red = (s) => c(31, s);
const green = (s) => c(32, s);
const yellow = (s) => c(33, s);
const dim = (s) => c(2, s);

// ---------- 扫描范围 ----------
/** 跳过的目录：产物、依赖、缓存，避免把 dist/build 当源码扫 */
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'temp',
  'library',
  'local',
  'profiles',
  'settings',
  '.git',
  '.tmp',
  'output',
  'fixtures', // 自测用的违规样例，不能算进真实仓库
]);

/** 找出所有「assets/scripts」源码根：client 与 cocos 工程各一份 */
function findScriptRoots(root) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      if (SKIP_DIRS.has(e.name)) continue;
      const p = join(dir, e.name);
      if (e.name === 'assets') {
        const scripts = join(p, 'scripts');
        if (existsSync(scripts)) found.push(scripts);
        continue;
      }
      walk(p, depth + 1);
    }
  };
  walk(root, 0);
  return found;
}

/** 递归取 .ts/.js 源码（排除 .d.ts 与 .meta） */
function listSources(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        walk(join(d, e.name));
      } else if (/\.(ts|js)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) {
        out.push(join(d, e.name));
      }
    }
  };
  walk(dir);
  return out;
}

// ---------- A1：平台符号只能在 platform 层 ----------
// 文档给的 5 个模式，外加 globalThis.wx（这是现有代码里唯一能绕过 window.wx 的写法）
// 例外：邮箱域名 @qq.com 属于文案里的联系方式，不是 QQ 小游戏 SDK 调用，故要求符号前不能是 @ 或标识符字符
const A1_PATTERN = /(?<![@\w])(?:wx\.|tt\.|qq\.)|WeChat|window\.wx|globalThis\.wx/;

/** 去掉注释但保留行号：注释里讲「wx」不算违规，避免误报 */
function stripComments(text) {
  let inBlock = false;
  return text
    .split('\n')
    .map((line) => {
      let out = '';
      let i = 0;
      while (i < line.length) {
        if (inBlock) {
          const end = line.indexOf('*/', i);
          if (end === -1) {
            i = line.length;
          } else {
            inBlock = false;
            i = end + 2;
          }
          continue;
        }
        if (line[i] === '/' && line[i + 1] === '*') {
          inBlock = true;
          i += 2;
          continue;
        }
        if (line[i] === '/' && line[i + 1] === '/') break;
        out += line[i];
        i += 1;
      }
      return out;
    })
    .join('\n');
}

// ---------- A2：层规则 ----------
/**
 * 一层允许依赖哪些层（严格按 §8.1）：
 *   domain 不得引用 app/ view/ platform/（纯规则层，改用端口不变量由 app 注入）
 *   view   不得引用 platform/
 *   app    不得直接引用 platform 入口，只允许 platform/types 里的端口与常量
 *   platform 是最内层，不得反向依赖任何业务层
 *   game   是装配根（GameEntry），允许接线所有层
 */
const LAYER_ALLOW = {
  platform: [],
  domain: [],
  app: ['domain', 'platform'],
  view: ['app', 'domain'],
  game: ['app', 'domain', 'platform', 'view', 'game'],
};

const IMPORT_RE = /(?:from\s+|require\()\s*['"]([^'"]+)['"]/g;

function layerOf(scriptsRoot, file) {
  const rel = relative(scriptsRoot, file).split(sep);
  return rel.length > 1 ? rel[0] : '';
}

/** 解析相对 import 到绝对路径（补 .ts/.js/index） */
function resolveTarget(scriptsRoot, fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = resolve(fromFile, '..', spec);
  const candidates = [base, `${base}.ts`, `${base}.js`, join(base, 'index.ts'), join(base, 'index.js')];
  for (const p of candidates) if (existsSync(p) && statSync(p).isFile()) return p;
  return null;
}

function collectStaged() {
  try {
    const out = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACM'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    return out.split('\n').filter(Boolean).map((p) => resolve(repoRoot, p));
  } catch {
    return null;
  }
}

// ---------- 主流程 ----------
const violations = [];
const add = (rule, file, line, detail) => violations.push({ rule, file, line, detail });

const scriptsRoots = findScriptRoots(repoRoot);
if (scriptsRoots.length === 0) {
  console.error(red(`[A1/A2] 在 ${repoRoot} 下没找到任何 assets/scripts 源码目录`));
  process.exit(2);
}

const staged = onlyStaged ? collectStaged() : null;
const isReportable = (file) => {
  if (!onlyStaged) return true;
  if (!staged || staged.length === 0) return false;
  return staged.some((s) => resolve(s).toLowerCase() === resolve(file).toLowerCase());
};

const allFiles = [];
for (const root of scriptsRoots) for (const f of listSources(root)) allFiles.push({ root, file: f });

// A1
for (const { root, file } of allFiles) {
  if (layerOf(root, file) === 'platform') continue;
  if (!isReportable(file)) continue;
  const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
  lines.forEach((line, idx) => {
    if (A1_PATTERN.test(line)) {
      const hit = line.trim().slice(0, 120);
      add('A1', relative(repoRoot, file), idx + 1, `出现平台符号：${hit}`);
    }
  });
}

// A2 依赖方向
const graph = new Map(); // 绝对路径 -> 依赖绝对路径[]
for (const { root, file } of allFiles) {
  const layer = layerOf(root, file);
  const text = stripComments(readFileSync(file, 'utf8'));
  const deps = [];
  IMPORT_RE.lastIndex = 0;
  let m;
  while ((m = IMPORT_RE.exec(text)) !== null) {
    const target = resolveTarget(root, file, m[1]);
    if (!target) continue;
    deps.push(target);
    const targetLayer = layerOf(root, target);
    if (targetLayer !== layer) {
      const allowed = LAYER_ALLOW[layer] || null;
      if (allowed === null) continue; // 未知层不判
      const lineNo = text.slice(0, m.index).split('\n').length;
      if (!allowed.includes(targetLayer)) {
        add('A2', relative(repoRoot, file), lineNo, `${layer}/ 不得依赖 ${targetLayer}/（${m[1]}）`);
      } else if (layer === 'app' && targetLayer === 'platform') {
        // app 只允许拿端口类型，且必须从 platform/types 进，不许从 platform/index 进（index 带宿主装配）
        const normalized = m[1].replace(/\\/g, '/');
        if (!normalized.endsWith('/platform/types') && !normalized.endsWith('/platform/types.ts')) {
          add('A2', relative(repoRoot, file), lineNo, `app/ 只能从 platform/types 取端口与常量，不许引用 platform 入口（${m[1]}）`);
        }
      }
    }
  }
  graph.set(resolve(file), deps);
}

// A2 环检测（只在源码图内找，DFS 三色）
{
  const state = new Map(); // 1=访问中 2=完成
  const stack = [];
  const reported = new Set();
  const dfs = (node) => {
    state.set(node, 1);
    stack.push(node);
    for (const dep of graph.get(node) || []) {
      if (!graph.has(dep)) continue;
      const s = state.get(dep) || 0;
      if (s === 1) {
        const idx = stack.indexOf(dep);
        const cycle = stack.slice(idx).concat(dep);
        const key = cycle.map((p) => relative(repoRoot, p)).join('|');
        if (!reported.has(key)) {
          reported.add(key);
          const first = cycle[0];
          add('A2', relative(repoRoot, first), 1, `循环依赖：${cycle.map((p) => relative(repoRoot, p)).join(' → ')}`);
        }
      } else if (s === 0) {
        dfs(dep);
      }
    }
    stack.pop();
    state.set(node, 2);
  };
  for (const node of graph.keys()) if (!state.has(node)) dfs(node);
}

// 反射绕过：非 platform 层用下标访问 wx / tt / qq
const REFLECT_RE = /\s*\[['"](wx|tt|qq)['"]\]/;
for (const { root, file } of allFiles) {
  const layer = layerOf(root, file);
  if (layer === 'platform' || layer === 'game') continue; // game 是装配根，允许探测宿主
  if (!isReportable(file)) continue;
  stripComments(readFileSync(file, 'utf8'))
    .split('\n')
    .forEach((line, idx) => {
      if (REFLECT_RE.test(line)) add('A2', relative(repoRoot, file), idx + 1, `用下标/反射访问宿主符号，绕过依赖约束：${line.trim().slice(0, 100)}`);
    });
}

// ---------- A3：假平台跑通一局 ----------
let a3 = { status: 'skipped', detail: '未执行' };
if (!skipA3) {
  const clientDir = join(repoRoot, 'client');
  const pkgPath = join(clientDir, 'package.json');
  const customCmd = process.env.ARCH_A3_CMD;
  if (customCmd) {
    const r = spawnSync(customCmd, { cwd: repoRoot, shell: true, encoding: 'utf8' });
    a3 = r.status === 0 ? { status: 'pass', detail: customCmd } : { status: 'fail', detail: `自定义 A3 命令退出码 ${r.status}` };
  } else if (existsSync(pkgPath) && /"simulate"\s*:/.test(readFileSync(pkgPath, 'utf8'))) {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const r = spawnSync(npm, ['run', '-s', 'simulate'], {
      cwd: clientDir,
      encoding: 'utf8',
      shell: process.platform === 'win32', // npm.cmd 必须经 shell 才能拉起
    });
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    a3 =
      r.status === 0
        ? { status: 'pass', detail: out.split('\n').slice(-1)[0] || 'npm run simulate 通过' }
        : { status: 'fail', detail: out || (r.error ? `启动失败：${r.error.message}` : `退出码 ${r.status}`) };
  } else {
    a3 = { status: 'skipped', detail: 'client/package.json 没有 simulate 脚本' };
  }
}

// ---------- 输出 ----------
const a1 = violations.filter((v) => v.rule === 'A1');
const a2 = violations.filter((v) => v.rule === 'A2');
const failed = a1.length > 0 || a2.length > 0 || a3.status === 'fail';

if (jsonMode) {
  console.log(
    JSON.stringify({
      ok: !failed,
      root: repoRoot,
      scanned: { roots: scriptsRoots.map((r) => relative(repoRoot, r)), files: allFiles.length },
      a1: { count: a1.length, violations: a1 },
      a2: { count: a2.length, violations: a2 },
      a3,
    }),
  );
} else {
  const head = (title, count, ok) =>
    `${ok ? green('✔') : red('✖')} ${title}${ok ? '' : `（${count} 处）`}`;
  console.log(`架构断言 · ${dim(repoRoot)}${onlyStaged ? dim(' · 仅暂存文件') : ''}`);
  console.log(head('A1 平台接口只出现在适配层', a1.length, a1.length === 0));
  for (const v of a1) console.log(`   ${red(v.file + ':' + v.line)}  ${v.detail}`);
  console.log(head('A2 依赖方向单向、无环', a2.length, a2.length === 0));
  for (const v of a2) console.log(`   ${red(v.file + ':' + v.line)}  ${v.detail}`);
  const a3ok = a3.status === 'pass';
  console.log(`${a3.status === 'fail' ? red('✖') : a3.status === 'skipped' ? yellow('–') : green('✔')} A3 脱离平台可跑通一局${a3.status === 'skipped' ? '（跳过）' : ''}`);
  console.log(`   ${dim(a3.detail.split('\n').slice(-1)[0])}`);
  console.log(
    failed
      ? red('\n提交被拒绝：先修掉上面的架构违规，不允许用 any/反射绕过。')
      : green('\n三条断言全部通过，允许提交。'),
  );
}

process.exit(failed ? 1 : 0);
