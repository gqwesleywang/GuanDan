/**
 * 贡牌、还牌与抗贡规则（《竞技掼蛋竞赛规则（试行）》第十条，零 DOM 依赖）。
 */

import { cardPower, cardRank, isBigJoker, isWildcard } from '../cards.ts';
import type { CardId, LevelRank, Seat } from '../types.ts';

/**
 * 进贡合法牌集合：全手牌中牌点最大的一张牌（红心级牌/逢人配除外）。
 * 同最大牌点有多张时均合法，玩家可任选其一。
 */
export function eligibleTributeCards(hand: readonly CardId[], levelRank: LevelRank): CardId[] {
  const candidates = hand.filter((id) => !isWildcard(id, levelRank));
  const pool = candidates.length > 0 ? candidates : [...hand];
  let maxP = -1;
  for (const id of pool) {
    const p = cardPower(id, levelRank);
    if (p > maxP) maxP = p;
  }
  return pool.filter((id) => cardPower(id, levelRank) === maxP);
}

/**
 * 还牌合法牌集合：牌点不超过 10（且不为本局级牌，不含大小王）的任意牌；
 * 若全手牌均大于 10（或级牌/王），则必须还全手牌中牌点最小的牌。
 */
export function eligibleReturnCards(hand: readonly CardId[], levelRank: LevelRank): CardId[] {
  const tenOrLess = hand.filter((id) => {
    const r = cardRank(id);
    return r <= 10 && r !== levelRank;
  });
  if (tenOrLess.length > 0) return tenOrLess;

  let minP = Infinity;
  for (const id of hand) {
    const p = cardPower(id, levelRank);
    if (p < minP) minP = p;
  }
  return hand.filter((id) => cardPower(id, levelRank) === minP);
}

/**
 * 抗贡检测：
 * - 单贡：下游手握 2 张大王；
 * - 双贡：双下方两人合计手握 2 张大王（一人 2 张或每人各 1 张）。
 * 返回持有大王的抗贡座位列表；未触发抗贡返回空数组。
 */
export function findAntiTributeSeats(
  hands: readonly (readonly CardId[])[],
  donors: readonly Seat[],
): Seat[] {
  let totalBigJokers = 0;
  const holders: Seat[] = [];
  for (const seat of donors) {
    let cnt = 0;
    for (const id of hands[seat]!) {
      if (isBigJoker(id)) cnt++;
    }
    if (cnt > 0) {
      totalBigJokers += cnt;
      holders.push(seat);
    }
  }
  return totalBigJokers >= 2 ? holders : [];
}
