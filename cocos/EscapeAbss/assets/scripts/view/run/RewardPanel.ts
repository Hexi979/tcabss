/**
 * 战斗结算 · 奖励卡牌二选一 全屏面板（常规「新增」 / 广告后「强化」两态）。
 * 纯代码绘制（Graphics + Label）；两张待选卡按手牌同款比例直接复用现有美术，零新增位图：
 *   ArtService.cardFrame(id)  → card_frame_{normal|start|special}_9s（九宫格卡框）
 *   ArtService.cardFace(id)   → 现有卡面
 *   ArtService.cardCost(cost) → card_cost_gem_N
 *   ArtService.cardType(t)    → icon_card_type_{attack|skill}
 *   广告角标 → main ui/A1_ui_common/ui_icon_ad_badge
 * 视觉基准：会话工作区 reward_ui/reward-choice.png / reward-states.png（390 宽），按 720 设计宽换算（×1.846）。
 * 由 RunView.renderReward() 挂载；点击动作回调 RunView 既有 addSettlementCard / watchSettlementAd / finishSettlement。
 */
import { Color, Graphics, Label, Layers, Node, Sprite, UITransform } from 'cc';
import { ArtService } from '../art/ArtService';
import { getSafeInsets } from '../uiSafeArea';

const W = 720;
const MARGIN = 18;
const INNER_W = W - MARGIN * 2; // 684
const TILE_GAP = 18;
const TILE_W = (INNER_W - TILE_GAP) / 2; // 333
const TILE_PAD = 15;
const CARD_W = TILE_W - TILE_PAD * 2; // 303
const CARD_H = 478;
const TILE_H = 656;
const TITLE_H = 60;
const VITALS_H = 106;
const NOTICE_H = 48;
const BAR_H = 113;
const BTN_H = 92;

// 卡面内部布局（以卡牌节点中心为原点；比例取自手牌 124×196 的布局）
const FACE_W = 254;
const FACE_H = 274;
const FACE_Y = 48.4;
const GEM_SIZE = 83;
const GEM_X = -105.2;
const GEM_Y = 182.9;
const TYPE_SIZE = 54;
const TYPE_X = 104.5;
const TYPE_Y = 182.4;
const NAME_Y = -104.6;
const COST_Y = -156.3;
const TAG_Y = -206.2;

// 选项卡内部布局（相对 tile 中心）
const CARD_LOCAL_Y = 74;
const EFF_Y = -201;
const CTA_Y = -271;

