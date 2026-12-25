/**
 * T20 配置加载器：启动时一次性加载五份 JSON，注入领域层。
 * 资源路径：
 *   resources/config/cards.json
 *   resources/config/enemies.json
 *   resources/config/nodes.json
 *   resources/config/difficulty.json
 *   resources/config/adslots.json
 *
 * 只在这里碰 Cocos resources / JsonAsset，领域层保持纯 TS。
 */
import { JsonAsset, resources } from 'cc';
import {
  applyCardsConfig,
  CARD_COUNT,
  STARTER_IDS,
  type CardsConfig,
} from '../domain/battle/cardPool';
import {
  applyEnemiesConfig,
  ENEMY_COUNT,
  NODE_VARIANTS,
  type EnemiesConfig,
} from '../domain/battle/enemies';
import {
  applyDifficultyConfig,
  DIFFICULTY_TIERS,
  type DifficultyConfig,
} from '../domain/run/difficulty';
import {
  applyAdSlotsConfig,
  AD_CAPS,
  AD_PLACEMENTS,
  AD_TOTAL_CAP,
  type AdSlotsConfig,
} from '../domain/run/adPolicy';
import {
  applyNodesConfig,
  type NodesConfig,
} from '../domain/run/route';
import { applyStartStates, type StartState } from '../domain/run/startState';
import { applyNodeHints } from '../domain/run/nodeHints';
import { applyShopConfig, SHOP_REGULAR_IDS, type ShopConfig } from '../domain/run/shop';

interface CardsFile extends CardsConfig {
  shop: ShopConfig;
}

interface NodesFile extends NodesConfig {
  startStates: StartState[];
  nodeHints: Record<string, string>;
}

export interface GameConfigSummary {
  cards: number;
  starterCards: number;
  enemies: number;
  variants: number;
  nodes: number;
  difficulties: number;
  adTotalCap: number;
  shopCards: number;
  /** T38：placement -> 微信广告单元 ID；为空表示走模拟播放 */
  adUnitIds: Record<string, string>;
}

let loading: Promise<GameConfigSummary> | null = null;

/** 幂等加载：多处调用共用同一个 Promise，失败允许下次重试。 */
export function loadGameConfig(): Promise<GameConfigSummary> {
  if (!loading) {
    loading = loadInternal().catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

async function loadInternal(): Promise<GameConfigSummary> {
  const [cards, enemies, nodes, difficulty, adslots] = await Promise.all([
    loadJson<CardsFile>('config/cards'),
    loadJson<EnemiesConfig>('config/enemies'),
    loadJson<NodesFile>('config/nodes'),
    loadJson<DifficultyConfig>('config/difficulty'),
    loadJson<AdSlotsConfig>('config/adslots'),
  ]);

  // 顺序有依赖：卡池先落地，商店价格才能校验卡牌 id。
  applyCardsConfig(cards);
  applyShopConfig(cards.shop);
  applyEnemiesConfig(enemies);
  applyDifficultyConfig(difficulty);
  applyAdSlotsConfig(adslots);
  applyNodesConfig(nodes);
  applyStartStates(nodes.startStates);
  applyNodeHints(nodes.nodeHints);

  const nodeCount = 1
    + nodes.layout.fixedBefore.length
    + nodes.layout.mid.length
    + 4; // node9 / node10 / node11 / node12
  if (nodeCount !== 13) throw new Error(`nodes.json 路线节点数应为 13，实际 ${nodeCount}`);
  if (SHOP_REGULAR_IDS.length === 0) throw new Error('cards.json shop.regularIds 为空');
  if (STARTER_IDS.length === 0) throw new Error('起始牌组为空');

  const summary: GameConfigSummary = {
    cards: CARD_COUNT,
    starterCards: STARTER_IDS.length,
    enemies: ENEMY_COUNT,
    variants: Object.keys(NODE_VARIANTS).length,
    nodes: nodeCount,
    difficulties: DIFFICULTY_TIERS.length,
    adTotalCap: AD_TOTAL_CAP,
    shopCards: SHOP_REGULAR_IDS.length,
    adUnitIds: collectAdUnitIds(adslots),
  };
  console.log(
    `[config] T20 已加载 cards=${summary.cards} starter=${summary.starterCards} enemies=${summary.enemies} `
    + `variants=${summary.variants} nodes=${summary.nodes} D=${summary.difficulties} ad=${summary.adTotalCap} `
    + `shop=${summary.shopCards} caps=${AD_PLACEMENTS.map((p) => AD_CAPS[p]).join('/')}`,
  );
  return summary;
}

function loadJson<T>(path: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    resources.load(path, JsonAsset, (err, asset) => {
      if (err || !asset) {
        reject(new Error(`加载 ${path}.json 失败：${err?.message ?? '资源不存在'}`));
        return;
      }
      try {
        resolve(asset.json as T);
      } catch (e: any) {
        reject(new Error(`解析 ${path}.json 失败：${e?.message ?? e}`));
      }
    });
  });
}

function collectAdUnitIds(adslots: AdSlotsConfig): Record<string, string> {
  const out: Record<string, string> = {};
  const units = (adslots as AdSlotsConfig & { units?: Record<string, string> }).units;
  for (const placement of AD_PLACEMENTS) {
    const value = units?.[placement];
    if (typeof value === 'string' && value.trim()) out[placement] = value.trim();
  }
  return out;
}
