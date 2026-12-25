/**
 * T06：游戏内协议查看器。
 * 协议正文较长且工程未引入 ScrollView，这里按段落分页（与新手引导同一套稳定的纯代码 UI），
 * 避免长文本在不同机型上被裁切或需要滚动列表的额外踩坑。
 */
import { Color, Graphics, Label, Layers, Node, UITransform, view } from 'cc';
import { LEGAL_DOCS } from './legalTexts';

const W = 720;
/** 每页正文字符上限（保守值，配合 SHRINK 兜底，保证不溢出卡片） */
const MAX_CHARS_PER_PAGE = 560;

/** 按段落贪心分页；单段超长时硬切，保证不丢字。 */
export function paginateText(text: string, maxChars: number = MAX_CHARS_PER_PAGE): string[] {
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const pages: string[] = [];
  let cur = '';
  const pushCur = () => {
    if (cur.trim()) pages.push(cur.trim());
    cur = '';
  };
  for (const p of paras) {
    if (p.length > maxChars) {
      pushCur();
      for (let i = 0; i < p.length; i += maxChars) pages.push(p.slice(i, i + maxChars));
      continue;
    }
    if (cur && (cur.length + 2 + p.length) > maxChars) {
      pushCur();
    }
    cur = cur ? `${cur}\n\n${p}` : p;
  }
  pushCur();
  return pages.length ? pages : [''];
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

export interface LegalViewerHandle {
  close: () => void;
}

export interface OpenLegalOptions {
  onClose?: () => void;
}

/** 打开一份协议（docKey: user / privacy / minor）。返回关闭句柄。 */
export function openLegal(parent: Node, docKey: string, opts: OpenLegalOptions = {}): LegalViewerHandle {
  const doc = LEGAL_DOCS[docKey] ?? LEGAL_DOCS.user;
  const pages = paginateText(doc.body);
  const bgH = Math.max(1599, view.getVisibleSize().height);
  const cardH = Math.min(1280, bgH - 140);

  const root = makePanel(parent, 'LegalCover', 0, 0, W, bgH, new Color(6, 9, 14, 255));
  const card = makePanel(root, 'LegalCard', 0, 0, 660, cardH, new Color(24, 32, 46, 255));

  const title = makeLabel(card, 'LegalTitle', 0, cardH / 2 - 58, 600, 46, 30, new Color(245, 205, 120, 255));
  title.horizontalAlign = Label.HorizontalAlign.CENTER;
  title.verticalAlign = Label.VerticalAlign.CENTER;
  title.string = doc.title;

  const bodyH = cardH - 300;
  const body = makeLabel(card, 'LegalBody', 0, 30, 600, bodyH, 21, new Color(206, 216, 230, 255));

  const pageInd = makeLabel(card, 'LegalPage', 0, -cardH / 2 + 116, 300, 30, 17, new Color(150, 164, 184, 255));
  pageInd.horizontalAlign = Label.HorizontalAlign.CENTER;
  pageInd.verticalAlign = Label.VerticalAlign.CENTER;

  const prev = makePanel(card, 'LegalPrev', -220, -cardH / 2 + 54, 170, 56, new Color(52, 60, 76, 255));
  const prevL = makeLabel(prev, 'Text', 0, 0, 160, 48, 19, new Color(214, 222, 234, 255));
  prevL.horizontalAlign = Label.HorizontalAlign.CENTER;
  prevL.verticalAlign = Label.VerticalAlign.CENTER;
  prevL.string = '上一页';

  const next = makePanel(card, 'LegalNext', 0, -cardH / 2 + 54, 170, 56, new Color(62, 108, 152, 255));
  const nextL = makeLabel(next, 'Text', 0, 0, 160, 48, 19, new Color(232, 242, 255, 255));
  nextL.horizontalAlign = Label.HorizontalAlign.CENTER;
  nextL.verticalAlign = Label.VerticalAlign.CENTER;
  nextL.string = '下一页';

  const closeBtn = makePanel(card, 'LegalClose', 220, -cardH / 2 + 54, 170, 56, new Color(74, 82, 98, 255));
  const closeL = makeLabel(closeBtn, 'Text', 0, 0, 160, 48, 19, new Color(232, 238, 248, 255));
  closeL.horizontalAlign = Label.HorizontalAlign.CENTER;
  closeL.verticalAlign = Label.VerticalAlign.CENTER;
  closeL.string = '关闭';

  let index = 0;
  let destroyed = false;

  const render = () => {
    if (destroyed) return;
    body.string = pages[index];
    pageInd.string = `${index + 1} / ${pages.length}`;
    const atFirst = index === 0;
    const atLast = index === pages.length - 1;
    prevL.string = atFirst ? '已是首页' : '上一页';
    nextL.string = atLast ? '已是末页' : '下一页';
    // 翻页时重绘按钮底色（Graphics 改 fillColor 不会自动重绘，需 clear 后重新 fill）
    const pg = prev.getComponent(Graphics)!;
    pg.clear();
    pg.fillColor = atFirst ? new Color(40, 46, 58, 255) : new Color(52, 60, 76, 255);
    pg.rect(-85, -28, 170, 56);
    pg.fill();
    const ng = next.getComponent(Graphics)!;
    ng.clear();
    ng.fillColor = atLast ? new Color(40, 46, 58, 255) : new Color(62, 108, 152, 255);
    ng.rect(-85, -28, 170, 56);
    ng.fill();
  };

  prev.on(Node.EventType.TOUCH_END, () => {
    if (index > 0) {
      index -= 1;
      render();
    }
  });
  next.on(Node.EventType.TOUCH_END, () => {
    if (index < pages.length - 1) {
      index += 1;
      render();
    }
  });

  const close = () => {
    if (destroyed) return;
    destroyed = true;
    root.destroy();
    opts.onClose?.();
  };
  closeBtn.on(Node.EventType.TOUCH_END, close);

  render();
  return { close };
}
