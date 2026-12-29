# 逃出 Abss · 云开发后端（MVP）

微信云开发实现的 15 个接口，对应《云开发 MVP 服务端方案与接口清单》V1.1 与《客户端架构说明与接口定义》V1.1 的 ICloudPort / IConfigPort / IRankPort（新增 boot.get 合并启动、rank.submitMany 合并结算）。

## 当前状态

- 代码已完成：5 个云函数、15 个对外 action（另加 2 个初始化用 admin action）、统一返回结构与错误码。
- 契约已跑通（本地）：`node --test tests/contract.test.js`，21 条用例全部通过（含存档冲突、prev 回滚、积分复算、榜单分页、runId 去重、赛季切换、封禁、频控、建表幂等）。
- dev 环境已就绪并打通：`cloud1-d8g73vasv3c6b1572`（AppID `wxe07c8a14610045e3`，微信体验版套餐，到期 2027-05-24）。
- 5 个云函数已部署；6 个集合与 7 条索引已在云端建好。
- 云端 10 步验收全部通过：发布配置 v1 → config.get 拿到同 hash → ping 返回 seasonId 20261202 → 写/读存档 → 旧时间戳返回 1009 并回传 serverSave → 满血通关提交得 110 分并排第 1 → 列表 → 另一身份拿到「旅人 0341」→ 建表自检 6 个集合均可读。
- 测试数据已清理，现只有 1 条已发布配置（v1，占位 payload）。

## 目录

```
server/
├── shared/core.js                  业务逻辑（不依赖 wx-server-sdk，可本地测）
├── cloudfunctions/
│   ├── save/    save.get · save.put · save.delete · ping
│   ├── config/  config.get · boot.get
│   ├── profile/ profile.get · profile.deleteAccount
│   ├── rank/    rank.submit · rank.submitMany · rank.list · rank.self
│   └── admin/   admin.configPublish · admin.configRollback · admin.seasonReset · admin.banPlayer
│                admin.initSchema（一次建齐 6 个集合）· admin.schemaStatus（自检）
│                admin.whoami（身份自检，任何登录用户可调）· admin.configList（版本列表含 payload，仅管理员）
├── scripts/build-functions.js       把 core.js 分发进每个函数的 lib/
├── scripts/acceptance.py            云端 10 步验收脚本（走 tcb CLI）
└── tests/                           假数据库与 21 条契约用例
```

改完 `shared/core.js` 后必须先 `node scripts/build-functions.js`，否则云函数里跑的还是旧逻辑。

## 两种部署方式

微信开发者工具 CLI（IDE 已开服务端口时用）：

```
cli.bat cloud functions deploy --env cloud1-d8g73vasv3c6b1572 --names save config profile rank admin --remote-npm-install --project G:\Xcx\server
```

腾讯云 CloudBase CLI（独立于 IDE，可执行、可管库）：

```
tcb login
tcb env list
tcb fn invoke admin -e cloud1-d8g73vasv3c6b1572 --params '{"action":"admin.schemaStatus"}'
tcb db nosql execute -e cloud1-d8g73vasv3c6b1572 --command '[{"TableName":"leaderboard_entries","CommandType":"COMMAND","Command":"{\"listIndexes\":\"leaderboard_entries\"}"}]'
```

云端验收：`python scripts/acceptance.py`（会写测试数据，跑完记得清理）。

## 本地验证

```
node --test tests/contract.test.js
node scripts/build-functions.js
```

## 接口与实现要点

| action | 关键规则 |
| --- | --- |
| save.get | 无档返回 exists=false；有 prev 时一并返回 prevPayload / prevSchemaVersion |
| save.put | schemaVersion 白名单 [1]；payload ≤ 8 KB；clientUpdatedAt 更旧返回 1009 并回传 serverSave；写入时把旧档滚进 prev |
| save.delete | 整份删除，10 次/分钟以外的 3 次/小时频控 |
| config.get | 只认 status=published；带相同 version+hash 返回 notModified；无发布版 2001 |
| boot.get | serverTime + seasonId + openid + config（version/hash/payload/publishedAt/rolloutPercent）；频控 6/h；启动只打一次 |
| profile.get | 编号由用户标识派生（旅人 0417），首次自动建档，返回 bannedUntil |
| profile.deleteAccount | 注销账号：删除本人存档、榜单记录、玩家档案及本人频控计数；不动全局配置/赛季快照与他人数据；频控 3/h；注销后再进入按新用户建档 |
| rank.submit | 校验难度/节点/血量/回合/时长物理下限；runId 重复 3003；只保留本人最优一条；积分由服务端复算 |
| rank.submitMany | body { boardIds[], 结算 report 字段（扁平） }；逐榜返回结果或 { code, msg }；当前仅 1 榜 `clear_time`（通关时长），频控 5/min |
| rank.list | 游标即偏移量，limit 默认 20 上限 50；非法游标 3005 |
| rank.self | 有名次返回 rank/total/entry，无记录返回 null |
| ping | 返回服务器时间、环境名、配置版本与当前 seasonId |
| admin.* | 需 ADMIN_OPENIDS 命中；发布带 expectedVersion 防覆盖；回滚不存在版本 2003；重置赛季只切 seasonId，不物理归档；`admin.whoami` 例外（任何登录用户可调，只回 `{isAdmin, openid}`，供客户端决定是否展示隐藏管理入口）；`admin.initSchema` 例外，允许首次拉起时无管理员身份执行；`admin.configList` 返回全部配置版本（过滤 configs 里的 season 文档，按版本号倒序，含 payload/hash/status） |

