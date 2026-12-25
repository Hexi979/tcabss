/**
 * T37 真实链路模拟：200 个完整爬塔局，每局跑真实 Battle。
 *
 * 用法：
 *   node temp\t37\tools\simulate-t37.js --runs 1 --difficulty 1
 *   node temp\t37\tools\simulate-t37.js --runs 200 --difficulty 1 --json
 *   node temp\t37\tools\simulate-t37.js --runs 200 --difficulty 1 --out-dir reports\t37
 *
 * 说明：
 * - 平台层用 FakePlatform（内存存档/云/榜），战斗用领域 Battle，不经过 BattleView。
 * - 每局按 nodes.json 构建 13 节点路线；战斗节点真实抽牌、出牌、敌人意图、护甲、状态、胜负。
 * - 存档节点 0/3/6/9/12 走 RunSession + SaveQueue；通关局提交 clear_time_d1，阵亡局不伪造通关。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fakePlatform } from '../assets/scripts/platform/fakePlatform';
import { RunSession } from '../assets/scripts/app/runSession';
import { SaveQueue } from '../assets/scripts/app/saveQueue';
import { SettlementService } from '../assets/scripts/app/settle';
import { Battle } from '../assets/scripts/domain/battle/battle';
import { applyCardsConfig, makeStarterDeck, makeCard, upgradeCard, type CardSpec } from '../assets/scripts/domain/battle/cardPool';
import { applyEnemiesConfig } from '../assets/scripts/domain/battle/enemies';
import { applyDifficultyConfig, DEFAULT_PLAYER_MAX_HP, difficultyTier, scaledPlayerMaxHp } from '../assets/scripts/domain/run/difficulty';
import { applyNodesConfig, buildRoute, routeStats, type RouteNode } from '../assets/scripts/domain/run/route';
import { applyStartStates, START_STATES, type StartState } from '../assets/scripts/domain/run/startState';
import { applyNodeHints } from '../assets/scripts/domain/run/nodeHints';
import { applyShopConfig, battleCoin, MAX_DECK_SIZE, ShopState } from '../assets/scripts/domain/run/shop';
import { applyAdSlotsConfig } from '../assets/scripts/domain/run/adPolicy';
import type { CardDef } from '../assets/scripts/domain/battle/types';

const SAVE_NODES = [0, 3, 6, 9, 12];
const START_COIN = 330;
const PROGRESS_GUARD = 500;

function noop(): void {}

function flag(name: string, fallback: string): string {
  const idx = process.argv.indexOf(`--${name}`);
  const value = idx >= 0 ? process.argv[idx + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function applyAllConfig(configDir: string): void {
  const cards = readJson<any>(path.join(configDir, 'cards.json'));
  const enemies = readJson<any>(path.join(configDir, 'enemies.json'));
  const nodes = readJson<any>(path.join(configDir, 'nodes.json'));
  const difficulty = readJson<any>(path.join(configDir, 'difficulty.json'));
  const adslots = readJson<any>(path.join(configDir, 'adslots.json'));

  applyCardsConfig(cards);
  applyShopConfig(cards.shop);
  applyEnemiesConfig(enemies);
  applyDifficultyConfig(difficulty);
  applyAdSlotsConfig(adslots);
  applyNodesConfig(nodes);
  applyStartStates(nodes.startStates);
  applyNodeHints(nodes.nodeHints);
}

function cardKey(card: CardDef): string {
  return `${card.specId ?? card.id}|${card.upgraded ? 1 : 0}`;
}

function startStateForSeed(seed: number): StartState {
  return START_STATES[seed % START_STATES.length];
}

function branchForSeed(seed: number): 'shop-first' | 'battle-first' {
  return seed % 2 === 0 ? 'battle-first' : 'shop-first';
}

function isBattleNode(node: RouteNode): boolean {
  return node.kind === 'battle' || node.kind === 'elite' || node.kind === 'boss';
}

/** 简单但确定性的自动战斗 AI：优先打第一张可支付牌，敌人牌锁第一个活敌，技能牌双击释放。 */
function playBattle(b: Battle): { turns: number; ok: boolean; reason: string } {
  let guard = 0;
  while (b.state.phase === 'player' && guard < PROGRESS_GUARD) {
    guard += 1;
    if (b.state.player.energy <= 0) {
      const res = b.endTurn();
      if (!res.ok) return { turns: b.state.turn, ok: false, reason: res.reason ?? 'endTurn 失败' };
      continue;
    }

    let played = false;
    for (let i = 0; i < b.state.hand.length; i += 1) {
      const card = b.state.hand[i];
      if (b.costOf(card) > b.state.player.energy) continue;
      if (card.target === 'enemy') {
        const zone = b.state.enemies.findIndex((enemy) => enemy.alive);
        if (zone < 0) break;
        const first = b.selectCard(i);
        if (!first.ok) continue;
        const armed = b.selectZone(zone);
        if (!armed.ok) {
          b.cancelSelection();
          continue;
        }
        const fired = b.selectZone(zone);
        if (!fired.ok) {
          b.cancelSelection();
          continue;
        }
        played = true;
      } else {
        const first = b.selectCard(i);
        if (!first.ok) continue;
        const fired = b.selectCard(i);
        if (!fired.ok) {
          b.cancelSelection();
          continue;
        }
        played = true;
      }
      break;
    }

    if (!played) {
      const res = b.endTurn();
      if (!res.ok) return { turns: b.state.turn, ok: false, reason: res.reason ?? 'endTurn 失败' };
    }
  }

  if (b.state.phase === 'player') {
    // 理论上不会到这里；如果到了，强制结束回合到 99 熔断，避免 harness 挂死。
    while (b.state.phase === 'player' && b.state.turn <= 99) b.endTurn();
    return { turns: b.state.turn, ok: false, reason: `自动出牌 ${PROGRESS_GUARD} 次仍未收尾` };
  }
  return { turns: b.state.turn, ok: true, reason: b.state.endReason ?? '' };
}

