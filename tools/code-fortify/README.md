# 游戏深度保护接入说明（《逃出深渊》）

对应官方文档：[游戏深度保护插件](https://developers.weixin.qq.com/minigame/dev/devtools/codeprotect.html)（2026-12-17 版）。
这里落地的是文档里的 **CLI 方案**（`minigame-code-fortify-cli@0.1.8`），适合接入构建流水线；开发者工具里的「游戏深度保护」插件与 CLI 等价，二选一即可，不要对同一份代码重复加固。

## 它做什么

只适用于保护 JS 小游戏，提供三类能力：

| 能力 | 说明 | 本项目 |
| --- | --- | --- |
| 代码混淆 | 低/中/高三档（level 1/2/3），官方建议无特殊要求直接选 3 | 已选 level 3 |
| 代码水印 | 给代码植入水印，便于泄露溯源；文件 < 20KB 时自动忽略水印 | 已开启 |
| 代码锁 | CLI 0.1.8 额外支持 `plugin_protect`，文档主配置未展开 | 暂未开启 |

加固后的代码带 `WXAG_OBF_PLUGIN_BY_` 标记，**不可再手动修改**；同目录产出 `xxx.js` 与 `xxx.js.map`（sourcemap / 敏感信息，不随客户端下发、不占包体，但提审时必须随包一起提交，不要公开外传）。小程序上传时会检查加固列表全部完成。24 小时内同 md5 的请求可复用加固结果。

## 项目落地内容

- `tools/code-fortify/fortify.mjs`：一键加固脚本。把未加固成品复制到输出目录 → 生成官方 `code.fortify.config.json` → 调用官方 `protect()` 上传加固 → 校验 `WXAG_OBF_PLUGIN_BY_` 标记并回填加固后的 JS 与 `.map`，原成品目录保持不动。
- `tools/code-fortify/init-key.mjs`：生成 2048 位 RSA 密钥对（PKCS#1 私钥 + SPKI 公钥），私钥配置写到项目外 `D:\RuanJian\Doc\微信密钥\codefortify\id_rsa.conf`，公钥输出到同目录 `public_key.pem` 供上传 MP 后台。
- `tools/code-fortify/package.json`：固定依赖 `minigame-code-fortify-cli@0.1.8`；`node_modules/` 已被根 `.gitignore` 忽略，`id_rsa.conf` 不允许进入任何项目目录或仓库。

### 加固范围

只加固 **游戏业务逻辑 JS**：`assets/main/**/*.js`。1.1.0 成品里即 `assets/main/index.6606a.js`（约 330KB，含 `AdminView.ts`、`GameEntry.ts` 等全部业务脚本）。
以下文件不加固：`cocos-js/cc.*.js`（Cocos 引擎，体积大且可能触发语法限制）、`web-adapter.js`、`engine-adapter.js`、`first-screen.js`、`application.*.js`、`src/*`（SystemJS/Babel 胶水）、`assets/resources/index.*.js` 与 `subpackages/*/index.*.js`（空壳注册代码）。
如后续把业务代码拆到其他目录，改 `fortify.mjs` 里的 `walk(mainDir)` 选择范围即可。

## 首次准备（只需一次）

1. 生成密钥（如果还没生成）：
   ```powershell
   cd F:\Xcx\tools\code-fortify
   npm install --no-audit --no-fund
   node init-key.mjs
   ```
   产物：
   - `D:\RuanJian\Doc\微信密钥\codefortify\id_rsa.conf`：CLI 用，**绝不能放进小游戏项目目录、绝不能提交 git**。
   - `D:\RuanJian\Doc\微信密钥\codefortify\public_key.pem`：待上传公钥。
2. 登录微信公众平台（管理员）→ **开发支持 → 研发工具箱 → 密钥管理** → 新增密钥，把 `public_key.pem` 全文（含 `-----BEGIN PUBLIC KEY-----` 与结束行）粘贴保存。此步无法由脚本代办。
3. 验证与预演（不联网）：
   ```powershell
   node F:\Xcx\tools\code-fortify\fortify.mjs --dry-run
   ```
   应看到 1 个待加固文件、混淆等级 3、配置 JSON 和密钥路径。

## 出加固版

先拿到未加固成品（例如 `成品\逃出Abss-线上版-1.1.0`，单机版同理换 `--src`），再执行：

```powershell
cd F:\Xcx
node tools\code-fortify\fortify.mjs `
  --src "成品\逃出Abss-线上版-1.1.0" `
  --out "成品\逃出Abss-线上版-1.1.0-加固"
```

可选参数：`--force` 覆盖已存在的输出目录；`--timeout 30` 等待加固结果的分钟数（默认 30）；`--secret <路径>` 自定义 `id_rsa.conf` 位置；`--level 1|2|3` 覆盖混淆等级（一般不用，保持 3）。

成功后输出目录形如：

```
成品\逃出Abss-线上版-1.1.0-加固\
  assets\main\index.6606a.js        ← 已混淆加固（含 WXAG_OBF_PLUGIN_BY_ 标记）
  assets\main\index.6606a.js.map    ← 服务端返回的 sourcemap（敏感，随包提审）
  ……其余文件与未加固成品一致
成品\逃出Abss-线上版-1.1.0-加固.fortify-report.json   ← 原件/加固件大小与 sha256、标记校验结果
```

失败时命令以非 0 退出，并明确提示 `--out` 里只是未加固副本、不要上传。临时目录会在结束时清理。

## 加固后必做验收

官方建议：加固版必须重新测试，重大变更先灰度。本项目流程：

1. 微信开发者工具导入输出目录，先编译预览，真机跑通至少一局（启动、主包脚本、管理入口、云函数调用、分包加载、存档）。
2. 特别核对使用了 `Function.prototype.toString` / `function.name` / `class.name`、`eval`、`with`、TDZ 访问、给 `const` 赋值的代码路径 —— 这些是混淆的语法限制点。
3. 上传体验版验证无 JS 报错（可在 We分析 → JS 分析查看），确认无误后再提审；提审时确认 `.js.map` 一并提交；1.1.0 首次上线可先小流量观察。

## 报错码速查

| 错误码 | 含义与处理 |
| --- | --- |
| `-10000404` | MP 后台未配置公钥：到「研发工具箱 → 密钥管理」上传 `public_key.pem` |
| `-10000401` | 私钥不对：`id_rsa.conf` 与后台公钥不是一对，重新生成并上传 |
| `-10222003` | `id_rsa.conf` 的 `[appid]` 不对（应为 `wxe07c8a14610045e3`） |
| `-10222002` | 本机时间戳过期，校准系统时间 |
| `-1100002` / `-20214006` | 触发限频，稍后重试 |
| `10018` | 代码含混淆不支持的语法，按日志里标出的文件/位置调整代码 |

## 开发者工具插件（GUI）备选

如果不想走 CLI：在微信开发者工具「设置 → 扩展 → 编辑器扩展」搜「游戏深度保护」（或扩展搜 `codeFortify`），在工具栏盾牌图标里操作：右键 JS 文件「添加到加固文件列表」或在成品目录放 `code.fortify.config.json` → 配置混淆等级/水印 → 全部加固 → 等待完成。产物同样落在原文件并带 `.map`。使用插件时不要同时运行 CLI 脚本，避免重复加固或覆盖。

## 与其他产物/流程的关系

- 加固操作的是**构建后的成品**（`成品\逃出Abss-线上版-1.1.0` / `成品\逃出Abss-单机版-1.1.0`），不是 Cocos 源码工程（`cocos/EscapeAbss`），所以业务源码无需改动，每次重新构建成品后重跑 `fortify.mjs` 即可。
- 输出目录建议保留在 `成品\` 下并命名带 `-加固`；提交 git 前先确认 `.map` 敏感信息不要外传（是否入库由项目按发版策略决定）。
- 本目录的工具不改动打包/构建脚本；如果你的发布流程是「构建 → 打包 → 加固 → 上传」，在打包与上传之间插入上面的 `fortify.mjs` 一行命令即可。

## 当前状态（2026-12-31）

- 已安装 `minigame-code-fortify-cli@0.1.8` 依赖；`--dry-run` 预演通过（识别 1 个业务 JS，混淆 level 3 + 水印）。
- 已生成 RSA 2048 密钥对并校验配对正确：私钥在 `D:\RuanJian\Doc\微信密钥\codefortify\id_rsa.conf`，公钥在 `D:\RuanJian\Doc\微信密钥\codefortify\public_key.pem`。
- 已用真实密钥试连官方加固服务（输出到临时目录 `.tmp\fortify-live-probe`，测完已删除）：签名请求成功到达服务端并返回 `-10000404 没有配置公钥`，说明 CLI、配置与签名链路都正常，**唯一阻塞是 MP 后台尚未添加公钥**。
- 待办：管理员把 `public_key.pem` 内容添加到 MP 后台「开发支持 → 研发工具箱 → 密钥管理」→ 运行 `fortify.mjs` 产出加固版 → 开发者工具/真机回归 → 上传体验版/提审。目前尚未产出加固成品。
