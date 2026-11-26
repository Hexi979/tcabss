/**
 * 干净示例 · A1 允许的唯一位置：platform 层可以自由使用宿主接口。
 * 注意这行注释里也写了 wx.cloud 和 WeChat，检查器会剥离注释，不会误报。
 */
export function createPlatform(): { mode: string } {
  const api = (globalThis as any).wx;
  if (api && typeof api.setStorageSync === 'function') {
    return { mode: 'cloud' };
  }
  return { mode: 'fake' };
}