interface BattleResult {
  node: number;
  kind: string;
  enemies: string[];
  turns: number;
  result: 'victory' | 'defeat';
  reason: string;
  hpAfter: number;
  maxHp: number;
}

interface RunResult {
  seed: number;
  difficulty: number;
  branch: string;
  startState: string;
  result: 'victory' | 'defeat' | 'error';
  nodes: number;
  battles: number;
  battleDetails: BattleResult[];
  turns: number;
  hp: number;
  maxHp: number;
  coin: number;
  commits: number;
  expectedSaves: number;
  savePointsReached: number;
  conflicts: number;
  saveQueue: { enqueued: number; written: number; failed: number };
  settlementClear: number;
  settlementBoards: string[];
  elapsedMs: number;
  error?: string;
}

function settleClearCount(settlement: Array<{ boardId: string; result: { accepted: boolean } }>): number {
  return settlement.filter((item) => item.boardId === 'clear_time_d1' && item.result.accepted).length;
}

async function runOne(seed: number, difficulty: number): Promise<RunResult> {
  const started = Date.now();
  const runId = `t37-${String(seed).padStart(4, '0')}`;
  const platform = fakePlatform({ log: noop });
  const tier = difficultyTier(difficulty);
  const state = startStateForSeed(seed);
  const branch = branchForSeed(seed);
  const maxHp = scaledPlayerMaxHp(DEFAULT_PLAYER_MAX_HP, state.maxHpBonus ?? 0, tier);
  let hp = maxHp;
  let coin = START_COIN;
  let turns = 0;
  let normalWins = 0;
  let currentNode = 0;
  let result: 'victory' | 'defeat' = 'defeat';
  const route = buildRoute(branch, seed, difficulty);
  const routeStat = routeStats(route);
  const deck: CardDef[] = makeStarterDeck();
  const battles: BattleResult[] = [];
  const savePoints = new Set<number>(SAVE_NODES);
  const reachedSaves = new Set<number>();
  const queue = new SaveQueue({ cloud: platform.cloud, log: noop });
  const session = new RunSession({
    cloud: platform.cloud,
    queue,
    snapshot: {
      runId,
      difficulty,
      node: 0,
      hp,
      maxHp,
      turns,
      startedAt: started,
      seed,
      branch,
      coin,
      deck: deck.map(cardKey),
      startStateId: state.id,
      startStateName: state.name,
      startApplied: true,
      attackBonusPct: state.attackBonusPct,
      endTurnArmor: state.endTurnArmor,
      openingEnergyBonus: state.openingEnergyBonus,
    },
    log: noop,
  });

  const save = async (node: number): Promise<void> => {
    reachedSaves.add(node);
    await session.commitNode(node, { hp, turns, deck: deck.map(cardKey) }, { background: true });
  };

  await save(0);

  try {
    if (routeStat.total !== 13 || routeStat.battles !== 8 || routeStat.camps !== 3 || routeStat.shops !== 1 || routeStat.start !== 1) {
      throw new Error(`路线结构异常：${JSON.stringify(routeStat)}`);
    }

    for (const node of route.slice(1)) {
      currentNode = node.index;

      if (isBattleNode(node)) {
        if (node.enemies.length === 0) throw new Error(`战斗节点 ${node.index} 没有敌人`);
        const battle = new Battle({
          enemies: node.enemies,
          deck,
          playerHp: hp,
          playerMaxHp: maxHp,
          attackBonusPct: state.attackBonusPct,
          endTurnArmor: state.endTurnArmor,
          openingEnergyBonus: state.openingEnergyBonus,
          intentDamageScale: tier.intentDamageScale,
          seed: seed * 1009 + node.index * 37,
        });
        const played = playBattle(battle);
        const battleResult: 'victory' | 'defeat' = battle.state.phase === 'victory' ? 'victory' : 'defeat';
        battles.push({
          node: node.index,
          kind: node.kind,
          enemies: node.enemies.map((enemy) => enemy.id),
          turns: played.turns,
          result: battleResult,
          reason: battle.state.endReason ?? '',
          hpAfter: battle.state.player.hp,
          maxHp,
        });
        turns += played.turns;
        hp = battle.state.player.hp;

        if (!played.ok || battle.state.endReason === 'fuse') {
          throw new Error(`战斗节点 ${node.index} 未正常收尾：${played.reason || battle.state.endReason}`);
        }
        if (battleResult === 'defeat') {
          result = 'defeat';
          if (savePoints.has(node.index)) await save(node.index);
          break;
        }

        if (node.kind === 'elite') {
          coin += battleCoin('elite', normalWins);
        } else if (node.kind === 'battle') {
          coin += battleCoin('battle', normalWins);
          normalWins += 1;
        }
        // boss 不给金币
      } else if (node.kind === 'camp') {
        if (hp < maxHp * 0.6) {
          hp = Math.min(maxHp, hp + Math.round(maxHp * 0.2));
        } else {
          const index = deck.findIndex((card) => !card.upgraded);
          if (index >= 0) deck[index] = upgradeCard(deck[index]);
        }
      } else if (node.kind === 'shop') {
        const shop = new ShopState(seed + node.index * 17, undefined, difficulty);
        if (deck.length < MAX_DECK_SIZE) {
          const offer = shop.offers.find((item) => !item.sold && item.price <= coin);
          if (offer && shop.buy(shop.offers.indexOf(offer), coin, deck.length)) {
            coin -= offer.price;
            deck.push(makeCard(offer.spec as CardSpec));
          }
        }
      } else if (node.kind === 'start') {
        // route.slice(1) 不应包含 start；出现即结构异常
        throw new Error(`路线在 ${node.index} 再次出现 start 节点`);
      }

      if (savePoints.has(node.index)) await save(node.index);
      if (node.index === 12 && hp > 0) result = 'victory';
    }

    await session.flush();

    const settlement = await new SettlementService(platform.rank, noop).settle({
      run: {
        runId,
        difficulty,
        node: result === 'victory' ? 12 : currentNode,
        hp,
        maxHp,
        turns,
        startedAt: started,
      },
      cleared: result === 'victory',
      finishedAt: Date.now(),
    });

    const clearCount = settleClearCount(settlement);
    const expectedSaves = SAVE_NODES.filter((node) => node <= currentNode).length;
    const conflicts = session.conflictCount;
    const queueStats = queue.snapshot;
    const errorParts: string[] = [];
    const expectedClear = result === 'victory' && difficulty === 1 ? 1 : 0;
    if (clearCount !== expectedClear) errorParts.push(`clear_time_d1 通过数 ${clearCount} ≠ 期望 ${expectedClear}`);
    if (session.commitCount !== reachedSaves.size) errorParts.push(`commits ${session.commitCount} ≠ 存档节点 ${reachedSaves.size}`);
    if (conflicts !== 0) errorParts.push(`冲突 ${conflicts}`);
    if (queueStats.failed !== 0) errorParts.push(`存档队列失败 ${queueStats.failed}`);
    if (queueStats.enqueued !== queueStats.written) errorParts.push(`队列 enqueued=${queueStats.enqueued} written=${queueStats.written}`);
    if (result === 'victory' && battles.length !== 8) errorParts.push(`通关局战斗数 ${battles.length} ≠ 8`);

    return {
      seed,
      difficulty,
      branch,
      startState: state.id,
      result,
      nodes: currentNode,
      battles: battles.length,
      battleDetails: battles,
      turns,
      hp,
      maxHp,
      coin,
      commits: session.commitCount,
      expectedSaves,
      savePointsReached: reachedSaves.size,
      conflicts,
      saveQueue: queueStats,
      settlementClear: clearCount,
      settlementBoards: settlement.map((item) => item.boardId),
      elapsedMs: Date.now() - started,
      error: errorParts.length ? errorParts.join('；') : undefined,
    };
  } catch (e) {
    try {
      await session.flush();
    } catch {
      // 保留原始错误
    }
    return {
      seed,
      difficulty,
      branch,
      startState: state.id,
      result: 'error',
      nodes: currentNode,
      battles: battles.length,
      battleDetails: battles,
      turns,
      hp,
      maxHp,
      coin,
      commits: session.commitCount,
      expectedSaves: SAVE_NODES.filter((node) => node <= currentNode).length,
      savePointsReached: reachedSaves.size,
      conflicts: session.conflictCount,
      saveQueue: queue.snapshot,
      settlementClear: 0,
      settlementBoards: [],
      elapsedMs: Date.now() - started,
      error: e instanceof Error ? `${e.name}: ${e.message}` : String(e),
    };
  }
}

