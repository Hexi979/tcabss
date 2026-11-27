/**
 * T21 单场战斗的可玩界面（L4 表现层，纯代码搭建，不依赖美术）。
 * 交互严格两段式：点手牌 → 点锁定区（高亮）→ 再点同区确认；技能牌连点两次释放。
 * 只把点击翻译成 Battle 的命令，规则判断全在领域层。
 */
import { Color, Graphics, Label, Layers, Node, UITransform, view } from 'cc';
import { Battle } from '../../domain/battle/battle';
import { DEMO_ENEMIES, STARTER_DECK, intentText } from '../../domain/battle/cards';
import type { CardDef } from '../../domain/battle/types';

const W = 720;
const H = 1280;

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

export interface BattleLaunchOptions {
  /** 外部传入的战斗（爬塔局沿用同一份牌组与血量）；不传则开一局教学战 */
  battle?: Battle;
  /** 结束回调：胜利/失败走结果按钮，主动退出走 quit */
  onFinish?: (result: 'victory' | 'defeat' | 'quit') => void;
}

export class BattleView {
  private root: Node;
  private battle: Battle;
  private title: Label;
  private logLabel: Label;
  private enemyLabels: Label[] = [];
  private enemyPanels: Node[] = [];
  private zonePanels: Node[] = [];
  private zoneLabels: Label[] = [];
  private handRoot: Node;
  private endTurnLabel: Label;
  private lastPhase: string = '';
  private finished = false;

  private trace(msg: string): void {
    console.log(`[battle] ${msg}`);
  }

  constructor(parent: Node, private readonly onExit: () => void, private readonly opts: BattleLaunchOptions = {}) {
    // 背景铺满真实可视区（FIXED_WIDTH 后高度常大于 1280，否则底部会露出 HUD）
    const bgH = Math.max(H, view.getVisibleSize().height);
    this.trace(`创建根节点 720x${Math.round(bgH)}`);
    this.root = makePanel(parent, 'BattleRoot', 0, 0, W, bgH, new Color(18, 22, 30, 255));
    this.trace('构造 Battle');
    this.battle = opts.battle ?? new Battle({ enemies: DEMO_ENEMIES, deck: STARTER_DECK, seed: Date.now() % 100000 });
    this.trace(`开局 手牌=${this.battle.state.hand.length} 能量=${this.battle.state.player.energy} 玩家血=${this.battle.state.player.hp}`);

    this.title = makeLabel(this.root, 'Title', 0, H / 2 - 130, 640, 60, 30);
    this.logLabel = makeLabel(this.root, 'Log', 0, 20, 640, 260, 20, new Color(150, 220, 190, 255));
    this.logLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
    this.logLabel.verticalAlign = Label.VerticalAlign.BOTTOM;

    for (let i = 0; i < 3; i += 1) {
      const x = -220 + i * 220;
      const panel = makePanel(this.root, `Enemy${i}`, x, H / 2 - 250, 200, 150, new Color(44, 52, 68, 255));
      const label = makeLabel(panel, 'Text', 0, 0, 190, 140, 22);
      this.enemyPanels.push(panel);
      this.enemyLabels.push(label);
      panel.on(Node.EventType.TOUCH_END, () => this.tapZone(i), this);
    }

    for (let i = 0; i < 3; i += 1) {
      const x = -220 + i * 220;
      const panel = makePanel(this.root, `Zone${i}`, x, H / 2 - 400, 180, 70, new Color(28, 36, 50, 255));
      const label = makeLabel(panel, 'Text', 0, 0, 170, 60, 24, new Color(150, 170, 200, 255));
      label.string = `锁定区 ${i + 1}`;
      this.zonePanels.push(panel);
      this.zoneLabels.push(label);
      panel.on(Node.EventType.TOUCH_END, () => this.tapZone(i), this);
    }

    this.handRoot = makeNode(this.root, 'Hand', 0, -H / 2 + 180, 700, 260);

    const endBtn = makePanel(this.root, 'EndTurn', 0, -H / 2 + 50, 240, 70, new Color(60, 90, 140, 255));
    this.endTurnLabel = makeLabel(endBtn, 'Text', 0, 0, 230, 60, 26);
    this.endTurnLabel.string = '结束回合';
    endBtn.on(Node.EventType.TOUCH_END, () => this.endTurn(), this);

    const exit = makePanel(this.root, 'Exit', -W / 2 + 60, H / 2 - 60, 100, 46, new Color(60, 66, 80, 255));
    const exitLabel = makeLabel(exit, 'Text', 0, 0, 90, 40, 22);
    exitLabel.string = '退出';
    exit.on(Node.EventType.TOUCH_END, () => this.finish('quit'), this);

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
    this.refresh();
  }

