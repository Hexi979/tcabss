/**
 * T21 单场战斗循环（领域层，纯逻辑）：
 *   抽 5 张 → 两段式点按（选牌 → 选区高亮 → 再点确认）→ 结束回合 → 敌人按意图行动 → 判胜负。
 * 规则口径：
 *   - 每回合抽 5 张，手牌不设上限；回合结束手牌与本回合已打出的牌一起回抽卡堆。
 *   - 能量 3；护甲在玩家回合开始时清零（先扛完敌方回合再清）。
 *   - 伤害顺序固定：基础+力量 → ×重伤 → 扣护甲 → 扣血；多段伤害每段独立扣甲。
 *   - 意图是按回合索引的循环；击晕/蓄力是状态位，不写进伤害值。
 *   - 单场回合上限 99 只做防死循环熔断，超限判失败（架构文档 6.2）。
 */
import { applyDamage } from './damage';
import { effectsOf, resolveEffects } from './effects';
import { createRng, IRng } from './rng';
import type {
  ActionResult,
  BattleState,
  CardDef,
  EnemyDef,
  EnemyState,
  IntentAction,
  IntentStep,
  PlayerState,
  Selection,
} from './types';

export interface BattleOptions {
  enemies: EnemyDef[];
  deck: CardDef[];
  playerHp?: number;
  /** 玩家最大血量；不传则与 playerHp 相同（保证残血进战斗时血条上限不缩水） */
  playerMaxHp?: number;
  /** 起始力量（兼容旧起始状态） */
  startStrength?: number;
  /** 起始护甲（每场开始给一次） */
  startArmor?: number;
  /** 起始状态「锋芒」：攻击牌伤害 +15%，0.15 表示 15% */
  attackBonusPct?: number;
  /** 起始状态「坚韧」：每回合结束获得护甲 +2 */
  endTurnArmor?: number;
  /** 起始状态「筹备」：每场战斗首回合能量 +1 */
  openingEnergyBonus?: number;
  /** T44 起始状态「先锋」：每场战斗第 1 回合攻击牌伤害加成 */
  firstTurnAttackBonusPct?: number;
  /** T44 起始状态「敏锐」：每回合抽牌数（缺省 5） */
  drawPerTurn?: number;
  /** T44 起始状态「调息」：每回合结束回血 */
  endTurnHeal?: number;
  /** T44 起始状态「清心」：每回合首张牌费用减免 */
  firstCardDiscountPerTurn?: number;
  /** T29 难度：敌人意图攻击伤害系数，只作用于 attack 意图，不影响护甲/重伤/蓄力 */
  intentDamageScale?: number;
  maxEnergy?: number;
  seed?: number;
  rng?: IRng;
}

const HAND_SIZE = 5;
const FUSE_TURNS = 99;

export class Battle {
  readonly state: BattleState;
  private readonly rng: IRng;
  private readonly deckTemplate: CardDef[];
  private readonly maxEnergy: number;
  private readonly attackBonusPct: number;
  private readonly endTurnArmor: number;
  private readonly openingEnergyBonus: number;
  private readonly intentDamageScale: number;
  /** T44 先锋：首回合攻击加成 */
  private readonly firstTurnAttackBonusPct: number;
  /** T44 敏锐：每回合抽牌数 */
  private readonly drawPerTurn: number;
  /** T44 调息：回合末回血 */
  private readonly endTurnHeal: number;
  /** T44 清心：每回合首张牌减免 */
  private readonly firstCardDiscountPerTurn: number;

