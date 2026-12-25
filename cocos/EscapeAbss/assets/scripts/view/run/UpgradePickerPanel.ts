/**
 * 篝火 / 战斗结算「强化卡牌」选牌全屏面板。
 * 主视觉沿用新手引导的暗黑金边切角弹窗；卡面、费用宝石、攻击/技能图标、篝火场景与营火图标
 * 全部复用项目现有美术资源（art-main / art-p1 / art-p2），其余靠 Graphics + Label 纯代码绘制，
 * 不新增切图或字体，不增加包体。
 *
 * 视觉基准：G:\Xcx\campfire-upgrade-redesign-p1.png / -p2.png（1080×2400 效果图），
 * 设计坐标按 720 宽、1.5 倍换算；与 StartChoicePanel / CampChoicePanel / TutorialOverlay 同一套坐标约定。
 */
import { Color, Graphics, Label, Layers, Node, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';
import type { CardDef } from '../../domain/battle/types';
import { ArtService } from '../art/ArtService';

const W = 720;

const CARD_W = 628;
const PAD_X = 39;
const INNER_W = CARD_W - PAD_X * 2; // 550px，对应效果图 820/1.5

const PAD_TOP = 28;
const PAD_BOTTOM = 25;
const HEADER_H = 32;
const TITLE_TOP = 13;
const TITLE_H = 52;
const TITLE_FONT = 44;
const ORN_TOP = 7;
const ORN_H = 11;
const SUB_TOP = 10;
const SUB_H = 28;
const SUB_FONT = 20;
const LIST_TOP = 17;
const ROW_H = 125;
const ROW_GAP = 11;
const NAV_TOP = 19;
const NAV_H = 63;
const HINT_TOP = 11;
const HINT_H = 22;
const HINT_FONT = 16;

const ROW_W = INNER_W;
const ROW_PAD = 15;
const THUMB_W = 69;
const THUMB_H = 91;
const FACE_W = 63;
const FACE_H = 85;
const TAG_W = 39;
const TAG_H = 19;
const GO_W = 67;
const GO_H = 39;

const C = {
  titleGold: new Color(245, 212, 143, 255),
  titleIvory: new Color(248, 237, 218, 255),
  body: new Color(196, 209, 225, 255),
  gold: new Color(245, 211, 142, 255),
  eyebrow: new Color(230, 204, 150, 255),
  muted: new Color(147, 166, 186, 255),
  hint: new Color(127, 147, 169, 255),
  darkBtnText: new Color(43, 26, 6, 255),

  rowFill: new Color(16, 30, 48, 255),
  rowBorder: new Color(206, 174, 116, 110),
  rowTopLine: new Color(255, 255, 255, 16),

  oldTagFill: new Color(30, 46, 65, 255),
  oldTagBorder: new Color(158, 180, 206, 46),
  oldTagText: new Color(143, 161, 182, 255),
  oldText: new Color(163, 179, 198, 255),

  newTagFill: new Color(244, 207, 138, 255),
  newTagText: new Color(43, 26, 6, 255),
  newText: new Color(248, 223, 169, 255),
  newNum: new Color(255, 242, 204, 255),

  attackText: new Color(241, 191, 133, 255),
  attackFill: new Color(160, 92, 48, 56),
  attackBorder: new Color(226, 164, 98, 105),
  skillText: new Color(147, 219, 224, 255),
  skillFill: new Color(48, 116, 130, 56),
  skillBorder: new Color(112, 190, 202, 100),

  goFill: new Color(46, 50, 52, 255),
  goBorder: new Color(238, 200, 128, 150),
  goText: new Color(248, 217, 152, 255),

  chipFill: new Color(24, 27, 31, 210),
  chipBorder: new Color(228, 192, 126, 82),
  chipText: new Color(216, 194, 153, 255),
  chipNum: new Color(255, 226, 162, 255),

  pagerText: new Color(147, 166, 186, 255),
  pagerNum: new Color(245, 212, 143, 255),
  pagerInactive: new Color(255, 255, 255, 32),
  pagerDisabled: new Color(255, 255, 255, 34),
  pagerActive: new Color(251, 225, 163, 255),
};

export type UpgradePickerSource = 'camp' | 'settle';

export interface UpgradePickerItem {
  deckIndex: number;
  card: CardDef;
  next: CardDef;
}

export interface UpgradePickerData {
  source: UpgradePickerSource;
  page: number;
  pages: number;
  /** 当前整套牌组中可强化卡牌总数 */
  total: number;
  /** 当前页最多 4 张 */
  items: UpgradePickerItem[];
}

export interface UpgradePickerActions {
  onPick: (deckIndex: number) => void;
  onPage: (page: number) => void;
  onBack: () => void;
}

interface RichSpan {
  text: string;
  color: Color;
  bold?: boolean;
  size?: number;
}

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
  color: Color,
): Label {
  const n = makeNode(parent, name, x, y, w, h);
  const l = n.addComponent(Label);
  l.fontSize = size;
  l.lineHeight = size + 6;
  l.color = color;
  l.horizontalAlign = Label.HorizontalAlign.CENTER;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = false;
  return l;
}

