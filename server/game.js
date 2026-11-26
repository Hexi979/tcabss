// 占位入口：本工程目前的用途是承载云函数并做部署，游戏本体由 Cocos Creator 构建后接入。
// 真正的启动逻辑待 Cocos 工程生成后替换本文件。
const ENV = 'cloud1-d8g73vasv3c6b1572';

if (wx.cloud) {
  wx.cloud.init({ env: ENV, traceUser: true });
}

console.log('[escape-abss] server project placeholder boot');