  private tapCard(index: number): void {
    const r = this.battle.selectCard(index);
    const s = this.battle.state;
    const card = s.hand[index];
    this.trace(`点牌 #${index} ${card?.name ?? '空'} ok=${r.ok}${r.reason ? ` 原因=${r.reason}` : ''} 选中=${s.selection.handIndex} 能量=${s.player.energy}`);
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
    const r = this.battle.endTurn();
    const s = this.battle.state;
    this.trace(`结束回合 ok=${r.ok} 回合=${s.turn} 玩家血=${s.player.hp} 护甲=${s.player.armor} 敌血=${s.enemies.map((e) => e.hp).join('/')} 阶段=${s.phase}`);
    this.refresh();
  }

  private rebuildHand(): void {
    this.handRoot.removeAllChildren();
    const hand = this.battle.state.hand;
    if (!hand.length) return;
    const gap = 8;
    const totalW = hand.length * 120 + (hand.length - 1) * gap;
    const startX = -totalW / 2 + 60;
    hand.forEach((card: CardDef, i: number) => {
      const selected = this.battle.state.selection.handIndex === i;
      const panel = makePanel(this.handRoot, `Card${i}`, startX + i * (120 + gap), 0, 120, 190, selected ? new Color(90, 120, 70, 255) : new Color(46, 54, 70, 255));
      const l = makeLabel(panel, 'Text', 0, 0, 110, 180, 20, selected ? new Color(255, 235, 150, 255) : new Color(225, 232, 242, 255));
      l.string = `${card.name}\n费 ${card.cost}\n${card.damage ? `伤害 ${card.damage}` : '技能'}`;
      panel.on(Node.EventType.TOUCH_END, () => this.tapCard(i), this);
    });
  }

  private refresh(): void {
    const s = this.battle.state;
    const p = s.player;
    this.title.string = `回合 ${s.turn} · 血量 ${p.hp}/${p.maxHp} · 护甲 ${p.armor} · 能量 ${p.energy}`;

    s.enemies.forEach((e, i) => {
      const alive = e.alive;
      const intent = alive ? intentText(e.def, e.intentIndex) : '已倒下';
      this.enemyLabels[i].string = `${e.def.name}\nHP ${e.hp}/${e.maxHp} 甲 ${e.armor}\n意图 ${intent}`;
      this.enemyPanels[i].active = true;
      this.enemyLabels[i].color = alive ? new Color(235, 240, 250, 255) : new Color(120, 130, 150, 255);
    });

    const sel = s.selection;
    this.zoneLabels.forEach((l, i) => {
      const armed = sel.mode === 'armed' && sel.zone === i;
      l.color = armed ? new Color(160, 255, 170, 255) : new Color(150, 170, 200, 255);
      const enemy = s.enemies[i];
      l.string = enemy && enemy.alive ? `锁定区 ${i + 1}` : `空位 ${i + 1}`;
    });

    this.logLabel.string = s.log.slice(-8).join('\n');
    this.endTurnLabel.string = s.phase === 'player' ? '结束回合' : s.phase === 'victory' ? '胜利 · 退出' : '失败 · 退出';
    if (s.phase !== this.lastPhase) {
      this.lastPhase = s.phase;
      if (s.phase === 'victory' || s.phase === 'defeat') {
        this.trace(`${s.phase === 'victory' ? '胜利' : '失败'} 回合=${s.turn} 玩家血=${s.player.hp} endReason=${s.endReason}`);
      }
    }
    this.rebuildHand();
  }
  private finish(result: 'victory' | 'defeat' | 'quit'): void {
    if (this.finished) return;
    this.finished = true;
    this.opts.onFinish?.(result);
    this.onExit();
  }

  destroy(): void {
    this.root.destroy();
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
  });
  return () => view.destroy();
}

/** 以可视区尺寸兜底（父节点不是 Canvas 时） */
export function visibleSize(): { w: number; h: number } {
  const v = view.getVisibleSize();
  return { w: v.width, h: v.height };
}
