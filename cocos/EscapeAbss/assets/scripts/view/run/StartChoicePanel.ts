/**
 * T19 视觉优化：第 0 节点「起始状态」全屏选择面板。
 * 纯代码绘制（Graphics + Label），不依赖外部贴图；由 RunView 在 startOpen 时挂载。
 * 文案与数值仍来自 domain/run/startState.ts，本文件只负责展示与回调。
 *
 * 坐标约定：Cocos 节点默认锚点 (0.5,0.5)；左对齐文本统一把 anchorX 设为 0，
 * 此时 x 即文本左边缘，避免“按左缘计算却被当成中心”导致文字飞出卡片。
 * 视觉基准：t19_ui/start-state.html（390 宽），整体 ×720/390 换算。
 */
import { Color, Graphics, Label, Layers, Node, UIOpacity, UITransform } from 'cc';
import type { StartState, StartStateId } from '../../domain/run/startState';

const W = 720;

const C = {
  text: new Color(238, 244, 252, 255),
  sub: new Color(167, 182, 210, 255),
  eyebrow: new Color(143, 163, 200, 255),
  line: new Color(150, 180, 235, 130),
  cardFill: new Color(27, 37, 59, 232),
  cardBorder: new Color(132, 160, 214, 40),
  radio: new Color(150, 172, 214, 110),
  refreshFill: new Color(33, 47, 77, 235),
  refreshBorder: new Color(140, 170, 224, 74),
  refreshText: new Color(211, 222, 244, 255),
  chipBlueText: new Color(159, 192, 255, 255),
  ctaDisabledFill: new Color(30, 38, 52, 255),
  ctaDisabledBorder: new Color(140, 160, 200, 28),
  ctaDisabledText: new Color(105, 119, 143, 255),
  ctaFill: new Color(58, 104, 214, 255),
  ctaBorder: new Color(170, 205, 255, 150),
  warn: new Color(245, 205, 120, 255),
};

interface Theme {
  main: Color;
  selectedFill: Color;
  softFill: Color;
  softBorder: Color;
  chipFill: Color;
  chipBorder: Color;
  chipText: Color;
  tag: string;
}

