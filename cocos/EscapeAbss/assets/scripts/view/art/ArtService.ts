/**
 * ArtService：把已导入的 4 个美术包按路径取成 SpriteFrame，带缓存、等待与失败降级。
 * - 不直接持有 BundleLoader，避免 view 依赖 app/game 层；分包已由 GameEntry 预载时直接复用。
 * - 路径写法与 assets/art 下的目录一致，例如 card/start/card_s1、enemy/normal/enm_01。
 */
import { assetManager, AssetManager, SpriteFrame } from 'cc';

const BUNDLES = {
  main: 'art-main',
  p1: 'art-p1',
  p2: 'art-p2',
  remote: 'art-remote',
} as const;

export type ArtBg = 'title' | 'map' | 'camp';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export class ArtService {
  private static readonly frameCache = new Map<string, SpriteFrame | null>();
  private static readonly bundleWait = new Map<string, Promise<AssetManager.Bundle | null>>();

  /** 分包可能正在由 BundleLoader 加载，这里先等 2.5s 再尝试主动 loadBundle，避免并发重复加载 */
  static ensureBundle(name: string): Promise<AssetManager.Bundle | null> {
    const running = this.bundleWait.get(name);
    if (running) return running;
    const task = (async () => {
      for (let i = 0; i < 20; i += 1) {
        const loaded = assetManager.getBundle(name);
        if (loaded) return loaded;
        await sleep(125);
      }
      return new Promise<AssetManager.Bundle | null>((resolve) => {
        assetManager.loadBundle(name, (err, bundle) => {
          if (err) {
            console.warn(`[art] 包 ${name} 未就绪：${err.message}`);
            resolve(null);
            return;
          }
          resolve(bundle);
        });
      });
    })();
    // 失败（resolve null）时不固化缓存：真机首次分包可能因下载慢或文件可见性延迟而失败，
    // 清掉后允许标题页/后续界面重新 loadBundle；成功的 bundle 仍长期复用。
    const guarded = task.then((bundle) => {
      if (!bundle) this.bundleWait.delete(name);
      return bundle;
    });
    this.bundleWait.set(name, guarded);
    return guarded;
  }

  private static async loadFrame(bundle: AssetManager.Bundle, path: string): Promise<SpriteFrame | null> {
    const key = `${bundle.name}:${path}`;
    if (this.frameCache.has(key)) return this.frameCache.get(key) ?? null;
    const one = (p: string) =>
      new Promise<SpriteFrame | null>((resolve) => {
        bundle.load(p, SpriteFrame, (err, asset) => {
          resolve(err ? null : (asset as SpriteFrame));
        });
      });
    // 3.8 图片导入后子资源路径为 xxx/spriteFrame；个别版本可直接用 xxx
    let frame = await one(`${path}/spriteFrame`);
    if (!frame) frame = await one(path);
    this.frameCache.set(key, frame);
    if (!frame) console.warn(`[art] 缺帧 ${bundle.name}/${path}`);
    return frame;
  }

  static async frame(pkg: keyof typeof BUNDLES, path: string): Promise<SpriteFrame | null> {
    const bundle = await this.ensureBundle(BUNDLES[pkg]);
    if (!bundle) return null;
    return this.loadFrame(bundle, path);
  }

  static bg(kind: ArtBg): Promise<SpriteFrame | null> {
    if (kind === 'title') return this.frame('main', 'bg/bg_title');
    // DevTools 默认不校验合法域名时远程包会下载失败；标题背景在本地 art-main，
    // 作为爬塔/战斗的可视兜底，保证没配远程域名也能看到美术而不是纯色底。
    return this.frame('remote', `bg/${kind === 'map' ? 'map_bg' : 'camp_fire_bg'}`).then((remote) => {
      if (remote) return remote;
      return this.frame('main', 'bg/bg_title');
    });
  }

  static async cardFace(id: string): Promise<SpriteFrame | null> {
    const upper = id.toUpperCase();
    if (upper.startsWith('X')) return this.frame('p2', `card/special/card_${upper.toLowerCase()}`);
    if (upper.startsWith('R')) return this.frame('p1', `card/normal/card_${upper.toLowerCase()}`);
    return this.frame('p1', `card/start/card_${upper.toLowerCase()}`);
  }

  static cardFrame(id: string): Promise<SpriteFrame | null> {
    const upper = id.toUpperCase();
    const kind = upper.startsWith('X') ? 'special' : upper.startsWith('S') ? 'start' : 'normal';
    return this.frame('main', `ui/A2_card_frame/card_frame_${kind}_9s`);
  }

  static cardCost(cost: number): Promise<SpriteFrame | null> {
    const n = Math.max(0, Math.min(3, cost));
    return this.frame('main', `ui/A2_card_frame/card_cost_gem_${n}`);
  }

  static cardType(type: string): Promise<SpriteFrame | null> {
    const kind = type === 'attack' ? 'attack' : 'skill';
    return this.frame('main', `ui/A2_card_frame/icon_card_type_${kind}`);
  }

  static selectedOutline(): Promise<SpriteFrame | null> {
    return this.frame('main', 'ui/A2_card_frame/card_select_outline');
  }

  static async enemy(baseId: string): Promise<SpriteFrame | null> {
    const map: Record<string, number> = {
      rust_deserter: 1,
      scavenger: 2,
      chain_hound: 3,
      stone_dealer: 4,
      blacksmith: 5,
      bomber: 6,
      warden: 7,
      boulder: 8,
      iron_face: 9,
      wisp: 10,
      night_watch: 11,
      abyss_body: 12,
    };
    const key = baseId.replace(/[-_]\d+$/, '');
    const n = map[key] ?? 2;
    const file = `enm_${String(n).padStart(2, '0')}`;
    if (n >= 7 && n !== 10 && n !== 11) return this.frame('remote', `enemy/elite/${file}`);
    return this.frame('p2', `enemy/normal/${file}`);
  }

  static button(kind: 'primary' | 'secondary' = 'primary'): Promise<SpriteFrame | null> {
    return this.frame('main', `ui/A1_ui_common/ui_btn_${kind}_normal_9s`);
  }

  static panel(kind: 'dialog' | 'inner' = 'dialog'): Promise<SpriteFrame | null> {
    return this.frame('main', kind === 'dialog' ? 'ui/A1_ui_common/ui_panel_dialog_main_9s' : 'ui/A1_ui_common/ui_panel_inner_9s');
  }

  static titleLogo(): Promise<SpriteFrame | null> {
    return this.frame('main', 'ui/A3_title/title_logo');
  }

  static startButton(): Promise<SpriteFrame | null> {
    return this.frame('main', 'ui/A3_title/btn_start_main');
  }
}
