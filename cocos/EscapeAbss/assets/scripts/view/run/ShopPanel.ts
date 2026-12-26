/**
 * 商店页（6 货位：5 张卡 + 1 个删卡位）全屏面板。
 * 纯代码绘制（Graphics + Label）；卡面缩略图、费用宝石直接复用项目现有美术，不新增位图：
 *   ArtService.cardFace(id)   → art-p1/card/...（现有卡面）
 *   ArtService.cardCost(cost) → art-main/ui/A2_card_frame/card_cost_gem_N
 * 视觉基准：会话工作区 shop_ui/shop-choice.png（390 宽），按 720 设计宽换算（×1.846）。
 * 由 RunView.renderShop() 挂载；点击动作仍回调 RunView 既有的 buyOffer / showDeletePicker / refreshShopOffers / leaveShop。
 */
import { Color, Graphics, Label, Layers, Node, Sprite, UITransform } from 'cc';
import { ArtService } from '../art/ArtService';
import { getSafeInsets } from '../uiSafeArea';

const W = 720;
const MARGIN = 30;
const CARD_W = W - MARGIN * 2; // 660
const TITLE_H = 58;
const VITALS_H = 104;
const NOTICE_H = 48;
const SLOT_H = 140;
const DEL_H = 128;
const SLOT_GAP = 14;
const BTN_H = 96;
const THUMB_INSET = 22;
const THUMB_W = 86;
const THUMB_H = 100;
const FACE_W = 74;
const FACE_H = 88;
const TEXT_GAP = 20;
const DEL_BADGE = 82;

const C = {
  titleWarm: new Color(248, 236, 220, 255),
  accent: new Color(240, 170, 100, 255),
  chipFill: new Color(255, 206, 96, 36),
  chipBorder: new Color(255, 206, 96, 88),
  chipText: new Color(255, 221, 146, 255),

  vitalFill: new Color(22, 31, 52, 236),
  vitalBorder: new Color(132, 160, 214, 42),
  divider: new Color(150, 172, 214, 40),
  label: new Color(147, 163, 192, 255),
  small: new Color(133, 149, 178, 255),
  valueWhite: new Color(238, 243, 255, 255),
  coin: new Color(255, 221, 146, 255),
  hpAccent: new Color(255, 176, 166, 255),
  deckAccent: new Color(203, 182, 255, 255),

  noticeFill: new Color(245, 205, 120, 20),
  noticeBorder: new Color(245, 205, 120, 46),
  noticeText: new Color(245, 205, 120, 255),

  slotFill: new Color(26, 38, 62, 232),
  slotBorder: new Color(132, 160, 214, 52),
  slotFillPoor: new Color(24, 28, 40, 236),
  slotBorderPoor: new Color(255, 130, 116, 52),
  slotFillSold: new Color(22, 26, 36, 228),
  slotBorderSold: new Color(120, 130, 150, 38),

  text: new Color(241, 245, 255, 255),
  textSold: new Color(118, 128, 143, 255),
  desc: new Color(169, 184, 212, 255),
  descSold: new Color(95, 106, 124, 255),

  thumbFill: new Color(11, 18, 31, 255),
  thumbBorder: new Color(236, 206, 150, 82),
  thumbBorderSold: new Color(140, 150, 170, 46),

  atkChipFill: new Color(255, 120, 106, 31),
  atkChipBorder: new Color(255, 130, 116, 77),
  atkChipText: new Color(255, 179, 168, 255),
  sklChipFill: new Color(110, 160, 255, 36),
  sklChipBorder: new Color(130, 175, 255, 87),
  sklChipText: new Color(188, 211, 255, 255),
  chipOffFill: new Color(255, 255, 255, 10),
  chipOffBorder: new Color(255, 255, 255, 22),
  chipOffText: new Color(118, 128, 143, 255),
  chipOffWarmText: new Color(179, 160, 155, 255),

  priceFill: new Color(255, 206, 96, 31),
  priceBorder: new Color(255, 206, 96, 87),
  priceText: new Color(255, 221, 146, 255),
  priceFillPoor: new Color(255, 120, 106, 31),
  priceBorderPoor: new Color(255, 130, 116, 87),
  priceTextPoor: new Color(255, 176, 166, 255),

  stateSoldFill: new Color(255, 255, 255, 13),
  stateSoldBorder: new Color(255, 255, 255, 26),
  stateSoldText: new Color(133, 144, 162, 255),
  statePoorFill: new Color(255, 120, 106, 28),
  statePoorBorder: new Color(255, 130, 116, 72),
  statePoorText: new Color(255, 179, 168, 255),

  delFill: new Color(58, 36, 33, 234),
  delBorder: new Color(255, 140, 120, 82),
  delFillOff: new Color(36, 28, 28, 236),
  delBorderOff: new Color(255, 130, 116, 56),
  delBadgeFill: new Color(122, 56, 50, 232),
  delBadgeBorder: new Color(255, 140, 128, 60),
  delBadgeFillOff: new Color(255, 255, 255, 14),
  delBadgeBorderOff: new Color(255, 255, 255, 22),
  delText: new Color(255, 238, 228, 255),
  delTextOff: new Color(184, 169, 164, 255),
  delDesc: new Color(217, 182, 174, 255),
  delDescOff: new Color(138, 122, 118, 255),
  delPriceFill: new Color(255, 140, 110, 31),
  delPriceBorder: new Color(255, 140, 110, 87),
  delPriceText: new Color(255, 199, 184, 255),
  delPriceFillOff: new Color(255, 120, 106, 26),
  delPriceBorderOff: new Color(255, 130, 116, 77),
  delPriceTextOff: new Color(255, 176, 166, 255),
  pipUsed: new Color(255, 157, 134, 255),
  pipIdle: new Color(255, 160, 140, 140),
  delIcon: new Color(255, 157, 146, 255),
  delIconOff: new Color(141, 125, 122, 255),

  btnGoFill: new Color(36, 60, 108, 238),
  btnGoBorder: new Color(120, 170, 255, 117),
  btnGoText: new Color(236, 243, 255, 255),
  btnGoSub: new Color(159, 192, 255, 255),
  btnGoIcon: new Color(207, 224, 255, 255),
  btnOffFill: new Color(44, 48, 58, 236),
  btnOffBorder: new Color(140, 150, 170, 44),
  btnOffText: new Color(140, 148, 164, 255),
  btnOffSub: new Color(125, 134, 152, 255),
  btnGhostFill: new Color(58, 66, 84, 238),
  btnGhostBorder: new Color(150, 162, 186, 77),
  btnGhostText: new Color(214, 220, 234, 255),
  scrim: new Color(5, 9, 17, 96),
  fade: new Color(5, 8, 15, 255),
};

