# 逃出 Abss · web-mobile 构建校验报告

构建时间：2026-11-26 21:25　编辑器：Cocos Creator 3.8.8　平台：web-mobile（debug）
构建命令：`CocosCreator.exe --project . --build "platform=web-mobile;debug=true;packAutoAtlas=true"`

## 一、图集实际产物

| 图集 | 输出尺寸 | 上限 | 帧数 | 体积(PNG) | 预算(ASTC) |
|---|---|---|---|---|---|
| A1_ui_common | 1024×1024 | 1024 | 31 | 87 KB | 461 KB |
| A2_card_frame | 1024×1024 | 1024 | 18 | 120 KB | 256 KB |
| A3_title | 606×472 | 768 | 9 | 104 KB | 147 KB |
| A4_battle_hud | 512×512 | 512 | 20 | 60 KB | 64 KB |
| A5_map_shop | 1024×1024 | 1024 | 26 | 86 KB | 256 KB |
| A6_result_dialog | 1024×1024 | 1024 | 22 | 110 KB | 233 KB |
| 合计 | — | — | 126 | 569 KB | 1417 KB |

- 六张图集全部落在各自的上限内，没有溢出、没有第二张（`maxSize` 生效）。
- A3 实际 606×472 而非清单写的 768：MaxRects 按内容裁到最小，`powerOfTwo` 关闭后不会强撑到 768，更省体积。
- 九宫格完好：打包后帧数据写进 `capInsets`，例 `ui_btn_primary_normal_9s` 为 `[26,36,36,26]`（左/上/右/下），与清单 36,36,26,26（上,右,下,左）一致。
- 一张 A1 图集里 31 件、A2 里 18 件，肉眼核过，没有出现碎图丢失。

## 二、四包体积（web-mobile，未压缩 PNG）

| 包 | 贴图 | 配置/脚本 | 合计 | 预算(ASTC 口径) |
|---|---|---|---|---|
| main | 1978 KB | 177 KB | 2155 KB | 1152 KB |
| p1 | 8344 KB | 44 KB | 8388 KB | 2662 KB |
| p2 | 10416 KB | 61 KB | 10477 KB | 3655 KB |
| remote | 2803 KB | 7 KB | 2810 KB | 1856 KB |
| 全量 | 25541 KB | 289 KB | 28304 KB | 9259 KB |

贴图构成：卡面 12208 KB(32)、敌人 7290 KB(12)、背景 3455 KB(3)、图集 569 KB(6)、小图标 19 KB(12)。

**这组数不能直接和预算比**：web-mobile 走原生 PNG，卡面 512² 平均 381 KB；预算表是按 ASTC 6×6 / 8×8 算的压缩纹理口径（卡面约 116 KB）。要拿可比数字，得跑 wechatgame 并给每张图配好压缩纹理，或在构建面板勾「压缩纹理」。

## 三、两个必须记住的开关

1. **`packAutoAtlas=true`**。3.8 的自动图集只在构建时合图，且构建面板「自动图集」选项默认关闭。第一次不带这个参数构建，图集资源存在但完全不生效，碎图照旧单独出包。
2. **`filterUnused=false` + `removeTextureInBundle=true` + `removeImageInBundle=true`**。
   - 图集放在 Bundle 目录里时，3.8 的默认行为是「图集 + 原始碎图」一起打包，包体双份。实测关掉剔除选项时 main 出 74 张图 2241 KB，全开剔除后只剩 16 张 1978 KB。
   - `filterUnused` 反而要关：UI 还没接进预制体，勾上会把所有"未引用"的帧从图集里剔除，出来是空图集。

## 四、遗留

- **remote 包落点**：勾了 `isRemote` 但构建仍输出到 `assets/remote/`，没有生成顶层 `remote/` 目录。远程包需要在构建面板填服务器地址后才会分离出去，否则玩家端和主包一起下发，等于没做远程。
- **压缩纹理未配**：各图 meta 的 `compressSettings` 还是空的，A1 应配 ASTC 6×6、其余 8×8，配完再跑一次 wechatgame 才能核对 9259 KB 的预算是否站得住。
- 构建产物：`G:\Xcx\cocos\EscapeAbss\build\web-mobile`；旧产物留在 `build\web-mobile.old` 可删。

## 五、wechatgame 实测（release，未压缩 PNG）

构建命令：`CocosCreator.exe --project . --build "platform=wechatgame;debug=false;packAutoAtlas=true"`

| 产物目录 | 体积 | 贴图 | 说明 |
|---|---|---|---|
| assets/main | 40 KB | 0 张 | **异常：主包美术全丢** |
| assets/art-p1 | 8443 KB | 43 张 | 22 卡面 + A4 20 帧 + A4 图集 |
| assets/art-p2 | 10646 KB | 70 张 | 10 卡面 + 8 敌人 + 2 背景 + A5/A6 各 22/26 帧 + 两张图集 |
| assets/art-remote | 2808 KB | 4 张 | 4 精英 |
| assets/internal | 160 KB | 0 | 引擎内置 |
| cocos-js / src | 1490 / 28 KB | — | 引擎与脚本 |
| 合计 | 23.6 MB | 117 张 | — |

