# 《逃出 Abss》压缩纹理与分包验证报告

更新时间：2026-11-27 · 工程：`G:\Xcx\cocos\EscapeAbss`（Creator 3.8.8）· 平台：wechatgame

## 结论（本轮已跑通）

**ASTC 压缩真正生效了。** 构建 `wechatgame-astc-final` 的日志是 `Num of all image compress task 47, really: 47, configTasks: 47`——47 张图对应 47 个压缩任务，一对一；产物里全是 `.astc`，零 `.pkm/.pvr/.jpg`。四包体积全部落在预算内，总包从 23.2MB（纯 PNG）降到 **6.46MB**。

## 根因（之前所有失败都错在这一处）

预设真正存放的位置是 **`settings/v2/packages/builder.json`** 里的 `textureCompressConfig`，不是 `settings/v2/packages/project.json`。我此前反复往 `project.json` 写，解析器根本不看那个文件，于是每次构建都回落到引擎内置默认（ETC1 + PVRTC + JPG 三格式），包体翻三倍。

在界面里建预设时，编辑器把数据写进了 `builder.json`，顺带暴露了真实的 schema：

- 预设 id 不是 32 位十六进制，而是 base64 风格短串（`3fGgUCSE9H2It/a1UdHqol`）
- 平台键是 `miniGame`，微信小游戏的额外覆盖走 `overwrite.wechatgame`
- 格式项必须带 `quality`

## 当前配置

`settings/v2/packages/builder.json`：

- `astc8_minigame`（id `3fGgUCSE9H2It/a1UdHqol`）→ miniGame: `astc_8x8` / medium，另带 `overwrite.wechatgame: astc_8x8 / medium`
- `astc6_minigame`（id `f6yPLWQ/dNuZ0vfR5Woq+a`）→ miniGame: `astc_6x6` / medium
- 残留的空预设项已删除；`project.json` 里我早先写错的 `textureCompressConfig` 已清除（备份 `G:\Xcx\_project_json_bak_0514.json`、`G:\Xcx\_builder_json_bak_0514.json`）

meta 打标：72 件开了压缩（68 件 `astc8_minigame`、A1 目录 4 张大图 `astc6_minigame`），113 件小件（短边 ≤128）保持不压缩。

## 四包体积（构建 wechatgame-astc-final，单位 KB）

| 包 | 实测 | 预算 | 余量 |
|---|---|---|---|
| art-main | 616 | 1152 | 46% 富余 |
| art-p1 | 1498 | 2662 | 44% 富余 |
| art-p2 | 2924 | 3655 | 20% 富余 |
| art-remote | 1351 | 1856 | 27% 富余 |
| internal + main | 221 | — | — |
| **总计** | **6611（6.46MB）** | 9325 | 29% 富余 |

对比历史：纯 PNG 23.2MB → 三格式 29.0MB → **ASTC 6.46MB**。

## 还剩两件事

**1. 六张图集仍是 PNG，共 567KB**

A1 120KB、A2 87KB、A3 104KB、A4 60KB、A5 86KB、A6 110KB。自动图集是构建期生成的纹理，不继承源图的 `compressSettings`，所以没进压缩流程。若把这些也压成 ASTC，估计还能再省 350–400KB。做法：资源管理器里选中 `assets/art/main/ui/A1_ui_common` 等图集目录，在属性面板的自动图集配置里指定压缩预设；或者在 Bundle 层用一个只对图集生效的预设。这块需要界面上确认图集配置项，CLI 侧无对应开关。

**2. 分包仍未生成**

`build/wechatgame-astc-final/game.json` 只有 `deviceOrientation` 和 `networkTimeout`，**没有 `subpackages`**。目前四个 bundle 都躺在本地 assets 里，合计 6.46MB 会被算进主包，而微信小游戏主包上限 4MB，上线会被拒。

两条路：

- 把 `art-p1`、`art-p2` 设为小游戏分包（Bundle 配置面板里选 `subpackage`），主包只留 `art-main`（616KB + 引擎 ~1.4MB），总量仍在 20MB 之内；
- 把 `art-remote`（1351KB）走远程包，配合已有的 `remoteServerAddress`（`https://cloud1-d8g73vasv3c6b1572-1538139679.tcloudbaseapp.com/escape-abss`）挪到云存储。

注意：早先在 `art/p1.meta`、`art/p2.meta` 里手写 `compressionType: subpackage` 无效，`game.json` 不出分包段，必须通过 Bundle 配置面板设置。

## 复验方式

```powershell
# 编辑器需先完全退出，避免抢项目
& "C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" --project "G:\Xcx\cocos\EscapeAbss" --build "platform=wechatgame;debug=false;packAutoAtlas=true;outputName=wechatgame-astc-final"
# 判据1：日志出现 configTasks 与任务数相等（不是 3 倍）
Select-String -Path "G:\Xcx\cocos\EscapeAbss\temp\builder\log\wechatgame*.log" -Pattern "configTasks"
# 判据2：产物扩展名只有 .astc
Get-ChildItem "G:\Xcx\cocos\EscapeAbss\build\wechatgame-astc-final\assets" -Recurse -File | Group-Object Extension
```

## 环境注意

- `runtime-bridge` 内置扩展已改名 `runtime-bridge.off` 停用。它会联网拉取 `control-builds` 队列并自动跑构建，把资源库反复挂起，导致编辑器启动页卡死。需要“发布到运行时环境”功能时把目录名改回即可。
- 编辑器启动时若出现遮罩长时间不消失，先结束全部 `CocosCreator.exe` 再重开；标题显示 `Untitled - empty` 是正常的（项目 `package.json` 里 `name` 就是 `empty`），不代表启动失败。
- 不要在编辑器开着的时候并发跑命令行构建，两边会抢项目锁，编辑器会卡死。
