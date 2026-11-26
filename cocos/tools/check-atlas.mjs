/**
 * T11 自动图集校验 / 修正。
 * 校验 6 个 .pac.meta 与 art-pack.json、压缩预设一致：
 *   - importer = auto-atlas，maxWidth/maxHeight/padding/allowRotation 与清单一致
 *   - filterUnused = false（UI 未接预制体，开了会剔空）
 *   - removeTextureInBundle / removeImageInBundle = true（否则图集与碎图双份出包）
 *   - format / quality 等于压缩预设
 * 用法：node tools/check-atlas.mjs [--assets EscapeAbss/assets] [--fix]
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { COMPRESS_PRESET } from './compress-preset.mjs';

const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const fix = argv.includes('--fix');
const assetsDir = arg('assets', 'EscapeAbss/assets');
const artDir = join(assetsDir, 'art');
const packPath = join(artDir, 'art-pack.json');

if (!existsSync(packPath)) {
  console.error(`[atlas] 找不到 ${packPath}`);
  process.exit(1);
}
const pack = JSON.parse(readFileSync(packPath, 'utf8'));
const problems = [];
const checked = [];

for (const atlas of Object.values(pack.atlases || {})) {
  const metaPath = join(artDir, atlas.dir, `${atlas.name}.pac.meta`);
  if (!existsSync(metaPath)) {
    problems.push(`${atlas.name}: 缺少 ${relativeName(metaPath)}`);
    continue;
  }
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const u = meta.userData || {};
  const expect = {
    maxWidth: atlas.maxWidth,
    maxHeight: atlas.maxHeight,
    padding: atlas.padding ?? COMPRESS_PRESET.atlas.padding,
    allowRotation: !!atlas.rotate,
  };
  const errors = [];
  if (meta.importer !== 'auto-atlas') errors.push(`importer=${meta.importer}`);
  for (const [k, v] of Object.entries(expect)) {
    if (u[k] !== v) errors.push(`${k}=${u[k]} 应为 ${v}`);
  }
  if (u.filterUnused !== COMPRESS_PRESET.atlas.filterUnused) errors.push(`filterUnused=${u.filterUnused}`);
  for (const k of ['removeTextureInBundle', 'removeImageInBundle']) {
    if (u[k] !== COMPRESS_PRESET.atlas[k]) errors.push(`${k}=${u[k]}`);
  }
  if (u.format !== COMPRESS_PRESET.atlas.format) errors.push(`format=${u.format}`);
  if (u.quality !== COMPRESS_PRESET.atlas.quality) errors.push(`quality=${u.quality}`);
  const wantCompress = COMPRESS_PRESET.textureCompress;
  // 构建可能把 compressSettings 整段写掉，缺省即视为关闭；只有显式 true 才拦
  if (!wantCompress && u.compressSettings?.useCompressTexture === true) {
    errors.push('useCompressTexture=true，应关闭（三格式会翻倍）');
  }
  if (wantCompress && u.compressSettings?.useCompressTexture !== true) {
    errors.push('useCompressTexture 未开启');
  }

  if (errors.length) problems.push(`${atlas.name}: ${errors.join('；')}`);
  if (fix) {
    u.maxWidth = atlas.maxWidth;
    u.maxHeight = atlas.maxHeight;
    u.padding = expect.padding;
    u.allowRotation = expect.allowRotation;
    u.filterUnused = COMPRESS_PRESET.atlas.filterUnused;
    u.removeTextureInBundle = COMPRESS_PRESET.atlas.removeTextureInBundle;
    u.removeImageInBundle = COMPRESS_PRESET.atlas.removeImageInBundle;
    u.format = COMPRESS_PRESET.atlas.format;
    u.quality = COMPRESS_PRESET.atlas.quality;
    u.compressSettings = { ...(u.compressSettings || {}), useCompressTexture: COMPRESS_PRESET.textureCompress };
    meta.userData = u;
    writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
  }
  checked.push({ name: atlas.name, ok: errors.length === 0, errors });
}

function relativeName(p) {
  return p.split('assets')[1]?.replace(/^\\+/, '') || p;
}

// 除图集外，所有普通贴图也不能开 compressTexture：3.8.8 会同时出 jpg+pkm+pvr，包体翻倍
// （art/remote 的 6 张背景图曾因此多出 3MB，check-atlas 原先只查 6 个 .pac 没拦住）
const texProblems = [];
function scanTextures(dir) {
  if (!existsSync(dir)) return;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      scanTextures(full);
      continue;
    }
    if (!ent.name.endsWith('.png.meta')) continue;
    let meta;
    try {
      meta = JSON.parse(readFileSync(full, 'utf8'));
    } catch {
      continue;
    }
    const cs = meta?.userData?.compressSettings;
    if (cs?.useCompressTexture === true) {
      texProblems.push(relativeName(full));
      if (fix) {
        cs.useCompressTexture = false;
        writeFileSync(full, JSON.stringify(meta, null, 2), 'utf8');
      }
    }
  }
}
if (!COMPRESS_PRESET.textureCompress) scanTextures(artDir);
if (texProblems.length && !fix) {
  console.error(`[atlas] ${texProblems.length} 张普通贴图仍开着 compressTexture（会出三格式）`);
  for (const p of texProblems.slice(0, 6)) console.error(`  - ${p}`);
  process.exit(1);
}

if (fix) {
  console.log(`[atlas] 已按压缩预设修正 ${checked.length} 个图集 meta（改后需重新导入/构建）`);
} else {
  for (const c of checked) console.log(`${c.ok ? '✓' : '✗'} ${c.name}${c.ok ? '' : `  ${c.errors.join('；')}`}`);
}
if (problems.length && !fix) {
  console.error(`[atlas] ${problems.length} 个图集不符合预设`);
  process.exit(1);
}
console.log(`[atlas] ${checked.length} 个图集全部符合预设`);
