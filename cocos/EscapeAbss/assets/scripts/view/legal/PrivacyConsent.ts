/**
 * T06：首次启动隐私/协议同意弹窗。
 * - 同意标记按协议版本存本地（wx 同步存储，编辑器回退 localStorage）；
 * - 未同意前不初始化云开发/配置加载（由 GameEntry 控制启动时机）；
 * - 弹窗内可打开三份协议全文；拒绝时二次确认，仍拒绝则退出小游戏。
 */
import { Color, Graphics, Label, Layers, Node, UITransform, view } from 'cc';
import { openLegal } from './LegalViewer';

const STORAGE_KEY = 'abss_privacy_consent_v1';
const CONSENT_VERSION = '1.3';

export interface ConsentOptions {
  /** 同意并启用云存档/排行榜等完整能力 */
  onAgree?: () => void;
  /** 拒绝但选择仅本地游玩：不联网、不上传，进度仅存本机 */
  onLocal?: () => void;
  /** 选择退出小游戏 */
  onExit?: () => void;
}

function storage(): { get(k: string): string | null; set(k: string, v: string): void } | null {
  try {
    const wxApi = (globalThis as any).wx;
    if (wxApi?.getStorageSync && wxApi?.setStorageSync) {
      return {
        get: (k) => {
          const v = wxApi.getStorageSync(k);
          return v === '' || v === undefined || v === null ? null : String(v);
        },
        set: (k, v) => wxApi.setStorageSync(k, v),
      };
    }
    if (typeof localStorage !== 'undefined') {
      return {
        get: (k) => localStorage.getItem(k),
        set: (k, v) => localStorage.setItem(k, v),
      };
    }
  } catch {
    /* 存储不可用时按未同意处理 */
  }
  return null;
}

