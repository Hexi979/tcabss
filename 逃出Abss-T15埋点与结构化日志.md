# T15 埋点与结构化日志 · 交付说明

截至 2026-11-28。四类关键事件（开局 / 通关 / 失败 / 广告结果）已从客户端走到云端，同一局用 `runId + seq + ts` 串成一条可回放的链路，准出“每局关键节点可串成一条链路”成立。

## 一、交付物

| 类型 | 路径 | 说明 |
| --- | --- | --- |
| 事件表 | `G:\Xcx\逃出Abss-埋点事件表与上报实现.xlsx` | 四张表：事件表 / 字段字典 / 链路样例 / 上报规范 |
| 客户端实现 | `assets/scripts/app/trace.ts` | TraceLogger：白名单、批量、退避重试、本地补发 |
| 端口定义 | `assets/scripts/platform/types.ts` | 新增 `ITelemetryPort`、`IStoragePort`、`TraceEvent` |
| 通道实现 | `assets/scripts/platform/cloudAdapter.ts` | `send()` → 云函数 `log` / `log.push` |
| 接入点 | `assets/scripts/view/run/RunView.ts` | 开局、通关、失败、广告四类事件 |
| 云函数 | `server/cloudfunctions/log/{index.js,package.json}` | 新增函数，已部署到 `cloud1-d8g73vasv3c6b1572` |
| 服务端逻辑 | `server/shared/core.js` | `logPush` + 校验 + 频控 + `COLL.EVENTS` |
| 契约测试 | `server/tests/contract.test.js` | 新增 4 条用例，全量 30/30 通过 |
| 集合 | 云端 `event_logs` | 已由 `admin.initSchema` 创建（7 个集合） |

## 二、事件表（摘要）

| 事件 | 触发 | 关键 props |
| --- | --- | --- |
| `run_start` | RunView 构造完成（进局） | difficulty, deck, seed, source(new/resume), node, hp/maxHp |
| `run_clear` | 第 13 节点走完 | node=12, turns, durationMs, hp/maxHp, deck |
| `run_fail` | 结束本局 / 主动退出 | failNode, cause(hp/ad_exhausted/quit), turns, durationMs |
| `ad_result` | 每次广告申请（含被拒） | placement, result(filled/closed/no_fill/error), rewarded, durationMs, roundIndex |

公共字段：`event`、`runId`、`seq`（局内自增）、`ts`、`ver`、`props.platform`；服务端补 `openid`、`receivedAt`、`env`。

## 三、链路设计

一局一个 `runId`（`r` + 时间戳 36 进制 + 3 位随机），`seq` 从 1 递增。按 `runId` 过滤、按 `seq` 升序即为完整回放：

```
1:run_start -> 2:ad_result -> 3:run_fail     (失败局，384s)
1:run_start -> 2:ad_result -> 3:ad_result -> 4:ad_result -> 5:run_clear   (通关局，620s)
```

## 四、上报实现要点

- 客户端攒 6 条或 15 秒发一批；单批上限 50 条。
- 失败按 1s/2s/4s…最多 30s 退避；待发队列落 `wx storage`（键 `trace_pending_v1`），上限 200 条，下次启动自动恢复补发。
- 关界面时 `track.close()`：先 flush 再停定时器，未发完的留本地。
- 服务端 `log.push`：事件名白名单、`runId ≤64`、`seq` 正整数、`ts` 仅收 ±7 天、`props ≤1024B`；不合格进 `dropped`，不整批失败。频控 20 次/分钟（按批次）。
- 埋点全链路异步、失败不抛错，不影响主流程。

## 五、验证结果

| 验证 | 结果 |
| --- | --- |
| 云函数契约测试 | **30/30 通过**（含 4 条 T15 用例：链路落库、非法字段丢弃、时间戳过期、动作隔离与频控） |
| 客户端链路单测 | 通过：3 条事件同 runId、seq 1..3、时长 384s；上报失败时本地留存 2 条，网络恢复后补发成功 |
| 客户端 → 服务端端到端 | 通过：`runId rmiiao0lcbs1`，seq 1:run_start → 2:ad_result → 3:run_fail，入库顺序与字段一致 |
| 云端真实调用 | `log` 函数部署成功，`event_logs` 创建成功，`log.push` 返回 `accepted=3, dropped=[]`，查询到 3 条；测试数据已清理 |
| 类型检查（内置 tsc） | `assets/scripts` 下新增代码 0 报错；仅剩 3 条既有问题（bundleLoader `finally`、cardPool `fromEntries`、CocosBundleHost `LoadBundleOptions`） |
| 微信小游戏构建 | **通过**：`build/wechatgame-t15-astc`，25 秒出包，265 文件共 8.38 MB；47 个 ASTC、图集仍 PNG（0.6 MB）、音频 15 条 212 KB；四类事件与 `log.push` 均在包内 |

## 六、遗留与下一步

1. **真机验证未做**：当前广告为 1.5 秒模拟播放、无真实广告位 ID，`ad_result` 的 `filled/closed/no_fill/error` 四态需等真实激励视频回调接入后再验一轮。
2. **接入点范围**：四类事件接在 RunView 演练流程；真实 `RunSession` 存档跑局在 T28 断点恢复合并时同步接入（`run_start` 需区分 `source=new/resume`）。
3. **索引待建**：`event_logs` 建议建 `runId+seq`、`openid+ts`、`event+ts` 三条索引，等真机数据起来再建，避免过早写放大。
4. **构建需要管理员权限**：CLI 冷启动时要写 Cocos 安装目录下的引擎缓存（`ProgramData\...\engine\bin\.cache`），该目录 ACL 仅 Administrators 可写，非管理员会 `EPERM` 卡在启动。已用提权方式出包；后续命令行构建同样需要管理员。
5. **压缩开关会被重导入重置**：构建重导入后 72 个 `png.meta` 的 `useCompressTexture` 会回到 false，出包前跑一次 `enable_png_compress.py`（跳过 `.pac.meta`，图集按 T17 结论保持 PNG）。

