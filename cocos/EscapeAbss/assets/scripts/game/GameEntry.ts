/**
 * GameEntry：Cocos 里唯一碰生命周期的入口。
 * 把 platform（三端口）和 app（Boot/Run/Settlement）接到场景上：
 *   启动拉配置 → 逐节点后台写存档 → 结算一次批量提交榜。
 * 编辑器预览没有 wx 时 createPlatform 自动回退 FakeService，所以场景里也能跑通。
 */
import { _decorator, Color, Component, Game, game, Graphics, Label, Layers, Node, ResolutionPolicy, settings, UITransform, view } from 'cc';
import { BootService } from '../app/boot';
import { BundleLoader, defaultBundleSpecs } from '../app/bundleLoader';
import { RunSession } from '../app/runSession';
import { SaveQueue } from '../app/saveQueue';
import { SettlementService } from '../app/settle';
import { createPlatform, PlatformPorts } from '../platform';
import { openBattle } from '../view/battle/BattleView';
import { openRun } from '../view/run/RunView';
import { createCocosCache } from './ConfigCacheStore';
import { CocosBundleHost, LocalVersionStore } from './CocosBundleHost';

const { ccclass } = _decorator;

/** 云开发环境 ID，改这里换环境 */
const ENV_ID = 'cloud1-d8g73vasv3c6b1572';

/** 竖版设计分辨率：小游戏是 portrait，横版 1280×720 会被拉伸裁切 */
const DESIGN_W = 720;
const DESIGN_H = 1280;

@ccclass('GameEntry')
export class GameEntry extends Component {
    private lines: string[] = [];
    private label: Label | null = null;
    private platform: PlatformPorts | null = null;
    private session: RunSession | null = null;
    private bundles: BundleLoader | null = null;

    onLoad(): void {
        // 运行时强制竖版设计分辨率：固定宽度 720，高度按机型延伸
        view.setDesignResolutionSize(DESIGN_W, DESIGN_H, ResolutionPolicy.FIXED_WIDTH);
        this.buildHud();
        this.log(`分辨率 ${DESIGN_W}x${DESIGN_H} · 可视区 ${Math.round(view.getVisibleSize().width)}x${Math.round(view.getVisibleSize().height)}`);
        this.log(`环境 ${ENV_ID}`);
        void this.runDemo();

        // 切后台/小游戏隐藏前把队列排空，避免丢节点存档
        game.on(Game.EVENT_HIDE, this.onHide, this);
    }

    onDestroy(): void {
        game.off(Game.EVENT_HIDE, this.onHide, this);
    }

    private onHide(): void {
        void this.session?.flush();
    }

    private async runDemo(): Promise<void> {
        const started = Date.now();
        try {
            this.platform = createPlatform({ envId: ENV_ID, log: (t: string) => this.log(t) });
            this.log(`平台模式 ${this.platform.mode}`);

            // T14：先建资源包加载器，节点 0 前把第一段美术拉齐再继续
            this.setupBundles();
            await this.preloadBundles(0);

            const t0 = Date.now();
            const boot = await new BootService({
                config: this.platform.config,
                cache: createCocosCache(),
                boot: this.platform.boot,
                ping: this.platform.ping,
                log: (t: string) => this.log(t),
            }).boot();
            this.log(`配置 ${boot.version} · 来源 ${boot.source}${boot.refreshing ? '（后台校验）' : ''} · 赛季 ${boot.seasonId ?? '-'} · ${Date.now() - t0}ms`);

            const queue = new SaveQueue({ cloud: this.platform.cloud, log: (t: string) => this.log(t) });
            this.session = new RunSession({
                cloud: this.platform.cloud,
                queue,
                snapshot: {
                    runId: `cocos-${started}`,
                    difficulty: 1,
                    node: 0,
                    hp: 80,
                    maxHp: 80,
                    turns: 0,
                    startedAt: started,
                    seed: started % 100000,
                },
                log: (t: string) => this.log(t),
            });

            for (const node of [0, 3, 6, 9, 12]) {
                const sw = Date.now();
                await this.preloadBundles(node);
                await this.session.commitNode(node, { hp: Math.max(1, 80 - node * 4), turns: node * 2 }, { background: true });
                this.log(`节点 ${node} 入队 ${Date.now() - sw}ms（待写 ${queue.pending}）`);
            }

            const settleStarted = Date.now();
            const settlePromise = new SettlementService(this.platform.rank, (t: string) => this.log(t)).settle({
                run: this.session.snapshot,
                cleared: true,
                finishedAt: Date.now(),
            });

            await this.session.flush();
            this.log(`flush 完成 ${Date.now() - settleStarted}ms（写入 ${queue.snapshot.written} 失败 ${queue.snapshot.failed}）`);

            const settlement = await settlePromise;
            this.log(`结算 ${settlement.map((s) => `${s.boardId}=${s.result.point}`).join(' / ')}`);
            this.log(`总耗时 ${Date.now() - started}ms`);
            const vs = view.getVisibleSize();
            this.log(`尺寸复核 可视 ${Math.round(vs.width)}x${Math.round(vs.height)}`);
        } catch (e: any) {
            const detail = String(e?.stack ?? e?.message ?? e)
                .split('\n')
                .slice(0, 4)
                .join(' | ');
            this.log(`失败：${detail}`);
        }
    }

