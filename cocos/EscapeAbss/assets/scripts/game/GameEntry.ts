/**
 * GameEntry：Cocos 里唯一碰生命周期的入口。
 * 把 platform（三端口）和 app（Boot/Run/Settlement）接到场景上：
 *   启动拉配置 → 逐节点后台写存档 → 结算一次批量提交榜。
 * 编辑器预览没有 wx 时 createPlatform 自动回退 FakeService，所以场景里也能跑通。
 */
import { _decorator, Color, Component, DEBUG, Game, game, Graphics, Label, Layers, Node, ResolutionPolicy, settings, Sprite, UITransform, view } from 'cc';
import { ArtService } from '../view/art/ArtService';
import { BootService } from '../app/boot';
import { BundleLoader, defaultBundleSpecs } from '../app/bundleLoader';
import { RunSession } from '../app/runSession';
import { RunSaveStore } from '../app/runSaveStore';
import { SaveQueue } from '../app/saveQueue';
import { createDialogPort, createPlatform, openGameCircle, PlatformPorts, type IAdminPort } from '../platform';
import { openBattle, openCardLab, openEnemyLab } from '../view/battle/BattleView';
import { openRun, type RunHandle } from '../view/run/RunView';
import { openAdmin, type AdminHandle } from '../view/admin/AdminView';
import { getSafeInsets } from '../view/uiSafeArea';
import { AudioService } from '../view/audio/AudioService';
import { GAME_EDITION } from './Edition';
import { createCocosCache } from './ConfigCacheStore';
import { CocosBundleHost, LocalVersionStore } from './CocosBundleHost';
import { loadGameConfig } from './GameConfig';
import { loadDifficultyProgress, saveDifficultyProgress } from './DifficultyStore';
import { loadUnlockProgress, saveUnlockProgress } from './CardUnlockStore';
import { hasConsent, showConsent } from '../view/legal/PrivacyConsent';

const { ccclass } = _decorator;

/** 云开发环境 ID，改这里换环境 */
const ENV_ID = 'cloud1-d8g73vasv3c6b1572';

