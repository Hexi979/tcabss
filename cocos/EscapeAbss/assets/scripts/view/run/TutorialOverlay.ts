/**
 * T19 新手引导层：9 步卡片，上一步 / 下一步 / 跳过，支持「不再提示」勾选。
 * 只在未关闭提示时由 RunView 自动打开；完成引导后可在难度页手动再次打开。
 */
import { Color, Graphics, Label, Layers, Node, UITransform, view } from 'cc';
import { TUTORIAL_STEPS, type TutorialStep } from '../../domain/run/tutorial';

const W = 720;

// 卡片尺寸与纵向节奏（720 设计宽）
const CARD_W = 628;
const PAD_X = 43;
const INNER_W = CARD_W - PAD_X * 2;
const PAD_TOP = 36;
const PAD_BOTTOM = 33;
const HEADER_H = 40;
const PROGRESS_GAP = 15;
const PROGRESS_H = 5;
const HERO_GAP = 30;
const HERO_SIZE = 90;
const TITLE_GAP = 17;
const TITLE_H = 52;
const TITLE_FONT = 41;
const ORN_GAP_TITLE = 11;
const ORN_GAP_NO_TITLE = 16;
const ORN_H = 11;
const BODY_GAP = 19;
const BODY_LINE_H = 39;
const BODY_FONT = 23;
const LEAD_GAP = 23;
const LEAD_LINE_H = 44;
const LEAD_FONT = 28;
const REMEMBER_H = 68;
const REMEMBER_GAP = 28;
const REMEMBER_GAP_NO_BODY = 37;
const ACTIONS_GAP = 29;
const ACTIONS_H = 69;
const HINT_GAP = 14;
const HINT_H = 21;
const HINT_FONT = 17;

const GOLD = new Color(230, 194, 122, 255);
const TITLE_GOLD = new Color(245, 212, 143, 255);
const TITLE_IVORY = new Color(249, 236, 210, 255);
const BODY_TEXT = new Color(200, 213, 229, 255);
const ROSE_TEXT = new Color(255, 178, 168, 255);
const TEAL_TEXT = new Color(143, 229, 205, 255);
const LEAD_TEXT = new Color(246, 234, 212, 255);
const MUTED_TEXT = new Color(143, 162, 183, 255);
const DARK_BTN_TEXT = new Color(43, 26, 6, 255);
const REMEMBER_TITLE = new Color(244, 232, 207, 255);
const REMEMBER_SUB = new Color(143, 162, 183, 255);
const HINT_TEXT = new Color(130, 149, 170, 255);

interface RichSpan {
  text: string;
  color: Color;
  bold?: boolean;
}
type RichLine = RichSpan[];

const TITLE_SPANS: Record<string, RichLine> = {
  goal: [
    { text: '目标：走完 ', color: TITLE_IVORY },
    { text: '13 个节点', color: TITLE_GOLD },
  ],
  difficulty: [
    { text: '先选', color: TITLE_IVORY },
    { text: '难度', color: TITLE_GOLD },
  ],
  start: [{ text: '起始状态三选一', color: TITLE_IVORY }],
  playcard: [{ text: '出牌是两段式', color: TITLE_IVORY }],
  intent: [{ text: '先看敌人意图', color: TITLE_IVORY }],
  block: [{ text: '护甲只在当回合有效', color: TITLE_IVORY }],
  route: [
    { text: '第 ', color: TITLE_IVORY },
    { text: '5', color: TITLE_GOLD },
    { text: ' 节点前选分支', color: TITLE_IVORY },
  ],
  shop: [{ text: '商店与篝火怎么用', color: TITLE_IVORY }],
};

