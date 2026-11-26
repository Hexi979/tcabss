# 逃出 Abss · 客户端 platform 层（CloudAdapter）

把《客户端架构说明与接口定义》里的 ICloudPort / IConfigPort / IRankPort 落到 Cocos 的 platform 层，宿主符号（`wx.cloud`）只出现在这一个目录里。

## 目录

```
client/
├── assets/scripts/
│   ├── platform/
│   │   ├── types.ts          端口与类型（CloudSaveDoc / RankReport / CloudError / CloudConflictError）
│   │   ├── cloudAdapter.ts   ICloudPort+IConfigPort+IRankPort → wx.cloud.callFunction
│   │   ├── fakeService.ts    内存假服务，离线开发与单元测试用
│   │   ├── fakePlatform.ts   全假环境装配
│   │   └── index.ts          createPlatform()：探测 wx，否则回退假环境
│   └── app/
│       ├── boot.ts           BootService：ping → 拉清单 → 未变用缓存 → 变则下载整份并落缓存
│       ├── runSession.ts     RunSession：每节点整份快照写云端，冲突(1009)整份回退
│       ├── settle.ts         SettlementService：通关成绩提交唯一的通关时长榜
│       └── flow.ts           runFullFlow()：把三段串起来（自测/验收用）
├── tests/flow.test.ts        8 条用例：错误映射、完整链路、配置缓存、冲突回退、时长夹取
└── scripts/smoke-tcb.js      用 tcb 当传输层，在真实云环境跑同一条链路
```

`assets/scripts` 是 Cocos 工程的脚本目录结构，直接把这两个文件夹拷进你的 Cocos 工程 `assets/scripts/` 即可；`tests/` 与 `scripts/` 不要进包。

## 端口 → 云函数映射

| 端口方法 | action | 说明 |
| --- | --- | --- |
| `IConfigPort.boot()` | `boot.get` | 一次往返拿 serverTime + 赛季 + 配置（含 hash/payload），启动首选 |
| `ICloudPort.read()` | `save.get` | 返回 `exists / save / serverTime`，`save` 里带 prev 三字段 |
| `ICloudPort.write({schemaVersion,payload,clientUpdatedAt})` | `save.put` | payload 统一 JSON.stringify；1009 抛 `CloudConflictError`，带 serverSave |
| `ICloudPort.remove()` | `save.delete` | 整份删除 |
| `IConfigPort.fetchManifest(cache?)` | `config.get` | 三态：`ok / notModified / none(2001)`；无 `boot.get` 时的退路 |
| `IConfigPort.download(hash)` | `config.get` | 云开发把 payload 内联返回，签名保留以便日后换对象存储 |
| `IRankPort.submit(boardId, report)` | `rank.submit` | report 六字段由客户端采集，积分服务端复算；单榜场景用 |
| `IRankPort.submitMany(boardIds[], report)` | `rank.submitMany` | 一局多榜合并为一次调用，逐榜返回结果，最多 8 榜 |
| `IRankPort.list(boardId, limit, cursor)` | `rank.list` | 游标即偏移量 |
| `IRankPort.self(boardId)` | `rank.self` | 无记录返回 rank=null |
| `CloudAdapter.ping()` | `ping` | 启动拿服务器时间、配置版本、赛季；`boot.get` 可用时不必再调 |

## 错误码处理约定

- `1003` 存档版本不支持 → 回退内置存档结构，提示重开
- `1009` 冲突 → 整份以云端为准（prev 只回退、不参与冲突判定），本地覆盖
- `2001` 无已发布配置 → 用本地缓存，再退随包配置
- `2002` 配置版本已变化 → 重新拉清单
- `3001` 触发频控 → 等窗口，别硬重试
- `3002` 参数非法 → 本地先夹住（如 `durationMs ≥ turns×1500`）
- `3003` 重复提交（同 runId 同榜）→ 幂等忽略
- `5001/5002` 服务端异常 → 适配层退避重试 2 次，仍失败抛给上层

## 接进 Cocos 的三步

1. **装配平台**：`GameEntry` 里

```ts
import { createPlatform } from './platform';

const platform = createPlatform({ envId: 'cloud1-d8g73vasv3c6b1572' });
```

`createPlatform` 会自己判断 `wx.cloud` 是否存在：真机/小游戏里用 CloudAdapter，编辑器预览里自动回退假服务，所以同一套代码两边都能跑。

2. **启动拉配置**：`BootService` 需要一份缓存实现，Cocos 里用 `cc.sys.localStorage` 包一层：

