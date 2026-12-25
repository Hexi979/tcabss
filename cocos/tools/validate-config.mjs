/**
 * T20 五份玩法配置的静态校验器。
 *
 * 用法：
 *   node G:\Xcx\cocos\tools\validate-config.mjs
 *   node G:\Xcx\cocos\tools\validate-config.mjs --json
 *   node G:\Xcx\cocos\tools\validate-config.mjs --config-dir G:\Xcx\cocos\EscapeAbss\assets\resources\config
 *
 * 退出码：0 全部通过；1 有校验失败；2 参数/IO/JSON 解析失败。
 *
 * 覆盖 T20-C01 至 T20-C12：
 *   C01 文件/版本；C02 卡池；C03 卡牌效果；C04 商店；
 *   C05 敌人；C06 敌人变体/演示/木桩；C07 路线；C08 起始状态/提示；
 *   C09 难度；C10 广告位；C11 跨文件引用；C12 Cocos 资源与运行时计数契约。
 *
 * C12 是静态契约检查，不替代微信构建和真机启动；构建/真机仍按 T20 验收记录执行。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG_DIR = path.resolve(HERE, '..', 'EscapeAbss', 'assets', 'resources', 'config');

const FILE_NAMES = ['cards', 'enemies', 'nodes', 'difficulty', 'adslots'];
const TOP_KEYS = {
  cards: ['version', 'starterIds', 'cards', 'shop'],
  enemies: ['version', 'enemies', 'nodeVariants', 'demoEnemies', 'labEnemies'],
  nodes: ['version', 'branchAt', 'branchLabels', 'layout', 'startStates', 'nodeHints'],
  difficulty: ['version', 'maxDifficulty', 'defaultPlayerMaxHp', 'tiers'],
  adslots: ['version', 'totalCap', 'caps', 'retryPerBattle'],
};
const OPTIONAL_TOP_KEYS = {
  adslots: ['units'],
};

const CARD_TYPES = new Set(['attack', 'skill']);
const CARD_TARGETS = new Set(['self', 'enemy']);
const STATUS_TO_VALUES = new Set(['self', 'target']);
const EFFECT_KINDS = new Set([
  'damage', 'block', 'status', 'draw', 'discard', 'selfDamage', 'doubleNextAttack',
  'firstCardDiscount', 'strengthIfEnemyAttacking', 'guardPerTurn', 'pendingEnergy',
  'stunAll', 'damagePerTurn', 'bloodrage',
]);
const EFFECT_FIELDS = {
  damage: ['amount', 'hits', 'wound', 'all'],
  block: ['amount'],
  status: ['status', 'amount', 'to'],
  draw: ['amount'],
  discard: ['amount'],
  selfDamage: ['amount'],
  doubleNextAttack: [],
  firstCardDiscount: ['amount'],
  strengthIfEnemyAttacking: ['amount'],
  guardPerTurn: ['block', 'selfDamage'],
  pendingEnergy: ['amount'],
  stunAll: ['amount'],
  damagePerTurn: ['factor'],
  bloodrage: [],
};
const STATUS_VALUES = new Set(['strength', 'vigor', 'thorns', 'wound']);
const INTENT_KINDS = new Set(['attack', 'defend', 'wound', 'combo', 'stun', 'charge']);
const INTENT_ACTION_KINDS = new Set(['attack', 'defend', 'stun', 'charge', 'wound']);
const INTENT_FIELDS = ['kind', 'damage', 'hits', 'block', 'note', 'extra'];
const TRAIT_FIELDS = ['strengthOnHit', 'selfStunOnStun', 'enrageBelowHp', 'strengthPerCycle', 'woundOnHitBelowHalf'];
const NODE_KINDS = new Set(['start', 'battle', 'camp', 'shop', 'elite', 'boss']);
const NODE_FIELDS = ['kind', 'title', 'name', 'desc', 'descSingle', 'enemyIds', 'enemyVariant'];
const NODE_VARIANT_KEYS = ['node1', 'node2', 'node3', 'node6', 'node8', 'node9', 'node10', 'node12'];
const LAYOUT_KEYS = ['start', 'fixedBefore', 'mid', 'node9', 'node10', 'node10Elite', 'node11', 'node12'];
const START_STATE_FIELDS = ['id', 'name', 'desc', 'attackBonusPct', 'maxHpBonus', 'endTurnArmor', 'openingEnergyBonus'];
const AD_CAPS = ['start_refresh', 'shop_refresh', 'battle_settle', 'retry'];

class Check {
  constructor(id, title) {
    this.id = id;
    this.title = title;
    this.errors = [];
  }
  error(message) {
    this.errors.push(message);
  }
  get ok() {
    return this.errors.length === 0;
  }
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function isStr(v) {
  return typeof v === 'string' && v.trim().length > 0;
}
function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function isInt(v) {
  return Number.isInteger(v);
}
function isNonNegNum(v) {
  return isNum(v) && v >= 0;
}
function isPosNum(v) {
  return isNum(v) && v > 0;
}
function isNonNegInt(v) {
  return isInt(v) && v >= 0;
}
function isPosInt(v) {
  return isInt(v) && v > 0;
}
function sameKeys(obj, expected) {
  if (!isObject(obj)) return false;
  const actual = Object.keys(obj);
  return actual.length === expected.length && expected.every((k) => actual.includes(k));
}
function checkFields(check, where, obj, allowed) {
  if (!isObject(obj)) {
    check.error(`${where} 必须是对象`);
    return false;
  }
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) check.error(`${where} 出现未知字段 ${key}`);
  }
  return true;
}
function checkRequired(check, where, obj, fields) {
  for (const field of fields) {
    if (obj[field] === undefined || obj[field] === null) {
      check.error(`${where} 缺少字段 ${field}`);
    }
  }
}

function parseArgs(argv) {
  const out = { json: false, configDir: DEFAULT_CONFIG_DIR, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') out.json = true;
    else if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--config-dir') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error('--config-dir 缺少路径');
      out.configDir = path.resolve(value);
      i += 1;
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return out;
}

function readConfigs(configDir) {
  const raw = {};
  const parseErrors = [];
  for (const name of FILE_NAMES) {
    const file = path.join(configDir, `${name}.json`);
    try {
      if (!fs.existsSync(file)) {
        parseErrors.push(`${name}.json 不存在：${file}`);
        continue;
      }
      const text = fs.readFileSync(file, 'utf8');
      if (text.charCodeAt(0) === 0xfeff) {
        parseErrors.push(`${name}.json 带 UTF-8 BOM`);
        continue;
      }
      raw[name] = JSON.parse(text);
    } catch (e) {
      parseErrors.push(`${name}.json 解析失败：${e.message}`);
    }
  }
  return { raw, parseErrors };
}

function validateC01(check, raw, parseErrors) {
  for (const error of parseErrors) check.error(error);
  for (const name of FILE_NAMES) {
    const data = raw[name];
    if (data === undefined) {
      check.error(`${name}.json 未加载，后续检查跳过`);
      continue;
    }
    if (!isObject(data)) {
      check.error(`${name}.json 顶层必须是对象`);
      continue;
    }
    const expected = TOP_KEYS[name];
    const optional = OPTIONAL_TOP_KEYS[name] ?? [];
    const allowed = expected.concat(optional);
    for (const key of expected) {
      if (data[key] === undefined) check.error(`${name}.json 缺少顶层字段 ${key}`);
    }
    for (const key of Object.keys(data)) {
      if (!allowed.includes(key)) check.error(`${name}.json 顶层出现未知字段 ${key}`);
    }
    if (data.version !== 1) check.error(`${name}.json version 必须为 1，实际 ${String(data.version)}`);
  }
}

function validateCard(check, card, where, starterIds) {
  if (!isObject(card)) {
    check.error(`${where} 必须是对象`);
    return;
  }
  checkFields(check, where, card, ['id', 'name', 'type', 'cost', 'target', 'text', 'upgradedText', 'effects', 'upgradedEffects']);
  checkRequired(check, where, card, ['id', 'name', 'type', 'cost', 'target', 'text', 'upgradedText', 'effects', 'upgradedEffects']);
  if (!isStr(card.id)) check.error(`${where}.id 必须是非空字符串`);
  if (!isStr(card.name)) check.error(`${where}.name 必须是非空字符串`);
  if (!CARD_TYPES.has(card.type)) check.error(`${where}.type 非法：${String(card.type)}`);
  if (!isNonNegInt(card.cost)) check.error(`${where}.cost 必须是非负整数`);
  if (!CARD_TARGETS.has(card.target)) check.error(`${where}.target 非法：${String(card.target)}`);
  if (!isStr(card.text)) check.error(`${where}.text 必须是非空字符串`);
  if (!isStr(card.upgradedText)) check.error(`${where}.upgradedText 必须是非空字符串`);
  if (starterIds.has(card.id) && card.id.startsWith('R')) {
    check.error(`${where}.id=${card.id} 同时出现在 starterIds，但前缀是 R`);
  }
}

function validateEffect(check, effect, where) {
  if (!isObject(effect)) {
    check.error(`${where} 必须是对象`);
    return;
  }
  if (!isStr(effect.kind)) {
    check.error(`${where}.kind 必须是非空字符串`);
    return;
  }
  if (!EFFECT_KINDS.has(effect.kind)) {
    check.error(`${where}.kind 未知：${effect.kind}`);
    return;
  }
  const allowed = ['kind', ...EFFECT_FIELDS[effect.kind]];
  checkFields(check, where, effect, allowed);

  switch (effect.kind) {
    case 'damage':
      if (!isNonNegNum(effect.amount)) check.error(`${where}.amount 必须是非负数`);
      if (effect.hits !== undefined && !isPosInt(effect.hits)) check.error(`${where}.hits 必须是正整数`);
      if (effect.wound !== undefined && !isNonNegInt(effect.wound)) check.error(`${where}.wound 必须是非负整数`);
      if (effect.all !== undefined && typeof effect.all !== 'boolean') check.error(`${where}.all 必须是布尔值`);
      break;
    case 'block':
      if (!isNonNegNum(effect.amount)) check.error(`${where}.amount 必须是非负数`);
      break;
    case 'status':
      if (!STATUS_VALUES.has(effect.status)) check.error(`${where}.status 非法：${String(effect.status)}`);
      if (!isNonNegNum(effect.amount)) check.error(`${where}.amount 必须是非负数`);
      if (!STATUS_TO_VALUES.has(effect.to)) check.error(`${where}.to 必须为 self/target`);
      break;
    case 'draw':
    case 'discard':
    case 'selfDamage':
    case 'firstCardDiscount':
    case 'strengthIfEnemyAttacking':
    case 'pendingEnergy':
    case 'stunAll':
      if (!isNonNegNum(effect.amount)) check.error(`${where}.amount 必须是非负数`);
      break;
    case 'guardPerTurn':
      if (!isNonNegNum(effect.block)) check.error(`${where}.block 必须是非负数`);
      if (!isNonNegNum(effect.selfDamage)) check.error(`${where}.selfDamage 必须是非负数`);
      break;
    case 'damagePerTurn':
      if (!isPosNum(effect.factor)) check.error(`${where}.factor 必须是正数`);
      break;
    case 'doubleNextAttack':
    case 'bloodrage':
      break;
    default:
      break;
  }
}

function validateC02(check, cardsData) {
  if (!isObject(cardsData)) {
    check.error('cards.json 未加载，跳过');
    return;
  }
  const cards = cardsData.cards;
  if (!Array.isArray(cards)) {
    check.error('cards.cards 必须是数组');
    return;
  }
  if (cards.length !== 32) check.error(`cards.cards 应为 32 张，实际 ${cards.length}`);
  const starter = cardsData.starterIds;
  if (!Array.isArray(starter)) {
    check.error('cards.starterIds 必须是数组');
    return;
  }
  if (starter.length !== 8) check.error(`cards.starterIds 应为 8 个，实际 ${starter.length}`);
  const starterSet = new Set();
  for (const id of starter) {
    if (!isStr(id)) check.error(`cards.starterIds 含非字符串 ${String(id)}`);
    else if (starterSet.has(id)) check.error(`cards.starterIds 重复 ${id}`);
    else starterSet.add(id);
  }
  const ids = new Set();
  cards.forEach((card, index) => {
    const where = `cards.cards[${index}]`;
    validateCard(check, card, where, starterSet);
    if (isStr(card.id)) {
      if (ids.has(card.id)) check.error(`${where}.id 重复：${card.id}`);
      ids.add(card.id);
    }
  });
  for (const id of starterSet) {
    if (!ids.has(id)) check.error(`starterIds 中的 ${id} 不在 cards.cards`);
  }
  const nonStarter = cards.filter((card) => !starterSet.has(card.id));
  if (nonStarter.length !== 24) check.error(`非起始卡应为 24 张，实际 ${nonStarter.length}`);
}

function validateC03(check, cardsData) {
  if (!isObject(cardsData) || !Array.isArray(cardsData.cards)) {
    check.error('cards.json 未加载，跳过');
    return;
  }
  cardsData.cards.forEach((card, index) => {
    for (const effectKey of ['effects', 'upgradedEffects']) {
      const list = card?.[effectKey];
      const where = `cards.cards[${index}].${effectKey}`;
      if (!Array.isArray(list) || list.length === 0) {
        check.error(`${where} 必须是非空数组`);
        continue;
      }
      list.forEach((effect, effectIndex) => validateEffect(check, effect, `${where}[${effectIndex}]`));
    }
  });
}

function validateC04(check, cardsData) {
  if (!isObject(cardsData)) {
    check.error('cards.json 未加载，跳过');
    return;
  }
  const shop = cardsData.shop;
  if (!isObject(shop)) {
    check.error('cards.shop 必须是对象');
    return;
  }
  checkFields(check, 'cards.shop', shop, [
    'cardSlots', 'maxDeckSize', 'deleteBasePrice', 'deleteStep', 'maxDeletes',
    'cardPrices', 'regularIds', 'normalCoin', 'eliteCoin',
  ]);
  for (const field of ['cardSlots', 'maxDeckSize', 'deleteBasePrice', 'deleteStep', 'maxDeletes', 'eliteCoin']) {
    if (!isPosInt(shop[field])) check.error(`cards.shop.${field} 必须是正整数`);
  }
  if (shop.cardSlots !== 5) check.error(`cards.shop.cardSlots 应为 5，实际 ${String(shop.cardSlots)}`);
  if (shop.maxDeckSize !== 20) check.error(`cards.shop.maxDeckSize 应为 20，实际 ${String(shop.maxDeckSize)}`);
  if (shop.deleteBasePrice !== 100) check.error(`cards.shop.deleteBasePrice 应为 100，实际 ${String(shop.deleteBasePrice)}`);
  if (shop.deleteStep !== 50) check.error(`cards.shop.deleteStep 应为 50，实际 ${String(shop.deleteStep)}`);
  if (shop.maxDeletes !== 3) check.error(`cards.shop.maxDeletes 应为 3，实际 ${String(shop.maxDeletes)}`);
  if (!Array.isArray(shop.regularIds) || shop.regularIds.length !== 14) {
    check.error(`cards.shop.regularIds 应为 14 个，实际 ${Array.isArray(shop.regularIds) ? shop.regularIds.length : '非数组'}`);
  }
  if (!Array.isArray(shop.normalCoin) || shop.normalCoin.length !== 6) {
    check.error(`cards.shop.normalCoin 应为 6 项，实际 ${Array.isArray(shop.normalCoin) ? shop.normalCoin.length : '非数组'}`);
  } else {
    for (let i = 0; i < shop.normalCoin.length; i += 1) {
      if (!isNonNegNum(shop.normalCoin[i])) check.error(`cards.shop.normalCoin[${i}] 必须是非负数`);
      if (i > 0 && shop.normalCoin[i] <= shop.normalCoin[i - 1]) check.error('cards.shop.normalCoin 必须严格递增');
    }
  }
  if (!isObject(shop.cardPrices)) {
    check.error('cards.shop.cardPrices 必须是对象');
    return;
  }
  for (const [id, price] of Object.entries(shop.cardPrices)) {
    if (!isPosInt(price)) check.error(`cards.shop.cardPrices.${id} 必须是正整数`);
  }
}

function validateEnemy(check, enemy, where, knownIds) {
  if (!isObject(enemy)) {
    check.error(`${where} 必须是对象`);
    return;
  }
  checkFields(check, where, enemy, ['id', 'name', 'maxHp', 'armor', 'intents', 'traits']);
  checkRequired(check, where, enemy, ['id', 'name', 'maxHp', 'intents']);
  if (!isStr(enemy.id)) check.error(`${where}.id 必须是非空字符串`);
  if (!isStr(enemy.name)) check.error(`${where}.name 必须是非空字符串`);
  if (!isPosInt(enemy.maxHp)) check.error(`${where}.maxHp 必须是正整数`);
  if (enemy.armor !== undefined && !isNonNegInt(enemy.armor)) check.error(`${where}.armor 必须是非负整数`);
  if (!Array.isArray(enemy.intents) || enemy.intents.length === 0) {
    check.error(`${where}.intents 必须是非空数组`);
    return;
  }
  enemy.intents.forEach((intent, index) => {
    const iWhere = `${where}.intents[${index}]`;
    if (!isObject(intent)) {
      check.error(`${iWhere} 必须是对象`);
      return;
    }
    checkFields(check, iWhere, intent, INTENT_FIELDS);
    if (!INTENT_KINDS.has(intent.kind)) check.error(`${iWhere}.kind 非法：${String(intent.kind)}`);
    if (intent.damage !== undefined && !isNonNegNum(intent.damage)) check.error(`${iWhere}.damage 必须是非负数`);
    if (intent.hits !== undefined && !isPosInt(intent.hits)) check.error(`${iWhere}.hits 必须是正整数`);
    if (intent.block !== undefined && !isNonNegNum(intent.block)) check.error(`${iWhere}.block 必须是非负数`);
    if (intent.note !== undefined && !isStr(intent.note)) check.error(`${iWhere}.note 必须是非空字符串`);
    if (intent.kind === 'attack' && intent.damage === undefined) check.error(`${iWhere} attack 缺少 damage`);
    if (intent.kind === 'defend' && intent.block === undefined) check.error(`${iWhere} defend 缺少 block`);
    if (intent.extra !== undefined) {
      if (intent.kind !== 'combo') check.error(`${iWhere}.extra 只允许出现在 combo`);
      if (!Array.isArray(intent.extra) || intent.extra.length === 0) {
        check.error(`${iWhere}.extra 必须是非空数组`);
      } else {
        intent.extra.forEach((action, actionIndex) => {
          const aWhere = `${iWhere}.extra[${actionIndex}]`;
          if (!isObject(action)) {
            check.error(`${aWhere} 必须是对象`);
            return;
          }
          checkFields(check, aWhere, action, ['kind', 'damage', 'hits', 'block']);
          if (!INTENT_ACTION_KINDS.has(action.kind)) check.error(`${aWhere}.kind 非法：${String(action.kind)}`);
          if (action.damage !== undefined && !isNonNegNum(action.damage)) check.error(`${aWhere}.damage 必须是非负数`);
          if (action.hits !== undefined && !isPosInt(action.hits)) check.error(`${aWhere}.hits 必须是正整数`);
          if (action.block !== undefined && !isNonNegNum(action.block)) check.error(`${aWhere}.block 必须是非负数`);
        });
      }
    }
  });
  if (enemy.traits !== undefined) {
    if (!isObject(enemy.traits)) {
      check.error(`${where}.traits 必须是对象`);
    } else {
      checkFields(check, `${where}.traits`, enemy.traits, TRAIT_FIELDS);
      for (const [key, value] of Object.entries(enemy.traits)) {
        if (!isPosNum(value)) check.error(`${where}.traits.${key} 必须是正数`);
      }
    }
  }
  if (knownIds && isStr(enemy.id) && !knownIds.has(enemy.id)) {
    check.error(`${where}.id=${enemy.id} 不在 enemies 主池`);
  }
}

function validateC05(check, enemiesData) {
  if (!isObject(enemiesData)) {
    check.error('enemies.json 未加载，跳过');
    return;
  }
  const enemies = enemiesData.enemies;
  if (!isObject(enemies)) {
    check.error('enemies.enemies 必须是对象');
    return;
  }
  const poolIds = new Set(Object.keys(enemies));
  if (poolIds.size !== 12) check.error(`enemies.enemies 应为 12 个，实际 ${poolIds.size}`);
  for (const [key, enemy] of Object.entries(enemies)) {
    validateEnemy(check, enemy, `enemies.enemies.${key}`, null);
    if (enemy?.id !== key) check.error(`enemies.enemies.${key}.id 必须等于键名，实际 ${String(enemy?.id)}`);
  }
}

function validateC06(check, enemiesData) {
  if (!isObject(enemiesData)) {
    check.error('enemies.json 未加载，跳过');
    return;
  }
  const pool = isObject(enemiesData.enemies) ? enemiesData.enemies : {};
  const poolIds = new Set(Object.keys(pool));
  const variants = enemiesData.nodeVariants;
  if (!isObject(variants)) {
    check.error('enemies.nodeVariants 必须是对象');
    return;
  }
  if (!sameKeys(variants, NODE_VARIANT_KEYS)) {
    check.error(`enemies.nodeVariants 键必须正好是 ${NODE_VARIANT_KEYS.join(', ')}`);
  }
  for (const key of NODE_VARIANT_KEYS) {
    const groups = variants[key];
    if (!Array.isArray(groups) || groups.length === 0) {
      check.error(`enemies.nodeVariants.${key} 必须是非空数组`);
      continue;
    }
    groups.forEach((group, groupIndex) => {
      const where = `enemies.nodeVariants.${key}[${groupIndex}]`;
      if (!Array.isArray(group) || group.length === 0) {
        check.error(`${where} 必须是非空数组`);
        return;
      }
      group.forEach((id, idIndex) => {
        if (!isStr(id)) check.error(`${where}[${idIndex}] 必须是字符串`);
        else if (!poolIds.has(id)) check.error(`${where}[${idIndex}] 引用未知敌人 ${id}`);
      });
    });
  }
  for (const key of ['demoEnemies', 'labEnemies']) {
    const list = enemiesData[key];
    if (!Array.isArray(list) || list.length !== 3) {
      check.error(`enemies.${key} 应为 3 个敌人对象，实际 ${Array.isArray(list) ? list.length : '非数组'}`);
      continue;
    }
    list.forEach((enemy, index) => validateEnemy(check, enemy, `enemies.${key}[${index}]`, null));
  }
}

function validateNode(check, node, where, poolIds, variantKeys) {
  if (!isObject(node)) {
    check.error(`${where} 必须是对象`);
    return;
  }
  checkFields(check, where, node, NODE_FIELDS);
  if (!NODE_KINDS.has(node.kind)) check.error(`${where}.kind 非法：${String(node.kind)}`);
  if (!isStr(node.title) && !isStr(node.name)) check.error(`${where} 至少需要 title 或 name`);
  if (!isStr(node.desc)) check.error(`${where}.desc 必须是非空字符串`);
  if (node.descSingle !== undefined && !isStr(node.descSingle)) check.error(`${where}.descSingle 必须是非空字符串`);
  const needsEnemy = ['battle', 'elite', 'boss'].includes(node.kind);
  if (needsEnemy && node.enemyIds === undefined && node.enemyVariant === undefined) {
    check.error(`${where} 是战斗节点但既无 enemyIds 也无 enemyVariant`);
  }
  if (node.enemyIds !== undefined) {
    if (!Array.isArray(node.enemyIds) || node.enemyIds.length === 0) {
      check.error(`${where}.enemyIds 必须是非空数组`);
    } else {
      node.enemyIds.forEach((id, index) => {
        if (!isStr(id)) check.error(`${where}.enemyIds[${index}] 必须是字符串`);
        else if (!poolIds.has(id)) check.error(`${where}.enemyIds[${index}] 引用未知敌人 ${id}`);
      });
    }
  }
  if (node.enemyVariant !== undefined) {
    if (!isStr(node.enemyVariant)) check.error(`${where}.enemyVariant 必须是非空字符串`);
    else if (!variantKeys.has(node.enemyVariant)) check.error(`${where}.enemyVariant 引用未知变体 ${node.enemyVariant}`);
  }
  if (!needsEnemy && (node.enemyIds !== undefined || node.enemyVariant !== undefined)) {
    check.error(`${where} 是非战斗节点，不应配置敌人`);
  }
}

function validateC07(check, nodesData, enemiesData) {
  if (!isObject(nodesData)) {
    check.error('nodes.json 未加载，跳过');
    return;
  }
  const poolIds = isObject(enemiesData?.enemies) ? new Set(Object.keys(enemiesData.enemies)) : new Set();
  const variantKeys = isObject(enemiesData?.nodeVariants) ? new Set(Object.keys(enemiesData.nodeVariants)) : new Set();
  if (nodesData.branchAt !== 5) check.error(`nodes.branchAt 应为 5，实际 ${String(nodesData.branchAt)}`);
  if (!isObject(nodesData.branchLabels)) {
    check.error('nodes.branchLabels 必须是对象');
  } else {
    checkFields(check, 'nodes.branchLabels', nodesData.branchLabels, ['shop-first', 'battle-first']);
    for (const key of ['shop-first', 'battle-first']) {
      if (!isStr(nodesData.branchLabels[key])) check.error(`nodes.branchLabels.${key} 必须是非空字符串`);
    }
  }
  const layout = nodesData.layout;
  if (!isObject(layout)) {
    check.error('nodes.layout 必须是对象');
    return;
  }
  checkFields(check, 'nodes.layout', layout, LAYOUT_KEYS);
  for (const key of LAYOUT_KEYS) {
    if (layout[key] === undefined) check.error(`nodes.layout 缺少 ${key}`);
  }
  if (!Array.isArray(layout.fixedBefore) || layout.fixedBefore.length !== 4) {
    check.error(`nodes.layout.fixedBefore 应为 4 个，实际 ${Array.isArray(layout.fixedBefore) ? layout.fixedBefore.length : '非数组'}`);
  }
  if (!Array.isArray(layout.mid) || layout.mid.length !== 4) {
    check.error(`nodes.layout.mid 应为 4 个，实际 ${Array.isArray(layout.mid) ? layout.mid.length : '非数组'}`);
  }
  if (isObject(layout.start)) validateNode(check, layout.start, 'nodes.layout.start', poolIds, variantKeys);
  for (const [index, node] of (Array.isArray(layout.fixedBefore) ? layout.fixedBefore : []).entries()) {
    validateNode(check, node, `nodes.layout.fixedBefore[${index}]`, poolIds, variantKeys);
  }
  for (const [index, node] of (Array.isArray(layout.mid) ? layout.mid : []).entries()) {
    validateNode(check, node, `nodes.layout.mid[${index}]`, poolIds, variantKeys);
  }
  for (const key of ['node9', 'node10', 'node10Elite', 'node11', 'node12']) {
    if (isObject(layout[key])) validateNode(check, layout[key], `nodes.layout.${key}`, poolIds, variantKeys);
  }
  const normal = [
    ...(Array.isArray(layout.fixedBefore) ? layout.fixedBefore : []),
    ...(Array.isArray(layout.mid) ? layout.mid : []),
    layout.node9, layout.node10, layout.node11, layout.node12,
  ].filter(isObject);
  const startCount = isObject(layout.start) ? 1 : 0;
  const kindCount = normal.reduce((acc, node) => {
    acc[node.kind] = (acc[node.kind] ?? 0) + 1;
    return acc;
  }, {});
  const total = startCount + normal.length;
  const battle = (kindCount.battle ?? 0) + (kindCount.elite ?? 0) + (kindCount.boss ?? 0);
  if (total !== 13) check.error(`nodes.layout 正线应为 13 节点，实际 ${total}`);
  if (battle !== 8) check.error(`nodes.layout 正线战斗节点应为 8，实际 ${battle}`);
  if ((kindCount.camp ?? 0) !== 3) check.error(`nodes.layout 正线篝火节点应为 3，实际 ${kindCount.camp ?? 0}`);
  if ((kindCount.shop ?? 0) !== 1) check.error(`nodes.layout 正线商店节点应为 1，实际 ${kindCount.shop ?? 0}`);
  if (startCount !== 1) check.error('nodes.layout 缺少 start 节点');
  if (isObject(layout.node10Elite) && layout.node10Elite.kind !== 'elite') {
    check.error('nodes.layout.node10Elite.kind 必须是 elite');
  }
  if (isObject(layout.node10) && layout.node10.kind !== 'battle') {
    check.error('nodes.layout.node10.kind 必须是 battle');
  }
}

function validateC08(check, nodesData) {
  if (!isObject(nodesData)) {
    check.error('nodes.json 未加载，跳过');
    return;
  }
  const states = nodesData.startStates;
  if (!Array.isArray(states) || states.length !== 3) {
    check.error(`nodes.startStates 应为 3 个，实际 ${Array.isArray(states) ? states.length : '非数组'}`);
  } else {
    const ids = new Set();
    states.forEach((state, index) => {
      const where = `nodes.startStates[${index}]`;
      if (!isObject(state)) {
        check.error(`${where} 必须是对象`);
        return;
      }
      checkFields(check, where, state, START_STATE_FIELDS);
      checkRequired(check, where, state, ['id', 'name', 'desc']);
      if (!isStr(state.id)) check.error(`${where}.id 必须是非空字符串`);
      else if (ids.has(state.id)) check.error(`${where}.id 重复：${state.id}`);
      else ids.add(state.id);
      if (!isStr(state.name)) check.error(`${where}.name 必须是非空字符串`);
      if (!isStr(state.desc)) check.error(`${where}.desc 必须是非空字符串`);
      let modifiers = 0;
      if (state.attackBonusPct !== undefined) {
        if (!isNum(state.attackBonusPct) || state.attackBonusPct < 0 || state.attackBonusPct > 1) {
          check.error(`${where}.attackBonusPct 必须在 0–1`);
        }
        modifiers += 1;
      }
      for (const key of ['maxHpBonus', 'endTurnArmor', 'openingEnergyBonus']) {
        if (state[key] !== undefined) {
          if (!isNonNegInt(state[key])) check.error(`${where}.${key} 必须是非负整数`);
          modifiers += 1;
        }
      }
      if (modifiers === 0) check.error(`${where} 至少需要一个数值修正`);
    });
  }
  const hints = nodesData.nodeHints;
  if (!isObject(hints)) {
    check.error('nodes.nodeHints 必须是对象');
    return;
  }
  const expectedHints = Array.from({ length: 13 }, (_, i) => String(i));
  if (!sameKeys(hints, expectedHints)) check.error('nodes.nodeHints 键必须正好是 "0" 到 "12"');
  for (const key of expectedHints) {
    if (!isStr(hints[key])) check.error(`nodes.nodeHints["${key}"] 必须是非空字符串`);
  }
}

function validateC09(check, difficultyData) {
  if (!isObject(difficultyData)) {
    check.error('difficulty.json 未加载，跳过');
    return;
  }
  if (difficultyData.maxDifficulty !== 6) check.error(`difficulty.maxDifficulty 应为 6，实际 ${String(difficultyData.maxDifficulty)}`);
  if (!isPosInt(difficultyData.defaultPlayerMaxHp) || difficultyData.defaultPlayerMaxHp !== 80) {
    check.error(`difficulty.defaultPlayerMaxHp 应为 80，实际 ${String(difficultyData.defaultPlayerMaxHp)}`);
  }
  const tiers = difficultyData.tiers;
  if (!Array.isArray(tiers) || tiers.length !== 6) {
    check.error(`difficulty.tiers 应为 6 档，实际 ${Array.isArray(tiers) ? tiers.length : '非数组'}`);
    return;
  }
  const ids = new Set();
  tiers.forEach((tier, index) => {
    const where = `difficulty.tiers[${index}]`;
    if (!isObject(tier)) {
      check.error(`${where} 必须是对象`);
      return;
    }
    checkFields(check, where, tier, ['id', 'name', 'unlock', 'enemyHpScale', 'intentDamageScale', 'shopPriceScale', 'playerHpScale', 'node10Elite']);
    checkRequired(check, where, tier, ['id', 'name', 'unlock', 'enemyHpScale', 'intentDamageScale', 'shopPriceScale', 'playerHpScale']);
    if (!isPosInt(tier.id)) check.error(`${where}.id 必须是正整数`);
    else if (ids.has(tier.id)) check.error(`${where}.id 重复：${tier.id}`);
    else ids.add(tier.id);
    if (!isStr(tier.name)) check.error(`${where}.name 必须是非空字符串`);
    if (!isStr(tier.unlock)) check.error(`${where}.unlock 必须是非空字符串`);
    for (const key of ['enemyHpScale', 'intentDamageScale', 'shopPriceScale', 'playerHpScale']) {
      if (!isPosNum(tier[key])) check.error(`${where}.${key} 必须是正数`);
    }
    if (tier.node10Elite !== undefined && typeof tier.node10Elite !== 'boolean') {
      check.error(`${where}.node10Elite 必须是布尔值`);
    }
  });
  for (let id = 1; id <= 6; id += 1) {
    if (!ids.has(id)) check.error(`difficulty.tiers 缺少 id=${id}`);
  }
  const eliteTiers = tiers.filter((tier) => tier.node10Elite === true).map((tier) => tier.id);
  if (eliteTiers.length !== 1 || eliteTiers[0] !== 6) {
    check.error(`difficulty.node10Elite 只能在 D6 启用，实际 ${eliteTiers.join(',')}`);
  }
}

function validateC10(check, adData) {
  if (!isObject(adData)) {
    check.error('adslots.json 未加载，跳过');
    return;
  }
  if (adData.totalCap !== 32) check.error(`adslots.totalCap 应为 32，实际 ${String(adData.totalCap)}`);
  if (!isObject(adData.caps)) {
    check.error('adslots.caps 必须是对象');
    return;
  }
  checkFields(check, 'adslots.caps', adData.caps, AD_CAPS);
  for (const key of AD_CAPS) {
    if (!isNonNegInt(adData.caps[key])) check.error(`adslots.caps.${key} 必须是非负整数`);
  }
  if (isNonNegInt(adData.caps.start_refresh) && isNonNegInt(adData.caps.shop_refresh) && isNonNegInt(adData.caps.battle_settle) && isNonNegInt(adData.caps.retry)) {
    const sum = adData.caps.start_refresh + adData.caps.shop_refresh + adData.caps.battle_settle + adData.caps.retry;
    if (sum !== adData.totalCap) check.error(`adslots.caps 之和 ${sum} 不等于 totalCap ${adData.totalCap}`);
  }
  if (!isNonNegInt(adData.retryPerBattle)) check.error('adslots.retryPerBattle 必须是非负整数');
  else if (isNonNegInt(adData.caps.retry) && adData.retryPerBattle > adData.caps.retry) {
    check.error(`adslots.retryPerBattle ${adData.retryPerBattle} 超过 caps.retry ${adData.caps.retry}`);
  }
  if (adData.units !== undefined) {
    if (!isObject(adData.units)) {
      check.error('adslots.units 必须是对象');
    } else {
      for (const [placement, value] of Object.entries(adData.units)) {
        if (!AD_CAPS.includes(placement)) {
          check.error(`adslots.units 出现未知广告位 ${placement}`);
        } else if (typeof value !== 'string' || !value.trim()) {
          check.error(`adslots.units.${placement} 必须是非空字符串`);
        }
      }
    }
  }
}

function validateC11(check, raw) {
  if (!isObject(raw.cards) || !isObject(raw.enemies) || !isObject(raw.nodes)) {
    check.error('cards/enemies/nodes 未全部加载，跳过跨文件检查');
    return;
  }
  const cards = Array.isArray(raw.cards.cards) ? raw.cards.cards : [];
  const cardIds = new Set(cards.map((card) => card.id));
  const starterSet = new Set(Array.isArray(raw.cards.starterIds) ? raw.cards.starterIds : []);
  for (const id of starterSet) {
    if (!cardIds.has(id)) check.error(`starterIds 引用未知卡牌 ${id}`);
  }
  const shop = isObject(raw.cards.shop) ? raw.cards.shop : {};
  if (Array.isArray(shop.regularIds)) {
    for (const id of shop.regularIds) {
      if (!cardIds.has(id)) check.error(`shop.regularIds 引用未知卡牌 ${id}`);
    }
  }
  if (isObject(shop.cardPrices)) {
    const nonStarter = new Set([...cardIds].filter((id) => !starterSet.has(id)));
    const priceIds = new Set(Object.keys(shop.cardPrices));
    for (const id of nonStarter) {
      if (!priceIds.has(id)) check.error(`shop.cardPrices 缺少非起始卡 ${id}`);
    }
    for (const id of priceIds) {
      if (!nonStarter.has(id)) check.error(`shop.cardPrices 含非起始卡以外的键 ${id}`);
    }
  }
  const pool = isObject(raw.enemies.enemies) ? raw.enemies.enemies : {};
  const enemyIds = new Set(Object.keys(pool));
  const variants = isObject(raw.enemies.nodeVariants) ? raw.enemies.nodeVariants : {};
  for (const key of NODE_VARIANT_KEYS) {
    const groups = variants[key];
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      if (!Array.isArray(group)) continue;
      for (const id of group) {
        if (!enemyIds.has(id)) check.error(`nodeVariants.${key} 引用未知敌人 ${id}`);
      }
    }
  }
  const nodesData = raw.nodes;
  const layout = isObject(nodesData.layout) ? nodesData.layout : {};
  const variantKeys = new Set(Object.keys(variants));
  const nodeList = [
    layout.start,
    ...(Array.isArray(layout.fixedBefore) ? layout.fixedBefore : []),
    ...(Array.isArray(layout.mid) ? layout.mid : []),
    layout.node9, layout.node10, layout.node10Elite, layout.node11, layout.node12,
  ].filter(isObject);
  for (const [index, node] of nodeList.entries()) {
    if (Array.isArray(node.enemyIds)) {
      for (const id of node.enemyIds) {
        if (!enemyIds.has(id)) check.error(`nodes 第 ${index} 个节点引用未知敌人 ${id}`);
      }
    }
    if (isStr(node.enemyVariant) && !variantKeys.has(node.enemyVariant)) {
      check.error(`nodes 第 ${index} 个节点引用未知变体 ${node.enemyVariant}`);
    }
  }
  if (isObject(nodesData.nodeHints)) {
    const keys = Object.keys(nodesData.nodeHints);
    if (keys.length !== 13) check.error(`nodeHints 必须有 13 条，实际 ${keys.length}`);
  }
}

function validateC12(check, raw, configDir) {
  for (const name of FILE_NAMES) {
    const file = path.join(configDir, `${name}.json`);
    if (!fs.existsSync(file)) check.error(`C12 缺少 ${name}.json`);
    const meta = `${file}.meta`;
    if (!fs.existsSync(meta)) check.error(`C12 缺少 Cocos meta：${meta}`);
  }
  const dirMeta = path.join(configDir, '..', 'config.meta');
  if (!fs.existsSync(dirMeta)) check.error(`C12 缺少目录 meta：${dirMeta}`);
  if (isObject(raw.cards) && Array.isArray(raw.cards.cards)) {
    if (raw.cards.cards.length !== 32) check.error(`C12 cards 计数应为 32，实际 ${raw.cards.cards.length}`);
    if (Array.isArray(raw.cards.starterIds) && raw.cards.starterIds.length !== 8) check.error(`C12 starter 计数应为 8`);
  }
  if (isObject(raw.enemies) && isObject(raw.enemies.enemies) && Object.keys(raw.enemies.enemies).length !== 12) {
    check.error(`C12 enemies 计数应为 12，实际 ${Object.keys(raw.enemies.enemies).length}`);
  }
  if (isObject(raw.enemies) && isObject(raw.enemies.nodeVariants) && Object.keys(raw.enemies.nodeVariants).length !== 8) {
    check.error(`C12 variants 计数应为 8`);
  }
  if (isObject(raw.nodes) && isObject(raw.nodes.layout)) {
    const layout = raw.nodes.layout;
    const count = 1 + (Array.isArray(layout.fixedBefore) ? layout.fixedBefore.length : 0)
      + (Array.isArray(layout.mid) ? layout.mid.length : 0) + 4;
    if (count !== 13) check.error(`C12 nodes 计数应为 13，实际 ${count}`);
  }
  if (isObject(raw.difficulty) && Array.isArray(raw.difficulty.tiers) && raw.difficulty.tiers.length !== 6) {
    check.error(`C12 difficulty 计数应为 6`);
  }
  if (isObject(raw.adslots) && raw.adslots.totalCap !== 32) {
    check.error(`C12 ad totalCap 应为 32`);
  }
  if (isObject(raw.cards) && isObject(raw.cards.shop) && Array.isArray(raw.cards.shop.regularIds) && raw.cards.shop.regularIds.length !== 14) {
    check.error(`C12 shop 常规卡计数应为 14`);
  }
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`[T20] 参数错误：${e.message}`);
    process.exit(2);
  }
  if (args.help) {
    console.log('用法：node validate-config.mjs [--json] [--config-dir <目录>]');
    process.exit(0);
  }
  const { raw, parseErrors } = readConfigs(args.configDir);
  const checks = [
    new Check('T20-C01', '文件与版本'),
    new Check('T20-C02', '卡池结构'),
    new Check('T20-C03', '卡牌效果'),
    new Check('T20-C04', '商店与卡价'),
    new Check('T20-C05', '敌人主字段与意图'),
    new Check('T20-C06', '敌人变体/演示/木桩'),
    new Check('T20-C07', '路线与节点'),
    new Check('T20-C08', '起始状态与提示'),
    new Check('T20-C09', '难度'),
    new Check('T20-C10', '广告位'),
    new Check('T20-C11', '跨文件引用'),
    new Check('T20-C12', '资源 meta 与计数契约'),
  ];
  const [c01, c02, c03, c04, c05, c06, c07, c08, c09, c10, c11, c12] = checks;

  validateC01(c01, raw, parseErrors);
  validateC02(c02, raw.cards);
  validateC03(c03, raw.cards);
  validateC04(c04, raw.cards);
  validateC05(c05, raw.enemies);
  validateC06(c06, raw.enemies);
  validateC07(c07, raw.nodes, raw.enemies);
  validateC08(c08, raw.nodes);
  validateC09(c09, raw.difficulty);
  validateC10(c10, raw.adslots);
  validateC11(c11, raw);
  validateC12(c12, raw, args.configDir);

  const failed = checks.filter((check) => !check.ok);
  if (args.json) {
    console.log(JSON.stringify({
      tool: 't20-config-validator',
      configDir: args.configDir,
      ok: failed.length === 0,
      passed: checks.length - failed.length,
      failed: failed.length,
      checks: checks.map((check) => ({
        id: check.id,
        title: check.title,
        ok: check.ok,
        errors: check.errors,
      })),
    }, null, 2));
  } else {
    for (const check of checks) {
      console.log(`[${check.ok ? 'PASS' : 'FAIL'}] ${check.id} ${check.title}${check.ok ? '' : `（${check.errors.length} 个错误）`}`);
      for (const error of check.errors) console.log(`  - ${error}`);
    }
    console.log('');
    console.log(`[T20] ${checks.length - failed.length}/${checks.length} 项通过${failed.length === 0 ? '，配置可以进入 T37 harness' : '，先修复失败项'}`);
  }
  process.exit(failed.length === 0 ? 0 : 1);
}

main();
