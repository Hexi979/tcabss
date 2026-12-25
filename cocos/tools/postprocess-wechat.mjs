#!/usr/bin/env node
/**
 * 微信小游戏构建后处理（T14）：把 Cocos 产出的 Asset Bundle 落成微信分包 / 远程包。
 *
 * 为什么要这一步：3.8.8 的 CLI 构建不会根据 bundle 的 compressionType 自动写 game.json 的 subpackages，
 * 也不把远程包挪到 remote/ 目录；而引擎适配器（engine-adapter.js）的约定是固定的：
 *   本地分包 -> 目录 `subpackages/<bundleName>/`，config 在 `subpackages/<bundleName>/config.<ver>.json`
 *   远程包   -> `remoteServerAddress + "remote/<bundleName>/"`
 * 所以这里按引擎约定做一次确定性重排，并回写 game.json / src/settings.*.json。
 *
 * 用法：node tools/postprocess-wechat.mjs --dir build/wechatgame --base-url https://xxx/escape-abss
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};

const projectRoot = resolve(here, '..');
const buildDir = resolve(projectRoot, arg('dir', 'build/wechatgame'));
const baseUrl = arg('base-url', '').replace(/\/+$/, '');
const SUBPACKAGES = ['art-main', 'art-p1', 'art-p2'];
const REMOTE = ['art-remote'];

function move(src, dst) {
  mkdirSync(dirname(dst), { recursive: true });
  if (existsSync(dst)) rmSync(dst, { recursive: true, force: true });
  renameSync(src, dst);
  return dst;
}

function dirSize(dir) {
  let total = 0;
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else total += statSync(p).size;
    }
  };
  walk(dir);
  return total;
}

// 1. 分包 / 远程包重排
const subRoot = join(buildDir, 'subpackages');
const remRoot = join(buildDir, 'remote');
const report = { subpackages: {}, remote: {} };

/** 微信小游戏要求每个分包 root 下有 game.js 作为入口，引擎只读 config，这里放空壳入口 */
function ensureSubpackageEntry(dir, name) {
  const entry = join(dir, 'game.js');
  if (!existsSync(entry)) {
    writeFileSync(entry, `// ${name} 分包入口占位：资源由引擎按 config.<ver>.json 自行加载，这里不需要执行逻辑\n`, 'utf8');
  }
}

for (const name of SUBPACKAGES) {
  const src = join(buildDir, 'assets', name);
  const dst = join(subRoot, name);
  if (!existsSync(src)) {
    if (existsSync(dst)) {
      ensureSubpackageEntry(dst, name);
      report.subpackages[name] = Math.round(dirSize(dst) / 1024);
      continue;
    }
    console.error(`[postprocess] 找不到分包产物 assets/${name}`);
    process.exit(1);
  }
  move(src, dst);
  ensureSubpackageEntry(dst, name);
  report.subpackages[name] = Math.round(dirSize(dst) / 1024);
}

for (const name of REMOTE) {
  const src = join(buildDir, 'assets', name);
  const dst = join(remRoot, name);
  if (!existsSync(src)) {
    if (existsSync(dst)) {
      report.remote[name] = Math.round(dirSize(dst) / 1024);
      continue;
    }
    console.error(`[postprocess] 找不到远程包产物 assets/${name}`);
    process.exit(1);
  }
  move(src, dst);
  report.remote[name] = Math.round(dirSize(dst) / 1024);
}

/**
 * 远程包的脚本必须留在本地：引擎适配器读远程 config 后，会 require
 * `src/bundle-scripts/<name>/index.<ver>.js`，把它一起推到 CDN 会导致回调永远不返回（真机表现为超时）。
 */
for (const name of REMOTE) {
  const bundleDir = join(remRoot, name);
  if (!existsSync(bundleDir)) continue;
  const scriptsDir = join(buildDir, 'src', 'bundle-scripts', name);
  mkdirSync(scriptsDir, { recursive: true });
  for (const f of readdirSync(bundleDir)) {
    if (/^index\..*\.js$/.test(f) || f === 'index.js') {
      move(join(bundleDir, f), join(scriptsDir, f));
      console.log(`[postprocess] ${name} 脚本留在本地 src/bundle-scripts/${name}/${f}`);
    }
  }
}

