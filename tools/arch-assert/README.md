# 提交前架构断言（T12）

把《逃出 Abss-客户端架构说明与接口定义》§8.1 的三条准出断言做成 git 提交前钩子：违规提交进不来，干净提交不被误伤。

| 断言 | 判定 | 违规处置 |
| --- | --- | --- |
| A1 平台接口只出现在适配层 | `assets/scripts` 下除 `platform/` 外不得出现 `wx.` / `WeChat` / `window.wx` / `tt.` / `qq.` | 架构缺陷，禁止合并 |
| A2 依赖方向单向、无环 | `domain` 不引 `app/view/platform`；`view` 不引 `platform`；`app` 只从 `platform/types` 取端口；全图无环；禁止下标/反射绕宿主 | 重构依赖，不许 any/反射绕过 |
| A3 脱离平台可跑通一局 | 假平台（内存存档/内存云/假榜）跑 200 局完整链路，逐局校验存档 5 次、冲突 0、通关榜全收 | 逻辑仍与平台耦合，下沉到适配层 |

## 目录

```
tools/arch-assert/
├─ check.mjs              # 断言实现：A1 静态扫描 + A2 依赖图/环检测 + A3 调 client 模拟
├─ hooks/pre-commit       # 钩子本体（LF，被 git 以 sh 执行）
├─ install-hooks.ps1      # 挂载/卸载（git config core.hooksPath）
├─ selftest.mjs           # fixture 自测：该拒的拒、干净的放（误报 0）
├─ fixtures/              # 5 个违规样例 + 1 个干净样例
├─ demo-output.txt        # 真实仓库四次提交的实测输出（含 3 次被拒）
├─ FAILURE-EXAMPLES.md    # 每条断言失败时的输入与输出
└─ README.md
```

配套改动：`client/tools/simulate.ts`（A3 的可执行实现，`npm run simulate`）、`client/tsconfig.json` 的 `include` 增加 `tools/**/*.ts`、`platform/types.ts` 增加 `IDebugPort`（层间唯一允许的调试端口）、`GameEntry.ts` 改用 `platform.debug.saveLog` 不再直接摸 `wx`。

## 安装 / 卸载

```powershell
.\tools\arch-assert\install-hooks.ps1            # 挂载 core.hooksPath = tools/arch-assert/hooks
.\tools\arch-assert\install-hooks.ps1 -SelfTest  # 装完立刻跑 fixture 自测 + 全量断言
.\tools\arch-assert\install-hooks.ps1 -Remove    # 卸载，回到默认 .git/hooks
```

手工验收：

```powershell
node tools\arch-assert\check.mjs            # 三条全跑（含 A3：build + 200 局）
node tools\arch-assert\check.mjs --staged   # 钩子用：只报暂存文件里的违规
node tools\arch-assert\check.mjs --skip-a3  # 只做静态断言，秒回
node tools\arch-assert\check.mjs --json     # 机器可读，CI 可直接吃
node tools\arch-assert\selftest.mjs         # 6 个 fixture 用例 + 真实仓库零违规
```

退出码：0 通过 / 1 有违规 / 2 环境异常（找不到 `assets/scripts`、A3 命令起不来）。

## 判定细节（避免误报的三条设计）

1. **注释不算违规**：先把 `//` 与 `/* */` 剥掉再匹配，所以「这行说明 wx.cloud 怎么用」这类文档注释不会拦人。
2. **只认层，不认文件名**：层 = `assets/scripts/<层>/`；`client` 与 `cocos/EscapeAbss` 两份源码树都会扫，`fixtures/`、`node_modules`、`build`、`dist`、`temp`、`library` 一律跳过。
3. **A2 只判真实相对 import**：`from './x'`/`require('./x')` 解析到文件才建边；`cc`、`node:test` 这类外部包不参与依赖方向判定；`game/` 作为装配根（GameEntry）允许接线所有层。

A2 的层规则矩阵：

| 发起层 | 允许依赖 |
| --- | --- |
| platform | 无（最内层，只能依赖自身与外部 SDK） |
| domain | 仅 domain 自身 |
| app | domain；`platform/types`（端口与常量） |
| view | app、domain |
| game | 全部（装配根） |

## 钩子行为

`hooks/pre-commit` 只做三件事：找 `git rev-parse --show-toplevel`、调 `check.mjs --staged`、失败时打印修法并 `exit 1`。没有 node 时直接拒绝并给出提示，不静默放行。紧急绕过只能用 `git commit --no-verify`，且会在历史里留痕。

A3 每次提交都会跑 `npm run -s simulate`（tsc 编译 + 200 局），当前耗时约 3~5 秒；要提速可 `set ARCH_SKIP_A3=1`（只做静态断言），CI 上仍跑全量。

## 已知边界

- A3 目前覆盖的是「启动拉配置 → 5 次节点存档 → 通关榜结算」真实链路，不是完整战斗一局；战斗循环（T21）落地后把 `runFullFlow` 换成战斗模拟即可，钩子接口不变。
- 反射检查只拦 `['wx']` 这类下标访问，`eval`/动态 `require` 仍靠代码评审兜底。
- 双源码树（`client/assets/scripts` 与 `cocos/EscapeAbss/assets/scripts`）已用硬链接同步 `app/`、`platform/`，改动只需改 client 侧；`game/` 只在 Cocos 侧。
