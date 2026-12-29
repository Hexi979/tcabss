/**
 * T22~T26 爬塔界面：13 节点路线总览 + 逐节点推进。
 * T25：商店 5 卡位 + 1 删卡位、金币 330、删卡 100/150/200；篝火二选一。
 * T26：起始状态锋芒/坚韧/筹备三选一，广告刷新每局 1 次。
 * 分支在第 5 节点前选择（商店优先 / 战斗优先），只换 5~8 的顺序，不改总场数。
 */
import { Color, Graphics, Label, Layers, Node, Sprite, SpriteFrame, UITransform, view } from 'cc';
import { Battle } from '../../domain/battle/battle';
import { CARD_BY_ID, makeCard, makeStarterDeck, upgradeCard, growCard } from '../../domain/battle/cards';
import { CARD_POOL, STARTER_IDS } from '../../domain/battle/cardPool';
import type { CardSpec } from '../../domain/battle/cardPool';
import {
  availablePoolIds,
  battleRewardPoolIds,
  createUnlockProgress,
  recordUnlockClear,
  unlockedSpecialCount,
  unlockSummary,
  type CardUnlockProgress,
} from '../../domain/run/unlock';
import type { CardDef } from '../../domain/battle/types';
import { effectTags } from '../../domain/battle/effects';
import { buildRoute, BRANCH_LABEL, RouteBranch, RouteNode, routeStats } from '../../domain/run/route';
import type { NodeKind } from '../../domain/run/route';
import { AdPolicy, type AdPlacement } from '../../domain/run/adPolicy';
import {
  createDifficultyProgress,
  DEFAULT_PLAYER_MAX_HP,
  DIFFICULTY_TIERS,
  difficultySummary,
  difficultyTier,
  type DifficultyProgress,
  isDifficultyUnlocked,
  recordDifficultyClear,
  scaledPlayerMaxHp,
  unlockedMaxDifficulty,
} from '../../domain/run/difficulty';
import {
  battleCoin,
  deletePrice,
  MAX_DECK_SIZE,
  MAX_DELETES,
  rollShopOffers,
  SHOP_REGULAR_IDS,
  ShopState,
} from '../../domain/run/shop';
import {
  START_STATES,
  drawStartOffer,
  redrawStartOffer,
  startStateById,
  type StartState,
  type StartStateId,
} from '../../domain/run/startState';
import { openBattleWith } from '../battle/BattleView';
import { getSafeInsets, layoutHeight } from '../uiSafeArea';
import { ArtService } from '../art/ArtService';
import { AudioService } from '../audio/AudioService';
import { TutorialOverlay } from './TutorialOverlay';
import { renderStartChoice } from './StartChoicePanel';
import { renderCampChoice } from './CampChoicePanel';
import { renderResumePrompt } from './ResumePromptPanel';
import { renderShopPanel, ShopPanelOffer, ShopSlotState } from './ShopPanel';
import { renderRewardPanel, RewardChoiceCard } from './RewardPanel';
import { renderUpgradePicker, type UpgradePickerItem } from './UpgradePickerPanel';
import { openLegal } from '../legal/LegalViewer';
import { openRank, type RankPortLike } from '../rank/RankView';
import { setTutorialDontShow, tutorialDone, tutorialDontShow } from '../../domain/run/tutorial';
import { TraceLogger, type IStoragePort, type ITelemetryPort } from '../../app/trace';
import type { RunSession, RunSnapshot } from '../../app/runSession';
import { SettlementService } from '../../app/settle';

const W = 720;
const AD_LABEL: Record<AdPlacement, string> = {
  start_refresh: '起始状态刷新',
  shop_refresh: '商店货位刷新',
  battle_settle: '战斗结算强化',
  retry: '失败重挑本关',
};

/** 难度解锁进度的存取端口：由 game 装配根注入，view 不直接依赖 game/DifficultyStore。 */
export interface DifficultyProgressStore {
  load(): DifficultyProgress;
  save(progress: DifficultyProgress): void;
}

/** T30 卡牌解锁进度的存取端口：由 game 装配根注入，view 不直接依赖 game/CardUnlockStore。 */
export interface UnlockProgressStore {
  load(): CardUnlockProgress;
  save(progress: CardUnlockProgress): void;
}

/** T38 激励视频四态结果；view 只依赖本地结构，不引 platform/types。 */
type RunAdOutcome = 'filled' | 'closed' | 'no_fill' | 'error';

interface RunAdResult {
  result: RunAdOutcome;
  rewarded: boolean;
  durationMs: number;
  errCode?: number;
  errMsg?: string;
}

interface RunAdPort {
  show(placement: string): Promise<RunAdResult>;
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

function fillDiamond(g: Graphics, cx: number, cy: number, r: number, color: Color): void {
  g.fillColor = color;
  g.moveTo(cx, cy + r);
  g.lineTo(cx + r, cy);
  g.lineTo(cx, cy - r);
  g.lineTo(cx - r, cy);
  g.close();
  g.fill();
}

function strokeDiamond(g: Graphics, cx: number, cy: number, r: number, color: Color, lineWidth: number): void {
  g.lineWidth = lineWidth;
  g.strokeColor = color;
  g.moveTo(cx, cy + r);
  g.lineTo(cx + r, cy);
  g.lineTo(cx, cy - r);
  g.lineTo(cx - r, cy);
  g.close();
  g.stroke();
}

/** 以左下角为锚点的圆角矩形，便于沿卡片/面板绝对坐标排版 */
function fillRoundBoxAt(g: Graphics, x: number, y: number, w: number, h: number, radius: number, fill: Color): void {
  g.fillColor = fill;
  g.roundRect(x, y, w, h, radius);
  g.fill();
}

function traceChamfer(g: Graphics, cx: number, cy: number, w: number, h: number, cut: number): void {
  const l = cx - w / 2;
  const r = cx + w / 2;
  const b = cy - h / 2;
  const t = cy + h / 2;
  g.moveTo(l + cut, t);
  g.lineTo(r - cut, t);
  g.lineTo(r, t - cut);
  g.lineTo(r, b + cut);
  g.lineTo(r - cut, b);
  g.lineTo(l + cut, b);
  g.lineTo(l, b + cut);
  g.lineTo(l, t - cut);
  g.close();
}

function fillChamfer(g: Graphics, cx: number, cy: number, w: number, h: number, cut: number, color: Color): void {
  g.fillColor = color;
  traceChamfer(g, cx, cy, w, h, cut);
  g.fill();
}

function drawHeart(g: Graphics, cx: number, cy: number, s: number, color: Color): void {
  g.fillColor = color;
  g.circle(cx - s * 0.32, cy + s * 0.22, s * 0.42);
  g.fill();
  g.circle(cx + s * 0.32, cy + s * 0.22, s * 0.42);
  g.fill();
  g.moveTo(cx - s * 0.68, cy + s * 0.08);
  g.lineTo(cx + s * 0.68, cy + s * 0.08);
  g.lineTo(cx, cy - s * 0.78);
  g.close();
  g.fill();
}

function drawCoinIcon(g: Graphics, cx: number, cy: number, r: number, color: Color): void {
  g.lineWidth = 1.5;
  g.strokeColor = color;
  g.circle(cx, cy, r);
  g.stroke();
  fillDiamond(g, cx, cy, r * 0.46, new Color(color.r, color.g, color.b, 190));
}

function drawDeckIcon(g: Graphics, cx: number, cy: number, color: Color): void {
  g.lineWidth = 1.2;
  g.strokeColor = color;
  g.roundRect(cx - 6, cy - 7, 9, 12, 2);
  g.stroke();
  g.roundRect(cx - 2, cy - 5, 9, 12, 2);
  g.stroke();
  g.lineWidth = 1;
  g.moveTo(cx + 1, cy + 2);
  g.lineTo(cx + 4, cy + 2);
  g.stroke();
}

function drawDoorIcon(g: Graphics, cx: number, cy: number, color: Color): void {
  g.lineWidth = 1.7;
  g.strokeColor = color;
  g.moveTo(cx - 10, cy - 9);
  g.lineTo(cx + 10, cy - 9);
  g.stroke();
  g.roundRect(cx - 6, cy - 8, 12, 16, 2);
  g.stroke();
  g.moveTo(cx, cy - 8);
  g.lineTo(cx, cy + 8);
  g.stroke();
  g.fillColor = color;
  g.circle(cx + 3, cy - 1, 1.1);
  g.fill();
}

const ROUTE_KIND_COLOR: Record<NodeKind, Color> = {
  start: new Color(134, 224, 192, 255),
  battle: new Color(230, 192, 125, 255),
  camp: new Color(255, 154, 85, 255),
  shop: new Color(111, 220, 200, 255),
  elite: new Color(199, 165, 255, 255),
  boss: new Color(255, 139, 130, 255),
};

const ROUTE_KIND_LABEL: Record<NodeKind, string> = {
  start: '起始',
  battle: '普通战',
  camp: '篝火',
  shop: '商店',
  elite: '精英战',
  boss: '首领战',
};

/** 粗略估算单行文本宽度，用于双色标题和 HUD 分段值排版 */
function measureText(text: string, size: number): number {
  let w = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (ch === ' ') w += size * 0.35;
    else if (code < 128) w += size * 0.6;
    else if (ch === '·' || ch === '（' || ch === '）') w += size * 0.55;
    else w += size;
  }
  return w;
}

function splitRouteTitle(title: string, kind: NodeKind): { main: string; tag: string } {
  const parts = title.split('·').map((p) => p.trim()).filter((p) => p.length > 0);
  if (parts.length >= 2) return { main: parts[0], tag: parts.slice(1).join(' · ') };
  return { main: title, tag: kind === 'start' ? '' : ROUTE_KIND_LABEL[kind] };
}

