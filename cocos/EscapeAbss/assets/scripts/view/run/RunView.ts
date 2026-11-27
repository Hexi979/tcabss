/**
 * T22 爬塔界面：13 节点路线总览 + 逐节点推进。
 * 只做“流程可通”：战斗复用 BattleView；篝火仅回血 20%；商店为 T23 占位。
 * 分支在第 5 节点前选择（商店优先 / 战斗优先），只换 5~8 的顺序，不改总场数。
 */
import { Color, Graphics, Label, Layers, Node, UITransform, view } from 'cc';
import { Battle } from '../../domain/battle/battle';
import { STARTER_DECK } from '../../domain/battle/cards';
import { buildRoute, BRANCH_LABEL, RouteBranch, RouteNode, routeStats } from '../../domain/run/route';
import { openBattleWith } from '../battle/BattleView';

const W = 720;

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

function makeLabel(parent: Node, name: string, x: number, y: number, w: number, h: number, size: number, color = new Color(228, 234, 244, 255)): Label {
  const n = makeNode(parent, name, x, y, w, h);
  const l = n.addComponent(Label);
  l.fontSize = size;
  l.lineHeight = size + 4;
  l.color = color;
  l.horizontalAlign = Label.HorizontalAlign.LEFT;
  l.verticalAlign = Label.VerticalAlign.CENTER;
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = true;
  return l;
}

interface OverlayOption {
  label: string;
  action: () => void;
}

interface OverlayState {
  title: string;
  body: string;
  options: OverlayOption[];
}

export class RunView {
  private root: Node;
  private route: RouteNode[] = buildRoute('shop-first');
  private branch: RouteBranch | null = null;
  private index = 0;
  private hp = 80;
  private maxHp = 80;
  private strength = 0;
  private battleArmor = 0;
  private cleared = false;
  private dead = false;
  private overlay: OverlayState | null = null;
  private battleClose: (() => void) | null = null;

  constructor(private readonly parent: Node, private readonly onExit: () => void) {
    const bgH = Math.max(1599, view.getVisibleSize().height);
    this.root = makePanel(parent, 'RunRoot', 0, 0, W, bgH, new Color(16, 20, 28, 255));
    this.trace(`开局 路线 ${routeStats(this.route).total} 节点 / ${routeStats(this.route).battles} 场战斗`);
    this.render();
  }

  private trace(msg: string): void {
    console.log(`[run] ${msg}`);
  }

  private get current(): RouteNode {
    return this.route[this.index];
  }

  private render(): void {
    this.root.removeAllChildren();
    const bgH = Math.max(1599, view.getVisibleSize().height);

    const title = makeLabel(this.root, 'Title', 0, bgH / 2 - 50, 600, 54, 30);
    title.horizontalAlign = Label.HorizontalAlign.CENTER;
    title.string = '逃出 Abss · 13 节点爬塔（T22）';

    const status = makeLabel(this.root, 'Status', 0, bgH / 2 - 105, 620, 44, 22, new Color(140, 220, 180, 255));
    status.horizontalAlign = Label.HorizontalAlign.CENTER;
    status.string = `节点 ${this.index}/12 · 血量 ${this.hp}/${this.maxHp} · 力量 ${this.strength} · 每场护甲 ${this.battleArmor}${this.branch ? ` · ${BRANCH_LABEL[this.branch]}` : ''}`;

    const step = 88;
    const startY = bgH / 2 - 190;
    this.route.forEach((n, i) => {
      const y = startY - i * step;
      const isCurrent = i === this.index && !this.cleared && !this.dead;
      const done = i < this.index || this.cleared;
      const fill = isCurrent ? new Color(58, 88, 138, 255) : done ? new Color(34, 44, 54, 255) : new Color(40, 46, 58, 255);
      const row = makePanel(this.root, `Node${i}`, 0, y, 660, 78, fill);
      if (isCurrent && !this.overlay) row.on(Node.EventType.TOUCH_END, () => this.enterNode(), this);
      const l = makeLabel(row, 'Text', -10, 0, 630, 70, 20, done ? new Color(140, 150, 160, 255) : new Color(230, 236, 246, 255));
      const kind = n.kind === 'battle' ? '战斗' : n.kind === 'elite' ? '精英' : n.kind === 'boss' ? '首领' : n.kind === 'camp' ? '篝火' : n.kind === 'shop' ? '商店' : '起始';
      l.string = `${done ? '✓' : isCurrent ? '▶' : '·'} ${n.index}. [${kind}] ${n.title}\n${isCurrent ? '点此进入 · ' : ''}${n.desc}`;
    });

    const exit = makePanel(this.root, 'ExitRun', 0, -bgH / 2 + 60, 220, 60, new Color(66, 72, 86, 255));
    const el = makeLabel(exit, 'Text', 0, 0, 210, 52, 22);
    el.horizontalAlign = Label.HorizontalAlign.CENTER;
    el.string = '退出爬塔';
    exit.on(Node.EventType.TOUCH_END, () => this.quit(), this);

    if (this.overlay) this.renderOverlay(bgH);
  }