const C = {
  titleWarm: new Color(248, 236, 220, 255),
  accent: new Color(240, 170, 100, 255),
  chipFill: new Color(255, 206, 96, 36),
  chipBorder: new Color(255, 206, 96, 88),
  chipText: new Color(255, 221, 146, 255),
  chipWarmText: new Color(255, 230, 176, 255),
  chipWarmFill: new Color(255, 206, 96, 66),
  chipWarmBorder: new Color(255, 206, 96, 140),

  vitalFill: new Color(22, 31, 52, 236),
  vitalBorder: new Color(132, 160, 214, 42),
  divider: new Color(150, 172, 214, 40),
  label: new Color(147, 163, 192, 255),
  small: new Color(133, 149, 178, 255),
  valueWhite: new Color(238, 243, 255, 255),
  coin: new Color(255, 221, 146, 255),
  deckAccent: new Color(203, 182, 255, 255),

  noticeFill: new Color(245, 205, 120, 20),
  noticeBorder: new Color(245, 205, 120, 46),
  noticeText: new Color(245, 205, 120, 255),
  noticeTealFill: new Color(110, 220, 190, 20),
  noticeTealBorder: new Color(110, 220, 190, 61),
  noticeTealText: new Color(168, 236, 214, 255),

  tileFill: new Color(26, 38, 63, 236),
  tileBorder: new Color(132, 160, 214, 61),
  tileUpFill: new Color(56, 44, 24, 240),
  tileUpBorder: new Color(255, 206, 96, 102),

  badgeFill: new Color(36, 64, 120, 250),
  badgeBorder: new Color(130, 176, 255, 140),
  badgeText: new Color(207, 228, 255, 255),
  badgeUpFill: new Color(243, 186, 92, 255),
  badgeUpBorder: new Color(255, 236, 190, 217),
  badgeUpText: new Color(58, 38, 6, 255),

  name: new Color(244, 232, 208, 255),
  nameUp: new Color(255, 233, 176, 255),
  outlineDark: new Color(28, 18, 10, 235),
  outlineGem: new Color(20, 14, 8, 235),
  costText: new Color(255, 232, 176, 255),
  tagGold: new Color(246, 224, 166, 255),
  tagUp: new Color(255, 226, 122, 255),
  tagBlock: new Color(166, 238, 210, 255),
  tagDmg: new Color(255, 208, 178, 255),
  gemNum: new Color(247, 251, 240, 255),

  eff: new Color(200, 212, 234, 255),
  effUp: new Color(255, 226, 168, 255),

  ctaFill: new Color(36, 60, 108, 242),
  ctaBorder: new Color(120, 170, 255, 118),
  ctaText: new Color(236, 243, 255, 255),
  ctaIcon: new Color(207, 224, 255, 255),
  ctaUpFill: new Color(110, 78, 28, 244),
  ctaUpBorder: new Color(255, 206, 96, 153),
  ctaUpText: new Color(255, 242, 214, 255),
  ctaUpIcon: new Color(255, 226, 160, 255),

  adFill: new Color(48, 36, 18, 244),
  adBorder: new Color(255, 196, 96, 92),
  adIconFill: new Color(255, 196, 96, 36),
  adIconBorder: new Color(255, 206, 96, 107),
  adIcon: new Color(255, 217, 140, 255),
  adTitle: new Color(255, 226, 168, 255),
  adSub: new Color(194, 171, 132, 255),
  adChipText: new Color(255, 217, 140, 255),
  adChipFill: new Color(255, 206, 96, 31),
  adChipBorder: new Color(255, 206, 96, 82),

  doneFill: new Color(22, 62, 52, 242),
  doneBorder: new Color(110, 220, 190, 92),
  doneIconFill: new Color(110, 220, 190, 36),
  doneIconBorder: new Color(110, 220, 190, 112),
  doneIcon: new Color(143, 240, 212, 255),
  doneTitle: new Color(182, 242, 222, 255),
  doneSub: new Color(134, 184, 169, 255),
  doneChipText: new Color(168, 236, 214, 255),
  doneChipFill: new Color(110, 220, 190, 31),
  doneChipBorder: new Color(110, 220, 190, 87),

  offFill: new Color(30, 34, 44, 236),
  offBorder: new Color(140, 150, 170, 46),
  offIconFill: new Color(255, 255, 255, 14),
  offIconBorder: new Color(255, 255, 255, 26),
  offTitle: new Color(140, 148, 164, 255),
  offSub: new Color(118, 126, 142, 255),
  offIcon: new Color(125, 134, 152, 255),

  hint: new Color(120, 133, 156, 255),
  ghostFill: new Color(56, 64, 80, 240),
  ghostBorder: new Color(150, 162, 186, 77),
  ghostText: new Color(214, 220, 234, 255),
  ghostSub: new Color(214, 220, 234, 152),

  scrim: new Color(5, 9, 17, 96),
  warm: new Color(255, 186, 96, 16),
};

export interface RewardChoiceCard {
  id: string;
  name: string;
  type: string;
  cost: number;
  /** 完整效果描述（如「获得力量 1」） */
  text: string;
  /** 卡面短标签（如「力量 +1」） */
  tag: string;
  upgraded: boolean;
}

export interface RewardPanelData {
  nodeIndex: number;
  /** 本场金币奖励 +N */
  reward: number;
  deckCount: number;
  maxDeck: number;
  /** 广告完成后的强化版二选一 */
  upgraded: boolean;
  /** 非空时替代默认引导文案（广告失败提示等） */
  notice: string;
  choices: RewardChoiceCard[];
  /** 本局广告总计数（总 X/32） */
  adUsed: number;
  /** 是否还能看广告强化 */
  adAvailable: boolean;
  /** 广告不可用原因（展示在置灰广告条副文案） */
  adReason: string;
}

