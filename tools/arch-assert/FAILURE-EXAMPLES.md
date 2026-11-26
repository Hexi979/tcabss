# 失败示例（T12 验收证据）

每条断言给一份「违规输入 → 钩子输出 → 提交结果」，都是本机实跑，未手工改写。完整时间线见 `demo-output.txt`。

---

## A1 平台接口只出现在适配层

违规输入 `client/assets/scripts/app/_demo_leak.ts`（app 层直接读 wx 本地存储）：

```ts
// 故意违规：app 层直接用平台接口
export function peek(): string {
  return wx.getStorageSync('save');
}
```

钩子输出（真实仓库，`git commit` 被拒）：

```
架构断言 · G:\Xcx · 仅暂存文件
✖ A1 平台接口只出现在适配层（1 处）
   client\assets\scripts\app\_demo_leak.ts:3  出现平台符号：return wx.getStorageSync('save');
✔ A2 依赖方向单向、无环
✖ A3 脱离平台可跑通一局
   assets/scripts/app/_demo_leak.ts(3,10): error TS2304: Cannot find name 'wx'.

提交被拒绝：先修掉上面的架构违规，不允许用 any/反射绕过。

pre-commit: 架构断言未通过，提交已拒绝。
pre-commit: 修法是重构依赖（把平台调用下沉到 platform 适配层），不允许用 any 或反射绕过。
pre-commit: 单条断言说明见 tools/arch-assert/FAILURE-EXAMPLES.md
[提交结果] exit=1 最新提交=8d0e6a2 T12: 三条架构断言进提交前钩子
```

A1 也顺带把 A3 带崩了：`wx` 在 Node 里没有类型，tsc 先报错，说明这类越界连编译都过不去。

fixture 版（`fixtures/bad-a1`，三处命中：`wx.`、`WeChat`、`window.wx`）：

```
✖ A1 平台接口只出现在适配层（3 处）
   assets\scripts\app\leak.ts:6  出现平台符号：return wx.getStorageSync('save');
   assets\scripts\app\leak.ts:9  出现平台符号：export function isWeChat(): boolean {
   assets\scripts\app\leak.ts:10  出现平台符号：return typeof window.wx !== 'undefined';
```

**处置**：把读存储这件事下沉到 `platform`，对外只暴露端口。本项目就是这么修 GameEntry 的——新增 `IDebugPort`，HUD 日志改走 `platform.debug?.saveLog()`，`game/` 里不再出现 `wx`。

---

## A2 依赖方向单向、无环

### 场景 1：app 从 platform 入口装配（越界）

```ts
// client/assets/scripts/app/_demo_entry.ts
import { createPlatform } from '../platform';
export function mode(): string {
  return createPlatform().mode;
}
```

```
✖ A2 依赖方向单向、无环（1 处）
   client\assets\scripts\app\_demo_entry.ts:2  app/ 只能从 platform/types 取端口与常量，不许引用 platform 入口（../platform）
✔ A3 脱离平台可跑通一局
   [simulate] 假平台 200 局：全部通过，平均 0ms/局，最长 4ms，累计 1000 次存档提交
[提交结果] exit=1（提交被拒）
```

注意 A3 这时是绿的——说明**单靠跑通一局抓不到装配越界**，静态断言不可省。

### 场景 2：domain 反向依赖适配器

```
✖ A2 依赖方向单向、无环（1 处）
   assets\scripts\domain\rule.ts:5  domain/ 不得依赖 platform/（../platform/cloudAdapter）
```

### 场景 3：view 直接摸 platform

```
✖ A2 依赖方向单向、无环（1 处）
   assets\scripts\view\hud.ts:5  view/ 不得依赖 platform/（../platform/cloudAdapter）
```

### 场景 4：domain 内部成环

```
✖ A2 依赖方向单向、无环（1 处）
   assets\scripts\domain\a.ts:1  循环依赖：assets\scripts\domain\a.ts → assets\scripts\domain\b.ts → assets\scripts\domain\a.ts
```

**处置**：按层规则重构（端口由 `game/` 装配好注进来），不允许 `as any` 或 `globalThis['wx']` 绕过——`globalThis['wx']` / `['tt']` 这类下标访问在 app/view/domain 层会被单独拦下。

---

## A3 脱离平台可跑通一局

失败注入（`ARCH_A3_CMD` 指向必然失败的命令，模拟「假平台跑不通」）：

```powershell
$env:ARCH_A3_CMD = 'node -e "process.exit(1)"'
git commit -m 'demo: A3 失败（应被拒绝）'
```

```
架构断言 · G:\Xcx · 仅暂存文件
✔ A1 平台接口只出现在适配层
✔ A2 依赖方向单向、无环
✖ A3 脱离平台可跑通一局
   自定义 A3 命令退出码 1

提交被拒绝：先修掉上面的架构违规，不允许用 any/反射绕过。
[提交结果] exit=1（提交被拒）
```

真实跑失败时，`client/tools/simulate.js` 会按下面四项逐局判定并列出前 10 个失败（退出码 1，钩子随即拒绝提交）：

| 每局校验 | 不通过的含义 |
| --- | --- |
| `commits === 5` | 13 节点链路没跑完，中途卡死或提前返回 |
| `conflicts === 0` | 假平台下不该出现存档冲突，说明逻辑依赖真实时序 |
| 队列 `written === enqueued` 且 `failed === 0` | 后台存档队列丢写或抛错 |
| 结算 3 榜 `accepted` 全为 true | 积分/层数/用时有一榜被拒（3002 时长夹取、3003 重复提交等） |

单局超过 `--timeout`（默认 3000ms）也算失败，用来兜住死循环。

**处置**：失败即说明逻辑还挂在平台上（依赖真网络时序、依赖宿主存储、依赖服务端兜底），把这段下沉到适配层或补 FakeService 的行为。

---

## 干净输入必须放行（误报证据）

`fixtures/good`：platform 层随便用 wx、注释里写 wx，app 只从 `platform/types` 拿端口，domain 纯规则，view 只读 app：

```
✔ A1 平台接口只出现在适配层
✔ A2 依赖方向单向、无环
三条断言全部通过，允许提交。
```

真实仓库同样零违规（`selftest.mjs` 每次都会顺带扫一遍）：

```
✔ 真实仓库静态扫描          0 违规（无误报）
```

真实仓库的干净提交：

```
✔ A1 平台接口只出现在适配层
✔ A2 依赖方向单向、无环
✔ A3 脱离平台可跑通一局
   [simulate] 假平台 200 局：全部通过，平均 0ms/局，最长 3ms，累计 1000 次存档提交

三条断言全部通过，允许提交。
[main 121ccef] demo: 干净改动（应通过）
[提交结果] exit=0
```
