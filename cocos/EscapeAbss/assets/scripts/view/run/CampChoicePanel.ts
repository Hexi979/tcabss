/**
 * 篝火（休整节点）二选一全屏面板。
 * 纯代码绘制（Graphics + Label），不依赖外部贴图，不增加图集/包体；
 * 由 RunView 在 campOpen 时挂载，强化选牌仍走通用 overlay。
 *
 * 视觉基准：会话工作区 camp_ui/camp-choice.png（390 宽），整体按 720 设计宽换算。
 * 坐标约定与 StartChoicePanel 一致：左对齐文本 anchorX=0，x 为文本左边缘。
 */
import { Color, Graphics, Label, Layers, Node, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';

const W = 720;

const C = {
  text: new Color(241, 245, 255, 255),
  titleWarm: new Color(246, 226, 208, 255),
  sub: new Color(169, 184, 212, 255),
  eyebrow: new Color(154, 169, 200, 255),
  hint: new Color(138, 152, 182, 255),
  lineWarm: new Color(235, 180, 140, 128),

  vitalsFill: new Color(24, 33, 54, 235),
  vitalsBorder: new Color(132, 160, 214, 40),
  divider: new Color(150, 172, 214, 56),
  label: new Color(147, 163, 192, 255),
  hpNum: new Color(255, 176, 166, 255),
  hpBarSlot: new Color(255, 255, 255, 22),
  hpBar: new Color(239, 106, 94, 255),
  hpChipFill: new Color(255, 120, 106, 30),
  hpChipBorder: new Color(255, 130, 116, 74),
  hpChipText: new Color(255, 179, 168, 255),
  deckNum: new Color(238, 244, 252, 255),
  deckChipFill: new Color(160, 130, 255, 30),
  deckChipBorder: new Color(170, 140, 255, 74),
  deckChipText: new Color(216, 200, 255, 255),

  healFill: new Color(58, 38, 34, 235),
  healBorder: new Color(255, 158, 110, 92),
  healBadgeFill: new Color(255, 120, 106, 52),
  healBadgeBorder: new Color(255, 150, 120, 70),
  healIcon: new Color(255, 176, 166, 255),
  healTagFill: new Color(255, 120, 106, 30),
  healTagBorder: new Color(255, 130, 116, 74),
  healTagText: new Color(255, 179, 168, 255),
  healGoFill: new Color(255, 150, 100, 38),
  healGoBorder: new Color(255, 170, 120, 80),

  upFill: new Color(52, 45, 30, 235),
  upBorder: new Color(255, 206, 120, 70),
  upBadgeFill: new Color(255, 206, 96, 44),
  upBadgeBorder: new Color(255, 214, 130, 66),
  upIcon: new Color(255, 221, 146, 255),
  upTagFill: new Color(255, 206, 96, 28),
  upTagBorder: new Color(255, 206, 96, 66),
  upTagText: new Color(255, 221, 146, 255),
  upGoFill: new Color(255, 206, 96, 34),
  upGoBorder: new Color(255, 214, 130, 70),

  goIcon: new Color(255, 224, 196, 255),
};

export interface CampChoiceData {
  hp: number;
  maxHp: number;
  deckCount: number;
  /** 代码口径的固定回血量（maxHp 的 20%） */
  healRaw: number;
  /** 受上限钳制后的实际回复量 */
  healActual: number;
  upgradable: boolean;
}

export interface CampChoiceActions {
  onHeal: () => void;
  onUpgrade: () => void;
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
      // 中心最亮、边缘平滑到 0；指数偏小让中间过渡更宽，近似 CSS radial-gradient。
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

function drawFire(g: Graphics): void {
  // Cocos y 轴向上：火焰尖在上方（+y），底部圆腹在下方。
  strokeSetup(g, new Color(255, 190, 122, 255), 2);
  g.moveTo(0, 13);
  g.bezierCurveTo(-8, 7, -9, 0, -4, -5);
  g.bezierCurveTo(-4, -2, -2, 0, 0, 1);
  g.bezierCurveTo(-1, -4, 2, -8, 4, -12);
  g.bezierCurveTo(9, -6, 9, 1, 5, 6);
  g.bezierCurveTo(4, 10, 2, 12, 0, 13);
  g.close();
  g.fillColor = new Color(255, 146, 66, 224);
  g.fill();
  g.stroke();

  g.fillColor = new Color(255, 228, 164, 255);
  g.moveTo(0, 8);
  g.bezierCurveTo(-4, 4, -4, 0, -1, -3);
  g.bezierCurveTo(-1, -1, 0, 0, 1, 1);
  g.bezierCurveTo(1, -2, 3, -4, 3, -6);
  g.bezierCurveTo(5, -2, 4, 3, 2, 6);
  g.bezierCurveTo(1, 8, 0, 8, 0, 8);
  g.close();
  g.fill();
}

function drawHeart(g: Graphics, color: Color, withPlus: boolean): void {
  // 正心：尖端朝下（-y），两个圆弧瓣在上方。
  strokeSetup(g, color, 1.9);
  g.moveTo(0, -10);
  g.bezierCurveTo(-11, -2, -11, 5, -6.5, 7.5);
  g.bezierCurveTo(-3.5, 9, -1, 7, 0, 4.5);
  g.bezierCurveTo(1, 7, 3.5, 9, 6.5, 7.5);
  g.bezierCurveTo(11, 5, 11, -2, 0, -10);
  g.close();
  g.stroke();
  if (withPlus) {
    g.moveTo(0, -3);
    g.lineTo(0, 3);
    g.moveTo(-3, 0);
    g.lineTo(3, 0);
    g.stroke();
  }
}

function drawDeck(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.roundRect(-6.5, -9, 13, 17, 2.5);
  g.stroke();
  g.roundRect(-2.5, -11, 13, 17, 2.5);
  g.stroke();
}

function drawUpgrade(g: Graphics, color: Color): void {
  strokeSetup(g, color, 1.9);
  g.roundRect(-8, -10, 16, 20, 2.5);
  g.stroke();
  // 向上箭头：尖端在 +y。
  g.moveTo(0, -4);
  g.lineTo(0, 3.4);
  g.moveTo(-3.6, 0.4);
  g.lineTo(0, 4);
  g.lineTo(3.6, 0.4);
  g.stroke();
}

function drawChevron(g: Graphics, color: Color): void {
  strokeSetup(g, color, 2.6);
  g.moveTo(-4, -7);
  g.lineTo(3, 0);
  g.lineTo(-4, 7);
  g.stroke();
}

/** 小胶囊（chip）：底板 + 居中文字，返回宽度 */
function makeChip(
  parent: Node,
  name: string,
  cx: number,
  cy: number,
  text: string,
  fill: Color,
  border: Color,
  textColor: Color,
  width = 132,
  height = 40,
  fontSize = 19,
): void {
  const chip = panel(parent, name, cx, cy, width, height);
  fillRound(chip.g, width, height, height / 2, fill, border, 1.5);
  const l = label(chip.n, 'Text', 0, 0, width - 12, height, fontSize, textColor, Label.HorizontalAlign.CENTER);
  l.isBold = true;
  l.string = text;
}

/**
 * 挂载篝火选择页；返回根节点（调用方负责销毁）。
 * 内容按固定块高自上而下流式排列，再整体垂直居中，适配不同屏高。
 */
export function renderCampChoice(
  parent: Node,
  bgH: number,
  data: CampChoiceData,
  actions: CampChoiceActions,
): Node {
  const root = node(parent, 'CampChoiceRoot', 0, 0, W, bgH);

  // 背景：深色 + 顶部冷光 + 篝火暖光 + 底部环境光
  const bg = panel(root, 'Bg', 0, 0, W, bgH);
  bg.g.fillColor = new Color(7, 11, 19, 255);
  bg.g.rect(-W / 2, -bgH / 2, W, bgH);
  bg.g.fill();
  const topY = bgH / 2;
  // 径向纹理边缘 alpha 为 0，可放心使用大半径；暖光集中在上半部，还原稿的暖棕氛围。
  glowBlob(root, 'GlowTop', 0, topY - 180, 440, new Color(74, 110, 178, 26));
  glowBlob(root, 'GlowFire', 0, topY - 360, 430, new Color(255, 146, 84, 48));
  glowBlob(root, 'GlowWarmR', W / 2 - 80, -bgH / 2 + 220, 320, new Color(255, 138, 76, 10));
  glowBlob(root, 'GlowBlueL', -W / 2 + 60, -bgH / 2 + 180, 340, new Color(84, 140, 255, 12));

  // 流式内容组（子节点 y 为负，从 group 顶部向下）
  const group = node(root, 'CampGroup', 0, 0, W, 1200);
  let cursor = 0;
  const block = (h: number, gap: number): number => {
    const y = -cursor - h / 2;
    cursor += h + gap;
    return y;
  };

  // ---------- 篝火徽标（外发光 + 径向暖底 + 描边 + 火苗，分层叠加） ----------
  const FIRE_H = 150;
  const fireY = block(FIRE_H, 52);
  glowBlob(group, 'FireHalo', 0, fireY, 128, new Color(255, 140, 70, 66));
  glowBlob(group, 'FireDisc', 0, fireY, 72, new Color(255, 158, 92, 96));
  const ring = panel(group, 'FireRing', 0, fireY, 140, 140);
  ring.g.clear();
  ring.g.lineWidth = 2;
  ring.g.strokeColor = new Color(255, 192, 134, 104);
  ring.g.circle(0, 0, 69);
  ring.g.stroke();
  const fireIcon = panel(group, 'FireIcon', 0, fireY + 2, 64, 64);
  fireIcon.n.setScale(2.5, 2.5, 1);
  drawFire(fireIcon.g);

  // ---------- 标题 + 分隔线 ----------
  const TITLE_H = 64;
  const titleY = block(TITLE_H, 18);
  const title = label(group, 'Title', 0, titleY, 420, TITLE_H, 50, C.titleWarm, Label.HorizontalAlign.CENTER);
  title.isBold = true;
  title.string = '篝火';
  const titleHalfW = 78;
  for (const sx of [-1, 1]) {
    const ln = panel(group, `TitleLine${sx}`, sx * (titleHalfW + 56), titleY, 88, 2);
    ln.g.fillColor = C.lineWarm;
    ln.g.rect(-44, -1, 88, 2);
    ln.g.fill();
  }

  // ---------- 描述 ----------
  const DESC_H = 46;
  const descY = block(DESC_H, 32);
  const desc = label(group, 'Desc', 0, descY, 620, DESC_H, 23, C.sub, Label.HorizontalAlign.CENTER);
  desc.string = '火光让你稍作喘息。二选一，选定后立即继续前进。';

  // ---------- 生命 / 牌组 状态卡 ----------
  const VITALS_H = 200;
  const vitalsY = block(VITALS_H, 30);
  const vitals = panel(group, 'Vitals', 0, vitalsY, W - 80, VITALS_H);
  fillRound(vitals.g, W - 80, VITALS_H, 30, C.vitalsFill, C.vitalsBorder, 1.8);

  const cardW = W - 80; // 640
  const padX = 32;
  const leftX = -cardW / 2 + padX;

  // 左列：生命
  const hpLabelY = 62;
  const hpLabel = label(vitals.n, 'HpLabel', leftX + 26, hpLabelY, 200, 28, 21, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
  hpLabel.isBold = true;
  hpLabel.string = '生命';
  const hpIcon = panel(vitals.n, 'HpIcon', leftX + 10, hpLabelY, 22, 22);
  hpIcon.n.setScale(1.05, 1.05, 1);
  drawHeart(hpIcon.g, C.hpNum, false);

  const hpNum = label(vitals.n, 'HpNum', leftX, 20, 260, 46, 40, C.hpNum, Label.HorizontalAlign.LEFT, 0, 0.5);
  hpNum.isBold = true;
  hpNum.string = `${data.hp}`;
  const hpMax = label(vitals.n, 'HpMax', leftX + String(data.hp).length * 25 + 8, 16, 140, 34, 23, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
  hpMax.string = `/ ${data.maxHp}`;

  const BAR_W = 268;
  const BAR_H = 14;
  const barCx = leftX + BAR_W / 2;
  const barY = -26;
  const barSlot = panel(vitals.n, 'HpBarSlot', barCx, barY, BAR_W, BAR_H);
  fillRound(barSlot.g, BAR_W, BAR_H, BAR_H / 2, C.hpBarSlot, null);
  const pct = Math.max(0, Math.min(1, data.maxHp > 0 ? data.hp / data.maxHp : 0));
  const fillW = Math.max(BAR_H, BAR_W * pct);
  const barFill = panel(vitals.n, 'HpBarFill', leftX + fillW / 2, barY, fillW, BAR_H);
  fillRound(barFill.g, fillW, BAR_H, BAR_H / 2, C.hpBar, null);

  const hpChipText = data.hp >= data.maxHp ? '生命已满' : `可回复 +${data.healActual}`;
  makeChip(vitals.n, 'HpChip', leftX + 78, -70, hpChipText, C.hpChipFill, C.hpChipBorder, C.hpChipText, 156, 38, 19);

  // 分隔线
  const div = panel(vitals.n, 'Divider', 12, 0, 2, 124);
  div.g.fillColor = C.divider;
  div.g.rect(-1, -62, 2, 124);
  div.g.fill();

  // 右列：牌组
  const deckX = 52;
  const deckLabel = label(vitals.n, 'DeckLabel', deckX + 26, hpLabelY, 200, 28, 21, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
  deckLabel.isBold = true;
  deckLabel.string = '牌组';
  const deckIcon = panel(vitals.n, 'DeckIcon', deckX + 10, hpLabelY, 22, 22);
  deckIcon.n.setScale(1.05, 1.05, 1);
  drawDeck(deckIcon.g, C.deckChipText);

  const deckNum = label(vitals.n, 'DeckNum', deckX, 20, 220, 46, 40, C.deckNum, Label.HorizontalAlign.LEFT, 0, 0.5);
  deckNum.isBold = true;
  deckNum.string = `${data.deckCount}`;
  const deckUnit = label(vitals.n, 'DeckUnit', deckX + String(data.deckCount).length * 25 + 8, 16, 80, 34, 23, C.label, Label.HorizontalAlign.LEFT, 0, 0.5);
  deckUnit.string = '张';

  makeChip(
    vitals.n, 'DeckChip', deckX + 84, -62,
    data.upgradable ? '有可强化牌' : '已全部强化',
    C.deckChipFill, C.deckChipBorder, C.deckChipText, 168, 38, 19,
  );

  // ---------- 两张行动卡 ----------
  const CARD_W = W - 80;
  const CARD_H = 182;
  const CARD_GAP = 26;
  const cardLeft = -CARD_W / 2;
  const padXc = 30;
  const badgeCx = cardLeft + padXc + 46;
  const txtLeft = cardLeft + padXc + 92 + 26;
  const goCx = CARD_W / 2 - padXc - 28;

  const buildActionCard = (
    name: string,
    tag: string,
    line1: string,
    line2: string,
    kind: 'heal' | 'up',
    y: number,
    onClick: () => void,
  ): void => {
    const isHeal = kind === 'heal';
    const card = panel(group, `Action_${kind}`, 0, y, CARD_W, CARD_H);
    fillRound(
      card.g, CARD_W, CARD_H, 30,
      isHeal ? C.healFill : C.upFill,
      isHeal ? C.healBorder : C.upBorder, 2,
    );
    card.n.on(Node.EventType.TOUCH_END, onClick);

    const badge = panel(card.n, 'Badge', badgeCx, 0, 92, 92);
    fillRound(
      badge.g, 92, 92, 26,
      isHeal ? C.healBadgeFill : C.upBadgeFill,
      isHeal ? C.healBadgeBorder : C.upBadgeBorder, 1.8,
    );
    const icon = panel(badge.n, 'Icon', 0, 0, 48, 48);
    icon.n.setScale(1.7, 1.7, 1);
    if (isHeal) drawHeart(icon.g, C.healIcon, true);
    else drawUpgrade(icon.g, C.upIcon);

    // 名称 + tag
    const NAME_Y = 44;
    const nameL = label(card.n, 'Name', txtLeft, NAME_Y, 220, 42, 32, C.text, Label.HorizontalAlign.LEFT, 0, 0.5);
    nameL.isBold = true;
    nameL.string = name;
    const nameW = name.length * 33;
    const TAG_W = 76;
    const tagCx = txtLeft + nameW + 18 + TAG_W / 2;
    const tagBox = panel(card.n, 'Tag', tagCx, NAME_Y, TAG_W, 40);
    fillRound(
      tagBox.g, TAG_W, 40, 20,
      isHeal ? C.healTagFill : C.upTagFill,
      isHeal ? C.healTagBorder : C.upTagBorder, 1.5,
    );
    const tagL = label(tagBox.n, 'Text', 0, 0, TAG_W - 8, 32, 20, isHeal ? C.healTagText : C.upTagText, Label.HorizontalAlign.CENTER);
    tagL.isBold = true;
    tagL.string = tag;

    // 描述（左上锚点，两行）
    const sub = label(card.n, 'Sub', txtLeft, 16, 392, 80, 23, C.sub, Label.HorizontalAlign.LEFT, 0, 1);
    sub.verticalAlign = Label.VerticalAlign.TOP;
    sub.lineHeight = 36;
    sub.string = `${line1}\n${line2}`;

    // 右侧圆形箭头
    const go = panel(card.n, 'Go', goCx, 0, 56, 56);
    fillRound(
      go.g, 56, 56, 28,
      isHeal ? C.healGoFill : C.upGoFill,
      isHeal ? C.healGoBorder : C.upGoBorder, 1.6,
    );
    const chev = panel(go.n, 'Chevron', 1, 0, 20, 20);
    drawChevron(chev.g, isHeal ? new Color(255, 198, 164, 255) : new Color(255, 224, 160, 255));
  };

  // 卡 1：回血
  const healY = block(CARD_H, CARD_GAP);
  const healLine2 = data.hp >= data.maxHp
    ? '生命已满，休整后继续前进'
    : data.healActual < data.healRaw
      ? `当前缺口 ${data.healActual} 点，超出上限不保留`
      : '超出上限的部分不保留';
  buildActionCard(
    '休整回血', '生存',
    `回复 ${data.healRaw} 点生命（20% 上限）`,
    healLine2,
    'heal', healY,
    () => actions.onHeal(),
  );

  // 卡 2：强化 / 全强化后继续
  const upY = block(CARD_H, 40);
  if (data.upgradable) {
    buildActionCard(
      '强化卡牌', '成长',
      '强化牌组中 1 张牌',
      '本局内永久生效',
      'up', upY,
      () => actions.onUpgrade(),
    );
  } else {
    buildActionCard(
      '继续前进', '完成',
      '牌组已全部强化',
      '离开篝火，继续推进路线',
      'up', upY,
      () => actions.onContinue(),
    );
  }

  // ---------- 底部提示 ----------
  const HINT_H = 36;
  const hintY = block(HINT_H, 0);
  const hint = label(group, 'Hint', 0, hintY, 620, HINT_H, 20, C.hint, Label.HorizontalAlign.CENTER);
  hint.string = '二选一 · 点击卡片即完成休整并继续前进';

  // 整体垂直居中（group 子节点占据 y ∈ [-cursor, 0]）
  group.getComponent(UITransform)!.setContentSize(W, cursor);
  group.setPosition(0, cursor / 2 - 12);

  return root;
}
