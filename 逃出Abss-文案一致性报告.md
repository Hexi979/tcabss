# 逃出 Abss · 文案一致性报告（T19）

生成时间：自动脚本 check-copy.py；真源：`domain/battle/cardPool.ts`、`domain/run/nodeHints.ts`、`domain/run/tutorial.ts`。

## 一、卡牌（32 张）

- 代码 32 张，配置表 32 条，文案表 32 条。
- 三方比对差异：**0 条**。

## 二、节点（13 个）

- 节点提 13 条，缺失 0 条。
- 两种分支实跑均为 13 节点：起始 1 / 战斗 8 / 篝火 3 / 商店 1（routeStats 输出）。

## 三、新手引导（9 步）

- 解析到 9 步，正文合计 402 字。
- 步骤 id：goal、difficulty、start、playcard、intent、block、route、shop、fail

## 四、结论

- 全部通过：32 张卡描述与配置表一致、13 节点提示齐全、引导 9 步完整。