  constructor(opts: BattleOptions) {
    this.rng = opts.rng ?? createRng(opts.seed ?? 1);
    this.deckTemplate = opts.deck.map((c) => ({ ...c }));
    this.maxEnergy = opts.maxEnergy ?? 3;
    this.attackBonusPct = opts.attackBonusPct ?? 0;
    this.endTurnArmor = opts.endTurnArmor ?? 0;
    this.openingEnergyBonus = opts.openingEnergyBonus ?? 0;
    this.intentDamageScale = opts.intentDamageScale ?? 1;
    this.firstTurnAttackBonusPct = opts.firstTurnAttackBonusPct ?? 0;
    this.drawPerTurn = opts.drawPerTurn ?? HAND_SIZE;
    this.endTurnHeal = opts.endTurnHeal ?? 0;
    this.firstCardDiscountPerTurn = opts.firstCardDiscountPerTurn ?? 0;
    const hp = opts.playerHp ?? 80;
    const maxHp = opts.playerMaxHp ?? hp;
    this.state = {
      turn: 1,
      phase: 'player',
      player: {
        hp,
        maxHp,
        armor: opts.startArmor ?? 0,
        energy: this.maxEnergy + this.openingEnergyBonus,
        strength: opts.startStrength ?? 0,
        wound: 0,
        vigor: 0,
        thorns: 0,
        stun: 0,
        guardPerTurn: 0,
        guardSelfDamage: 0,
        pendingEnergy: 0,
        nextFirstCardDiscount: 0,
        firstCardDiscount: this.firstCardDiscountPerTurn,
        doubleNextAttack: false,
        hpLossCount: 0,
        bloodrage: false,
      },
      enemies: opts.enemies.map((def) => this.makeEnemy(def)),
      drawPile: this.rng.shuffle(this.deckTemplate),
      hand: [],
      played: [],
      selection: { mode: 'idle', handIndex: null, zone: null },
      log: [],
    };
    this.draw(this.drawPerTurn);
    this.log(`战斗开始：${this.state.enemies.map((e) => `${e.def.name}(${e.hp})`).join(' / ')}`);
    if (this.openingEnergyBonus > 0) {
      this.log(`筹备：首回合能量 +${this.openingEnergyBonus}（当前 ${this.state.player.energy}）`);
    }
    if (this.attackBonusPct > 0) this.log(`锋芒：攻击牌伤害 +${Math.round(this.attackBonusPct * 100)}%`);
    if (this.endTurnArmor > 0) this.log(`坚韧：每回合结束护甲 +${this.endTurnArmor}`);
    if (this.firstTurnAttackBonusPct > 0) this.log(`先锋：首回合攻击牌伤害 +${Math.round(this.firstTurnAttackBonusPct * 100)}%`);
    if (this.drawPerTurn !== HAND_SIZE) this.log(`敏锐：每回合抽 ${this.drawPerTurn} 张`);
    if (this.endTurnHeal > 0) this.log(`调息：每回合结束回血 ${this.endTurnHeal}`);
    if (this.firstCardDiscountPerTurn > 0) this.log(`清心：每回合首张牌费用 -${this.firstCardDiscountPerTurn}`);
    if (this.intentDamageScale !== 1) this.log(`难度：敌人意图伤害 ×${this.intentDamageScale.toFixed(2)}`);
  }

  get enemies(): EnemyState[] {
    return this.state.enemies;
  }

  private makeEnemy(def: EnemyDef): EnemyState {
    return {
      def,
      hp: def.maxHp,
      maxHp: def.maxHp,
      armor: def.armor ?? 0,
      strength: 0,
      wound: 0,
      stun: 0,
      charge: 0,
      intentIndex: 0,
      alive: true,
    };
  }

  /** 当前选中的牌（没有则为 null） */
  get selectedCard(): CardDef | null {
    const i = this.state.selection.handIndex;
    return i === null ? null : this.state.hand[i] ?? null;
  }

  /** 实际费用：下回合首张牌减免只对第一张生效 */
  costOf(card: CardDef): number {
    const discount = this.state.player.firstCardDiscount;
    return Math.max(0, card.cost - discount);
  }

  /** 第一段：点按手牌 */
  selectCard(index: number): ActionResult {
    if (this.state.phase !== 'player') return this.reject('战斗已结束');
    const card = this.state.hand[index];
    if (!card) return this.reject('没有这张牌');

    const sel = this.state.selection;
    if (sel.mode === 'card' && sel.handIndex === index) {
      // 同一张牌再点一次：无目标牌（技能）直接释放；攻击牌提示选区
      if (card.target === 'self') return this.play(card, index, null);
      return this.reject('攻击牌需要再点一个锁定区');
    }

    this.state.selection = { mode: 'card', handIndex: index, zone: null };
    this.log(`选中「${card.name}」${card.target === 'enemy' ? '，请点锁定区' : '，再点一次释放'}`);
    return this.ok();
  }

