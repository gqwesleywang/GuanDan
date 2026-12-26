/**
 * 108 张两副扑克编码、级牌权重、逢人配判定与可复现洗牌（零 DOM 依赖）。
 *
 * 编码：
 *   0..53 = 第一副；54..107 = 第二副
 *   副内 index = id % 54：
 *     0..51 -> suit = floor(index / 13) (0♠ 1♥ 2♣ 3♦), rank = (index % 13) + 2 (2..14)
 *     52    -> 小王 (suit = 4, rank = 15)
 *     53    -> 大王 (suit = 4, rank = 16)
 */

import type { CardId, LevelRank, Rank, Seat, Suit, Team } from './types.ts';

export const TOTAL_CARDS = 108;
export const HAND_SIZE = 27;
export const ALL_SEATS: readonly Seat[] = [0, 1, 2, 3];

export function cardRank(id: CardId): Rank {
  const idx = id % 54;
  if (idx === 52) return 15;
  if (idx === 53) return 16;
  return ((idx % 13) + 2) as Rank;
}

export function cardSuit(id: CardId): Suit {
  const idx = id % 54;
  if (idx >= 52) return 4;
  return Math.floor(idx / 13) as Suit;
}

export function isJoker(id: CardId): boolean {
  return cardRank(id) >= 15;
}

export function isBigJoker(id: CardId): boolean {
  return cardRank(id) === 16;
}

export function isSmallJoker(id: CardId): boolean {
  return cardRank(id) === 15;
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 1 || suit === 3;
}

/** 逢人配 = 本局红桃级牌（共两张） */
export function isWildcard(id: CardId, levelRank: LevelRank): boolean {
  return cardSuit(id) === 1 && cardRank(id) === levelRank;
}

/** 构造指定牌点与花色的 CardId（copy = 0 或 1），测试与构造用 */
export function makeCardId(rank: Rank, suit: Suit, copy: 0 | 1 = 0): CardId {
  const base = copy * 54;
  if (rank === 15) return base + 52;
  if (rank === 16) return base + 53;
  return base + suit * 13 + (rank - 2);
}

/**
 * 单牌/对子/三同张/三带二/炸弹的牌点大小：
 *   大王(17) > 小王(16) > 级牌(15) > A(14) > K(13) > ... > 2(2)
 */
export function rankPower(rank: Rank, levelRank: LevelRank): number {
  if (rank === 16) return 17;
  if (rank === 15) return 16;
  if (rank === levelRank) return 15;
  return rank;
}

export function cardPower(id: CardId, levelRank: LevelRank): number {
  return rankPower(cardRank(id), levelRank);
}

/** 顺子/连对/钢板中的自然序列点（1 视作 A）转换为 Rank */
export function seqValueToRank(val: number): Rank {
  return (val === 1 ? 14 : val) as Rank;
}

/** 手牌标准降序排序：大王 > 小王 > 红桃级牌 > 其他级牌 > A..2 > 花色(♠♥♣♦) > id */
export function compareCardsDesc(a: CardId, b: CardId, levelRank: LevelRank): number {
  const pa = cardPower(a, levelRank);
  const pb = cardPower(b, levelRank);
  if (pa !== pb) return pb - pa;
  const wa = isWildcard(a, levelRank) ? 1 : 0;
  const wb = isWildcard(b, levelRank) ? 1 : 0;
  if (wa !== wb) return wb - wa;
  const sa = cardSuit(a);
  const sb = cardSuit(b);
  if (sa !== sb) return sa - sb;
  return a - b;
}

export function sortHand(hand: readonly CardId[], levelRank: LevelRank): CardId[] {
  return [...hand].sort((a, b) => compareCardsDesc(a, b, levelRank));
}

export function teamOf(seat: Seat): Team {
  return (seat % 2) as Team;
}

export function partnerOf(seat: Seat): Seat {
  return ((seat + 2) % 4) as Seat;
}

/** 逆时针下一家（规则第八条：0南 -> 1东 -> 2北 -> 3西 -> 0南） */
export function nextSeat(seat: Seat): Seat {
  return ((seat + 1) % 4) as Seat;
}

/** 顺时针下一家（规则第十条双贡同点顺时针进贡） */
export function clockwiseSeat(seat: Seat): Seat {
  return ((seat + 3) % 4) as Seat;
}

/** 可复现伪随机数生成器（Mulberry32） */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDeck(): CardId[] {
  const deck = new Array<CardId>(TOTAL_CARDS);
  for (let i = 0; i < TOTAL_CARDS; i++) deck[i] = i;
  return deck;
}

export function shuffleDeck(seed: number): CardId[] {
  const deck = createDeck();
  const rnd = seededRng(seed);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = deck[i]!;
    deck[i] = deck[j]!;
    deck[j] = tmp;
  }
  return deck;
}

export function isValidCardId(id: unknown): id is CardId {
  return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < TOTAL_CARDS;
}