const BODY_LINES: Record<string, RichLine[]> = {
  goal: [[
    { text: '路线固定 ', color: BODY_TEXT },
    { text: '13 个节点', color: TITLE_GOLD, bold: true },
    { text: '，最后一个是', color: BODY_TEXT },
    { text: '深渊本体', color: ROSE_TEXT, bold: true },
    { text: '。', color: BODY_TEXT },
  ]],
  difficulty: [
    [
      { text: '六档系数，先玩 ', color: BODY_TEXT },
      { text: 'D1', color: TITLE_GOLD, bold: true },
      { text: ' 熟悉流程；', color: BODY_TEXT },
    ],
    [
      { text: '通关后逐档解锁，', color: BODY_TEXT },
      { text: '失败不解锁', color: ROSE_TEXT, bold: true },
      { text: '。', color: BODY_TEXT },
    ],
  ],
  start: [[
    { text: '起始状态', color: BODY_TEXT },
    { text: '全局生效到本局结束', color: TITLE_GOLD, bold: true },
  ]],
  playcard: [
    [{ text: '先点手牌选中，再点锁定区敌人打出；', color: BODY_TEXT }],
    [{ text: '技能牌选中后直接生效。', color: BODY_TEXT }],
    [
      { text: '每回合 ', color: BODY_TEXT },
      { text: '3 点能量', color: TITLE_GOLD, bold: true },
      { text: '，花完点结束回合。', color: BODY_TEXT },
    ],
  ],
  intent: [
    [{ text: '敌人头顶图标是它下回合要做什么：攻击、', color: BODY_TEXT }],
    [{ text: '加护甲或蓄力。看到攻击意图就优先用盾牌抵消。', color: BODY_TEXT }],
  ],
  block: [
    [
      { text: '护甲挡完本回合的攻击，回合结束清零，', color: BODY_TEXT },
      { text: '不要囤', color: ROSE_TEXT, bold: true },
      { text: '；', color: BODY_TEXT },
    ],
    [{ text: '每 1 点护甲等于少挨 1 点伤害。', color: BODY_TEXT }],
  ],
  route: [
    [
      { text: '商店优先 / 战斗优先', color: TITLE_GOLD, bold: true },
      { text: '只调整第 5~8 节点的先后，', color: BODY_TEXT },
    ],
    [{ text: '类型与场数完全一样，按当前血量选。', color: BODY_TEXT }],
  ],
  shop: [
    [
      { text: '商店 ', color: BODY_TEXT },
      { text: '5 张卡 + 1 个删卡位', color: TITLE_GOLD, bold: true },
      { text: '，删卡价格每次 +50、', color: BODY_TEXT },
    ],
    [{ text: '最多 3 次；篝火二选一：', color: BODY_TEXT }],
    [
      { text: '回血 20%', color: TEAL_TEXT, bold: true },
      { text: ' 或 ', color: BODY_TEXT },
      { text: '强化 1 张牌', color: TEAL_TEXT, bold: true },
      { text: '。', color: BODY_TEXT },
    ],
  ],
  fail: [[
    { text: '血量归零，失败', color: ROSE_TEXT, bold: true },
    { text: '，需要', color: LEAD_TEXT, bold: true },
    { text: '重新开启新一局', color: TITLE_GOLD, bold: true },
    { text: '。', color: LEAD_TEXT, bold: true },
  ]],
};

function makeNode(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
  const n = new Node(name);
  n.layer = Layers.Enum.UI_2D;
  parent.addChild(n);
  const ui = n.addComponent(UITransform);
  ui.setContentSize(w, h);
  n.setPosition(x, y);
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
  color: Color = new Color(228, 234, 244, 255),
): Label {
  const n = makeNode(parent, name, x, y, w, h);
  const l = n.addComponent(Label);
  l.fontSize = size;
  l.lineHeight = size + 6;
  l.color = color;
  l.horizontalAlign = Label.HorizontalAlign.LEFT;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = false;
  return l;
}

function fillRoundRect(g: Graphics, x: number, y: number, w: number, h: number, radius: number, color: Color): void {
  g.fillColor = color;
  g.roundRect(x, y, w, h, radius);
  g.fill();
}

function strokeRoundRect(g: Graphics, x: number, y: number, w: number, h: number, radius: number, color: Color, lineWidth = 1): void {
  g.lineWidth = lineWidth;
  g.strokeColor = color;
  g.roundRect(x, y, w, h, radius);
  g.stroke();
}

function traceChamfer(g: Graphics, cx: number, cy: number, w: number, h: number, cut: number): void {
  const hw = w / 2;
  const hh = h / 2;
  g.moveTo(cx - hw + cut, cy + hh);
  g.lineTo(cx + hw - cut, cy + hh);
  g.lineTo(cx + hw, cy + hh - cut);
  g.lineTo(cx + hw, cy - hh + cut);
  g.lineTo(cx + hw - cut, cy - hh);
  g.lineTo(cx - hw + cut, cy - hh);
  g.lineTo(cx - hw, cy - hh + cut);
  g.lineTo(cx - hw, cy + hh - cut);
  g.close();
}

function fillChamfer(g: Graphics, cx: number, cy: number, w: number, h: number, cut: number, color: Color): void {
  g.fillColor = color;
  traceChamfer(g, cx, cy, w, h, cut);
  g.fill();
}

function strokeChamfer(g: Graphics, cx: number, cy: number, w: number, h: number, cut: number, color: Color, lineWidth = 1): void {
  g.lineWidth = lineWidth;
  g.strokeColor = color;
  traceChamfer(g, cx, cy, w, h, cut);
  g.stroke();
}

