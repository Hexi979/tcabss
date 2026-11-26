/**
 * 美术包校验：读 assets/art/art-pack.json，核对落位、命名、尺寸、九宫格与包体积。
 * 用法：node tools/art-pack-check.mjs [--assets <assets 目录>]
 * 退出码：0 全通过；1 有阻断项（缺文件 / 尺寸不符 / 命名违规 / 超预算）
 */
import fs from "node:fs";
import path from "node:path";

const argIdx = process.argv.indexOf("--assets");
const ASSETS = path.resolve(argIdx > -1 ? process.argv[argIdx + 1] : "assets");
const PACK = path.join(ASSETS, "art", "art-pack.json");

if (!fs.existsSync(PACK)) {
  console.error("找不到 art-pack.json：" + PACK);
  process.exit(1);
}

const cfg = JSON.parse(fs.readFileSync(PACK, "utf8"));
const NAME_RE = /^[a-z0-9_]+\.png$/;

function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

const missing = [];
const badSize = [];
const badName = [];
const badNine = [];
const kbByPkg = {};

for (const a of cfg.assets) {
  const rel = path.join("art", a.dir, a.file);
  const full = path.join(ASSETS, rel);
  const budget = a.kb || 0;
  kbByPkg[a.pkg] = (kbByPkg[a.pkg] || 0) + budget;

  if (!NAME_RE.test(a.file)) badName.push(rel);
  if (!fs.existsSync(full)) {
    missing.push(rel);
    continue;
  }
  const size = pngSize(fs.readFileSync(full));
  if (!size) {
    badSize.push(`${rel} 不是有效 PNG`);
  } else if (size[0] !== a.size[0] || size[1] !== a.size[1]) {
    badSize.push(`${rel} 实际 ${size[0]}×${size[1]}，清单 ${a.size[0]}×${a.size[1]}`);
  }
}

for (const a of cfg.assets) {
  if (a.kind !== "ui") continue;
  const hasNine = a.nine && a.nine !== "—";
  const suffix = a.id.endsWith("_9s");
  if (hasNine !== suffix) badNine.push(`${a.id} 九宫格标记与 _9s 后缀不一致`);
}

for (const [id, at] of Object.entries(cfg.atlases)) {
  kbByPkg[at.package] = (kbByPkg[at.package] || 0) + at.kb;
}

for (const p of cfg.packages) {
  const got = Math.round(kbByPkg[p.id] || 0);
  const over = got > p.budgetKB;
  console.log(
    `${over ? "✗" : "✓"} ${p.name}：${got}KB / 预算 ${p.budgetKB}KB` +
      (over ? `　超 ${got - p.budgetKB}KB` : "")
  );
}

const sum = cfg.packages.reduce((n, p) => n + (kbByPkg[p.id] || 0), 0);
console.log(`合计 ${Math.round(sum)}KB（${(sum / 1024).toFixed(2)}MB），资源 ${cfg.assets.length} 件`);

const rows = [
    ["缺文件", missing],
    ["尺寸不符", badSize],
    ["命名违规", badName],
    ["九宫格标记", badNine],
];
let blocked = false;
for (const [label, list] of rows) {
  if (!list.length) continue;
  blocked = true;
  console.error(`\n${label} ${list.length} 项：`);
  list.slice(0, 20).forEach((x) => console.error("  - " + x));
  if (list.length > 20) console.error(`  ... 其余 ${list.length - 20} 项`);
}
const overBudget = cfg.packages.filter((p) => Math.round(kbByPkg[p.id] || 0) > p.budgetKB);
if (overBudget.length) blocked = true;

if (blocked) {
  console.error("\n阻断：先补齐或修正上述项，再进构建。");
  process.exit(1);
}
console.log("\n全部通过：落位、命名、尺寸、九宫格与包体积均在规格内。");
