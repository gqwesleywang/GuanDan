/**
 * 无头引擎实测脚本（零 DOM）：四名 AI 完整打完一场「经典过 A」比赛并打印每副结果。
 */

import { configForMode, PLACE_LABEL, RANK_LABEL } from '../src/engine/config.ts';
import { createMatch, reduce, startNextRound, totalCardsInGame } from '../src/engine/game.ts';
import { aiAction } from '../src/engine/rules/ai.ts';
import type { GameState, Seat } from '../src/engine/types.ts';

function nextActor(g: GameState): Seat | null {
  if (g.phase === 'tribute' && g.tribute) return g.tribute.pendingTribute[0] ?? null;
  if (g.phase === 'returnTribute' && g.tribute) return g.tribute.pendingReturn[0] ?? null;
  if (g.phase === 'playing') return g.turn;
  return null;
}

const seed = Number(process.argv[2] ?? 20261225);
let { state } = createMatch(seed, configForMode('classicA'));
let totalMoves = 0;

console.log(`=== 满级掼蛋 · 无头完整对局推演 (seed=${seed}) ===`);

while (state.phase !== 'matchOver' && totalMoves < 20_000) {
  if (state.phase === 'roundOver' && state.roundSummary) {
    const s = state.roundSummary;
    const order = s.finishOrder.map((seat, i) => `座${seat}(${PLACE_LABEL[(i + 1) as 1 | 2 | 3 | 4]})`).join(' > ');
    console.log(
      `第 ${s.round} 副 [打${RANK_LABEL[state.levelRank]}]：${order} | ` +
        `队${s.winningTeam} ${s.isDoubleDown ? '双上' : '胜'} +${s.levelGain}级 -> ` +
        `比分 队0:${RANK_LABEL[s.nextLevels[0]]} vs 队1:${RANK_LABEL[s.nextLevels[1]]}`,
    );
    state = startNextRound(state, state.seed + 131).state;
    continue;
  }

  const actor = nextActor(state);
  if (actor === null) break;
  const act = aiAction(state, actor, 'hard');
  const res = reduce(state, act);
  state = res.state;
  totalMoves += 1;
  if (totalCardsInGame(state) !== 108) {
    throw new Error(`卡牌守恒破坏：当前 ${totalCardsInGame(state)} 张`);
  }
}

if (state.phase === 'matchOver' && state.roundSummary) {
  const s = state.roundSummary;
  console.log(
    `第 ${s.round} 副 [打${RANK_LABEL[state.levelRank]}]：队${state.matchWinner} ` +
      `${s.passedA ? '过 A 夺冠' : '获胜'}！共推演 ${totalMoves} 步，全程 108 张守恒 ✓`,
  );
} else {
  throw new Error('推演未正常结束');
}
