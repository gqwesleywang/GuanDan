/**
 * 竞技掼蛋全部 10 种牌型解析、逢人配百搭推演、大小比较与候选压牌生成（零 DOM 依赖）。
 *
 * 严格遵循《竞技掼蛋竞赛规则（试行）》第三条、第四条、第五条、第八条：
 * - 四大天王 > 6~10张炸弹 > 同花顺 > 5张炸弹 > 4张炸弹 > 7种常规牌型
 * - 逢人配（红桃级牌）可替代大小王以外任意牌，单出仅代表级牌本身
 * - 级牌在顺子/三连对/钢板中仅按自然牌点使用；A 可作 1（A2345）或 14（10JQKA）
 */

import {
  cardRank,
  cardSuit,
  isBigJoker,
  isJoker,
  isSmallJoker,
  isWildcard,
  rankPower,
  seqValueToRank,
} from '../cards.ts';
import type { CardId, Combo, ComboType, LevelRank, Rank, Suit, WildBinding } from '../types.ts';

function bombTierForCount(count: number): number {
  if (count === 4) return 1;
  if (count === 5) return 2;
  if (count >= 6 && count <= 10) return count - 2; // 6->4, 7->5, 8->6, 9->7, 10->8
  return 0;
}

/** 比较两手牌：challenger 是否严格压制 target */
export function beats(challenger: Combo, target: Combo): boolean {
  if (challenger.bombTier > 0 || target.bombTier > 0) {
    if (challenger.bombTier !== target.bombTier) {
      return challenger.bombTier > target.bombTier;
    }
    return challenger.mainPower > target.mainPower;
  }
  return challenger.type === target.type && challenger.mainPower > target.mainPower;
}

/**
 * 解析一组手牌所有合法牌型（含 0/1/2 张逢人配百搭）。
 * 返回列表按强度降序排列（同牌型+同 mainPower 去重）。
 */
