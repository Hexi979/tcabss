# 美术包落位说明（art-pack）

本目录由《逃出Abss-美术资产清单与规格要求.xlsx》生成：4 个包、6 张图集、3 张散图、185 个资源位。
打包配置的唯一来源是 `art-pack.json`（包、图集、每个资源的目录 / 尺寸 / 九宫格 / 体积），校验脚本与构建都以它为准。

## 一、包划分

| 包 | Bundle 名 | 目录 | 内容 | 体积 | 加载时机 |
|---|---|---|---|---|---|
| 主包 | —（随主包） | `art/main/` | 图集 A1 通用控件、A2 卡框、A3 首屏 + 首屏背景散图 + 12 张小图标 | 1132KB / 1152KB | 启动即载 |
| 分包一 | `art-p1` | `art/p1/` | 起始 8 张卡面 + 常规 14 张卡面 + 图集 A4 战斗 HUD | 2616KB / 2662KB | 第 0 节点预载 |
| 分包二 | `art-p2` | `art/p2/` | 特殊 10 张卡面 + 普通敌 8 张 + 图集 A5/A6 + 地图与篝火大图 | 3655KB / 3655KB | 进第 4 节点前预载 |
| 远程包 | `art-remote` | `art/remote/` | 精英 7/8/9 与首领 12 共 4 张立绘 | 1856KB / 1856KB | 第 8、12 节点前拉取 |

主包预算口径：图集原预算 1044KB，另从 0.36MB 预留中划拨 108KB，可用 1152KB。分包二由原 2.4MB 上调至 3.57MB（需同步改《主包体积预算表》），主包加分包合计 7.24MB，含远程 9.04MB，距 30MB 平台上限仍有余量。

## 二、落位规则

- 卡面按编号落位，不按中文卡名：`p1/card/start/card_s1.png` … `card_s8.png`；`p1/card/normal/card_r01.png` …；`p2/card/special/card_x01.png` …
- 敌人按编号落位：普通 A/B/C 共 8 张在 `p2/enemy/normal/enm_01.png` …，精英与首领 4 张在 `remote/enemy/elite/`。多敌节点（拾荒者 ×2、石头贩子 ×3、磷火 ×3）用同一张图实例化，不另出图。
- UI 切图按图集落位：`main/ui/A1_ui_common/`、`A2_card_frame/`、`A3_title/`、`p1/ui/A4_battle_hud/`、`p2/ui/A5_map_shop/`、`A6_result_dialog/`。九宫格切图必须带 `_9s` 后缀。
- ≤64px 小图标走 `main/ui/png/`，不压图集；超画布全屏底图走散图：`main/bg/bg_title.png`、`p2/bg/map_bg.png`、`p2/bg/camp_fire_bg.png`。

## 三、图集参数（在编辑器逐个新建「自动图集」）

| 图集 | 画布 | padding | extrude | 旋转 | 压缩 |
|---|---|---|---|---|---|
| A1_ui_common | 1024×1024 | 2 | 1 | 关 | ASTC 6×6 |
| A2_card_frame | 1024×1024 | 2 | 1 | 关 | ASTC 8×8 |
| A3_title | 768×768 | 2 | 1 | 关 | ASTC 8×8 |
| A4_battle_hud | 512×512 | 2 | 1 | 关 | ASTC 8×8 |
| A5_map_shop | 1024×1024 | 2 | 1 | 关 | ASTC 8×8 |
| A6_result_dialog | 1024×1024 | 2 | 1 | 关 | ASTC 8×8 |

## 四、Cocos 侧三件事

1. **设为 Bundle**：在资源管理器选中 `art/p1`、`art/p2`、`art/remote` 三个目录，属性检查器勾选「Bundle」，Bundle 名分别填 `art-p1`、`art-p2`、`art-remote`，压缩类型统一「合并依赖」。主包目录 `art/main` 不勾 Bundle。
2. **配分包与远程**：构建发布面板（微信小游戏）里，把 `art-p1`、`art-p2` 勾为「分包」；`art-remote` 勾为「远程包」并填已备案的 CDN 地址。分包加载顺序：启动 → p1（第 0 节点）→ p2（第 4 节点）→ remote（第 8 节点）。
3. **九宫格**：图集导入后，按 `art-pack.json` 每个切图的 `nine` 字段设置 SpriteFrame 的 inset（上,右,下,左），与清单完全一致，否则拉伸会花边。

## 五、校验

```bash
node tools/art-pack-check.mjs --assets assets
```

脚本核对：文件是否落位、命名是否合规（小写 snake_case、无中文）、PNG 实际宽高是否等于清单、`_9s` 后缀与九宫格标记是否一致、四个包体积是否超预算。任一项不通过退出码为 1，构建脚本应据此阻断。

当前状态：185 张占位切图已按清单尺寸生成（纯色块 + 名称 + 九宫格青线），校验全绿；美术交付后逐张替换同名文件，重跑校验即可。

## 六、占位图与 A1 尺寸口径

