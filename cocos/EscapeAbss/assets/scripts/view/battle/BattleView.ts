/**
 * T21 单场战斗的可玩界面（L4 表现层，纯代码搭建，不依赖美术）。
 * 交互严格两段式：点手牌 → 点锁定区（高亮）→ 再点同区确认；技能牌连点两次释放。
 * 只把点击翻译成 Battle 的命令，规则判断全在领域层。
 */
import { Color, Graphics, Label, Layers, Node, Sprite, SpriteFrame, UITransform, view } from 'cc';
import { Battle } from '../../domain/battle/battle';
import { CARD_POOL, DEMO_ENEMIES, LAB_ENEMIES, STARTER_DECK, intentText, makeCard } from '../../domain/battle/cards';
import { makeEnemies } from '../../domain/battle/enemies';
import { effectTags } from '../../domain/battle/effects';
import { ArtService } from '../art/ArtService';
import { AudioService } from '../audio/AudioService';
import { getSafeInsets, layoutHeight } from '../uiSafeArea';

const W = 720;
const H = 1280;
const CARD_W = 124;
const CARD_H = 196;
const ENEMY_W = 204;
const ENEMY_H = 270;
const HP_BAR_W = 188;

function makeNode(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
  const n = new Node(name);
  n.layer = Layers.Enum.UI_2D;
  parent.addChild(n);
  const ui = n.addComponent(UITransform);
  ui.setContentSize(w, h);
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

function makeLabel(parent: Node, name: string, x: number, y: number, w: number, h: number, size: number, color = new Color(230, 236, 245, 255)): Label {
  const n = makeNode(parent, name, x, y, w, h);
  const l = n.addComponent(Label);
  l.fontSize = size;
  l.lineHeight = size + 6;
  l.color = color;
  l.horizontalAlign = Label.HorizontalAlign.CENTER;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = true;
  return l;
}

function makeSprite(parent: Node, name: string, x: number, y: number, w: number, h: number, frame: SpriteFrame | null): Sprite {
  const n = makeNode(parent, name, x, y, w, h);
  const s = n.addComponent(Sprite);
  s.sizeMode = Sprite.SizeMode.CUSTOM;
  s.type = Sprite.Type.SLICED;
  s.spriteFrame = frame;
  return s;
}

function fillRoundBox(g: Graphics, w: number, h: number, radius: number, fill: Color): void {
  g.fillColor = fill;
  g.roundRect(-w / 2, -h / 2, w, h, radius);
  g.fill();
}

function strokeRoundBox(g: Graphics, w: number, h: number, radius: number, color: Color, lineWidth: number): void {
  g.lineWidth = lineWidth;
  g.strokeColor = color;
  g.roundRect(-w / 2, -h / 2, w, h, radius);
  g.stroke();
}

function fillRoundBoxAt(g: Graphics, x: number, y: number, w: number, h: number, radius: number, fill: Color): void {
  g.fillColor = fill;
  g.roundRect(x, y, w, h, radius);
  g.fill();
}

function strokeRoundBoxAt(g: Graphics, x: number, y: number, w: number, h: number, radius: number, color: Color, lineWidth: number): void {
  g.lineWidth = lineWidth;
  g.strokeColor = color;
  g.roundRect(x, y, w, h, radius);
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

function drawHeart(g: Graphics, cx: number, cy: number, s: number, color: Color): void {
  g.fillColor = color;
  g.circle(cx - s * 0.32, cy + s * 0.22, s * 0.42);
  g.fill();
  g.circle(cx + s * 0.32, cy + s * 0.22, s * 0.42);
  g.fill();
  g.fillColor = color;
  g.moveTo(cx - s * 0.68, cy + s * 0.08);
  g.lineTo(cx + s * 0.68, cy + s * 0.08);
  g.lineTo(cx, cy - s * 0.78);
  g.close();
  g.fill();
}

function drawShield(g: Graphics, cx: number, cy: number, s: number, color: Color): void {
  g.fillColor = color;
  g.moveTo(cx, cy + s);
  g.lineTo(cx + s * 0.82, cy + s * 0.55);
  g.lineTo(cx + s * 0.7, cy - s * 0.28);
  g.lineTo(cx, cy - s);
  g.lineTo(cx - s * 0.7, cy - s * 0.28);
  g.lineTo(cx - s * 0.82, cy + s * 0.55);
  g.close();
  g.fill();
}

function drawCrosshair(g: Graphics, cx: number, cy: number, r: number, color: Color): void {
  g.lineWidth = 1.8;
  g.strokeColor = color;
  g.circle(cx, cy, r);
  g.stroke();
  g.lineWidth = 1.4;
  g.moveTo(cx - r - 4, cy);
  g.lineTo(cx - r + 2, cy);
  g.stroke();
  g.moveTo(cx + r - 2, cy);
  g.lineTo(cx + r + 4, cy);
  g.stroke();
  g.moveTo(cx, cy + r - 2);
  g.lineTo(cx, cy + r + 4);
  g.stroke();
  g.moveTo(cx, cy - r - 4);
  g.lineTo(cx, cy - r + 2);
  g.stroke();
}

function drawHourglass(g: Graphics, cx: number, cy: number, color: Color): void {
  g.lineWidth = 2;
  g.strokeColor = color;
  g.moveTo(cx - 8, cy + 10);
  g.lineTo(cx + 8, cy + 10);
  g.stroke();
  g.moveTo(cx - 8, cy - 10);
  g.lineTo(cx + 8, cy - 10);
  g.stroke();
  g.moveTo(cx - 6, cy + 9);
  g.lineTo(cx + 6, cy + 9);
  g.lineTo(cx, cy);
  g.close();
  g.stroke();
  g.moveTo(cx - 6, cy - 9);
  g.lineTo(cx + 6, cy - 9);
  g.lineTo(cx, cy);
  g.close();
  g.stroke();
  g.fillColor = color;
  g.circle(cx, cy - 4, 1.8);
  g.fill();
}

function drawRuneStar(g: Graphics, cx: number, cy: number, outer: number, inner: number, color: Color): void {
  g.fillColor = color;
  g.moveTo(cx, cy + outer);
  g.lineTo(cx + inner, cy + inner);
  g.lineTo(cx + outer, cy);
  g.lineTo(cx + inner, cy - inner);
  g.lineTo(cx, cy - outer);
  g.lineTo(cx - inner, cy - inner);
  g.lineTo(cx - outer, cy);
  g.lineTo(cx - inner, cy + inner);
  g.close();
  g.fill();
}

export interface BattleLaunchOptions {
  /** 外部传入的战斗（爬塔局沿用同一份牌组与血量）；不传则开一局教学战 */
  battle?: Battle;
  /** 结束回调：胜利/失败走结果按钮，主动退出走 quit */
  onFinish?: (result: 'victory' | 'defeat' | 'quit') => void;
}

export class BattleView {
  private root: Node;
  private backdrop: Node;
  private battle: Battle;
  private hudTurnValue: Label;
  private hudHpValue: Label;
  private hudHpFill: Graphics;
  private hudArmorValue: Label;
  private hudEnergyValue: Label;
  private hudDeckValue: Label;
  private hudHandValue: Label;
  private logLabel: Label;
  private enemyPanels: Node[] = [];
  private enemyLive: Node[] = [];
  private enemyEmpty: Node[] = [];
  private enemyArt: Sprite[] = [];
  private enemyNameLabels: Label[] = [];
  private enemyHpLabels: Label[] = [];
  private enemyArmorLabels: Label[] = [];
  private enemyIntentLabels: Label[] = [];
  private zonePanels: Node[] = [];
  private zoneGs: Graphics[] = [];
  private zoneLabels: Label[] = [];
  private handRoot: Node;
  private handCards: Node[] = [];
  private handNameLabels: Label[] = [];
  private handCostLabels: Label[] = [];
  private handCostNumLabels: Label[] = [];
  private handEffectLabels: Label[] = [];
  private handFaces: Sprite[] = [];
  private handFrames: Sprite[] = [];
  private handCosts: Sprite[] = [];
  private handTypes: Sprite[] = [];
  private handOutlines: Sprite[] = [];
  private endTurnLabel: Label;
  private lastPhase: string = '';
  private lastEnergy = -1;
  private finished = false;

  private trace(msg: string): void {
    console.log(`[battle] ${msg}`);
  }

  constructor(parent: Node, private readonly onExit: () => void, private readonly opts: BattleLaunchOptions = {}) {
    // 背景铺满真实可视区（FIXED_WIDTH 后高度常大于 1280，否则底部会露出 HUD）
    const bgH = layoutHeight();
    const safe = getSafeInsets();
    const safeTop = bgH / 2 - safe.top;
    const safeBottom = -bgH / 2 + safe.bottom;
    this.trace(`创建根节点 720x${Math.round(bgH)}`);
    this.backdrop = makeNode(parent, 'BattleBg', 0, 0, W, bgH);
    // 不透明底色打底：无地图贴图（模拟器/弱设备）时也不会透出路线页或首页按钮
    const bgFill = makeNode(this.backdrop, 'BattleBgFill', 0, 0, W, bgH);
    const fillG = bgFill.addComponent(Graphics);
    fillG.fillColor = new Color(12, 16, 24, 255);
    fillG.rect(-W / 2, -bgH / 2, W, bgH);
    fillG.fill();
    const artW = Math.round((bgH * 750) / 1334);
    const bgArt = makeNode(this.backdrop, 'BattleBgArt', 0, 0, artW, bgH);
    const bgs = bgArt.addComponent(Sprite);
    bgs.sizeMode = Sprite.SizeMode.CUSTOM;
    bgs.type = Sprite.Type.SIMPLE;
    bgs.color = new Color(142, 158, 182, 255);
    void ArtService.bg('map').then((frame) => {
      if (!frame || !this.backdrop.isValid || !bgArt.isValid || !bgs.isValid) return;
      bgs.spriteFrame = frame;
    });
    const shade = makeNode(this.backdrop, 'BattleBgShade', 0, 0, W, bgH);
    const sg = shade.addComponent(Graphics);
    sg.fillColor = new Color(4, 8, 14, 44);
    sg.rect(-W / 2, -bgH / 2, W, bgH);
    sg.fill();
    // 底部压暗，托住手牌与结束回合按钮；顶部轻压暗，保留月亮和塔尖
    for (let i = 0; i < 7; i += 1) {
      const alpha = Math.round(132 * (1 - i / 7));
      sg.fillColor = new Color(4, 8, 13, alpha);
      sg.rect(-W / 2, -bgH / 2 + i * 44, W, 45);
      sg.fill();
    }
    for (let i = 0; i < 3; i += 1) {
      const alpha = Math.round(70 * (1 - i / 3));
      sg.fillColor = new Color(4, 8, 13, alpha);
      sg.rect(-W / 2, bgH / 2 - (i + 1) * 40, W, 41);
      sg.fill();
    }
    this.root = makePanel(parent, 'BattleRoot', 0, 0, W, bgH, new Color(12, 16, 24, 30));
    this.trace('构造 Battle');
    this.battle = opts.battle ?? new Battle({ enemies: DEMO_ENEMIES, deck: STARTER_DECK, seed: Date.now() % 100000 });
    this.trace(`开局 手牌=${this.battle.state.hand.length} 能量=${this.battle.state.player.energy} 玩家血=${this.battle.state.player.hp}`);
    void AudioService.playBgm('bgm_battle');

    const ivory = new Color(244, 233, 210, 255);
    const gold = new Color(232, 200, 136, 255);

    // ---------- 顶部 HUD ----------
    const hud = makeNode(this.root, 'BattleHud', 0, safeTop - 41, 692, 82);
    const hg = hud.addComponent(Graphics);
    fillRoundBox(hg, 692, 82, 16, new Color(9, 16, 26, 236));
    fillRoundBox(hg, 668, 22, 10, new Color(105, 135, 165, 14));
    strokeRoundBox(hg, 692, 82, 16, new Color(172, 142, 88, 175), 1.4);
    strokeRoundBox(hg, 682, 72, 12, new Color(255, 238, 190, 38), 1);

    // 回合徽章
    const turnBadge = makeNode(hud, 'HudTurnBadge', -306, 0, 64, 64);
    const tg = turnBadge.addComponent(Graphics);
    tg.fillColor = new Color(196, 162, 98, 20);
    tg.circle(0, 0, 31);
    tg.fill();
    tg.fillColor = new Color(54, 43, 24, 255);
    tg.circle(0, 0, 27);
    tg.fill();
    tg.lineWidth = 2.2;
    tg.strokeColor = gold;
    tg.circle(0, 0, 27);
    tg.stroke();
    tg.lineWidth = 1;
    tg.strokeColor = new Color(255, 236, 180, 85);
    tg.circle(0, 0, 21);
    tg.stroke();
    const turnCaption = makeLabel(turnBadge, 'Caption', 0, 10, 54, 18, 13, new Color(232, 208, 152, 255));
    turnCaption.lineHeight = 16;
    turnCaption.string = '回合';
    this.hudTurnValue = makeLabel(turnBadge, 'HudTurnValue', 0, -9, 54, 30, 24, new Color(255, 246, 224, 255));
    this.hudTurnValue.isBold = true;

    // 血量与护甲
    drawHeart(hg, -262, 16, 9, new Color(228, 122, 110, 255));
    this.hudHpValue = makeLabel(hud, 'HudHpValue', -198, 17, 104, 26, 21, ivory);
    this.hudHpValue.horizontalAlign = Label.HorizontalAlign.LEFT;
    fillRoundBoxAt(hg, -264, -5, HP_BAR_W, 10, 5, new Color(20, 31, 45, 255));
    strokeRoundBoxAt(hg, -264, -5, HP_BAR_W, 10, 5, new Color(110, 132, 150, 140), 1);
    const hpFill = makeNode(hud, 'HudHpFill', -264, 0, HP_BAR_W, 10);
    this.hudHpFill = hpFill.addComponent(Graphics);
    drawShield(hg, -262, -20, 8, new Color(148, 196, 226, 255));
    this.hudArmorValue = makeLabel(hud, 'HudArmorValue', -198, -20, 104, 22, 16, new Color(204, 220, 236, 255));
    this.hudArmorValue.horizontalAlign = Label.HorizontalAlign.LEFT;

    // 能量球
    const orb = makeNode(hud, 'HudEnergyOrb', 0, 5, 60, 60);
    const og = orb.addComponent(Graphics);
    og.fillColor = new Color(64, 210, 188, 22);
    og.circle(0, 0, 29);
    og.fill();
    og.fillColor = new Color(14, 58, 64, 255);
    og.circle(0, 0, 24);
    og.fill();
    og.fillColor = new Color(26, 106, 106, 255);
    og.circle(0, 0, 19);
    og.fill();
    og.fillColor = new Color(110, 224, 205, 75);
    og.circle(-5, 6, 10);
    og.fill();
    og.lineWidth = 1.8;
    og.strokeColor = new Color(128, 224, 206, 235);
    og.circle(0, 0, 24);
    og.stroke();
    og.lineWidth = 1;
    og.strokeColor = new Color(255, 236, 176, 85);
    og.circle(0, 0, 20);
    og.stroke();
    this.hudEnergyValue = makeLabel(orb, 'HudEnergyValue', 0, 2, 50, 36, 24, new Color(255, 248, 224, 255));
    this.hudEnergyValue.isBold = true;
    const energyCaption = makeLabel(hud, 'EnergyCaption', 0, -29, 60, 18, 13, new Color(206, 194, 160, 255));
    energyCaption.lineHeight = 16;
    energyCaption.string = '能量';

    // 牌堆 / 手牌图标与计数
    fillRoundBoxAt(hg, 116, 8, 20, 22, 3, new Color(38, 54, 72, 255));
    strokeRoundBoxAt(hg, 116, 8, 20, 22, 3, new Color(206, 182, 128, 200), 1.2);
    fillRoundBoxAt(hg, 122, 4, 20, 24, 3, new Color(24, 38, 54, 255));
    strokeRoundBoxAt(hg, 122, 4, 20, 24, 3, new Color(226, 200, 146, 235), 1.4);
    fillDiamond(hg, 132, 16, 4, new Color(208, 180, 124, 200));
    this.hudDeckValue = makeLabel(hud, 'HudDeckValue', 128, -13, 96, 22, 16, new Color(204, 220, 236, 255));
    fillRoundBoxAt(hg, 236, 4, 11, 22, 2, new Color(24, 38, 54, 255));
    strokeRoundBoxAt(hg, 236, 4, 11, 22, 2, new Color(206, 182, 128, 200), 1.1);
    fillRoundBoxAt(hg, 243, 7, 11, 22, 2, new Color(24, 38, 54, 255));
    strokeRoundBoxAt(hg, 243, 7, 11, 22, 2, new Color(226, 200, 146, 235), 1.2);
    fillRoundBoxAt(hg, 250, 4, 11, 22, 2, new Color(24, 38, 54, 255));
    strokeRoundBoxAt(hg, 250, 4, 11, 22, 2, new Color(206, 182, 128, 200), 1.1);
    this.hudHandValue = makeLabel(hud, 'HudHandValue', 248, -13, 96, 22, 16, new Color(204, 220, 236, 255));

    // 退出按钮
    const exit = makeNode(this.root, 'Exit', -W / 2 + 84, safeTop - 112, 120, 44);
    const exg = exit.addComponent(Graphics);
    fillRoundBox(exg, 120, 44, 11, new Color(10, 18, 28, 232));
    strokeRoundBox(exg, 120, 44, 11, new Color(172, 144, 92, 195), 1.4);
    exg.lineWidth = 2;
    exg.strokeColor = new Color(230, 214, 176, 255);
    exg.moveTo(-27, 0);
    exg.lineTo(-44, 0);
    exg.stroke();
    exg.moveTo(-37, 7);
    exg.lineTo(-44, 0);
    exg.lineTo(-37, -7);
    exg.stroke();
    const exitLabel = makeLabel(exit, 'Text', 10, 0, 78, 36, 21, ivory);
    exitLabel.string = '退出';
    exit.on(Node.EventType.TOUCH_END, () => this.finish('quit'), this);

    // ---------- 敌人战区（3 列） ----------
    const laneX = [-218, 0, 218];
    const enemyY = safeTop - 281;
    const zoneY = safeTop - 442;
    for (let i = 0; i < 3; i += 1) {
      const card = makeNode(this.root, `Enemy${i}`, laneX[i], enemyY, ENEMY_W, ENEMY_H);
      const cg = card.addComponent(Graphics);
      fillRoundBox(cg, ENEMY_W + 6, ENEMY_H + 6, 18, new Color(210, 170, 98, 16));
      fillRoundBox(cg, ENEMY_W, ENEMY_H, 15, new Color(14, 23, 36, 242));
      fillRoundBox(cg, ENEMY_W - 14, 48, 10, new Color(110, 140, 170, 16));
      strokeRoundBox(cg, ENEMY_W, ENEMY_H, 15, new Color(196, 166, 112, 205), 1.6);
      strokeRoundBox(cg, ENEMY_W - 8, ENEMY_H - 8, 12, new Color(255, 238, 190, 42), 1);
      // 属性图标与意图底板画在卡底图上，空位状态由 Empty 组整体覆盖
      drawHeart(cg, -70, 86, 9, new Color(228, 122, 110, 255));
      drawShield(cg, 22, 86, 8, new Color(148, 196, 226, 255));
      fillRoundBoxAt(cg, -92, -124, 184, 36, 9, new Color(34, 22, 20, 235));
      strokeRoundBoxAt(cg, -92, -124, 184, 36, 9, new Color(196, 128, 84, 180), 1.1);

      const live = makeNode(card, 'Live', 0, 0, ENEMY_W, ENEMY_H);
      const art = makeSprite(live, 'Art', 0, -4, 176, 150, null);
      const nameLabel = makeLabel(live, 'Name', 0, 114, 184, 28, 21, new Color(246, 230, 194, 255));
      nameLabel.isBold = true;
      nameLabel.enableOutline = true;
      nameLabel.outlineColor = new Color(22, 16, 10, 230);
      nameLabel.outlineWidth = 1;
      nameLabel.lineHeight = 26;
      const hpLabel = makeLabel(live, 'Hp', -28, 86, 72, 22, 16, new Color(228, 236, 246, 255));
      hpLabel.lineHeight = 20;
      const armorLabel = makeLabel(live, 'Armor', 52, 86, 58, 22, 16, new Color(204, 220, 236, 255));
      armorLabel.lineHeight = 20;
      const intentLabel = makeLabel(live, 'Intent', 0, -106, 176, 30, 18, new Color(255, 224, 190, 255));
      intentLabel.lineHeight = 22;

      const empty = makeNode(card, 'Empty', 0, 0, ENEMY_W, ENEMY_H);
      const eg = empty.addComponent(Graphics);
      fillRoundBox(eg, ENEMY_W - 4, ENEMY_H - 4, 14, new Color(9, 16, 27, 236));
      strokeRoundBox(eg, ENEMY_W - 4, ENEMY_H - 4, 14, new Color(94, 118, 142, 138), 1.4);
      strokeRoundBox(eg, ENEMY_W - 12, ENEMY_H - 12, 10, new Color(255, 238, 190, 28), 1);
      eg.lineWidth = 1.3;
      eg.strokeColor = new Color(104, 132, 156, 140);
      eg.circle(0, -6, 24);
      eg.stroke();
      drawRuneStar(eg, 0, -6, 19, 4.5, new Color(88, 114, 138, 135));
      const emptyText = makeLabel(empty, 'EmptyText', 0, -68, 180, 30, 20, new Color(182, 196, 214, 235));
      emptyText.string = `空位 ${i + 1}`;
      empty.active = false;

      void ArtService.frame('main', 'ui/A1_ui_common/ui_corner_deco').then((frame) => {
        if (!frame || !card.isValid) return;
        const ox = ENEMY_W / 2 - 15;
        const oy = ENEMY_H / 2 - 15;
        const corners: Array<[number, number, number]> = [
          [-ox, oy, 0],
          [ox, oy, -90],
          [ox, -oy, 180],
          [-ox, -oy, 90],
        ];
        corners.forEach(([cx, cy, angle], idx) => {
          const n = makeNode(card, `Corner${idx}`, cx, cy, 24, 24);
          n.angle = angle;
          const s = n.addComponent(Sprite);
          s.sizeMode = Sprite.SizeMode.CUSTOM;
          s.type = Sprite.Type.SIMPLE;
          s.spriteFrame = frame;
          s.color = new Color(228, 200, 146, 200);
        });
      });

      const zone = makeNode(this.root, `Zone${i}`, laneX[i], zoneY, ENEMY_W, 36);
      const zg = zone.addComponent(Graphics);
      const zl = makeLabel(zone, 'Text', 0, 0, 154, 34, 19, new Color(236, 228, 206, 255));
      zl.lineHeight = 23;

      card.on(Node.EventType.TOUCH_END, () => this.tapZone(i), this);
      zone.on(Node.EventType.TOUCH_END, () => this.tapZone(i), this);

      this.enemyPanels.push(card);
      this.enemyLive.push(live);
      this.enemyEmpty.push(empty);
      this.enemyArt.push(art);
      this.enemyNameLabels.push(nameLabel);
      this.enemyHpLabels.push(hpLabel);
      this.enemyArmorLabels.push(armorLabel);
      this.enemyIntentLabels.push(intentLabel);
      this.zonePanels.push(zone);
      this.zoneGs.push(zg);
      this.zoneLabels.push(zl);
    }

    // ---------- 战斗记录面板 ----------
    const handY = safeBottom + 264;
    const logY = handY + 179;
    const logPanel = makeNode(this.root, 'BattleLogPanel', 0, logY, 640, 118);
    const lg = logPanel.addComponent(Graphics);
    fillRoundBox(lg, 640, 118, 10, new Color(7, 13, 22, 218));
    strokeRoundBox(lg, 640, 118, 10, new Color(162, 134, 86, 160), 1.2);
    fillRoundBoxAt(lg, -309, -40, 3, 80, 1.5, new Color(86, 214, 174, 230));
    // 卷轴小图标
    fillRoundBoxAt(lg, -291, 28, 14, 20, 2, new Color(232, 204, 142, 235));
    lg.lineWidth = 1;
    lg.strokeColor = new Color(86, 60, 30, 210);
    lg.moveTo(-287, 41);
    lg.lineTo(-281, 41);
    lg.stroke();
    lg.moveTo(-287, 36);
    lg.lineTo(-281, 36);
    lg.stroke();
    const logTitle = makeLabel(logPanel, 'LogTitle', -166, 39, 196, 24, 18, new Color(240, 214, 156, 255));
    logTitle.horizontalAlign = Label.HorizontalAlign.LEFT;
    logTitle.isBold = true;
    logTitle.string = '战斗记录';
    this.logLabel = makeLabel(logPanel, 'Log', 0, -18, 584, 66, 16, new Color(178, 226, 206, 255));
    this.logLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
    this.logLabel.verticalAlign = Label.VerticalAlign.TOP;
    this.logLabel.lineHeight = 20;
    this.logLabel.enableWrapText = false;

    // ---------- 手牌 ----------
    this.handRoot = makeNode(this.root, 'Hand', 0, handY, 700, 230);

    // ---------- 结束回合按钮 ----------
    const endY = safeBottom + 80;
    const endBtn = makeNode(this.root, 'EndTurn', 0, endY, 320, 66);
    const endG = endBtn.addComponent(Graphics);
    fillRoundBox(endG, 336, 82, 18, new Color(70, 190, 150, 22));
    fillRoundBox(endG, 328, 74, 15, new Color(60, 150, 120, 16));
    fillRoundBox(endG, 320, 66, 14, new Color(16, 36, 44, 255));
    fillRoundBox(endG, 310, 56, 11, new Color(24, 64, 60, 255));
    fillRoundBox(endG, 292, 20, 8, new Color(90, 180, 150, 30));
    strokeRoundBox(endG, 320, 66, 14, new Color(232, 196, 116, 255), 2.2);
    strokeRoundBox(endG, 310, 56, 10, new Color(255, 242, 196, 82), 1);
    drawHourglass(endG, -112, 0, new Color(232, 202, 140, 255));
    fillDiamond(endG, -36, 0, 3.5, new Color(246, 214, 142, 200));
    fillDiamond(endG, 130, 0, 3.5, new Color(246, 214, 142, 200));
    this.endTurnLabel = makeLabel(endBtn, 'Text', 10, 0, 220, 50, 27, new Color(255, 247, 224, 255));
    this.endTurnLabel.isBold = true;
    this.endTurnLabel.enableOutline = true;
    this.endTurnLabel.outlineColor = new Color(8, 30, 26, 255);
    this.endTurnLabel.outlineWidth = 1.4;
    this.endTurnLabel.string = '结束回合';
    endBtn.on(Node.EventType.TOUCH_END, () => this.endTurn(), this);

    this.refresh();
  }

  private tapZone(zone: number): void {
    const card = this.battle.selectedCard;
    if (card && card.target !== 'enemy') {
      // 技能牌不需要选区：忽略这次点按，牌仍保持选中
      this.trace(`点区 ${zone + 1} 被忽略：${card.name} 是技能牌，无需选区`);
      return;
    }
    const r = this.battle.selectZone(zone);
    const s = this.battle.state;
    this.trace(`点区 ${zone + 1} 牌=${card?.name ?? '无'} ok=${r.ok}${r.reason ? ` 原因=${r.reason}` : ''} 能量=${s.player.energy} 阶段=${s.phase} 敌血=${s.enemies.map((e) => e.hp).join('/')}`);
    if (r.ok && card) {
      void AudioService.sfx('sfx_card_play');
      if (card.type === 'attack') void AudioService.sfx('sfx_attack');
      else void AudioService.sfx(effectTags(card).join(' ').includes('甲') ? 'sfx_block' : 'sfx_buff');
    }
    this.refresh();
  }

  private tapCard(index: number): void {
    const r = this.battle.selectCard(index);
    const s = this.battle.state;
    const card = s.hand[index];
    this.trace(`点牌 #${index} ${card?.name ?? '空'} ok=${r.ok}${r.reason ? ` 原因=${r.reason}` : ''} 选中=${s.selection.handIndex} 能量=${s.player.energy}`);
    if (r.ok) void AudioService.sfx('sfx_ui_click');
    this.refresh();
  }

  private endTurn(): void {
    if (this.battle.state.phase !== 'player') {
      // 胜负已分：按钮文案是“胜利/失败 · 退出”，点它就该关界面
      const result = this.battle.state.phase === 'victory' ? 'victory' : 'defeat';
      this.trace(`点击结果按钮，退出战斗（${result}）`);
      this.finish(result);
      return;
    }
    const beforeHp = this.battle.state.player.hp;
    const r = this.battle.endTurn();
    const s = this.battle.state;
    this.trace(`结束回合 ok=${r.ok} 回合=${s.turn} 玩家血=${s.player.hp} 护甲=${s.player.armor} 敌血=${s.enemies.map((e) => e.hp).join('/')} 阶段=${s.phase}`);
    void AudioService.sfx('sfx_card_draw');
    if (s.phase !== 'victory' && s.phase !== 'defeat' && s.player.hp < beforeHp) void AudioService.sfx('sfx_hurt');
    this.refresh();
  }

  private rebuildHand(): void {
    const hand = this.battle.state.hand;
    // 手牌槽位复用：最多 5 个固定节点，只更新文本/颜色/位置。
    // 之前每次点牌都 removeAllChildren + 新建牌面，长局会不断堆积旧 Label 纹理。
    while (this.handCards.length < hand.length) {
      const index = this.handCards.length;
      const panel = makeNode(this.handRoot, `Card${index}`, 0, 0, CARD_W, CARD_H);
      const bg = panel.addComponent(Graphics);
      fillRoundBox(bg, CARD_W, CARD_H, 10, new Color(20, 27, 38, 235));
      const outline = makeSprite(panel, 'Outline', 0, 0, CARD_W + 8, CARD_H + 8, null);
      outline.node.active = false;
      // 卡框是不透底的整卡底图，必须先画框再画卡面，否则卡面会被棕色框心盖住。
      const frame = makeSprite(panel, 'Frame', 0, 0, CARD_W, CARD_H, null);
      const face = makeSprite(panel, 'Face', 0, 20, 104, 112, null);
      const cost = makeSprite(panel, 'Cost', -43, 75, 34, 34, null);
      const type = makeSprite(panel, 'Type', 43, 75, 22, 22, null);
      const nameLabel = makeLabel(panel, 'Name', 0, -43, 112, 26, 21, new Color(244, 232, 208, 255));
      nameLabel.isBold = true;
      nameLabel.enableOutline = true;
      nameLabel.outlineColor = new Color(28, 18, 10, 235);
      nameLabel.outlineWidth = 1;
      nameLabel.lineHeight = 24;
      const costNumLabel = makeLabel(panel, 'CostNum', -43, 74, 30, 28, 20, new Color(255, 250, 232, 255));
      costNumLabel.isBold = true;
      costNumLabel.enableOutline = true;
      costNumLabel.outlineColor = new Color(20, 14, 8, 235);
      costNumLabel.outlineWidth = 1.2;
      costNumLabel.lineHeight = 24;
      costNumLabel.string = '0';
      const costLabel = makeLabel(panel, 'CostText', 0, -64, 112, 20, 16, new Color(255, 232, 176, 255));
      costLabel.lineHeight = 19;
      const effectLabel = makeLabel(panel, 'Effect', 0, -84, 112, 22, 18, new Color(226, 236, 248, 255));
      effectLabel.lineHeight = 21;
      panel.on(Node.EventType.TOUCH_END, () => {
        const liveIndex = this.handCards.indexOf(panel);
        if (liveIndex >= 0) this.tapCard(liveIndex);
      }, this);
      this.handCards.push(panel);
      this.handOutlines.push(outline);
      this.handFaces.push(face);
      this.handFrames.push(frame);
      this.handCosts.push(cost);
      this.handTypes.push(type);
      this.handNameLabels.push(nameLabel);
      this.handCostNumLabels.push(costNumLabel);
      this.handCostLabels.push(costLabel);
      this.handEffectLabels.push(effectLabel);
    }

    const gap = 10;
    const totalW = hand.length * CARD_W + Math.max(0, hand.length - 1) * gap;
    const startX = -totalW / 2 + CARD_W / 2;
    const angles = [4, 2, 0, -2, -4];
    const arcs = [-6, 0, 6, 0, -6];
    this.handCards.forEach((panel, i) => {
      const card = hand[i];
      panel.active = !!card;
      if (!card) return;
      const selected = this.battle.state.selection.handIndex === i;
      const angle = selected ? 0 : (angles[i] ?? 0);
      const arc = arcs[i] ?? 0;
      panel.setPosition(startX + i * (CARD_W + gap), arc + (selected ? 16 : 0));
      panel.angle = angle;
      const sc = selected ? 1.04 : 1;
      panel.setScale(sc, sc);
      const g = panel.getComponent(Graphics)!;
      g.clear();
      fillRoundBox(g, CARD_W, CARD_H, 10, selected ? new Color(42, 58, 40, 235) : new Color(20, 27, 38, 235));
      this.handOutlines[i].node.active = selected;
      void ArtService.cardFace(card.id).then((frame) => {
        if (frame && this.handFaces[i]?.node.isValid) this.handFaces[i].spriteFrame = frame;
      });
      void ArtService.cardFrame(card.id).then((frame) => {
        if (frame && this.handFrames[i]?.node.isValid) this.handFrames[i].spriteFrame = frame;
      });
      const cost = this.battle.costOf(card);
      void ArtService.cardCost(cost).then((frame) => {
        if (frame && this.handCosts[i]?.node.isValid) this.handCosts[i].spriteFrame = frame;
      });
      void ArtService.cardType(card.type).then((frame) => {
        if (frame && this.handTypes[i]?.node.isValid) this.handTypes[i].spriteFrame = frame;
      });
      if (selected) {
        void ArtService.selectedOutline().then((frame) => {
          if (frame && this.handOutlines[i]?.node.isValid) this.handOutlines[i].spriteFrame = frame;
        });
      }
      const nameLabel = this.handNameLabels[i];
      nameLabel.string = `${card.name}${card.upgraded ? '+' : ''}`;
      nameLabel.color = selected ? new Color(255, 236, 162, 255) : new Color(244, 232, 208, 255);
      this.handCostNumLabels[i].string = `${cost}`;
      this.handCostLabels[i].string = cost < card.cost ? `费用 ${cost}（原${card.cost}）` : `费用 ${cost}`;
      const tags = effectTags(card).slice(0, 2).join(' ');
      const effectLabel = this.handEffectLabels[i];
      effectLabel.string = tags;
      effectLabel.color = tags.includes('伤害') || tags.includes('全体')
        ? new Color(255, 208, 178, 255)
        : tags.includes('甲')
          ? new Color(166, 238, 210, 255)
          : new Color(246, 224, 166, 255);
    });
  }

  private refresh(): void {
    const s = this.battle.state;
    const p = s.player;
    this.hudTurnValue.string = `${s.turn}`;
    this.hudHpValue.string = `${p.hp}/${p.maxHp}`;
    this.hudArmorValue.string = `护甲 ${p.armor}`;
    this.hudEnergyValue.string = `${p.energy}`;
    this.hudDeckValue.string = `牌堆 ${s.drawPile.length}`;
    this.hudHandValue.string = `手牌 ${s.hand.length}`;

    const ratio = p.maxHp > 0 ? Math.max(0, Math.min(1, p.hp / p.maxHp)) : 0;
    const fillW = HP_BAR_W * ratio;
    this.hudHpFill.clear();
    if (fillW > 1) {
      this.hudHpFill.fillColor = ratio > 0.5
        ? new Color(94, 210, 170, 255)
        : ratio > 0.25
          ? new Color(230, 184, 92, 255)
          : new Color(224, 104, 92, 255);
      this.hudHpFill.roundRect(0, -4, fillW, 8, Math.min(4, fillW / 2));
      this.hudHpFill.fill();
    }

    // 能量净增长时播放：回合回能、卡牌加能都会走到这里；首次进入战斗不额外响。
    if (this.lastEnergy >= 0 && p.energy > this.lastEnergy) {
      void AudioService.sfx('sfx_energy');
    }
    this.lastEnergy = p.energy;

    for (let i = 0; i < 3; i += 1) {
      const e = s.enemies[i];
      this.enemyLive[i].active = !!e;
      this.enemyEmpty[i].active = !e;
      if (!e) continue;
      const alive = e.alive;
      const intent = alive ? intentText(e.def, e.intentIndex) : '已倒下';
      this.enemyNameLabels[i].string = e.def.name;
      this.enemyNameLabels[i].color = alive ? new Color(246, 230, 194, 255) : new Color(132, 142, 158, 255);
      this.enemyHpLabels[i].string = `${e.hp}/${e.maxHp}`;
      this.enemyHpLabels[i].color = alive ? new Color(228, 236, 246, 255) : new Color(128, 138, 152, 255);
      this.enemyArmorLabels[i].string = `甲 ${e.armor}`;
      this.enemyArmorLabels[i].color = alive ? new Color(204, 220, 236, 255) : new Color(128, 138, 152, 255);
      this.enemyIntentLabels[i].string = alive ? `意图 ${intent}` : '已倒下';
      this.enemyIntentLabels[i].color = alive ? new Color(255, 224, 190, 255) : new Color(128, 138, 152, 255);
      if (this.enemyArt[i] && !this.enemyArt[i].spriteFrame) {
        void ArtService.enemy(e.def.id).then((frame) => {
          if (frame && this.enemyArt[i]?.node.isValid) this.enemyArt[i].spriteFrame = frame;
        });
      }
      this.enemyArt[i].color = alive ? new Color(255, 255, 255, 255) : new Color(110, 110, 110, 255);
    }

    const sel = s.selection;
    for (let i = 0; i < 3; i += 1) {
      const enemy = s.enemies[i];
      const active = !!enemy && enemy.alive;
      const armed = sel.mode === 'armed' && sel.zone === i;
      const g = this.zoneGs[i];
      g.clear();
      const l = this.zoneLabels[i];
      if (active) {
        if (armed) fillRoundBox(g, ENEMY_W + 10, 44, 12, new Color(140, 246, 190, 38));
        fillRoundBox(g, ENEMY_W, 36, 9, armed ? new Color(18, 58, 50, 246) : new Color(15, 44, 46, 236));
        strokeRoundBox(g, ENEMY_W, 36, 9, armed ? new Color(158, 246, 200, 255) : new Color(114, 182, 168, 220), armed ? 2 : 1.4);
        drawCrosshair(g, -74, 0, 6.5, armed ? new Color(170, 255, 205, 255) : new Color(228, 198, 136, 255));
        l.string = `锁定区 ${i + 1}`;
        l.color = armed ? new Color(176, 255, 208, 255) : new Color(236, 228, 206, 255);
        l.node.setPosition(12, 0);
      } else {
        fillRoundBox(g, ENEMY_W, 36, 9, new Color(9, 15, 24, 172));
        strokeRoundBox(g, ENEMY_W, 36, 9, new Color(86, 102, 120, 118), 1.2);
        l.string = `空位 ${i + 1}`;
        l.color = new Color(142, 158, 178, 220);
        l.node.setPosition(0, 0);
      }
    }

    this.logLabel.string = s.log.slice(-3).join('\n');
    this.endTurnLabel.string = s.phase === 'player' ? '结束回合' : s.phase === 'victory' ? '胜利 · 退出' : '失败 · 退出';
    if (s.phase !== this.lastPhase) {
      this.lastPhase = s.phase;
      if (s.phase === 'victory' || s.phase === 'defeat') {
        this.trace(`${s.phase === 'victory' ? '胜利' : '失败'} 回合=${s.turn} 玩家血=${s.player.hp} endReason=${s.endReason}`);
        void AudioService.sfx(s.phase === 'victory' ? 'sfx_victory' : 'sfx_defeat');
      }
    }
    this.rebuildHand();
  }

  private finish(result: 'victory' | 'defeat' | 'quit'): void {
    if (this.finished) return;
    // 胜负已分后，顶部“退出”也必须按结果处理；否则失败会被当成主动退出，留下满血断点
    if (result === 'quit' && (this.battle.state.phase === 'victory' || this.battle.state.phase === 'defeat')) {
      const mapped = this.battle.state.phase;
      this.trace(`结果阶段点退出，按 ${mapped} 处理`);
      result = mapped;
    }
    this.finished = true;
    this.opts.onFinish?.(result);
    this.onExit();
  }

  destroy(): void {
    this.backdrop.destroy();
    this.root.destroy();
    // 不在这里 stopBgm：爬塔结算回调会先 render() 切回 bgm_map，再由本函数销毁战斗层；
    // 若在此停 BGM 会把刚切好的地图音乐一起停掉。独立战斗入口在 openBattle 里切回标题 BGM。
  }
}

/** 爬塔用：传入已有 Battle，结束时回调胜负/主动退出；返回销毁函数 */
export function openBattleWith(
  parent: Node,
  battle: Battle,
  onFinish?: (result: 'victory' | 'defeat' | 'quit') => void,
): () => void {
  let view: BattleView | null = null;
  view = new BattleView(parent, () => view?.destroy(), { battle, onFinish });
  return () => view?.destroy();
}

/** 在一个父节点下开一场战斗界面；返回销毁函数 */
export function openBattle(parent: Node): () => void {
  const view = new BattleView(parent, () => {
    view.destroy();
    void AudioService.playBgm('bgm_title');
  });
  return () => view.destroy();
}

/** T23 卡牌演练：32 张全卡池对三只木桩，逐张验证效果与强化数值 */
export function openCardLab(parent: Node): () => void {
  const deck = CARD_POOL.map((spec) => makeCard(spec));
  const battle = new Battle({ enemies: LAB_ENEMIES, deck, playerHp: 100, maxEnergy: 3, seed: Date.now() % 100000 });
  console.log(`[battle] 卡牌演练 牌组=${deck.length} 张`);
  let view: BattleView | null = null;
  view = new BattleView(parent, () => view?.destroy(), { battle });
  return () => view?.destroy();
}

/** T24 敌人演练：看守长（击晕/受击加力量）+ 巡夜人（蓄力）+ 磷火（多段），三敌同屏独立结算 */
export function openEnemyLab(parent: Node): () => void {
  const deck = CARD_POOL.map((spec) => makeCard(spec));
  const enemies = makeEnemies(['warden', 'night_watch', 'wisp']);
  const battle = new Battle({ enemies, deck, playerHp: 150, maxEnergy: 3, seed: Date.now() % 100000 });
  console.log(`[battle] 敌人演练 ${enemies.map((e) => `${e.name}(${e.maxHp})`).join('/')}`);
  let view: BattleView | null = null;
  view = new BattleView(parent, () => view?.destroy(), { battle });
  return () => view?.destroy();
}

/** 以可视区尺寸兜底（父节点不是 Canvas 时） */
export function visibleSize(): { w: number; h: number } {
  const v = view.getVisibleSize();
  return { w: v.width, h: v.height };
}