  /** 第二段：点按中部锁定区（再次点同一区即确认） */
  selectZone(zone: number): ActionResult {
    if (this.state.phase !== 'player') return this.reject('战斗已结束');
    if (zone < 0 || zone > 2) return this.reject('锁定区不存在');
    const card = this.selectedCard;
    if (!card) return this.reject('先点一张手牌');
    if (card.target === 'self') return this.reject('这张牌不需要选择敌人');

    const enemy = this.state.enemies[zone];
    if (!enemy || !enemy.alive) return this.reject('该锁定区没有敌人');

    const sel = this.state.selection;
    if (sel.mode === 'armed' && sel.zone === zone) return this.play(card, sel.handIndex as number, zone);

    this.state.selection = { mode: 'armed', handIndex: sel.handIndex, zone };
    this.log(`锁定区 ${zone + 1} 高亮（${enemy.def.name}），再点一次释放「${card.name}」`);
    return this.ok();
  }

  cancelSelection(): ActionResult {
    if (this.state.selection.mode === 'idle') return this.ok();
    this.state.selection = { mode: 'idle', handIndex: null, zone: null };
    this.log('已取消选择');
    return this.ok();
  }

  private play(card: CardDef, handIndex: number, zone: number | null): ActionResult {
    const player = this.state.player;
    const cost = this.costOf(card);
    if (player.energy < cost) {
      this.state.selection = { mode: 'idle', handIndex: null, zone: null };
      return this.reject(`能量不足（需要 ${cost}，剩 ${player.energy}）`);
    }

    let target: EnemyState | null = null;
    if (card.target === 'enemy') {
      target = zone === null ? null : this.state.enemies[zone] ?? null;
      if (!target || !target.alive) {
        this.state.selection = { mode: 'idle', handIndex: null, zone: null };
        return this.reject('目标已失效');
      }
    }

    player.energy -= cost;
    player.firstCardDiscount = 0; // 首张牌减免只生效一次
    this.state.hand.splice(handIndex, 1);
    this.state.played.push(card);
    this.state.selection = { mode: 'idle', handIndex: null, zone: null };

    const hooks = {
      state: this.state,
      target,
      hit: (enemy: EnemyState, base: number, hits: number, wound?: number) => {
        // T44 先锋：第 1 回合叠加首回合加成；与锋芒同用「×系数后取整、多段逐段」口径
        const pct = this.attackBonusPct + (this.state.turn === 1 ? this.firstTurnAttackBonusPct : 0);
        const scaled = card.type === 'attack' && pct > 0
          ? Math.round(base * (1 + pct))
          : base;
        return this.hitEnemy(enemy, scaled, hits, wound, card.name);
      },
      draw: (n: number) => this.draw(n),
      discard: (n: number) => this.discard(n),
      log: (text: string) => this.log(`「${card.name}」${text}`),
    };
    const run = () => resolveEffects(effectsOf(card), hooks);
    const doubled = card.type === 'attack' && player.doubleNextAttack;
    if (doubled) player.doubleNextAttack = false;
    run();
    if (doubled) {
      this.log(`双刃触发，「${card.name}」结算第二次`);
      run();
    }

    if (player.hp <= 0) {
      player.hp = 0;
      this.state.phase = 'defeat';
      this.state.endReason = 'hp';
      this.log('自身效果导致血量归零，战斗失败');
      return this.ok();
    }
    this.checkVictory();
    return this.ok();
  }

