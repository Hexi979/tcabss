/**
 * T20/T24 敌人数值：12 种敌人，按《敌人数值配置表》落地血量、护甲与意图循环。
 * 数据来源：assets/resources/config/enemies.json，运行时由 GameConfig 注入。
 * 节点组内用 seed 选择变体：普通 B 组（石头贩子×3 / 打铁匠 / 爆者）、精英（看守长 / 大石头 / 铁面）。
 * 教学单场与卡牌木桩也在同一份 JSON 里，避免 DEMO/LAB 配置继续散在 TS。
 */
import type { EnemyDef } from './types';

export interface EnemiesConfig {
  version: number;
  enemies: Record<string, EnemyDef>;
  nodeVariants: Record<string, string[][]>;
  demoEnemies: EnemyDef[];
  labEnemies: EnemyDef[];
}

export const ENEMY_POOL: Record<string, EnemyDef> = {};
export let ENEMY_COUNT = 0;
export const NODE_VARIANTS: Record<string, string[][]> = {};
export const DEMO_ENEMIES: EnemyDef[] = [];
export const LAB_ENEMIES: EnemyDef[] = [];

function cloneEnemy(enemy: EnemyDef): EnemyDef {
  return {
    ...enemy,
    intents: (enemy.intents ?? []).map((step) => ({
      ...step,
      extra: step.extra?.map((action) => ({ ...action })),
    })),
    traits: enemy.traits ? { ...enemy.traits } : undefined,
  };
}

function assertEnemy(enemy: EnemyDef, key: string): void {
  if (!enemy || typeof enemy.id !== 'string' || !enemy.id) {
    throw new Error(`enemies.json「${key}」缺少 id`);
  }
  if (typeof enemy.name !== 'string' || !enemy.name) {
    throw new Error(`敌人 ${key} 缺少 name`);
  }
  if (!Number.isFinite(enemy.maxHp) || enemy.maxHp <= 0) {
    throw new Error(`敌人 ${key} maxHp 非法：${String(enemy.maxHp)}`);
  }
  if (!Array.isArray(enemy.intents) || enemy.intents.length === 0) {
    throw new Error(`敌人 ${key} intents 不能为空`);
  }
}

/** 启动加载 enemies.json 后调用；原地替换，保持既有引用有效。 */
export function applyEnemiesConfig(config: EnemiesConfig): void {
  if (!config || !config.enemies || typeof config.enemies !== 'object') {
    throw new Error('enemies.json 缺少 enemies 对象');
  }

  const normalized: Record<string, EnemyDef> = {};
  for (const key of Object.keys(config.enemies)) {
    const raw = config.enemies[key];
    assertEnemy(raw, key);
    if (!raw.id || raw.id !== key) {
      throw new Error(`enemies.json「${key}」的 id 必须与键名一致，实际 ${raw.id}`);
    }
    normalized[key] = cloneEnemy(raw);
  }

  for (const key of Object.keys(ENEMY_POOL)) delete ENEMY_POOL[key];
  Object.assign(ENEMY_POOL, normalized);
  ENEMY_COUNT = Object.keys(ENEMY_POOL).length;

  for (const key of Object.keys(NODE_VARIANTS)) delete NODE_VARIANTS[key];
  const variants = config.nodeVariants ?? {};
  for (const key of Object.keys(variants)) {
    const groups = variants[key];
    if (!Array.isArray(groups) || groups.length === 0) {
      throw new Error(`enemies.json 节点变体 ${key} 为空`);
    }
    for (const group of groups) {
      if (!Array.isArray(group) || group.length === 0) {
        throw new Error(`enemies.json 节点变体 ${key} 存在空组`);
      }
      for (const enemyId of group) {
        if (!ENEMY_POOL[enemyId]) {
          throw new Error(`enemies.json 节点变体 ${key} 引用了未知敌人 ${enemyId}`);
        }
      }
    }
    NODE_VARIANTS[key] = groups.map((group) => [...group]);
  }

  DEMO_ENEMIES.splice(0, DEMO_ENEMIES.length, ...(config.demoEnemies ?? []).map(cloneEnemy));
  LAB_ENEMIES.splice(0, LAB_ENEMIES.length, ...(config.labEnemies ?? []).map(cloneEnemy));
}

/** 按 id 克隆敌人；同组多只自动加序号，避免三锁定区认不出 */
export function makeEnemies(ids: string[], hpBonus = 0, hpScale = 1): EnemyDef[] {
  const totals: Record<string, number> = {};
  for (const id of ids) totals[id] = (totals[id] ?? 0) + 1;
  return ids.map((id, i) => {
    const base = ENEMY_POOL[id];
    if (!base) throw new Error(`未知敌人 ${id}`);
    return {
      ...base,
      id: `${id}_${i + 1}`,
      name: totals[id] > 1 ? `${base.name}${i + 1}` : base.name,
      // T29：先加节点补正，再乘难度敌人血量系数；整数取整避免血条出现小数
      maxHp: Math.round((base.maxHp + hpBonus) * hpScale),
      intents: base.intents.map((s) => ({
        ...s,
        extra: s.extra?.map((action) => ({ ...action })),
      })),
    };
  });
}

/** 同节点变体：seed 决定本局遇到哪一组，组内总血量/强度接近 */
export function pickVariant(key: string, seed: number, hpBonus = 0, hpScale = 1): EnemyDef[] {
  const variants = NODE_VARIANTS[key];
  if (!variants || variants.length === 0) throw new Error(`节点变体未配置：${key}`);
  const idx = Math.abs(seed) % variants.length;
  return makeEnemies(variants[idx], hpBonus, hpScale);
}
