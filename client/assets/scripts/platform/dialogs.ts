/**
 * 宿主弹窗端口：把 wx.showModal（可编辑输入 / 确认 / 提示）收敛成 IDialogPort，
 * 供隐藏管理入口这类需要人工输入文本的界面使用；非微信环境退回浏览器原生 prompt/confirm/alert。
 * 只有 platform 层允许直接碰 wx。
 */
import type { DialogPromptOptions, IDialogPort } from './types';

export function createDialogPort(): IDialogPort {
  const g: any = typeof globalThis !== 'undefined' ? (globalThis as any) : {};
  const hasWxModal = !!(g.wx && typeof g.wx.showModal === 'function');

  const wxModal = (opts: Record<string, unknown>): Promise<any> =>
    new Promise((resolve) => {
      try {
        g.wx.showModal(
          Object.assign({}, opts, {
            success: (res: any) => resolve(res || {}),
            fail: () => resolve(null),
          }),
        );
      } catch (e) {
        resolve(null);
      }
    });

  return {
    async alert(title: string, content: string): Promise<void> {
      if (hasWxModal) {
        await wxModal({ title, content, showCancel: false, confirmText: '知道了' });
        return;
      }
      if (typeof g.alert === 'function') g.alert(`${title}\n${content}`);
    },

    async confirm(title: string, content: string, confirmText?: string): Promise<boolean> {
      if (hasWxModal) {
        const res = await wxModal({
          title,
          content,
          showCancel: true,
          confirmText: confirmText || '确定',
          cancelText: '取消',
        });
        return !!(res && res.confirm);
      }
      if (typeof g.confirm === 'function') return !!g.confirm(`${title}\n${content}`);
      return false;
    },

    async prompt(title: string, options?: DialogPromptOptions): Promise<string | null> {
      const o = options || {};
      if (hasWxModal) {
        const res = await wxModal({
          title,
          editable: true,
          placeholderText: o.placeholder || '',
          content: o.defaultValue || '',
          confirmText: o.confirmText || '确定',
          cancelText: '取消',
        });
        if (!res || !res.confirm) return null;
        return typeof res.content === 'string' ? res.content : '';
      }
      if (typeof g.prompt === 'function') {
        const v = g.prompt(title, o.defaultValue || '');
        return v === null || v === undefined ? null : String(v);
      }
      return null;
    },
  };
}