全游戏仅一个榜：`clear_time` 通关时长榜（越短越好，只收通关记录）。记录字段中仍由服务端复算积分 `P = 100 × W × (0.65 × 进度 + 0.35 × 血量比) + 10 × 通关`，单难度下权重 W 恒为 1.00，但积分不单独入榜。

## 云端结构（已建好）

| 集合 | 用途 | 索引（已建） |
| --- | --- | --- |
| saves | 一人一份存档，含 prev 快照，_id 就是 openid | idx_updated_desc |
| configs | 配置版本与赛季文档（_id=season） | idx_status_published_desc |
| leaderboard_entries | 榜单条目，一条一局 | uniq_board_user_run（唯一）、idx_board_season_metric_asc、idx_board_season_metric_desc |
| players | 编号、封禁、最后活跃 | idx_lastseen_desc |
| rate_limits | 频控计数 | idx_expire |
| config_snapshots | 配置快照备份 | 暂用默认 _id |

唯一索引是 `rank.submit` 3003 的兜底：函数里先查重，索引再挡一次并发重复写。

## 环境变量（6 个云函数）

```
ENV_NAME=prod                       # 6 个函数都设；非 prod 时接受 __asOpenid / cli-bootstrap 测试身份（仅用于开发验收）
ADMIN_OPENIDS=<你的 openid>          # admin、save 两个函数；多个用英文逗号
CONFIG_SALT=<随机串>                 # admin、save 两个函数；预留，配置签名用
```

首次上线前：在小游戏里调一次 `ping`，返回值里的 `openid` 就是你的，填进 `ADMIN_OPENIDS` 再重新部署 save 与 admin。

**2026-12-29 生产态收口（已完成）**：

- 6 个函数均已设 `ENV_NAME=prod`（admin、save 另配 `ADMIN_OPENIDS`、`CONFIG_SALT`）并重部署；控制台测试带 `__asOpenid` / `cli-bootstrap` 调用 6 个函数均返回 `1002 未取得用户标识`。
- 依赖统一为 `wx-server-sdk` `4.0.3`（`~2.6.3` 在 Node.js 16 运行时重装依赖会拉到 `sax@2.0.0` 导致冷启动失败，见 CloudBase 公告 #1989）；当前运行时：log 为 Node.js 20.19，其余 5 个为 Node.js 16.13。
- `event_logs` 已建索引：`idx_run_seq`（runId+seq）、`idx_openid_ts`（openid+ts）、`idx_event_ts`（event+ts）。
- 云端数据：`saves / leaderboard_entries / event_logs / players / rate_limits` 已清空；`configs` 保留 v1(archived)、v2(published)，当前已发布 v2 payload 为 `{"season":"20261202","tiers":1}`。
- **注意**：prod 下 `tcb fn invoke admin` 与控制台测试没有用户 OPENID，一律 `1002`；运营 SOP 里的热更/回滚/封禁/赛季命令在 prod 不可用，需改用带用户身份的调用路径——**客户端隐藏管理入口**（2026-12-29 新增）：小游戏启动后调 `admin.whoami`，仅 `ADMIN_OPENIDS` 命中者在标题页左下角看到「管理」按钮，面板内可刷新状态 / 发布配置 / 回滚版本 / 赛季重置 / 封禁玩家。`scripts/acceptance.py`（依赖 tcb CLI + dev 测试身份）在 prod 下同样不再可用，只适用于 dev。

## 已完成的验收（云端实测）

1. `admin.configPublish` 发布 v1，`config.get` 返回同版本同 hash
2. `ping` 返回 seasonId `20261202`、configVersion v1
3. `save.put` 写入 node 6 / hp 52，`save.get` 原样读回
4. 用旧 `clientUpdatedAt` 再写，返回 1009 并回传 `serverSave`
5. `rank.submit` 满血通关入通关时长榜 → rank 1（记录积分 110）
6. `rank.list` 返回「旅人 4408」第 1 名
7. 另一身份 `profile.get` 得到「旅人 0341」
8. `admin.schemaStatus` 6 个集合全部可读

## 已知限制

- 频控用「读—加一—写」实现，非原子，高并发下可能少计一次；MVP 可接受，后续换原子自增。
- 榜单按「每用户每榜只留最优」实现，提交更差成绩不入榜，只更新个人最好成绩。
- 通关时长榜度量为 `durationMs`（越短越好）；同局 runId 查重，每用户每榜只留最优一条。
- 赛季切换只改 configs 里 _id=season 的文档，旧赛季条目保留原 seasonId，可查但不再出现在当前榜。
- `ENV_NAME` 未设为 prod 时，云函数接受 `__asOpenid` 和 `cli-bootstrap` 两种测试身份（便于 CLI 跑契约）。**上线前必须设 `ENV_NAME=prod` 并配好 `ADMIN_OPENIDS`**，否则任何调用者都能冒充管理员。
- 云开发免费/体验版套餐有调用与存储配额，压测前先看套餐余量。
