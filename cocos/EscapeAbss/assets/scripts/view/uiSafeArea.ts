/**
 * 竖屏 UI 安全区换算：把微信窗口/安全区像素换算成 720 设计宽下的坐标边距。
 * Cocos 采用 FIXED_WIDTH（720 宽），设计坐标系与设备逻辑像素的比例为 720 / windowWidth。
 * 顶部取状态栏与右上角胶囊的较低边缘再留 12px 余量，底部取手势条/安全区下边缘再留余量。
 * 没有 wx 的编辑器/测试环境回退为固定 170 / 84（设计像素）。
 */
import { view } from 'cc';

export interface SafeInsets {
  top: number;
  bottom: number;
}

const DESIGN_W = 720;
const FALLBACK: SafeInsets = { top: 170, bottom: 84 };
let cached: SafeInsets | null = null;

export function getSafeInsets(): SafeInsets {
  if (cached) return cached;
  let top = FALLBACK.top;
  let bottom = FALLBACK.bottom;
  try {
    const wxApi = (globalThis as any).wx;
    const info = wxApi?.getWindowInfo?.() ?? wxApi?.getSystemInfoSync?.();
    const windowWidth = Number(info?.windowWidth ?? 0);
    const windowHeight = Number(info?.windowHeight ?? 0);
    if (windowWidth > 0 && windowHeight > 0) {
      const scale = DESIGN_W / windowWidth;
      const statusBottom = Math.max(Number(info?.statusBarHeight ?? 20), 20);
      let navBottom = statusBottom;
      try {
        const menu = wxApi?.getMenuButtonBoundingClientRect?.();
        if (menu && Number.isFinite(menu.bottom) && menu.bottom > 0 && menu.bottom < windowHeight) {
          navBottom = Math.max(navBottom, Number(menu.bottom));
        }
      } catch {
        /* 胶囊区域取不到时只用状态栏高度 */
      }
      const safeAreaTop = Number(info?.safeArea?.top);
      if (Number.isFinite(safeAreaTop)) navBottom = Math.max(navBottom, safeAreaTop);
      const topPx = Math.min(windowHeight * 0.2, navBottom + 12);
      top = Math.round(topPx * scale) + 12;

      const safeAreaBottom = Number(info?.safeArea?.bottom);
      const bottomPx = Number.isFinite(safeAreaBottom) && safeAreaBottom > 0
        ? Math.max(0, windowHeight - safeAreaBottom)
        : 16;
      bottom = Math.round((bottomPx + 10) * scale) + 8;
    }
  } catch {
    /* 非微信环境使用回退值 */
  }
  cached = {
    top: Math.min(230, Math.max(160, top)),
    bottom: Math.min(130, Math.max(72, bottom)),
  };
  return cached;
}

/** 当前可视区高度（与各页面 layout 的 bgH 一致，至少 1599） */
export function layoutHeight(): number {
  return Math.max(1599, view.getVisibleSize().height);
}