function fillDiamond(g: Graphics, cx: number, cy: number, r: number, color: Color): void {
  g.fillColor = color;
  g.moveTo(cx, cy + r);
  g.lineTo(cx + r, cy);
  g.lineTo(cx, cy - r);
  g.lineTo(cx - r, cy);
  g.close();
  g.fill();
}

function strokeDiamond(g: Graphics, cx: number, cy: number, r: number, color: Color, lineWidth = 1): void {
  g.lineWidth = lineWidth;
  g.strokeColor = color;
  g.moveTo(cx, cy + r);
  g.lineTo(cx + r, cy);
  g.lineTo(cx, cy - r);
  g.lineTo(cx - r, cy);
  g.close();
  g.stroke();
}

function measureText(text: string, size: number, bold = false): number {
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const code = text.charCodeAt(i);
    if (code === 32) {
      width += size * 0.35;
    } else if (code < 128) {
      if (ch === '%') width += size * 0.86;
      else if (ch === '~') width += size * 0.55;
      else if (ch === '+' || ch === '/' || ch === '-') width += size * 0.6;
      else width += size * 0.58;
    } else if ('·：；，。、「」（）'.indexOf(ch) >= 0) {
      width += size * 0.9;
    } else {
      width += size;
    }
  }
  return width * (bold ? 1.03 : 1);
}

function makeRichRow(
  parent: Node,
  name: string,
  x: number,
  y: number,
  spans: RichLine,
  fontSize: number,
  lineHeight: number,
  opts: { align?: 'left' | 'center'; boldAll?: boolean; height?: number } = {},
): number {
  const widths = spans.map((s) => measureText(s.text, fontSize, opts.boldAll || !!s.bold));
  let total = 0;
  widths.forEach((w) => { total += w; });
  let cursor = opts.align === 'left' ? x : x - total / 2;
  const labelHeight = opts.height ?? lineHeight + 4;
  spans.forEach((span, i) => {
    const w = widths[i];
    const l = makeLabel(parent, `${name}_${i}`, cursor + w / 2, y, w + 4, labelHeight, fontSize, span.color);
    l.horizontalAlign = Label.HorizontalAlign.CENTER;
    l.verticalAlign = Label.VerticalAlign.CENTER;
    l.overflow = Label.Overflow.SHRINK;
    l.enableWrapText = false;
    l.isBold = !!opts.boldAll || !!span.bold;
    l.lineHeight = lineHeight;
    l.string = span.text;
    cursor += w;
  });
  return total;
}

function drawArrow(g: Graphics, cx: number, cy: number, dir: 1 | -1, color: Color): void {
  g.lineWidth = 2.8;
  g.strokeColor = color;
  g.moveTo(cx - 7 * dir, cy);
  g.lineTo(cx + 7 * dir, cy);
  g.stroke();
  g.moveTo(cx + 1 * dir, cy + 6);
  g.lineTo(cx + 7 * dir, cy);
  g.lineTo(cx + 1 * dir, cy - 6);
  g.stroke();
}

function drawCheck(g: Graphics, cx: number, cy: number, color: Color): void {
  // Cocos 的 y 轴向上：左高 → 中间最低 → 右高
  g.lineWidth = 3.6;
  g.strokeColor = color;
  g.moveTo(cx - 6.5, cy + 1.5);
  g.lineTo(cx - 1.5, cy - 4.5);
  g.lineTo(cx + 7, cy + 5.5);
  g.stroke();
}

