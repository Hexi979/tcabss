/**
 * 远程包发布索引：给 remote/<bundle> 生成 manifest.json（版本号 + 每文件 sha256）。
 * 客户端用版本号判断「这版已经拉过」，用 hash 判断文件是否真变了。
 *
 * 用法：
 *   node tools/publish-remote.mjs --dir EscapeAbss/build/wechatgame/remote/art-remote \
 *        --out EscapeAbss/build/wechatgame/remote/manifest.json \
 *        --base https://<host>/escape-abss --version 6633e
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const args = process.argv.slice(2);
const getArg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const dir = getArg('dir', 'EscapeAbss/build/wechatgame/remote/art-remote');
const out = getArg('out', 'EscapeAbss/build/wechatgame/remote/manifest.json');
const base = getArg('base', '').replace(/\/$/, '');
const version = getArg('version', '');

if (!existsSync(dir)) {
  console.error(`[publish] 找不到远程包目录 ${dir}`);
  process.exit(1);
}

const files = {};
let bytes = 0;
const walk = (abs) => {
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const p = join(abs, entry.name);
    if (entry.isDirectory()) {
      walk(p);
    } else {
      const buf = readFileSync(p);
      bytes += buf.length;
      files[relative(dir, p).split(sep).join('/')] = createHash('sha256').update(buf).digest('hex').slice(0, 16);
    }
  }
};
walk(dir);

// 版本号：优先用调用方给的（应与 settings.assets.bundleVers.art-remote 一致），否则按内容哈希推
const contentHash = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 7);
const finalVersion = version || contentHash;

const manifest = {
  bundle: 'art-remote',
  version: finalVersion,
  contentHash,
  baseUrl: base,
  generatedAt: new Date().toISOString(),
  fileCount: Object.keys(files).length,
  bytes,
  files,
};

writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`[publish] manifest ${out}`);
console.log(`[publish] bundle=${manifest.bundle} version=${manifest.version} 文件 ${manifest.fileCount} 个 ${(bytes / 1024).toFixed(1)}KB`);
if (version && version !== contentHash) {
  	console.log(`[publish] 提示：contentHash=${contentHash} 与 settings 里的版本号 ${version} 不同，说明产物已变过`);
}
