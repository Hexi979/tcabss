/**
 * 「发现未完成断点」全屏面板（断点续玩提示）。
 * 纯代码绘制（Graphics + Label + 运行时径向渐变纹理），不引入位图，不增加包体；
 * 由 RunView 在 resumeOpen 时挂载，继续/开新局仍复用既有业务方法。
 *
 * 视觉基准：会话工作区 resume_ui/resume-prompt.png（390 宽），按 720 设计宽换算。
 * 坐标约定与 StartChoicePanel / CampChoicePanel 一致：左对齐文本 anchorX=0，x 为文本左边缘。
 */
import { Color, Graphics, Label, Layers, Node, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';

const W = 720;

const C = {
  text: new Color(241, 245, 255, 255),
  titleWarm: new Color(246, 226, 208, 255),
  sub: new Color(154, 169, 196, 255),
  label: new Color(147, 163, 192, 255),
  hint: new Color(126, 141, 170, 255),
  lineWarm: new Color(235, 180, 140, 128),
  valueWhite: new Color(238, 244, 252, 255),
  small: new Color(133, 149, 178, 255),

  snapFill: new Color(28, 38, 60, 226),
  snapBorder: new Color(132, 160, 214, 44),
  divider: new Color(150, 172, 214, 40),
  diffFill: new Color(255, 206, 96, 36),
  diffBorder: new Color(255, 206, 96, 88),
  diffText: new Color(255, 221, 146, 255),
  segSlot: new Color(255, 255, 255, 22),
  segDone: new Color(86, 140, 236, 255),
  segCur: new Color(255, 178, 100, 255),
  hpAccent: new Color(255, 176, 166, 255),
  coinAccent: new Color(255, 221, 146, 255),
  deckAccent: new Color(203, 182, 255, 255),

  // 继续本局（主行动）
  btnGoFill: new Color(38, 62, 112, 228),
  btnGoBorder: new Color(120, 170, 255, 117),
  badgeGoFill: new Color(72, 120, 215, 82),
  badgeGoBorder: new Color(140, 180, 255, 70),
  iconGo: new Color(207, 224, 255, 255),
  tagGoFill: new Color(110, 160, 255, 36),
  tagGoBorder: new Color(130, 175, 255, 87),
  tagGoText: new Color(188, 211, 255, 255),
  goGoFill: new Color(100, 150, 255, 52),
  goGoBorder: new Color(130, 175, 255, 107),
  chevGo: new Color(207, 224, 255, 255),

  // 开新局（覆盖断点，次要/清空）
  btnNewFill: new Color(40, 40, 54, 222),
  btnNewBorder: new Color(255, 130, 116, 56),
  badgeNewFill: new Color(138, 58, 52, 90),
  badgeNewBorder: new Color(255, 140, 128, 44),
  iconNew: new Color(255, 157, 146, 255),
  tagNewFill: new Color(255, 120, 106, 30),
  tagNewBorder: new Color(255, 130, 116, 72),
  tagNewText: new Color(255, 179, 168, 255),
  goNewFill: new Color(255, 120, 106, 26),
  goNewBorder: new Color(255, 130, 116, 62),
  chevNew: new Color(230, 169, 161, 255),
};

export interface ResumePromptData {
  difficulty: number;
  node: number;
  totalNodes: number;
  hp: number;
  maxHp: number;
  coin: number;
  deckCount: number;
}

export interface ResumePromptActions {
  onContinue: () => void;
  onNewRun: () => void;
}

type HAlign = Label['horizontalAlign'];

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

/** 共享的白色径向衰减纹理（运行时生成，不引入位图资源），供所有辉光染色复用。 */
let glowFrame: SpriteFrame | null = null;
function getGlowFrame(): SpriteFrame {
  if (glowFrame) return glowFrame;
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = ((x + 0.5) / S) * 2 - 1;
      const dy = ((y + 0.5) / S) * 2 - 1;
      const d = Math.min(1, Math.sqrt(dx * dx + dy * dy));
      const a = Math.pow(1 - d, 1.8);
      const i = (y * S + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new Texture2D();
  tex.reset({ width: S, height: S, format: Texture2D.PixelFormat.RGBA8888 });
  tex.uploadData(data);
  glowFrame = new SpriteFrame();
  glowFrame.texture = tex;
  return glowFrame;
}

function glowBlob(parent: Node, name: string, x: number, y: number, r: number, color: Color): void {
  const n = node(parent, name, x, y, r * 2, r * 2);
  const sp = n.addComponent(Sprite);
  sp.spriteFrame = getGlowFrame();
  sp.type = Sprite.Type.SIMPLE;
  sp.color = color;
}

function strokeSetup(g: Graphics, color: Color, width = 1.9): void {
  g.clear();
  g.strokeColor = color;
  g.fillColor = color;
  g.lineWidth = width;
  g.lineCap = Graphics.LineCap.ROUND;
  g.lineJoin = Graphics.LineJoin.ROUND;
}

/** 断点旗标：旗杆 + 三角旗（Cocos y 轴向上） */
function drawFlag(g: Graphics): void {
  strokeSetup(g, new Color(255, 179, 122, 255), 1.9);
  g.moveTo(-5.8, -9);
  g.lineTo(-5.8, 7.8);
  g.stroke();

  g.strokeColor = new Color(255, 179, 122, 255);
  g.fillColor = new Color(255, 150, 70, 78);
  g.lineWidth = 1.7;
  g.moveTo(-5.8, 7.2);
  g.lineTo(4.6, 7.2);
  g.lineTo(2.2, 3.2);
  g.lineTo(4.6, -0.8);
  g.lineTo(-5.8, -0.8);
  g.close();
  g.fill();
  g.stroke();
}

function drawHeart(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.moveTo(0, -10);
  g.bezierCurveTo(-11, -2, -11, 5, -6.5, 7.5);
  g.bezierCurveTo(-3.5, 9, -1, 7, 0, 4.5);
  g.bezierCurveTo(1, 7, 3.5, 9, 6.5, 7.5);
  g.bezierCurveTo(11, 5, 11, -2, 0, -10);
  g.close();
  g.stroke();
}

function drawCoin(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.circle(0, 0, 8.4);
  g.stroke();
  g.moveTo(0, 4.2);
  g.lineTo(2.2, 0);
  g.lineTo(0, -4.2);
  g.lineTo(-2.2, 0);
  g.close();
  g.stroke();
}

function drawDeck(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.roundRect(-6.5, -9, 13, 17, 2.5);
  g.stroke();
  g.roundRect(-2.5, -11, 13, 17, 2.5);
  g.stroke();
}

/** 继续本局：圆圈内播放三角 */
function drawPlayCircle(g: Graphics): void {
  strokeSetup(g, C.iconGo, 1.9);
  g.circle(0, 0, 8.6);
  g.stroke();
  g.fillColor = C.iconGo;
  g.moveTo(-2.2, 3.6);
  g.lineTo(3.6, 0);
  g.lineTo(-2.2, -3.6);
  g.close();
  g.fill();
}

/** 开新局：逆时针环形箭头（缺口在右上角） */
function drawRestart(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.arc(0, 0, 8, 0, Math.PI / 4, false);
  g.stroke();
  g.moveTo(8, 8.2);
  g.lineTo(8, 3.8);
  g.lineTo(3.6, 3.8);
  g.stroke();
}

function drawChevron(g: Graphics, color: Color): void {
  strokeSetup(g, color, 2.6);
  g.moveTo(-4, -7);
  g.lineTo(3, 0);
  g.lineTo(-4, 7);
  g.stroke();
}

/**
 * 挂载「发现未完成断点」面板；返回根节点（调用方负责销毁）。
 * 内容按固定块高自上而下流式排列，再整体垂直居中，适配不同屏高。
 */
export function renderResumePrompt(
  parent: Node,
  bgH: number,
  data: ResumePromptData,
  actions: ResumePromptActions,
): Node {
  const root = node(parent, 'ResumePromptRoot', 0, 0, W, bgH);

  // 背景：深色底 + 顶部冷光 + 上部暖光 + 底部环境光
  const bg = panel(root, 'Bg', 0, 0, W, bgH);
  bg.g.fillColor = new Color(7, 11, 19, 255);
  bg.g.rect(-W / 2, -bgH / 2, W, bgH);
  bg.g.fill();
  const topY = bgH / 2;
  glowBlob(root, 'GlowTop', 0, topY - 180, 440, new Color(74, 110, 178, 26));
  glowBlob(root, 'GlowWarm', 0, topY - 300, 340, new Color(255, 160, 96, 38));
  glowBlob(root, 'GlowWarmR', W / 2 - 80, -bgH / 2 + 220, 320, new Color(255, 138, 76, 10));
  glowBlob(root, 'GlowBlueL', -W / 2 + 60, -bgH / 2 + 180, 340, new Color(84, 140, 255, 12));

  // 流式内容组（子节点 y 为负，从 group 顶部向下）
  const group = node(root, 'ResumeGroup', 0, 0, W, 1200);
  let cursor = 0;
  const block = (h: number, gap: number): number => {
    const y = -cursor - h / 2;
    cursor += h + gap;
    return y;
  };

  // ---------- 断点旗标（外发光 + 径向暖底 + 描边 + 旗标图标） ----------
  const FLAG_H = 136;
  const flagY = block(FLAG_H, 26);
  glowBlob(group, 'FlagHalo', 0, flagY, 128, new Color(255, 140, 70, 66));
  glowBlob(group, 'FlagDisc', 0, flagY, 72, new Color(255, 158, 92, 96));
  const ring = panel(group, 'FlagRing', 0, flagY, 140, 140);
  ring.g.clear();
  ring.g.lineWidth = 2;
  ring.g.strokeColor = new Color(255, 178, 110, 76);
  ring.g.circle(0, 0, 68);
  ring.g.stroke();
  const flagIcon = panel(group, 'FlagIcon', 0, flagY, 64, 64);
  flagIcon.n.setScale(4, 4, 1);
  drawFlag(flagIcon.g);

  // ---------- 标题 + 分隔线 ----------
  const TITLE_H = 72;
  const titleY = block(TITLE_H, 20);
  const title = label(group, 'Title', 0, titleY, 420, TITLE_H, 48, C.titleWarm, Label.HorizontalAlign.CENTER);
  title.isBold = true;
  title.string = '发现未完成断点';
  const titleHalfW = 144;
  for (const sx of [-1, 1]) {
    const ln = panel(group, `TitleLine_${sx > 0 ? 'r' : 'l'}`, sx * (titleHalfW + 18 + 26), titleY, 52, 2);
    ln.g.fillColor = C.lineWarm;
    ln.g.rect(-26, -1, 52, 2);
    ln.g.fill();
  }

  // ---------- 描述 ----------
  const DESC_H = 82;
  const descY = block(DESC_H, 37);
  const desc = label(group, 'Desc', 0, descY, 620, DESC_H, 23, C.sub, Label.HorizontalAlign.CENTER);
  desc.lineHeight = 39;
  desc.string = '上次冒险还没打完。可以从断点接着打，\n也可以开新局重新开始。';

  // ---------- 断点快照卡 ----------
  const SNAP_W = W - 80; // 640
  const SNAP_H = 258;
  const snapY = block(SNAP_H, 28);
  const snap = panel(group, 'Snapshot', 0, snapY, SNAP_W, SNAP_H);
  fillRound(snap.g, SNAP_W, SNAP_H, 30, C.snapFill, C.snapBorder, 1.8);

  const innerW = SNAP_W - 60; // 580
  const leftX = -innerW / 2; // -290
  const rightX = innerW / 2;
  const HEAD_Y = SNAP_H / 2 - 26 - 19; // 84

  // 左：难度 + D? 胶囊
  const diffLabel = label(snap.n, 'DiffLabel', leftX, HEAD_Y, 60, 30, 21, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
  diffLabel.isBold = true;
  diffLabel.string = '难度';
  const DIFF_W = 64;
  const diffChip = panel(snap.n, 'DiffChip', leftX + 50 + DIFF_W / 2, HEAD_Y, DIFF_W, 38);
  fillRound(diffChip.g, DIFF_W, 38, 12, C.diffFill, C.diffBorder, 1.5);
  const diffText = label(diffChip.n, 'Text', 0, 0, DIFF_W - 8, 30, 20, C.diffText, Label.HorizontalAlign.CENTER);
  diffText.isBold = true;
  diffText.string = `D${data.difficulty}`;

  // 右：节点 x / 12
  const nodeValStr = `${data.node} / ${data.totalNodes}`;
  const nodeVal = label(snap.n, 'NodeVal', rightX, HEAD_Y, 160, 38, 25, C.valueWhite, Label.HorizontalAlign.RIGHT, 1, 0.5);
  nodeVal.isBold = true;
  nodeVal.string = nodeValStr;
  const nodePrefix = label(
    snap.n, 'NodeLabel', rightX - nodeValStr.length * 12 - 8, HEAD_Y, 60, 30, 21, C.label, Label.HorizontalAlign.RIGHT, 1, 0.5,
  );
  nodePrefix.isBold = true;
  nodePrefix.string = '节点';

  // 12 段节点进度：已走蓝色、当前节点橙色高亮
  const SEG_H = 11;
  const SEG_GAP = 7;
  const segCount = Math.max(1, Math.round(data.totalNodes));
  const segW = (innerW - (segCount - 1) * SEG_GAP) / segCount;
  const curIdx = Math.max(0, Math.min(segCount - 1, data.node - 1));
  const segY = HEAD_Y - 19 - 20 - SEG_H / 2; // 39.5
  const segRow = panel(snap.n, 'Segments', 0, 0, innerW, SEG_H);
  for (let i = 0; i < segCount; i += 1) {
    const cx = leftX + segW / 2 + i * (segW + SEG_GAP);
    segRow.g.roundRect(cx - segW / 2, segY - SEG_H / 2, segW, SEG_H, SEG_H / 2);
    segRow.g.fillColor = i < curIdx ? C.segDone : i === curIdx ? C.segCur : C.segSlot;
    segRow.g.fill();
  }

  // 分隔线
  const DIV_Y = 10;
  const div = panel(snap.n, 'Divider', 0, DIV_Y, innerW - 20, 2);
  div.g.fillColor = C.divider;
  div.g.rect(-(innerW - 20) / 2, -1, innerW - 20, 2);
  div.g.fill();

  // 三栏数值：生命 / 金币 / 牌组
  const colW = innerW / 3;
  const colX = [leftX, leftX + colW, leftX + 2 * colW];
  const PAD_L = 26;
  const LABEL_Y = -29;
  const VALUE_Y = -78;

  const vs = panel(snap.n, 'StatDividers', 0, 0, innerW, SNAP_H);
  vs.g.fillColor = C.divider;
  vs.g.rect(colX[1] - 1, -92, 2, 72);
  vs.g.rect(colX[2] - 1, -92, 2, 72);
  vs.g.fill();

  // 生命
  const hpIcon = panel(snap.n, 'HpIcon', colX[0] + 11, LABEL_Y, 22, 22);
  hpIcon.n.setScale(1.05, 1.05, 1);
  drawHeart(hpIcon.g, C.hpAccent);
  const hpLab = label(snap.n, 'HpLabel', colX[0] + 30, LABEL_Y, 120, 30, 20, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
  hpLab.isBold = true;
  hpLab.string = '生命';
  const hpVal = label(snap.n, 'HpVal', colX[0], VALUE_Y, 130, 48, 37, C.hpAccent, Label.HorizontalAlign.LEFT, 0, 0.5);
  hpVal.isBold = true;
  hpVal.string = `${data.hp}`;
  const hpMax = label(
    snap.n, 'HpMax', colX[0] + String(data.hp).length * 21 + 6, VALUE_Y - 2, 110, 34, 21, C.small, Label.HorizontalAlign.LEFT, 0, 0.5,
  );
  hpMax.string = `/ ${data.maxHp}`;

  // 金币
  const coinX = colX[1] + PAD_L;
  const coinIcon = panel(snap.n, 'CoinIcon', coinX + 11, LABEL_Y, 22, 22);
  coinIcon.n.setScale(1.05, 1.05, 1);
  drawCoin(coinIcon.g, C.coinAccent);
  const coinLab = label(snap.n, 'CoinLabel', coinX + 30, LABEL_Y, 120, 30, 20, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
  coinLab.isBold = true;
  coinLab.string = '金币';
  const coinVal = label(snap.n, 'CoinVal', coinX, VALUE_Y, 150, 48, 37, C.valueWhite, Label.HorizontalAlign.LEFT, 0, 0.5);
  coinVal.isBold = true;
  coinVal.string = `${data.coin}`;

  // 牌组
  const deckX = colX[2] + PAD_L;
  const deckIcon = panel(snap.n, 'DeckIcon', deckX + 11, LABEL_Y, 22, 22);
  deckIcon.n.setScale(1.05, 1.05, 1);
  drawDeck(deckIcon.g, C.deckAccent);
  const deckLab = label(snap.n, 'DeckLabel', deckX + 30, LABEL_Y, 120, 30, 20, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
  deckLab.isBold = true;
  deckLab.string = '牌组';
  const deckVal = label(snap.n, 'DeckVal', deckX, VALUE_Y, 110, 48, 37, C.valueWhite, Label.HorizontalAlign.LEFT, 0, 0.5);
  deckVal.isBold = true;
  deckVal.string = `${data.deckCount}`;
  const deckUnit = label(
    snap.n, 'DeckUnit', deckX + String(data.deckCount).length * 21 + 6, VALUE_Y - 2, 70, 34, 21, C.small, Label.HorizontalAlign.LEFT, 0, 0.5,
  );
  deckUnit.string = '张';

  // ---------- 两张行动卡 ----------
  const CARD_W = W - 80; // 640
  const CARD_H = 188;
  const CARD_GAP = 22;
  const cardLeft = -CARD_W / 2;
  const badgeCx = cardLeft + 28 + 48; // -244
  const txtLeft = cardLeft + 28 + 96 + 26; // -170
  const goCx = CARD_W / 2 - 28 - 28; // 264

  const buildActionCard = (
    name: string,
    tagText: string,
    line1: string,
    line2: string,
    isGo: boolean,
    y: number,
    onClick: () => void,
  ): void => {
    const card = panel(group, isGo ? 'ActionContinue' : 'ActionNewRun', 0, y, CARD_W, CARD_H);
    fillRound(card.g, CARD_W, CARD_H, 32, isGo ? C.btnGoFill : C.btnNewFill, isGo ? C.btnGoBorder : C.btnNewBorder, 2);
    card.n.on(Node.EventType.TOUCH_END, onClick);

    const badge = panel(card.n, 'Badge', badgeCx, 0, 96, 96);
    fillRound(badge.g, 96, 96, 28, isGo ? C.badgeGoFill : C.badgeNewFill, isGo ? C.badgeGoBorder : C.badgeNewBorder, 1.8);
    const icon = panel(badge.n, 'Icon', 0, 0, 48, 48);
    icon.n.setScale(2.4, 2.4, 1);
    if (isGo) drawPlayCircle(icon.g);
    else drawRestart(icon.g, C.iconNew);

    // 名称 + 标签
    const NAME_Y = 42;
    const nameL = label(card.n, 'Name', txtLeft, NAME_Y, 230, 46, 31, C.text, Label.HorizontalAlign.LEFT, 0, 0.5);
    nameL.isBold = true;
    nameL.string = name;
    const nameW = name.length * 32;
    const TAG_H = 34;
    const tagW = tagText.length * 19 + 22;
    const tagCx = txtLeft + nameW + 10 + tagW / 2;
    const tagBox = panel(card.n, 'Tag', tagCx, NAME_Y, tagW, TAG_H);
    fillRound(tagBox.g, tagW, TAG_H, TAG_H / 2, isGo ? C.tagGoFill : C.tagNewFill, isGo ? C.tagGoBorder : C.tagNewBorder, 1.5);
    const tagL = label(tagBox.n, 'Text', 0, 0, tagW - 6, 30, 19, isGo ? C.tagGoText : C.tagNewText, Label.HorizontalAlign.CENTER);
    tagL.isBold = true;
    tagL.string = tagText;

    // 说明（两行，左上锚点）
    const sub = label(card.n, 'Sub', txtLeft, 10, 390, 80, 22, C.sub, Label.HorizontalAlign.LEFT, 0, 1);
    sub.verticalAlign = Label.VerticalAlign.TOP;
    sub.lineHeight = 34;
    sub.string = `${line1}\n${line2}`;

    // 右侧圆形箭头
    const go = panel(card.n, 'Go', goCx, 0, 56, 56);
    fillRound(go.g, 56, 56, 28, isGo ? C.goGoFill : C.goNewFill, isGo ? C.goGoBorder : C.goNewBorder, 1.6);
    const chev = panel(go.n, 'Chevron', 1, 0, 20, 20);
    drawChevron(chev.g, isGo ? C.chevGo : C.chevNew);
  };

  const contY = block(CARD_H, CARD_GAP);
  buildActionCard(
    '继续本局', '推荐',
    `从第 ${data.node} 节点接着打，`,
    '保留当前血量、金币与牌组',
    true, contY,
    () => actions.onContinue(),
  );

  const newY = block(CARD_H, 40);
  buildActionCard(
    '开新局', '覆盖断点',
    '清空本地与云端断点，',
    '重新选择难度与起始状态',
    false, newY,
    () => actions.onNewRun(),
  );

  // ---------- 底部提示 ----------
  const HINT_H = 36;
  const hintY = block(HINT_H, 0);
  const hint = label(group, 'Hint', 0, hintY, 640, HINT_H, 21, C.hint, Label.HorizontalAlign.CENTER);
  hint.string = '断点同时保存在本机与云端 · 换设备登录也能接着打';

  // 整体垂直居中（group 子节点占据 y ∈ [-cursor, 0]）
  group.getComponent(UITransform)!.setContentSize(W, cursor);
  group.setPosition(0, cursor / 2 - 12);

  return root;
}