/** 路线节点类型图标：全部用 Graphics 绘制，避免依赖额外图标资源 */
function drawRouteNodeIcon(g: Graphics, kind: NodeKind, color: Color): void {
  g.lineWidth = 1.8;
  g.strokeColor = color;
  g.fillColor = color;
  if (kind === 'start') {
    g.moveTo(-7, -9);
    g.lineTo(-7, 9);
    g.stroke();
    g.moveTo(-7, 8);
    g.lineTo(7, 8);
    g.lineTo(3, 3.5);
    g.lineTo(7, -1);
    g.lineTo(-7, -1);
    g.stroke();
  } else if (kind === 'battle') {
    g.moveTo(-7, -8);
    g.lineTo(7, 8);
    g.stroke();
    g.moveTo(7, -8);
    g.lineTo(-7, 8);
    g.stroke();
    g.moveTo(-9, 4);
    g.lineTo(-4, 9);
    g.stroke();
    g.moveTo(9, 4);
    g.lineTo(4, 9);
    g.stroke();
  } else if (kind === 'camp') {
    g.moveTo(0, 9);
    g.bezierCurveTo(7, 4, 8, -3, 3, -8);
    g.bezierCurveTo(2, -4, -1, -2, -2, -5);
    g.bezierCurveTo(-5, 0, -8, 3, -6, 6);
    g.bezierCurveTo(-5, 8, -3, 9, 0, 9);
    g.close();
    g.stroke();
    g.lineWidth = 1.2;
    g.moveTo(-1, 5);
    g.bezierCurveTo(-3, 2, 0, 0, 1, -2);
    g.bezierCurveTo(3, 1, 3, 4, 1, 6);
    g.stroke();
    g.moveTo(-6, -9);
    g.lineTo(6, -9);
    g.stroke();
  } else if (kind === 'shop') {
    g.roundRect(-6, -7, 12, 12, 3);
    g.stroke();
    g.moveTo(-4, 5);
    g.quadraticCurveTo(0, 10, 4, 5);
    g.stroke();
    g.moveTo(-3, -2);
    g.lineTo(3, -2);
    g.stroke();
    g.moveTo(0, -4);
    g.lineTo(0, 1);
    g.stroke();
  } else if (kind === 'elite') {
    g.roundRect(-6, -5, 12, 11, 4);
    g.stroke();
    g.moveTo(-5, 1);
    g.lineTo(5, 1);
    g.stroke();
    g.moveTo(-5, 3);
    g.quadraticCurveTo(-10, 3, -10, 8);
    g.stroke();
    g.moveTo(5, 3);
    g.quadraticCurveTo(10, 3, 10, 8);
    g.stroke();
    g.circle(-2.5, -1.5, 1);
    g.fill();
    g.circle(2.5, -1.5, 1);
    g.fill();
  } else {
    g.moveTo(-8, -5);
    g.lineTo(-8, 5);
    g.lineTo(8, 5);
    g.lineTo(8, -5);
    g.lineTo(4, 0);
    g.lineTo(0, -7);
    g.lineTo(-4, 0);
    g.close();
    g.stroke();
    g.moveTo(-8, -7.5);
    g.lineTo(8, -7.5);
    g.stroke();
    g.circle(0, 1, 1.2);
    g.fill();
  }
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
  private backdrop: Node;
  /** 本局固定种子：决定 B 组与精英变体，同局重开不换敌人 */
  private seed = Math.floor(Date.now() / 1000) % 100000;
  private route: RouteNode[] = buildRoute('shop-first', this.seed);
  private branch: RouteBranch | null = null;
  private index = 0;
  private hp = 80;
  private maxHp = 80;
  /** T26 起始状态全局加成 */
  private attackBonusPct = 0;
  private endTurnArmor = 0;
  private openingEnergyBonus = 0;
  /** T44 九态新增全局加成 */
  private firstTurnAttackBonusPct = 0;
  private drawPerTurn = 0;
  private nodeStartHeal = 0;
  private firstTurnFirstCardDiscount = 0;
  private growPerWin = 0;
  private growCount = 0;
  private coinPerWin = 0;
  private startStateName = '';
  private startApplied = false;
  /** T44：第 0 节点展示面（九态随机三选一）；空数组表示待抽 */
  private startOptions: StartState[] = [];
  private startChoiceId: StartStateId | null = null;
  private startNotice = '';
  private deck: CardDef[] = makeStarterDeck();
  private coin = 0;
  private normalBattleWins = 0;
  private upgradePage = 0;
  private shop: ShopState | null = null;
  private shopOpen = false;
  /** T19：第 0 节点起始状态使用全屏定制面板（替代通用 overlay） */
  private startOpen = false;
  /** 篝火二选一全屏面板是否打开（独立于通用 overlay） */
  private campOpen = false;
  /** 强化选牌全屏面板是否打开（独立于通用 overlay） */
  private upgradeOpen = false;
  /** 断点续玩提示全屏面板是否打开（独立于通用 overlay） */
  private resumeOpen = false;
  /** 待确认的断点快照（resumeOpen 时用于重绘面板） */
  private resumeSaved: RunSnapshot | null = null;
  /** 战斗结算奖励二选一全屏面板是否打开（独立于通用 overlay） */
  private rewardOpen = false;
  /** 待选的结算奖励（rewardOpen 时用于重绘：常规「新增」与广告后「强化」两态） */
  private rewardInfo: {
    n: RouteNode;
    reward: number;
    specs: CardSpec[];
    cards: CardDef[];
    upgraded: boolean;
    notice: string;
  } | null = null;
  private upgradeSource: 'camp' | 'settle' = 'camp';
  private shopDeletePage = 0;
  private shopNotice = '';
  private cleared = false;
  private dead = false;
  private overlay: OverlayState | null = null;
  private battleClose: (() => void) | null = null;
  private battleEntryHp = 0;
  /** T27 唯一广告计数入口：四个广告位都只通过它申请与消费 */
  private adPolicy = new AdPolicy();
  private adShowing = false;
  private adPlacement: AdPlacement | null = null;
  private destroyed = false;
  /** T15：本局累计战斗回合与广告次数，用于 run_clear / run_fail / ad_result */
  private battleTurns = 0;
  private adRound = 0;
  /** T29：六档难度解锁进度（跨局保留），由装配根注入读写端口 */
  private progress: DifficultyProgress = createDifficultyProgress();
  private difficulty = 1;
  private difficultySelected = false;
  private difficultyNotice = '';
  private clearRecorded = false;
  /** 通关榜单只提交一次，避免结算重入或恢复流程重复上报 */
  private rankSettled = false;
  /** 通关结算浮层是否已追加榜单提交结果 */
  private rankResultAppended = false;
  /** 当前通关榜单提交 Promise；退出时等待结果，避免浮层先被销毁 */
  private rankSubmitPromise: Promise<void> | null = null;
  private quitInProgress = false;
  /** T30：卡牌解锁进度（跨局保留），由装配根注入读写端口 */
  private unlock: CardUnlockProgress = createUnlockProgress();
  /** T28：本局 id / 开始时间 / 是否已真正开局，用于断点快照与恢复 */
  private runId = '';
  private startedAt = Date.now();
  private runActive = false;
  private openingNewRun = false;

  constructor(
    private readonly parent: Node,
    private readonly onExit: () => void,
    private readonly track: TraceLogger | null = null,
    /** T19 新手引导完成标记走本地存储，复用 openRun 注入的同一个 storage */
    private readonly storage: IStoragePort | null = null,
    /** T28：断点会话；有它才写本地/云端快照 */
    private readonly session: RunSession | null = null,
    /** T29：难度进度存储；由 game 装配根注入，缺省只在内存生效 */
    private readonly difficultyStore: DifficultyProgressStore | null = null,
    /** T30：卡牌解锁进度存储；由 game 装配根注入，缺省只在内存生效 */
    private readonly unlockStore: UnlockProgressStore | null = null,
    /** T38：激励视频播放端口；缺省退回 1.5 秒模拟播放 */
    private readonly ad: RunAdPort | null = null,
    /** T06：拒绝隐私协议后的本地模式；云存档/榜单/上报不可用，进度仅存本机 */
    private readonly localOnly = false,
    /** T43：排行榜读取端口；本地模式下由平台层返回空榜单 */
    private readonly rank: RankPortLike | null = null,
  ) {
    this.progress = this.difficultyStore?.load() ?? createDifficultyProgress();
    this.unlock = this.unlockStore?.load() ?? createUnlockProgress();
    this.difficulty = unlockedMaxDifficulty(this.progress);
    const bgH = layoutHeight();
    this.backdrop = makeNode(parent, 'RunBg', 0, 0, W, bgH);
    // 先铺一层不透明底色：模拟器/设备无地图贴图时也不会透出底层首页
    const bgFill = makeNode(this.backdrop, 'RunBgFill', 0, 0, W, bgH);
    const fillG = bgFill.addComponent(Graphics);
    fillG.fillColor = new Color(16, 22, 32, 255);
    fillG.rect(-W / 2, -bgH / 2, W, bgH);
    fillG.fill();
    const bgArt = makeNode(this.backdrop, 'RunBgArt', 0, 0, W, bgH);
    const bgs = bgArt.addComponent(Sprite);
    bgs.sizeMode = Sprite.SizeMode.CUSTOM;
    void ArtService.bg('map').then((frame) => {
      if (!frame || !this.backdrop.isValid || !bgArt.isValid) return;
      bgs.spriteFrame = frame;
      bgs.color = new Color(70, 82, 104, 255);
    });
    this.root = makePanel(parent, 'RunRoot', 0, 0, W, bgH, new Color(14, 18, 26, 48));
    void AudioService.playBgm('bgm_map');
    const tier = difficultyTier(this.difficulty);
    this.route = buildRoute('shop-first', this.seed, this.difficulty);
    this.maxHp = scaledPlayerMaxHp(DEFAULT_PLAYER_MAX_HP, 0, tier);
    this.hp = this.maxHp;
    this.trace(`开局前选难度：默认 D${this.difficulty} ${tier.name}，已解锁至 D${unlockedMaxDifficulty(this.progress)}`);
    this.renderDifficultyChoice();
    void this.checkResume();
  }

  private trace(msg: string): void {
    console.log(`[run] ${msg}`);
  }

  // ---------- T28：本地断点 + 云端异步存档 ----------

  /** 打开爬塔时检查断点；本地优先，换机时自动回退云端。 */
  private async checkResume(): Promise<void> {
    if (!this.session || this.openingNewRun || this.runActive || this.destroyed) return;
    try {
      const saved = await this.session.resume();
      if (!saved || this.openingNewRun || this.runActive || this.destroyed) return;
      if (saved.cleared || saved.dead || saved.node > 12) {
        await this.session.clear();
        return;
      }
      this.showResumePrompt(saved);
    } catch (e: any) {
      this.trace(`断点检查失败：${(e as any)?.message || e}`);
    }
  }

  private showResumePrompt(saved: RunSnapshot): void {
    // 断点续玩改用全屏定制面板（不再走通用 overlay）
    this.resumeSaved = saved;
    this.overlay = null;
    this.resumeOpen = true;
    this.render();
  }

  /** 断点续玩提示：面板数据取自快照；继续/开新局沿用既有业务路径。 */
  private renderResume(): void {
    const saved = this.resumeSaved;
    if (!saved) {
      this.resumeOpen = false;
      this.renderDifficultyChoice();
      return;
    }
    const bgH = Math.max(1599, view.getVisibleSize().height);
    this.root.destroyAllChildren();
    renderResumePrompt(
      this.root,
      bgH,
      {
        difficulty: saved.difficulty,
        node: saved.node,
        totalNodes: 12,
        hp: saved.hp,
        maxHp: saved.maxHp,
        coin: saved.coin ?? 0,
        deckCount: saved.deck?.length ?? 0,
      },
      {
        onContinue: () => {
          // 先退面板再恢复：applySnapshot 内部会立即 this.render()
          this.resumeOpen = false;
          this.resumeSaved = null;
          this.overlay = null;
          this.applySnapshot(saved);
        },
        onNewRun: () => {
          this.resumeOpen = false;
          this.resumeSaved = null;
          this.overlay = null;
          this.openingNewRun = true;
          void this.session?.clear();
          this.renderDifficultyChoice();
        },
      },
    );
  }

  private applySnapshot(saved: RunSnapshot): void {
    if (!this.restoreSnapshotState(saved)) {
      this.trace('断点格式不兼容，已丢弃');
      void this.session?.clear();
      this.renderDifficultyChoice();
      return;
    }
    this.overlay = {
      title: '断点已恢复',
      body: `D${this.difficulty} · 节点 ${this.index}/12 · 血量 ${this.hp}/${this.maxHp} · 金币 ${this.coin} · 牌组 ${this.deck.length} 张\n点击进入当前节点继续。`,
      options: [{ label: `进入节点 ${this.index}`, action: () => { this.overlay = null; this.render(); this.enterNode(); } }],
    };
    this.trace(`断点恢复 D${this.difficulty} 节点 ${this.index} 血量 ${this.hp}/${this.maxHp} 金币 ${this.coin} 牌组 ${this.deck.length}`);
    this.render();
  }

  private restoreSnapshotState(saved: RunSnapshot): boolean {
    if (saved.saveVersion !== 2 || !Number.isFinite(saved.node)) return false;
    const difficulty = Math.min(6, Math.max(1, Math.round(saved.difficulty || 1)));
    this.difficulty = difficulty;
    this.seed = Number.isFinite(saved.seed) ? (saved.seed as number) : this.seed;
    this.branch = saved.branch === 'shop-first' || saved.branch === 'battle-first' ? saved.branch : null;
    this.route = buildRoute(this.branch ?? 'shop-first', this.seed, difficulty);
    this.index = Math.min(12, Math.max(0, Math.round(saved.node)));
    this.maxHp = Math.max(1, Math.round(saved.maxHp || DEFAULT_PLAYER_MAX_HP));
    this.hp = Math.min(this.maxHp, Math.max(0, Math.round(saved.hp || 0)));
    this.deck = this.decodeDeck(saved.deck);
    this.coin = Math.max(0, Math.round(saved.coin ?? 0));
    this.normalBattleWins = Math.max(0, Math.round(saved.normalBattleWins ?? 0));
    this.startChoiceId = (saved.startStateId ?? null) as StartStateId | null;
    this.startStateName = saved.startStateName ?? '';
    this.startApplied = saved.startApplied ?? true;
    this.attackBonusPct = saved.attackBonusPct ?? 0;
    this.endTurnArmor = saved.endTurnArmor ?? 0;
    this.openingEnergyBonus = saved.openingEnergyBonus ?? 0;
    this.firstTurnAttackBonusPct = saved.firstTurnAttackBonusPct ?? 0;
    this.drawPerTurn = saved.drawPerTurn ?? 0;
    this.nodeStartHeal = saved.nodeStartHeal ?? 0;
    // 旧断点字段名兼容：firstCardDiscountPerTurn → firstTurnFirstCardDiscount
    this.firstTurnFirstCardDiscount = saved.firstTurnFirstCardDiscount
      ?? (saved as RunSnapshot & { firstCardDiscountPerTurn?: number }).firstCardDiscountPerTurn
      ?? 0;
    this.growPerWin = saved.growPerWin ?? 0;
    this.growCount = saved.growCount ?? 0;
    this.coinPerWin = saved.coinPerWin ?? 0;
    const offerIds = (saved.startOfferIds ?? []) as StartStateId[];
    this.startOptions = offerIds.length === 3 && offerIds.every((id) => START_STATES.some((s) => s.id === id))
      ? offerIds.map((id) => startStateById(id))
      : drawStartOffer();
    this.battleTurns = Math.max(0, Math.round(saved.battleTurns ?? saved.turns ?? 0));
    this.adPolicy = new AdPolicy();
    this.adPolicy.restore(saved.adPolicy as any);
    this.runId = saved.runId;
    this.startedAt = saved.startedAt || Date.now();
    this.cleared = false;
    this.dead = false;
    this.shop = null;
    this.shopOpen = false;
    this.shopNotice = '';
    this.shopDeletePage = 0;
    this.upgradePage = 0;
    this.upgradeOpen = false;
    this.upgradeSource = 'camp';
    this.startNotice = '';
    this.difficultySelected = true;
    this.clearRecorded = false;
    this.runActive = true;
    this.overlay = null;
    return true;
  }

  private decodeDeck(tokens?: string[]): CardDef[] {
    if (!tokens?.length) return makeStarterDeck();
    const deck = tokens
      .map((token) => {
        const [specId, upgraded, grow] = token.split('|');
        const spec = CARD_BY_ID[specId];
        if (!spec) return null;
        let card = makeCard(spec, upgraded === '1');
        const g = Math.max(0, Math.round(Number(grow) || 0));
        if (g > 0) card = growCard(card, g);
        return card;
      })
      .filter((c): c is CardDef => !!c);
    return deck.length ? deck : makeStarterDeck();
  }

  private toSnapshot(): RunSnapshot {
    return {
      saveVersion: 2,
      runId: this.runId,
      difficulty: this.difficulty,
      node: this.index,
      hp: this.hp,
      maxHp: this.maxHp,
      turns: this.battleTurns,
      startedAt: this.startedAt,
      deck: this.deck.map((c) => `${c.specId ?? c.id}|${c.upgraded ? 1 : 0}|${c.grow ?? 0}`),
      seed: this.seed,
      branch: this.branch,
      coin: this.coin,
      normalBattleWins: this.normalBattleWins,
      startStateId: this.startChoiceId ?? null,
      startStateName: this.startStateName,
      startApplied: this.startApplied,
      startOfferIds: this.startOptions.map((s) => s.id),
      attackBonusPct: this.attackBonusPct,
      endTurnArmor: this.endTurnArmor,
      openingEnergyBonus: this.openingEnergyBonus,
      firstTurnAttackBonusPct: this.firstTurnAttackBonusPct,
      drawPerTurn: this.drawPerTurn,
      nodeStartHeal: this.nodeStartHeal,
      firstTurnFirstCardDiscount: this.firstTurnFirstCardDiscount,
      growPerWin: this.growPerWin,
      growCount: this.growCount,
      coinPerWin: this.coinPerWin,
      battleTurns: this.battleTurns,
      adPolicy: this.adPolicy.snapshot(),
      cleared: this.cleared,
      dead: this.dead,
    };
  }

  /** 节点末落盘：RunSession 先同步写本地，再由 SaveQueue 异步写云端。 */
  private persistCheckpoint(background = true): void {
    if (!this.session || !this.runActive || this.cleared || this.dead) return;
    const snapshot = this.toSnapshot();
    void this.session.commitSnapshot(snapshot, { background }).then(
      (res) => {
        if (res.conflict) this.trace('断点与云端冲突，已按云端回退');
      },
      (e) => this.trace(`断点写入失败：${(e as any)?.message || e}`),
    );
  }

  /** 失败终态：写一份 dead 快照，确保关闭/杀进程后不会被当成未完成局恢复。 */
  private persistDefeatSnapshot(): void {
    if (!this.session) return;
    const snapshot = this.toSnapshot();
    void this.session.commitSnapshot(snapshot, { background: true }).then(
      (res) => {
        if (res.conflict) this.trace('失败断点与云端冲突，已按云端回退');
      },
      (e) => this.trace(`失败断点写入失败：${(e as any)?.message || e}`),
    );
  }

  /** 切后台时补一次：当前 UI 状态先进本地，再排空云端队列。 */
  flushCheckpoint(): void {
    if (!this.session || !this.runActive || this.cleared || this.dead) return;
    this.persistCheckpoint(true);
    this.trace('切后台：本地断点已更新，云端队列开始排空');
  }

  private get current(): RouteNode {
    return this.route[this.index];
  }

  /** T30：全量特殊卡数量（X 前缀） */
  private get specialTotal(): number {
    return CARD_POOL.filter((c) => c.id.startsWith('X')).length;
  }

  /** T30：商店可用卡池 = 起始 + 常规 + 已解锁特殊；未解锁特殊卡不进池 */
  private poolIds(): string[] {
    return availablePoolIds(this.unlock, CARD_POOL.map((c) => c.id), STARTER_IDS, SHOP_REGULAR_IDS);
  }

  /** 战斗胜利奖励（卡牌二选一）池：剔除初始卡组 8 张（S1–S8），只出常规 + 已解锁特殊卡 */
  private rewardPoolIds(): string[] {
    return battleRewardPoolIds(this.unlock, CARD_POOL.map((c) => c.id), STARTER_IDS, SHOP_REGULAR_IDS);
  }

  /** v20：难度页专属背景层，让月夜断塔与门廊成为主视觉，同时压暗上下边缘保证文字对比 */
  private renderDifficultyBackdrop(bgH: number): void {
    const layer = makeNode(this.root, 'DiffBackdrop', 0, 0, W, bgH);
    const fill = layer.addComponent(Graphics);
    fill.fillColor = new Color(6, 10, 16, 255);
    fill.rect(-W / 2, -bgH / 2, W, bgH);
    fill.fill();

    const artW = Math.round((bgH * 750) / 1334);
    const art = makeNode(layer, 'DiffBgArt', 0, 0, artW, bgH);
    const sp = art.addComponent(Sprite);
    sp.sizeMode = Sprite.SizeMode.CUSTOM;
    sp.type = Sprite.Type.SIMPLE;
    sp.color = new Color(158, 174, 198, 255);
    void ArtService.bg('map').then((frame) => {
      if (frame && art.isValid && sp.isValid) sp.spriteFrame = frame;
    });

    const shade = makeNode(layer, 'DiffShade', 0, 0, W, bgH);
    const sg = shade.addComponent(Graphics);
    sg.fillColor = new Color(4, 8, 14, 54);
    sg.rect(-W / 2, -bgH / 2, W, bgH);
    sg.fill();
    // 底部渐暗：越靠近按钮区越深，避免背景石塔抢走操作区注意力
    const bands = 9;
    const bandH = 48;
    for (let i = 0; i < bands; i += 1) {
      const alpha = Math.round(150 * (1 - i / bands));
      sg.fillColor = new Color(4, 8, 13, alpha);
      sg.rect(-W / 2, -bgH / 2 + i * bandH, W, bandH + 1);
      sg.fill();
    }
    // 顶部轻微压暗，保留月亮与塔尖轮廓
    for (let i = 0; i < 4; i += 1) {
      const alpha = Math.round(86 * (1 - i / 4));
      sg.fillColor = new Color(4, 8, 13, alpha);
      sg.rect(-W / 2, bgH / 2 - (i + 1) * 36, W, 37);
      sg.fill();
    }
  }

  /** T29 开始页：六档难度，默认最高已解锁档，锁档展示解锁条件 */
  private renderDifficultyChoice(): void {
    // 必须销毁旧节点，removeAllChildren 只是摘除，长局会累积节点/渲染数据导致微信内存异常。
    this.root.destroyAllChildren();
    void AudioService.playBgm('bgm_map');
    const bgH = layoutHeight();
    const safe = getSafeInsets();
    const safeTop = bgH / 2 - safe.top;
    const safeBottom = -bgH / 2 + safe.bottom;
    const maxUnlocked = unlockedMaxDifficulty(this.progress);
    const selected = difficultyTier(this.difficulty);
    const selectedUnlocked = isDifficultyUnlocked(this.difficulty, this.progress);

    this.renderDifficultyBackdrop(bgH);

    const gold = new Color(230, 194, 122, 255);
    const ivory = new Color(244, 233, 210, 255);

    // 标题两侧的细金线与菱形装饰
    const titleDeco = makeNode(this.root, 'DiffTitleDeco', 0, safeTop - 28, 660, 24);
    const dg = titleDeco.addComponent(Graphics);
    dg.lineWidth = 1.2;
    dg.strokeColor = new Color(212, 178, 112, 160);
    dg.moveTo(-330, 0);
    dg.lineTo(-238, 0);
    dg.stroke();
    dg.moveTo(238, 0);
    dg.lineTo(330, 0);
    dg.stroke();
    fillDiamond(dg, -228, 0, 4, new Color(230, 194, 122, 190));
    fillDiamond(dg, 228, 0, 4, new Color(230, 194, 122, 190));

    const title = makeLabel(this.root, 'DiffTitle', 0, safeTop - 28, 660, 56, 36, ivory);
    title.horizontalAlign = Label.HorizontalAlign.CENTER;
    title.isBold = true;
    title.enableOutline = true;
    title.outlineColor = new Color(54, 36, 12, 255);
    title.outlineWidth = 2;
    title.string = '选择难度 · 六档系数';

    const sub = makeLabel(this.root, 'DiffSub', 0, safeTop - 80, 680, 36, 21, new Color(122, 224, 182, 255));
    sub.horizontalAlign = Label.HorizontalAlign.CENTER;
    sub.string = `已解锁 D1–D${maxUnlocked} · 默认选中最高档 · 失败不解锁，通关后逐档开放`;

    const notice = makeLabel(this.root, 'DiffNotice', 0, safeTop - 123, 680, 36, 20, new Color(245, 205, 120, 255));
    notice.horizontalAlign = Label.HorizontalAlign.CENTER;
    notice.string = this.difficultyNotice || 'D2 通关 1 次解锁；D3–D6 必须依次通关上一档。';

    if (this.localOnly) {
      const localTip = makeLabel(this.root, 'LocalModeTip', 0, safeTop - 165, 680, 38, 17, new Color(226, 178, 110, 255));
      localTip.horizontalAlign = Label.HorizontalAlign.CENTER;
      localTip.string = '本地模式：未同意隐私政策，云存档/排行榜不可用，进度仅保存在本机';
    }

    const cardsTopEdge = safeTop - (this.localOnly ? 195 : 154);
    const rowStep = 184;
    const cardW = 316;
    const cardH = 170;
    const cardTop = cardsTopEdge - cardH / 2;
    DIFFICULTY_TIERS.forEach((tier, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = col === 0 ? -166 : 166;
      const y = cardTop - row * rowStep;
      const unlocked = isDifficultyUnlocked(tier.id, this.progress);
      const isSelected = tier.id === this.difficulty;
      const card = makeNode(this.root, `Diff${tier.id}`, x, y, cardW, cardH);
      const cg = card.addComponent(Graphics);

      if (isSelected) {
        // 选中档：外发光 + 暖金棕底 + 双层金边，形成页面唯一视觉焦点
        fillRoundBox(cg, cardW + 12, cardH + 12, 22, new Color(242, 186, 82, 24));
        fillRoundBox(cg, cardW + 5, cardH + 5, 19, new Color(242, 186, 82, 28));
        fillRoundBox(cg, cardW, cardH, 16, new Color(82, 64, 34, 248));
        fillRoundBox(cg, cardW - 12, 66, 12, new Color(166, 128, 62, 42));
        strokeRoundBox(cg, cardW, cardH, 16, new Color(238, 199, 118, 255), 2.6);
        strokeRoundBox(cg, cardW - 8, cardH - 8, 12, new Color(255, 238, 188, 92), 1);
      } else if (unlocked) {
        fillRoundBox(cg, cardW, cardH, 16, new Color(21, 45, 53, 246));
        fillRoundBox(cg, cardW - 12, 66, 12, new Color(120, 200, 180, 26));
        strokeRoundBox(cg, cardW, cardH, 16, new Color(130, 202, 186, 220), 1.6);
      } else {
        fillRoundBox(cg, cardW, cardH, 16, new Color(16, 25, 38, 246));
        fillRoundBox(cg, cardW - 12, 66, 12, new Color(108, 138, 170, 22));
        strokeRoundBox(cg, cardW, cardH, 16, new Color(116, 140, 166, 205), 1.5);
      }

      // 四角金色纹饰，沿用项目现有公共角标素材
      const cornerColor = isSelected
        ? new Color(255, 226, 160, 255)
        : unlocked
          ? new Color(196, 224, 212, 215)
          : new Color(183, 164, 126, 190);
      void ArtService.frame('main', 'ui/A1_ui_common/ui_corner_deco').then((frame) => {
        if (!frame || !card.isValid) return;
        const ox = cardW / 2 - 18;
        const oy = cardH / 2 - 18;
        const corners: Array<[number, number, number]> = [
          [-ox, oy, 0],
          [ox, oy, -90],
          [ox, -oy, 180],
          [-ox, -oy, 90],
        ];
        corners.forEach(([cx, cy, angle], idx) => {
          const n = makeNode(card, `Corner${idx}`, cx, cy, 28, 28);
          n.angle = angle;
          const s = n.addComponent(Sprite);
          s.sizeMode = Sprite.SizeMode.CUSTOM;
          s.type = Sprite.Type.SIMPLE;
          s.spriteFrame = frame;
          s.color = cornerColor;
        });
      });

      const headColor = isSelected
        ? new Color(255, 228, 156, 255)
        : unlocked
          ? new Color(230, 244, 236, 255)
          : new Color(206, 216, 230, 255);
      const head = makeLabel(card, 'Head', -19, cardH / 2 - 28, 246, 30, 21, headColor);
      head.horizontalAlign = Label.HorizontalAlign.LEFT;
      head.isBold = true;
      head.string = `${isSelected ? '▶ ' : ''}${tier.name} · ${unlocked ? '已解锁' : '未解锁'}`;

      const statsColor = isSelected
        ? new Color(246, 235, 214, 255)
        : unlocked
          ? new Color(222, 236, 232, 255)
          : new Color(182, 196, 214, 255);
      const body = makeLabel(card, 'Body', -23, 5, 242, 50, 18, statsColor);
      body.horizontalAlign = Label.HorizontalAlign.LEFT;
      body.verticalAlign = Label.VerticalAlign.TOP;
      body.lineHeight = 25;
      body.string = `敌血 ${tier.enemyHpScale.toFixed(2)} · 意图 ${tier.intentDamageScale.toFixed(2)}\n商店 ${tier.shopPriceScale.toFixed(2)} · 血量 ${tier.playerHpScale.toFixed(2)}`;

      const footColor = isSelected
        ? new Color(248, 214, 132, 255)
        : unlocked
          ? new Color(166, 220, 205, 240)
          : new Color(150, 168, 192, 255);
      const foot = makeLabel(card, 'Foot', -23, -49, 242, 26, 17, footColor);
      foot.horizontalAlign = Label.HorizontalAlign.LEFT;
      foot.lineHeight = 22;
      foot.string = unlocked ? tier.unlock : `锁：${tier.unlock}`;

      if (!unlocked) {
        const lock = makeNode(card, 'LockIcon', cardW / 2 - 26, cardH / 2 - 28, 22, 22);
        const ls = lock.addComponent(Sprite);
        ls.sizeMode = Sprite.SizeMode.CUSTOM;
        ls.type = Sprite.Type.SIMPLE;
        ls.color = new Color(150, 170, 195, 235);
        void ArtService.frame('main', 'ui/A1_ui_common/ui_icon_lock').then((frame) => {
          if (frame && lock.isValid && ls.isValid) ls.spriteFrame = frame;
        });
      }

      if (isSelected) {
        const badge = makeNode(card, 'CurrentBadge', 128, -3, 50, 50);
        const bg = badge.addComponent(Graphics);
        bg.fillColor = new Color(92, 68, 32, 255);
        bg.circle(0, 0, 25);
        bg.fill();
        bg.lineWidth = 1.8;
        bg.strokeColor = new Color(244, 208, 130, 255);
        bg.circle(0, 0, 25);
        bg.stroke();
        bg.lineWidth = 1;
        bg.strokeColor = new Color(255, 235, 180, 105);
        bg.circle(0, 0, 20);
        bg.stroke();
        const bl = makeLabel(badge, 'BadgeText', 0, 0, 48, 40, 14, new Color(255, 235, 180, 255));
        bl.horizontalAlign = Label.HorizontalAlign.CENTER;
        bl.verticalAlign = Label.VerticalAlign.CENTER;
        bl.lineHeight = 16;
        bl.isBold = true;
        bl.string = '当前\n选择';
      }

      card.on(Node.EventType.TOUCH_END, () => {
        if (!unlocked) {
          this.difficultyNotice = `${tier.name} 尚未解锁：${tier.unlock}`;
          this.renderDifficultyChoice();
          return;
        }
        this.difficulty = tier.id;
        this.difficultyNotice = `已选 ${tier.name}，本局生效，不改变已保存断点`;
        this.trace(`难度选择 D${tier.id} ${tier.name}`);
        this.renderDifficultyChoice();
      }, this);
    });

    // 当前配置横条：圆角磨砂底 + 细金描边，避免文本直接压在背景画上
    const summaryY = safeBottom + 213;
    const summaryBg = makeNode(this.root, 'DiffSummaryBg', 0, summaryY, 660, 42);
    const sbg = summaryBg.addComponent(Graphics);
    fillRoundBox(sbg, 660, 42, 21, new Color(8, 14, 22, 218));
    strokeRoundBox(sbg, 660, 42, 21, new Color(160, 132, 82, 190), 1.2);
    fillDiamond(sbg, -310, 0, 4, new Color(214, 180, 112, 230));
    fillDiamond(sbg, 310, 0, 4, new Color(214, 180, 112, 230));
    const selectedLine = makeLabel(this.root, 'DiffSelected', 0, summaryY, 616, 40, 21, new Color(238, 228, 208, 255));
    selectedLine.horizontalAlign = Label.HorizontalAlign.CENTER;
    selectedLine.string = `当前：${selected.name} · ${difficultySummary(selected)}${selectedUnlocked ? '' : '（未解锁）'}`;

    // 主操作按钮：祖母绿渐变层次 + 金边 + 外发光
    const startY = safeBottom + 143;
    const start = makeNode(this.root, 'DiffStart', 0, startY, 520, 68);
    const stg = start.addComponent(Graphics);
    if (selectedUnlocked) {
      fillRoundBox(stg, 534, 82, 22, new Color(50, 190, 136, 26));
      fillRoundBox(stg, 524, 74, 18, new Color(50, 190, 136, 22));
      fillRoundBox(stg, 520, 68, 15, new Color(22, 68, 53, 255));
      fillRoundBox(stg, 512, 60, 12, new Color(33, 102, 77, 255));
      fillRoundBox(stg, 498, 25, 9, new Color(104, 192, 148, 40));
      strokeRoundBox(stg, 520, 68, 15, new Color(232, 196, 116, 255), 2.6);
      strokeRoundBox(stg, 510, 58, 11, new Color(255, 242, 196, 95), 1);
      fillDiamond(stg, -230, 0, 4.5, new Color(246, 214, 142, 235));
      fillDiamond(stg, 230, 0, 4.5, new Color(246, 214, 142, 235));
      stg.lineWidth = 1.2;
      stg.strokeColor = new Color(240, 206, 130, 155);
      stg.moveTo(-220, 0);
      stg.lineTo(-194, 0);
      stg.stroke();
      stg.moveTo(194, 0);
      stg.lineTo(220, 0);
      stg.stroke();
    } else {
      fillRoundBox(stg, 520, 68, 15, new Color(32, 36, 44, 235));
      strokeRoundBox(stg, 520, 68, 15, new Color(110, 118, 132, 220), 1.6);
    }
    const sl = makeLabel(start, 'Text', 0, 0, 420, 50, 27, selectedUnlocked ? new Color(255, 247, 224, 255) : new Color(170, 178, 190, 255));
    sl.horizontalAlign = Label.HorizontalAlign.CENTER;
    sl.isBold = true;
    if (selectedUnlocked) {
      sl.enableOutline = true;
      sl.outlineColor = new Color(10, 42, 30, 255);
      sl.outlineWidth = 1.5;
      start.on(Node.EventType.TOUCH_END, () => this.confirmDifficulty(), this);
    }
    sl.string = selectedUnlocked ? `以 ${selected.name} 开始` : '该档尚未解锁';

    const makeSecondary = (name: string, x: number, labelText: string, icon: 'guide' | 'rank' | 'exit', cb: () => void, fontSize = 21): void => {
      const btn = makeNode(this.root, name, x, safeBottom + 72, 194, 54);
      const g = btn.addComponent(Graphics);
      fillRoundBox(g, 194, 54, 10, new Color(13, 24, 38, 235));
      fillRoundBox(g, 184, 22, 7, new Color(110, 135, 165, 18));
      strokeRoundBox(g, 194, 54, 10, new Color(142, 122, 86, 210), 1.5);
      const iconColor = new Color(224, 192, 126, 235);
      if (icon === 'guide') {
        g.lineWidth = 1.6;
        g.strokeColor = iconColor;
        g.circle(-68, 0, 8);
        g.stroke();
        fillDiamond(g, -68, 0, 3, iconColor);
        g.lineWidth = 1.1;
        g.moveTo(-80, 0);
        g.lineTo(-76, 0);
        g.stroke();
        g.moveTo(-60, 0);
        g.lineTo(-56, 0);
        g.stroke();
        g.moveTo(-68, -12);
        g.lineTo(-68, -9);
        g.stroke();
        g.moveTo(-68, 9);
        g.lineTo(-68, 12);
        g.stroke();
      } else if (icon === 'rank') {
        g.fillColor = iconColor;
        g.roundRect(-76, -7, 5, 9, 1);
        g.fill();
        g.roundRect(-69, -10, 5, 15, 1);
        g.fill();
        g.roundRect(-62, -7, 5, 12, 1);
        g.fill();
      } else {
        g.lineWidth = 1.6;
        g.strokeColor = iconColor;
        g.roundRect(-76, -8, 12, 16, 2);
        g.stroke();
        g.lineWidth = 1.4;
        g.moveTo(-64, 0);
        g.lineTo(-54, 0);
        g.stroke();
        g.moveTo(-58, 4);
        g.lineTo(-54, 0);
        g.lineTo(-58, -4);
        g.stroke();
      }
      const l = makeLabel(btn, 'Text', 12, 0, 150, 44, fontSize, new Color(236, 228, 210, 255));
      l.horizontalAlign = Label.HorizontalAlign.CENTER;
      l.verticalAlign = Label.VerticalAlign.CENTER;
      l.string = labelText;
      btn.on(Node.EventType.TOUCH_END, cb, this);
    };

    makeSecondary('DiffGuide', -224, '新手引导', 'guide', () => this.openTutorial(), 21);
    makeSecondary('DiffRank', 0, '排行榜', 'rank', () => {
      openRank(this.root, this.rank, { localOnly: this.localOnly });
    }, 21);
    makeSecondary('DiffExit', 224, '退出爬塔', 'exit', () => this.quit(), 21);

    // T06：开始页常驻三份协议入口（首次启动另有同意弹窗）。
    const legalItems: Array<{ key: string; text: string }> = [
      { key: 'user', text: '用户协议' },
      { key: 'privacy', text: '隐私政策' },
      { key: 'minor', text: '未成年人保护' },
    ];
    legalItems.forEach((item, i) => {
      const link = makeLabel(
        this.root,
        `LegalLink_${item.key}`,
        -220 + i * 220,
        safeBottom + 17,
        206,
        34,
        19,
        new Color(147, 166, 188, 255),
      );
      link.horizontalAlign = Label.HorizontalAlign.CENTER;
      link.verticalAlign = Label.VerticalAlign.CENTER;
      link.string = `《${item.text}》`;
      link.node.on(Node.EventType.TOUCH_END, () => openLegal(this.root, item.key), this);
    });
  }

  /** 确认难度：重建本局路线，按四组系数初始化角色血量；从第 0 节点重新开始 */
  private confirmDifficulty(): void {
    if (!isDifficultyUnlocked(this.difficulty, this.progress)) {
      this.difficultyNotice = `D${this.difficulty} 尚未解锁`;
      this.renderDifficultyChoice();
      return;
    }
    this.openingNewRun = true;
    this.resetRunState();
    const tier = difficultyTier(this.difficulty);
    this.trace(`难度确认 D${this.difficulty} ${tier.name}：${difficultySummary(tier)}；路线 ${routeStats(this.route).total} 节点 / ${routeStats(this.route).battles} 场战斗`);
    this.track?.startRun({
      difficulty: this.difficulty,
      deck: this.deck.length,
      seed: this.seed,
      source: 'new',
      node: this.index,
      hp: this.hp,
      maxHp: this.maxHp,
    });
    // 第 0 节点起点也落一份，误杀在起始三选一时仍能回来
    this.persistCheckpoint();
    this.render();
    this.maybeShowTutorial();
  }

  /** 新局全量重置；不能只重置难度相关字段，否则上一局牌组/金币/广告计数会串局 */
  private resetRunState(): void {
    this.difficultySelected = true;
    this.clearRecorded = false;
    this.rankSettled = false;
    this.rankResultAppended = false;
    this.rankSubmitPromise = null;
    this.quitInProgress = false;
    this.runActive = true;
    this.runId = `run-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    this.startedAt = Date.now();
    this.seed = Math.floor(Date.now() / 1000) % 100000;
    this.route = buildRoute('shop-first', this.seed, this.difficulty);
    this.index = 0;
    this.branch = null;
    this.cleared = false;
    this.dead = false;
    this.shop = null;
    this.shopOpen = false;
    this.startOpen = false;
    this.campOpen = false;
    this.upgradeOpen = false;
    this.upgradeSource = 'camp';
    this.resumeOpen = false;
    this.resumeSaved = null;
    this.rewardOpen = false;
    this.rewardInfo = null;
    this.shopDeletePage = 0;
    this.shopNotice = '';
    this.upgradePage = 0;
    this.overlay = null;
    this.deck = makeStarterDeck();
    this.coin = 0;
    this.normalBattleWins = 0;
    this.battleTurns = 0;
    this.adRound = 0;
    this.battleEntryHp = 0;
    this.startOptions = drawStartOffer();
    this.startChoiceId = null;
    this.startStateName = '';
    this.startApplied = false;
    this.startNotice = '';
    this.attackBonusPct = 0;
    this.endTurnArmor = 0;
    this.openingEnergyBonus = 0;
    this.firstTurnAttackBonusPct = 0;
    this.drawPerTurn = 0;
    this.nodeStartHeal = 0;
    this.firstTurnFirstCardDiscount = 0;
    this.growPerWin = 0;
    this.growCount = 0;
    this.coinPerWin = 0;
    this.adPolicy = new AdPolicy();
    this.maxHp = scaledPlayerMaxHp(DEFAULT_PLAYER_MAX_HP, 0, difficultyTier(this.difficulty));
    this.hp = this.maxHp;
  }

  /** T19：首次开局自动弹新手引导；勾选“不再提示”后不再自动打扰 */
  private maybeShowTutorial(): void {
    if (tutorialDone(this.storage)) return;
    this.openTutorial();
  }

  private openTutorial(): void {
    this.trace('打开新手引导');
    // 引导层自带全屏遮罩，挂在 root 上；关闭后由回调重绘底下的界面
    new TutorialOverlay(this.root, {
      initialDontShow: tutorialDontShow(this.storage),
      onClose: (completed, dontShowAgain) => {
        setTutorialDontShow(this.storage, dontShowAgain);
        this.trace(`新手引导${completed ? '完成' : '跳过'}${dontShowAgain ? '·不再提示' : '·下次仍提示'}`);
        if (this.difficultySelected) this.render();
        else this.renderDifficultyChoice();
      },
    });
  }

  private render(): void {
    if (this.resumeOpen) {
      this.renderResume();
      return;
    }
    if (this.startOpen) {
      this.renderStart();
      return;
    }
    if (this.campOpen) {
      this.renderCamp();
      return;
    }
    if (this.upgradeOpen) {
      this.renderUpgrade();
      return;
    }
    if (this.rewardOpen) {
      this.renderReward();
      return;
    }
    if (this.shopOpen) {
      this.renderShop();
      return;
    }
    this.root.destroyAllChildren();
    void AudioService.playBgm('bgm_map');
    const bgH = layoutHeight();
    const safe = getSafeInsets();
    const safeTop = bgH / 2 - safe.top;
    const safeBottom = -bgH / 2 + safe.bottom;

    // 路线页统一压暗：保留背景石塔剪影，上下压暗托住标题与底部按钮
    const shade = makeNode(this.root, 'RouteShade', 0, 0, W, bgH);
    const sh = shade.addComponent(Graphics);
    sh.fillColor = new Color(4, 8, 14, 48);
    sh.rect(-W / 2, -bgH / 2, W, bgH);
    sh.fill();
    for (let i = 0; i < 5; i += 1) {
      const alpha = Math.round(116 * (1 - i / 5));
      sh.fillColor = new Color(4, 8, 13, alpha);
      sh.rect(-W / 2, -bgH / 2 + i * 38, W, 39);
      sh.fill();
    }
    for (let i = 0; i < 2; i += 1) {
      const alpha = Math.round(62 * (1 - i / 2));
      sh.fillColor = new Color(4, 8, 13, alpha);
      sh.rect(-W / 2, bgH / 2 - (i + 1) * 32, W, 33);
      sh.fill();
    }

    const gold = new Color(230, 194, 122, 255);
    const tier = difficultyTier(this.difficulty);

    // ---------- 顶部：小标题 + 难度名 ----------
    const eyebrowY = safeTop - 8;
    const eyebrowDeco = makeNode(this.root, 'RouteEyebrowDeco', 0, eyebrowY, 360, 24);
    const ed = eyebrowDeco.addComponent(Graphics);
    ed.lineWidth = 1;
    ed.strokeColor = new Color(218, 190, 132, 135);
    ed.moveTo(-174, 0);
    ed.lineTo(-74, 0);
    ed.stroke();
    ed.moveTo(74, 0);
    ed.lineTo(174, 0);
    ed.stroke();
    fillDiamond(ed, -64, 0, 3, new Color(230, 198, 132, 180));
    fillDiamond(ed, 64, 0, 3, new Color(230, 198, 132, 180));
    const eyebrow = makeLabel(this.root, 'RouteEyebrow', 0, eyebrowY, 140, 26, 18, new Color(220, 200, 150, 255));
    eyebrow.horizontalAlign = Label.HorizontalAlign.CENTER;
    eyebrow.isBold = true;
    eyebrow.enableWrapText = false;
    eyebrow.string = '逃 出 深 渊';

    const title = makeLabel(this.root, 'Title', 0, safeTop - 46, 560, 58, 46, new Color(245, 214, 146, 255));
    title.horizontalAlign = Label.HorizontalAlign.CENTER;
    title.isBold = true;
    title.enableOutline = true;
    title.outlineColor = new Color(58, 38, 12, 255);
    title.outlineWidth = 2;
    title.string = tier.name;

    const ornY = safeTop - 82;
    const orn = makeNode(this.root, 'RouteTitleOrnament', 0, ornY, 360, 14);
    const og = orn.addComponent(Graphics);
    og.lineWidth = 1;
    og.strokeColor = new Color(214, 178, 108, 150);
    og.moveTo(-150, 0);
    og.lineTo(-26, 0);
    og.stroke();
    og.moveTo(26, 0);
    og.lineTo(150, 0);
    og.stroke();
    fillDiamond(og, -18, 0, 2.5, new Color(217, 176, 105, 190));
    fillDiamond(og, 18, 0, 2.5, new Color(217, 176, 105, 190));
    fillDiamond(og, 0, 0, 4.5, new Color(245, 220, 161, 255));

    // ---------- 状态 HUD：5 项均分 ----------
    const hudW = 664;
    const hudH = 78;
    const hud = makeNode(this.root, 'RouteHud', 0, safeTop - 135, hudW, hudH);
    const hg = hud.addComponent(Graphics);
    fillRoundBox(hg, hudW, hudH, 12, new Color(10, 18, 29, 238));
    fillRoundBoxAt(hg, -hudW / 2 + 14, hudH / 2 - 24, hudW - 28, 14, 7, new Color(105, 135, 165, 14));
    strokeRoundBox(hg, hudW, hudH, 12, new Color(204, 172, 112, 102), 1.2);
    strokeRoundBox(hg, hudW - 8, hudH - 8, 9, new Color(255, 238, 190, 28), 1);
    // 顶部两角小折线
    hg.lineWidth = 1;
    hg.strokeColor = new Color(224, 186, 118, 105);
    hg.moveTo(-hudW / 2 + 8, hudH / 2 - 16);
    hg.lineTo(-hudW / 2 + 8, hudH / 2 - 8);
    hg.lineTo(-hudW / 2 + 16, hudH / 2 - 8);
    hg.stroke();
    hg.moveTo(hudW / 2 - 8, hudH / 2 - 16);
    hg.lineTo(hudW / 2 - 8, hudH / 2 - 8);
    hg.lineTo(hudW / 2 - 16, hudH / 2 - 8);
    hg.stroke();

    const segPad = 8;
    const segW = (hudW - segPad * 2) / 5;
    const segCenters: number[] = [];
    for (let i = 0; i < 5; i += 1) segCenters.push(-hudW / 2 + segPad + segW * (i + 0.5));
    const segLeft = (i: number): number => segCenters[i] - 48;
    for (let i = 1; i < 5; i += 1) {
      const dx = -hudW / 2 + segPad + segW * i;
      hg.lineWidth = 1;
      hg.strokeColor = new Color(255, 255, 255, 22);
      hg.moveTo(dx, -22);
      hg.lineTo(dx, 22);
      hg.stroke();
    }

    const addCaption = (i: number, text: string, icon?: 'heart' | 'coin' | 'cards'): void => {
      const baseLeft = segLeft(i);
      let textLeft = baseLeft;
      if (icon === 'heart') {
        drawHeart(hg, baseLeft + 7, 14, 6, new Color(236, 124, 116, 255));
        textLeft += 19;
      } else if (icon === 'coin') {
        drawCoinIcon(hg, baseLeft + 7, 14, 6, new Color(244, 207, 125, 255));
        textLeft += 19;
      } else if (icon === 'cards') {
        drawDeckIcon(hg, baseLeft + 7, 14, new Color(184, 201, 220, 255));
        textLeft += 19;
      }
      const cw = 94 - (textLeft - baseLeft);
      const cap = makeLabel(hud, `HudCap${i}`, textLeft + cw / 2, 14, cw, 28, 16, new Color(164, 183, 202, 255));
      cap.horizontalAlign = Label.HorizontalAlign.LEFT;
      cap.verticalAlign = Label.VerticalAlign.CENTER;
      cap.overflow = Label.Overflow.SHRINK;
      cap.enableWrapText = false;
      cap.lineHeight = 20;
      cap.string = text;
    };

    const addValueParts = (i: number, parts: Array<{ t: string; c: Color; s: number }>): void => {
      let x = segLeft(i);
      parts.forEach((p, k) => {
        const w = Math.ceil(measureText(p.t, p.s) * 1.08) + 2;
        const py = -7 - (p.s < 18 ? 2.5 : 0);
        const l = makeLabel(hud, `HudVal${i}_${k}`, x + w / 2, py, w, 28, p.s, p.c);
        l.horizontalAlign = Label.HorizontalAlign.LEFT;
        l.verticalAlign = Label.VerticalAlign.CENTER;
        l.overflow = Label.Overflow.SHRINK;
        l.enableWrapText = false;
        l.isBold = p.s >= 18;
        l.lineHeight = p.s + 4;
        l.string = p.t;
        x += w + 1;
      });
    };

    // 节点进度
    addCaption(0, '当前进度');
    addValueParts(0, [
      { t: '节点 ', c: new Color(236, 240, 246, 255), s: 20 },
      { t: String(this.index), c: new Color(244, 210, 142, 255), s: 21 },
      { t: '/12', c: new Color(144, 163, 181, 255), s: 15 },
    ]);
    const nodeBar = makeNode(hud, 'HudNodeBar', segLeft(0) + 44, -27, 88, 5);
    const nbg = nodeBar.addComponent(Graphics);
    fillRoundBox(nbg, 88, 5, 2.5, new Color(255, 255, 255, 26));
    const nodeRatio = Math.max(0, Math.min(1, this.index / 12));
    if (nodeRatio > 0) {
      fillRoundBoxAt(nbg, -44, -2.5, Math.max(4, 88 * nodeRatio), 5, 2.5, new Color(240, 206, 138, 255));
    }

    // 血量
    addCaption(1, '血量', 'heart');
    addValueParts(1, [
      { t: String(this.hp), c: new Color(255, 185, 185, 255), s: 21 },
      { t: `/${this.maxHp}`, c: new Color(144, 163, 181, 255), s: 15 },
    ]);
    const hpBar = makeNode(hud, 'HudHpBar', segLeft(1) + 44, -27, 88, 5);
    const hbg = hpBar.addComponent(Graphics);
    fillRoundBox(hbg, 88, 5, 2.5, new Color(255, 255, 255, 26));
    const hpRatio = Math.max(0, Math.min(1, this.maxHp > 0 ? this.hp / this.maxHp : 0));
    if (hpRatio > 0) {
      fillRoundBoxAt(hbg, -44, -2.5, Math.max(4, 88 * hpRatio), 5, 2.5, new Color(246, 126, 118, 255));
    }

    // 金币
    addCaption(2, '金币', 'coin');
    addValueParts(2, [{ t: String(this.coin), c: gold, s: 21 }]);

    // 本局状态
    addCaption(3, '本局状态');
    const stateName = this.startStateName || '待选';
    const stateActive = !!this.startStateName;
    const statePill = makeNode(hud, 'HudStatePill', segLeft(3) + 36, -8, 72, 26);
    const spg = statePill.addComponent(Graphics);
    fillRoundBox(spg, 72, 26, 7, stateActive ? new Color(48, 150, 128, 48) : new Color(70, 86, 104, 40));
    strokeRoundBox(spg, 72, 26, 7, stateActive ? new Color(105, 224, 196, 120) : new Color(132, 152, 176, 80), 1);
    fillDiamond(spg, -25, 0, 3, stateActive ? new Color(143, 240, 214, 255) : new Color(160, 178, 198, 255));
    const stateLabel = makeLabel(statePill, 'HudStateText', 7, 0, 48, 22, 16, stateActive ? new Color(143, 240, 214, 255) : new Color(168, 184, 202, 255));
    stateLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
    stateLabel.isBold = true;
    stateLabel.enableWrapText = false;
    stateLabel.lineHeight = 20;
    stateLabel.string = stateName;

    // 牌组
    addCaption(4, '牌组', 'cards');
    addValueParts(4, [
      { t: String(this.deck.length), c: new Color(238, 243, 248, 255), s: 21 },
      { t: ' 张', c: new Color(144, 163, 181, 255), s: 15 },
    ]);

    // ---------- 路线列表：13 节点单行卡片 + 左侧时间轴 ----------
    const listTopY = safeTop - 188;
    const rowGap = 8;
    const fixedV = 188 + 66 + 24 + 12 * rowGap;
    const avail = safeTop - safeBottom;
    const rowH = Math.max(66, Math.min(82, Math.floor((avail - fixedV) / 13)));
    const listBottomY = listTopY - 13 * rowH - 12 * rowGap;
    const spineX = -301;
    const cardX = 32;
    const cardW = 600;

    const spineNode = makeNode(this.root, 'RouteSpine', 0, 0, W, bgH);
    const sg = spineNode.addComponent(Graphics);
    const topLineY = listTopY - 12;
    const bottomLineY = listBottomY + 12;
    sg.fillColor = new Color(118, 142, 166, 62);
    sg.rect(spineX - 1, bottomLineY, 2, topLineY - bottomLineY);
    sg.fill();
    const rowCenterY = (i: number): number => listTopY - rowH / 2 - i * (rowH + rowGap);
    const progressIdx = this.cleared ? this.route.length - 1 : Math.max(0, Math.min(this.route.length - 1, this.index));
    const progressEndY = rowCenterY(progressIdx);
    if (topLineY - progressEndY > 4) {
      sg.fillColor = new Color(100, 220, 190, 16);
      sg.rect(spineX - 4, progressEndY, 8, topLineY - progressEndY);
      sg.fill();
      const bands = 22;
      const totalH = topLineY - progressEndY;
      const bandH = totalH / bands;
      for (let b = 0; b < bands; b += 1) {
        const t = bands <= 1 ? 0 : b / (bands - 1);
        const r = Math.round(75 + (230 - 75) * t);
        const gr = Math.round(191 + (186 - 191) * t);
        const bl = Math.round(164 + (106 - 164) * t);
        sg.fillColor = this.cleared ? new Color(95, 214, 186, 255) : new Color(r, gr, bl, 240);
        sg.rect(spineX - 1.2, topLineY - (b + 1) * bandH - 0.5, 2.4, bandH + 1);
        sg.fill();
      }
    }

    this.route.forEach((n, i) => {
      const rowY = rowCenterY(i);
      const isCurrent = i === this.index && !this.cleared && !this.dead;
      const done = i < this.index || this.cleared;
      const kind = n.kind;
      const kindAccent = ROUTE_KIND_COLOR[kind] || gold;
      const row = makeNode(this.root, `Node${i}`, 0, rowY, W, rowH);

      // 左侧节点徽章
      const marker = makeNode(row, `Marker${i}`, spineX, 0, 66, rowH);
      const mg = marker.addComponent(Graphics);
      let markerTextColor = new Color(198, 211, 226, 255);
      if (done) {
        mg.fillColor = new Color(93, 216, 186, 26);
        mg.circle(0, 0, 19);
        mg.fill();
        mg.fillColor = new Color(24, 86, 74, 255);
        mg.circle(0, 0, 16);
        mg.fill();
        mg.lineWidth = 1.8;
        mg.strokeColor = new Color(114, 220, 191, 255);
        mg.circle(0, 0, 16);
        mg.stroke();
        // 右上角完成对勾
        mg.fillColor = new Color(119, 224, 197, 255);
        mg.circle(12, 11, 8);
        mg.fill();
        mg.lineWidth = 1.6;
        mg.strokeColor = new Color(11, 50, 43, 255);
        mg.moveTo(8.5, 11);
        mg.lineTo(11, 13.5);
        mg.lineTo(15.5, 8.5);
        mg.stroke();
        markerTextColor = new Color(215, 255, 243, 255);
      } else if (isCurrent) {
        fillDiamond(mg, 0, 0, 26, new Color(242, 194, 104, 28));
        fillDiamond(mg, 0, 0, 21, new Color(236, 189, 101, 255));
        strokeDiamond(mg, 0, 0, 21, new Color(255, 227, 163, 255), 2);
        strokeDiamond(mg, 0, 0, 17, new Color(255, 239, 196, 120), 1);
        markerTextColor = new Color(42, 27, 6, 255);
      } else {
        const ring = kind === 'elite'
          ? new Color(174, 140, 246, 160)
          : kind === 'boss'
            ? new Color(240, 110, 100, 175)
            : new Color(142, 166, 192, 150);
        mg.fillColor = new Color(11, 19, 30, 255);
        mg.circle(0, 0, 15);
        mg.fill();
        mg.lineWidth = 1.5;
        mg.strokeColor = ring;
        mg.circle(0, 0, 15);
        mg.stroke();
        markerTextColor = kind === 'elite'
          ? new Color(224, 208, 255, 255)
          : kind === 'boss'
            ? new Color(255, 211, 207, 255)
            : new Color(198, 211, 226, 255);
      }
      const numLabel = makeLabel(marker, 'Num', 0, 0, 50, 24, isCurrent ? 17 : 15, markerTextColor);
      numLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
      numLabel.verticalAlign = Label.VerticalAlign.CENTER;
      numLabel.isBold = true;
      numLabel.enableWrapText = false;
      numLabel.lineHeight = 18;
      numLabel.string = String(i).padStart(2, '0');

      // 节点卡片
      const card = makeNode(row, `Card${i}`, cardX, 0, cardW, rowH);
      const cg = card.addComponent(Graphics);
      if (isCurrent) {
        fillRoundBox(cg, cardW + 8, rowH + 8, 15, new Color(230, 174, 84, 22));
        fillRoundBox(cg, cardW + 2, rowH + 2, 12, new Color(230, 174, 84, 18));
        fillRoundBox(cg, cardW, rowH, 11, new Color(33, 31, 26, 245));
        fillRoundBoxAt(cg, -cardW / 2 + 5, -rowH / 2 + 6, 160, rowH - 12, 8, new Color(118, 84, 38, 42));
        strokeRoundBox(cg, cardW, rowH, 11, new Color(226, 180, 102, 255), 2);
        strokeRoundBox(cg, cardW - 7, rowH - 7, 8, new Color(255, 236, 190, 48), 1);
      } else {
        let fill = new Color(14, 24, 39, 238);
        let border = new Color(150, 174, 200, 62);
        if (done) {
          fill = new Color(12, 25, 31, 226);
          border = new Color(96, 180, 160, 68);
        } else if (kind === 'elite') {
          fill = new Color(19, 21, 40, 242);
          border = new Color(164, 130, 236, 92);
        } else if (kind === 'boss') {
          fill = new Color(29, 18, 24, 242);
          border = new Color(232, 106, 96, 98);
        }
        fillRoundBox(cg, cardW, rowH, 11, fill);
        strokeRoundBox(cg, cardW, rowH, 11, border, 1);
      }
      const stripColor = isCurrent
        ? new Color(236, 190, 104, 255)
        : done
          ? new Color(107, 216, 189, 110)
          : new Color(kindAccent.r, kindAccent.g, kindAccent.b, kind === 'battle' ? 135 : 165);
      fillRoundBoxAt(cg, -cardW / 2 + 2, -rowH / 2 + 14, 3, rowH - 28, 1.5, stripColor);

      // 类型图标
      const tileX = -cardW / 2 + 16 + 21;
      const tile = makeNode(card, 'TypeIcon', tileX, 0, 42, 42);
      const tg = tile.addComponent(Graphics);
      const tileAccent = done ? new Color(170, 205, 194, 200) : kindAccent;
      const tileFill = isCurrent
        ? new Color(206, 156, 70, 66)
        : done
          ? new Color(46, 92, 82, 60)
          : new Color(kindAccent.r, kindAccent.g, kindAccent.b, 34);
      const tileBorder = isCurrent
        ? new Color(244, 200, 120, 150)
        : done
          ? new Color(105, 180, 160, 75)
          : new Color(kindAccent.r, kindAccent.g, kindAccent.b, 92);
      fillRoundBox(tg, 42, 42, 9, tileFill);
      strokeRoundBox(tg, 42, 42, 9, tileBorder, 1);
      drawRouteNodeIcon(tg, kind, isCurrent ? new Color(255, 227, 166, 255) : tileAccent);

      // 标题：主标题 + 类型词双色排版
      const split = splitRouteTitle(n.title, kind);
      const titleFont = isCurrent ? 25 : 24;
      const mainColor = done
        ? new Color(179, 201, 193, 255)
        : isCurrent
          ? new Color(255, 243, 217, 255)
          : new Color(241, 245, 250, 255);
      const tagColor = done
        ? new Color(143, 199, 181, 255)
        : isCurrent
          ? new Color(246, 209, 140, 255)
          : kindAccent;
      let xCursor = -cardW / 2 + 16 + 42 + 13;
      const mainW = Math.ceil(measureText(split.main, titleFont) * 1.06) + 4;
      const mainLabel = makeLabel(card, 'TitleMain', xCursor + mainW / 2, 0, mainW, rowH - 10, titleFont, mainColor);
      mainLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
      mainLabel.verticalAlign = Label.VerticalAlign.CENTER;
      mainLabel.overflow = Label.Overflow.SHRINK;
      mainLabel.enableWrapText = false;
      mainLabel.isBold = !done;
      mainLabel.lineHeight = titleFont + 4;
      mainLabel.string = split.main;
      xCursor += mainW;
      if (split.tag) {
        const dotW = 18;
        const dot = makeLabel(card, 'TitleDot', xCursor + dotW / 2, 0, dotW, rowH - 10, titleFont, new Color(111, 128, 148, 255));
        dot.horizontalAlign = Label.HorizontalAlign.CENTER;
        dot.verticalAlign = Label.VerticalAlign.CENTER;
        dot.enableWrapText = false;
        dot.lineHeight = titleFont + 4;
        dot.string = '·';
        xCursor += dotW;
        const tagRight = 190;
        const tagW = Math.max(60, tagRight - xCursor);
        const tag = makeLabel(card, 'TitleTag', xCursor + tagW / 2, 0, tagW, rowH - 10, titleFont, tagColor);
        tag.horizontalAlign = Label.HorizontalAlign.LEFT;
        tag.verticalAlign = Label.VerticalAlign.CENTER;
        tag.overflow = Label.Overflow.SHRINK;
        tag.enableWrapText = false;
        tag.isBold = isCurrent;
        tag.lineHeight = titleFont + 4;
        tag.string = split.tag;
      }

      // 右侧状态 / 箭头
      if (done) {
        const pill = makeNode(card, 'DonePill', cardW / 2 - 16 - 39, 0, 78, 28);
        const pg = pill.addComponent(Graphics);
        fillRoundBox(pg, 78, 28, 14, new Color(40, 125, 105, 50));
        strokeRoundBox(pg, 78, 28, 14, new Color(105, 215, 185, 105), 1);
        pg.lineWidth = 1.6;
        pg.strokeColor = new Color(139, 230, 206, 255);
        pg.moveTo(-28, 0);
        pg.lineTo(-24.5, -3.5);
        pg.lineTo(-18, 3.5);
        pg.stroke();
        const pl = makeLabel(pill, 'Text', 9, 0, 52, 24, 14, new Color(139, 230, 206, 255));
        pl.horizontalAlign = Label.HorizontalAlign.CENTER;
        pl.verticalAlign = Label.VerticalAlign.CENTER;
        pl.isBold = true;
        pl.enableWrapText = false;
        pl.lineHeight = 18;
        pl.string = '已通过';
      } else if (isCurrent) {
        const pill = makeNode(card, 'CurrentPill', cardW / 2 - 16 - 38, 0, 76, 30);
        const pg = pill.addComponent(Graphics);
        fillRoundBox(pg, 84, 38, 19, new Color(244, 196, 104, 34));
        fillRoundBox(pg, 76, 30, 15, new Color(240, 194, 106, 255));
        strokeRoundBox(pg, 76, 30, 15, new Color(255, 231, 174, 255), 1);
        pg.fillColor = new Color(91, 54, 6, 255);
        pg.circle(-24, 0, 3.2);
        pg.fill();
        const pl = makeLabel(pill, 'Text', 7, 0, 46, 24, 15, new Color(43, 26, 5, 255));
        pl.horizontalAlign = Label.HorizontalAlign.CENTER;
        pl.verticalAlign = Label.VerticalAlign.CENTER;
        pl.isBold = true;
        pl.enableWrapText = false;
        pl.lineHeight = 18;
        pl.string = '当前';
      } else {
        const chev = makeNode(card, 'Chevron', cardW / 2 - 16 - 14, 0, 28, 28);
        const chg = chev.addComponent(Graphics);
        const chevColor = kind === 'elite'
          ? new Color(199, 165, 255, 150)
          : kind === 'boss'
            ? new Color(255, 139, 130, 160)
            : new Color(168, 188, 210, 108);
        chg.fillColor = new Color(8, 14, 23, 110);
        chg.circle(0, 0, 14);
        chg.fill();
        chg.lineWidth = 1.4;
        chg.strokeColor = new Color(chevColor.r, chevColor.g, chevColor.b, 64);
        chg.circle(0, 0, 14);
        chg.stroke();
        chg.lineWidth = 1.8;
        chg.strokeColor = chevColor;
        chg.moveTo(-2, 5);
        chg.lineTo(3, 0);
        chg.lineTo(-2, -5);
        chg.stroke();
      }

      if (isCurrent && !this.overlay) row.on(Node.EventType.TOUCH_END, () => this.enterNode(), this);
    });

    // ---------- 底部：退出爬塔 ----------
    const btnW = 292;
    const btnH = 54;
    const exit = makeNode(this.root, 'ExitRun', 0, safeBottom + 12 + btnH / 2, btnW, btnH);
    const eg = exit.addComponent(Graphics);
    fillChamfer(eg, 0, 0, btnW + 10, btnH + 10, 13, new Color(230, 180, 90, 22));
    fillChamfer(eg, 0, 0, btnW, btnH, 11, new Color(206, 160, 88, 255));
    fillChamfer(eg, 0, 0, btnW - 4, btnH - 4, 10, new Color(19, 31, 45, 255));
    // 内层金线描边
    eg.lineWidth = 1;
    eg.strokeColor = new Color(240, 206, 138, 62);
    traceChamfer(eg, 0, 0, btnW - 8, btnH - 8, 9);
    eg.stroke();
    fillDiamond(eg, -btnW / 2 + 25, 0, 3, new Color(205, 162, 95, 255));
    fillDiamond(eg, btnW / 2 - 25, 0, 3, new Color(205, 162, 95, 255));
    drawDoorIcon(eg, -48, 0, new Color(232, 200, 135, 255));
    const exitLabel = makeLabel(exit, 'Text', 14, 0, 132, 44, 23, new Color(245, 230, 196, 255));
    exitLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
    exitLabel.verticalAlign = Label.VerticalAlign.CENTER;
    exitLabel.isBold = true;
    exitLabel.enableWrapText = false;
    exitLabel.string = '退出爬塔';
    exit.on(Node.EventType.TOUCH_END, () => this.quit(), this);

    if (this.overlay) this.renderOverlay(bgH);
    if (this.adShowing) this.renderAdCover(bgH);
  }

  /** T25 商店：6 个货位（5 卡 + 1 删卡）+ 金币余额，售出状态在本局内保留；界面由 ShopPanel 纯代码绘制 */
  private renderShop(): void {
    this.root.destroyAllChildren();
    void AudioService.playBgm('bgm_map');
    const bgH = layoutHeight();
    const shop = this.shop!;
    const remaining = this.adPolicy.remaining('shop_refresh');
    const offers: ShopPanelOffer[] = shop.offers.map((offer) => {
      const state: ShopSlotState = offer.sold
        ? 'sold'
        : this.deck.length >= MAX_DECK_SIZE
          ? 'full'
          : this.coin < offer.price
            ? 'poor'
            : 'ok';
      return {
        id: offer.spec.id,
        name: offer.spec.name,
        type: offer.spec.type,
        cost: offer.spec.cost,
        text: offer.spec.text,
        price: offer.price,
        state,
      };
    });
    const delPrice = shop.deleteCount >= MAX_DELETES
      ? deletePrice(MAX_DELETES - 1, this.difficulty)
      : shop.nextDeletePrice();
    renderShopPanel(this.root, bgH, {
      coin: this.coin,
      deckCount: this.deck.length,
      maxDeck: MAX_DECK_SIZE,
      deleteCount: shop.deleteCount,
      maxDeletes: MAX_DELETES,
      deletePrice: delPrice,
      deleteEnabled: shop.canDelete(this.coin, this.deck.length),
      notice: this.shopNotice || `5 张卡 + 1 个删卡位；可看广告刷新货位 ${remaining}/3 次。`,
      offers,
      refreshRemaining: remaining,
      refreshEnabled: this.adPolicy.canShow('shop_refresh').ok && shop.unsoldCount() > 0,
    }, {
      onBuy: (index: number) => this.buyOffer(index),
      onDelete: () => this.showDeletePicker(0),
      onRefresh: () => this.refreshShopOffers(),
      onLeave: () => this.leaveShop(),
    });

    if (this.overlay) this.renderOverlay(bgH);
    if (this.adShowing) this.renderAdCover(bgH);
  }

  /** 商店广告刷新：只重抽未售卡位，删卡次数/价格不变，不补金币 */
  private refreshShopOffers(): void {
    const shop = this.shop;
    if (!shop) return;
    if (!this.adPolicy.canShow('shop_refresh').ok) {
      this.shopNotice = '本局商店刷新 3 次已用完，不能再看广告';
      this.render();
      return;
    }
    if (shop.unsoldCount() === 0) {
      this.shopNotice = '5 个卡位都已售出，没有可刷新货位';
      this.render();
      return;
    }
    this.requestAd('shop_refresh', undefined, () => {
      const used = this.adPolicy.used('shop_refresh');
      const ok = shop.refresh((this.seed + 977 * used) % 100000);
      this.shopNotice = ok ? `货位已重抽，未售卡位换新；删卡次数与价格不变` : '没有可刷新货位';
      this.trace(`商店刷新货位：第 ${used}/3 次，未售 ${shop.unsoldCount()} 个，金币 ${this.coin} 未变`);
      this.render();
    }, (msg) => {
      this.shopNotice = msg;
      this.render();
    });
  }

  private buyOffer(index: number): void {
    const shop = this.shop;
    if (!shop) return;
    const offer = shop.offers[index];
    if (!offer || offer.sold) {
      this.shopNotice = '这个货位已经买过了';
      this.render();
      return;
    }
    if (this.deck.length >= MAX_DECK_SIZE) {
      this.shopNotice = `牌组已达软上限 ${MAX_DECK_SIZE} 张`;
      this.render();
      return;
    }
    if (this.coin < offer.price) {
      this.shopNotice = `金币不足：需要 ${offer.price}，现有 ${this.coin}`;
      this.render();
      return;
    }
    if (!shop.buy(index, this.coin, this.deck.length)) {
      this.shopNotice = '购买失败';
      this.render();
      return;
    }
    this.coin -= offer.price;
    this.deck.push(makeCard(offer.spec));
    this.shopNotice = `买入 ${offer.spec.name}，花费 ${offer.price} 枚，牌组 ${this.deck.length} 张`;
    this.trace(`商店买入 ${offer.spec.name} ${offer.price} 枚，余额 ${this.coin}，牌组 ${this.deck.length}`);
    this.render();
  }

  /** 删卡选择：每页 4 张，点选后立即扣费并回商店 */
  private showDeletePicker(page: number): void {
    const shop = this.shop;
    if (!shop) return;
    if (!shop.canDelete(this.coin, this.deck.length)) {
      this.shopNotice = '当前不能删卡：金币不足、牌组只剩 1 张或已删满 3 次';
      this.render();
      return;
    }
    const pages = Math.max(1, Math.ceil(this.deck.length / 4));
    this.shopDeletePage = Math.min(Math.max(0, page), pages - 1);
    const slice = this.deck.slice(this.shopDeletePage * 4, this.shopDeletePage * 4 + 4);
    const options: OverlayOption[] = slice.map((card, i) => {
      const index = this.shopDeletePage * 4 + i;
      return {
        label: `删 ${card.name}（${card.cost} 费）${card.text}`,
        action: () => this.deleteAt(index),
      };
    });
    if (pages > 1) {
      options.push({
        label: `下一页（${this.shopDeletePage + 1}/${pages}）`,
        action: () => this.showDeletePicker((this.shopDeletePage + 1) % pages),
      });
    } else {
      options.push({ label: '返回商店', action: () => this.render() });
    }
    this.overlay = {
      title: `商店 · 删卡 ${shop.nextDeletePrice()} 枚`,
      body: `选择 1 张从本局牌组永久移除。第 ${this.shopDeletePage + 1}/${pages} 页。`,
      options,
    };
    this.render();
  }

  private deleteAt(index: number): void {
    const shop = this.shop;
    if (!shop || !shop.canDelete(this.coin, this.deck.length)) return;
    const price = shop.nextDeletePrice();
    const removed = this.deck[index];
    if (!removed) return;
    this.deck.splice(index, 1);
    this.coin -= price;
    shop.markDeleted();
    this.shopNotice = `删掉 ${removed.name}，花费 ${price} 枚，牌组 ${this.deck.length} 张`;
    this.trace(`商店删卡 ${removed.name} ${price} 枚，余额 ${this.coin}，牌组 ${this.deck.length}`);
    this.shopDeletePage = 0;
    this.render();
  }

  private leaveShop(): void {
    this.trace(`离开商店，余额 ${this.coin}，牌组 ${this.deck.length}`);
    this.shopOpen = false;
    this.overlay = null;
    this.shopNotice = '';
    this.advance();
  }

  private renderOverlay(bgH: number): void {
    const o = this.overlay!;
    const cover = makePanel(this.root, 'Overlay', 0, 0, W, bgH, new Color(8, 10, 14, 255));
    cover.on(Node.EventType.TOUCH_END, () => { /* 弹层遮罩吞掉底层点击 */ }, this);
    const card = makePanel(cover, 'Card', 0, 0, 680, 720, new Color(30, 38, 52, 255));
    const t = makeLabel(card, 'Title', 0, 310, 630, 50, 32);
    t.horizontalAlign = Label.HorizontalAlign.CENTER;
    t.string = o.title;
    const b = makeLabel(card, 'Body', 0, 208, 620, 136, 24, new Color(190, 200, 215, 255));
    b.lineHeight = 30;
    b.horizontalAlign = Label.HorizontalAlign.CENTER;
    b.verticalAlign = Label.VerticalAlign.TOP;
    b.string = o.body;

    o.options.slice(0, 5).forEach((opt, i) => {
      const y = 90 - i * 86;
      const btn = makePanel(card, `Opt${i}`, 0, y, 580, 72, new Color(62, 92, 140, 255));
      const l = makeLabel(btn, 'Text', 0, 0, 570, 64, 22);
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
    if (!this.difficultySelected) {
      this.renderDifficultyChoice();
      return;
    }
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
      this.showCampChoice();
      return;
    }
    if (n.kind === 'shop') {
      if (!this.shop) {
        this.shop = new ShopState(
          (this.seed + n.index * 7919) % 100000,
          this.poolIds(),
          this.difficulty,
        );
      }
      this.shopOpen = true;
      this.shopNotice = '';
      this.overlay = null;
      this.trace(`进入商店 金币 ${this.coin} 牌组 ${this.deck.length} 张`);
      this.render();
      return;
    }
    this.startBattle(n);
  }

  private showStartChoice(): void {
    if (this.startApplied) {
      this.advance();
      return;
    }
    // T44：展示面为空（首进/配置后首次）时从九态池抽三选一
    if (!this.startOptions.length) this.startOptions = drawStartOffer();
    // T19 视觉优化：起始页改用全屏定制面板，不再走通用 overlay
    this.overlay = null;
    this.startOpen = true;
    this.render();
  }

  private selectStart(id: StartStateId): void {
    this.startChoiceId = id;
    // 选中后清除“请先选择”之类的警告，说明区回到默认引导文案
    this.startNotice = '';
    this.render();
  }

  private renderStart(): void {
    const bgH = Math.max(1599, view.getVisibleSize().height);
    this.root.destroyAllChildren();
    renderStartChoice(this.root, bgH, {
      options: this.startOptions,
      selectedId: this.startChoiceId,
      notice: this.startNotice,
      refreshRemaining: this.adPolicy.remaining('start_refresh'),
      canRefresh: this.adPolicy.canShow('start_refresh').ok,
    }, {
      onSelect: (id) => this.selectStart(id),
      onRefresh: () => this.refreshStartStates(),
      onConfirm: () => this.confirmStartState(),
    });
    // 广告播放盖层必须在最上层（与商店页一致）
    if (this.adShowing) this.renderAdCover(bgH);
  }

  /** T19：篝火休整二选一使用全屏定制面板；回血/强化/离开仍复用既有业务方法。 */
  private renderCamp(): void {
    const bgH = Math.max(1599, view.getVisibleSize().height);
    this.root.destroyAllChildren();
    const healRaw = Math.round(this.maxHp * 0.2);
    const healActual = Math.min(healRaw, Math.max(0, this.maxHp - this.hp));
    renderCampChoice(this.root, bgH, {
      hp: this.hp,
      maxHp: this.maxHp,
      deckCount: this.deck.length,
      healRaw,
      healActual,
      upgradable: this.deck.some((c) => !c.upgraded),
    }, {
      onHeal: () => {
        this.campOpen = false;
        this.heal();
      },
      onUpgrade: () => {
        this.campOpen = false;
        this.showUpgradePicker(0);
      },
      onContinue: () => {
        this.campOpen = false;
        this.advance();
      },
    });
  }

  private refreshStartStates(): void {
    if (!this.adPolicy.canShow('start_refresh').ok) {
      this.startNotice = '本局起始状态刷新已用完';
      this.showStartChoice();
      return;
    }
    this.requestAd('start_refresh', undefined, () => {
      // T44：刷新从余下 6 态重抽三选一（替代旧轮换顺序口径）
      this.startOptions = redrawStartOffer(START_STATES, this.startOptions);
      this.startNotice = '刷新完成：已从余下 6 种状态重抽三选一，原选择保留';
      this.trace(`起始状态刷新完成，新展示面 ${this.startOptions.map((s) => s.name).join('/')}，广告计数 ${this.adPolicy.totalUsed}/32`);
      this.showStartChoice();
    }, (msg) => {
      this.startNotice = msg;
      this.showStartChoice();
    });
  }

  private confirmStartState(): void {
    if (!this.startChoiceId) {
      this.startNotice = '请先点选一种起始状态';
      this.render();
      return;
    }
    const state = startStateById(this.startChoiceId);
    if (state.maxHpBonus) {
      // T29：先叠加起始状态，再乘角色血量系数，保证 D5/D6 的 0.90 对总上限生效
      const bonus = Math.round(state.maxHpBonus * difficultyTier(this.difficulty).playerHpScale);
      this.maxHp += bonus;
      this.hp += bonus;
    }
    if (state.attackBonusPct) this.attackBonusPct += state.attackBonusPct;
    if (state.endTurnArmor) this.endTurnArmor += state.endTurnArmor;
    if (state.openingEnergyBonus) this.openingEnergyBonus += state.openingEnergyBonus;
    // T44 六新态全局加成接入
    if (state.firstTurnAttackBonusPct) this.firstTurnAttackBonusPct += state.firstTurnAttackBonusPct;
    if (state.drawPerTurn) this.drawPerTurn = state.drawPerTurn;
    if (state.nodeStartHeal) this.nodeStartHeal += state.nodeStartHeal;
    if (state.firstTurnFirstCardDiscount) this.firstTurnFirstCardDiscount += state.firstTurnFirstCardDiscount;
    if (state.growPerWin) this.growPerWin += state.growPerWin;
    if (state.coinPerWin) this.coinPerWin += state.coinPerWin;
    if (state.startCoinBonus) {
      this.coin += state.startCoinBonus;
      this.trace(`丰收：开局金币 +${state.startCoinBonus}（余额 ${this.coin}）`);
    }
    this.startStateName = state.name;
    this.startApplied = true;
    this.startOpen = false;
    this.trace(`起始状态确认 ${state.name}：${state.desc}；广告刷新${this.adPolicy.used('start_refresh') > 0 ? '已用' : '未用'}；血量 ${this.hp}/${this.maxHp}`);
    this.advance();
  }

  private showCampChoice(): void {
    // T19：篝火改用全屏定制面板；回血/强化/离开动作由 renderCamp 接到既有方法。
    this.overlay = null;
    this.upgradeOpen = false;
    this.upgradeSource = 'camp';
    this.campOpen = true;
    this.render();
  }

  /** 强化选牌全屏面板：每页 4 张，卡面/费用/类型全复用现有美术；空牌组回退通用提示 */
  private renderUpgrade(): void {
    const bgH = Math.max(1599, view.getVisibleSize().height);
    this.root.destroyAllChildren();
    const list = this.deck
      .map((card, index) => ({ card, index }))
      .filter((it) => !it.card.upgraded);
    if (!list.length) {
      this.upgradeOpen = false;
      if (this.upgradeSource === 'camp') this.showCampChoice();
      else this.advance();
      return;
    }
    const pages = Math.max(1, Math.ceil(list.length / 4));
    this.upgradePage = Math.min(Math.max(0, this.upgradePage), pages - 1);
    const slice = list.slice(this.upgradePage * 4, this.upgradePage * 4 + 4);
    const items: UpgradePickerItem[] = slice.map(({ card, index }) => ({
      deckIndex: index,
      card,
      next: upgradeCard(card),
    }));
    renderUpgradePicker(this.root, bgH, {
      source: this.upgradeSource,
      page: this.upgradePage,
      pages,
      total: list.length,
      items,
    }, {
      onPick: (deckIndex) => {
        this.upgradeOpen = false;
        this.upgradeAt(deckIndex);
      },
      onPage: (nextPageRaw) => {
        const nextPage = Math.min(Math.max(0, nextPageRaw), pages - 1);
        if (nextPage === this.upgradePage) return;
        this.upgradePage = nextPage;
        this.trace(`强化选牌翻页 ${this.upgradePage + 1}/${pages}（可强化 ${list.length} 张）`);
        this.render();
      },
      onBack: () => {
        this.upgradeOpen = false;
        if (this.upgradeSource === 'camp') {
          this.showCampChoice();
        } else {
          this.overlay = null;
          this.advance();
        }
      },
    });
  }

  private showUpgradePicker(page: number, source: 'camp' | 'settle' = 'camp'): void {
    const list = this.deck
      .map((card, index) => ({ card, index }))
      .filter((it) => !it.card.upgraded);
    if (!list.length) {
      this.upgradeOpen = false;
      this.campOpen = false;
      this.overlay = {
        title: source === 'camp' ? '篝火 · 强化' : '战斗结算 · 强化',
        body: '牌组里所有牌都已强化，没有可升级目标。',
        options: [{ label: source === 'camp' ? '返回篝火' : '继续前进', action: () => (source === 'camp' ? this.showCampChoice() : this.advance()) }],
      };
      this.render();
      return;
    }
    const pages = Math.max(1, Math.ceil(list.length / 4));
    this.upgradePage = Math.min(Math.max(0, page), pages - 1);
    this.upgradeSource = source;
    this.campOpen = false;
    this.overlay = null;
    this.upgradeOpen = true;
    this.render();
  }

  private upgradeAt(index: number): void {
    const before = this.deck[index];
    const after = upgradeCard(before);
    this.deck[index] = after;
    this.trace(`强化 ${before.name} → ${after.name}${after.upgraded ? '+' : ''}：${before.text} / ${after.text}`);
    this.advance();
  }

  private showBranchChoice(): void {
    this.overlay = {
      title: '第 5~8 节点 · 选择排列',
      body: '两种排列的类型与数量完全一致：商店 / 普通战（B 组 1~3 敌）/ 篝火 / 精英，只改先后顺序。',
      options: (['shop-first', 'battle-first'] as RouteBranch[]).map((b) => ({
        label: `${BRANCH_LABEL[b]}（${b === 'shop-first' ? '商店→战斗→篝火→精英' : '战斗→篝火→精英→商店'}）`,
        action: () => {
          this.branch = b;
          this.route = buildRoute(b, this.seed, this.difficulty);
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

  private startBattle(n: RouteNode, retry = false): void {
    if (this.battleClose) return;
    if (!retry) this.battleEntryHp = this.hp;
    const battle = new Battle({
      enemies: n.enemies,
      deck: this.deck,
      playerHp: this.hp,
      playerMaxHp: this.maxHp,
      attackBonusPct: this.attackBonusPct,
      endTurnArmor: this.endTurnArmor,
      openingEnergyBonus: this.openingEnergyBonus,
      firstTurnAttackBonusPct: this.firstTurnAttackBonusPct || undefined,
      drawPerTurn: this.drawPerTurn || undefined,
      firstTurnFirstCardDiscount: this.firstTurnFirstCardDiscount || undefined,
      intentDamageScale: difficultyTier(this.difficulty).intentDamageScale,
      seed: (this.seed + n.index * 97) % 100000,
    });
    this.trace(`战斗开始 节点 ${n.index} ${retry ? '（广告重挑）' : ''}敌人 ${n.enemies.map((e) => `${e.name}(${e.maxHp})`).join('/')} 血量 ${this.hp}/${this.maxHp}`);
    // 战斗自己的全屏底图盖住路线页：先隐藏路线层，避免任何透明区域/遮罩间隙透出路线按钮
    this.root.active = false;
    this.backdrop.active = false;
    this.battleClose = openBattleWith(this.parent, battle, (result) => {
      this.battleClose = null;
      if (this.root.isValid) this.root.active = true;
      if (this.backdrop.isValid) this.backdrop.active = true;
      const usedTurns = battle.state.turn;
      if (result === 'quit') {
        this.trace(`主动退出战斗，停在节点 ${n.index} 起点`);
        this.render();
        return;
      }
      if (result === 'defeat') {
        this.hp = 0;
        this.battleTurns += usedTurns;
        // 失败即视为本局终止：写一份 dead 快照，重开时 checkResume 会直接清档
        this.dead = true;
        this.runActive = false;
        this.persistDefeatSnapshot();
        const canRetry = this.adPolicy.canShow('retry', n.index).ok;
        const remaining = this.adPolicy.retryRemaining(n.index);
        this.trace(`节点 ${n.index} 失败，本场重挑剩 ${remaining}/3，广告总计数 ${this.adPolicy.totalUsed}/32`);
        this.overlay = {
          title: '战斗失败',
          body: `倒在节点 ${n.index}（${n.title}）。看广告可回到本场起点重挑，本场剩 ${remaining}/3 次；也可结束本局。`,
          options: [
            ...(canRetry ? [{
              label: `看广告重挑本关（本场剩 ${remaining}/3）`,
              action: () => this.retryBattle(n),
            }] : []),
            { label: '结束本局', action: () => this.endRunDefeat(n) },
          ],
        };
        this.render();
        return;
      }
      this.hp = Math.max(1, battle.state.player.hp);
      this.battleTurns += usedTurns;
      const reward = battleCoin(n.kind, this.normalBattleWins);
      if (n.kind === 'battle') this.normalBattleWins += 1;
      this.coin += reward;
      // T44 丰收：每胜追加金币
      if (this.coinPerWin > 0) this.coin += this.coinPerWin;
      // T44 熟战：每胜随机 1 张攻击牌伤害 +growPerWin（本局上限 8 层）
      if (this.growPerWin > 0 && this.growCount < 8) {
        const attacks = this.deck.filter((c) => c.type === 'attack');
        if (attacks.length) {
          const pick = attacks[Math.floor(Math.random() * attacks.length)];
          const idx = this.deck.indexOf(pick);
          const grown = growCard(pick, this.growPerWin);
          this.deck[idx] = grown;
          this.growCount += 1;
          this.trace(`熟战：「${grown.name}」伤害 +${this.growPerWin}（叠 ${this.growCount}/8，文案 ${grown.text}）`);
        }
      }
      this.trace(`节点 ${n.index} 胜利，剩余血量 ${this.hp}，金币 +${reward}${this.coinPerWin > 0 ? `+${this.coinPerWin}(丰收)` : ''}（余额 ${this.coin}）`);
      if (n.kind === 'boss') {
        this.advance();
        return;
      }
      this.showBattleSettlement(n, reward);
    });
  }

  /** 战斗结算：单屏呈现常规卡二选一、广告强化卡牌、继续前进（界面由 RewardPanel 纯代码绘制） */
  private showBattleSettlement(n: RouteNode, reward: number): void {
    if (this.deck.length >= MAX_DECK_SIZE) {
      this.trace(`节点 ${n.index} 结算：牌组已满 ${MAX_DECK_SIZE} 张，跳过新增卡牌`);
      this.finishSettlement();
      return;
    }
    const seed = (this.seed + n.index * 1777 + this.coin * 31 + this.deck.length * 13) % 100000;
    const choices = rollShopOffers(seed, this.rewardPoolIds(), 2, this.difficulty);
    if (!choices.length) {
      this.finishSettlement();
      return;
    }
    const specs = choices.map((c) => c.spec);
    const cards = choices.map((c) => makeCard(c.spec));
    this.overlay = null;
    this.rewardOpen = true;
    this.rewardInfo = { n, reward, specs, cards, upgraded: false, notice: '' };
    this.trace(`战斗结算界面：${specs.map((s) => s.name).join('/')} + 广告强化 + 继续`);
    void AudioService.sfx('sfx_reward');
    this.render();
  }

  /** 结算奖励全屏面板：常规「新增」二选一 / 广告后「强化」二选一（卡框/卡面/宝石/类型图标复用现有美术） */
  private renderReward(): void {
    const info = this.rewardInfo;
    if (!info) {
      this.rewardOpen = false;
      this.render();
      return;
    }
    this.root.destroyAllChildren();
    void AudioService.playBgm('bgm_map');
    const bgH = layoutHeight();
    const adCheck = this.adPolicy.canShow('battle_settle', info.n.index);
    const choices: RewardChoiceCard[] = info.cards.slice(0, 2).map((card) => ({
      id: card.id,
      name: card.name,
      type: card.type,
      cost: card.cost,
      text: card.text ?? '',
      tag: effectTags(card).slice(0, 2).join(' '),
      upgraded: !!card.upgraded,
    }));
    renderRewardPanel(this.root, bgH, {
      nodeIndex: info.n.index,
      reward: info.reward,
      deckCount: this.deck.length,
      maxDeck: MAX_DECK_SIZE,
      upgraded: info.upgraded,
      notice: info.notice,
      choices,
      adUsed: this.adPolicy.totalUsed,
      adAvailable: !info.upgraded && adCheck.ok,
      adReason: adCheck.ok ? '' : (adCheck.reason ?? ''),
    }, {
      onPick: (index: number) => {
        const card = info.cards[index];
        if (card) this.addSettlementCard(info.n, card, info.upgraded);
      },
      onAd: () => {
        info.notice = '';
        this.watchSettlementAd(info.n, info.specs);
      },
      onContinue: () => this.finishSettlement(),
    });
    if (this.adShowing) this.renderAdCover(bgH);
  }

  /** 结束结算并推进：先清掉结算层，避免旧按钮跟随到下一节点 */
  private finishSettlement(): void {
    this.overlay = null;
    this.rewardOpen = false;
    this.rewardInfo = null;
    this.advance();
  }

  private addSettlementCard(n: RouteNode, card: CardDef, upgradedByAd: boolean): void {
    this.deck.push(card);
    this.trace(`节点 ${n.index} ${upgradedByAd ? '广告强化后加入' : '新增'}卡牌 ${card.name}，牌组 ${this.deck.length}/${MAX_DECK_SIZE}`);
    this.finishSettlement();
  }

  /** 广告奖励：把本场结算的两张常规卡强化，再让玩家二选一加入牌组 */
  private watchSettlementAd(n: RouteNode, specs: CardSpec[]): void {
    if (!this.adPolicy.canShow('battle_settle', n.index).ok) {
      this.finishSettlement();
      return;
    }
    this.requestAd('battle_settle', n.index, () => {
      this.trace(`战斗结算广告完成 节点 ${n.index}，强化奖励卡 ${specs.map((s) => s.name).join('/')}，计数 ${this.adPolicy.totalUsed}/32`);
      this.showUpgradedSettlementCards(n, specs);
    }, (msg) => {
      // 广告未完成：留在原面板并给出原因，待选卡与常规选项不变
      if (this.rewardInfo && !this.rewardInfo.upgraded) {
        this.rewardInfo.notice = msg;
        this.render();
      }
    });
  }

  private showUpgradedSettlementCards(n: RouteNode, specs: CardSpec[]): void {
    const cards = specs.map((spec) => upgradeCard(makeCard(spec)));
    this.trace(`强化卡牌界面：${cards.map((c) => c.name).join('/')}`);
    this.overlay = null;
    this.rewardOpen = true;
    this.rewardInfo = {
      n,
      reward: this.rewardInfo?.reward ?? 0,
      specs,
      cards,
      upgraded: true,
      notice: '',
    };
    this.render();
  }

  /** 失败重挑：看广告成功后回到本场起点血量，牌组/金币/起始状态不变 */
  private retryBattle(n: RouteNode): void {
    if (!this.adPolicy.canShow('retry', n.index).ok) {
      this.overlay = {
        title: '战斗失败',
        body: '本场重挑 3 次已用完，或本局广告已达 32 次上限，不能再重挑。',
        options: [{ label: '结束本局', action: () => this.endRunDefeat(n) }],
      };
      this.render();
      return;
    }
    this.requestAd('retry', n.index, () => {
      this.dead = false;
      this.runActive = true;
      this.hp = this.battleEntryHp;
      this.persistCheckpoint();
      this.trace(`广告重挑 节点 ${n.index}，回到本场起点血量 ${this.hp}/${this.maxHp}`);
      this.render();
      this.startBattle(n, true);
    });
  }

  private endRunDefeat(n: RouteNode): void {
    this.dead = true;
    this.runActive = false;
    this.hp = 0;
    void this.session?.clear();
    this.trace(`节点 ${n.index} 失败，本局结束，广告总计数 ${this.adPolicy.totalUsed}/32`);
    const canRetry = this.adPolicy.canShow('retry', n.index).ok;
    const cause: 'hp' | 'ad_exhausted' = !canRetry && this.adPolicy.totalUsed >= 32 ? 'ad_exhausted' : 'hp';
    this.track?.failRun({
      failNode: n.index,
      node: this.index,
      cause,
      turns: this.battleTurns,
      hp: 0,
      maxHp: this.maxHp,
      deck: this.deck.length,
    });
    this.overlay = {
      title: '本局失败',
      body: `倒在节点 ${n.index}（${n.title}）。广告重挑已用完或选择结束；结算成绩与榜单提交沿用现有流程。`,
      options: [{ label: '返回路线', action: () => this.render() }],
    };
    this.render();
  }

  /** 四个广告位统一入口：AdPolicy 校验 -> 播放 -> 成功后消费一次 -> 发奖励；失败四态只记录不发奖 */
  private requestAd(
    placement: AdPlacement,
    battleKey: number | undefined,
    onSuccess: () => void,
    onFailure?: (msg: string) => void,
  ): void {
    if (this.adShowing) {
      this.trace(`广告请求忽略：${AD_LABEL[placement]} 正在播放中`);
      return;
    }
    const check = this.adPolicy.canShow(placement, battleKey);
    const reqIndex = this.adPolicy.totalUsed + 1;
    if (!check.ok) {
      this.trace(`广告拒绝 ${AD_LABEL[placement]}：${check.reason}`);
      this.track?.adResult({ placement, result: 'no_fill', rewarded: false, durationMs: 0, roundIndex: reqIndex });
      this.render();
      return;
    }
    this.adPlacement = placement;
    this.adShowing = true;
    const startedAt = Date.now();
    this.trace(`广告开始 ${AD_LABEL[placement]}，预计本局第 ${this.adPolicy.totalUsed + 1}/32 次`);
    this.render();
    void this.playAd(placement, battleKey, reqIndex, startedAt, onSuccess, onFailure);
  }

  private async playAd(
    placement: AdPlacement,
    battleKey: number | undefined,
    reqIndex: number,
    startedAt: number,
    onSuccess: () => void,
    onFailure?: (msg: string) => void,
  ): Promise<void> {
    let outcome: RunAdResult;
    if (this.ad) {
      try {
        outcome = await this.ad.show(placement);
      } catch (e: any) {
        outcome = {
          result: 'error',
          rewarded: false,
          durationMs: Date.now() - startedAt,
          errMsg: String(e?.message ?? e),
        };
      }
    } else {
      // 编辑器或未注入端口时保持旧的 1.5 秒模拟节奏，避免本地流程卡住
      await new Promise((resolve) => setTimeout(resolve, 1500));
      outcome = { result: 'filled', rewarded: true, durationMs: Date.now() - startedAt };
    }

    if (this.destroyed) return;
    this.adShowing = false;
    this.adPlacement = null;
    const elapsed = Math.max(0, outcome.durationMs || Date.now() - startedAt);

    if (outcome.result === 'filled' && outcome.rewarded) {
      const ok = this.adPolicy.consume(placement, battleKey);
      if (!ok) {
        this.track?.adResult({ placement, result: 'error', rewarded: false, durationMs: elapsed, roundIndex: reqIndex });
        this.trace(`广告完成但计数已到上限，未发奖励：${AD_LABEL[placement]}`);
        this.render();
        onFailure?.('广告计数已到上限，本次未发奖励');
        return;
      }
      this.adRound = reqIndex;
      this.track?.adResult({ placement, result: 'filled', rewarded: true, durationMs: elapsed, roundIndex: reqIndex });
      this.trace(`广告完成 ${AD_LABEL[placement]}，单局 ${this.adPolicy.totalUsed}/32 次`);
      onSuccess();
      return;
    }

    const result: RunAdOutcome = outcome.result === 'filled' ? 'error' : outcome.result;
    const msg = this.adFailureText(result, outcome);
    this.track?.adResult({ placement, result, rewarded: false, durationMs: elapsed, roundIndex: reqIndex });
    this.trace(`广告未完成 ${AD_LABEL[placement]}：${msg}${outcome.errCode !== undefined ? ` code=${outcome.errCode}` : ''}${outcome.errMsg ? ` ${outcome.errMsg}` : ''}`);
    this.render();
    onFailure?.(msg);
  }

  private adFailureText(result: RunAdOutcome, outcome: RunAdResult): string {
    if (result === 'closed') return '广告未看完（中途关闭），本次不发放奖励';
    if (result === 'no_fill') return '当前没有可播放广告，本次不发放奖励，可稍后再试';
    return `广告播放出错，本次不发放奖励${outcome.errCode !== undefined ? `（${outcome.errCode}）` : ''}`;
  }

  /** 激励视频播放盖层：真实广告由平台原生层覆盖，这里只负责挡住底层点击与显示进度 */
  private renderAdCover(bgH: number): void {
    const cover = makePanel(this.root, 'AdCover', 0, 0, W, bgH, new Color(5, 8, 12, 255));
    cover.on(Node.EventType.TOUCH_END, () => { /* 播放中吞掉点击 */ }, this);
    const card = makePanel(cover, 'AdCard', 0, 0, 620, 360, new Color(30, 38, 52, 255));
    const t = makeLabel(card, 'AdTitle', 0, 115, 580, 50, 30, new Color(245, 205, 120, 255));
    t.horizontalAlign = Label.HorizontalAlign.CENTER;
    t.string = '激励视频播放中';
    const b = makeLabel(card, 'AdBody', 0, 15, 560, 126, 23);
    b.lineHeight = 30;
    b.horizontalAlign = Label.HorizontalAlign.CENTER;
    b.string = `广告位：${this.adPlacement ? AD_LABEL[this.adPlacement] : '—'}\n激励视频加载/播放中，完整看完后发放奖励`;
    const c = makeLabel(card, 'AdCount', 0, -112, 560, 36, 21, new Color(140, 220, 180, 255));
    c.horizontalAlign = Label.HorizontalAlign.CENTER;
    c.string = `本局广告 ${this.adPolicy.totalUsed}/32 次 · 本次播放中`;
  }

  private advance(): void {
    if (this.index >= 12) {
      this.cleared = true;
      this.runActive = false;
      this.overlay = null;
      // 通关后断点无意义，先清本地；云端 remove 异步执行，失败也不影响结算
      void this.session?.clear();
      let unlockText = '';
      if (!this.clearRecorded) {
        const before = unlockedMaxDifficulty(this.progress);
        this.progress = recordDifficultyClear(this.progress, this.difficulty);
        this.difficultyStore?.save(this.progress);
        this.clearRecorded = true;
        const after = unlockedMaxDifficulty(this.progress);
        unlockText = after > before ? `，已解锁 ${difficultyTier(after).name}` : '，难度进度已保存';
        this.trace(`通关 D${this.difficulty}，已解锁至 D${after}（${difficultyTier(after).name}）`);

        // T30：记录一次通关，每批解锁 2 张特殊卡，5 次全解
        const beforeUnlocked = unlockedSpecialCount(this.unlock, this.specialTotal);
        this.unlock = recordUnlockClear(this.unlock);
        this.unlockStore?.save(this.unlock);
        const afterUnlocked = unlockedSpecialCount(this.unlock, this.specialTotal);
        unlockText += afterUnlocked > beforeUnlocked
          ? `，新解锁特殊卡 ${afterUnlocked - beforeUnlocked} 张（${unlockSummary(this.unlock, this.specialTotal)}）`
          : `，${unlockSummary(this.unlock, this.specialTotal)}`;
        this.trace(`T30 卡牌解锁 ${beforeUnlocked} -> ${afterUnlocked}/${this.specialTotal}：${unlockSummary(this.unlock, this.specialTotal)}`);
      }
      this.trace(`13 节点走完，通关，剩余血量 ${this.hp}`);
      this.track?.clearRun({
        node: this.index,
        turns: this.battleTurns,
        hp: this.hp,
        maxHp: this.maxHp,
        deck: this.deck.length,
      });
      this.overlay = {
        title: '通关',
        body: `${difficultyTier(this.difficulty).name} · 13 个节点全部完成，剩余血量 ${this.hp}/${this.maxHp}，金币 ${this.coin}，牌组 ${this.deck.length} 张${unlockText}。\n\n榜单成绩提交中…`,
        options: [{ label: '结束本局', action: () => void this.quit() }],
      };
      this.rankSubmitPromise = this.submitClearRank();
      this.render();
      return;
    }
    this.index += 1;
    this.trace(`推进到节点 ${this.index}`);
    // T44 调息：每节点开始回血，不超过最大血量（节点 0 开局满血自然无感）
    if (this.nodeStartHeal > 0 && this.hp > 0) {
      const healed = Math.min(this.nodeStartHeal, Math.max(0, this.maxHp - this.hp));
      if (healed > 0) {
        this.hp += healed;
        this.trace(`调息：节点 ${this.index} 开始回血 +${healed}（当前 ${this.hp}/${this.maxHp}）`);
      }
    }
    void AudioService.sfx('sfx_node');
    this.persistCheckpoint();
    this.render();
  }

  /** D1 通关后提交时长榜；失败只提示，不阻断通关结算。 */
  private async submitClearRank(): Promise<void> {
    if (this.rankSettled) return;
    this.rankSettled = true;

    if (this.localOnly || !this.rank) {
      this.trace('[settle] 本地模式或未注入榜单端口，跳过通关成绩提交');
      this.setClearRankStatus('当前为仅本地模式，榜单成绩未联网提交。');
      return;
    }

    try {
      const results = await new SettlementService(this.rank, (message) => this.trace(message)).settle({
        run: {
          runId: this.runId,
          difficulty: this.difficulty,
          node: this.index,
          hp: this.hp,
          maxHp: this.maxHp,
          turns: this.battleTurns,
          startedAt: this.startedAt,
        },
        cleared: true,
      });
      const item = results.find((entry) => entry.boardId === 'clear_time_d1') ?? results[0];
      if (!item) {
        this.setClearRankStatus('榜单成绩暂未提交，不影响本局通关。');
        return;
      }

      const result = item.result;
      let text: string;
      if (result.accepted) {
        text = result.rank > 0
          ? `榜单成绩已提交，当前排名第 ${result.rank}。`
          : '榜单成绩已提交。';
      } else if (result.reason === 'notBest') {
        text = result.rank > 0
          ? `本局成绩未超过历史最佳，未刷新榜单；当前排名第 ${result.rank}。`
          : '本局成绩未超过历史最佳，未刷新榜单。';
      } else if (result.reason === 'RUN_DUPLICATE' || result.reason === 'runDuplicate') {
        text = '本局成绩已提交过，未重复计入。';
      } else {
        text = `榜单成绩暂未提交（${this.rankReasonText(result.reason)}），不影响本局通关。`;
      }
      this.setClearRankStatus(text);
    } catch (e: any) {
      this.trace(`[settle] 通关榜单提交异常：${e?.message || e}`);
      this.setClearRankStatus('榜单成绩暂未提交，不影响本局通关。');
    }
  }

  private rankReasonText(reason?: string): string {
    const map: Record<string, string> = {
      '3001': '参数校验失败',
      '3002': '成绩不合法',
      '3003': '重复提交',
      '3004': '榜单未开放',
      '3005': '分页参数错误',
      rate_limited: '提交过于频繁',
      network: '网络异常',
    };
    return map[reason || ''] || reason || '未知原因';
  }

  /** 替换通关浮层末尾的提交中状态，避免结果追加后仍显示“提交中”。 */
  private setClearRankStatus(status: string): void {
    if (this.destroyed || this.rankResultAppended) return;
    this.rankResultAppended = true;
    if (this.overlay) {
      this.overlay.body = this.overlay.body.replace(/\n\n榜单成绩提交中…\s*$/, '');
      this.overlay.body += `\n\n${status}`;
      this.render();
    }
  }

  private appendClearOverlayText(text: string): void {
    if (this.destroyed || this.rankResultAppended || !this.overlay) return;
    this.rankResultAppended = true;
    this.overlay.body += text;
    this.render();
  }

  private async quit(): Promise<void> {
    if (this.quitInProgress) return;
    this.quitInProgress = true;
    this.trace('退出爬塔');
    if (this.cleared && this.rankSubmitPromise && !this.rankResultAppended) {
      this.trace('[settle] 退出前等待榜单提交结果（最多 6 秒）');
      if (this.overlay?.options?.[0]) {
        this.overlay.options[0].label = '榜单提交中…';
        this.render();
      }
      await Promise.race([
        this.rankSubmitPromise.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 6000)),
      ]);
      if (this.destroyed) return;
      if (!this.rankResultAppended) {
        this.setClearRankStatus('榜单成绩仍在提交中，可稍后在排行榜查看。');
      }
    }
    if (!this.cleared && !this.dead) {
      if (this.runActive) {
        // 手动退出保留断点：下次打开爬塔可继续；只有通关/失败才清档
        this.persistCheckpoint();
      }
      this.track?.failRun({
        failNode: this.index,
        node: this.index,
        cause: 'quit',
        turns: this.battleTurns,
        hp: this.hp,
        maxHp: this.maxHp,
        deck: this.deck.length,
      });
    } else {
      void this.session?.clear();
    }
    this.destroy();
    this.onExit();
  }

  destroy(): void {
    this.destroyed = true;
    this.battleClose?.();
    this.battleClose = null;
    this.backdrop.destroy();
    this.root.destroy();
    void AudioService.playBgm('bgm_title');
  }
}

export interface OpenRunPorts {
  telemetry?: ITelemetryPort;
  storage?: IStoragePort;
  /** T28：同一个 RunSession 负责本地/云端断点；缺省则不写断点 */
  session?: RunSession | null;
  /** T29：难度解锁进度存取；由 game 装配根传入，view 不直接 import game */
  difficultyStore?: DifficultyProgressStore;
  /** T30：卡牌解锁进度存取；由 game 装配根传入，view 不直接 import game */
  unlockStore?: UnlockProgressStore;
  /** T38：激励视频播放端口；由 platform 适配层注入 */
  ad?: RunAdPort;
  /** 客户端版本号，落埋点 ver 字段 */
  ver?: string;
  /** wechat / devtools / editor */
  platform?: string;
  /** T06：本地模式（未同意隐私协议）；为 true 时开始页提示云能力不可用 */
  localOnly?: boolean;
  /** T43：排行榜端口；由游戏装配根注入 */
  rank?: RankPortLike | null;
  /** 退出爬塔时通知宿主清掉句柄，允许再次打开 */
  onExit?: () => void;
}

export interface RunHandle {
  close(): void;
  /** 切后台调用：先更新本地快照，再排空云端队列 */
  flush(): void;
}

/** 在父节点下开爬塔界面；返回销毁/落盘句柄 */
export function openRun(parent: Node, ports: OpenRunPorts = {}): RunHandle {
  const track = new TraceLogger({
    telemetry: ports.telemetry,
    storage: ports.storage,
    ver: ports.ver,
    platform: ports.platform,
  });
  const view = new RunView(parent, () => {
    view.destroy();
    ports.onExit?.();
  }, track, ports.storage ?? null, ports.session ?? null, ports.difficultyStore ?? null, ports.unlockStore ?? null, ports.ad ?? null, ports.localOnly ?? false, ports.rank ?? null);
  return {
    close: () => {
      view.destroy();
      void track.close();
    },
    flush: () => view.flushCheckpoint(),
  };
}
