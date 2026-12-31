#!/usr/bin/env node
/**
 * 《逃出深渊》微信小游戏 JS 深度保护（代码混淆 level 3 + 代码水印）流水线。
 *
 * 做三件事：
 *   1. 把未加固的小游戏成品目录完整复制到 --out（不碰原成品）；
 *   2. 只挑出游戏业务逻辑 JS（assets/main/**\/*.js），生成 code.fortify.config.json，
 *      调用官方 minigame-code-fortify-cli 的 protect() 上传加固并下载结果；
 *   3. 把加固后的 JS 与 .map 回填到 --out，校验加固标记并输出报告。
 *
 * 为什么不加固全部 JS：cc.*.js / web-adapter / first-screen / application / 空壳分包 index
 * 都是 Cocos 引擎或启动胶水代码，不含业务逻辑；混淆引擎体积大、耗时长且更容易碰语法限制。
 *
 * 用法：
 *   node tools/code-fortify/fortify.mjs --src 成品\逃出Abss-线上版-1.1.0 --out 成品\逃出Abss-线上版-1.1.0-加固
 *   node tools/code-fortify/fortify.mjs --src ... --out ... --dry-run   （只打印计划与配置，不联网、不写盘）
 *
 * 前置：已在 MP 后台「开发支持 → 研发工具箱 → 密钥管理」配置公钥，
 *       且本机存在 id_rsa.conf（默认 D:\RuanJian\Doc\微信密钥\codefortify\id_rsa.conf）。
 */
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const require = createRequire(import.meta.url);

const MARKER = 'WXAG_OBF_PLUGIN_BY_';
const DEFAULT_SECRET = 'D:\\RuanJian\\Doc\\微信密钥\\codefortify\\id_rsa.conf';
const DEFAULT_SRC = join(repoRoot, '成品', '逃出Abss-线上版-1.1.0');

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);
const die = (msg, code = 1) => {
  console.error(`[fortify] 错误：${msg}`);
  process.exit(code);
};

const src = resolve(arg('src', DEFAULT_SRC));
const out = resolve(arg('out', `${src}-加固`));
const secretPath = resolve(arg('secret', process.env.ABSS_CODE_FORTIFY_SECRET || DEFAULT_SECRET));
const level = Number(arg('level', '3'));
const timeoutMinute = Number(arg('timeout', '30'));
const dryRun = flag('dry-run');
const force = flag('force');

if (![1, 2, 3].includes(level)) die('--level 只能是 1、2、3（建议 3）');
if (!Number.isFinite(timeoutMinute) || timeoutMinute <= 0) die('--timeout 必须是正数（分钟）');

// 1. 路径与目录校验
if (!existsSync(src) || !statSync(src).isDirectory()) die(`找不到源成品目录：${src}`);
for (const required of ['game.json', 'project.config.json']) {
  if (!existsSync(join(src, required))) die(`源目录不像微信小游戏成品（缺少 ${required}）：${src}`);
}
const relSrcOut = relative(src, out);
const relOutSrc = relative(out, src);
const isInside = (r) => r === '' || (!r.startsWith('..') && !isAbsolute(r));
if (isInside(relSrcOut) || isInside(relOutSrc)) {
  die(`--out 不能等于、位于或包含 --src（src=${src}，out=${out}），避免覆盖未加固成品`);
}

// 2. 选择要加固的文件：业务逻辑都在 assets/main/ 下
const targets = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.endsWith('.js')) targets.push(full);
  }
};
const mainDir = join(src, 'assets', 'main');
if (!existsSync(mainDir)) die(`源目录缺少业务脚本目录：${mainDir}`);
walk(mainDir);
targets.sort();
if (targets.length === 0) die(`在 ${mainDir} 下没有找到需要加固的 .js 文件`);

const relTargets = targets.map((full) => relative(src, full).split(sep).join('/'));

// 3. 生成官方格式的加固配置（Hash 文件名与版本无关，自动适配每次构建）
const protectConfig = {
  watermark: {
    name: '水印保护',
    files: relTargets,
  },
  obfuscation: {
    name: '代码混淆',
    tasks: [
      { level: 1, files: [] },
      { level: 2, files: [] },
      { level: 3, files: [] },
    ],
  },
};
protectConfig.obfuscation.tasks[level - 1].files = relTargets;

const configPreview = JSON.stringify(protectConfig, null, 2);
console.log(`[fortify] 源成品：${src}`);
console.log(`[fortify] 输出目录：${out}`);
console.log(`[fortify] 加固文件（${relTargets.length} 个，业务逻辑 JS）：`);
for (const f of relTargets) console.log(`  - ${f}（${statSync(join(src, f)).size} 字节）`);
console.log(`[fortify] 混淆等级：${level}；水印保护：开；密钥配置：${secretPath}`);
console.log('[fortify] 生成的 code.fortify.config.json：');
console.log(configPreview);

if (dryRun) {
  if (!existsSync(secretPath)) console.log('[fortify][dry-run] 提示：密钥配置尚未生成，正式运行前需先执行 init-key.mjs 并在 MP 后台配置公钥。');
  try {
    require.resolve('minigame-code-fortify-cli');
    console.log('[fortify][dry-run] CLI 依赖：已安装');
  } catch {
    console.log('[fortify][dry-run] 提示：尚未安装 minigame-code-fortify-cli，请在 tools/code-fortify 下执行 npm install --no-audit --no-fund');
  }
  console.log('[fortify][dry-run] 仅预演，未联网、未写盘、未调用加固服务。');
  process.exit(0);
}

