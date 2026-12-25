/**
 * T23 卡牌效果执行器：把 CardEffect[] 翻译成状态变更。
 * 纯领域逻辑，不依赖引擎；战斗类回调（伤害/抽牌/弃牌）由 Battle 注入，便于单测直接验证。
 */
import type { CardDef, CardEffect, EnemyState, BattleState } from './types';

export interface EffectHooks {
  state: BattleState;
  /** 当前选中的敌人；AOE/自施法时为 null */
  target: EnemyState | null;
  /** 对单个敌人结算伤害（内部处理力量、重伤、护甲、多段、特性） */
  hit(enemy: EnemyState, base: number, hits: number, wound?: number): void;
  draw(n: number): void;
  discard(n: number): void;
  log(text: string): void;
}

/** 旧测试卡（只用 damage/block/statuses 字段）转成效果指令，保证 T21 用例继续成立 */
export function effectsOf(card: CardDef): CardEffect[] {
  if (card.effects && card.effects.length) return card.effects;
  const out: CardEffect[] = [];
  if (card.damage && card.damage > 0) out.push({ kind: 'damage', amount: card.damage, hits: card.hits ?? 1 });
  if (card.block && card.block > 0) out.push({ kind: 'block', amount: card.block });
  if (card.draw && card.draw > 0) out.push({ kind: 'draw', amount: card.draw });
  for (const st of card.statuses ?? []) {
    out.push({
      kind: 'status',
      status: st.kind,
      amount: st.amount,
      to: st.to === 'self' ? 'self' : 'target',
    });
  }
  return out;
}

function aliveEnemies(state: BattleState): EnemyState[] {
  return state.enemies.filter((e) => e.alive);
}

const STATUS_LABEL: Record<string, string> = {
  strength: '力量',
  vigor: '活力',
  thorns: '荆棘',
  wound: '创伤',
};

function statusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status;
}

function addStatusSelf(state: BattleState, status: string, amount: number, log: (t: string) => void): void {
  const p = state.player;
  if (status === 'strength') p.strength += amount;
  else if (status === 'vigor') p.vigor += amount;
  else if (status === 'thorns') p.thorns += amount;
  else if (status === 'wound') p.wound += amount;
  log(`自身${statusLabel(status)} +${amount}`);
}

function addStatusEnemy(enemy: EnemyState, status: string, amount: number, log: (t: string) => void): void {
  if (status === 'wound') enemy.wound += amount;
  else if (status === 'strength') enemy.strength += amount;
  log(`${enemy.def.name} ${statusLabel(status)} +${amount}`);
}