```ts
const cache = {
  load: () => JSON.parse(cc.sys.localStorage.getItem('cfg') || 'null'),
  save: (c) => cc.sys.localStorage.setItem('cfg', JSON.stringify(c)),
};
const boot = await new BootService({ config: platform.config, cache, boot: platform.boot, ping: platform.ping }).boot();
```

3. **每节点存、结算提交**（存档走后台队列，节点切换不等云端）：

```ts
const queue = new SaveQueue({ cloud: platform.cloud });
const session = new RunSession({ cloud: platform.cloud, queue, snapshot: initialSnapshot });
await session.commitNode(nodeIndex, { hp, turns, deck }, { background: true }); // 入队即返回
await session.flush();                                                        // 结算/切后台/退出前排空

const settlement = await new SettlementService(platform.rank).settle({ run: session.snapshot, cleared: true });
```

一局云端调用：`boot.get 1 + save.put 5 + rank.submitMany 1`，共 7 次（榜单页再看 `rank.self` 时 8 次）；改造前是 12 次。

## 验证情况

- 本地：`npm test` → 8 条用例全过（含 1009 冲突回退到云端 node 9、配置 notModified 走缓存、短时长夹到 `turns×1500`）。
- 分包加载器：`npm run test:bundle` → 7 条用例全过（两段顺序、弱网重试、断网回退、版本命中缓存、版本失效、缓存索引失效）。
- 线上远程包弱网/断网：`npm run smoke:bundle` → 6/6 通过，直连静态托管真实地址（config 200 / 128KB 量级正常）。
- 真实云环境：`node scripts/smoke-tcb.js` 用 tcb 通道跑同一条链路，实测输出

```
[boot] ping ok season=20261202 version=v1
[boot] 拉取配置 v1 (34B)
[run] 节点 0/3/6/9/12 已存云端
[settle] clear_time accepted=true best=400000 rank=1
个人通关榜名次: {"rank":1,"total":1,"entry":{"metric":400000,"difficulty":1,"node":12,"code":"旅人 3188"}}
```

通关榜按时长 `metric=durationMs` 排序（越短越好）；记录中仍复算积分（示例 89 分对得上公式：单档难度、进度 12/12、血量 32/80 → `100×1.00×(0.65×1 + 0.35×0.4) + 10 = 89`），但积分不单独入榜。跑完已清空 saves / leaderboard_entries / players / rate_limits，只留那条占位配置 v1。

## 分包与远程包（T14）

美术按 4 包拆分：主包 `art/main`、普通分包 `art-p1`（节点 0）、`art-p2`（节点 4）、远程包 `art-remote`（节点 8）。

- `app/bundleLoader.ts`：分段加载 + 版本号缓存 + 失败重试一次 + 回退主包内置资源；对宿主只依赖 `IBundleHost` 三方法，因此单测里可以用假宿主。
- `platform/types.ts`：新增 `IBundleHost`（loadSubpackage / loadRemote / loadBuiltin）与 `IVersionStore`（版本号索引）。
- Cocos 侧 `game/CocosBundleHost.ts`：把端口落到 `assetManager.loadBundle`（引擎适配器内部走 `wx.loadSubpackage` 与 `settings.assets.server + remote/<name>/`），版本号索引落 `sys.localStorage` 的 `bundle_ver:` 前缀。
- `GameEntry` 在开局前 `preloadForNode(0)`、每进节点前再按节点号补齐（0/3/6/9/12 里自动在 6 触发 p2、9 触发远程包）。

超时策略：首拉 8s，重试放宽到 12s；两次都失败才回退，回退后状态是 `fallback`（游戏可继续，只是走占位美术）。

## 准出自查

- **A1 平台符号只在 platform**：`assets/scripts/app` 下没有 `wx.`、`tt.`、`localStorage` 字样；只有 `platform/cloudAdapter.ts` 的 `fromWx()` 碰全局 `wx`。
- **A2 依赖单向**：app → platform → types，platform 不反向依赖 app。
- **A3 Fake 平台可跑完一局**：`runFullFlow` 在 fakePlatform 与真实云端各跑通一次，见上。

## 还没做的

- 真机联调：需要 Cocos 工程构建出小游戏包、用真实 AppID 预览，才能验证 `wx.cloud.callFunction` 的网关与首启延迟。
- 存档冲突的 UI 提示、重试节流、断线重连提示，属于表现层，等 Battle/Result 场景起来再接。
- `config.get` 的灰度（rolloutPercent）目前只在清单层面透传，客户端还没按比例分流。