/** 是否已同意当前版本协议。 */
export function hasConsent(): boolean {
  const s = storage();
  if (!s) return false;
  try {
    const raw = s.get(STORAGE_KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    return obj?.agreed === true && obj?.version === CONSENT_VERSION;
  } catch {
    return false;
  }
}

function saveConsent(): void {
  const s = storage();
  if (!s) return;
  try {
    s.set(STORAGE_KEY, JSON.stringify({ agreed: true, version: CONSENT_VERSION, ts: Date.now() }));
  } catch {
    /* 忽略写入失败 */
  }
}

function makeNode(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
  const n = new Node(name);
  n.layer = Layers.Enum.UI_2D;
  parent.addChild(n);
  n.addComponent(UITransform).setContentSize(w, h);
  n.setPosition(x, y);
  return n;
}

function makePanel(parent: Node, name: string, x: number, y: number, w: number, h: number, fill: Color): Node {
  const n = makeNode(parent, name, x, y, w, h);
  const g = n.addComponent(Graphics);
  g.fillColor = fill;
  g.rect(-w / 2, -h / 2, w, h);
  g.fill();
  return n;
}

function makeLabel(
  parent: Node,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  color: Color = new Color(226, 232, 242, 255),
): Label {
  const n = makeNode(parent, name, x, y, w, h);
  const l = n.addComponent(Label);
  l.fontSize = size;
  l.lineHeight = size + 7;
  l.color = color;
  l.horizontalAlign = Label.HorizontalAlign.LEFT;
  l.verticalAlign = Label.VerticalAlign.TOP;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = true;
  return l;
}

function openDoc(parent: Node, key: string): void {
  openLegal(parent, key);
}

function exitGame(): void {
  try {
    const wxApi = (globalThis as any).wx;
    if (wxApi?.exitMiniProgram) {
      wxApi.exitMiniProgram({ fail: () => undefined });
    }
  } catch {
    /* 编辑器无退出 API */
  }
}

/** 弹出首次同意框。同意/拒绝后分别回调；拒绝且选择退出时调用 onReject。 */
export function showConsent(parent: Node, opts: ConsentOptions = {}): void {
  const bgH = Math.max(1599, view.getVisibleSize().height);
  const root = makePanel(parent, 'PrivacyCover', 0, 0, 720, bgH, new Color(6, 9, 14, 255));
  const cardH = 780;
  let card: Node | null = null;
  let destroyed = false;

  const close = () => {
    if (destroyed) return;
    destroyed = true;
    root.destroy();
  };

  const renderMain = () => {
    card?.destroy();
    card = makePanel(root, 'PrivacyCard', 0, 0, 640, cardH, new Color(24, 32, 46, 255));

    const title = makeLabel(card, 'Title', 0, cardH / 2 - 64, 560, 44, 28, new Color(245, 205, 120, 255));
    title.horizontalAlign = Label.HorizontalAlign.CENTER;
    title.verticalAlign = Label.VerticalAlign.CENTER;
    title.string = '用户协议与隐私政策';

    const summary = makeLabel(card, 'Summary', 0, cardH / 2 - 150, 560, 150, 20, new Color(200, 210, 226, 255));
    summary.string =
      '欢迎来到《逃出深渊》。在使用前，请你阅读并同意我们的《用户协议》《隐私政策》与《未成年人保护说明》。\n\n' +
      '我们仅使用微信 openid 关联你的云端存档与排行榜，不获取昵称、头像、手机号与位置等信息；存档与成绩存储于境内云开发环境。';

    const links: Array<{ key: string; text: string }> = [
      { key: 'user', text: '《用户协议》' },
      { key: 'privacy', text: '《隐私政策》' },
      { key: 'minor', text: '《未成年人保护说明》' },
    ];
    links.forEach((item, i) => {
      const y = 60 - i * 62;
      const btn = makePanel(card!, `Link_${item.key}`, 0, y, 420, 48, new Color(38, 50, 70, 255));
      const l = makeLabel(btn, 'Text', 0, 0, 400, 42, 19, new Color(150, 200, 245, 255));
      l.horizontalAlign = Label.HorizontalAlign.CENTER;
      l.verticalAlign = Label.VerticalAlign.CENTER;
      l.string = item.text;
      btn.on(Node.EventType.TOUCH_END, () => openDoc(root, item.key));
    });

    const agree = makePanel(card, 'Agree', 0, -cardH / 2 + 132, 480, 64, new Color(74, 120, 96, 255));
    const al = makeLabel(agree, 'Text', 0, 0, 460, 56, 22, new Color(232, 250, 240, 255));
    al.horizontalAlign = Label.HorizontalAlign.CENTER;
    al.verticalAlign = Label.VerticalAlign.CENTER;
    al.string = '同意并继续';
    agree.on(Node.EventType.TOUCH_END, () => {
      saveConsent();
      close();
      opts.onAgree?.();
    });

    const reject = makePanel(card, 'Reject', 0, -cardH / 2 + 66, 480, 48, new Color(58, 64, 76, 255));
    const rl = makeLabel(reject, 'Text', 0, 0, 460, 42, 18, new Color(190, 198, 210, 255));
    rl.horizontalAlign = Label.HorizontalAlign.CENTER;
    rl.verticalAlign = Label.VerticalAlign.CENTER;
    rl.string = '暂不同意';
    reject.on(Node.EventType.TOUCH_END, () => renderConfirm());
  };

  const renderConfirm = () => {
    card?.destroy();
    card = makePanel(root, 'RejectCard', 0, 0, 600, 600, new Color(24, 32, 46, 255));

    const title = makeLabel(card, 'Title', 0, 236, 520, 44, 26, new Color(245, 205, 120, 255));
    title.horizontalAlign = Label.HorizontalAlign.CENTER;
    title.string = '可选择仅本地游玩';

    const body = makeLabel(card, 'Body', 0, 118, 520, 170, 20, new Color(200, 210, 226, 255));
    body.string =
      '不同意《用户协议》与《隐私政策》时，你仍可在本机完整游玩，但：\n\n' +
      '· 不初始化云开发，云端存档、换机恢复、排行榜与远程配置不可用；\n' +
      '· 游戏进度与解锁记录仅保存在当前设备，卸载或清除缓存后会丢失；\n' +
      '· 不进行任何联网数据上报。\n\n' +
      '如需云端功能，可返回阅读并同意协议；下次启动仍会提示。';

    const local = makePanel(card, 'LocalPlay', 0, -128, 480, 62, new Color(74, 120, 96, 255));
    const ll = makeLabel(local, 'Text', 0, 0, 460, 54, 22, new Color(232, 250, 240, 255));
    ll.horizontalAlign = Label.HorizontalAlign.CENTER;
    ll.verticalAlign = Label.VerticalAlign.CENTER;
    ll.string = '仅本地游玩';
    local.on(Node.EventType.TOUCH_END, () => {
      close();
      opts.onLocal?.();
    });

    const back = makePanel(card, 'Back', -115, -214, 210, 52, new Color(52, 84, 112, 255));
    const bl = makeLabel(back, 'Text', 0, 0, 200, 46, 18, new Color(214, 232, 250, 255));
    bl.horizontalAlign = Label.HorizontalAlign.CENTER;
    bl.verticalAlign = Label.VerticalAlign.CENTER;
    bl.string = '返回阅读';
    back.on(Node.EventType.TOUCH_END, () => renderMain());

    const quit = makePanel(card, 'Quit', 115, -214, 210, 52, new Color(70, 76, 88, 255));
    const ql = makeLabel(quit, 'Text', 0, 0, 200, 46, 18, new Color(220, 226, 236, 255));
    ql.horizontalAlign = Label.HorizontalAlign.CENTER;
    ql.verticalAlign = Label.VerticalAlign.CENTER;
    ql.string = '退出游戏';
    quit.on(Node.EventType.TOUCH_END, () => {
      close();
      exitGame();
      opts.onExit?.();
    });
  };

  renderMain();
}