// 2. game.json 声明分包
const gameJsonPath = join(buildDir, 'game.json');
const gameJson = JSON.parse(readFileSync(gameJsonPath, 'utf8'));
gameJson.subpackages = SUBPACKAGES.map((name) => ({ name, root: `subpackages/${name}` }));
writeFileSync(gameJsonPath, JSON.stringify(gameJson, null, 4), 'utf8');

// 2.1 project.config.json 把远程包目录排除在上传之外（它只在 CDN 上存在）
const projectConfigPath = join(buildDir, 'project.config.json');
if (existsSync(projectConfigPath)) {
  const cfg = JSON.parse(readFileSync(projectConfigPath, 'utf8'));
  cfg.packOptions = cfg.packOptions || {};
  const ignore = (cfg.packOptions.ignore || []).filter(
    (rule) => !(rule && ((rule.type === 'folder' && rule.value === 'remote') || (rule.type === 'file' && /^remote\//.test(rule.value || '')))),
  );
  cfg.packOptions.ignore = ignore.concat([
    { type: 'folder', value: 'remote' },
    { type: 'file', value: 'remote/manifest.json' },
  ]);
  writeFileSync(projectConfigPath, JSON.stringify(cfg, null, 2), 'utf8');
}

// 3. settings 里登记分包 / 远程包 / 远程地址
const srcDir = join(buildDir, 'src');
const settingsFile = readdirSync(srcDir).find((f) => /^settings[^/]*\.json$/.test(f));
if (!settingsFile) {
  console.error('[postprocess] 找不到 src/settings.*.json');
  process.exit(1);
}
const settingsPath = join(srcDir, settingsFile);
const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
settings.assets = settings.assets || {};
settings.assets.subpackages = SUBPACKAGES;
settings.assets.remoteBundles = REMOTE;
settings.assets.server = baseUrl ? `${baseUrl}/` : '';
writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');

// 3.1 Application 启动时显式覆盖资源分组：构建产物在个别 Creator 进程/缓存下会出现
// settings 已写入文件、但 assetManager.init 读到空 assets 的情况，导致分包按 assets/<name>
// 读取并连续超时回退。这里在 onPostInitBase（settings.init 之后、assetManager.init 之前）
// 显式覆盖，保证分包表与远程地址一定进入引擎。
const appFile = readdirSync(buildDir).find((f) => /^application\.\w+\.js$/.test(f));
if (appFile) {
  const appPath = join(buildDir, appFile);
  let appText = readFileSync(appPath, 'utf8');
  if (!appText.includes('abss:assets-override')) {
    const overrideCode = [
      '/* abss:assets-override */',
      `cc.settings.overrideSettings('assets', 'subpackages', ${JSON.stringify(SUBPACKAGES)});`,
      `cc.settings.overrideSettings('assets', 'remoteBundles', ${JSON.stringify(REMOTE)});`,
      ...(baseUrl ? [`cc.settings.overrideSettings('assets', 'server', ${JSON.stringify(`${baseUrl}/`)});`] : []),
    ].join('\n            ');
    const marker = /onPostInitBase\(\)\s*\{/;
    if (marker.test(appText)) {
      appText = appText.replace(marker, (m) => `${m}\n            ${overrideCode}`);
      writeFileSync(appPath, appText, 'utf8');
      console.log(`[postprocess] 已在 ${appFile} 注入 assets 覆盖`);
    } else {
      console.error('[postprocess] 找不到 onPostInitBase，无法注入 assets 覆盖');
      process.exit(1);
    }
  }
}

// 4. 清掉可能残留的空 assets 目录项，输出结果
console.log(`[postprocess] 分包：${Object.entries(report.subpackages).map(([k, v]) => `${k} ${v}KB`).join(' / ')}`);
console.log(`[postprocess] 远程包：${Object.entries(report.remote).map(([k, v]) => `${k} ${v}KB`).join(' / ')}`);
console.log(`[postprocess] game.json subpackages = ${JSON.stringify(gameJson.subpackages)}`);
console.log(`[postprocess] settings(${settingsFile}) server = ${settings.assets.server || '(空)'}`);