  private hitEnemy(enemy: EnemyState, base: number, hits = 1, wound = 0, source = '攻击'): void {
    const player = this.state.player;
    const enrage = !!(enemy.def.traits?.enrageBelowHp && enemy.hp < enemy.def.traits.enrageBelowHp);
    const res = applyDamage(enemy.hp, enemy.armor, {
      base,
      hits,
      strength: player.strength,
      targetWound: enemy.wound,
      enrage,
    });
    enemy.hp = res.hpLeft;
    enemy.armor = res.armorLeft;
    this.log(
      `「${source}」对 ${enemy.def.name} ${res.hits} 段 × ${res.perHit}：护甲抵 ${res.absorbed}，掉血 ${res.hpLost}（剩 ${enemy.hp}/${enemy.maxHp}，甲 ${enemy.armor}）`,
    );
    if (wound > 0) {
      enemy.wound += wound;
      this.log(`${enemy.def.name} 重伤 +${wound}（当前 ${enemy.wound}）`);
    }
    const onHit = enemy.def.traits?.strengthOnHit;
    if (onHit) {
      enemy.strength += onHit;
      this.log(`${enemy.def.name} 受到攻击，力量 +${onHit}（当前 ${enemy.strength}）`);
    }
    if (enemy.hp <= 0) {
      enemy.alive = false;
      enemy.hp = 0;
      this.log(`${enemy.def.name} 倒下`);
    }
  }

  /** 随机弃牌（拆解）；只从当前手牌弃 */
  private discard(n: number): void {
    for (let i = 0; i < n; i += 1) {
      if (!this.state.hand.length) {
        this.log(`没有手牌可弃（已弃 ${i} 张）`);
        return;
      }
      const idx = this.rng.int(this.state.hand.length);
      const card = this.state.hand.splice(idx, 1)[0];
      this.state.played.push(card);
      this.log(`弃掉「${card.name}」`);
    }
  }

  /** 结束回合：回收手牌与已出牌 → 敌人行动 → 开新回合 */
  endTurn(): ActionResult {
    if (this.state.phase !== 'player') return this.reject('当前不能结束回合');
    this.state.selection = { mode: 'idle', handIndex: null, zone: null };

    // 1. 回合末统一回收（手牌 + 已打出）
    this.state.drawPile.push(...this.state.hand, ...this.state.played);
    this.state.hand = [];
    this.state.played = [];
    this.log(`回合 ${this.state.turn} 结束，牌堆回收 ${this.state.drawPile.length} 张`);

    // T26 坚韧：回合结束先获得护甲，再进敌方阶段
    if (this.endTurnArmor > 0) {
      this.state.player.armor += this.endTurnArmor;
      this.log(`坚韧：回合结束护甲 +${this.endTurnArmor}（当前 ${this.state.player.armor}）`);
    }

    // T44 调息：与坚韧同一时点结算，回血不超过最大血量
    if (this.endTurnHeal > 0) {
      const p = this.state.player;
      const heal = Math.min(this.endTurnHeal, Math.max(0, p.maxHp - p.hp));
      if (heal > 0) {
        p.hp += heal;
        this.log(`调息：回合结束回血 +${heal}（当前 ${p.hp}/${p.maxHp}）`);
      }
    }

    // 2. 敌人按意图行动
    this.state.phase = 'enemy';
    // 敌人护甲只保护到玩家回合结束，进入敌人阶段先清零（否则防御意图会无限叠加）
    for (const enemy of this.state.enemies) {
      if (enemy.alive && enemy.armor > 0) {
        this.log(`${enemy.def.name} 护甲清零（原 ${enemy.armor}）`);
        enemy.armor = 0;
      }
    }
    for (const enemy of this.state.enemies) {
      if (!enemy.alive) continue;
      this.enemyAct(enemy);
      if (this.state.player.hp <= 0) {
        this.state.player.hp = 0;
        this.state.phase = 'defeat';
        this.state.endReason = 'hp';
        this.log('玩家血量归零，战斗失败');
        return this.ok();
      }
    }
    if (this.checkVictory()) return this.ok();

    // 3. 新回合
    this.state.turn += 1;
    if (this.state.turn > FUSE_TURNS) {
      this.state.phase = 'defeat';
      this.state.endReason = 'fuse';
      this.log(`回合数超过 ${FUSE_TURNS}，熔断判失败`);
      return this.ok();
    }
    const player = this.state.player;
    player.armor = 0;
    // T23：上回合预约的增益与新回合开始效果
    player.hpLossCount = 0;
    player.bloodrage = false;
    if (player.guardPerTurn > 0) {
      player.armor += player.guardPerTurn;
      this.log(`血盾生效：护甲 +${player.guardPerTurn}（当前 ${player.armor}）`);
    }
    if (player.guardSelfDamage > 0) {
      player.hp = Math.max(0, player.hp - player.guardSelfDamage);
      this.registerPlayerHpLoss(1);
      this.log(`血盾反噬：失去 ${player.guardSelfDamage} 生命（剩 ${player.hp}/${player.maxHp}）`);
      if (player.hp <= 0) {
        this.state.phase = 'defeat';
        this.state.endReason = 'hp';
        this.log('血盾反噬导致血量归零，战斗失败');
        return this.ok();
      }
    }
    const energy = Math.max(0, this.maxEnergy - player.stun) + player.vigor + player.pendingEnergy;
    player.energy = energy;
    if (player.stun > 0) this.log(`眩晕 ${player.stun}：本回合能量 -${player.stun}`);
    if (player.vigor > 0) this.log(`活力 ${player.vigor}：本回合能量 +${player.vigor}`);
    if (player.pendingEnergy > 0) this.log(`借还：本回合能量 +${player.pendingEnergy}`);
    player.stun = 0;
    player.vigor = 0;
    player.pendingEnergy = 0;
    const fromCardEffect = player.nextFirstCardDiscount;
    player.firstCardDiscount = player.nextFirstCardDiscount;
    player.nextFirstCardDiscount = 0;
    // T44 清心：每回合首张牌减免（与「稳住」叠加时取较大值）
    if (this.firstCardDiscountPerTurn > 0) {
      player.firstCardDiscount = Math.max(player.firstCardDiscount, this.firstCardDiscountPerTurn);
    }
    if (player.firstCardDiscount > 0) {
      this.log(fromCardEffect > 0
        ? `稳住：本回合首张牌费用 -${player.firstCardDiscount}`
        : `清心：本回合首张牌费用 -${player.firstCardDiscount}`);
    }
    this.state.phase = 'player';
    this.draw(this.drawPerTurn);
    this.log(`回合 ${this.state.turn} 开始：能量 ${player.energy}，手牌 ${this.state.hand.map((c) => c.name).join('、') || '空'}`);
    return this.ok();
  }

