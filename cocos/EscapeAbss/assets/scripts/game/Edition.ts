/**
 * 版本形态开关（构建期常量）：
 *   'online'     = 线上版：接云开发（云存档 / 排行榜 / 远程配置 / 管理员隐藏入口），默认值。
 *   'standalone' = 单机版：纯本地运行，不初始化云开发、不发任何云函数请求、不显示管理入口；
 *                  存档与设置仅写本机 wx 存储（等同「仅本地游玩」路径），美术资源全部走包内本地分包。
 *
 * 出两个版本时改这一行后分别构建：
 *   单机版 → 'standalone' → Cocos 构建 → pack-wechat-remote.ps1（默认 4 个本地分包）
 *   线上版 → 'online'     → Cocos 构建 → pack-wechat-remote.ps1
 */
export type GameEdition = 'online' | 'standalone';

export const GAME_EDITION: GameEdition = 'online';