export interface RewardPanelActions {
  onPick: (index: number) => void;
  onAd: () => void;
  onContinue: () => void;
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

function makeSprite(parent: Node, name: string, x: number, y: number, w: number, h: number, sliced = false): Sprite {
  const n = node(parent, name, x, y, w, h);
  const sp = n.addComponent(Sprite);
  sp.sizeMode = Sprite.SizeMode.CUSTOM;
  sp.type = sliced ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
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

// ---------- 矢量图标（24 单位方盒内绘制，节点缩放控制实际尺寸） ----------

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

function drawPlayIcon(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.circle(0, 0, 8.4);
  g.stroke();
  g.fillColor = color;
  g.moveTo(-2.2, 3.6);
  g.lineTo(3.6, 0);
  g.lineTo(-2.2, -3.6);
  g.close();
  g.fill();
}

function drawCheckIcon(g: Graphics, color: Color): void {
  strokeSetup(g, color, 2.4);
  g.moveTo(-7.6, -0.5);
  g.lineTo(-2.2, -6);
  g.lineTo(7.6, 5.4);
  g.stroke();
}

function drawCheckCircleIcon(g: Graphics, color: Color): void {
  strokeSetup(g, color, 2.2);
  g.circle(0, 0, 8.4);
  g.stroke();
  g.moveTo(-4, -0.4);
  g.lineTo(-1, -3.4);
  g.lineTo(4.2, 2.6);
  g.stroke();
}

function drawChevron(g: Graphics, color: Color): void {
  strokeSetup(g, color, 2.4);
  g.moveTo(-3.25, 7.04);
  g.lineTo(3.79, 0);
  g.lineTo(-3.25, -7.04);
  g.stroke();
}

// ---------- 局部构件 ----------

/** 右上角胶囊（自适应宽度）。 */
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

function tagColorFor(tag: string): Color {
  if (tag.indexOf('甲') >= 0) return C.tagBlock;
  if (tag.indexOf('伤害') >= 0 || tag.indexOf('全体') >= 0) return C.tagDmg;
  return C.tagGold;
}

/** 单个选项卡：现有卡框 + 卡面 + 费用宝石 + 类型图标 + 名称/费用/短标签 + 效果描述 + 「选择此牌」。 */
function renderChoiceTile(
  root: Node,
  card: RewardChoiceCard,
  index: number,
  x: number,
  y: number,
  onPick: (index: number) => void,
): void {
  const up = card.upgraded;
  const tile = panel(root, `RewardTile${index}`, x, y, TILE_W, TILE_H);
  fillRound(tile.g, TILE_W, TILE_H, 33, up ? C.tileUpFill : C.tileFill, up ? C.tileUpBorder : C.tileBorder, 2);

  // ---- 卡牌实体（复用 art-main / art-p1 现有美术） ----
  const cardNode = node(tile.n, 'CardVisual', 0, CARD_LOCAL_Y, CARD_W, CARD_H);

  const frame = makeSprite(cardNode, 'Frame', 0, 0, CARD_W, CARD_H, true);
  void ArtService.cardFrame(card.id).then((f) => {
    if (f && aliveSprite(frame)) frame.spriteFrame = f;
  });

  const face = makeSprite(cardNode, 'Face', 0, FACE_Y, FACE_W, FACE_H);
  void ArtService.cardFace(card.id).then((f) => {
    // 原帧直接赋给 Sprite（子包帧 clone 后会丢贴图尺寸）
    if (f && aliveSprite(face)) face.spriteFrame = f;
  });

  const gem = makeSprite(cardNode, 'CostGem', GEM_X, GEM_Y, GEM_SIZE, GEM_SIZE);
  void ArtService.cardCost(card.cost).then((f) => {
    if (f && aliveSprite(gem)) gem.spriteFrame = f;
  });
  const gemNum = label(cardNode, 'CostNum', GEM_X, GEM_Y - 1, GEM_SIZE - 4, 62, 46, C.gemNum, Label.HorizontalAlign.CENTER);
  gemNum.isBold = true;
  gemNum.lineHeight = 54;
  gemNum.enableOutline = true;
  gemNum.outlineColor = C.outlineGem;
  gemNum.outlineWidth = 3;
  gemNum.string = String(card.cost);

  const typeIcon = makeSprite(cardNode, 'TypeIcon', TYPE_X, TYPE_Y, TYPE_SIZE, TYPE_SIZE);
  void ArtService.cardType(card.type).then((f) => {
    if (f && aliveSprite(typeIcon)) typeIcon.spriteFrame = f;
  });

  const nameStr = `${card.name}${card.upgraded ? '+' : ''}`;
  const name = label(cardNode, 'Name', 0, NAME_Y, CARD_W - 10, 58, 50, up ? C.nameUp : C.name, Label.HorizontalAlign.CENTER);
  name.isBold = true;
  name.lineHeight = 56;
  name.enableOutline = true;
  name.outlineColor = C.outlineDark;
  name.outlineWidth = 3;
  name.string = nameStr;

  const costText = label(cardNode, 'CostText', 0, COST_Y, CARD_W - 10, 44, 35, C.costText, Label.HorizontalAlign.CENTER);
  costText.isBold = true;
  costText.lineHeight = 44;
  costText.string = `费用 ${card.cost}`;

  const tagText = card.tag || '';
  const tagColor = up ? C.tagUp : tagColorFor(tagText);
  const tag = label(cardNode, 'Tag', 0, TAG_Y, CARD_W - 10, 48, 39, tagColor, Label.HorizontalAlign.CENTER);
  tag.isBold = true;
  tag.lineHeight = 48;
  tag.enableOutline = true;
  tag.outlineColor = C.outlineDark;
  tag.outlineWidth = 2;
  tag.string = tagText;

  // ---- 效果描述（完整文案） ----
  const eff = label(tile.n, 'Effect', 0, EFF_Y, CARD_W, 36, 25, up ? C.effUp : C.eff, Label.HorizontalAlign.CENTER);
  eff.isBold = true;
  eff.lineHeight = 34;
  eff.string = card.text;

  // ---- 选择按钮 ----
  const cta = panel(tile.n, 'Pick', 0, CTA_Y, CARD_W, 70);
  fillRound(cta.g, CARD_W, 70, 22, up ? C.ctaUpFill : C.ctaFill, up ? C.ctaUpBorder : C.ctaBorder, 2);
  const ctaText = '选择此牌';
  const ctaFont = 26;
  const ctaTextW = measureText(ctaText, ctaFont, true);
  const iconW = 26;
  const gap = 8;
  const startX = -(iconW + gap + ctaTextW) / 2;
  const check = panel(cta.n, 'Check', startX + iconW / 2, 0, iconW, iconW);
  check.n.setScale(iconW / 24, iconW / 24, 1);
  drawCheckIcon(check.g, up ? C.ctaUpIcon : C.ctaIcon);
  const ctaL = label(cta.n, 'Text', startX + iconW + gap, 0, ctaTextW + 20, 40, ctaFont, up ? C.ctaUpText : C.ctaText, Label.HorizontalAlign.LEFT, 0, 0.5);
  ctaL.isBold = true;
  ctaL.lineHeight = 36;
  ctaL.string = ctaText;

  // ---- 顶部徽标：新增 / 强化 ----
  const badgeText = up ? '强化' : '新增';
  const badgeFont = 20;
  const badgeW = measureText(badgeText, badgeFont, true) + 40;
  const badge = pill(
    root, `RewardBadge${index}`, x, y + TILE_H / 2, badgeW, 38, 18,
    up ? C.badgeUpFill : C.badgeFill,
    up ? C.badgeUpBorder : C.badgeBorder,
  );
  const badgeL = label(badge.n, 'Text', 0, 0, badgeW - 8, 30, badgeFont, up ? C.badgeUpText : C.badgeText, Label.HorizontalAlign.CENTER);
  badgeL.isBold = true;
  badgeL.lineHeight = 26;
  badgeL.string = badgeText;

  tile.n.on(Node.EventType.TOUCH_END, () => onPick(index));
}

/** 底部广告/完成/不可用条：看广告强化卡牌（金）→ 广告完成（青）→ 不可用（灰）。 */
function renderBar(root: Node, y: number, data: RewardPanelData, onAd: () => void): void {
  const done = data.upgraded;
  const available = !done && data.adAvailable;
  const bar = panel(root, done ? 'RewardDoneBar' : 'RewardAdBar', 0, y, INNER_W, BAR_H);
  const fill = done ? C.doneFill : available ? C.adFill : C.offFill;
  const border = done ? C.doneBorder : available ? C.adBorder : C.offBorder;
  fillRound(bar.g, INNER_W, BAR_H, 30, fill, border, 2);

  // 左侧图标框
  const boxX = -INNER_W / 2 + 20 + 39;
  const box = panel(bar.n, 'IconBox', boxX, 0, 78, 78);
  fillRound(
    box.g, 78, 78, 24,
    done ? C.doneIconFill : available ? C.adIconFill : C.offIconFill,
    done ? C.doneIconBorder : available ? C.adIconBorder : C.offIconBorder,
    2,
  );
  const icon = panel(box.n, 'Icon', 0, 0, 44, 44);
  icon.n.setScale(44 / 24, 44 / 24, 1);
  if (done) drawCheckCircleIcon(icon.g, C.doneIcon);
  else drawPlayIcon(icon.g, available ? C.adIcon : C.offIcon);

  // 文案块
  const textLeft = -INNER_W / 2 + 20 + 78 + 20; // -224
  const titleY = BAR_H / 2 - 20 - 18.5; // 18
  const subY = titleY - 38.5; // -20.5
  const titleStr = done ? '广告完成 · 已强化为强化版' : '看广告强化卡牌';
  const titleFont = 29;
  const titleW = measureText(titleStr, titleFont, true);
  const title = label(
    bar.n, 'Title', textLeft, titleY, titleW + 30, 40, titleFont,
    done ? C.doneTitle : available ? C.adTitle : C.offTitle, Label.HorizontalAlign.LEFT, 0, 0.5,
  );
  title.isBold = true;
  title.lineHeight = 38;
  title.string = titleStr;

  if (available) {
    // 现有广告角标（art-main/ui/A1_ui_common/ui_icon_ad_badge，80×36 → 62×28）
    const badge = makeSprite(bar.n, 'AdBadge', textLeft + titleW + 12 + 31, titleY, 62, 28);
    void ArtService.frame('main', 'ui/A1_ui_common/ui_icon_ad_badge').then((f) => {
      if (f && aliveSprite(badge)) badge.spriteFrame = f;
    });
  }

  const subStr = done
    ? '两张牌已按强化效果展示，选 1 张加入牌组'
    : available
      ? '先把这两张强化，再选强化版'
      : (data.adReason || '本次广告不可用');
  const sub = label(
    bar.n, 'Sub', textLeft, subY, 400, 30, 20,
    done ? C.doneSub : available ? C.adSub : C.offSub, Label.HorizontalAlign.LEFT, 0, 0.5,
  );
  sub.lineHeight = 28;
  sub.string = subStr;

  // 右侧：总 X/32 胶囊 + 箭头
  const cntStr = `总 ${data.adUsed}/32`;
  const cntFont = 20;
  const cntW = measureText(cntStr, cntFont, true) + 28;
  const rightEdge = INNER_W / 2 - 20;
  const showChevron = done || available;
  const chevronW = 26;
  const cntRight = showChevron ? rightEdge - chevronW - 8 : rightEdge;
  const cnt = pill(
    bar.n, 'Count', cntRight - cntW / 2, 0, cntW, 38, 18,
    done ? C.doneChipFill : available ? C.adChipFill : C.offIconFill,
    done ? C.doneChipBorder : available ? C.adChipBorder : C.offBorder,
  );
  const cntL = label(cnt.n, 'Text', 0, 0, cntW - 6, 30, cntFont, done ? C.doneChipText : available ? C.adChipText : C.offSub, Label.HorizontalAlign.CENTER);
  cntL.isBold = true;
  cntL.lineHeight = 26;
  cntL.string = cntStr;
  if (showChevron) {
    const chev = panel(bar.n, 'Chevron', rightEdge - chevronW / 2, 0, chevronW, chevronW);
    chev.n.setScale(chevronW / 24, chevronW / 24, 1);
    drawChevron(chev.g, done ? C.doneChipText : C.adIcon);
  }

  if (available) bar.n.on(Node.EventType.TOUCH_END, () => onAd());
}

/**
 * 挂载结算奖励面板；返回根节点（调用方负责销毁）。
 * 版式：标题 → 结算资产条（金币 +N / 牌组 x/20）→ 引导胶囊 → 两张待选卡 → 广告/完成条 → 底部「继续前进（不拿牌）」。
 */
export function renderRewardPanel(
  parent: Node,
  bgH: number,
  data: RewardPanelData,
  actions: RewardPanelActions,
): Node {
  const root = node(parent, 'RewardPanelRoot', 0, 0, W, bgH);
  const safe = getSafeInsets();
  const topY = bgH / 2;

  // 全屏压暗：保证面板文字在现有地图背景上可读；强化态再叠一层暖色
  const scrim = panel(root, 'Scrim', 0, 0, W, bgH);
  scrim.g.fillColor = C.scrim;
  scrim.g.rect(-W / 2, -bgH / 2, W, bgH);
  scrim.g.fill();
  if (data.upgraded) {
    scrim.g.fillColor = C.warm;
    scrim.g.rect(-W / 2, -bgH / 2, W, bgH);
    scrim.g.fill();
  }

  let cursor = safe.top + 6;
  const take = (h: number, gap: number): number => {
    const centerY = topY - cursor - h / 2;
    cursor += h + gap;
    return centerY;
  };

  // ---------- 标题：暖色竖条 + 「战斗胜利」+ 节点/强化 胶囊 ----------
  const titleY = take(TITLE_H, 22);
  const leftX = -W / 2 + MARGIN;
  const accent = panel(root, 'TitleBar', leftX + 3, titleY, 6, 40);
  fillRound(accent.g, 6, 40, 3, C.accent, null);
  const title = label(root, 'Title', leftX + 6 + 18, titleY, 260, 60, 50, C.titleWarm, Label.HorizontalAlign.LEFT, 0, 0.5);
  title.isBold = true;
  title.lineHeight = 58;
  title.string = '战斗胜利';
  const titleW = measureText('战斗胜利', 50, true);
  const chipStr = data.upgraded ? '强化卡牌' : `节点 ${data.nodeIndex}`;
  const chipW = measureText(chipStr, 20, true) + 30;
  const chipLeft = leftX + 6 + 18 + titleW + 16;
  const chip = pill(
    root, 'TitleChip', chipLeft + chipW / 2, titleY + 2, chipW, 38, 15,
    data.upgraded ? C.chipWarmFill : C.chipFill,
    data.upgraded ? C.chipWarmBorder : C.chipBorder,
  );
  const chipL = label(chip.n, 'Text', 0, 0, chipW - 8, 30, 20, data.upgraded ? C.chipWarmText : C.chipText, Label.HorizontalAlign.CENTER);
  chipL.isBold = true;
  chipL.lineHeight = 26;
  chipL.string = chipStr;

  // ---------- 结算资产条：金币 +N / 牌组 x/20 张 ----------
  const vitalsY = take(VITALS_H, 17);
  const vitals = panel(root, 'Vitals', 0, vitalsY, INNER_W, VITALS_H);
  fillRound(vitals.g, INNER_W, VITALS_H, 26, C.vitalFill, C.vitalBorder, 2);
  const innerPadX = 15;
  const colW = (INNER_W - innerPadX * 2) / 2; // 327
  const cols = [
    { key: 'coin', label: '金币', value: `${data.reward >= 0 ? '+' : ''}${data.reward}`, small: '', valueColor: C.coin, iconColor: C.coin },
    { key: 'deck', label: '牌组', value: `${data.deckCount}`, small: `/ ${data.maxDeck} 张`, valueColor: C.valueWhite, iconColor: C.deckAccent },
  ];
  const labelY = VITALS_H / 2 - 16 - 12; // 25
  const valueY = VITALS_H / 2 - 16 - 24 - 9 - 17; // -13 → 取 -12
  cols.forEach((col, i) => {
    const colLeft = -INNER_W / 2 + innerPadX + i * colW;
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
    else drawDeckIcon(icon.g, col.iconColor);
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

  // ---------- 引导胶囊（强化态转青色；广告失败等提示复用同一位置） ----------
  const noticeY = take(NOTICE_H, 30);
  const noticeText = data.notice
    || (data.upgraded ? '广告完成，两张常规卡已强化 · 选 1 张强化版加入牌组' : '从两张牌中选 1 张加入本局牌组');
  const noticeTeal = data.upgraded && !data.notice;
  const noticeFont = 21;
  const noticeTw = Math.min(INNER_W - 24, measureText(noticeText, noticeFont, false));
  const noticeW = Math.max(160, noticeTw + 46);
  const notice = pill(
    root, 'Notice', 0, noticeY, noticeW, NOTICE_H, 18,
    noticeTeal ? C.noticeTealFill : C.noticeFill,
    noticeTeal ? C.noticeTealBorder : C.noticeBorder,
  );
  const noticeL = label(notice.n, 'Text', 0, 0, noticeW - 22, 36, noticeFont, noticeTeal ? C.noticeTealText : C.noticeText, Label.HorizontalAlign.CENTER);
  noticeL.lineHeight = 30;
  noticeL.string = noticeText;

  // ---------- 两张待选卡（现有卡框/卡面/宝石/类型图标 + 选择按钮 + 新增/强化徽标） ----------
  const firstTileY = topY - cursor - TILE_H / 2;
  data.choices.slice(0, 2).forEach((card, i) => {
    const tileX = -INNER_W / 2 + TILE_W / 2 + i * (TILE_W + TILE_GAP);
    renderChoiceTile(root, card, i, tileX, firstTileY, actions.onPick);
  });
  cursor += TILE_H + 30;

  // ---------- 看广告强化卡牌 / 广告完成 / 不可用 ----------
  const barY = take(BAR_H, 0);
  renderBar(root, barY, data, actions.onAd);

  // ---------- 底部：渐变遮罩 + 提示 + 「继续前进（不拿牌）」 ----------
  const btnBottomY = -bgH / 2 + Math.max(24, safe.bottom - 12);
  const btnCenterY = btnBottomY + BTN_H / 2;
  const hintY = btnBottomY + BTN_H + 18 + 14;
  const fadeTop = btnBottomY + BTN_H + 70;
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

  const hint = label(root, 'SkipHint', 0, hintY, INNER_W, 28, 20, C.hint, Label.HorizontalAlign.CENTER);
  hint.lineHeight = 28;
  hint.string = '不选牌，直接前往下一节点';

  const btn = panel(root, 'ContinueRun', 0, btnCenterY, INNER_W, BTN_H);
  fillRound(btn.g, INNER_W, BTN_H, 28, C.ghostFill, C.ghostBorder, 2);
  const mainText = '继续前进';
  const subText = '不拿牌';
  const mainFont = 28;
  const subFont = 21;
  const mainW = measureText(mainText, mainFont, true);
  const subW = measureText(subText, subFont, true);
  const gap = 12;
  const startX = -(mainW + gap + subW) / 2;
  const mainL = label(btn.n, 'Text', startX, 0, mainW + 16, 42, mainFont, C.ghostText, Label.HorizontalAlign.LEFT, 0, 0.5);
  mainL.isBold = true;
  mainL.lineHeight = 38;
  mainL.string = mainText;
  const subL = label(btn.n, 'Sub', startX + mainW + gap, -1, subW + 12, 34, subFont, C.ghostSub, Label.HorizontalAlign.LEFT, 0, 0.5);
  subL.isBold = true;
  subL.lineHeight = 28;
  subL.string = subText;
  btn.n.on(Node.EventType.TOUCH_END, () => actions.onContinue());

  return root;
}