  private registerPlayerHpLoss(times = 1): void {
    const p = this.state.player;
    p.hpLossCount += times;
    if (p.bloodrage) {
      p.strength += times;
      this.log(`狂血触发：力量 +${times}（当前 ${p.strength}）`);
    }
  }

  private enemyAct(enemy: EnemyState): void {
    if (enemy.stun > 0) {
      enemy.stun -= 1;
      this.log(`${enemy.def.name} 被击晕，跳过行动`);
      return;
    }
    const steps = enemy.def.intents;
    const step: IntentStep | undefined = steps[enemy.intentIndex % steps.length];
    if (!step) return;
    const actions = this.actionsOf(step);
    for (const action of actions) {
      this.enemyAction(enemy, action);
      if (this.state.player.hp <= 0) return;
    }

    enemy.intentIndex += 1;
    if (enemy.intentIndex % steps.length === 0) {
      const perCycle = enemy.def.traits?.strengthPerCycle;
      if (perCycle) {
        enemy.strength += perCycle;
        this.log(`${enemy.def.name} 完成一轮意图，力量 +${perCycle}（当前 ${enemy.strength}）`);
      }
    }
  }

  /** 把意图步骤展开成动作：combo = 攻击 + 防御，extra 按顺序追加 */
  private actionsOf(step: IntentStep): IntentAction[] {
    const actions: IntentAction[] = [];
    if (step.kind === 'attack') actions.push({ kind: 'attack', damage: step.damage, hits: step.hits });
    else if (step.kind === 'combo') {
      actions.push({ kind: 'attack', damage: step.damage, hits: step.hits });
      if (step.block && step.block > 0) actions.push({ kind: 'defend', block: step.block });
    } else if (step.kind === 'defend') actions.push({ kind: 'defend', block: step.block });
    else if (step.kind === 'stun') actions.push({ kind: 'stun' });
    else if (step.kind === 'charge') actions.push({ kind: 'charge' });
    else if (step.kind === 'wound') actions.push({ kind: 'wound' });
    for (const extra of step.extra ?? []) actions.push({ ...extra });
    return actions;
  }

