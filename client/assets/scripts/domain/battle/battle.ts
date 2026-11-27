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
import { createRng, IRng } from './rng';
import type {
  ActionResult,
  BattleState,
  CardDef,
  EnemyDef,
  EnemyState,
  IntentStep,
  PlayerState,
  Selection,
} from './types';

export interface BattleOptions {
  enemies: EnemyDef[];
  deck: CardDef[];
  playerHp?: number;
  /** 起始力量（起始状态「进攻」用） */
  startStrength?: number;
  /** 起始护甲（起始状态「续航」用，每场开始给一次） */
  startArmor?: number;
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

  constructor(opts: BattleOptions) {
    this.rng = opts.rng ?? createRng(opts.seed ?? 1);
    this.deckTemplate = opts.deck.map((c) => ({ ...c }));
    this.maxEnergy = opts.maxEnergy ?? 3;
    const hp = opts.playerHp ?? 80;
    this.state = {
      turn: 1,
      phase: 'player',
      player: {
        hp,
        maxHp: hp,
        armor: opts.startArmor ?? 0,
        energy: this.maxEnergy,
        strength: opts.startStrength ?? 0,
        wound: 0,
        vigor: 0,
        thorns: 0,
        stun: 0,
      },
      enemies: opts.enemies.map((def) => this.makeEnemy(def)),
      drawPile: this.rng.shuffle(this.deckTemplate),
      hand: [],
      played: [],
      selection: { mode: 'idle', handIndex: null, zone: null },
      log: [],
    };
    this.draw(HAND_SIZE);
    this.log(`战斗开始：${this.state.enemies.map((e) => `${e.def.name}(${e.hp})`).join(' / ')}`);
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
    if (player.energy < card.cost) {
      this.state.selection = { mode: 'idle', handIndex: null, zone: null };
      return this.reject(`能量不足（需要 ${card.cost}，剩 ${player.energy}）`);
    }

    let target: EnemyState | null = null;
    if (card.target === 'enemy') {
      target = zone === null ? null : this.state.enemies[zone] ?? null;
      if (!target || !target.alive) {
        this.state.selection = { mode: 'idle', handIndex: null, zone: null };
        return this.reject('目标已失效');
      }
    }

    player.energy -= card.cost;
    this.state.hand.splice(handIndex, 1);
    this.state.played.push(card);
    this.state.selection = { mode: 'idle', handIndex: null, zone: null };

    if (card.block) {
      player.armor += card.block;
      this.log(`「${card.name}」护甲 +${card.block}（当前 ${player.armor}）`);
    }

    if (target && card.damage) {
      this.hitEnemy(target, card);
    }

    for (const st of card.statuses ?? []) {
      if (st.to === 'self') {
        if (st.kind === 'strength') player.strength += st.amount;
        if (st.kind === 'vigor') player.vigor += st.amount;
        if (st.kind === 'thorns') player.thorns += st.amount;
        if (st.kind === 'wound') player.wound += st.amount;
        this.log(`「${card.name}」自身 ${st.kind} +${st.amount}`);
      } else if (target) {
        if (st.kind === 'wound') target.wound += st.amount;
        if (st.kind === 'strength') target.strength += st.amount;
        if (st.kind === 'thorns') target.strength += 0; // 敌人无反伤字段，忽略
        this.log(`「${card.name}」对 ${target.def.name} 施加 ${st.kind} ${st.amount}`);
      }
    }

    if (card.draw && card.draw > 0) this.draw(card.draw);

    this.checkVictory();
    return this.ok();
  }