// 4. 正式运行前置检查
if (Number(process.versions.node.split('.')[0]) < 17) die('官方 CLI 要求 Node.js >= 17.5.0');
if (!existsSync(secretPath)) {
  die(`找不到密钥配置 ${secretPath}。请先运行 node tools/code-fortify/init-key.mjs 生成密钥，并到 MP 后台「开发支持 → 研发工具箱 → 密钥管理」上传 public_key.pem，然后再运行本脚本。`);
}
let protect;
try {
  ({ protect } = require('minigame-code-fortify-cli'));
} catch {
  die('未安装 minigame-code-fortify-cli。请先执行：cd tools/code-fortify && npm install --no-audit --no-fund');
}
if (typeof protect !== 'function') die('minigame-code-fortify-cli 加载异常：未导出 protect()');

if (existsSync(out)) {
  if (!force) die(`输出目录已存在：${out}。确认要覆盖请追加 --force`);
  rmSync(out, { recursive: true, force: true });
}
mkdirSync(dirname(out), { recursive: true });

// 5. 复制成品到输出目录（原成品保持只读不动），在独立临时目录里跑 CLI
// 注意：本机 Node 22.23.2 的 fs.cpSync 递归复制会触发 0xC0000005 崩溃（实测单文件/子目录均复现），
// 因此用 readdir + copyFileSync 自行递归复制，稳定可靠。
function copyTree(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const s = join(from, entry.name);
    const d = join(to, entry.name);
    if (entry.isDirectory()) copyTree(s, d);
    else if (entry.isFile()) copyFileSync(s, d);
    else if (entry.isSymbolicLink()) copyFileSync(s, d); // 成品目录不应有软链，按文件兜底
  }
}
copyTree(src, out);
console.log(`[fortify] 已复制成品到 ${out}`);

const stagingRoot = mkdtempSync(join(tmpdir(), 'abss-code-fortify-'));
const tempOut = join(stagingRoot, 'out');
const tempConfig = join(stagingRoot, 'code.fortify.config.json');
writeFileSync(tempConfig, configPreview, 'utf8');

let ok = false;
let exitCode = 0;
try {
  ok = await protect(out, tempOut, {
    secretConfigPath: secretPath,
    protectConfigPath: tempConfig,
    networkOptions: { timeout_minute: timeoutMinute },
    maxBatchSizeMB: 60,
  });
  if (!ok) {
    throw new Error('官方加固服务返回失败。上方日志里若有错误码，按文档排查：-10000404 未配置公钥 / -10000401 私钥不对 / -10222003 appid 错 / -10222002 本机时间偏差 / -1100002 限频 / 10018 语法不支持。若为语法不支持，请把日志反馈给开发排查。');
  }

  // 6. 校验并回填加固结果
  const report = {
    tool: 'minigame-code-fortify-cli@0.1.8',
    generatedAt: new Date().toISOString(),
    src,
    out,
    secretConfigPath: secretPath,
    obfuscationLevel: level,
    watermark: true,
    files: [],
  };
  let markerWarnings = 0;
  for (const rel of relTargets) {
    const fortFile = join(tempOut, rel);
    if (!existsSync(fortFile)) throw new Error(`加固服务返回成功，但输出缺少 ${rel}`);
    const fortCode = readFileSync(fortFile);
    if (fortCode.length === 0) throw new Error(`加固结果为空文件：${rel}`);
    const origFile = join(out, rel);
    const origCode = readFileSync(origFile);
    if (Buffer.compare(origCode, fortCode) === 0) throw new Error(`加固结果与原文件完全相同，疑似未真正加固：${rel}`);

    writeFileSync(origFile, fortCode);
    const mapSrc = `${fortFile}.map`;
    const mapDst = `${origFile}.map`;
    if (existsSync(mapSrc)) writeFileSync(mapDst, readFileSync(mapSrc));
    else console.warn(`[fortify] 警告：${rel} 没有返回 .map`);

    const hasMarker = fortCode.includes(MARKER);
    if (!hasMarker) markerWarnings += 1;
    report.files.push({
      path: rel,
      originalBytes: origCode.length,
      fortifiedBytes: fortCode.length,
      originalSha256: createHash('sha256').update(origCode).digest('hex'),
      fortifiedSha256: createHash('sha256').update(fortCode).digest('hex'),
      marker: hasMarker,
      sourceMap: existsSync(mapDst),
    });
    console.log(`[fortify] 已回填 ${rel}：${origCode.length} → ${fortCode.length} 字节，.map=${existsSync(mapDst) ? '有' : '无'}，标记=${hasMarker ? '有' : '无'}`);
  }
  report.markerWarnings = markerWarnings;
  const reportPath = `${out}.fortify-report.json`;
  writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');

  console.log(`[fortify] 加固完成：${relTargets.length} 个文件，输出目录 ${out}`);
  console.log(`[fortify] 校验报告：${reportPath}`);
  if (markerWarnings > 0) console.warn(`[fortify] 注意：有 ${markerWarnings} 个结果未检出 ${MARKER} 标记，请人工检查后再上传。`);
  console.log('[fortify] 后续：1) 微信开发者工具导入输出目录，真机/模拟器回归一局；2) 上传体验版验证无误再提审（加固后的 JS 与 .map 一起提审）；3) 重大版本建议灰度。');
  console.log('[fortify] 提醒：加固后的代码不要再手动修改；.map 属于敏感信息，不随客户端下发，但提审时必须随包提交，勿公开外传。');
} catch (e) {
  console.error(`[fortify] 失败：${e && e.message ? e.message : e}`);
  exitCode = 1;
} finally {
  if (!ok) console.error(`[fortify] 输出目录 ${out} 是未加固副本，请勿直接上传；排错后重跑（可加 --force 覆盖）。`);
  rmSync(stagingRoot, { recursive: true, force: true });
}
process.exit(exitCode);