function drawEmblem(g: Graphics, cx: number, cy: number): void {
  // 外圈微光与双层圆环
  g.fillColor = new Color(93, 216, 186, 18);
  g.circle(cx, cy, 51);
  g.fill();
  g.fillColor = new Color(10, 19, 32, 255);
  g.circle(cx, cy, 50);
  g.fill();
  g.lineWidth = 1.4;
  g.strokeColor = new Color(228, 192, 124, 105);
  g.circle(cx, cy, 49.5);
  g.stroke();
  g.fillColor = new Color(23, 44, 58, 255);
  g.circle(cx, cy, 45);
  g.fill();
  g.lineWidth = 2;
  g.strokeColor = new Color(232, 198, 132, 255);
  g.circle(cx, cy, 45);
  g.stroke();
  g.lineWidth = 1;
  g.strokeColor = new Color(240, 208, 140, 95);
  g.circle(cx, cy, 34);
  g.stroke();

  // 深渊之门：拱门外轮廓
  g.lineWidth = 2.8;
  g.strokeColor = new Color(241, 207, 138, 255);
  g.moveTo(cx - 15, cy - 23);
  g.lineTo(cx - 15, cy - 2);
  for (let i = 1; i <= 14; i += 1) {
    const a = Math.PI - (Math.PI * i) / 14;
    g.lineTo(cx + Math.cos(a) * 15, cy - 2 + Math.sin(a) * 15);
  }
  g.lineTo(cx + 15, cy - 23);
  g.stroke();

  // 内层门洞
  g.lineWidth = 1.6;
  g.strokeColor = new Color(237, 200, 126, 225);
  g.moveTo(cx - 8, cy - 23);
  g.lineTo(cx - 8, cy - 2);
  for (let i = 1; i <= 12; i += 1) {
    const a = Math.PI - (Math.PI * i) / 12;
    g.lineTo(cx + Math.cos(a) * 8, cy - 2 + Math.sin(a) * 8);
  }
  g.lineTo(cx + 8, cy - 23);
  g.stroke();

  // 阶梯
  g.lineWidth = 2.2;
  g.strokeColor = new Color(241, 207, 138, 255);
  g.moveTo(cx - 17, cy - 23);
  g.lineTo(cx + 17, cy - 23);
  g.stroke();
  g.lineWidth = 1.7;
  g.strokeColor = new Color(237, 200, 126, 180);
  g.moveTo(cx - 12, cy - 18);
  g.lineTo(cx + 12, cy - 18);
  g.stroke();
  g.lineWidth = 1.5;
  g.strokeColor = new Color(237, 200, 126, 115);
  g.moveTo(cx - 8, cy - 13);
  g.lineTo(cx + 8, cy - 13);
  g.stroke();

  // 顶部与两侧菱形
  fillDiamond(g, cx, cy + 25, 4.2, new Color(246, 218, 154, 255));
  fillDiamond(g, cx - 28, cy, 3.2, new Color(241, 207, 136, 205));
  fillDiamond(g, cx + 28, cy, 3.2, new Color(241, 207, 136, 205));
}

export interface TutorialOverlayOptions {
  /** completed=true 表示走完最后一步，false 表示中途跳过 */
  onClose?: (completed: boolean, dontShowAgain: boolean) => void;
  /** 「不再提示」初始勾选状态；未传时默认勾选 */
  initialDontShow?: boolean;
}

export class TutorialOverlay {
  private root: Node;
  private card: Node | null = null;
  private index = 0;
  private destroyed = false;
  private dontShowAgain: boolean;
  private readonly bgH: number;

  constructor(
    parent: Node,
    private readonly opts: TutorialOverlayOptions = {},
  ) {
    this.bgH = Math.max(1599, view.getVisibleSize().height);
    this.dontShowAgain = opts.initialDontShow !== undefined ? opts.initialDontShow : true;

    this.root = makeNode(parent, 'TutorialCover', 0, 0, W, this.bgH);
    const g = this.root.addComponent(Graphics);
    // 半透明压暗底层界面，保留一点场景轮廓
    g.fillColor = new Color(3, 7, 12, 232);
    g.rect(-W / 2, -this.bgH / 2, W, this.bgH);
    g.fill();
    // 上下略加深，聚焦中间卡片
    for (let i = 0; i < 3; i += 1) {
      g.fillColor = new Color(2, 5, 9, 20 - i * 4);
      g.rect(-W / 2, this.bgH / 2 - (i + 1) * 90, W, 90);
      g.fill();
      g.rect(-W / 2, -this.bgH / 2 + i * 90, W, 90);
      g.fill();
    }
    // 全屏底色本身不需要监听：一旦在父节点上挂 TOUCH_END，Cocos 会把触点判给父节点，
    // 卡片里的“不提示/跳过/下一步”永远收不到事件。遮罩靠节点层级挡住底层点击即可。
    this.renderCard();
  }

  private get step(): TutorialStep {
    return TUTORIAL_STEPS[this.index];
  }