export function resolveEffects(effects: CardEffect[], hooks: EffectHooks): void {
  const { state, target, hit, draw, discard, log } = hooks;
  for (const e of effects) {
    switch (e.kind) {
      case 'damage': {
        const list = e.all ? aliveEnemies(state) : target && target.alive ? [target] : [];
        if (!list.length) {
          log(e.all ? '没有可攻击的敌人' : '目标已失效');
          break;
        }
        for (const enemy of list) hit(enemy, e.amount, e.hits ?? 1, e.wound);
        break;
      }
      case 'block': {
        state.player.armor += e.amount;
        log(`护甲 +${e.amount}（当前 ${state.player.armor}）`);
        break;
      }
      case 'draw':
        draw(e.amount);
        break;
      case 'discard':
        discard(e.amount);
        break;
      case 'status': {
        if (e.to === 'self') addStatusSelf(state, e.status, e.amount, log);
        else if (e.to === 'target' && target) addStatusEnemy(target, e.status, e.amount, log);
        else if (e.to === 'allEnemies') for (const enemy of aliveEnemies(state)) addStatusEnemy(enemy, e.status, e.amount, log);
        break;
      }
      case 'selfDamage': {
        const p = state.player;
        p.hp = Math.max(0, p.hp - e.amount);
        p.hpLossCount += 1;
        log(`自身失去 ${e.amount} 生命（剩 ${p.hp}/${p.maxHp}）`);
        if (p.bloodrage) {
          p.strength += 1;
          log(`狂血触发，力量 +1（当前 ${p.strength}）`);
        }
        break;
      }
      case 'pendingEnergy':
        state.player.pendingEnergy += e.amount;
        log(`下回合能量 +${e.amount} 已预约`);
        break;
      case 'firstCardDiscount':
        state.player.nextFirstCardDiscount += e.amount;
        log(`下回合首张牌费用 -${e.amount} 已预约`);
        break;
      case 'doubleNextAttack':
        state.player.doubleNextAttack = true;
        log('下一张攻击牌将结算两次');
        break;
      case 'guardPerTurn':
        state.player.guardPerTurn += e.block;
        state.player.guardSelfDamage += e.selfDamage;
        log(`每回合开始护甲 +${e.block}、生命 -${e.selfDamage} 已生效`);
        break;
      case 'damagePerTurn': {
        const amount = state.turn * e.factor;
        const list = e.all ? aliveEnemies(state) : target && target.alive ? [target] : [];
        for (const enemy of list) hit(enemy, amount, 1);
        log(`回合数 ${state.turn} × ${e.factor} = ${amount} 点伤害`);
        break;
      }
      case 'strengthIfEnemyAttacking': {
        const attacking = aliveEnemies(state).some((en) => {
          const step = en.def.intents[en.intentIndex % en.def.intents.length];
          return step && (step.kind === 'attack' || step.kind === 'combo');
        });
        if (attacking) {
          state.player.strength += e.amount;
          log(`敌方意图为攻击，力量 +${e.amount}（当前 ${state.player.strength}）`);
        } else {
          log('敌方当前意图不是攻击，借力未触发');
        }
        break;
      }
      case 'bloodrage':
        state.player.strength += state.player.hpLossCount;
        state.player.bloodrage = true;
        log(`狂血：本回合已失去 ${state.player.hpLossCount} 次生命，力量 +${state.player.hpLossCount} 并持续到回合结束`);
        break;
      case 'stunAll': {
        const list = aliveEnemies(state);
        for (const enemy of list) enemy.stun += e.amount;
        log(`全体敌人击晕 ${e.amount}`);
        break;
      }
      default:
        log('未知卡牌效果，已忽略');
    }
  }
}

/** 给 UI 用的短效果文案（多段/异常状态标签） */
export function effectTags(card: CardDef): string[] {
  const tags: string[] = [];
  for (const e of effectsOf(card)) {
    if (e.kind === 'damage') tags.push(e.all ? `全体 ${e.amount}${e.hits && e.hits > 1 ? `×${e.hits}` : ''}` : `伤害 ${e.amount}${e.hits && e.hits > 1 ? `×${e.hits}` : ''}`);
    if (e.kind === 'block') tags.push(`护甲 ${e.amount}`);
    if (e.kind === 'draw') tags.push(`抽 ${e.amount}`);
    if (e.kind === 'discard') tags.push(`弃 ${e.amount}`);
    if (e.kind === 'selfDamage') tags.push(`自损 ${e.amount}`);
    if (e.kind === 'status') {
      const label = statusLabel(e.status);
      tags.push(e.status === 'strength' ? `${label} +${e.amount}` : `${label} ${e.amount}`);
    }
    if (e.kind === 'guardPerTurn') tags.push(`每回合甲 ${e.block}/血 -${e.selfDamage}`);
    if (e.kind === 'damagePerTurn') tags.push(`回合×${e.factor}`);
    if (e.kind === 'doubleNextAttack') tags.push('双发');
    if (e.kind === 'pendingEnergy') tags.push(`下回合能量 +${e.amount}`);
    if (e.kind === 'firstCardDiscount') tags.push(`首牌 -${e.amount}`);
    if (e.kind === 'stunAll') tags.push(`全体击晕 ${e.amount}`);
    if (e.kind === 'strengthIfEnemyAttacking') tags.push(`敌攻时力量 +${e.amount}`);
    if (e.kind === 'bloodrage') tags.push('狂血');
  }
  return tags;
}