const THEMES: Record<StartStateId, Theme> = {
  offense: {
    tag: '输出',
    main: new Color(255, 158, 96, 255),
    selectedFill: new Color(58, 38, 34, 235),
    softFill: new Color(255, 138, 76, 50),
    softBorder: new Color(255, 158, 96, 70),
    chipFill: new Color(255, 138, 76, 33),
    chipBorder: new Color(255, 138, 76, 72),
    chipText: new Color(255, 179, 138, 255),
  },
  tough: {
    tag: '生存',
    main: new Color(143, 230, 204, 255),
    selectedFill: new Color(30, 52, 48, 235),
    softFill: new Color(86, 206, 170, 46),
    softBorder: new Color(143, 230, 204, 66),
    chipFill: new Color(86, 206, 170, 28),
    chipBorder: new Color(86, 206, 170, 66),
    chipText: new Color(143, 230, 204, 255),
  },
  prepared: {
    tag: '能量',
    main: new Color(255, 221, 146, 255),
    selectedFill: new Color(54, 48, 32, 235),
    softFill: new Color(255, 206, 96, 44),
    softBorder: new Color(255, 221, 146, 64),
    chipFill: new Color(255, 206, 96, 28),
    chipBorder: new Color(255, 206, 96, 66),
    chipText: new Color(255, 221, 146, 255),
  },
  vanguard: {
    tag: '输出',
    main: new Color(255, 107, 107, 255),
    selectedFill: new Color(58, 32, 34, 235),
    softFill: new Color(255, 90, 90, 50),
    softBorder: new Color(255, 107, 107, 70),
    chipFill: new Color(255, 90, 90, 33),
    chipBorder: new Color(255, 90, 90, 72),
    chipText: new Color(255, 150, 150, 255),
  },
  insight: {
    tag: '控制',
    main: new Color(122, 162, 255, 255),
    selectedFill: new Color(30, 38, 60, 235),
    softFill: new Color(96, 140, 255, 48),
    softBorder: new Color(122, 162, 255, 70),
    chipFill: new Color(96, 140, 255, 30),
    chipBorder: new Color(96, 140, 255, 70),
    chipText: new Color(160, 190, 255, 255),
  },
  recup: {
    tag: '生存',
    main: new Color(168, 224, 142, 255),
    selectedFill: new Color(36, 50, 32, 235),
    softFill: new Color(150, 214, 120, 46),
    softBorder: new Color(168, 224, 142, 66),
    chipFill: new Color(150, 214, 120, 28),
    chipBorder: new Color(150, 214, 120, 66),
    chipText: new Color(186, 232, 160, 255),
  },
  focus: {
    tag: '能量',
    main: new Color(148, 222, 255, 255),
    selectedFill: new Color(28, 46, 54, 235),
    softFill: new Color(110, 200, 245, 46),
    softBorder: new Color(148, 222, 255, 66),
    chipFill: new Color(110, 200, 245, 28),
    chipBorder: new Color(110, 200, 245, 66),
    chipText: new Color(168, 228, 255, 255),
  },
  veteran: {
    tag: '成长',
    main: new Color(207, 146, 255, 255),
    selectedFill: new Color(46, 32, 58, 235),
    softFill: new Color(190, 120, 250, 46),
    softBorder: new Color(207, 146, 255, 66),
    chipFill: new Color(190, 120, 250, 28),
    chipBorder: new Color(190, 120, 250, 66),
    chipText: new Color(219, 170, 255, 255),
  },
  harvest: {
    tag: '经济',
    main: new Color(230, 194, 122, 255),
    selectedFill: new Color(52, 44, 28, 235),
    softFill: new Color(226, 189, 110, 46),
    softBorder: new Color(230, 194, 122, 66),
    chipFill: new Color(226, 189, 110, 28),
    chipBorder: new Color(226, 189, 110, 66),
    chipText: new Color(238, 208, 146, 255),
  },
};

export interface StartChoiceData {
  options: StartState[];
  selectedId: StartStateId | null;
  /** 非空时说明区显示琥珀色提示（如未选择警告） */
  notice: string;
  refreshRemaining: number;
  canRefresh: boolean;
}

export interface StartChoiceActions {
  onSelect: (id: StartStateId) => void;
  onRefresh: () => void;
  onConfirm: () => void;
}

type HAlign = Label['horizontalAlign'];
type VAlign = Label['verticalAlign'];

function node(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
  const n = new Node(name);
  n.layer = Layers.Enum.UI_2D;
  parent.addChild(n);
  n.addComponent(UITransform).setContentSize(w, h);
  n.setPosition(x, y);
  return n;
}

function panel(parent: Node, name: string, x: number, y: number, w: number, h: number) {
  const n = node(parent, name, x, y, w, h);
  return { n, g: n.addComponent(Graphics) };
}

function label(
  parent: Node,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  color: Color,
  align: HAlign = Label.HorizontalAlign.LEFT,
  anchorX = 0.5,
  anchorY = 0.5,
): Label {
  const n = node(parent, name, x, y, w, h);
  n.getComponent(UITransform)!.setAnchorPoint(anchorX, anchorY);
  const l = n.addComponent(Label);
  l.fontSize = size;
  l.lineHeight = Math.round(size * 1.5);
  l.color = color;
  l.horizontalAlign = align;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = true;
  return l;
}

/** 画圆角矩形：内置 roundRect，路径只构建一次，fill + stroke 同一干净路径 */
function fillRound(
  g: Graphics,
  w: number,
  h: number,
  r: number,
  fill: Color | null,
  border: Color | null,
  lineWidth = 2,
): void {
  g.clear();
  const rr = Math.min(r, w / 2, h / 2);
  g.roundRect(-w / 2, -h / 2, w, h, rr);
  if (fill) {
    g.fillColor = fill;
    g.fill();
  }
  if (border) {
    g.lineWidth = lineWidth;
    g.strokeColor = border;
    g.stroke();
  }
}