export function analyzeCombos(cards: readonly CardId[], levelRank: LevelRank): Combo[] {
  const n = cards.length;
  if (n === 0 || n > 10) return [];

  // 去重校验
  if (n > 1) {
    const seen = new Set<CardId>(cards);
    if (seen.size !== n) return [];
  }

  const wilds: CardId[] = [];
  const naturals: CardId[] = [];
  let hasJoker = false;

  for (const id of cards) {
    if (isWildcard(id, levelRank)) {
      wilds.push(id);
    } else {
      naturals.push(id);
      if (isJoker(id)) hasJoker = true;
    }
  }

  const results: Combo[] = [];
  const pushUnique = (c: Combo): void => {
    if (!results.some((r) => r.type === c.type && r.mainPower === c.mainPower && r.bombTier === c.bombTier)) {
      results.push(c);
    }
  };

  // 1. 单张
  if (n === 1) {
    const id = cards[0]!;
    pushUnique({
      type: 'single',
      cards: [id],
      mainPower: rankPower(cardRank(id), levelRank),
      bombTier: 0,
      length: 1,
      wildBindings: [],
      displayOrder: [id],
    });
    return results;
  }

  // 2. 对子
  if (n === 2) {
    if (wilds.length === 0) {
      const r0 = cardRank(naturals[0]!);
      if (r0 === cardRank(naturals[1]!)) {
        pushUnique({
          type: 'pair',
          cards: [...cards],
          mainPower: rankPower(r0, levelRank),
          bombTier: 0,
          length: 2,
          wildBindings: [],
          displayOrder: [...cards],
        });
      }
    } else if (wilds.length === 1 && !hasJoker) {
      const nat = naturals[0]!;
      const r = cardRank(nat);
      const s = cardSuit(nat);
      pushUnique({
        type: 'pair',
        cards: [...cards],
        mainPower: rankPower(r, levelRank),
        bombTier: 0,
        length: 2,
        wildBindings: [{ cardId: wilds[0]!, asRank: r, asSuit: s }],
        displayOrder: [nat, wilds[0]!],
      });
    } else if (wilds.length === 2) {
      pushUnique({
        type: 'pair',
        cards: [...cards],
        mainPower: rankPower(levelRank, levelRank),
        bombTier: 0,
        length: 2,
        wildBindings: [],
        displayOrder: [...wilds],
      });
    }
    return results;
  }

  // 3. 三同张
  if (n === 3) {
    if (!hasJoker && naturals.length > 0) {
      const r0 = cardRank(naturals[0]!);
      if (naturals.every((id) => cardRank(id) === r0)) {
        const wildBindings: WildBinding[] = wilds.map((w) => ({
          cardId: w,
          asRank: r0,
          asSuit: 1,
        }));
        pushUnique({
          type: 'triple',
          cards: [...cards],
          mainPower: rankPower(r0, levelRank),
          bombTier: 0,
          length: 3,
          wildBindings,
          displayOrder: [...naturals, ...wilds],
        });
      }
    }
    return results;
  }

  // 4. 四大天王（2小王 + 2大王）
  if (n === 4 && wilds.length === 0 && hasJoker) {
    let sj = 0;
    let bj = 0;
    for (const id of naturals) {
      if (isSmallJoker(id)) sj++;
      else if (isBigJoker(id)) bj++;
    }
    if (sj === 2 && bj === 2) {
      const ordered = [...naturals].sort((a, b) => cardRank(b) - cardRank(a));
      pushUnique({
        type: 'kingBomb',
        cards: [...cards],
        mainPower: 99,
        bombTier: 9,
        length: 4,
        wildBindings: [],
        displayOrder: ordered,
      });
      return results;
    }
  }

  // 5. 普通炸弹（4..10张同点，不含大小王）
  if (n >= 4 && n <= 10 && !hasJoker && naturals.length > 0) {
    const r0 = cardRank(naturals[0]!);
    if (naturals.every((id) => cardRank(id) === r0)) {
      const wildBindings: WildBinding[] = wilds.map((w) => ({
        cardId: w,
        asRank: r0,
        asSuit: 1,
      }));
      pushUnique({
        type: 'bomb',
        cards: [...cards],
        mainPower: rankPower(r0, levelRank),
        bombTier: bombTierForCount(n),
        length: n,
        wildBindings,
        displayOrder: [...naturals, ...wilds],
      });
    }
  }

  // 6. 5张牌：同花顺 / 顺子 / 三带对
  if (n === 5) {
    // 6a. 同花顺与顺子（不含王，自然牌点互不重复）
    if (!hasJoker) {
      const natByRank = new Map<Rank, CardId>();
      let dupRank = false;
      let suitSet: Suit | -1 = -1;
      let sameSuit = true;
      for (const id of naturals) {
        const r = cardRank(id);
        if (natByRank.has(r)) {
          dupRank = true;
          break;
        }
        natByRank.set(r, id);
        const s = cardSuit(id);
        if (suitSet === -1) suitSet = s;
        else if (suitSet !== s) sameSuit = false;
      }

      if (!dupRank) {
        for (let low = 10; low >= 1; low--) {
          const seqRanks: Rank[] = [
            seqValueToRank(low),
            seqValueToRank(low + 1),
            seqValueToRank(low + 2),
            seqValueToRank(low + 3),
            seqValueToRank(low + 4),
          ];
          const seqSet = new Set<Rank>(seqRanks);
          let allInside = true;
          for (const r of natByRank.keys()) {
            if (!seqSet.has(r)) {
              allInside = false;
              break;
            }
          }
          if (!allInside) continue;

          const targetSuit: Suit = sameSuit && suitSet !== -1 ? suitSet : 1;
          const displayOrder: CardId[] = [];
          const wildBindings: WildBinding[] = [];
          let wi = 0;
          for (const r of seqRanks) {
            const nat = natByRank.get(r);
            if (nat !== undefined) {
              displayOrder.push(nat);
            } else {
              const w = wilds[wi++]!;
              displayOrder.push(w);
              wildBindings.push({ cardId: w, asRank: r, asSuit: targetSuit });
            }
          }

          if (sameSuit) {
            pushUnique({
              type: 'straightFlush',
              cards: [...cards],
              mainPower: low,
              bombTier: 3,
              length: 5,
              wildBindings,
              displayOrder,
            });
          } else {
            pushUnique({
              type: 'straight',
              cards: [...cards],
              mainPower: low,
              bombTier: 0,
              length: 5,
              wildBindings,
              displayOrder,
            });
          }
        }
      }
    }

    // 6b. 三带对（规则：三张同点 + 一对；含双小王或双大王作对子）
    const groups = new Map<Rank, CardId[]>();
    for (const id of naturals) {
      const r = cardRank(id);
      const arr = groups.get(r);
      if (arr) arr.push(id);
      else groups.set(r, [id]);
    }
    if (groups.size === 2) {
      const entries = [...groups.entries()];
      for (let ti = 0; ti < 2; ti++) {
        const [tripleRank, tripleNats] = entries[ti]!;
        const [pairRank, pairNats] = entries[1 - ti]!;
        if (tripleRank >= 15) continue; // 王不能组成三同张
        if (pairRank >= 15 && pairNats.length !== 2) continue; // 逢人配不能替王凑对子
        if (tripleNats.length > 3 || pairNats.length > 2) continue;
        const needTriple = 3 - tripleNats.length;
        const needPair = 2 - pairNats.length;
        if (needTriple + needPair !== wilds.length) continue;

        const tripleWilds = wilds.slice(0, needTriple);
        const pairWilds = wilds.slice(needTriple);
        const wildBindings: WildBinding[] = [
          ...tripleWilds.map((w) => ({ cardId: w, asRank: tripleRank, asSuit: 1 as Suit })),
          ...pairWilds.map((w) => ({ cardId: w, asRank: pairRank, asSuit: 1 as Suit })),
        ];
        pushUnique({
          type: 'fullHouse',
          cards: [...cards],
          mainPower: rankPower(tripleRank, levelRank),
          bombTier: 0,
          length: 5,
          wildBindings,
          displayOrder: [...tripleNats, ...tripleWilds, ...pairNats, ...pairWilds],
        });
      }
    }
  }

  // 7. 6张牌：三连对（木板）与 三同连张（钢板）
  if (n === 6 && !hasJoker) {
    const groups = new Map<Rank, CardId[]>();
    for (const id of naturals) {
      const r = cardRank(id);
      const arr = groups.get(r);
      if (arr) arr.push(id);
      else groups.set(r, [id]);
    }

    // 7a. 三连对（low = 1..12: AA2233 .. QQKKAA）
    if (groups.size <= 3) {
      for (let low = 12; low >= 1; low--) {
        const seqRanks: [Rank, Rank, Rank] = [
          seqValueToRank(low),
          seqValueToRank(low + 1),
          seqValueToRank(low + 2),
        ];
        const seqSet = new Set<Rank>(seqRanks);
        let ok = true;
        let needed = 0;
        for (const [r, arr] of groups) {
          if (!seqSet.has(r) || arr.length > 2) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        for (const r of seqRanks) needed += 2 - (groups.get(r)?.length ?? 0);
        if (needed !== wilds.length) continue;

        const displayOrder: CardId[] = [];
        const wildBindings: WildBinding[] = [];
        let wi = 0;
        for (const r of seqRanks) {
          const arr = groups.get(r) ?? [];
          displayOrder.push(...arr);
          for (let k = arr.length; k < 2; k++) {
            const w = wilds[wi++]!;
            displayOrder.push(w);
            wildBindings.push({ cardId: w, asRank: r, asSuit: 1 });
          }
        }
        pushUnique({
          type: 'tube',
          cards: [...cards],
          mainPower: low,
          bombTier: 0,
          length: 6,
          wildBindings,
          displayOrder,
        });
      }
    }

    // 7b. 三同连张 / 钢板（low = 1..13: AAA222 .. KKKAAA）
    if (groups.size <= 2) {
      for (let low = 13; low >= 1; low--) {
        const seqRanks: [Rank, Rank] = [seqValueToRank(low), seqValueToRank(low + 1)];
        const seqSet = new Set<Rank>(seqRanks);
        let ok = true;
        for (const [r, arr] of groups) {
          if (!seqSet.has(r) || arr.length > 3) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const needed = (3 - (groups.get(seqRanks[0])?.length ?? 0)) + (3 - (groups.get(seqRanks[1])?.length ?? 0));
        if (needed !== wilds.length) continue;

        const displayOrder: CardId[] = [];
        const wildBindings: WildBinding[] = [];
        let wi = 0;
        for (const r of seqRanks) {
          const arr = groups.get(r) ?? [];
          displayOrder.push(...arr);
          for (let k = arr.length; k < 3; k++) {
            const w = wilds[wi++]!;
            displayOrder.push(w);
            wildBindings.push({ cardId: w, asRank: r, asSuit: 1 });
          }
        }
        pushUnique({
          type: 'plate',
          cards: [...cards],
          mainPower: low,
          bombTier: 0,
          length: 6,
          wildBindings,
          displayOrder,
        });
      }
    }
  }

  results.sort((a, b) => {
    if (a.bombTier !== b.bombTier) return b.bombTier - a.bombTier;
    return b.mainPower - a.mainPower;
  });

  return results;
}

/**
 * 结合当前桌面 target 筛选选牌对应的合法解（按优先级排序）。
 */
export function resolveLegalCombos(
  cards: readonly CardId[],
  levelRank: LevelRank,
  target: Combo | null,
): Combo[] {
  const all = analyzeCombos(cards, levelRank);
  if (target === null) return all;
  return all.filter((c) => beats(c, target));
}

export function pickSelectedCombo(
  cards: readonly CardId[],
  levelRank: LevelRank,
  target: Combo | null,
  preferred?: { type?: ComboType; mainPower?: number },
): Combo | null {
  const valid = resolveLegalCombos(cards, levelRank, target);
  if (valid.length === 0) return null;
  if (preferred?.type !== undefined) {
    const exact = valid.find(
      (c) =>
        c.type === preferred.type &&
        (preferred.mainPower === undefined || c.mainPower === preferred.mainPower),
    );
    if (exact) return exact;
  }
  return valid[0]!;
}

/* ------------------------------------------------------------------ */
/* 候血压牌搜索（供 UI「提示」按钮与 AI 共用）                            */
/* ------------------------------------------------------------------ */

function groupHandByRank(hand: readonly CardId[], levelRank: LevelRank): {
  byRank: Map<Rank, CardId[]>;
  wilds: CardId[];
} {
  const byRank = new Map<Rank, CardId[]>();
  const wilds: CardId[] = [];
  for (const id of hand) {
    if (isWildcard(id, levelRank)) {
      wilds.push(id);
    } else {
      const r = cardRank(id);
      const arr = byRank.get(r);
      if (arr) arr.push(id);
      else byRank.set(r, [id]);
    }
  }
  return { byRank, wilds };
}

/** 找出手牌中所有可构成的同花顺（用于理牌高亮、提示与 AI） */
export function findStraightFlushes(hand: readonly CardId[], levelRank: LevelRank): Combo[] {
  const wilds: CardId[] = [];
  const bySuitRank: [Map<Rank, CardId>, Map<Rank, CardId>, Map<Rank, CardId>, Map<Rank, CardId>] = [
    new Map(),
    new Map(),
    new Map(),
    new Map(),
  ];

  for (const id of hand) {
    if (isWildcard(id, levelRank)) {
      wilds.push(id);
    } else if (!isJoker(id)) {
      const s = cardSuit(id);
      const r = cardRank(id);
      const m = bySuitRank[s as 0 | 1 | 2 | 3];
      if (!m.has(r)) m.set(r, id);
    }
  }

  const out: Combo[] = [];
  for (let s = 0; s < 4; s++) {
    const m = bySuitRank[s as 0 | 1 | 2 | 3];
    for (let low = 1; low <= 10; low++) {
      const picked: CardId[] = [];
      let miss = 0;
      for (let off = 0; off < 5; off++) {
        const id = m.get(seqValueToRank(low + off));
        if (id !== undefined) picked.push(id);
        else miss++;
      }
      if (miss <= wilds.length) {
        const cards = [...picked, ...wilds.slice(0, miss)];
        const match = analyzeCombos(cards, levelRank).find(
          (c) => c.type === 'straightFlush' && c.mainPower === low,
        );
        if (match) out.push(match);
      }
    }
  }
  out.sort((a, b) => a.wildBindings.length - b.wildBindings.length || a.mainPower - b.mainPower);
  return out;
}

/** 找出手牌中所有炸弹（普通4~10炸 + 同花顺 + 天王炸），按炸弹强度从低到高排序 */
export function findAllBombs(hand: readonly CardId[], levelRank: LevelRank): Combo[] {
  const { byRank, wilds } = groupHandByRank(hand, levelRank);
  const out: Combo[] = [];

  // 1. 普通炸弹（先搜不用百搭，再用 1/2 张百搭）
  const ranks = [...byRank.keys()].filter((r) => r < 15);
  ranks.sort((a, b) => rankPower(a, levelRank) - rankPower(b, levelRank));

  for (const r of ranks) {
    const arr = byRank.get(r)!;
    // 自然炸弹（4..8张）
    if (arr.length >= 4) {
      const c = analyzeCombos(arr, levelRank).find((x) => x.type === 'bomb');
      if (c) out.push(c);
    }
    // 含百搭炸弹（仅当凑出更高级炸弹或刚到4张时加入）
    for (let w = 1; w <= wilds.length; w++) {
      const total = arr.length + w;
      if (total >= 4 && total <= 10) {
        const c = analyzeCombos([...arr, ...wilds.slice(0, w)], levelRank).find(
          (x) => x.type === 'bomb',
        );
        if (c) out.push(c);
      }
    }
  }

  // 2. 同花顺
  const sfs = findStraightFlushes(hand, levelRank);
  const seenSfLow = new Set<number>();
  for (const sf of sfs) {
    if (!seenSfLow.has(sf.mainPower)) {
      seenSfLow.add(sf.mainPower);
      out.push(sf);
    }
  }

  // 3. 天王炸
  const sjs = byRank.get(15) ?? [];
  const bjs = byRank.get(16) ?? [];
  if (sjs.length === 2 && bjs.length === 2) {
    const kb = analyzeCombos([...sjs, ...bjs], levelRank).find((x) => x.type === 'kingBomb');
    if (kb) out.push(kb);
  }

  out.sort(
    (a, b) =>
      a.bombTier - b.bombTier ||
      a.mainPower - b.mainPower ||
      a.wildBindings.length - b.wildBindings.length,
  );
  return out;
}

/**
 * 找出手牌中所有能压制 target 的代表性牌型（按代价从低到高排序：同型小压大优先，不拆炸优先，少用百搭优先，炸弹放后）。
 */
export function findBeatingCombos(
  hand: readonly CardId[],
  target: Combo,
  levelRank: LevelRank,
): Combo[] {
  const { byRank, wilds } = groupHandByRank(hand, levelRank);
  const rankList = [...byRank.keys()].sort(
    (a, b) => rankPower(a, levelRank) - rankPower(b, levelRank),
  );
  const nonBombs: Combo[] = [];

  if (target.bombTier === 0) {
    switch (target.type) {
      case 'single': {
        for (const r of rankList) {
          if (rankPower(r, levelRank) <= target.mainPower) continue;
          const arr = byRank.get(r)!;
          // 拆炸弹的单张排后面通过排序处理
          const c = analyzeCombos([arr[0]!], levelRank)[0];
          if (c) nonBombs.push(c);
        }
        if (wilds.length > 0 && rankPower(levelRank, levelRank) > target.mainPower) {
          const c = analyzeCombos([wilds[0]!], levelRank)[0];
          if (c) nonBombs.push(c);
        }
        break;
      }

      case 'pair': {
        for (const r of rankList) {
          if (rankPower(r, levelRank) <= target.mainPower) continue;
          const arr = byRank.get(r)!;
          if (arr.length >= 2) {
            const c = analyzeCombos(arr.slice(0, 2), levelRank)[0];
            if (c) nonBombs.push(c);
          } else if (arr.length === 1 && wilds.length >= 1 && r < 15) {
            const c = analyzeCombos([arr[0]!, wilds[0]!], levelRank)[0];
            if (c) nonBombs.push(c);
          }
        }
        if (wilds.length === 2 && rankPower(levelRank, levelRank) > target.mainPower) {
          const c = analyzeCombos(wilds, levelRank)[0];
          if (c) nonBombs.push(c);
        }
        break;
      }

      case 'triple': {
        for (const r of rankList) {
          if (r >= 15 || rankPower(r, levelRank) <= target.mainPower) continue;
          const arr = byRank.get(r)!;
          if (arr.length >= 3) {
            const c = analyzeCombos(arr.slice(0, 3), levelRank)[0];
            if (c) nonBombs.push(c);
          } else if (arr.length + wilds.length >= 3) {
            const need = 3 - arr.length;
            const c = analyzeCombos([...arr, ...wilds.slice(0, need)], levelRank)[0];
            if (c) nonBombs.push(c);
          }
        }
        break;
      }

      case 'fullHouse': {
        // 找所有能凑三张的 rank > target.mainPower，再配最小自然对子（优先不拆炸弹）
        const pairCandidates = rankList.filter((r) => (byRank.get(r)?.length ?? 0) >= 2);
        for (const tr of rankList) {
          if (tr >= 15 || rankPower(tr, levelRank) <= target.mainPower) continue;
          const tArr = byRank.get(tr)!;
          const needT = Math.max(0, 3 - tArr.length);
          if (needT > wilds.length) continue;
          const tripleCards = [...tArr.slice(0, 3), ...wilds.slice(0, needT)];
          const remWilds = wilds.slice(needT);

          // 优先配已有对子（优先纯对，不拆三张或炸弹）
          let pairPicked: CardId[] | null = null;
          const sortedPairs = pairCandidates
            .filter((pr) => pr !== tr)
            .sort((a, b) => {
              const la = byRank.get(a)!.length;
              const lb = byRank.get(b)!.length;
              const penA = la === 2 ? 0 : la === 3 ? 1 : 2;
              const penB = lb === 2 ? 0 : lb === 3 ? 1 : 2;
              return penA - penB || rankPower(a, levelRank) - rankPower(b, levelRank);
            });
          if (sortedPairs.length > 0) {
            pairPicked = byRank.get(sortedPairs[0]!)!.slice(0, 2);
          } else if (remWilds.length >= 1) {
            const singleFallback = rankList.find((pr) => pr !== tr && pr < 15);
            if (singleFallback !== undefined) {
              pairPicked = [byRank.get(singleFallback)![0]!, remWilds[0]!];
            } else if (remWilds.length === 2 && tr !== levelRank) {
              pairPicked = remWilds.slice(0, 2);
            }
          }

          if (pairPicked !== null) {
            const c = analyzeCombos([...tripleCards, ...pairPicked], levelRank).find(
              (x) => x.type === 'fullHouse' && x.mainPower === rankPower(tr, levelRank),
            );
            if (c) nonBombs.push(c);
          }
        }
        break;
      }

      case 'straight': {
        for (let low = target.mainPower + 1; low <= 10; low++) {
          const picked: CardId[] = [];
          const slots: (CardId[] | null)[] = [];
          let miss = 0;
          for (let off = 0; off < 5; off++) {
            const r = seqValueToRank(low + off);
            const arr = byRank.get(r);
            if (arr && arr.length > 0) {
              picked.push(arr[0]!);
              slots.push(arr);
            } else {
              slots.push(null);
              miss++;
            }
          }
          if (miss <= wilds.length) {
            // 若默认选出同花色，尽量换一张不同花色的同点牌以保留同花顺
            if (picked.length > 1 && picked.every((id) => cardSuit(id) === cardSuit(picked[0]!))) {
              const s0 = cardSuit(picked[0]!);
              let pi = 0;
              for (const arr of slots) {
                if (arr !== null) {
                  const alt = arr.find((id) => cardSuit(id) !== s0);
                  if (alt !== undefined) {
                    picked[pi] = alt;
                    break;
                  }
                  pi++;
                }
              }
            }
            const cards = [...picked, ...wilds.slice(0, miss)];
            const c = analyzeCombos(cards, levelRank).find(
              (x) => x.type === 'straight' && x.mainPower === low,
            );
            if (c) nonBombs.push(c);
          }
        }
        break;
      }

      case 'tube': {
        for (let low = target.mainPower + 1; low <= 12; low++) {
          const picked: CardId[] = [];
          let miss = 0;
          for (let off = 0; off < 3; off++) {
            const r = seqValueToRank(low + off);
            const arr = byRank.get(r) ?? [];
            const take = Math.min(2, arr.length);
            picked.push(...arr.slice(0, take));
            miss += 2 - take;
          }
          if (miss <= wilds.length) {
            const cards = [...picked, ...wilds.slice(0, miss)];
            const c = analyzeCombos(cards, levelRank).find(
              (x) => x.type === 'tube' && x.mainPower === low,
            );
            if (c) nonBombs.push(c);
          }
        }
        break;
      }

      case 'plate': {
        for (let low = target.mainPower + 1; low <= 13; low++) {
          const picked: CardId[] = [];
          let miss = 0;
          for (let off = 0; off < 2; off++) {
            const r = seqValueToRank(low + off);
            const arr = byRank.get(r) ?? [];
            const take = Math.min(3, arr.length);
            picked.push(...arr.slice(0, take));
            miss += 3 - take;
          }
          if (miss <= wilds.length) {
            const cards = [...picked, ...wilds.slice(0, miss)];
            const c = analyzeCombos(cards, levelRank).find(
              (x) => x.type === 'plate' && x.mainPower === low,
            );
            if (c) nonBombs.push(c);
          }
        }
        break;
      }

      default:
        break;
    }
  }

  // 非炸弹按：不拆炸弹 -> 少用百搭 -> mainPower 升序
  const bombRanks = new Set<Rank>();
  for (const [r, arr] of byRank) {
    if (arr.length >= 4) bombRanks.add(r);
  }
  const breaksBomb = (c: Combo): number =>
    c.cards.some((id) => !isWildcard(id, levelRank) && bombRanks.has(cardRank(id))) ? 1 : 0;

  nonBombs.sort(
    (a, b) =>
      breaksBomb(a) - breaksBomb(b) ||
      a.wildBindings.length - b.wildBindings.length ||
      a.mainPower - b.mainPower,
  );

  // 追加所有能压制的炸弹（含同花顺、天王炸）
  const bombs = findAllBombs(hand, levelRank).filter((b) => beats(b, target));

  return [...nonBombs, ...bombs];
}
