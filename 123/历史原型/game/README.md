# 真机预览壳（原生小游戏）

用途：用真实 AppID `wxe07c8a14610045e3` + 真实云开发环境，在手机上跑一遍**启动拉配置 → 每节点写存档 → 结算提交榜**，把每次云调用的网关耗时直接画在屏幕上。

## 为什么不是 Cocos 包

这台机器上没装 Cocos Creator（注册表与 Program Files/C/D 盘都查不到 `CocosCreator.exe`），没有引擎就无法产出 Cocos 构建包。为了先把真机数据拿到，这里用微信原生小游戏壳承载同一套 platform 层代码：`js/` 就是 `client/dist/assets/scripts` 的原样拷贝，`game.js` 只负责 canvas 打日志。

装好 Creator 后，`js/` 与 `game.js` 的职责会被 `assets/scripts` + 构建产物替代，platform 层代码不变。

## 扫码

`preview.png` 就是真机预览二维码，有效期约 25 分钟；过期就用下面的命令重出：

```
cli.bat preview --project G:\Xcx\game --qr-format image --qr-output G:\Xcx\game\preview.png
```

用微信扫（需要是该 AppID 的管理员/开发者/体验者）。扫码后手机上应看到：

```
[hh:mm:ss] 环境 cloud1-d8g73vasv3c6b1572
[hh:mm:ss] ping 4xx ms
[hh:mm:ss] 配置 v1 · 来源 remote · 赛季 20261202
[hh:mm:ss] 节点 0/3/6/9/12 已存云端
[hh:mm:ss] clear_time（通关时长榜）
[hh:mm:ss] 通关榜名次 #1 / 1
底部：调用 N 次 · 平均 xx ms · 最慢 xx ms
```

## 目录

```
game/
├── game.js              入口：init → boot → 5 次节点存档 → 结算 → 读个人名次
├── game.json            竖屏
├── project.config.json  AppID / 编译设置
├── js/                  platform 层与 app 层的编译产物（与 client/dist 一致）
├── preview.png          真机预览二维码
└── preview-info.json    包体信息（当前 31.9 KB）
```

## 同步脚本

改了 `client/assets/scripts` 之后：

```
cd G:\Xcx\client && npm run build
Copy-Item G:\Xcx\client\dist\assets\scripts\* G:\Xcx\game\js -Recurse -Force
```

## 已知限制

- 预览二维码只对开发者/体验者开放，且需要手机与账号一致。
- 这个壳不打 UI、不做交互，只跑一次链路；它验证的是云通路与延迟，不是玩法。
- 真机首启冷启动会多几百毫秒（云开发 SDK 初始化），屏幕上的第一条 ping 耗时通常最不准。