/** 柔和光斑：独立节点、单色实心圆，避免多层路径叠加出硬边/穿插线 */
function glowBlob(parent: Node, name: string, x: number, y: number, r: number, color: Color): void {
  const { n, g } = panel(parent, name, x, y, r * 2, r * 2);
  g.fillColor = color;
  g.circle(0, 0, r);
  g.fill();
  n.getComponent(UITransform)!.setContentSize(r * 2, r * 2);
}

/** 线性主题图标（剑 / 盾 / 闪电），绘制在约 ±13 的画布内，由节点缩放 */
function drawIcon(g: Graphics, id: StartStateId, color: Color): void {
  g.clear();
  g.strokeColor = color;
  g.fillColor = color;
  g.lineWidth = 1.9;
  g.lineCap = Graphics.LineCap.ROUND;
  g.lineJoin = Graphics.LineJoin.ROUND;
  if (id === 'offense') {
    // 剑刃（描边）
    g.moveTo(2.5, 12);
    g.lineTo(5.5, 3);
    g.lineTo(3.4, -3.5);
    g.lineTo(-3.4, -3.5);
    g.lineTo(-5.5, 3);
    g.close();
    g.stroke();
    // 护手与剑柄
    g.moveTo(-7.5, -5);
    g.lineTo(7.5, -5);
    g.stroke();
    g.moveTo(0, -5);
    g.lineTo(0, -10);
    g.stroke();
    g.circle(0, -11.2, 1.4);
    g.fill();
  } else if (id === 'tough') {
    g.moveTo(0, 11.5);
    g.lineTo(9, 7.5);
    g.lineTo(9, -0.5);
    g.lineTo(0, -11);
    g.lineTo(-9, -0.5);
    g.lineTo(-9, 7.5);
    g.close();
    g.stroke();
    g.moveTo(-4.4, 0.4);
    g.lineTo(-1.3, 3.4);
    g.lineTo(4.8, -3.4);
    g.stroke();
  } else if (id === 'vanguard') {
    // 双斜斩：爆发意象
    g.moveTo(-6.5, 7.5);
    g.lineTo(1.5, -8);
    g.stroke();
    g.moveTo(-0.5, 8);
    g.lineTo(7.5, -7.5);
    g.stroke();
    g.moveTo(-7.5, -6);
    g.lineTo(-3.5, -6);
    g.stroke();
  } else if (id === 'insight') {
    // 眼：外圈 + 瞳点
    g.circle(0, 0, 8.6);
    g.stroke();
    g.circle(0, 0, 3.2);
    g.fill();
  } else if (id === 'recup') {
    // 回复十字
    g.moveTo(0, 8.5);
    g.lineTo(0, -8.5);
    g.stroke();
    g.moveTo(-8.5, 0);
    g.lineTo(8.5, 0);
    g.stroke();
  } else if (id === 'focus') {
    // 圆环 + 减号：费用减免
    g.circle(0, 0, 8.6);
    g.stroke();
    g.moveTo(-4.6, 0);
    g.lineTo(4.6, 0);
    g.stroke();
  } else if (id === 'veteran') {
    // 上升折线：成长
    g.moveTo(-7.5, 6.5);
    g.lineTo(-1.5, -0.5);
    g.lineTo(2.5, 3);
    g.lineTo(7.5, -6.5);
    g.stroke();
    g.moveTo(3.5, -6.5);
    g.lineTo(7.5, -6.5);
    g.lineTo(7.5, -2.5);
    g.stroke();
  } else if (id === 'harvest') {
    // 金币：圆环 + 内横线
    g.circle(0, 0, 8.6);
    g.stroke();
    g.moveTo(-4.2, -2.6);
    g.lineTo(4.2, -2.6);
    g.stroke();
    g.moveTo(-4.2, 2.6);
    g.lineTo(4.2, 2.6);
    g.stroke();
  } else {
    g.moveTo(2.5, 12);
    g.lineTo(-7, 1);
    g.lineTo(-1, 1);
    g.lineTo(-2.5, -12);
    g.lineTo(7, -0.5);
    g.lineTo(1, -0.5);
    g.close();
    g.fill();
  }
}

