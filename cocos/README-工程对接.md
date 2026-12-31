# EscapeAbss · Cocos 3.8.8 工程对接说明

## 工程位置
- 工程：`G:\Xcx\cocos\EscapeAbss`（empty-2d 模板，Creator 3.8.8）
- 启动场景：`assets/scene.scene`（uuid `b98bbb2f-66a3-48a3-a696-852140ef7589`）
- 场景结构：`scene` → `GameEntry`（挂 GameEntry 组件）、`Canvas`
- 脚本：`assets/scripts/platform/*`、`assets/scripts/app/*`（来自 `G:\Xcx\client\assets\scripts`），`assets/scripts/game/{GameEntry.ts,ConfigCacheStore.ts}` 为装配层

## 业务对接方式
`GameEntry.onLoad` 里按顺序装配：
1. `createPlatform({ envId: cloud1-d8g73vasv3c6b1572 })` → 微信云开发 15 个 action
2. `BootService`（`ConfigCacheStore` 用 `sys.localStorage` 存 30 分钟缓存）
3. `RunSession` + `SaveQueue`（五节点 background 入队，串行 flush，重试 2 次）
4. `SettlementService`（submitMany 批量结算，失败退单榜）
5. HUD 用运行时创建的 Label 打印每步耗时；`Game.EVENT_HIDE` 触发 flush

## 构建配置
- 平台：微信小游戏（`profiles/v2/packages/wechatgame.json`）
  - AppID `wxe07c8a14610045e3`，设备方向竖屏
- 构建参数文件：`G:\Xcx\cocos\buildcfg-wechat.json`（`debug=false`、`sourceMaps=false`、`buildPath=project://build`、`outputName=wechatgame`）
- 产物：`build/wechatgame`，`project.config.json` 内 appid 已为 `wxe07c8a14610045e3`，`compileType=game`

## 主包体积（关键）
- 默认 2D 全量引擎产物 5.8MB（debug）/5.1MB（release，引擎未压缩），**超过微信主包 4MB 限制**，预览上传会被拒绝
- 已在 `settings/v2/packages/engine.json` 裁剪模块：去掉 graphics、particle-2d、physics-2d(box2d)、video、webview、tiled-map、spine、dragon-bones
- 裁剪后：引擎 `cc.js` 1.47MB，全包 **1.81MB**，预览通过

## 一条命令出预览码
```powershell
pwsh -File G:\Xcx\cocos\tools\preview-wechat.ps1
```
脚本内固定：Creator `D:\RuanJian\CocosCreator\3.8.8\CocosCreator.exe`、微信开发者工具 `D:\RuanJian\微信web开发者工具\cli.bat`、二维码输出 `G:\Xcx\cocos\preview-qr.png`。

微信开发者工具前提：已登录、设置里服务端口已开启（`cli.bat islogin` 返回 true）。

## 后续注意
- 上线前云函数侧仍需 `ENV_NAME=prod` 与 `ADMIN_OPENIDS`（dev 的 `__asOpenid`/cli-bootstrap 兜底不可带入正式环境）
- 主包 1.81MB 仍有富余，后续加卡牌美术资源时优先放子包/远程资源

## 代码深度保护（2026-12-31 接入）
按官方文档 [游戏深度保护插件](https://developers.weixin.qq.com/minigame/dev/devtools/codeprotect.html) 接入 CLI 加固流水线，工具在根目录 `tools/code-fortify/`（`README.md` 为完整说明）。

- `fortify.mjs`：对**成品目录**的 `assets/main/**/*.js`（1.1.0 即 `assets/main/index.<hash>.js`）做代码混淆 level 3 + 代码水印，输出到新目录并回填加固 JS 与 `.map`；原成品不动。用法：
  `node tools/code-fortify/fortify.mjs --src "成品\逃出Abss-线上版-1.1.0" --out "成品\逃出Abss-线上版-1.1.0-加固"`。
- `init-key.mjs`：生成 RSA 密钥对到 `D:\RuanJian\Doc\微信密钥\codefortify\`（`id_rsa.conf` 严禁放进项目或提交 git），把同目录 `public_key.pem` 上传到 MP 后台「开发支持 → 研发工具箱 → 密钥管理」。
- 加固版应先在开发者工具/真机回归一局再提审；`.map` 敏感、随包提审但不要外传。开发者工具里的「游戏深度保护」插件与 CLI 等价，二选一，勿重复加固。