  private renderOverlay(bgH: number): void {
    const o = this.overlay!;
    const cover = makePanel(this.root, 'Overlay', 0, 0, W, bgH, new Color(8, 10, 14, 220));
    const card = makePanel(cover, 'Card', 0, 40, 620, 520, new Color(30, 38, 52, 255));
    const t = makeLabel(card, 'Title', 0, 190, 580, 50, 28);
    t.horizontalAlign = Label.HorizontalAlign.CENTER;
    t.string = o.title;
    const b = makeLabel(card, 'Body', 0, 90, 560, 140, 21, new Color(190, 200, 215, 255));
    b.horizontalAlign = Label.HorizontalAlign.CENTER;
    b.verticalAlign = Label.VerticalAlign.TOP;
    b.string = o.body;

    o.options.forEach((opt, i) => {
      const y = 10 - i * 84;
      const btn = makePanel(card, `Opt${i}`, 0, y, 460, 68, new Color(62, 92, 140, 255));
      const l = makeLabel(btn, 'Text', 0, 0, 450, 60, 21);
      l.horizontalAlign = Label.HorizontalAlign.CENTER;
      l.string = opt.label;
      btn.on(Node.EventType.TOUCH_END, () => {
        this.overlay = null;
        opt.action();
      }, this);
    });
  }

  private enterNode(): void {
    if (this.cleared || this.dead) return;
    const n = this.current;
    this.trace(`进入节点 ${n.index} ${n.kind}`);
    if (n.kind === 'start') {
      this.showStartChoice();
      return;
    }
    if (n.index === 5 && !this.branch) {
      this.showBranchChoice();
      return;
    }
    if (n.kind === 'camp') {
      this.overlay = {
        title: '篝火',
        body: `回复 20% 最大血量（当前 ${this.hp}/${this.maxHp}）。强化卡牌待 T23。`,
        options: [
          { label: `回血 ${Math.round(this.maxHp * 0.2)}`, action: () => this.heal() },
          { label: '跳过', action: () => this.advance() },
        ],
      };
      this.render();
      return;
    }
    if (n.kind === 'shop') {
      this.overlay = {
        title: '商店（T23 实现）',
        body: '6 货位（5 张卡 + 1 删卡位）与广告刷新将在 T23 接入；本节点先直接通过。',
        options: [{ label: '离开商店', action: () => this.advance() }],
      };
      this.render();
      return;
    }
    this.startBattle(n);
  }

  private showStartChoice(): void {
    this.overlay = {
      title: '第 0 节点 · 起始状态',
      body: '三选一，全局生效至本局结束（强度控制在 15% 以内）。',
      options: [
        { label: '进攻：力量 +1', action: () => { this.strength += 1; this.advance(); } },
        {
          label: '生存：最大血 +10',
          action: () => {
            this.maxHp += 10;
            this.hp += 10;
            this.advance();
          },
        },
        { label: '续航：每场开始护甲 +4', action: () => { this.battleArmor += 4; this.advance(); } },
      ],
    };
    this.render();
  }

  private showBranchChoice(): void {
    this.overlay = {
      title: '第 5~8 节点 · 选择排列',
      body: '两种排列的类型与数量完全一致：商店 / 普通战（3 敌）/ 篝火 / 精英，只改先后顺序。',
      options: (['shop-first', 'battle-first'] as RouteBranch[]).map((b) => ({
        label: `${BRANCH_LABEL[b]}（${b === 'shop-first' ? '商店→战斗→篝火→精英' : '战斗→篝火→精英→商店'}）`,
        action: () => {
          this.branch = b;
          this.route = buildRoute(b);
          this.trace(`选择分支 ${b}`);
          this.enterNode();
        },
      })),
    };
    this.render();
  }

  private heal(): void {
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.2));
    this.trace(`篝火回血 ${before} -> ${this.hp}`);
    this.advance();
  }

  private startBattle(n: RouteNode): void {
    if (this.battleClose) return;
    const battle = new Battle({
      enemies: n.enemies,
      deck: STARTER_DECK,
      playerHp: this.hp,
      startStrength: this.strength,
      startArmor: this.battleArmor,
      seed: (Date.now() + n.index) % 100000,
    });
    this.trace(`战斗开始 节点 ${n.index} 敌人 ${n.enemies.map((e) => `${e.name}(${e.maxHp})`).join('/')} 血量 ${this.hp}`);
    this.battleClose = openBattleWith(this.parent, battle, (result) => {
      this.battleClose = null;
      if (result === 'quit') {
        this.trace(`主动退出战斗，停在节点 ${n.index} 起点`);
        this.render();
        return;
      }
      if (result === 'defeat') {
        this.dead = true;
        this.hp = 0;
        this.trace(`节点 ${n.index} 失败，本局结束`);
        this.overlay = {
          title: '本局失败',
          body: `倒在节点 ${n.index}（${n.title}）。结算成绩与榜单提交沿用现有流程。`,
          options: [{ label: '返回路线', action: () => this.render() }],
        };
        this.render();
        return;
      }
      this.hp = Math.max(1, battle.state.player.hp);
      this.trace(`节点 ${n.index} 胜利，剩余血量 ${this.hp}`);
      this.advance();
    });
  }

  private advance(): void {
    if (this.index >= 12) {
      this.cleared = true;
      this.trace(`13 节点走完，通关，剩余血量 ${this.hp}`);
      this.overlay = {
        title: '通关',
        body: `13 个节点全部完成，剩余血量 ${this.hp}/${this.maxHp}。首领战结算待 T23/T24 接入。`,
        options: [{ label: '结束本局', action: () => this.quit() }],
      };
      this.render();
      return;
    }
    this.index += 1;
    this.trace(`推进到节点 ${this.index}`);
    this.render();
  }

  private quit(): void {
    this.trace('退出爬塔');
    this.destroy();
    this.onExit();
  }

  destroy(): void {
    this.battleClose?.();
    this.battleClose = null;
    this.root.destroy();
  }
}

/** 在父节点下开爬塔界面；返回销毁函数 */
export function openRun(parent: Node): () => void {
  const view = new RunView(parent, () => view.destroy());
  return () => view.destroy();
}
