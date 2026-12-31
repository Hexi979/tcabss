# 《逃出深渊》游戏圈入口开通记录

> 操作时间：2026-12-30
> 小游戏：逃出深渊（AppID：wxe07c8a14610045e3）

## 已完成

- MP 后台 → 游戏能力地图 → 游戏圈，后台可正常访问
- 游戏圈官方号已开通：
  - 昵称：逃出深渊
  - 头像：与小游戏头像一致
  - 认证信息：逃出深渊官方账号
  - 视频号：未关联（可选）
- 已生成游戏圈首页的 4 个入口链接：微信内打开、微信外打开、游戏内打开、游戏内推荐
- 游戏内入口按钮/代码已接入：
  - `assets/scripts/platform/index.ts`：新增 `openGameCircle()`，用 `wx.createPageManager()` 加载「游戏内打开」openlink；非微信环境/失败返回 `{ ok: false, reason }`
  - `assets/scripts/game/GameEntry.ts`：标题页右下角新增「游戏圈」按钮（纯 Graphics + Label，不新增位图），点击调用 `openGameCircle()`
  - 已重新构建微信小游戏并整理四个本地分包（主包 2.25 MB）
  - 微信开发者工具模拟器已确认按钮显示和点击日志正常；DevTools 不支持拉起游戏圈，需真机验证实际跳转

## 四个入口链接（2026-12-30 生成）

### 1. 游戏内打开（openlink）

用于游戏内 `wx.createPageManager()` 跳转游戏圈首页。

```text
-SSEykJvFV3pORt5kTNpS2LiKrXAL2mneb-yIVFOyavTZgNIIx0_ykq4VJlorP-6aqzHOCXlc07qnqrtMYnw-avCgA5aEF3cIyVK0IMxRi-Ggse4mpPZOLCMlna1ngs2WoarTYI0M6XWi-8NY2IJYvZnciP2DFqbwDcvkFJevgbnwuMrvX6Pk3AAHjrIzIAYFamWEtZ0zCvio-Kbqh4X7gB25f3qir21t8SlGCTGEvSA15PBkAMJQzVbuFO1yzirUziKOE9mGhCbZU2cwIlBGStxbytKINxnX3_O_-Qf-wgYjwoXJatIZrTNF9_BLDsQHCqNMA6A-1zkrp6SgDTOyA
```

调用示例：

```js
const pageManager = wx.createPageManager()
pageManager.load({
  openlink: '-SSEykJvFV3pORt5kTNpS2LiKrXAL2mneb-yIVFOyavTZgNIIx0_ykq4VJlorP-6aqzHOCXlc07qnqrtMYnw-avCgA5aEF3cIyVK0IMxRi-Ggse4mpPZOLCMlna1ngs2WoarTYI0M6XWi-8NY2IJYvZnciP2DFqbwDcvkFJevgbnwuMrvX6Pk3AAHjrIzIAYFamWEtZ0zCvio-Kbqh4X7gB25f3qir21t8SlGCTGEvSA15PBkAMJQzVbuFO1yzirUziKOE9mGhCbZU2cwIlBGStxbytKINxnX3_O_-Qf-wgYjwoXJatIZrTNF9_BLDsQHCqNMA6A-1zkrp6SgDTOyA',
}).then(() => {
  pageManager.show()
}).catch((err) => {
  console.error('打开游戏圈失败', err)
})
```

> 注：上一版记录里游戏内打开链接只记录到 `...PZOLCM`，是页面控件截断后的版本；这里已换成完整的 342 位链接，请以此为准。

### 2. 游戏内推荐（openlink）

用于「游戏圈推荐」能力跳转，让游戏获得更多社交推荐曝光和分发转化。

```text
FM09ILkjlQxM0OIigsWiuGIdFe7FV0HoNKXS8V9PYREqZh_Drb5j_hnQ671YFGwTGaCt8NxCVM09_wHJRyiPxkGupEBJ0CmmFPe-fLTPMX02WGFttPVPOtvVj7ZAtJ6heZTW7fmJGjNrfJ8OCx4WoJTZBMJmtQuNLFMjuO3Z82kTi8meIoKFAHVibp7GP5MjWFLM3yaOGUKuQyk8I9aSuJUZS3wy6GQsbW5zsPvG2GvPlnGTZJexgR9PhwKWicfR9rqNWecGQLlUEzZEIqOpKq8PJDICdzsQv5K-kw_Iv3gl_sPn-vCUXWfe6H7wsbAAWIb8lSs7xdsGcMbvfnucEeGt6LDFPYBeGc1ZTRJhWgJ-69W0tC6pohnpGIcLhZSsfd2OWgj_aphlkEHJf0RO7g
```

### 3. 微信内打开

用于微信内跳转（如公众号、微信内网页等）。

```text
https://game.weixin.qq.com/cgi-bin/h5/lite/circlecenter/index.html?wechat_pkgid=lite_circlecenter&liteapp=liteapp%3A%2F%2Fwxalited17d79803d8c228a7eac78129f40484c%3Fpath%3Dpages%252Findex%252Findex&appid=wxe07c8a14610045e3#wechat_redirect
```

### 4. 微信外打开

用于微信外跳转（如 QQ 群、微博等渠道）。

```text
https://game.weixin.qq.com/cgi-bin/comm/openlink?auth_appid=wx62d9035fd4fd2059&url=https%3A%2F%2Fgame.weixin.qq.com%2Fcgi-bin%2Fh5%2Flite%2Fcirclecenter%2Findex.html%3Fwechat_pkgid%3Dlite_circlecenter%26liteapp%3Dliteapp%253A%252F%252Fwxalited17d79803d8c228a7eac78129f40484c%253Fpath%253Dpages%25252Findex%25252Findex%26appid%3Dwxe07c8a14610045e3%26ssid%3D30%23wechat_redirect
```

## 尚未做（按需继续）

- 真机预览验证「游戏圈」按钮能拉起游戏圈首页（DevTools 模拟器提示：WeChat developer tools currently do not support this feature）
- 发布至少 5 篇官方帖（流量主条件二）
- 绑定视频号、添加运营成员、配置氛围图/自定义 Tab/礼包
- 互助专区入口：目前后台显示「开始接入」，需要先新建问题分类并等待审批，再启用
- 游戏圈数据任务 / 每日签到抽奖 / 活跃任务等运营活动