    // ---------- T14：分包/远程包两段加载 ----------

    private setupBundles(): void {
        // 引擎把构建产物里的 settings 分区保存，必须用 querySettings('assets', key) 取，
        // 直接把 settings 当对象读 .assets 会永远是 undefined（真机日志踩过）。
        const qs = (key: string): any => {
            try {
                return (settings as any)?.querySettings?.('assets', key);
            } catch {
                return undefined;
            }
        };
        const baseUrl = String(qs('server') ?? '').replace(/\/$/, '');
        const vers: Record<string, string> = qs('bundleVers') ?? {};
        this.bundles = new BundleLoader({
            host: new CocosBundleHost((t: string) => this.log(t)),
            store: new LocalVersionStore(),
            specs: defaultBundleSpecs(baseUrl, vers),
        });
        this.log(`资源包 远程根 ${baseUrl || '（未配置，走本地）'} · 分包版本 main=${vers['art-main'] ?? '-'} p1=${vers['art-p1'] ?? '-'} p2=${vers['art-p2'] ?? '-'} · 远程 v${vers['art-remote'] ?? '-'}`);
    }

    private async preloadBundles(node: number): Promise<void> {
        if (!this.bundles) return;
        const events = await this.bundles.preloadForNode(node);
        for (const e of events) {
            this.log(`资源包 ${e.name} ${e.state}（第 ${e.attempts} 次 ${e.elapsedMs}ms）${e.error ? ` · ${e.error}` : ''}`);
        }
    }

    // ---------- 简易 HUD：不依赖美术资源，纯 Label 输出 ----------

