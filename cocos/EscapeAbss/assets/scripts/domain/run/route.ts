/**
 * T20/T22/T24 局内路线：13 个节点（第 0 起始 + 第 1~12 正式），类型与数量来自 nodes.json。
 * 第 5~8 节点提供两种排列（商店优先 / 战斗优先），只改顺序，不改类型与总场数。
 * 战斗节点按 enemies.json 的 nodeVariants 与 seed 选变体。
 * 纯领域层：不引用引擎与平台，单测可直接枚举。
 */
import type { EnemyDef } from '../battle/types';
import { ENEMY_POOL, NODE_VARIANTS, makeEnemies, pickVariant } from '../battle/enemies';
import { difficultyTier } from './difficulty';

export type NodeKind = 'start' | 'battle' | 'camp' | 'shop' | 'elite' | 'boss';
export type RouteBranch = 'shop-first' | 'battle-first';

export interface RouteNode {
  /** 0 起始，1~12 正式 */
  index: number;
  kind: NodeKind;
  title: string;
  desc: string;
  /** 战斗类节点才有敌人；camp/shop/start 为空数组 */
  enemies: EnemyDef[];
}

export interface NodeTemplate {
  kind: NodeKind;
  /** 固定节点标题（含“第 N 节点”） */
  title?: string;
  /** 5~8 分支节点的短名，拼成“第 N 节点 · 短名” */
  name?: string;
  desc: string;
  /** 单敌时替代 desc 的文案；B 组 1 只时显示敌人名 */
  descSingle?: string;
  enemyIds?: string[];
  enemyVariant?: string;
}

export interface NodesLayout {
  start: NodeTemplate;
  fixedBefore: NodeTemplate[];
  mid: NodeTemplate[];
  node9: NodeTemplate;
  node10: NodeTemplate;
  node10Elite?: NodeTemplate;
  node11: NodeTemplate;
  node12: NodeTemplate;
}

export interface NodesConfig {
  version: number;
  branchAt: number;
  branchLabels: Record<RouteBranch, string>;
  layout: NodesLayout;
}

export const BRANCH_LABEL: Record<RouteBranch, string> = {
  'shop-first': '商店优先',
  'battle-first': '战斗优先',
};
export let BRANCH_AT = 5;

let NODES_LAYOUT: NodesLayout | null = null;

const NODE_KINDS: NodeKind[] = ['start', 'battle', 'camp', 'shop', 'elite', 'boss'];

function assertTemplate(template: NodeTemplate, key: string): void {
  if (!template || typeof template !== 'object') throw new Error(`nodes.json layout.${key} 缺失`);
  if (NODE_KINDS.indexOf(template.kind) < 0) throw new Error(`nodes.json layout.${key} kind 非法：${String(template.kind)}`);
  if (typeof template.desc !== 'string' || !template.desc) throw new Error(`nodes.json layout.${key} 缺少 desc`);
  if (template.enemyIds) {
    if (!Array.isArray(template.enemyIds) || template.enemyIds.length === 0) {
      throw new Error(`nodes.json layout.${key} enemyIds 为空`);
    }
    for (const id of template.enemyIds) {
      if (!ENEMY_POOL[id]) throw new Error(`nodes.json layout.${key} 引用未知敌人 ${id}`);
    }
  }
  if (template.enemyVariant && !NODE_VARIANTS[template.enemyVariant]) {
    throw new Error(`nodes.json layout.${key} 引用未知变体 ${template.enemyVariant}`);
  }
  const needsEnemies = template.kind === 'battle' || template.kind === 'elite' || template.kind === 'boss';
  if (needsEnemies && !template.enemyIds && !template.enemyVariant) {
    throw new Error(`nodes.json layout.${key} 是战斗节点但没有 enemyIds/enemyVariant`);
  }
}