  private renderCard(): void {
    if (this.destroyed) return;
    this.card?.destroy();
    const step = this.step;
    const total = TUTORIAL_STEPS.length;
    const idx = this.index;
    const titleSpans = step.title ? TITLE_SPANS[step.id] : undefined;
    const bodyLines = BODY_LINES[step.id] || [];
    const lead = step.id === 'fail';
    const hasTitle = !!step.title && !!titleSpans;
    const hasBody = bodyLines.length > 0;

    // ---------- 计算卡片高度并垂直居中 ----------
    const bodyBlockH = hasBody
      ? lead
        ? LEAD_GAP + LEAD_LINE_H
        : BODY_GAP + bodyLines.length * BODY_LINE_H
      : 0;
    const cardH = PAD_TOP
      + HEADER_H
      + PROGRESS_GAP + PROGRESS_H
      + HERO_GAP + HERO_SIZE
      + (hasTitle ? TITLE_GAP + TITLE_H + ORN_GAP_TITLE + ORN_H : ORN_GAP_NO_TITLE + ORN_H)
      + bodyBlockH
      + (hasBody ? REMEMBER_GAP : REMEMBER_GAP_NO_BODY) + REMEMBER_H
      + ACTIONS_GAP + ACTIONS_H
      + HINT_GAP + HINT_H
      + PAD_BOTTOM;

    const card = makeNode(this.root, 'TutorialCard', 0, 0, CARD_W, cardH);
    const fg = card.addComponent(Graphics);
    // 卡片阴影、金边外框、深色底
    fillChamfer(fg, 0, -7, CARD_W + 10, cardH + 10, 26, new Color(0, 0, 0, 70));
    fillChamfer(fg, 0, -3, CARD_W + 4, cardH + 4, 24, new Color(0, 0, 0, 62));
    fillChamfer(fg, 0, 0, CARD_W, cardH, 23, new Color(210, 171, 104, 255));
    fillChamfer(fg, 0, 0, CARD_W - 4, cardH - 4, 22, new Color(11, 20, 34, 255));
    fillChamfer(fg, 0, 0, CARD_W - 24, cardH - 24, 18, new Color(16, 30, 48, 255));
    fillChamfer(fg, 0, 0, CARD_W - 28, cardH - 28, 17, new Color(10, 19, 32, 255));
    strokeChamfer(fg, 0, 0, CARD_W - 16, cardH - 16, 21, new Color(255, 236, 190, 24), 1);
    // 顶部金色高光
    fg.lineWidth = 2;
    fg.strokeColor = new Color(246, 214, 146, 220);
    fg.moveTo(-70, cardH / 2 - 2);
    fg.lineTo(70, cardH / 2 - 2);
    fg.stroke();
    fg.lineWidth = 1;
    fg.strokeColor = new Color(246, 214, 146, 80);
    fg.moveTo(-110, cardH / 2 - 5);
    fg.lineTo(110, cardH / 2 - 5);
    fg.stroke();
    // 四角小宝石
    fillDiamond(fg, -CARD_W / 2 + 10, cardH / 2 - 32, 4, new Color(244, 210, 140, 255));
    fillDiamond(fg, CARD_W / 2 - 10, cardH / 2 - 32, 4, new Color(244, 210, 140, 255));
    fillDiamond(fg, -CARD_W / 2 + 10, -cardH / 2 + 32, 4, new Color(230, 194, 122, 185));
    fillDiamond(fg, CARD_W / 2 - 10, -cardH / 2 + 32, 4, new Color(230, 194, 122, 185));

    const innerLeft = -INNER_W / 2;
    const innerRight = INNER_W / 2;

    // ---------- 纵向游标 ----------
    let y = cardH / 2 - PAD_TOP;

    // ---------- 顶部信息行 ----------
    const headerY = y - HEADER_H / 2;
    y -= HEADER_H;

    const head = makeNode(card, 'Header', 0, 0, INNER_W, HEADER_H);
    const hg = head.addComponent(Graphics);
    fillDiamond(hg, innerLeft + 5, headerY, 5, new Color(244, 210, 142, 255));
    const eyebrow = makeLabel(card, 'Eyebrow', innerLeft + 18 + 56, headerY, 112, 28, 20, new Color(230, 204, 150, 255));
    eyebrow.horizontalAlign = Label.HorizontalAlign.LEFT;
    eyebrow.isBold = true;
    eyebrow.enableWrapText = false;
    eyebrow.lineHeight = 26;
    eyebrow.string = '新 手 引 导';

    hg.lineWidth = 1;
    hg.strokeColor = new Color(255, 255, 255, 38);
    hg.moveTo(innerLeft + 138, headerY - 12);
    hg.lineTo(innerLeft + 138, headerY + 12);
    hg.stroke();

    makeRichRow(
      card,
      'StepCount',
      innerLeft + 147,
      headerY,
      [
        { text: '第 ', color: MUTED_TEXT },
        { text: String(idx + 1), color: new Color(245, 214, 149, 255), bold: true },
        { text: ` / ${total} 步`, color: MUTED_TEXT },
      ],
      18,
      26,
      { align: 'left', height: 28 },
    );

    // 跳过按钮
    const skip = makeNode(card, 'Skip', innerRight - 38, headerY, 76, 36);
    const sg = skip.addComponent(Graphics);
    fillRoundRect(sg, -38, -18, 76, 36, 7, new Color(29, 42, 62, 240));
    strokeRoundRect(sg, -38, -18, 76, 36, 7, new Color(176, 192, 210, 70), 1);
    const sl = makeLabel(skip, 'Text', 0, 0, 60, 26, 19, new Color(195, 206, 222, 255));
    sl.horizontalAlign = Label.HorizontalAlign.CENTER;
    sl.verticalAlign = Label.VerticalAlign.CENTER;
    sl.enableWrapText = false;
    sl.lineHeight = 24;
    sl.string = '跳过';
    skip.on(Node.EventType.TOUCH_END, () => this.close(false), this);

    // ---------- 步骤进度条 ----------
    y -= PROGRESS_GAP;
    const progressY = y - PROGRESS_H / 2;
    y -= PROGRESS_H;
    const prog = makeNode(card, 'Progress', 0, 0, INNER_W, PROGRESS_H);
    const pg = prog.addComponent(Graphics);
    const segGap = 7;
    const segW = (INNER_W - segGap * 8) / 9;
    for (let i = 0; i < total; i += 1) {
      const sx = innerLeft + i * (segW + segGap);
      const active = i === idx;
      if (active) {
        fillRoundRect(pg, sx - 2, progressY - PROGRESS_H / 2 - 2, segW + 4, PROGRESS_H + 4, 4, new Color(244, 210, 140, 36));
        fillRoundRect(pg, sx, progressY - PROGRESS_H / 2, segW, PROGRESS_H, 2.5, new Color(251, 225, 163, 255));
      } else {
        const segColor = i < idx ? new Color(205, 168, 98, 235) : new Color(255, 255, 255, 28);
        fillRoundRect(pg, sx, progressY - PROGRESS_H / 2, segW, PROGRESS_H, 2.5, segColor);
      }
    }

    // ---------- 徽章 ----------
    y -= HERO_GAP;
    const heroY = y - HERO_SIZE / 2;
    y -= HERO_SIZE;
    const hero = makeNode(card, 'Hero', 0, heroY, 300, HERO_SIZE);
    const eg = hero.addComponent(Graphics);
    eg.lineWidth = 1;
    eg.strokeColor = new Color(218, 190, 132, 120);
    eg.moveTo(-145, 0);
    eg.lineTo(-66, 0);
    eg.stroke();
    eg.moveTo(66, 0);
    eg.lineTo(145, 0);
    eg.stroke();
    fillDiamond(eg, -57, 0, 3.4, new Color(240, 208, 140, 195));
    fillDiamond(eg, 57, 0, 3.4, new Color(240, 208, 140, 195));
    drawEmblem(eg, 0, 0);

    // ---------- 标题与分隔装饰 ----------
    if (hasTitle) {
      y -= TITLE_GAP;
      const titleY = y - TITLE_H / 2;
      y -= TITLE_H;
      makeRichRow(card, 'Title', 0, titleY, titleSpans, TITLE_FONT, TITLE_H, { boldAll: true, height: TITLE_H });
      y -= ORN_GAP_TITLE;
    } else {
      y -= ORN_GAP_NO_TITLE;
    }
    const ornY = y - ORN_H / 2;
    y -= ORN_H;
    const orn = makeNode(card, 'Ornament', 0, 0, 300, ORN_H);
    const og = orn.addComponent(Graphics);
    og.lineWidth = 1;
    og.strokeColor = new Color(214, 178, 108, 140);
    og.moveTo(-128, ornY);
    og.lineTo(-28, ornY);
    og.stroke();
    og.moveTo(28, ornY);
    og.lineTo(128, ornY);
    og.stroke();
    strokeDiamond(og, -17, ornY, 3.4, new Color(226, 190, 120, 200), 1);
    strokeDiamond(og, 17, ornY, 3.4, new Color(226, 190, 120, 200), 1);
    fillDiamond(og, 0, ornY, 4.8, new Color(251, 229, 174, 255));

    // ---------- 正文 ----------
    if (hasBody) {
      if (lead) {
        y -= LEAD_GAP;
        const lineY = y - LEAD_LINE_H / 2;
        y -= LEAD_LINE_H;
        makeRichRow(card, 'Lead', 0, lineY, bodyLines[0], LEAD_FONT, LEAD_LINE_H, { boldAll: true, height: LEAD_LINE_H });
      } else {
        y -= BODY_GAP;
        bodyLines.forEach((line, i) => {
          const lineY = y - BODY_LINE_H / 2;
          y -= BODY_LINE_H;
          makeRichRow(card, `Body${i}`, 0, lineY, line, BODY_FONT, BODY_LINE_H, { height: BODY_LINE_H });
        });
      }
      y -= REMEMBER_GAP;
    } else {
      y -= REMEMBER_GAP_NO_BODY;
    }

    // ---------- 不再提示 ----------
    const rememberY = y - REMEMBER_H / 2;
    y -= REMEMBER_H;
    const remember = makeNode(card, 'Remember', 0, rememberY, INNER_W, REMEMBER_H);
    const rg = remember.addComponent(Graphics);
    fillRoundRect(rg, -INNER_W / 2, -REMEMBER_H / 2, INNER_W, REMEMBER_H, 10, new Color(10, 20, 34, 232));
    strokeRoundRect(rg, -INNER_W / 2, -REMEMBER_H / 2, INNER_W, REMEMBER_H, 10, new Color(204, 172, 112, 78), 1);
    rg.lineWidth = 1;
    rg.strokeColor = new Color(255, 255, 255, 12);
    rg.moveTo(-INNER_W / 2 + 16, REMEMBER_H / 2 - 8);
    rg.lineTo(INNER_W / 2 - 16, REMEMBER_H / 2 - 8);
    rg.stroke();
    fillRoundRect(rg, -INNER_W / 2 + 2, -19, 3, 38, 1.5, new Color(244, 212, 148, 235));

    const cbX = -INNER_W / 2 + 32;
    const cbY = 0;
    if (this.dontShowAgain) {
      fillRoundRect(rg, cbX - 20, cbY - 20, 40, 40, 12, new Color(246, 208, 132, 32));
      fillRoundRect(rg, cbX - 16, cbY - 16, 32, 32, 7, new Color(245, 208, 138, 255));
      fillRoundRect(rg, cbX - 14, cbY - 13, 28, 13, 5, new Color(255, 238, 190, 95));
      strokeRoundRect(rg, cbX - 16, cbY - 16, 32, 32, 7, new Color(255, 233, 184, 255), 2);
      drawCheck(rg, cbX + 0.5, cbY, new Color(44, 26, 5, 255));
    } else {
      fillRoundRect(rg, cbX - 16, cbY - 16, 32, 32, 7, new Color(6, 12, 20, 220));
      strokeRoundRect(rg, cbX - 16, cbY - 16, 32, 32, 7, new Color(214, 174, 102, 225), 2);
    }

    const remTextLeft = cbX + 31;
    const remTitle = makeLabel(card, 'RememberTitle', remTextLeft + 140, rememberY + 13, 280, 28, 23, REMEMBER_TITLE);
    remTitle.horizontalAlign = Label.HorizontalAlign.LEFT;
    remTitle.verticalAlign = Label.VerticalAlign.CENTER;
    remTitle.isBold = true;
    remTitle.enableWrapText = false;
    remTitle.lineHeight = 27;
    remTitle.string = '不再提示';
    const remSub = makeLabel(card, 'RememberSub', remTextLeft + 190, rememberY - 11, 380, 24, 17, REMEMBER_SUB);
    remSub.horizontalAlign = Label.HorizontalAlign.LEFT;
    remSub.verticalAlign = Label.VerticalAlign.CENTER;
    remSub.enableWrapText = false;
    remSub.lineHeight = 22;
    remSub.string = '勾选后，下次开局不再自动弹出新手引导';
    remember.on(Node.EventType.TOUCH_END, () => {
      this.dontShowAgain = !this.dontShowAgain;
      this.renderCard();
    }, this);

    // ---------- 底部按钮 ----------
    y -= ACTIONS_GAP;
    const actionsY = y - ACTIONS_H / 2;
    y -= ACTIONS_H;
    const hasPrev = idx > 0;
    const gap = 13;
    const prevW = 195;
    const primaryW = hasPrev ? INNER_W - prevW - gap : INNER_W;
    if (hasPrev) {
      const prevX = innerLeft + prevW / 2;
      const prev = makeNode(card, 'Prev', prevX, actionsY, prevW, ACTIONS_H);
      const pvg = prev.addComponent(Graphics);
      fillChamfer(pvg, 0, -2, prevW + 3, ACTIONS_H + 3, 14, new Color(0, 0, 0, 48));
      fillChamfer(pvg, 0, 0, prevW, ACTIONS_H, 13, new Color(162, 180, 204, 115));
      fillChamfer(pvg, 0, 0, prevW - 4, ACTIONS_H - 4, 12, new Color(24, 39, 58, 255));
      strokeChamfer(pvg, 0, 0, prevW - 10, ACTIONS_H - 10, 10, new Color(255, 255, 255, 18), 1);
      pvg.lineWidth = 1.5;
      pvg.strokeColor = new Color(255, 255, 255, 22);
      pvg.moveTo(-prevW / 2 + 20, ACTIONS_H / 2 - 14);
      pvg.lineTo(prevW / 2 - 20, ACTIONS_H / 2 - 14);
      pvg.stroke();
      const prevText = '上一步';
      const prevFont = 23;
      const prevTextW = measureText(prevText, prevFont, true);
      const arrowW = 16;
      const groupGap = 8;
      const groupW = arrowW + groupGap + prevTextW;
      const gx = -groupW / 2;
      drawArrow(pvg, gx + arrowW / 2, 0, -1, new Color(184, 200, 218, 255));
      const pl = makeLabel(prev, 'Text', gx + arrowW + groupGap + prevTextW / 2, 0, prevTextW + 8, 40, prevFont, new Color(200, 212, 227, 255));
      pl.horizontalAlign = Label.HorizontalAlign.CENTER;
      pl.verticalAlign = Label.VerticalAlign.CENTER;
      pl.isBold = true;
      pl.enableWrapText = false;
      pl.lineHeight = 32;
      pl.string = prevText;
      prev.on(Node.EventType.TOUCH_END, () => {
        this.index = Math.max(0, this.index - 1);
        this.renderCard();
      }, this);
    }

    const primaryX = hasPrev ? innerRight - primaryW / 2 : 0;
    const next = makeNode(card, 'Next', primaryX, actionsY, primaryW, ACTIONS_H);
    const ng = next.addComponent(Graphics);
    fillChamfer(ng, 0, -3, primaryW + 10, ACTIONS_H + 10, 17, new Color(0, 0, 0, 60));
    fillChamfer(ng, 0, 0, primaryW, ACTIONS_H, 13, new Color(246, 209, 139, 255));
    fillChamfer(ng, 0, 0, primaryW - 4, ACTIONS_H - 4, 12, new Color(232, 184, 102, 255));
    fillChamfer(ng, 0, 0, primaryW - 10, ACTIONS_H - 18, 10, new Color(243, 206, 136, 255));
    fillChamfer(ng, 0, -5, primaryW - 14, ACTIONS_H - 36, 9, new Color(226, 176, 94, 255));
    ng.lineWidth = 1.5;
    ng.strokeColor = new Color(255, 245, 214, 115);
    ng.moveTo(-primaryW / 2 + 22, ACTIONS_H / 2 - 14);
    ng.lineTo(primaryW / 2 - 22, ACTIONS_H / 2 - 14);
    ng.stroke();
    fillDiamond(ng, -primaryW / 2 + 24, 0, 3.2, new Color(86, 52, 14, 150));
    fillDiamond(ng, primaryW / 2 - 24, 0, 3.2, new Color(86, 52, 14, 150));

    const nextText = idx === total - 1 ? '开始爬塔' : '下一步';
    const nextFont = 27;
    const nextTextW = measureText(nextText, nextFont, true);
    const nextArrowW = 18;
    const nextGap = 12;
    const nextGroupW = nextTextW + nextGap + nextArrowW;
    const ngx = -nextGroupW / 2;
    const nl = makeLabel(next, 'Text', ngx + nextTextW / 2, 0, nextTextW + 10, 42, nextFont, DARK_BTN_TEXT);
    nl.horizontalAlign = Label.HorizontalAlign.CENTER;
    nl.verticalAlign = Label.VerticalAlign.CENTER;
    nl.isBold = true;
    nl.enableWrapText = false;
    nl.lineHeight = 36;
    nl.string = nextText;
    drawArrow(ng, ngx + nextTextW + nextGap + nextArrowW / 2, 0, 1, DARK_BTN_TEXT);
    next.on(Node.EventType.TOUCH_END, () => {
      if (this.index >= total - 1) {
        this.close(true);
        return;
      }
      this.index += 1;
      this.renderCard();
    }, this);

    // ---------- 底部提示 ----------
    y -= HINT_GAP;
    const hintY = y - HINT_H / 2;
    const hint = makeLabel(card, 'Hint', 0, hintY, 520, HINT_H + 6, HINT_FONT, HINT_TEXT);
    hint.horizontalAlign = Label.HorizontalAlign.CENTER;
    hint.verticalAlign = Label.VerticalAlign.CENTER;
    hint.enableWrapText = false;
    hint.lineHeight = 22;
    hint.string = idx === total - 1 ? '点击「开始爬塔」即可进入本局' : '之后可在「选择难度」页点击「新手引导」再次查看';

    this.card = card;
  }

  private close(completed: boolean): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root.destroy();
    this.opts.onClose?.(completed, this.dontShowAgain);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root.destroy();
  }
}