/** 转发卡片标题（转发给朋友 / 分享到朋友圈共用；不配 imageUrl 时微信默认用小游戏 logo） */
const SHARE_TITLE = '逃出深渊｜竖屏策略卡牌脱出';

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
    private runHandle: RunHandle | null = null;
    /** T20：五份 JSON 未加载完成前，入口按钮先拦住，避免拿空配置开局 */
    private configReady = false;
    /** T06：当前会话是否为拒绝隐私协议后的仅本地模式；供 HUD 按钮闭包读取 */
    private localOnly = false;
    /** 正式开始页美术节点（art-main 就绪后填充；缺失时保留纯文字降级） */
    private titleBgNode: Node | null = null;
    private titleBgSprite: Sprite | null = null;
    private titleLogoNode: Node | null = null;
    private titleLogoSprite: Sprite | null = null;
    private titleLabelNode: Node | null = null;
    private startBtnArt: Node | null = null;
    private startBtnSprite: Sprite | null = null;
    private startBtnBg: Graphics | null = null;
    /** 隐藏管理入口：host 引用、已挂出的角落小按钮与当前打开的管理面板 */
    private host: Node | null = null;
    private adminEntry: Node | null = null;
    private adminHandle: AdminHandle | null = null;

    onLoad(): void {
        // 主动接住微信内存告警，闪退前至少能在 vConsole 留下最后一级内存状态
        const wxApi = (globalThis as any).wx;
        if (wxApi?.onMemoryWarning) {
            wxApi.onMemoryWarning((res: { level?: number }) => {
                console.warn(`[mem] 微信内存警告 level=${res?.level ?? '-'}`);
                this.log(`[mem] 微信内存警告 level=${res?.level ?? '-'}`);
            });
        }
        // 右上角菜单的转发/朋友圈入口默认不可点，需主动开启并注册转发内容
        this.setupShareMenu(wxApi);

        // 运行时强制竖版设计分辨率：固定宽度 720，高度按机型延伸
        view.setDesignResolutionSize(DESIGN_W, DESIGN_H, ResolutionPolicy.FIXED_WIDTH);
        const host = this.buildHud();
        this.host = host;
        this.log(`分辨率 ${DESIGN_W}x${DESIGN_H} · 可视区 ${Math.round(view.getVisibleSize().width)}x${Math.round(view.getVisibleSize().height)}`);
        // 版本形态：单机版恒定走本地模式（不初始化云开发），线上版恢复正常云端链路
        const standalone = GAME_EDITION === 'standalone';
        this.log(`版本形态 ${standalone ? '单机版（纯本地，不连云开发）' : '线上版'} · 环境 ${ENV_ID}`);

        // T06：首次启动先取得协议同意；未同意前不加载配置、不初始化云开发。
        // 单机版无论用户选「同意」还是「仅本地游玩」，都走本地模式（不连云）。
        if (hasConsent()) {
            void this.runDemo(standalone);
        } else {
            showConsent(host, {
                onAgree: () => {
                    this.log('已同意用户协议与隐私政策');
                    void this.runDemo(standalone);
                },
                onLocal: () => {
                    this.log('用户选择仅本地游玩：不初始化云开发，进度仅存本机');
                    void this.runDemo(true);
                },
                onExit: () => {
                    this.log('用户选择退出游戏');
                },
            });
        }

        // 切后台/小游戏隐藏前把队列排空，避免丢节点存档
        game.on(Game.EVENT_HIDE, this.onHide, this);
    }

    /**
     * 开启微信右上角分享菜单：
     * - 「转发给朋友」：wx.showShareMenu 开启，wx.onShareAppMessage 提供卡片标题；
     * - 「分享到朋友圈」：需同时声明 shareTimeline 并注册 wx.onShareTimeline（微信 Beta，仅 Android 支持）。
     * 编辑器/非微信环境没有 wx 时静默跳过；老基础库缺某个 API 时逐个降级，不影响启动。
     */
    private setupShareMenu(wxApi: any): void {
        if (!wxApi) return;
        try {
            if (typeof wxApi.showShareMenu === 'function') {
                const ret = wxApi.showShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
                if (ret && typeof ret.catch === 'function') {
                    ret.catch((err: any) => console.warn('[share] showShareMenu 失败', err));
                }
            }
        } catch (err) {
            console.warn('[share] showShareMenu 异常', err);
        }
        try {
            if (typeof wxApi.onShareAppMessage === 'function') {
                wxApi.onShareAppMessage(() => ({ title: SHARE_TITLE }));
            }
        } catch (err) {
            console.warn('[share] onShareAppMessage 注册失败', err);
        }
        try {
            if (typeof wxApi.onShareTimeline === 'function') {
                wxApi.onShareTimeline(() => ({ title: SHARE_TITLE }));
            }
        } catch (err) {
            console.warn('[share] onShareTimeline 注册失败', err);
        }
    }

    onDestroy(): void {
        game.off(Game.EVENT_HIDE, this.onHide, this);
        this.runHandle = null;
    }

    private onHide(): void {
        // T28：先让爬塔把当前节点状态写本地，再排空云端写队列
        this.runHandle?.flush();
        void this.session?.flush();
    }

    private async runDemo(localOnly = false): Promise<void> {
        const started = Date.now();
        this.localOnly = localOnly;
        try {
            const configStarted = Date.now();
            const summary = await loadGameConfig();
            this.configReady = true;
            this.log(`配置表 T20 已加载 cards=${summary.cards} starter=${summary.starterCards} enemies=${summary.enemies} nodes=${summary.nodes} D=${summary.difficulties} ad=${summary.adTotalCap} · ${Date.now() - configStarted}ms`);

            this.platform = createPlatform({
                envId: ENV_ID,
                adUnits: summary.adUnitIds,
                localOnly,
                log: (t: string) => this.log(t),
            });
            this.log(`平台模式 ${this.platform.mode}${localOnly ? '（本地模式：云存档/榜单/远程配置/上报不可用）' : ''}`);
            // 仅管理员可见的隐藏运营入口：向服务端 admin.whoami 自检身份后再决定是否挂出
            void this.setupAdminEntry();

            // T28：会话与本地断点先建好，爬塔按钮随时打开都能读写同一个 session
            const queue = new SaveQueue({ cloud: this.platform.cloud, log: (t: string) => this.log(t) });
            const local = new RunSaveStore(this.platform.storage ?? null, (t: string) => this.log(t));
            this.session = new RunSession({
                cloud: this.platform.cloud,
                queue,
                local,
                snapshot: {
                    saveVersion: 2,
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

            // T14：先建资源包加载器，节点 0 前把第一段美术拉齐再继续
            this.setupBundles();
            // 分包预载即使异常也不应阻断标题美术：applyTitleArt 内部会自行 loadBundle 重试。
            await this.preloadBundles(0).catch(() => undefined);
            if (!DEBUG) void this.applyTitleArt();
            // T41：首版全套美术/音频接入。标题阶段先把剩余分包与远程包在后台拉齐，
            // BattleView 的 ArtService 会等待已在加载中的同一个 Bundle，不会重复 loadBundle。
            void this.preloadBundles(12).then(() => this.log('全量美术包预载结束'));
            void AudioService.preloadAll().then((n) => this.log(`音频已加载 ${n}/15`));
            void AudioService.playBgm('bgm_title');

            const t0 = Date.now();
            const boot = await new BootService({
                config: this.platform.config,
                cache: createCocosCache(),
                boot: this.platform.boot,
                ping: this.platform.ping,
                log: (t: string) => this.log(t),
            }).boot();
            this.log(`配置 ${boot.version} · 来源 ${boot.source}${boot.refreshing ? '（后台校验）' : ''} · 赛季 ${boot.seasonId ?? '-'} · ${Date.now() - t0}ms`);
            this.log(`启动完成 ${Date.now() - started}ms；断点由爬塔入口读取（本地优先、云端兜底）`);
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

    // ---------- 隐藏管理入口：仅服务端 ADMIN_OPENIDS 里的账号可见 ----------

    /**
     * 启动时向 admin 云函数做一次身份自检（admin.whoami，任何登录用户可调、只回 isAdmin）：
     * 只有 isAdmin=true 才在标题页左下角挂一个低调的「管理」小按钮。
     * 普通玩家 / 本地模式 / 旧服务端（无该 action 返回 1001）/ 网络失败一律静默不展示。
     */
    private async setupAdminEntry(): Promise<void> {
        if (this.adminEntry || this.localOnly) return;
        const admin = this.platform?.admin;
        const host = this.host;
        if (!admin || !host || this.platform?.mode !== 'cloud') return;
        try {
            const who = await admin.whoami();
            if (!who?.isAdmin || this.adminEntry || !host.isValid) return;
            this.adminEntry = this.buildAdminEntry(host, admin);
            console.log(`[admin] whoami isAdmin=true，已挂出隐藏管理入口 openid=${who.openid ?? '-'}`);
            this.log('管理员身份已确认：标题页左下角「管理」入口可用');
        } catch (e: any) {
            // 旧版服务端没有 admin.whoami（1001）或网络失败：走普通玩家路径，不打扰
            console.log(`[admin] whoami 跳过：${String(e?.message ?? e)}`);
        }
    }

    /** 标题页左下角低调整小按钮：半透明药丸 + 「管理」二字，不抢主按钮视觉 */
    private buildAdminEntry(host: Node, admin: IAdminPort): Node {
        const vs = view.getVisibleSize();
        const w = vs.width;
        const h = vs.height;
        const safe = getSafeInsets();
        const btn = new Node('AdminEntryBtn');
        btn.layer = Layers.Enum.UI_2D;
        host.addChild(btn);
        // 命中区比视觉药丸略大一圈（160×88 > 112×56），手机上更好点中；画出来的视觉仍是 112×56 小药丸
        btn.addComponent(UITransform).setContentSize(160, 88);
        btn.setPosition(-w / 2 + 76, -h / 2 + safe.bottom + 32);
        const g = btn.addComponent(Graphics);
        g.fillColor = new Color(20, 28, 42, 150);
        g.roundRect(-56, -28, 112, 56, 28);
        g.fill();
        g.lineWidth = 2;
        g.strokeColor = new Color(120, 140, 170, 120);
        g.stroke();
        const l = new Node('AdminEntryLabel');
        l.layer = Layers.Enum.UI_2D;
        btn.addChild(l);
        l.addComponent(UITransform).setContentSize(100, 46);
        const label = l.addComponent(Label);
        label.fontSize = 22;
        label.lineHeight = 28;
        label.color = new Color(196, 210, 230, 210);
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.string = '管理';
        btn.on(
            Node.EventType.TOUCH_END,
            () => {
                this.openAdminPanel(admin);
            },
            this,
        );
        return btn;
    }

    private openAdminPanel(admin: IAdminPort): void {
        if (this.adminHandle) return;
        const host = this.host;
        if (!host || !host.isValid) return;
        try {
            this.adminHandle = openAdmin(host, {
                admin,
                dialog: createDialogPort(),
                onClose: () => {
                    this.adminHandle = null;
                },
            });
        } catch (e: any) {
            const msg = String(e?.stack ?? e?.message ?? e);
            console.error('[admin] open 失败', msg);
            this.log(`管理面板打开失败：${msg.split('\n')[0]}`);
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
        // 双保险：部分构建进程里 querySettings 会漏掉 server/subpackages，但原始 settings 仍在。
        const rawAssets: Record<string, any> = (settings as any)?._settings?.assets ?? {};
        const baseUrl = String(qs('server') ?? rawAssets.server ?? '').replace(/\/$/, '');
        const vers: Record<string, string> = qs('bundleVers') ?? rawAssets.bundleVers ?? {};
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

    private buildHud(): Node {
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
        host.addChild(panel);
        // 注意：必须先 addChild 再调整层级，否则 Canvas 已有子节点时 HudBg 仍排在后面。
        panel.setSiblingIndex(0);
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
        if (!DEBUG) node.active = false;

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
            if (!this.requireConfig()) return;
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
        runBtn.addComponent(UITransform).setContentSize(320, 106);
        runBtn.setPosition(0, -h / 2 + (DEBUG ? 190 : 250));
        const rb = runBtn.addComponent(Graphics);
        rb.fillColor = new Color(74, 110, 92, 255);
        rb.rect(-160, -53, 320, 106);
        rb.fill();
        this.startBtnBg = rb;
        const startArtNode = new Node('StartBtnArt');
        startArtNode.layer = Layers.Enum.UI_2D;
        runBtn.addChild(startArtNode);
        startArtNode.addComponent(UITransform).setContentSize(320, 106);
        const startArtSprite = startArtNode.addComponent(Sprite);
        startArtSprite.sizeMode = Sprite.SizeMode.CUSTOM;
        startArtSprite.type = Sprite.Type.SIMPLE;
        startArtNode.active = false;
        this.startBtnArt = startArtNode;
        this.startBtnSprite = startArtSprite;
        const rl = new Node('RunDemoLabel');
        rl.layer = Layers.Enum.UI_2D;
        runBtn.addChild(rl);
        rl.addComponent(UITransform).setContentSize(300, 90);
        const label3 = rl.addComponent(Label);
        label3.fontSize = 30;
        label3.lineHeight = 38;
        label3.color = new Color(245, 250, 245, 255);
        label3.string = DEBUG ? '爬塔试玩（T22）' : '开始游戏';
        runBtn.on(Node.EventType.TOUCH_END, () => {
            this.log('打开爬塔试玩');
            if (!this.requireConfig()) return;
            try {
                if (this.runHandle) return;
                this.runHandle = openRun(host, {
                    telemetry: this.platform?.telemetry,
                    storage: this.platform?.storage,
                    session: this.session,
                    difficultyStore: {
                        load: loadDifficultyProgress,
                        save: saveDifficultyProgress,
                    },
                    unlockStore: {
                        load: loadUnlockProgress,
                        save: saveUnlockProgress,
                    },
                    ad: this.platform?.ad,
                    ver: '0.1.0',
                    platform: this.platform?.mode === 'cloud' ? 'wechat' : 'editor',
                    localOnly: this.localOnly,
                    rank: this.platform?.rank ?? null,
                    onExit: () => {
                        this.runHandle = null;
                    },
                });
            } catch (e: any) {
                const msg = String(e?.stack ?? e?.message ?? e);
                console.error('[run] open 失败', msg);
                this.log(`爬塔打开失败：${msg.split('\n')[0]}`);
            }
        }, this);

        // T23：32 张全卡演练，三只木桩不还手，逐张验证卡牌效果
        const labBtn = new Node('CardLabBtn');
        labBtn.layer = Layers.Enum.UI_2D;
        host.addChild(labBtn);
        labBtn.addComponent(UITransform).setContentSize(260, 64);
        labBtn.setPosition(0, -h / 2 + 240);
        const lb = labBtn.addComponent(Graphics);
        lb.fillColor = new Color(112, 86, 140, 255);
        lb.rect(-130, -32, 260, 64);
        lb.fill();
        const ll = new Node('CardLabLabel');
        ll.layer = Layers.Enum.UI_2D;
        labBtn.addChild(ll);
        ll.addComponent(UITransform).setContentSize(250, 56);
        const label4 = ll.addComponent(Label);
        label4.fontSize = 24;
        label4.color = new Color(236, 226, 250, 255);
        label4.string = '卡牌演练（T23）';
        labBtn.on(Node.EventType.TOUCH_END, () => {
            this.log('打开卡牌演练');
            if (!this.requireConfig()) return;
            try {
                openCardLab(host);
            } catch (e: any) {
                const msg = String(e?.stack ?? e?.message ?? e);
                console.error('[battle] lab 失败', msg);
                this.log(`卡牌演练打开失败：${msg.split('\n')[0]}`);
            }
        }, this);

        // T24：敌人演练，三敌同屏验证击晕、蓄力、多段与各自独立结算
        const enemyLabBtn = new Node('EnemyLabBtn');
        enemyLabBtn.layer = Layers.Enum.UI_2D;
        host.addChild(enemyLabBtn);
        enemyLabBtn.addComponent(UITransform).setContentSize(260, 64);
        enemyLabBtn.setPosition(0, -h / 2 + 320);
        const eb = enemyLabBtn.addComponent(Graphics);
        eb.fillColor = new Color(132, 92, 64, 255);
        eb.rect(-130, -32, 260, 64);
        eb.fill();
        const el = new Node('EnemyLabLabel');
        el.layer = Layers.Enum.UI_2D;
        enemyLabBtn.addChild(el);
        el.addComponent(UITransform).setContentSize(250, 56);
        const label5 = el.addComponent(Label);
        label5.fontSize = 24;
        label5.color = new Color(255, 235, 214, 255);
        label5.string = '敌人演练（T24）';
        enemyLabBtn.on(Node.EventType.TOUCH_END, () => {
            this.log('打开敌人演练');
            if (!this.requireConfig()) return;
            try {
                openEnemyLab(host);
            } catch (e: any) {
                const msg = String(e?.stack ?? e?.message ?? e);
                console.error('[battle] enemy lab 失败', msg);
                this.log(`敌人演练打开失败：${msg.split('\n')[0]}`);
            }
        }, this);

        if (!DEBUG) {
            btn.active = false;
            labBtn.active = false;
            enemyLabBtn.active = false;

            const titleNode = new Node('ReleaseTitle');
            titleNode.layer = Layers.Enum.UI_2D;
            host.addChild(titleNode);
            titleNode.addComponent(UITransform).setContentSize(w - 80, 92);
            const titleLabel = titleNode.addComponent(Label);
            titleLabel.fontSize = 58;
            titleLabel.lineHeight = 72;
            titleLabel.color = new Color(235, 244, 255, 255);
            titleLabel.string = '逃出深渊';
            titleNode.setPosition(0, h / 2 - 260);
            this.titleLabelNode = titleNode;

            // 标题 logo：art-main 就绪后替换文字标题
            const logoNode = new Node('ReleaseTitleLogo');
            logoNode.layer = Layers.Enum.UI_2D;
            host.addChild(logoNode);
            logoNode.addComponent(UITransform).setContentSize(472, 142);
            const logoSprite = logoNode.addComponent(Sprite);
            logoSprite.sizeMode = Sprite.SizeMode.CUSTOM;
            logoSprite.type = Sprite.Type.SIMPLE;
            logoNode.setPosition(0, h / 2 - 260);
            logoNode.active = false;
            this.titleLogoNode = logoNode;
            this.titleLogoSprite = logoSprite;

            const subtitleNode = new Node('ReleaseSubtitle');
            subtitleNode.layer = Layers.Enum.UI_2D;
            host.addChild(subtitleNode);
            subtitleNode.addComponent(UITransform).setContentSize(w - 80, 44);
            const subtitleLabel = subtitleNode.addComponent(Label);
            subtitleLabel.fontSize = 24;
            subtitleLabel.lineHeight = 34;
            subtitleLabel.color = new Color(176, 232, 210, 255);
            subtitleLabel.enableOutline = true;
            subtitleLabel.outlineColor = new Color(8, 16, 22, 235);
            subtitleLabel.outlineWidth = 2;
            subtitleLabel.string = '竖屏策略卡牌脱出';
            subtitleNode.setPosition(0, h / 2 - 365);

            // 标题背景：盖在纯色 HudBg 之上，按屏幕比例铺满；加载失败保留深色底
            const bgNode = new Node('ReleaseTitleBg');
            bgNode.layer = Layers.Enum.UI_2D;
            host.addChild(bgNode);
            bgNode.setSiblingIndex(panel.getSiblingIndex() + 1);
            const bgUi = bgNode.addComponent(UITransform);
            const bgScale = Math.max(w / 750, h / 1334);
            bgUi.setContentSize(750 * bgScale, 1334 * bgScale);
            const bgSprite = bgNode.addComponent(Sprite);
            bgSprite.sizeMode = Sprite.SizeMode.CUSTOM;
            bgSprite.type = Sprite.Type.SIMPLE;
            bgNode.setPosition(0, 0);
            bgNode.active = false;
            this.titleBgNode = bgNode;
            this.titleBgSprite = bgSprite;
        }

        // 游戏圈入口：放在右下角，避开中间的试玩/开始按钮；标题页和编辑器试玩页都能点到
        this.buildGameClubEntry(host);

        console.log(`HUD 建立：Canvas ${w}x${h}，layer=${node.layer}，父节点=${host.name}`);
        return host;
    }

    /** 右下角「游戏圈」入口：微信内用 openlink 打开游戏圈首页，非微信环境仅写日志 */
    private buildGameClubEntry(host: Node): void {
        const vs = view.getVisibleSize();
        const w = vs.width;
        const h = vs.height;
        const safe = getSafeInsets();
        const btn = new Node('GameClubEntryBtn');
        btn.layer = Layers.Enum.UI_2D;
        host.addChild(btn);
        // 命中区比视觉药丸略大，手机上更好点中
        btn.addComponent(UITransform).setContentSize(168, 88);
        btn.setPosition(w / 2 - 96, -h / 2 + safe.bottom + 40);
        const g = btn.addComponent(Graphics);
        g.fillColor = new Color(18, 28, 44, 225);
        g.roundRect(-74, -31, 148, 62, 31);
        g.fill();
        g.lineWidth = 2;
        g.strokeColor = new Color(214, 178, 104, 230);
        g.stroke();
        const l = new Node('GameClubEntryLabel');
        l.layer = Layers.Enum.UI_2D;
        btn.addChild(l);
        l.addComponent(UITransform).setContentSize(132, 48);
        const label = l.addComponent(Label);
        label.fontSize = 24;
        label.lineHeight = 30;
        label.color = new Color(250, 238, 208, 255);
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.string = '游戏圈';
        btn.on(Node.EventType.TOUCH_END, () => {
            this.log('打开游戏圈');
            void openGameCircle().then((res) => {
                if (res.ok) {
                    this.log('已打开游戏圈');
                } else {
                    this.log(`游戏圈打开失败：${res.reason ?? '未知原因'}`);
                }
            });
        }, this);
    }

    /**
     * 正式开始页美术：背景 / 标题 logo / 开始按钮，均来自 art-main；缺帧时保留纯文字与绿按钮降级。
     * 真机首次分包可能慢或偶发失败，标题页停留期间做有限重试，避免一次失败就永久纯色底。
     */
    private async applyTitleArt(): Promise<void> {
        const maxAttempts = 5;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            if (!this.titleBgNode?.isValid) return; // 已离开首页、节点销毁
            const ok = await this.tryApplyTitleArt(attempt);
            if (ok) return;
            if (attempt < maxAttempts && this.titleBgNode?.isValid) {
                await new Promise((resolve) => setTimeout(resolve, 1200));
            }
        }
    }

    private async tryApplyTitleArt(attempt: number): Promise<boolean> {
        const bg = await ArtService.bg('title');
        if (bg && this.titleBgNode?.isValid && this.titleBgSprite) {
            this.titleBgSprite.spriteFrame = bg;
            this.titleBgNode.active = true;
        }
        const logo = await ArtService.titleLogo();
        if (logo && this.titleLogoNode?.isValid && this.titleLogoSprite) {
            this.titleLogoSprite.spriteFrame = logo;
            this.titleLogoNode.active = true;
            if (this.titleLabelNode?.isValid) this.titleLabelNode.active = false;
        }
        const start = await ArtService.startButton();
        if (start && this.startBtnArt?.isValid && this.startBtnSprite) {
            this.startBtnSprite.spriteFrame = start;
            this.startBtnArt.active = true;
            if (this.startBtnBg?.isValid) this.startBtnBg.enabled = false;
        }
        const ok = !!bg && !!logo && !!start;
        console.log(`[title-art] 第${attempt}次 bg=${!!bg} logo=${!!logo} start=${!!start}${ok ? ' 完成' : '，稍后重试'}`);
        return ok;
    }

    private requireConfig(): boolean {
        if (this.configReady) return true;
        this.log('配置表尚未加载完成，请稍后再点');
        return false;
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
        if (!DEBUG) return;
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