/** 启动加载 nodes.json 后调用；原地替换分支文案与布局。 */
export function applyNodesConfig(config: NodesConfig): void {
  if (!config || !config.layout || typeof config.layout !== 'object') {
    throw new Error('nodes.json 缺少 layout');
  }
  const layout = config.layout;
  assertTemplate(layout.start, 'start');
  if (layout.start.kind !== 'start') throw new Error('nodes.json layout.start 必须是 start');
  if (!Array.isArray(layout.fixedBefore) || layout.fixedBefore.length !== 4) {
    throw new Error(`nodes.json layout.fixedBefore 必须 4 项，实际 ${layout.fixedBefore?.length}`);
  }
  layout.fixedBefore.forEach((item, i) => assertTemplate(item, `fixedBefore[${i}]`));
  if (!Array.isArray(layout.mid) || layout.mid.length !== 4) {
    throw new Error(`nodes.json layout.mid 必须 4 项，实际 ${layout.mid?.length}`);
  }
  layout.mid.forEach((item, i) => {
    assertTemplate(item, `mid[${i}]`);
    if (typeof item.name !== 'string' || !item.name) throw new Error(`nodes.json layout.mid[${i}] 缺少 name`);
  });
  assertTemplate(layout.node9, 'node9');
  assertTemplate(layout.node10, 'node10');
  if (layout.node10Elite) assertTemplate(layout.node10Elite, 'node10Elite');
  assertTemplate(layout.node11, 'node11');
  assertTemplate(layout.node12, 'node12');

  const labels = config.branchLabels;
  if (!labels || typeof labels['shop-first'] !== 'string' || typeof labels['battle-first'] !== 'string') {
    throw new Error('nodes.json branchLabels 缺少 shop-first/battle-first');
  }
  BRANCH_LABEL['shop-first'] = labels['shop-first'];
  BRANCH_LABEL['battle-first'] = labels['battle-first'];

  const branchAt = Math.round(Number(config.branchAt));
  if (!Number.isFinite(branchAt) || branchAt < 0) throw new Error(`nodes.json branchAt 非法：${String(config.branchAt)}`);
  BRANCH_AT = branchAt;
  NODES_LAYOUT = layout;
}

function templateEnemies(template: NodeTemplate, seed: number, hpScale: number): EnemyDef[] {
  if (template.enemyIds) return makeEnemies(template.enemyIds, 0, hpScale);
  if (template.enemyVariant) return pickVariant(template.enemyVariant, seed, 0, hpScale);
  return [];
}

function templateDesc(template: NodeTemplate, enemies: EnemyDef[]): string {
  const raw = enemies.length > 1 ? template.desc : (template.descSingle ?? template.desc);
  return raw
    .replace(/\{count\}/g, String(enemies.length))
    .replace(/\{name\}/g, enemies[0]?.name ?? '');
}

export function buildRoute(branch: RouteBranch = 'shop-first', seed = 0, difficulty = 1): RouteNode[] {
  if (!NODES_LAYOUT) throw new Error('节点配置未加载，无法构建路线');
  const layout = NODES_LAYOUT;
  const route: RouteNode[] = [];
  const tier = difficultyTier(difficulty);
  const hpScale = tier.enemyHpScale;
  const push = (kind: NodeKind, title: string, desc: string, enemies: EnemyDef[] = []) => {
    route.push({ index: route.length, kind, title, desc, enemies });
  };

  push(layout.start.kind, layout.start.title ?? '起始状态', layout.start.desc);
  for (const template of layout.fixedBefore) {
    const enemies = templateEnemies(template, seed, hpScale);
    push(template.kind, template.title ?? `第 ${route.length} 节点`, templateDesc(template, enemies), enemies);
  }

  // 5~8 的分支只换顺序：商店 / 普通战(B 组) / 篝火 / 精英
  const mid = layout.mid.map((template) => ({
    template,
    enemies: templateEnemies(template, seed, hpScale),
  }));
  const reordered = branch === 'battle-first'
    ? [mid[1], mid[2], mid[3], mid[0]]
    : mid;
  for (const item of reordered) {
    const title = `第 ${route.length} 节点 · ${item.template.name}`;
    push(item.template.kind, title, templateDesc(item.template, item.enemies), item.enemies);
  }

  const node9Enemies = templateEnemies(layout.node9, seed, hpScale);
  push(layout.node9.kind, layout.node9.title ?? `第 ${route.length} 节点`, templateDesc(layout.node9, node9Enemies), node9Enemies);

  if (tier.node10Elite && layout.node10Elite) {
    const eliteEnemies = templateEnemies(layout.node10Elite, seed + 1, hpScale);
    push(layout.node10Elite.kind, layout.node10Elite.title ?? `第 ${route.length} 节点`, templateDesc(layout.node10Elite, eliteEnemies), eliteEnemies);
  } else {
    const node10Enemies = templateEnemies(layout.node10, seed, hpScale);
    push(layout.node10.kind, layout.node10.title ?? `第 ${route.length} 节点`, templateDesc(layout.node10, node10Enemies), node10Enemies);
  }

  push(layout.node11.kind, layout.node11.title ?? `第 ${route.length} 节点`, layout.node11.desc);
  const bossEnemies = templateEnemies(layout.node12, seed, hpScale);
  push(layout.node12.kind, layout.node12.title ?? `第 ${route.length} 节点`, templateDesc(layout.node12, bossEnemies), bossEnemies);
  return route;
}

export interface RouteStats {
  total: number;
  battles: number;
  camps: number;
  shops: number;
  start: number;
}

export function routeStats(route: RouteNode[]): RouteStats {
  return {
    total: route.length,
    battles: route.filter((n) => n.kind === 'battle' || n.kind === 'elite' || n.kind === 'boss').length,
    camps: route.filter((n) => n.kind === 'camp').length,
    shops: route.filter((n) => n.kind === 'shop').length,
    start: route.filter((n) => n.kind === 'start').length,
  };
}