function csvEscape(value: unknown): string {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function writeOutputs(outDir: string, runs: RunResult[]): { csv: string; json: string } {
  fs.mkdirSync(outDir, { recursive: true });
  const csvFile = path.join(outDir, 't37-runs.csv');
  const jsonFile = path.join(outDir, 't37-summary.json');
  const header = [
    'seed', 'difficulty', 'branch', 'startState', 'result', 'nodes', 'battles', 'turns', 'hp', 'maxHp',
    'coin', 'commits', 'expectedSaves', 'savePointsReached', 'conflicts', 'enqueued', 'written', 'failed',
    'settlementClear', 'settlementBoards', 'elapsedMs', 'error',
  ];
  const lines = [header.join(',')];
  for (const run of runs) {
    lines.push([
      run.seed, run.difficulty, run.branch, run.startState, run.result, run.nodes, run.battles, run.turns,
      run.hp, run.maxHp, run.coin, run.commits, run.expectedSaves, run.savePointsReached, run.conflicts,
      run.saveQueue.enqueued, run.saveQueue.written, run.saveQueue.failed, run.settlementClear,
      run.settlementBoards.join('|'), run.elapsedMs, run.error ?? '',
    ].map(csvEscape).join(','));
  }
  fs.writeFileSync(csvFile, `${lines.join('\n')}\n`, 'utf8');
  const summary = summarize(runs);
  fs.writeFileSync(jsonFile, `${JSON.stringify({ summary, runs }, null, 2)}\n`, 'utf8');
  return { csv: csvFile, json: jsonFile };
}

function summarize(runs: RunResult[]) {
  const failed = runs.filter((run) => run.error || run.result === 'error' || (run.result === 'defeat' && run.saveQueue.failed > 0));
  const victory = runs.filter((run) => run.result === 'victory').length;
  const defeat = runs.filter((run) => run.result === 'defeat').length;
  const totalBattles = runs.reduce((acc, run) => acc + run.battles, 0);
  const totalMs = runs.reduce((acc, run) => acc + run.elapsedMs, 0);
  return {
    runs: runs.length,
    ok: failed.length === 0,
    failed: failed.length,
    victory,
    defeat,
    errors: runs.filter((run) => run.result === 'error').length,
    totalBattles,
    avgRunMs: runs.length ? Math.round(totalMs / runs.length) : 0,
    maxRunMs: runs.length ? Math.max(...runs.map((run) => run.elapsedMs)) : 0,
    avgBattles: runs.length ? Number((totalBattles / runs.length).toFixed(2)) : 0,
    conflictRuns: runs.filter((run) => run.conflicts > 0).length,
    saveFailedRuns: runs.filter((run) => run.saveQueue.failed > 0).length,
    clearMismatchRuns: runs.filter((run) => {
      if (run.result === 'victory') return run.settlementClear !== (run.difficulty === 1 ? 1 : 0);
      if (run.result === 'defeat') return run.settlementClear !== 0;
      return false;
    }).length,
    failures: failed.slice(0, 10).map((run) => ({ seed: run.seed, result: run.result, error: run.error })),
  };
}

async function main(): Promise<void> {
  const runs = Number(flag('runs', '200'));
  const difficulty = Number(flag('difficulty', '1'));
  const seedBase = Number(flag('seed-base', '1'));
  const configDir = path.resolve(flag('config-dir', path.join(__dirname, '..', '..', '..', 'assets', 'resources', 'config')));
  const outDir = path.resolve(flag('out-dir', path.join(__dirname, '..', '..', '..', 'reports', 't37')));
  const jsonOnly = hasFlag('json');

  if (!Number.isInteger(runs) || runs <= 0) throw new Error('--runs 必须是正整数');
  if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 6) throw new Error('--difficulty 必须在 1–6');
  if (!Number.isInteger(seedBase) || seedBase <= 0) throw new Error('--seed-base 必须是正整数');

  applyAllConfig(configDir);
  const results: RunResult[] = [];
  const started = Date.now();
  for (let i = 0; i < runs; i += 1) {
    const seed = seedBase + i;
    const result = await runOne(seed, difficulty);
    results.push(result);
    if (!jsonOnly) {
      console.log(`[T37] ${String(i + 1).padStart(String(runs).length, ' ')}/${runs} seed=${seed} ${result.result} nodes=${result.nodes} battles=${result.battles} turns=${result.turns} hp=${result.hp}/${result.maxHp} commits=${result.commits}${result.error ? ` ERROR=${result.error}` : ''}`);
    }
  }
  const summary = summarize(results);
  const outputs = writeOutputs(outDir, results);
  if (jsonOnly) {
    console.log(JSON.stringify({ summary, outputs }, null, 2));
  } else {
    console.log('');
    console.log(`[T37] ${summary.ok ? 'PASS' : 'FAIL'}  runs=${summary.runs} victory=${summary.victory} defeat=${summary.defeat} errors=${summary.errors} totalBattles=${summary.totalBattles} avg=${summary.avgRunMs}ms max=${summary.maxRunMs}ms`);
    console.log(`[T37] csv=${outputs.csv}`);
    console.log(`[T37] json=${outputs.json}`);
    if (summary.failures.length) {
      for (const failure of summary.failures) console.log(`  ✖ seed=${failure.seed} ${failure.result} ${failure.error}`);
    }
  }
  process.exit(summary.ok ? 0 : 1);
}

main().catch((e) => {
  console.error(`[T37] 未捕获异常：${e instanceof Error ? e.stack ?? e.message : String(e)}`);
  process.exit(2);
});