三个必须先解决的问题：

1. **`game.json` 里没有 subpackages**。art-p1/art-p2/art-remote 全是普通 bundle，躺在 assets 目录里，等于全部算进微信主包（主包上限 4 MB，现在是 23.6 MB）。上一次的旧构建（`build/wechatgame.old2`）是有 `subpackages: art-p1 / art-p2` 的，说明分包配置丢了，得在构建面板重新指定分包。
2. **主包美术 0 张**。`bg_title`、A1/A2/A3 三张图集、12 张小图标全没进包。怀疑是 `art/main.meta` 的 `bundleName` 与引擎内置的 `main` 包撞名（内置 main 就 40 KB，正好顶上）。已把 bundleName 改成 `art-main` 待验证，但改 meta 需要编辑器重新导入一次才生效。
3. **压缩纹理没生效**。带 `compressTexture=true` 的第一跑在 19% 处崩了（`network service crashed`），产物里没有任何 `.astc/.pkm`；项目设置里的「压缩纹理」预设也是空的，所以现在包里全是原始 PNG。

## 六、ASTC 估算（按尺寸算，不含 mipmap）

单个块的体积是固定的 16 字节，所以尺寸一确定，压缩后体积就能精确算：

| 尺寸 / 格式 | 单张 | 用在 |
|---|---|---|
| 512² ASTC 6×6 | 118 KB | 32 张卡面 |
| 1024² ASTC 8×8 | 256 KB | 12 张敌人 |
| 1024² ASTC 6×6 | 456 KB | A1 |
| 1024² ASTC 8×8 | 256 KB | A2、A5、A6 |
| 606×472 ASTC 8×8 | 70 KB | A3 |
| 750×1334 ASTC 8×8 | 251 KB | 首屏、地图 |
| 640×480 ASTC 8×8 | 75 KB | 篝火 |

按这个口径折算四个包（对照预算表）：

| 包 | 估算 | 预算 | 结论 |
|---|---|---|---|
| main | ≈1069 + 配置40 = 1109 KB | 1152 KB | 通过，余 43 KB |
| p1 | 22×118 + 64 = 2660 KB | 2662 KB | 通过，几乎顶格 |
| p2 | 10×118 + 8×256 + 326 + 256×2 = 4066 KB | 3655 KB | **超 411 KB** |
| remote | 4×256 = 1024 KB | 1856 KB | 通过，余 832 KB |

p2 超的原因是预算里给普通敌人留的是 256 KB/张（ASTC 8×8），8 张就是 2048 KB，加上 10 张特殊卡面 1180 KB 和两背景 326 KB 就没空间了。要么把 8 张普通敌人降到 ASTC 10×10（164 KB/张，省 736 KB）或改用 768 画布，要么把 2 张背景挪到 remote。

另外一个隐形成本：`genMipmaps` 默认开，会给每张纹理再加约 33%。2D 卡牌游戏用不到 mipmap，构建时关掉可直接省下这 33%。

## 七、GUI 配置未完成（需要你手动点三处）

鼠标操作被系统拦下：切换到可交互桌面时授权超时（`switch_desktop('main')` 失败），截图能看到桌面但 Cocos 窗口捕获不到，因此编辑器里的三项配置我没能代做。编辑器已经开着（scene.scene - empty - Cocos Creator 3.8.8），可以直接上手点：

1. **微信分包**：菜单「项目 → 构建发布」→ 平台选「微信小游戏」→ 分包区域把 `art-p1`、`art-p2` 勾成小游戏分包（远程包 `art-remote` 需在远程服务器地址里填 CDN 路径才会分离出 `remote/`）。目标：`game.json` 里出现 `subpackages`。
2. **压缩纹理**：菜单「项目 → 项目设置 → 压缩纹理」→ 给 miniGame 建一个预设：卡面与 A1 用 `astc_6x6`，其余图集与背景用 `astc_8x8`；顺手把 `genMipmaps` 关掉（2D 不需要，省 33%）。
3. **构建勾选**：构建面板勾上「自动图集」和「压缩纹理」，构建后跑 `tools/build-webmobile.ps1` 之外的那条命令：

```powershell
CocosCreator.exe --project . --build "platform=wechatgame;debug=false;packAutoAtlas=true;compressTexture=true"
```

构建完告诉我，我用同一套脚本把四个包再审计一遍（`tools/build-webmobile.ps1` 里已有体积统计逻辑，改平台即可）。

## 八、主包空包的处理

`art/main.meta` 的 `bundleName` 已从 `main` 改成 `art-main`（避开引擎内置 main 包）。这个改动需要编辑器重新导入一次才生效 —— 你打开构建面板时它就会生效，构建后检查 `assets/art-main/` 是否存在：

- 有 `art-main` 且含 `bg_title`、A1/A2/A3 图集、12 图标 → 撞名确认，问题解决。
- 仍然 0 张 → 说明是别的原因（比如这些资源没有任何引用被整体剔除），把 `build/wechatgame.log` 里 `init image compress task` 那几行发我。