function drawCheck(g: Graphics, color: Color): void {
  g.clear();
  g.strokeColor = color;
  g.lineWidth = 3.6;
  g.lineCap = Graphics.LineCap.ROUND;
  g.lineJoin = Graphics.LineJoin.ROUND;
  g.moveTo(-6, 0.5);
  g.lineTo(-1.8, 4.6);
  g.lineTo(6.4, -4.2);
  g.stroke();
}

function drawRefreshGlyph(g: Graphics, color: Color): void {
  g.clear();
  g.strokeColor = color;
  g.fillColor = color;
  g.lineWidth = 2.2;
  g.lineCap = Graphics.LineCap.ROUND;
  const start = -0.4;
  const end = Math.PI * 1.45;
  g.arc(0, 0, 8.6, start, end, false);
  g.stroke();
  const ax = 8.6 * Math.cos(end);
  const ay = 8.6 * Math.sin(end);
  g.moveTo(ax, ay);
  g.lineTo(ax - 5.4, ay - 0.4);
  g.lineTo(ax - 1.4, ay + 4.4);
  g.close();
  g.fill();
}

/** 文案按效果图在首个逗号处手动断两行（仅展示层，不改数据真源） */
function twoLine(desc: string): string {
  return desc.replace('，', '，\n');
}

/**
 * 挂载起始选择页；返回根节点（调用方负责销毁）。
 * 顶部信息自上而下排布，底部操作按钮沉底，中间为弹性留白。
 */
