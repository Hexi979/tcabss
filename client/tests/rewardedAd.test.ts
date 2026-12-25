import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SimulatedAdPort,
  WechatAdAdapter,
  classifyAdClose,
  classifyAdError,
  type WxAdApiLike,
  type WxRewardedVideoAdLike,
} from '../assets/scripts/platform/rewardedAd';

class FakeRewardedAd implements WxRewardedVideoAdLike {
  private closeCb: ((res?: { isEnded?: boolean }) => void) | null = null;
  private errorCb: ((err: any) => void) | null = null;
  shown = 0;

  onLoad(): void {}
  onError(cb: (err: any) => void): void {
    this.errorCb = cb;
  }
  onClose(cb: (res?: { isEnded?: boolean }) => void): void {
    this.closeCb = cb;
  }
  show(): Promise<void> {
    this.shown += 1;
    return Promise.resolve();
  }
  load(): Promise<void> {
    return Promise.resolve();
  }
  emitClose(res?: { isEnded?: boolean }): void {
    this.closeCb?.(res);
  }
  emitError(err: any): void {
    this.errorCb?.(err);
  }
}

function makeAdapter(units: Record<string, string> = { start_refresh: 'unit-a' }) {
  const ads = new Map<string, FakeRewardedAd>();
  const api: WxAdApiLike = {
    createRewardedVideoAd(opts) {
      const ad = new FakeRewardedAd();
      ads.set(opts.adUnitId, ad);
      return ad;
    },
  };
  return { adapter: new WechatAdAdapter(api, { units, timeoutMs: 5000 }), ads };
}

test('奖励视频 filled：isEnded=true 发奖', async () => {
  const { adapter, ads } = makeAdapter();
  const pending = adapter.show('start_refresh');
  await Promise.resolve();
  ads.get('unit-a')?.emitClose({ isEnded: true });
  const result = await pending;
  assert.equal(result.result, 'filled');
  assert.equal(result.rewarded, true);
});

test('奖励视频 closed：isEnded=false 不发奖', async () => {
  const { adapter, ads } = makeAdapter();
  const pending = adapter.show('start_refresh');
  await Promise.resolve();
  ads.get('unit-a')?.emitClose({ isEnded: false });
  const result = await pending;
  assert.equal(result.result, 'closed');
  assert.equal(result.rewarded, false);
});

test('奖励视频 no_fill：1004 无合适广告', async () => {
  const { adapter, ads } = makeAdapter();
  const pending = adapter.show('start_refresh');
  await Promise.resolve();
  ads.get('unit-a')?.emitError({ errCode: 1004, errMsg: 'no suitable ad' });
  const result = await pending;
  assert.equal(result.result, 'no_fill');
  assert.equal(result.rewarded, false);
  assert.equal(result.errCode, 1004);
});

test('奖励视频 error：非 1004 按播放错误', async () => {
  const { adapter, ads } = makeAdapter();
  const pending = adapter.show('start_refresh');
  await Promise.resolve();
  ads.get('unit-a')?.emitError({ errCode: 1000, errMsg: 'internal error' });
  const result = await pending;
  assert.equal(result.result, 'error');
  assert.equal(result.rewarded, false);
});

test('奖励视频未配置广告位返回 no_fill', async () => {
  const { adapter } = makeAdapter({});
  const result = await adapter.show('start_refresh');
  assert.equal(result.result, 'no_fill');
  assert.equal(result.rewarded, false);
});

test('classifyAdClose / classifyAdError 纯函数', () => {
  assert.equal(classifyAdClose({ isEnded: true }), 'filled');
  assert.equal(classifyAdClose({ isEnded: false }), 'closed');
  assert.equal(classifyAdClose(), 'closed');
  assert.equal(classifyAdError({ errCode: 1004 }).result, 'no_fill');
  assert.equal(classifyAdError({ errMsg: 'network error' }).result, 'error');
});

test('SimulatedAdPort 可按顺序注入四态', async () => {
  const ad = new SimulatedAdPort({ delayMs: 0, outcomes: ['filled', 'closed', 'no_fill', 'error'] });
  for (const expected of ['filled', 'closed', 'no_fill', 'error']) {
    const result = await ad.show('start_refresh');
    assert.equal(result.result, expected);
    assert.equal(result.rewarded, expected === 'filled');
  }
});