/** 左对齐文本：传入左边缘坐标，内部换算成 Label 中心点。 */
function makeLeftLabel(
  parent: Node,
  name: string,
  leftX: number,
  y: number,
  w: number,
  h: number,
  size: number,
  color: Color,
): Label {
  const l = makeLabel(parent, name, leftX + w / 2, y, w, h, size, color);
  l.horizontalAlign = Label.HorizontalAlign.LEFT;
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
  spans: RichSpan[],
  fontSize: number,
  lineHeight: number,
  opts: { align?: 'left' | 'center'; boldAll?: boolean; height?: number } = {},
): number {
  const widths = spans.map((s) => measureText(s.text, s.size ?? fontSize, opts.boldAll || !!s.bold));
  let total = 0;
  widths.forEach((w) => { total += w; });
  let cursor = opts.align === 'left' ? x : x - total / 2;
  const labelHeight = opts.height ?? lineHeight + 4;
  spans.forEach((span, i) => {
    const w = widths[i];
    const l = makeLabel(parent, `${name}_${i}`, cursor + w / 2, y, w + 4, labelHeight, span.size ?? fontSize, span.color);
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

/** 把「造成 9 点伤害」拆成普通字号 + 放大金色数字。 */
function numberSpans(text: string, baseSize: number, numSize: number, baseColor: Color, numColor: Color): RichSpan[] {
  const out: RichSpan[] = [];
  text.split(/(\d+)/).forEach((part) => {
    if (!part) return;
    if (/^\d+$/.test(part)) {
      out.push({ text: part, color: numColor, bold: true, size: numSize });
    } else {
      out.push({ text: part, color: baseColor, bold: true, size: baseSize });
    }
  });
  return out;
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

function drawChevron(g: Graphics, cx: number, cy: number, dir: 1 | -1, color: Color, lineWidth = 2): void {
  g.lineWidth = lineWidth;
  g.strokeColor = color;
  g.moveTo(cx - 3.5 * dir, cy + 5.5);
  g.lineTo(cx + 3.5 * dir, cy);
  g.lineTo(cx - 3.5 * dir, cy - 5.5);
  g.stroke();
}

function makeSprite(parent: Node, name: string, x: number, y: number, w: number, h: number): Sprite {
  const n = makeNode(parent, name, x, y, w, h);
  const sp = n.addComponent(Sprite);
  sp.sizeMode = Sprite.SizeMode.CUSTOM;
  sp.type = Sprite.Type.SIMPLE;
  return sp;
}

/** 异步贴图回填前确认节点/组件仍存活（翻页或返回后旧面板已销毁，component.node 可能为 null）。 */
function aliveSprite(sp: Sprite | null | undefined): sp is Sprite {
  return !!sp && sp.isValid && !!sp.node && sp.node.isValid;
}

/** 共享的白色径向衰减纹理（运行时生成，不引入位图资源），供辉光染色复用。 */
let glowFrame: SpriteFrame | null = null;
function getGlowFrame(): SpriteFrame {
  if (glowFrame) return glowFrame;
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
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
  const n = makeNode(parent, name, x, y, r * 2, r * 2);
  const sp = n.addComponent(Sprite);
  sp.spriteFrame = getGlowFrame();
  sp.type = Sprite.Type.SIMPLE;
  sp.color = color;
}

/** 背景：底层深色 + 现有 camp 场景图的底部火光带 + 压暗 + 暖光，无新增位图。 */
function renderBackdrop(stage: Node, bgH: number): void {
  const base = makeNode(stage, 'BgBase', 0, 0, W, bgH).addComponent(Graphics);
  base.fillColor = new Color(5, 8, 14, 255);
  base.rect(-W / 2, -bgH / 2, W, bgH);
  base.fill();

  const bandH = 720;
  const fireY = -bgH / 2 + 348; // 场景带略往屏幕下方沉一点，火光露在面板下沿外
  const scene = makeSprite(stage, 'CampScene', 0, fireY, W, bandH);
  scene.color = new Color(188, 180, 172, 255);
  // 场景上沿的压暗过渡：等实际帧加载后按真实铺满高度绘制（兼容远程篝火图回退到主包竖图的情况）
  const sceneFade = makeNode(stage, 'SceneFade', 0, 0, W, bgH).addComponent(Graphics);
  void ArtService.bg('camp').then((frame) => {
    if (!frame || !scene.isValid || !scene.node || !scene.node.isValid) return;
    // 直接改节点尺寸做 cover（保留原始帧，不 clone：clone 后的帧在子包里会丢 texture 尺寸导致不渲染）
    const r = frame.rect;
    const aspect = r.width / Math.max(1, r.height);
    let nw = W;
    let nh = bandH;
    if (aspect >= W / bandH) {
      nh = bandH;
      nw = bandH * aspect;
    } else {
      nw = W;
      nh = W / aspect;
    }
    const ut = scene.node.getComponent(UITransform);
    if (ut) ut.setContentSize(nw, nh);
    scene.spriteFrame = frame;
    if (sceneFade.isValid && sceneFade.node && sceneFade.node.isValid) {
      const topNow = fireY + nh / 2;
      for (let i = 0; i < 12; i += 1) {
        sceneFade.fillColor = new Color(5, 8, 14, Math.round(198 * Math.pow(1 - i / 12, 1.35)));
        sceneFade.rect(-W / 2, topNow - (i + 1) * 18, W, 19);
        sceneFade.fill();
      }
    }
  });

  const shade = makeNode(stage, 'BgShade', 0, 0, W, bgH).addComponent(Graphics);
  shade.fillColor = new Color(4, 8, 14, 112);
  shade.rect(-W / 2, -bgH / 2, W, bgH);
  shade.fill();
  // 顶部轻微加深，保持标题外的氛围静谧
  for (let i = 0; i < 4; i += 1) {
    shade.fillColor = new Color(3, 6, 11, 40 - i * 8);
    shade.rect(-W / 2, bgH / 2 - (i + 1) * 64, W, 64);
    shade.fill();
  }
  // 底部暖色辉光（运行时径向纹理）：远程篝火图不可用或回退到主包背景时，仍保留火堆氛围
  glowBlob(stage, 'FireGlowWide', 0, fireY - 115, 540, new Color(232, 132, 50, 44));
  glowBlob(stage, 'FireGlow', 0, fireY - 145, 310, new Color(250, 162, 72, 70));
}

function renderHeader(cardNode: Node, headerY: number, data: UpgradePickerData): void {
  const innerLeft = -INNER_W / 2;
  const innerRight = INNER_W / 2;
  const isCamp = data.source === 'camp';

  const iconX = innerLeft + 15;
  const iconBox = makeNode(cardNode, 'CampIcon', iconX, headerY, 30, 30);
  const ig = iconBox.addComponent(Graphics);
  fillRoundRect(ig, -15, -15, 30, 30, 7, new Color(19, 31, 46, 255));
  strokeRoundRect(ig, -15, -15, 30, 30, 7, new Color(232, 198, 132, 140), 1);
  fillDiamond(ig, 0, 0, 4.2, new Color(230, 196, 126, 200));
  const iconSp = makeSprite(iconBox, 'Art', 0, 0, 30, 30);
  const iconPath = isCamp ? 'ui/A5_map_shop/map_node_camp' : 'ui/A5_map_shop/camp_opt_upgrade';
  void ArtService.frame('p2', iconPath).then((frame) => {
    if (frame && aliveSprite(iconSp)) iconSp.spriteFrame = frame;
  });

  const eyebrowText = isCamp ? '篝 火' : '战 斗 结 算';
  const eyebrowLeft = iconX + 15 + 8;
  const eyebrowW = measureText(eyebrowText, 21, true) + 6;
  const eyebrow = makeLeftLabel(cardNode, 'Eyebrow', eyebrowLeft, headerY, eyebrowW, 28, 21, C.eyebrow);
  eyebrow.isBold = true;
  eyebrow.lineHeight = 26;
  eyebrow.string = eyebrowText;

  const divX = eyebrowLeft + eyebrowW + 6;
  const hg = makeNode(cardNode, 'HeaderDivider', 0, 0, 2, 20).addComponent(Graphics);
  hg.lineWidth = 1;
  hg.strokeColor = new Color(255, 255, 255, 38);
  hg.moveTo(divX, headerY - 8);
  hg.lineTo(divX, headerY + 8);
  hg.stroke();

  const subText = isCamp ? '营地整备' : '奖励强化';
  const sub = makeLeftLabel(cardNode, 'SubEyebrow', divX + 9, headerY, measureText(subText, 17) + 8, 26, 17, C.muted);
  sub.lineHeight = 24;
  sub.string = subText;

  // 右上：可强化 N 张
  const spans: RichSpan[] = [
    { text: '可强化 ', color: C.chipText },
    { text: String(data.total), color: C.chipNum, bold: true, size: 20 },
    { text: ' 张', color: C.chipText },
  ];
  const textW = spans.reduce((sum, s) => sum + measureText(s.text, s.size ?? 17, !!s.bold), 0);
  const chipW = 14 + 7 + 7 + textW + 12;
  const chipH = 32;
  const chipCx = innerRight - chipW / 2;
  const chip = makeNode(cardNode, 'CountChip', chipCx, headerY, chipW, chipH);
  const cg = chip.addComponent(Graphics);
  fillRoundRect(cg, -chipW / 2, -chipH / 2, chipW, chipH, 7, C.chipFill);
  strokeRoundRect(cg, -chipW / 2, -chipH / 2, chipW, chipH, 7, C.chipBorder, 1);
  fillDiamond(cg, -chipW / 2 + 16, 0, 4, new Color(244, 210, 140, 220));
  makeRichRow(cardNode, 'CountText', chipCx - chipW / 2 + 25, headerY, spans, 17, 26, { align: 'left', height: 30 });
}

function renderCardFrame(cardNode: Node, cardH: number): void {
  const g = cardNode.addComponent(Graphics);
  fillChamfer(g, 0, -6, CARD_W + 10, cardH + 10, 24, new Color(0, 0, 0, 72));
  fillChamfer(g, 0, -3, CARD_W + 4, cardH + 4, 23, new Color(0, 0, 0, 62));
  fillChamfer(g, 0, 0, CARD_W, cardH, 22, new Color(210, 171, 104, 255));
  fillChamfer(g, 0, 0, CARD_W - 4, cardH - 4, 21, new Color(10, 19, 32, 255));
  fillChamfer(g, 0, 0, CARD_W - 22, cardH - 22, 17, new Color(14, 27, 44, 255));
  fillChamfer(g, 0, 0, CARD_W - 27, cardH - 27, 16, new Color(10, 20, 34, 255));
  strokeChamfer(g, 0, 0, CARD_W - 15, cardH - 15, 20, new Color(255, 236, 190, 22), 1);

  g.lineWidth = 1.5;
  g.strokeColor = new Color(246, 214, 146, 215);
  g.moveTo(-72, cardH / 2 - 2);
  g.lineTo(72, cardH / 2 - 2);
  g.stroke();
  g.lineWidth = 1;
  g.strokeColor = new Color(246, 214, 146, 75);
  g.moveTo(-108, cardH / 2 - 5);
  g.lineTo(108, cardH / 2 - 5);
  g.stroke();

  const gemColor = new Color(244, 210, 140, 255);
  fillDiamond(g, -CARD_W / 2 + 9, cardH / 2 - 32, 3.7, gemColor);
  fillDiamond(g, CARD_W / 2 - 9, cardH / 2 - 32, 3.7, gemColor);
  fillDiamond(g, -CARD_W / 2 + 9, -cardH / 2 + 32, 3.7, new Color(232, 198, 130, 225));
  fillDiamond(g, CARD_W / 2 - 9, -cardH / 2 + 32, 3.7, new Color(232, 198, 130, 225));
}

function renderRow(
  parentNode: Node,
  rowData: UpgradePickerItem,
  index: number,
  rowY: number,
  actions: UpgradePickerActions,
): void {
  const card = rowData.card;
  const next = rowData.next;
  const rowNode = makeNode(parentNode, `UpgradeRow${index}`, 0, rowY, ROW_W, ROW_H);
  const rg = rowNode.addComponent(Graphics);

  fillChamfer(rg, 0, 0, ROW_W, ROW_H, 11, C.rowBorder);
  fillChamfer(rg, 0, 0, ROW_W - 2, ROW_H - 2, 10.3, C.rowFill);
  strokeChamfer(rg, 0, 0, ROW_W - 6, ROW_H - 6, 9.8, C.rowTopLine, 1);

  // ---------- 左侧卡面缩略图（现有卡面 + 费用宝石） ----------
  const thumbX = -ROW_W / 2 + ROW_PAD + THUMB_W / 2;
  const thumb = makeNode(rowNode, 'Thumb', thumbX, 0, THUMB_W, THUMB_H);
  const tg = thumb.addComponent(Graphics);
  fillRoundRect(tg, -THUMB_W / 2, -THUMB_H / 2, THUMB_W, THUMB_H, 7, new Color(7, 13, 22, 255));
  strokeRoundRect(tg, -THUMB_W / 2, -THUMB_H / 2, THUMB_W, THUMB_H, 7, new Color(232, 199, 138, 160), 1.2);
  const faceSp = makeSprite(thumb, 'Face', 0, 0, FACE_W, FACE_H);
  void ArtService.cardFace(card.specId ?? card.id).then((frame) => {
    // 原帧直接赋给 Sprite（子包帧 clone 后会丢贴图尺寸）；缩略图框 63×85 轻微纵向拉伸可接受
    if (frame && aliveSprite(faceSp)) faceSp.spriteFrame = frame;
  });
  const badgeX = -THUMB_W / 2 + 2;
  const badgeY = THUMB_H / 2 - 2;
  const gemSp = makeSprite(thumb, 'CostGem', badgeX, badgeY, 28, 28);
  void ArtService.cardCost(card.cost).then((frame) => {
    if (frame && aliveSprite(gemSp)) gemSp.spriteFrame = frame;
  });
  const costL = makeLabel(thumb, 'CostNum', badgeX, badgeY - 0.5, 28, 26, 16, new Color(255, 247, 226, 255));
  costL.isBold = true;
  costL.lineHeight = 22;
  costL.enableOutline = true;
  costL.outlineColor = new Color(0, 0, 0, 215);
  costL.outlineWidth = 1.5;
  costL.string = String(card.cost);

  // ---------- 中间：名称 + 类型 + 费用；当前 / 强化两行 ----------
  const txtLeft = -ROW_W / 2 + ROW_PAD + THUMB_W + 12;
  const nameW = Math.max(40, measureText(card.name, 24, true) + 8);
  const nameL = makeLeftLabel(rowNode, 'Name', txtLeft, 29, nameW, 28, 24, C.titleIvory);
  nameL.isBold = true;
  nameL.lineHeight = 28;
  nameL.string = card.name;

  const isAttack = card.type === 'attack';
  const typeText = isAttack ? '攻击' : '技能';
  const typeFont = 15;
  const typeTextW = measureText(typeText, typeFont, true);
  const chipW = 5 + 13 + 3 + typeTextW + 7;
  const chipH = 21;
  const chipLeft = txtLeft + nameW + 6;
  const chipNode = makeNode(rowNode, 'TypeChip', chipLeft + chipW / 2, 29, chipW, chipH);
  const cg = chipNode.addComponent(Graphics);
  fillRoundRect(cg, -chipW / 2, -chipH / 2, chipW, chipH, 4.5, isAttack ? C.attackFill : C.skillFill);
  strokeRoundRect(cg, -chipW / 2, -chipH / 2, chipW, chipH, 4.5, isAttack ? C.attackBorder : C.skillBorder, 1);
  const typeIcon = makeSprite(chipNode, 'TypeIcon', -chipW / 2 + 5 + 6.5, 0, 13, 13);
  void ArtService.cardType(card.type).then((frame) => {
    if (frame && aliveSprite(typeIcon)) typeIcon.spriteFrame = frame;
  });
  const typeL = makeLabel(chipNode, 'TypeLabel', -chipW / 2 + 5 + 13 + 3 + typeTextW / 2, 0, typeTextW + 4, 20, typeFont, isAttack ? C.attackText : C.skillText);
  typeL.isBold = true;
  typeL.lineHeight = 20;
  typeL.string = typeText;

  const costText = makeLeftLabel(rowNode, 'CostText', chipLeft + chipW + 7, 29, 64, 26, 16, C.muted);
  costText.lineHeight = 22;
  costText.string = `${card.cost} 费`;

  const oldY = 3;
  const newY = -20;

  // 标签底框（画在行 Graphics 上，文字 Label 在后覆盖）
  fillRoundRect(rg, txtLeft, oldY - TAG_H / 2, TAG_W, TAG_H, 3, C.oldTagFill);
  strokeRoundRect(rg, txtLeft, oldY - TAG_H / 2, TAG_W, TAG_H, 3, C.oldTagBorder, 1);
  fillRoundRect(rg, txtLeft, newY - TAG_H / 2, TAG_W, TAG_H, 3.5, C.newTagFill);

  const oldTag = makeLabel(rowNode, 'OldTag', txtLeft + TAG_W / 2, oldY, TAG_W, 20, 13, C.oldTagText);
  oldTag.isBold = true;
  oldTag.lineHeight = 18;
  oldTag.string = '当前';
  const newTag = makeLabel(rowNode, 'NewTag', txtLeft + TAG_W / 2, newY, TAG_W, 20, 13, C.newTagText);
  newTag.isBold = true;
  newTag.lineHeight = 18;
  newTag.string = '强化';

  const cmpLeft = txtLeft + TAG_W + 7;
  const cmpMaxW = (ROW_W / 2 - ROW_PAD - GO_W - 5) - cmpLeft;
  const oldL = makeLeftLabel(rowNode, 'OldText', cmpLeft, oldY, cmpMaxW, 22, 17, C.oldText);
  oldL.lineHeight = 21;
  oldL.string = card.text ?? '';

  // 强化后文案：数字放大 + 亮金；超长卡牌自动收一点字号，避免顶到右侧按钮
  let newFont = 19;
  let numFont = 22;
  const rawNext = next.text ?? '';
  const estW = numberSpans(rawNext, newFont, numFont, C.newText, C.newNum)
    .reduce((sum, s) => sum + measureText(s.text, s.size ?? newFont, true), 0);
  if (estW > cmpMaxW - 2) {
    const scale = Math.max(0.82, (cmpMaxW - 2) / estW);
    newFont = Math.max(15.5, +(newFont * scale).toFixed(1));
    numFont = Math.max(18, +(numFont * scale).toFixed(1));
  }
  const spans = numberSpans(rawNext, newFont, numFont, C.newText, C.newNum);
  const newH = Math.max(26, Math.ceil(numFont + 5));
  makeRichRow(rowNode, 'NewText', cmpLeft, newY, spans, newFont, newH, { align: 'left', boldAll: true, height: newH });

  // ---------- 右侧「强化 ›」提示按钮（整行可点） ----------
  const go = makeNode(rowNode, 'Go', ROW_W / 2 - ROW_PAD - GO_W / 2, 0, GO_W, GO_H);
  const gg = go.addComponent(Graphics);
  fillRoundRect(gg, -GO_W / 2, -GO_H / 2, GO_W, GO_H, 7, C.goFill);
  strokeRoundRect(gg, -GO_W / 2, -GO_H / 2, GO_W, GO_H, 7, C.goBorder, 1.2);
  const goL = makeLabel(go, 'GoText', -4.5, 0, 44, 28, 18, C.goText);
  goL.isBold = true;
  goL.lineHeight = 24;
  goL.string = '强化';
  drawChevron(gg, 19.5, 0, 1, C.goText, 2);

  rowNode.on(Node.EventType.TOUCH_END, () => actions.onPick(rowData.deckIndex));
}

function renderFooter(cardNode: Node, navY: number, data: UpgradePickerData, actions: UpgradePickerActions): void {
  const backLabel = data.source === 'camp' ? '返回篝火' : '放弃强化';
  const { page, pages } = data;
  const isFirst = page <= 0;
  const isLast = page >= pages - 1;

  const makeSecondary = (name: string, cx: number, cy: number, w: number, label: string, withLeftArrow: boolean, onTap: () => void): Node => {
    const h = NAV_H;
    const n = makeNode(cardNode, name, cx, cy, w, h);
    const g = n.addComponent(Graphics);
    fillChamfer(g, 0, -2, w + 3, h + 3, 14, new Color(0, 0, 0, 48));
    fillChamfer(g, 0, 0, w, h, 13, new Color(162, 180, 204, 115));
    fillChamfer(g, 0, 0, w - 4, h - 4, 12, new Color(24, 39, 58, 255));
    strokeChamfer(g, 0, 0, w - 10, h - 10, 10, new Color(255, 255, 255, 18), 1);
    g.lineWidth = 1.5;
    g.strokeColor = new Color(255, 255, 255, 22);
    g.moveTo(-w / 2 + 20, h / 2 - 13);
    g.lineTo(w / 2 - 20, h / 2 - 13);
    g.stroke();
    const font = 19;
    const textW = measureText(label, font, true);
    const arrowW = 16;
    const gap = 7;
    const groupW = textW + (withLeftArrow ? arrowW + gap : 0);
    const left = -groupW / 2;
    if (withLeftArrow) drawArrow(g, left + arrowW / 2, 0, -1, new Color(184, 200, 218, 255));
    const textX = withLeftArrow ? left + arrowW + gap + textW / 2 : 0;
    const l = makeLabel(n, 'Text', textX, 0, textW + 8, 40, font, new Color(201, 213, 228, 255));
    l.isBold = true;
    l.lineHeight = 28;
    l.string = label;
    n.on(Node.EventType.TOUCH_END, onTap);
    return n;
  };

  const makePrimary = (name: string, cx: number, cy: number, w: number, label: string, withRightArrow: boolean, onTap: () => void): Node => {
    const h = NAV_H;
    const n = makeNode(cardNode, name, cx, cy, w, h);
    const g = n.addComponent(Graphics);
    fillChamfer(g, 0, -3, w + 10, h + 10, 17, new Color(0, 0, 0, 60));
    fillChamfer(g, 0, 0, w, h, 13, new Color(246, 209, 139, 255));
    fillChamfer(g, 0, 0, w - 4, h - 4, 12, new Color(232, 184, 102, 255));
    fillChamfer(g, 0, 0, w - 10, h - 18, 10, new Color(243, 206, 136, 255));
    fillChamfer(g, 0, -5, w - 14, h - 36, 9, new Color(226, 176, 94, 255));
    g.lineWidth = 1.5;
    g.strokeColor = new Color(255, 245, 214, 115);
    g.moveTo(-w / 2 + 22, h / 2 - 13);
    g.lineTo(w / 2 - 22, h / 2 - 13);
    g.stroke();
    fillDiamond(g, -w / 2 + 23, 0, 3.2, new Color(86, 52, 14, 150));
    fillDiamond(g, w / 2 - 23, 0, 3.2, new Color(86, 52, 14, 150));
    const font = 23;
    const textW = measureText(label, font, true);
    const arrowW = 17;
    const gap = 8;
    const groupW = textW + (withRightArrow ? gap + arrowW : 0);
    const left = -groupW / 2;
    const l = makeLabel(n, 'Text', left + textW / 2, 0, textW + 10, 42, font, C.darkBtnText);
    l.isBold = true;
    l.lineHeight = 32;
    l.string = label;
    if (withRightArrow) drawArrow(g, left + textW + gap + arrowW / 2, 0, 1, C.darkBtnText);
    n.on(Node.EventType.TOUCH_END, onTap);
    return n;
  };

  if (pages <= 1) {
    // 只有一页：不显示翻页，居中一个返回按钮即可
    makePrimary('BackBtn', 0, navY, 260, backLabel, false, actions.onBack);
    return;
  }

  const leftW = 188;
  const rightW = 204;
  const leftX = -INNER_W / 2 + leftW / 2;
  const rightX = INNER_W / 2 - rightW / 2;

  if (pages === 2) {
    // 两页：完全对齐效果图 —— 第 1 页「返回篝火 / 下一页」，第 2 页「上一页 / 返回篝火」
    if (isFirst) {
      makeSecondary('BackBtn', leftX, navY, leftW, backLabel, true, actions.onBack);
      makePrimary('NextBtn', rightX, navY, rightW, '下一页', true, () => actions.onPage(page + 1));
    } else {
      makeSecondary('PrevBtn', leftX, navY, leftW, '上一页', true, () => actions.onPage(page - 1));
      makePrimary('BackBtn', rightX, navY, rightW, backLabel, false, actions.onBack);
    }
  } else {
    // 3 页及以上：左右固定为「返回 / 下一页(或上一页)」，中间页码两侧带可点箭头，保证任意页都能返回与翻页
    if (isLast) {
      makeSecondary('PrevBtn', leftX, navY, leftW, '上一页', true, () => actions.onPage(page - 1));
      makePrimary('BackBtn', rightX, navY, rightW, backLabel, false, actions.onBack);
    } else {
      makeSecondary('BackBtn', leftX, navY, leftW, backLabel, true, actions.onBack);
      makePrimary('NextBtn', rightX, navY, rightW, '下一页', true, () => actions.onPage(page + 1));
    }
    const pagerCx = (leftX + leftW / 2 + rightX - rightW / 2) / 2;
    const mkArrow = (name: string, dx: number, dir: 1 | -1, enabled: boolean, targetPage: number): void => {
      const n = makeNode(cardNode, name, pagerCx + dx, navY, 30, 44);
      const g = n.addComponent(Graphics);
      drawChevron(g, 0, 0, dir, enabled ? new Color(236, 204, 140, 255) : C.pagerDisabled, 2.2);
      if (enabled) n.on(Node.EventType.TOUCH_END, () => actions.onPage(targetPage));
    };
    mkArrow('PrevPage', -54, -1, !isFirst, page - 1);
    mkArrow('NextPage', 54, 1, !isLast, page + 1);
    makeRichRow(
      cardNode,
      'PagerText',
      pagerCx,
      navY,
      [
        { text: '第 ', color: C.pagerText },
        { text: String(page + 1), color: C.pagerNum, bold: true, size: 17 },
        { text: ` / ${pages} 页`, color: C.pagerText },
      ],
      15,
      22,
      { align: 'center', height: 26 },
    );
    return;
  }

  // 两页模式的居中页码：小横条 + 第 x / y 页
  const pagerCx = (leftX + leftW / 2 + rightX - rightW / 2) / 2;
  const pager = makeNode(cardNode, 'Pager', 0, 0, 2, 2);
  const pg = pager.addComponent(Graphics);
  const barY = navY + 9;
  const barGap = 5;
  const activeW = 24;
  const inactiveW = 10;
  const totalW = activeW + inactiveW + barGap;
  let bx = pagerCx - totalW / 2;
  for (let i = 0; i < pages; i += 1) {
    const active = i === page;
    const bw = active ? activeW : inactiveW;
    if (active) {
      fillRoundRect(pg, bx - 2, barY - 3, bw + 4, 6, 3, new Color(244, 210, 140, 34));
      fillRoundRect(pg, bx, barY - 2, bw, 4, 2, C.pagerActive);
    } else {
      fillRoundRect(pg, bx, barY - 2, bw, 4, 2, C.pagerInactive);
    }
    bx += bw + barGap;
  }
  makeRichRow(
    cardNode,
    'PagerText',
    pagerCx,
    navY - 9,
    [
      { text: '第 ', color: C.pagerText },
      { text: String(page + 1), color: C.pagerNum, bold: true, size: 18 },
      { text: ` / ${pages} 页`, color: C.pagerText },
    ],
    16,
    24,
    { align: 'center', height: 26 },
  );
}

export function renderUpgradePicker(
  root: Node,
  bgH: number,
  data: UpgradePickerData,
  actions: UpgradePickerActions,
): Node {
  const stage = makeNode(root, 'UpgradePicker', 0, 0, W, bgH);
  renderBackdrop(stage, bgH);

  const rowCount = Math.max(1, Math.min(4, data.items.length));
  const listH = rowCount * ROW_H + Math.max(0, rowCount - 1) * ROW_GAP;
  const cardH = PAD_TOP + HEADER_H + TITLE_TOP + TITLE_H + ORN_TOP + ORN_H + SUB_TOP + SUB_H + LIST_TOP
    + listH + NAV_TOP + NAV_H + HINT_TOP + HINT_H + PAD_BOTTOM;

  const cardNode = makeNode(stage, 'Card', 0, 0, CARD_W, cardH);
  renderCardFrame(cardNode, cardH);

  const top = cardH / 2 - PAD_TOP;
  const headerY = top - HEADER_H / 2;
  let y = top - HEADER_H;

  y -= TITLE_TOP;
  const titleY = y - TITLE_H / 2;
  y -= TITLE_H;
  const title = makeLabel(cardNode, 'Title', 0, titleY, 460, TITLE_H, TITLE_FONT, C.titleGold);
  title.isBold = true;
  title.lineHeight = 52;
  title.string = '强化卡牌';

  y -= ORN_TOP;
  const ornY = y - ORN_H / 2;
  y -= ORN_H;
  const orn = makeNode(cardNode, 'Ornament', 0, 0, 260, ORN_H);
  const og = orn.addComponent(Graphics);
  og.lineWidth = 1;
  og.strokeColor = new Color(214, 178, 108, 148);
  og.moveTo(-100, ornY);
  og.lineTo(-26, ornY);
  og.stroke();
  og.moveTo(26, ornY);
  og.lineTo(100, ornY);
  og.stroke();
  strokeDiamond(og, -16, ornY, 3.2, new Color(226, 190, 120, 200), 1);
  strokeDiamond(og, 16, ornY, 3.2, new Color(226, 190, 120, 200), 1);
  fillDiamond(og, 0, ornY, 4.4, new Color(251, 229, 174, 255));

  y -= SUB_TOP;
  const subY = y - SUB_H / 2;
  y -= SUB_H;
  makeRichRow(
    cardNode,
    'Subtitle',
    0,
    subY,
    [
      { text: '选择 1 张牌强化，', color: C.body },
      { text: '强化在本局内永久生效', color: C.gold, bold: true },
    ],
    SUB_FONT,
    SUB_H,
    { align: 'center', height: 30 },
  );

  renderHeader(cardNode, headerY, data);

  y -= LIST_TOP;
  data.items.forEach((item, i) => {
    const rowY = y - ROW_H / 2;
    y -= ROW_H + (i < data.items.length - 1 ? ROW_GAP : 0);
    renderRow(cardNode, item, i, rowY, actions);
  });
  if (data.items.length === 0) y -= ROW_H;

  y -= NAV_TOP;
  const navY = y - NAV_H / 2;
  y -= NAV_H;
  renderFooter(cardNode, navY, data, actions);

  y -= HINT_TOP;
  const hintY = y - HINT_H / 2;
  const hint = makeLabel(cardNode, 'Hint', 0, hintY, 520, HINT_H + 6, HINT_FONT, C.hint);
  hint.lineHeight = 22;
  hint.string = '点击卡牌立即强化 · 本次选择不可撤销';

  return stage;
}