export function renderStartChoice(
  parent: Node,
  bgH: number,
  data: StartChoiceData,
  actions: StartChoiceActions,
): Node {
  const root = node(parent, 'StartChoiceRoot', 0, 0, W, bgH);

  // 背景：纵向深色 + 顶部冷光 + 底部两团微弱环境光（多层单色圆）
  const bg = panel(root, 'Bg', 0, 0, W, bgH);
  bg.g.fillColor = new Color(7, 11, 19, 255);
  bg.g.rect(-W / 2, -bgH / 2, W, bgH);
  bg.g.fill();
  const topY = bgH / 2;
  glowBlob(root, 'GlowTop1', 0, topY - 70, 380, new Color(74, 110, 178, 30));
  glowBlob(root, 'GlowTop2', 0, topY - 40, 250, new Color(96, 134, 206, 26));
  glowBlob(root, 'GlowWarm', W / 2 - 40, -bgH / 2 + 120, 300, new Color(255, 138, 76, 16));
  glowBlob(root, 'GlowBlue', -W / 2 + 30, -bgH / 2 + 90, 320, new Color(84, 140, 255, 18));

  // ---------- 顶部信息（距顶累加） ----------
  const topInset = Math.max(150, bgH * 0.095);
  let cursor = topInset;

  const EYEBROW_H = 28;
  const eyebrow = label(
    root, 'Eyebrow', 0, topY - cursor - EYEBROW_H / 2, 620, EYEBROW_H,
    21, C.eyebrow, Label.HorizontalAlign.CENTER,
  );
  eyebrow.string = '第 0 节点 · 共 13 节点';
  cursor += EYEBROW_H + 20;

  const TITLE_H = 62;
  const titleY = topY - cursor - TITLE_H / 2;
  const title = label(root, 'Title', 0, titleY, 420, TITLE_H, 52, C.text, Label.HorizontalAlign.CENTER);
  title.isBold = true;
  title.string = '起始状态';
  const titleHalfW = 132;
  for (const sx of [-1, 1]) {
    const ln = panel(root, `TitleLine${sx}`, sx * (titleHalfW + 52), titleY, 84, 2);
    ln.g.fillColor = C.line;
    ln.g.rect(-42, -1, 84, 2);
    ln.g.fill();
  }
  cursor += TITLE_H + 22;

  const DESC_H = 80;
  const descText = data.notice
    || (data.refreshRemaining > 0
      ? '九态随机展示 3 种、三选一，全局生效至本局结束。可看广告刷新 1 次，从余下 6 态重抽，原选择保留。'
      : '九态随机展示 3 种、三选一，全局生效至本局结束。本局刷新已用，原选择保留。');
  const desc = label(
    root, 'Desc', 0, topY - cursor - DESC_H / 2, 600, DESC_H,
    23, data.notice ? C.warn : C.sub, Label.HorizontalAlign.CENTER,
  );
  desc.string = descText;
  desc.lineHeight = 38;
  cursor += DESC_H + 30;

  // ---------- 状态卡 ----------
  const CARD_W = 640;
  const CARD_H = 182;
  const CARD_GAP = 24;
  const cardTop = topY - cursor;

  data.options.forEach((state, i) => {
    const theme = THEMES[state.id];
    const selected = data.selectedId === state.id;
    const cy = cardTop - CARD_H / 2 - i * (CARD_H + CARD_GAP);
    const card = panel(root, `StateCard_${state.id}`, 0, cy, CARD_W, CARD_H);
    fillRound(
      card.g, CARD_W, CARD_H, 28,
      selected ? theme.selectedFill : C.cardFill,
      selected ? theme.main : C.cardBorder,
      selected ? 2.8 : 1.6,
    );
    if (!selected && data.selectedId) {
      card.n.addComponent(UIOpacity).opacity = 158;
    }
    card.n.on(Node.EventType.TOUCH_END, () => actions.onSelect(state.id));

    const cardLeft = -CARD_W / 2;
    const padX = 28;

    // 徽章
    const BADGE = 86;
    const badgeCx = cardLeft + padX + BADGE / 2;
    const badge = panel(card.n, 'Badge', badgeCx, 0, BADGE, BADGE);
    fillRound(badge.g, BADGE, BADGE, 24, theme.softFill, theme.softBorder, 1.6);
    const icon = panel(badge.n, 'Icon', 0, 0, 46, 46);
    icon.n.setScale(1.55, 1.55, 1);
    drawIcon(icon.g, state.id, theme.main);

    // 文本列
    const txtLeft = cardLeft + padX + BADGE + 24;
    const radioCx = CARD_W / 2 - padX - 21;
    const txtW = radioCx - 24 - txtLeft;

    // 名称（左锚点，与标签同一行）
    const NAME_H = 40;
    const nameY = 38;
    const nameL = label(
      card.n, 'Name', txtLeft, nameY, 200, NAME_H, 30, C.text,
      Label.HorizontalAlign.LEFT, 0, 0.5,
    );
    nameL.isBold = true;
    nameL.string = state.name;
    const nameW = state.name.length * 31;

    // 归类 chip
    const TAG_W = 66;
    const TAG_H = 38;
    const tagCx = txtLeft + nameW + 16 + TAG_W / 2;
    const tag = panel(card.n, 'Tag', tagCx, nameY, TAG_W, TAG_H);
    fillRound(tag.g, TAG_W, TAG_H, 19, theme.chipFill, theme.chipBorder, 1.4);
    const tagL = label(
      tag.n, 'Text', 0, 0, TAG_W - 8, TAG_H, 19, theme.chipText,
      Label.HorizontalAlign.CENTER,
    );
    tagL.string = theme.tag;

    // 描述（左上锚点，自动/手动两行）
    const sub = label(
      card.n, 'Sub', txtLeft, 14, txtW, 72, 22, C.sub,
      Label.HorizontalAlign.LEFT, 0, 1,
    );
    sub.verticalAlign = Label.VerticalAlign.TOP;
    sub.lineHeight = 34;
    sub.string = twoLine(state.desc);

    // 右侧单选
    const RADIO = 42;
    const radio = panel(card.n, 'Radio', radioCx, 6, RADIO, RADIO);
    if (selected) {
      fillRound(radio.g, RADIO, RADIO, RADIO / 2, theme.main, null);
      const check = panel(radio.n, 'Check', 0, 0, 26, 26);
      drawCheck(check.g, new Color(255, 255, 255, 255));
    } else {
      radio.g.clear();
      radio.g.circle(0, 0, 18);
      radio.g.lineWidth = 2.2;
      radio.g.strokeColor = C.radio;
      radio.g.stroke();
    }
  });

  // ---------- 底部操作区（沉底） ----------
  const bottomInset = Math.max(56, bgH * 0.05);
  const CTA_H = 96;
  const REFRESH_H = 88;
  const BTN_W = CARD_W;
  const GAP = 22;

  const ctaCy = -bgH / 2 + bottomInset + CTA_H / 2;
  const refreshCy = ctaCy + CTA_H / 2 + GAP + REFRESH_H / 2;

  // 广告刷新
  const canRefresh = data.canRefresh && data.refreshRemaining > 0;
  const refresh = panel(root, 'RefreshBtn', 0, refreshCy, BTN_W, REFRESH_H);
  fillRound(refresh.g, BTN_W, REFRESH_H, 26, C.refreshFill, C.refreshBorder, 1.8);
  if (canRefresh) {
    refresh.n.on(Node.EventType.TOUCH_END, () => actions.onRefresh());
  } else {
    refresh.n.addComponent(UIOpacity).opacity = 120;
  }

  // 内容整体居中：图标 + 文案 + 次数胶囊
  const countW = 96;
  const iconW = 30;
  const textW = 150;
  const gap1 = 16;
  const gap2 = 14;
  const groupW = iconW + gap1 + textW + gap2 + countW;
  let gx = -groupW / 2;
  const glyphCx = gx + iconW / 2;
  const glyph = panel(refresh.n, 'Glyph', glyphCx, 0, 26, 26);
  drawRefreshGlyph(glyph.g, C.chipBlueText);
  gx += iconW + gap1;
  const rl = label(
    refresh.n, 'Text', gx, 0, textW, 40, 26, C.refreshText,
    Label.HorizontalAlign.CENTER, 0, 0.5,
  );
  rl.isBold = true;
  rl.string = '看广告刷新';
  gx += textW + gap2;
  const countCx = gx + countW / 2;
  const count = panel(refresh.n, 'Count', countCx, 0, countW, 38);
  fillRound(count.g, countW, 38, 19, new Color(120, 160, 255, 34), new Color(140, 175, 255, 66), 1.4);
  const cl = label(
    count.n, 'Text', 0, 0, countW - 10, 30, 19, C.chipBlueText,
    Label.HorizontalAlign.CENTER,
  );
  cl.string = `${data.refreshRemaining}/1 次`;

  // 主确认 CTA
  const selected = !!data.selectedId;
  const cta = panel(root, 'ConfirmBtn', 0, ctaCy, BTN_W, CTA_H);
  if (selected) {
    fillRound(cta.g, BTN_W, CTA_H, 28, C.ctaFill, C.ctaBorder, 2);
    const hi = panel(cta.n, 'Highlight', 0, CTA_H / 2 - 6, BTN_W - 56, 3);
    hi.g.fillColor = new Color(255, 255, 255, 60);
    hi.g.rect(-(BTN_W - 56) / 2, -1.5, BTN_W - 56, 3);
    hi.g.fill();
  } else {
    fillRound(cta.g, BTN_W, CTA_H, 28, C.ctaDisabledFill, C.ctaDisabledBorder, 1.6);
  }
  // 禁用样式下仍响应点击，由逻辑层给出“请先选择”提示
  cta.n.on(Node.EventType.TOUCH_END, () => actions.onConfirm());
  const ctaText = selected
    ? `确认选择：${data.options.find((s) => s.id === data.selectedId)?.name ?? ''}`
    : '请先选择一种起始状态';
  const ctaL = label(
    cta.n, 'Text', 0, 0, BTN_W - 80, 46, 30,
    selected ? new Color(255, 255, 255, 255) : C.ctaDisabledText,
    Label.HorizontalAlign.CENTER,
  );
  ctaL.isBold = true;
  ctaL.string = ctaText;

  return root;
}