  private enemyAction(enemy: EnemyState, action: IntentAction): void {
    const name = enemy.def.name;
    const player = this.state.player;
    if (action.kind === 'attack') {
      const enrage = !!(enemy.def.traits?.enrageBelowHp && enemy.hp < enemy.def.traits.enrageBelowHp);
      const baseDamage = Math.round((action.damage ?? 0) * this.intentDamageScale);
      const res = applyDamage(player.hp, player.armor, {
        base: baseDamage,
        hits: action.hits ?? 1,
        strength: enemy.strength,
        charge: enemy.charge,
        enrage,
        targetWound: player.wound,
      });
      player.hp = res.hpLeft;
      player.armor = res.armorLeft;
      if (res.hpLost > 0) this.registerPlayerHpLoss(1);
      if (enemy.charge > 0) enemy.charge = 0;
      this.log(
        `${name} 攻击 ${res.hits} 段 × ${res.perHit}：护甲抵 ${res.absorbed}，掉血 ${res.hpLost}（剩 ${player.hp}/${player.maxHp}，甲 ${player.armor}）`,
      );
      if (player.thorns > 0) {
        const back = applyDamage(enemy.hp, enemy.armor, { base: player.thorns });
        enemy.hp = back.hpLeft;
        enemy.armor = back.armorLeft;
        if (enemy.hp <= 0) {
          enemy.alive = false;
          this.log(`${name} 被反伤击倒`);
        }
      }
      const woundTrait = enemy.def.traits?.woundOnHitBelowHalf;
      if (woundTrait && enemy.alive && enemy.hp < enemy.maxHp * 0.5) {
        player.wound += woundTrait;
        this.log(`${name} 生命低于 50%，攻击命中附加重伤 ${woundTrait}（玩家重伤 ${player.wound}）`);
      }
      return;
    }
    if (action.kind === 'defend') {
      const block = action.block ?? 0;
      if (block <= 0) return;
      enemy.armor += block;
      this.log(`${name} 获得护甲 ${block}（当前 ${enemy.armor}）`);
      return;
    }
    if (action.kind === 'stun') {
      player.stun += 1;
      this.log(`${name} 击晕：玩家下回合能量 -1`);
      const selfStun = enemy.def.traits?.selfStunOnStun;
      if (selfStun) {
        enemy.stun += selfStun;
        this.log(`${name} 击晕自身 ${selfStun} 层`);
      }
      return;
    }
    if (action.kind === 'charge') {
      enemy.charge += 1;
      this.log(`${name} 蓄力 ${enemy.charge} 层，下次攻击 ×2`);
      return;
    }
    if (action.kind === 'wound') {
      player.wound += 1;
      this.log(`${name} 施加重伤：玩家重伤 +1（当前 ${player.wound}）`);
    }
  }

  private draw(n: number): void {
    for (let i = 0; i < n; i += 1) {
      if (this.state.drawPile.length === 0) return;
      const card = this.state.drawPile.shift() as CardDef;
      this.state.hand.push(card);
    }
  }

  private checkVictory(): boolean {
    if (this.state.phase !== 'player' && this.state.phase !== 'enemy') return this.state.phase === 'victory';
    if (this.state.enemies.every((e) => !e.alive)) {
      this.state.phase = 'victory';
      this.state.endReason = 'victory';
      this.log('全部敌人倒下，战斗胜利');
      return true;
    }
    return false;
  }

  private ok(): ActionResult {
    return { ok: true, state: this.state };
  }

  private reject(reason: string): ActionResult {
    return { ok: false, reason, state: this.state };
  }

  private log(text: string): void {
    this.state.log.push(text);
    if (this.state.log.length > 200) this.state.log.shift();
  }

  /** 当前敌人意图文案（供 UI / 测试） */
  intentOf(enemy: EnemyState): IntentStep {
    return enemy.def.intents[enemy.intentIndex % enemy.def.intents.length];
  }
}
