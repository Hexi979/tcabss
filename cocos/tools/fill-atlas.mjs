/**
 * T11 自动图集填充：把图集目录下的 SpriteFrame 写进 .pac 的 spriteFrames，
 * 并回写每个 SpriteFrame 的 atlasUuid。
 * CLI 构建不会像编辑器那样自动收帧，`spriteFrames` 为空时图集不会被合并。
 *
 * 用法：node tools/fill-atlas.mjs [--assets EscapeAbss/assets] [--dry-run]
 */
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const dry = argv.includes('--dry-run');
const assetsDir = arg('assets', 'EscapeAbss/assets');
const artDir = join(assetsDir, 'art');
const pack = JSON.parse(readFileSync(join(artDir, 'art-pack.json'), 'utf8'));

const stats = [];
for (const atlas of Object.values(pack.atlases || {})) {
  const dir = join(artDir, atlas.dir);
  const pacPath = join(dir, `${atlas.name}.pac`);
  const pacMetaPath = `${pacPath}.meta`;
  if (!existsSync(pacMetaPath)) continue;
  const atlasUuid = JSON.parse(readFileSync(pacMetaPath, 'utf8')).uuid;

  const frames = {};
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.png.meta')) continue;
    const metaPath = join(dir, name);
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    const sprite = Object.values(meta.subMetas || {}).find((s) => s.importer === 'sprite-frame');
    if (!sprite) continue;
    const frameName = sprite.displayName || name.replace(/\.png\.meta$/, '');
    frames[sprite.uuid] = { frameName };
    sprite.userData = sprite.userData || {};
    sprite.userData.atlasUuid = atlasUuid;
    if (!dry) writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
  }

  const pac = existsSync(pacPath) ? JSON.parse(readFileSync(pacPath, 'utf8')) : { packSettings: {}, spriteFrames: {} };
  pac.spriteFrames = frames;
  if (!dry) writeFileSync(pacPath, JSON.stringify(pac, null, 2), 'utf8');
  stats.push({ name: atlas.name, frames: Object.keys(frames).length });
}

for (const s of stats) console.log(`[atlas-fill] ${s.name}: ${s.frames} 帧${dry ? '（dry-run）' : ''}`);
const total = stats.reduce((n, s) => n + s.frames, 0);
console.log(`[atlas-fill] 合计 ${total} 帧，6 个图集（未含目录缺失项）`);
if (total === 0) {
  console.error('[atlas-fill] 没有可填充的帧，检查图集目录与 png.meta');
  process.exit(1);
}