  private hitEnemy(enemy: EnemyState, card: CardDef): void {
    const player = this.state.player;
    const enrage = !!(enemy.def.traits?.enrageBelowHp && enemy.hp < enemy.def.traits.enrageBelowHp);
    const res = applyDamage(enemy.hp, enemy.armor, {
      base: card.damage ?? 0,
      hits: card.hits ?? 1,
      strength: player.strength,
      targetWound: enemy.wound,
      enrage,
    });
    enemy.hp = res.hpLeft;
    enemy.armor = res.armorLeft;
    this.log(
      `「${card.name}」对 ${enemy.def.name} ${res.hits} 段 × ${res.perHit}：护甲抵 ${res.absorbed}，掉血 ${res.hpLost}（剩 ${enemy.hp}/${enemy.maxHp}，甲 ${enemy.armor}）`,
    );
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

  /** 结束回合：回收手牌与已出牌 → 敌人行动 → 开新回合 */
  endTurn(): ActionResult {
    if (this.state.phase !== 'player') return this.reject('当前不能结束回合');
    this.state.selection = { mode: 'idle', handIndex: null, zone: null };

    // 1. 回合末统一回收（手牌 + 已打出）
    this.state.drawPile.push(...this.state.hand, ...this.state.played);
    this.state.hand = [];
    this.state.played = [];
    this.log(`回合 ${this.state.turn} 结束，牌堆回收 ${this.state.drawPile.length} 张`);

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
    const energy = Math.max(0, this.maxEnergy - player.stun) + player.vigor;
    player.energy = energy;
    if (player.stun > 0) this.log(`眩晕 ${player.stun}：本回合能量 -${player.stun}`);
    if (player.vigor > 0) this.log(`活力 ${player.vigor}：本回合能量 +${player.vigor}`);
    player.stun = 0;
    player.vigor = 0;
    this.state.phase = 'player';
    this.draw(HAND_SIZE);
    this.log(`回合 ${this.state.turn} 开始：能量 ${player.energy}，手牌 ${this.state.hand.map((c) => c.name).join('、') || '空'}`);
    return this.ok();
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
    const name = enemy.def.name;

    if (step.kind === 'attack' || step.kind === 'combo') {
      const enrage = !!(enemy.def.traits?.enrageBelowHp && enemy.hp < enemy.def.traits.enrageBelowHp);
      const res = applyDamage(this.state.player.hp, this.state.player.armor, {
        base: step.damage ?? 0,
        hits: step.hits ?? 1,
        strength: enemy.strength,
        charge: enemy.charge,
        enrage,
        targetWound: this.state.player.wound,
      });
      this.state.player.hp = res.hpLeft;
      this.state.player.armor = res.armorLeft;
      if (enemy.charge > 0) enemy.charge = 0;
      this.log(
        `${name} ${step.kind === 'combo' ? '攻击' : '攻击'} ${res.hits} 段 × ${res.perHit}：护甲抵 ${res.absorbed}，掉血 ${res.hpLost}（剩 ${this.state.player.hp}/${this.state.player.maxHp}，甲 ${this.state.player.armor}）`,
      );
      if (this.state.player.thorns > 0) {
        const back = applyDamage(enemy.hp, enemy.armor, { base: this.state.player.thorns });
        enemy.hp = back.hpLeft;
        enemy.armor = back.armorLeft;
        if (enemy.hp <= 0) {
          enemy.alive = false;
          this.log(`${name} 被反伤击倒`);
        }
      }
    }

    if (step.kind === 'defend' || step.kind === 'combo') {
      const block = step.block ?? 0;
      enemy.armor += block;
      this.log(`${name} 获得护甲 ${block}（当前 ${enemy.armor}）`);
    }

    if (step.kind === 'stun') {
      this.state.player.stun += 1;
      this.log(`${name} 击晕：玩家下回合能量 -1`);
    }

    if (step.kind === 'charge') {
      enemy.charge += 1;
      this.log(`${name} 蓄力 ${enemy.charge} 层，下次攻击 ×2`);
    }

    enemy.intentIndex += 1;
    if (enemy.intentIndex % steps.length === 0) {
      const perCycle = enemy.def.traits?.strengthPerCycle;
      if (perCycle) {
        enemy.strength += perCycle;
        this.log(`${name} 完成一轮意图，力量 +${perCycle}（当前 ${enemy.strength}）`);
      }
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
