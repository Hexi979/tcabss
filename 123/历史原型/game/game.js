// 逃出 Abss · 真机预览壳（原生微信小游戏，不含 Cocos）
// 目的：用真实 AppID + 真实云开发环境，量「boot 一次启动 → 节点存档后台队列 → 结算一次批量提交」的网关延迟。
// 改造点（对比上一版）：启动 2 次 → 1 次；存档改队列不阻塞；结算 3 次 → 1 次 submitMany。
const ENV = 'cloud1-d8g73vasv3c6b1572';

wx.cloud.init({ env: ENV, traceUser: true });

const { CloudAdapter } = require('./js/platform/cloudAdapter.js');
const { BootService } = require('./js/app/boot.js');
const { RunSession } = require('./js/app/runSession.js');
const { SaveQueue } = require('./js/app/saveQueue.js');
const { SettlementService } = require('./js/app/settle.js');

const canvas = wx.createCanvas();
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;

const lines = [];
const stats = [];

function pad(n) {
  return n < 10 ? '0' + n : String(n);
}

function stamp() {
  const d = new Date();
  return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function draw() {
  ctx.fillStyle = '#10151c';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#e8f0f8';
  ctx.font = '13px monospace';
  let y = 30;
  for (const line of lines.slice(-Math.floor((H - 40) / 18))) {
    ctx.fillText(line, 12, y);
    y += 18;
  }
  if (stats.length) {
    ctx.fillStyle = '#7fd1a3';
    const avg = stats.reduce((a, b) => a + b, 0) / stats.length;
    ctx.fillText('调用 ' + stats.length + ' 次 · 平均 ' + Math.round(avg) + 'ms · 最慢 ' + Math.max.apply(null, stats), 12, H - 16);
  }
}

function log(text) {
  lines.push('[' + stamp() + '] ' + text);
  draw();
  console.log(text);
}

// 计时包一层 CallFn，顺手记录每次网关耗时
const timedCall = function (name, data) {
  const t0 = Date.now();
  return wx.cloud
    .callFunction({ name: name, data: data })
    .then(function (res) {
      const ms = Date.now() - t0;
      stats.push(ms);
      log(name + '.' + (data.action || '') + ' ' + ms + 'ms');
      return res && res.result !== undefined ? res.result : res;
    })
    .catch(function (e) {
      const ms = Date.now() - t0;
      stats.push(ms);
      log(name + '.' + (data.action || '') + ' 失败 ' + ms + 'ms ' + (e && (e.errMsg || e.message)));
      throw e;
    });
};

const cloud = new CloudAdapter(timedCall, {
  timeoutMs: 10000,
  retries: 1,
  log: function (m) {
    log(m);
  },
});
const platform = {
  mode: 'cloud',
  cloud: cloud,
  config: cloud,
  rank: cloud,
  boot: function () {
    return cloud.boot();
  },
  ping: function () {
    return cloud.ping();
  },
};

const cache = {
  load: function () {
    try {
      return JSON.parse(wx.getStorageSync('cfg_cache') || 'null');
    } catch (e) {
      return null;
    }
  },
  save: function (c) {
    wx.setStorageSync('cfg_cache', JSON.stringify(c));
  },
};

async function main() {
  try {
    log('环境 ' + ENV);
    const bootStarted = Date.now();
    const b = await new BootService({
      config: platform.config,
      cache: cache,
      boot: platform.boot,
      log: log,
    }).boot();
    log('配置 ' + b.version + ' · 来源 ' + b.source + (b.refreshing ? '（云端校验后台跑）' : '') + ' · 赛季 ' + (b.seasonId || '-') + ' · 启动 ' + (Date.now() - bootStarted) + 'ms');

    const started = Date.now();
    const queue = new SaveQueue({ cloud: platform.cloud, log: log });
    const session = new RunSession({
      cloud: platform.cloud,
      queue: queue,
      snapshot: {
        runId: 'dev-' + started,
        difficulty: 1,
        node: 0,
        hp: 80,
        maxHp: 80,
        turns: 0,
        startedAt: started,
        seed: started % 100000,
      },
      log: log,
    });

    // 节点切换不等云端：入队即往下走
    for (const node of [0, 3, 6, 9, 12]) {
      const sw = Date.now();
      await session.commitNode(node, { hp: Math.max(1, 80 - node * 4), turns: node * 2 }, { background: true });
      log('节点 ' + node + ' 入队返回 ' + (Date.now() - sw) + 'ms（待写 ' + queue.pending + '）');
    }

    // 结算先发，存档排空与结算并行（结算不依赖归档）
    const settleStarted = Date.now();
    const settlePromise = new SettlementService(platform.rank, log).settle({
      run: session.snapshot,
      cleared: true,
      finishedAt: Date.now(),
    });

    const flushStarted = Date.now();
    await session.flush();
    log('flush 完成 ' + (Date.now() - flushStarted) + 'ms（写入 ' + queue.snapshot.written + ' 失败 ' + queue.snapshot.failed + '）');

    const settlement = await settlePromise;
    log('结算 ' + settlement.map(function (s) { return s.boardId + '=' + s.result.point; }).join(' / ') + ' 用时 ' + (Date.now() - settleStarted) + 'ms');

    const mine = await platform.rank.self('clear_time');
    log('通关榜名次 ' + (mine.rank === null ? '暂无' : '#' + mine.rank) + ' / ' + mine.total);
    draw();
  } catch (e) {
    log('失败：' + (e && (e.message || e.errMsg || String(e))));
  }
}

main();