export type ShopSlotState = 'ok' | 'poor' | 'full' | 'sold';

export interface ShopPanelOffer {
  id: string;
  name: string;
  type: string;
  cost: number;
  text: string;
  price: number;
  state: ShopSlotState;
}

export interface ShopPanelData {
  coin: number;
  deckCount: number;
  maxDeck: number;
  deleteCount: number;
  maxDeletes: number;
  deletePrice: number;
  deleteEnabled: boolean;
  notice: string;
  offers: ShopPanelOffer[];
  refreshRemaining: number;
  refreshEnabled: boolean;
}

export interface ShopPanelActions {
  onBuy: (index: number) => void;
  onDelete: () => void;
  onRefresh: () => void;
  onLeave: () => void;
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
  l.lineHeight = Math.round(size * 1.3);
  l.color = color;
  l.horizontalAlign = align;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = false;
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

function strokeSetup(g: Graphics, color: Color, width = 1.9): void {
  g.clear();
  g.strokeColor = color;
  g.fillColor = color;
  g.lineWidth = width;
  g.lineCap = Graphics.LineCap.ROUND;
  g.lineJoin = Graphics.LineJoin.ROUND;
}

function makeSprite(parent: Node, name: string, x: number, y: number, w: number, h: number): Sprite {
  const n = node(parent, name, x, y, w, h);
  const sp = n.addComponent(Sprite);
  sp.sizeMode = Sprite.SizeMode.CUSTOM;
  sp.type = Sprite.Type.SIMPLE;
  return sp;
}

/** 异步贴图回填前确认节点/组件仍存活（重绘后面板已销毁）。 */
function aliveSprite(sp: Sprite | null | undefined): sp is Sprite {
  return !!sp && sp.isValid && !!sp.node && sp.node.isValid;
}

/** 估算文本宽度（Label 实际宽度随字体略有出入，用于胶囊/按钮内排布，留有余量）。 */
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

// ---------- 现有矢量图标（Graphics 纯代码绘制，零位图） ----------

function drawCoinIcon(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.circle(0, 0, 10.2);
  g.stroke();
  g.moveTo(0, 5.2);
  g.lineTo(2.9, 0);
  g.lineTo(0, -5.2);
  g.lineTo(-2.9, 0);
  g.close();
  g.stroke();
}

function drawDeckIcon(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.roundRect(-8, -9, 11, 14, 2);
  g.stroke();
  g.roundRect(-4, -6, 11, 14, 2);
  g.stroke();
}

function drawTrashIcon(g: Graphics, color: Color, width = 1.9): void {
  strokeSetup(g, color, width);
  g.moveTo(-8, 5);
  g.lineTo(8, 5);
  g.stroke();
  g.moveTo(-2.5, 5);
  g.lineTo(-2.5, 7.6);
  g.lineTo(2.5, 7.6);
  g.lineTo(2.5, 5);
  g.stroke();
  g.moveTo(-5.6, 5);
  g.lineTo(-4.8, -7.6);
  g.lineTo(4.8, -7.6);
  g.lineTo(5.6, 5);
  g.stroke();
  g.moveTo(-2, 1);
  g.lineTo(-2, -4.5);
  g.stroke();
  g.moveTo(2, 1);
  g.lineTo(2, -4.5);
  g.stroke();
}

function drawPlayIcon(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.circle(0, 0, 8.6);
  g.stroke();
  g.fillColor = color;
  g.moveTo(-2.2, 3.6);
  g.lineTo(3.6, 0);
  g.lineTo(-2.2, -3.6);
  g.close();
  g.fill();
}

// ---------- 局部构件 ----------

/** 右上角的胶囊（自适应宽度），返回左侧/中心信息供后续排布。 */
function pill(
  parent: Node,
  name: string,
  cx: number,
  cy: number,
  w: number,
  h: number,
  r: number,
  fill: Color,
  border: Color,
): { n: Node; g: Graphics } {
  const p = panel(parent, name, cx, cy, w, h);
  fillRound(p.g, w, h, r, fill, border, 2);
  return p;
}

/** 价格胶囊：金币图标 + 数字 + 「枚」，右对齐到 rightX（局部坐标）。 */
function pricePill(
  parent: Node,
  name: string,
  rightX: number,
  cy: number,
  price: number,
  fill: Color,
  border: Color,
  textColor: Color,
): number {
  const numStr = String(price);
  const numFont = 28;
  const unitFont = 18;
  const coin = 26;
  const numW = measureText(numStr, numFont, true);
  const unitW = measureText('枚', unitFont, true);
  const w = 13 + coin + 7 + numW + 5 + unitW + 14;
  const h = 46;
  const cx = rightX - w / 2;
  const p = pill(parent, name, cx, cy, w, h, 23, fill, border);
  const left = -w / 2;
  const icon = panel(p.n, 'Coin', left + 13 + coin / 2, 0, 26, 26);
  drawCoinIcon(icon.g, textColor);
  const num = label(p.n, 'Num', left + 13 + coin + 7, 0, numW + 10, 40, numFont, textColor, Label.HorizontalAlign.LEFT, 0, 0.5);
  num.isBold = true;
  num.lineHeight = 36;
  num.string = numStr;
  const unit = label(p.n, 'Unit', left + 13 + coin + 7 + numW + 5, -1, unitW + 8, 30, unitFont, textColor, Label.HorizontalAlign.LEFT, 0, 0.5);
  unit.isBold = true;
  unit.lineHeight = 24;
  unit.string = '枚';
  return w;
}

/** 状态胶囊（已售出 / 金币不足 / 牌组已满），右对齐到 rightX，返回宽度。 */
function stateChip(
  parent: Node,
  name: string,
  rightX: number,
  cy: number,
  text: string,
  fill: Color,
  border: Color,
  textColor: Color,
): number {
  const font = 19;
  const tw = measureText(text, font, true);
  const w = tw + 34;
  const h = 40;
  const p = pill(parent, name, rightX - w / 2, cy, w, h, 20, fill, border);
  const l = label(p.n, 'Text', 0, 0, w - 10, 30, font, textColor, Label.HorizontalAlign.CENTER);
  l.isBold = true;
  l.lineHeight = 26;
  l.string = text;
  return w;
}

/** 卡片货位（现有卡面缩略图 + 费用宝石 + 名称/类型/描述 + 价格）。 */
function renderOfferSlot(
  root: Node,
  offer: ShopPanelOffer,
  index: number,
  y: number,
  onBuy: (index: number) => void,
): void {
  const state = offer.state;
  const sold = state === 'sold';
  const poor = state === 'poor' || state === 'full';

  const slot = panel(root, `ShopSlot${index}`, 0, y, CARD_W, SLOT_H);
  const fill = sold ? C.slotFillSold : poor ? C.slotFillPoor : C.slotFill;
  const border = sold ? C.slotBorderSold : poor ? C.slotBorderPoor : C.slotBorder;
  fillRound(slot.g, CARD_W, SLOT_H, 30, fill, border, 2);

  // ---- 左：卡面缩略图（现有卡面）+ 左上角费用宝石 ----
  const thumbCx = -CARD_W / 2 + THUMB_INSET + THUMB_W / 2;
  const thumb = panel(slot.n, 'Thumb', thumbCx, 0, THUMB_W, THUMB_H);
  fillRound(thumb.g, THUMB_W, THUMB_H, 16, C.thumbFill, sold ? C.thumbBorderSold : C.thumbBorder, 2);

  const face = makeSprite(thumb.n, 'Face', 0, 0, FACE_W, FACE_H);
  face.color = sold ? new Color(108, 114, 126, 255) : poor ? new Color(198, 202, 210, 255) : Color.WHITE;
  void ArtService.cardFace(offer.id).then((frame) => {
    // 原帧直接赋给 Sprite（子包帧 clone 后会丢贴图尺寸）
    if (frame && aliveSprite(face)) face.spriteFrame = frame;
  });

  const gemX = -THUMB_W / 2 - 11 + 20.5;
  const gemY = THUMB_H / 2 + 11 - 20.5;
  const gem = makeSprite(thumb.n, 'CostGem', gemX, gemY, 41, 41);
  gem.color = sold ? new Color(150, 150, 150, 255) : Color.WHITE;
  void ArtService.cardCost(offer.cost).then((frame) => {
    if (frame && aliveSprite(gem)) gem.spriteFrame = frame;
  });
  const gemNum = label(thumb.n, 'CostNum', gemX, gemY, 36, 34, 22, sold ? new Color(160, 165, 172, 255) : new Color(247, 251, 240, 255), Label.HorizontalAlign.CENTER);
  gemNum.isBold = true;
  gemNum.lineHeight = 28;
  gemNum.enableOutline = true;
  gemNum.outlineColor = new Color(0, 0, 0, 215);
  gemNum.outlineWidth = 2;
  gemNum.string = String(offer.cost);

  // ---- 中：名称 + 类型胶囊 + 描述 ----
  const textLeft = -CARD_W / 2 + THUMB_INSET + THUMB_W + TEXT_GAP; // -202
  const rightEdge = CARD_W / 2 - 22; // 308
  const rowY = SLOT_H / 2 - 19 - 23; // 28
  const nameColor = sold ? C.textSold : C.text;
  const name = label(slot.n, 'Name', textLeft, rowY, 280, 44, 31, nameColor, Label.HorizontalAlign.LEFT, 0, 0.5);
  name.isBold = true;
  name.lineHeight = 40;
  name.string = offer.name;
  const nameW = measureText(offer.name, 31, true);

  const isAttack = offer.type === 'attack';
  const typeText = isAttack ? '攻击' : '技能';
  const typeFont = 18;
  const typeW = measureText(typeText, typeFont, true);
  const typeChipW = typeW + 26;
  const typeChipLeft = textLeft + nameW + 13;
  const typeChip = pill(
    slot.n, 'TypeChip', typeChipLeft + typeChipW / 2, rowY, typeChipW, 34, 17,
    sold ? C.chipOffFill : isAttack ? C.atkChipFill : C.sklChipFill,
    sold ? C.chipOffBorder : isAttack ? C.atkChipBorder : C.sklChipBorder,
  );
  const typeL = label(typeChip.n, 'Text', 0, 0, typeChipW - 8, 28, typeFont, sold ? C.chipOffText : isAttack ? C.atkChipText : C.sklChipText, Label.HorizontalAlign.CENTER);
  typeL.isBold = true;
  typeL.lineHeight = 24;
  typeL.string = typeText;

  // ---- 右：状态胶囊 + 价格胶囊 / 已售出 ----
  let pillRight = rightEdge;
  if (sold) {
    stateChip(slot.n, 'SoldChip', rightEdge, rowY, '已售出', C.stateSoldFill, C.stateSoldBorder, C.stateSoldText);
  } else {
    if (poor) {
      const chipW = stateChip(
        slot.n, 'StateChip', rightEdge, rowY, state === 'full' ? '牌组已满' : '金币不足',
        C.statePoorFill, C.statePoorBorder, C.statePoorText,
      );
      pillRight = rightEdge - chipW - 12;
    }
    pricePill(
      slot.n, 'Price', pillRight, rowY, offer.price,
      poor ? C.priceFillPoor : C.priceFill,
      poor ? C.priceBorderPoor : C.priceBorder,
      poor ? C.priceTextPoor : C.priceText,
    );
  }

  // ---- 描述（一行，超长自动收缩） ----
  const desc = label(slot.n, 'Desc', textLeft, -21, rightEdge - textLeft, 36, 23, sold ? C.descSold : C.desc, Label.HorizontalAlign.LEFT, 0, 0.5);
  desc.lineHeight = 32;
  desc.string = offer.text;

  // 已售出不可点；金币不足 / 牌组已满仍可点，由 buyOffer 给出提示（沿用原行为）
  if (!sold) slot.n.on(Node.EventType.TOUCH_END, () => onBuy(index));
}

/** 删卡位（暖红主题卡片）：第 N 次 + 进度点 + 价格；不可用时置灰并显示原因。 */
function renderDeleteSlot(
  root: Node,
  data: ShopPanelData,
  y: number,
  onDelete: () => void,
): void {
  const enabled = data.deleteEnabled;
  const soldOut = data.deleteCount >= data.maxDeletes;
  const poor = !soldOut && data.deletePrice > data.coin;

  const slot = panel(root, 'ShopSlotDelete', 0, y, CARD_W, DEL_H);
  fillRound(slot.g, CARD_W, DEL_H, 30, enabled ? C.delFill : C.delFillOff, enabled ? C.delBorder : C.delBorderOff, 2);

  // 垃圾桶徽章
  const badgeCx = -CARD_W / 2 + THUMB_INSET + DEL_BADGE / 2; // -267
  const badge = panel(slot.n, 'Badge', badgeCx, 0, DEL_BADGE, DEL_BADGE);
  fillRound(
    badge.g, DEL_BADGE, DEL_BADGE, 24,
    enabled ? C.delBadgeFill : C.delBadgeFillOff,
    enabled ? C.delBadgeBorder : C.delBadgeBorderOff,
    2,
  );
  const icon = panel(badge.n, 'TrashIcon', 0, -1, 48, 48);
  icon.n.setScale(2.4, 2.4, 1);
  drawTrashIcon(icon.g, enabled ? C.delIcon : C.delIconOff);

  const textLeft = -CARD_W / 2 + THUMB_INSET + DEL_BADGE + 22; // -204
  const rightEdge = CARD_W / 2 - 22; // 308
  const rowY = DEL_H / 2 - 19 - 23; // 22

  const name = label(slot.n, 'Name', textLeft, rowY, 200, 44, 31, enabled ? C.delText : C.delTextOff, Label.HorizontalAlign.LEFT, 0, 0.5);
  name.isBold = true;
  name.lineHeight = 40;
  name.string = '删卡位';
  const nameW = measureText('删卡位', 31, true);

  const times = Math.min(data.deleteCount + 1, data.maxDeletes);
  const chipText = `第 ${times} 次`;
  const chipFont = 18;
  const chipTextW = measureText(chipText, chipFont, true);
  const chipW = chipTextW + 26;
  const chipLeft = textLeft + nameW + 13;
  const chip = pill(
    slot.n, 'TimesChip', chipLeft + chipW / 2, rowY, chipW, 34, 17,
    enabled ? C.chipFill : C.chipOffFill,
    enabled ? C.chipBorder : C.chipOffBorder,
  );
  const chipL = label(chip.n, 'Text', 0, 0, chipW - 8, 28, chipFont, enabled ? C.chipText : C.chipOffWarmText, Label.HorizontalAlign.CENTER);
  chipL.isBold = true;
  chipL.lineHeight = 24;
  chipL.string = chipText;

  // 右：不可用时显示原因胶囊；价格胶囊始终展示
  let pillRight = rightEdge;
  if (!enabled) {
    const reason = soldOut ? `已删满 ${data.maxDeletes} 次` : poor ? '金币不足' : '';
    if (reason) {
      const w = stateChip(slot.n, 'StateChip', rightEdge, rowY, reason, C.statePoorFill, C.statePoorBorder, C.statePoorText);
      pillRight = rightEdge - w - 12;
    }
  }
  pricePill(
    slot.n, 'Price', pillRight, rowY, data.deletePrice,
    enabled ? C.delPriceFill : C.delPriceFillOff,
    enabled ? C.delPriceBorder : C.delPriceBorderOff,
    enabled ? C.delPriceText : C.delPriceTextOff,
  );

  // 可删除时：在次数胶囊右侧画 3 个进度点（已删 = 实心）
  if (enabled) {
    const pips = panel(slot.n, 'Pips', chipLeft + chipW + 10 + 30, rowY, 72, 14);
    for (let i = 0; i < data.maxDeletes; i += 1) {
      const px = -30 + i * 17;
      pips.g.circle(px, 0, 5.5);
      if (i < data.deleteCount) {
        pips.g.fillColor = C.pipUsed;
        pips.g.fill();
      } else {
        pips.g.lineWidth = 1.6;
        pips.g.strokeColor = C.pipIdle;
        pips.g.stroke();
      }
    }
  }

  const desc = label(
    slot.n, 'Desc', textLeft, -27, rightEdge - textLeft, 36, 23,
    enabled ? C.delDesc : C.delDescOff, Label.HorizontalAlign.LEFT, 0, 0.5,
  );
  desc.lineHeight = 32;
  desc.string = '从牌组永久删 1 张，价格每次 +50，最多 3 次';

  if (enabled) slot.n.on(Node.EventType.TOUCH_END, () => onDelete());
}

/**
 * 挂载商店面板；返回根节点（调用方负责销毁）。
 * 版式：标题 → 资产条（金币/牌组/删卡）→ 提示条 → 5 个卡面货位 + 删卡位 → 底部渐变 + 双按钮。
 */
export function renderShopPanel(
  parent: Node,
  bgH: number,
  data: ShopPanelData,
  actions: ShopPanelActions,
): Node {
  const root = node(parent, 'ShopPanelRoot', 0, 0, W, bgH);
  const safe = getSafeInsets();
  const topY = bgH / 2;

  // 全屏压暗：保证列表文字在现有地图背景上可读
  const scrim = panel(root, 'Scrim', 0, 0, W, bgH);
  scrim.g.fillColor = C.scrim;
  scrim.g.rect(-W / 2, -bgH / 2, W, bgH);
  scrim.g.fill();

  // 自上而下的流式游标（设计像素，从屏幕顶部计）
  let cursor = safe.top + 6;
  const take = (h: number, gap: number): number => {
    const centerY = topY - cursor - h / 2;
    cursor += h + gap;
    return centerY;
  };

  // ---------- 标题：左侧暖色竖条 + 「商店」+ 金色「6 货位」胶囊 ----------
  const titleY = take(TITLE_H, 12);
  const leftX = -W / 2 + MARGIN;
  const accent = panel(root, 'TitleBar', leftX + 3, titleY, 6, 40);
  fillRound(accent.g, 6, 40, 3, C.accent, null);
  const title = label(root, 'Title', leftX + 6 + 18, titleY, 220, 60, 50, C.titleWarm, Label.HorizontalAlign.LEFT, 0, 0.5);
  title.isBold = true;
  title.lineHeight = 58;
  title.string = '商店';
  const titleW = measureText('商店', 50, true);
  const slotText = `${data.offers.length + 1} 货位`;
  const slotTextW = measureText(slotText, 20, true);
  const slotChipW = slotTextW + 30;
  const slotChipLeft = leftX + 6 + 18 + titleW + 16;
  const slotChip = pill(root, 'SlotChip', slotChipLeft + slotChipW / 2, titleY + 2, slotChipW, 38, 15, C.chipFill, C.chipBorder);
  const slotL = label(slotChip.n, 'Text', 0, 0, slotChipW - 8, 30, 20, C.chipText, Label.HorizontalAlign.CENTER);
  slotL.isBold = true;
  slotL.lineHeight = 26;
  slotL.string = slotText;

  // ---------- 资产条：金币 / 牌组 / 删卡（三栏，无广告栏） ----------
  const vitalsY = take(VITALS_H, 12);
  const vitals = panel(root, 'Vitals', 0, vitalsY, CARD_W, VITALS_H);
  fillRound(vitals.g, CARD_W, VITALS_H, 26, C.vitalFill, C.vitalBorder, 2);
  const innerPadX = 15;
  const colW = (CARD_W - innerPadX * 2) / 3; // 210
  const cols = [
    { key: 'coin', label: '金币', value: `${data.coin}`, small: '', valueColor: C.coin, iconColor: C.coin },
    { key: 'deck', label: '牌组', value: `${data.deckCount}`, small: `/ ${data.maxDeck} 张`, valueColor: C.valueWhite, iconColor: C.deckAccent },
    { key: 'del', label: '删卡', value: `${data.deleteCount}`, small: `/ ${data.maxDeletes} 次`, valueColor: C.hpAccent, iconColor: C.hpAccent },
  ];
  const labelY = VITALS_H / 2 - 16 - 12; // 24
  const valueY = VITALS_H / 2 - 16 - 24 - 8 - 17; // -13
  cols.forEach((col, i) => {
    const colLeft = -CARD_W / 2 + innerPadX + i * colW;
    if (i > 0) {
      const divH = VITALS_H - 36;
      const dv = panel(vitals.n, `VDiv${i}`, colLeft, 0, 2, divH);
      dv.g.fillColor = C.divider;
      dv.g.rect(-1, -divH / 2, 2, divH);
      dv.g.fill();
    }
    const contentX = colLeft + (i === 0 ? 22 : 30);
    const icon = panel(vitals.n, `Icon_${col.key}`, contentX + 12, labelY, 24, 24);
    icon.n.setScale(1.05, 1.05, 1);
    if (col.key === 'coin') drawCoinIcon(icon.g, col.iconColor);
    else if (col.key === 'deck') drawDeckIcon(icon.g, col.iconColor);
    else drawTrashIcon(icon.g, col.iconColor, 1.8);
    const lab = label(vitals.n, `Label_${col.key}`, contentX + 24 + 9, labelY, 120, 28, 20, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
    lab.isBold = true;
    lab.lineHeight = 26;
    lab.string = col.label;
    const valW = measureText(col.value, 33, true);
    const val = label(vitals.n, `Value_${col.key}`, contentX, valueY, valW + 16, 42, 33, col.valueColor, Label.HorizontalAlign.LEFT, 0, 0.5);
    val.isBold = true;
    val.lineHeight = 38;
    val.string = col.value;
    if (col.small) {
      const sm = label(vitals.n, `Small_${col.key}`, contentX + valW + 5, valueY - 2, 150, 32, 20, C.small, Label.HorizontalAlign.LEFT, 0, 0.5);
      sm.isBold = true;
      sm.lineHeight = 26;
      sm.string = col.small;
    }
  });

  // ---------- 提示条（金色胶囊，动态提示复用同一位置） ----------
  const noticeY = take(NOTICE_H, 14);
  const noticeText = data.notice;
  const noticeFont = 21;
  const noticeTw = Math.min(CARD_W - 24, measureText(noticeText, noticeFont, false));
  const noticeW = Math.max(160, noticeTw + 46);
  const notice = pill(root, 'Notice', 0, noticeY, noticeW, NOTICE_H, 18, C.noticeFill, C.noticeBorder);
  const noticeL = label(notice.n, 'Text', 0, 0, noticeW - 22, 36, noticeFont, C.noticeText, Label.HorizontalAlign.CENTER);
  noticeL.lineHeight = 30;
  noticeL.string = noticeText;

  // ---------- 货位列表：5 张卡（现有卡面）+ 1 个删卡位 ----------
  data.offers.forEach((offer, i) => {
    const slotY = topY - cursor - SLOT_H / 2;
    cursor += SLOT_H + SLOT_GAP;
    renderOfferSlot(root, offer, i, slotY, actions.onBuy);
  });
  const delY = topY - cursor - DEL_H / 2;
  cursor += DEL_H;
  renderDeleteSlot(root, data, delY, actions.onDelete);

  // ---------- 底部：渐变遮罩 + 主按钮（看广告刷新）+ 次按钮（离开商店） ----------
  const btnBottomY = -bgH / 2 + Math.max(24, safe.bottom - 12);
  const btnCenterY = btnBottomY + BTN_H / 2;
  const fadeTop = btnBottomY + BTN_H + 44;
  const fadeH = fadeTop + bgH / 2;
  const bands = 12;
  const bandH = fadeH / bands;
  const fade = panel(root, 'BottomFade', 0, 0, W, bgH);
  for (let i = 0; i < bands; i += 1) {
    const a = Math.round(232 * Math.pow((i + 1) / bands, 1.8));
    fade.g.fillColor = new Color(5, 8, 15, a);
    fade.g.rect(-W / 2, fadeTop - (i + 1) * bandH, W, bandH + 0.8);
    fade.g.fill();
  }

  const gap = 18;
  const primaryW = 375;
  const ghostW = CARD_W - primaryW - gap; // 267
  const primaryCx = -CARD_W / 2 + primaryW / 2;
  const ghostCx = CARD_W / 2 - ghostW / 2;

  // 主按钮：看广告刷新货位（N/3）
  const canRefresh = data.refreshEnabled;
  const primary = panel(root, 'RefreshShop', primaryCx, btnCenterY, primaryW, BTN_H);
  fillRound(primary.g, primaryW, BTN_H, 28, canRefresh ? C.btnGoFill : C.btnOffFill, canRefresh ? C.btnGoBorder : C.btnOffBorder, 2);
  const mainText = '看广告刷新货位';
  const cntText = `（${data.refreshRemaining}/3）`;
  const mainFont = 27;
  const cntFont = 22;
  const mainW = measureText(mainText, mainFont, true);
  const cntW = measureText(cntText, cntFont, true);
  const iconW = 33;
  const totalW = iconW + 11 + mainW + 2 + cntW;
  const contentStart = -totalW / 2;
  const playIcon = panel(primary.n, 'PlayIcon', contentStart + iconW / 2, 0, iconW, iconW);
  drawPlayIcon(playIcon.g, canRefresh ? C.btnGoIcon : C.btnOffSub);
  const mainLabel = label(primary.n, 'Text', contentStart + iconW + 11, 0, mainW + 10, 40, mainFont, canRefresh ? C.btnGoText : C.btnOffText, Label.HorizontalAlign.LEFT, 0, 0.5);
  mainLabel.isBold = true;
  mainLabel.lineHeight = 36;
  mainLabel.string = mainText;
  const cntLabel = label(primary.n, 'Count', contentStart + iconW + 11 + mainW + 2, -1, cntW + 10, 34, cntFont, canRefresh ? C.btnGoSub : C.btnOffSub, Label.HorizontalAlign.LEFT, 0, 0.5);
  cntLabel.isBold = true;
  cntLabel.lineHeight = 28;
  cntLabel.string = cntText;
  if (canRefresh) primary.n.on(Node.EventType.TOUCH_END, () => actions.onRefresh());

  // 次按钮：离开商店
  const ghost = panel(root, 'LeaveShop', ghostCx, btnCenterY, ghostW, BTN_H);
  fillRound(ghost.g, ghostW, BTN_H, 28, C.btnGhostFill, C.btnGhostBorder, 2);
  const leaveL = label(ghost.n, 'Text', 0, 0, ghostW - 20, 42, 28, C.btnGhostText, Label.HorizontalAlign.CENTER);
  leaveL.isBold = true;
  leaveL.lineHeight = 36;
  leaveL.string = '离开商店';
  ghost.n.on(Node.EventType.TOUCH_END, () => actions.onLeave());

  return root;
}