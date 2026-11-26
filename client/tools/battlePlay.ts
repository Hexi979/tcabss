/**
 * T21 单场战斗的可玩命令行演示：脚本替玩家出牌，逐条打印战斗日志。
 * 用法：npm run play:battle [-- --seed 7]
 * 目的：没有 UI 时也能验证“一场能从开局打到胜负”，并输出可对表的日志。
 */
import { Battle } from '../assets/scripts/domain/battle/battle';
import { DEMO_ENEMIES, STARTER_DECK } from '../assets/scripts/domain/battle/cards';

const argv = process.argv.slice(2);
const seedArg = argv.indexOf('--seed');
const seed = seedArg >= 0 ? Number(argv[seedArg + 1]) || 1 : 7;

const b = new Battle({ enemies: DEMO_ENEMIES, deck: STARTER_DECK, seed });
console.log(`种子 ${seed}：${DEMO_ENEMIES.map((e) => `${e.name} ${e.maxHp}HP`).join(' / ')}`);

let guard = 0;
while (b.state.phase === 'player' && guard < 120) {
  guard += 1;
  let acted = false;
  for (let i = 0; i < b.state.hand.length; i += 1) {
    const card = b.state.hand[i];
    if (card.cost > b.state.player.energy) continue;
    if (card.target === 'enemy') {
      const zone = b.state.enemies.findIndex((e) => e.alive);
      if (zone < 0) break;
      b.selectCard(i);
      b.selectZone(zone);
      b.selectZone(zone);
    } else {
      b.selectCard(i);
      b.selectCard(i);
    }
    acted = true;
    break;
  }
  if (!acted || b.state.player.energy <= 0) b.endTurn();
}

for (const line of b.state.log) console.log(line);
console.log(`结果：${b.state.phase}（${b.state.endReason}），回合 ${b.state.turn}，玩家 ${b.state.player.hp}/${b.state.player.maxHp}`);
