/**
 * 失败示例 · A1：app 层直接用了平台接口。
 * 期望：提交被拒，报 assets/scripts/app/leak.ts 命中 wx.。
 */
export function readSaveRaw(): string {
  return wx.getStorageSync('save');
}

export function isWeChat(): boolean {
  return typeof window.wx !== 'undefined';
}