- 占位图：`python tools/make-art-placeholders.py` 按 `art-pack.json` 重刷全部 185 张，尺寸与九宫格一律以 json 为准，改清单后重跑一次即可。
- A1 微调：31 件按统一 0.92 系数出图（面积占 1024 画布 82.5%，padding 2 后仍余 17%）。原尺寸占 97.6%，实测装不进 1024，故 A1 的画布与体积不变，只把单件尺寸与九宫格边距同比例缩放。
- A1 实排见 `G:\Xcx\逃出Abss-A1图集切图示意稿.png`：1024 画布上按真实坐标排好 31 件，附编号索引（名称 / 尺寸 / 九宫格边距 / 模块 / 用途），可直接当外包画稿 brief。
- A2 合并与微调：22 件原需 2.09 个 1024 画布，改为 18 件——3 张「选中态卡框」与 1 张重复衬底光由代码合成（常态卡框 + 灰度光效着色），其余按 0.70 微调，卡框 246×350，占画布 67.8%，体积仍 256KB。
- A4 无需缩放：20 件占 512 画布 73.9%，实排通过。三张示意稿均标注了装包校核数据与交付要点。

## 七、真实美术落地记录（185 件已全部替换）

- 卡面 32 张：`p1/card/start`、`p1/card/normal`、`p2/card/special`，统一 512×512 RGB，无文字、无边框，供 A2 卡框叠加。S2/S3 由 S1、S5/S6 由 S4 派生，保证磨损与锈蚀变体同底。
- 敌人 12 张：`p2/enemy/normal`（01–06、10、11）、`remote/enemy/elite`（07/08/09/12），1024×1024 RGBA 透明底，主体高 840px、脚底基线 y=990、面向左。
- 背景 3 张：`main/bg/bg_title.png` 750×1334、`p2/bg/map_bg.png` 750×1334、`p2/bg/camp_fire_bg.png` 640×480。
- UI 141 张：126 图集件 + 3 散图 + 12 小图标，程序化渲染（4× 超采样后降采样），九宫格拉伸区与 `art-pack.json` 的 inset 严格对应，可按 9-slice 任意拉伸不变形。
- 重出 UI：`python tools/render-ui-kit.py`（会跳过三张背景与标题字标，避免被面板覆盖）。
- 校验：`node tools/art-pack-check.mjs --assets assets` 全绿，185 件，四包 9259KB（main 1132 / p1 2616 / p2 3655 / remote 1856）。
- 预览稿：`G:\Xcx\总览-卡面32张.png`、`总览-敌人12张.png`、`总览-UI切图141张.png`、`预览-首屏拼版.png`。

## 八、.meta 已批量生成（3.8.8 实机验证通过）

**做了什么**

- 40 张 `_9s` 切图：SpriteFrame 的 `borderTop/Right/Bottom/Left` 按 json 的 `nine`（上,右,下,左）写入，`trimType` 置 `none`（自动裁边会吃掉九宫格留白，导致拉伸错位）。
- 6 个自动图集：`A1_ui_common.pac` … `A6_result_dialog.pac` + 对应 `.pac.meta`，`importer: auto-atlas`，`ver 1.0.8`，打包参数为 `algorithm MaxRects / padding 2 / allowRotation false / filterUnused false / powerOfTwo true（A3 为 false，768 非 2 的幂）/ textureSetting clamp-to-edge`。
- 4 个 Asset Bundle：`main / p1 / p2 / remote` 目录 meta 写入 `isBundle: true`、`bundleName`、`priority 1–4`、`compressionType merge_dep`、`isRemote`（仅 remote 为 true）。

**关键两点**

1. `filterUnused` 必须关。默认 true 时构建会把「没有被任何预制体 / 场景引用」的帧剔掉，本项目 UI 还没接进预制体，开着会导致图集出包只剩零星几帧。
2. 3.8.8 的打包参数写在 **`.pac.meta` 的 `userData`** 里，`.pac` 文件本身是空壳（`spriteFrames` 由编辑器生成）。想改图集参数就改 meta，改 `.pac` 里的 `packSettings` 不会生效。

**复现与校验**

```powershell
python tools/set-metas.py        # 九宫格 + Bundle（幂等）
python tools/make-auto-atlases.py  # 生成 6 个 .pac / .pac.meta（已存在则不覆盖）
python tools/fix-atlas-meta.py   # 校正图集打包参数（幂等）
python tools/check-metas.py      # 与 art-pack.json 逐项比对，exit 1 阻断
```

已跑通：`check-metas.py` 全绿，`art-pack-check.mjs` 全绿（185 件、四包 9259KB）。改动前的 meta 原件备份在 `G:\Xcx\_meta_backup_20261126`，要回退直接覆盖回去。

## 九、构建校验结论（web-mobile 实测）

- 必须带构建参数 `packAutoAtlas=true`（构建面板勾「自动图集」）。不带时图集资源在，但**不合图**，碎图照旧单独出包。
- 图集放在 Bundle 目录里时，3.8 默认会「图集 + 原始碎图」双份打包；`.pac.meta` 必须开 `removeTextureInBundle=true`、`removeImageInBundle=true`，`filterUnused` 保持 false（UI 未接预制体时勾上会得到空图集）。
- 实测：6 图集合成 126 帧，A1 1024² / A2 1024² / A3 606×472（≤768）/ A4 512² / A5 1024² / A6 1024²，PNG 合计 569KB；九宫格以 `capInsets` 保留（如 26,36,36,26 对应 上36 右36 下26 左26）。
- 四包（web-mobile，未压缩）：main 2155 / p1 8388 / p2 10477 / remote 2810 KB。与预算表的 ASTC 口径不可直接比较，需再跑一次带压缩纹理的 wechatgame。
- 一键脚本：`pwsh -File tools/build-webmobile.ps1 -Clean`；详细报告见 `G:\Xcx\逃出Abss-构建校验报告-web-mobile.md`。