    private buildHud(): void {
        const canvas = this.node.scene?.getChildByName('Canvas');
        const host = canvas ?? this.node;
        // 必须用 view 的可视区，不能用 Canvas 的 UITransform：
        // 构建包里 Canvas 仍是编辑器里的 1280×2842，而运行时 FIXED_WIDTH 后可视区只有 720×1599，
        // 按 Canvas 尺寸摆会把顶部日志和底部按钮全推到屏幕外（0.1.14 真机黑屏即此因）。
        const vs = view.getVisibleSize();
        const w = vs.width;
        const h = vs.height;
        const nodeId = host.getComponent(UITransform);
        this.log(`HUD 尺寸 ${Math.round(w)}x${Math.round(h)}（Canvas 实际 ${Math.round(nodeId?.width ?? 0)}x${Math.round(nodeId?.height ?? 0)}）`);

        // 深色底板：模拟器/真机上纯黑清屏时也能看清文字
        const panel = new Node('HudBg');
        panel.layer = Layers.Enum.UI_2D;
        panel.setSiblingIndex(0);
        host.addChild(panel);
        const pui = panel.addComponent(UITransform);
        pui.setContentSize(w, h);
        const g = panel.addComponent(Graphics);
        g.fillColor = new Color(26, 32, 44, 255);
        g.rect(-w / 2, -h / 2, w, h);
        g.fill();

        // 顶部左对齐日志（宽度铺满 Canvas，自动换行）
        const node = new Node('CloudLog');
        node.layer = Layers.Enum.UI_2D;
        host.addChild(node);
        const ui = node.addComponent(UITransform);
        ui.setAnchorPoint(0.5, 1);
        ui.setContentSize(w - 60, h - 220);
        node.setPosition(0, h / 2 - 20);

        const label = node.addComponent(Label);
        label.fontSize = 24;
        label.lineHeight = 32;
        label.horizontalAlign = Label.HorizontalAlign.LEFT;
        label.verticalAlign = Label.VerticalAlign.TOP;
        label.color = new Color(139, 255, 204, 255);
        label.overflow = Label.Overflow.RESIZE_HEIGHT;
        label.enableWrapText = true;
        this.label = label;
        this.render();

        // T21：HUD 底部放一个“战斗试玩”入口，纯代码 UI，不需要美术资源
        const btn = new Node('BattleDemoBtn');
        btn.layer = Layers.Enum.UI_2D;
        host.addChild(btn);
        const bui = btn.addComponent(UITransform);
        bui.setContentSize(260, 64);
        btn.setPosition(0, -h / 2 + 80);
        const bg = btn.addComponent(Graphics);
        bg.fillColor = new Color(58, 84, 130, 255);
        bg.rect(-130, -32, 260, 64);
        bg.fill();
        const bl = new Node('BattleDemoLabel');
        bl.layer = Layers.Enum.UI_2D;
        btn.addChild(bl);
        bl.addComponent(UITransform).setContentSize(250, 56);
        const label2 = bl.addComponent(Label);
        label2.fontSize = 24;
        label2.color = new Color(220, 235, 255, 255);
        label2.string = '战斗试玩（T21）';
        btn.on(Node.EventType.TOUCH_END, () => {
            this.log('打开战斗试玩');
            try {
                openBattle(host);
            } catch (e: any) {
                const msg = String(e?.stack ?? e?.message ?? e);
                console.error('[battle] open 失败', msg);
                this.log(`战斗打开失败：${msg.split('\n')[0]}`);
            }
        }, this);
        // T22：爬塔入口，13 节点路线 + 逐节点推进
        const runBtn = new Node('RunDemoBtn');
        runBtn.layer = Layers.Enum.UI_2D;
        host.addChild(runBtn);
        runBtn.addComponent(UITransform).setContentSize(260, 64);
        runBtn.setPosition(0, -h / 2 + 160);
        const rb = runBtn.addComponent(Graphics);
        rb.fillColor = new Color(74, 110, 92, 255);
        rb.rect(-130, -32, 260, 64);
        rb.fill();
        const rl = new Node('RunDemoLabel');
        rl.layer = Layers.Enum.UI_2D;
        runBtn.addChild(rl);
        rl.addComponent(UITransform).setContentSize(250, 56);
        const label3 = rl.addComponent(Label);
        label3.fontSize = 24;
        label3.color = new Color(225, 240, 230, 255);
        label3.string = '爬塔试玩（T22）';
        runBtn.on(Node.EventType.TOUCH_END, () => {
            this.log('打开爬塔试玩');
            try {
                openRun(host);
            } catch (e: any) {
                const msg = String(e?.stack ?? e?.message ?? e);
                console.error('[run] open 失败', msg);
                this.log(`爬塔打开失败：${msg.split('\n')[0]}`);
            }
        }, this);

        console.log(`HUD 建立：Canvas ${w}x${h}，layer=${node.layer}，父节点=${host.name}`);
    }

    private log(text: string): void {
        const d = new Date();
        const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
        const stamp = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        const line = `[${stamp}] ${text}`;
        this.lines.push(line);
        console.log(line);
        this.render();
        this.persist();
    }

    /** 把日志交给平台调试端口落盘，方便离线读取（模拟器浮层会挡住部分文字） */
    private persist(): void {
        try {
            this.platform?.debug?.saveLog('__hud_log', this.lines.join('\n'));
        } catch (e) {
            /* 忽略存储异常 */
        }
    }

    private render(): void {
        if (this.label) this.label.string = this.lines.slice(-18).join('\n');
    }
}

