import { describe, expect, it } from 'vitest';
import { makeCardId, rankPower } from '../src/engine/cards.ts';
import {
  analyzeCombos,
  beats,
  findBeatingCombos,
  findStraightFlushes,
} from '../src/engine/rules/combos.ts';

describe('牌点大小与全部 10 种牌型解析', () => {
  it('牌点顺序：大王 > 小王 > 级牌 > A > K > ... > 2', () => {
    const level = 5 as const;
    expect(rankPower(16, level)).toBeGreaterThan(rankPower(15, level));
    expect(rankPower(15, level)).toBeGreaterThan(rankPower(5, level));
    expect(rankPower(5, level)).toBeGreaterThan(rankPower(14, level));
    expect(rankPower(14, level)).toBeGreaterThan(rankPower(13, level));
    expect(rankPower(3, level)).toBeGreaterThan(rankPower(2, level));
  });

  it('单张、对子（含双王）、三同张与逢人配百搭限制', () => {
    const level = 2 as const;
    const wild = makeCardId(2, 1, 0); // ♥2
    const wild2 = makeCardId(2, 1, 1);

    // 逢人配单出只是级牌本身，不百搭
    const singleWild = analyzeCombos([wild], level);
    expect(singleWild).toHaveLength(1);
    expect(singleWild[0]!.type).toBe('single');
    expect(singleWild[0]!.mainPower).toBe(15);

    // 逢人配不能和王凑对子
    expect(analyzeCombos([wild, makeCardId(16, 4, 0)], level)).toHaveLength(0);
    expect(analyzeCombos([wild, makeCardId(15, 4, 0)], level)).toHaveLength(0);

    // 双大王、双小王是合法对子
    const bigPair = analyzeCombos([makeCardId(16, 4, 0), makeCardId(16, 4, 1)], level);
    expect(bigPair[0]?.type).toBe('pair');
    expect(bigPair[0]?.mainPower).toBe(17);

    // 逢人配 + A = 对 A；双逢人配 = 对级牌（大于对 A）
    const pairA = analyzeCombos([wild, makeCardId(14, 0, 0)], level)[0]!;
    const pairLvl = analyzeCombos([wild, wild2], level)[0]!;
    expect(pairA.type).toBe('pair');
    expect(pairLvl.type).toBe('pair');
    expect(beats(pairLvl, pairA)).toBe(true);

    // 三同张
    const tri = analyzeCombos([makeCardId(9, 0, 0), makeCardId(9, 2, 0), wild], level)[0]!;
    expect(tri.type).toBe('triple');
    expect(tri.mainPower).toBe(9);
  });

  it('顺子与同花顺：支持 A2345、10JQKA、级牌按自然点插带，禁止 KA234', () => {
    const level = 5 as const;
    const wild = makeCardId(5, 1, 0);

    // A2345 杂色顺子（含非红桃级牌 ♠5 按自然点 5 插带）
    const sLow = analyzeCombos(
      [
        makeCardId(14, 0, 0),
        makeCardId(2, 1, 0),
        makeCardId(3, 2, 0),
        makeCardId(4, 3, 0),
        makeCardId(5, 0, 0),
      ],
      level,
    )[0]!;
    expect(sLow.type).toBe('straight');
    expect(sLow.mainPower).toBe(1);

    // 10JQKA 顺子大于 A2345
    const sHigh = analyzeCombos(
      [
        makeCardId(10, 0, 0),
        makeCardId(11, 1, 0),
        makeCardId(12, 2, 0),
        makeCardId(13, 3, 0),
        makeCardId(14, 0, 0),
      ],
      level,
    )[0]!;
    expect(sHigh.type).toBe('straight');
    expect(sHigh.mainPower).toBe(10);
    expect(beats(sHigh, sLow)).toBe(true);

    // KA234 非法
    expect(
      analyzeCombos(
        [
          makeCardId(13, 0, 0),
          makeCardId(14, 1, 0),
          makeCardId(2, 2, 0),
          makeCardId(3, 3, 0),
          makeCardId(4, 0, 0),
        ],
        level,
      ),
    ).toHaveLength(0);

    // 同花顺 + 逢人配补缺（♠6 ♠7 ♠8 ♠9 + ♥5 -> ♠6-7-8-9-10 与 ♠5-6-7-8-9，首选更大 6-10）
    const sf = analyzeCombos(
      [
        makeCardId(6, 0, 0),
        makeCardId(7, 0, 0),
        makeCardId(8, 0, 0),
        makeCardId(9, 0, 0),
        wild,
      ],
      level,
    );
    expect(sf[0]!.type).toBe('straightFlush');
    expect(sf[0]!.mainPower).toBe(6);
    expect(sf[0]!.wildBindings[0]).toEqual({ cardId: wild, asRank: 10, asSuit: 0 });
  });

  it('三带对、三连对（木板）、三同连张（钢板）规范排序与比较', () => {
    const level = 2 as const;
    const wild = makeCardId(2, 1, 0);

    // 三带对只比三同张大小（含双大王作对子）
    const fhLow = analyzeCombos(
      [
        makeCardId(4, 0, 0),
        makeCardId(4, 1, 0),
        makeCardId(4, 2, 0),
        makeCardId(16, 4, 0),
        makeCardId(16, 4, 1),
      ],
      level,
    )[0]!;
    const fhHigh = analyzeCombos(
      [
        makeCardId(7, 0, 0),
        makeCardId(7, 1, 0),
        makeCardId(7, 2, 0),
        makeCardId(3, 0, 0),
        makeCardId(3, 1, 0),
      ],
      level,
    )[0]!;
    expect(fhLow.type).toBe('fullHouse');
    expect(beats(fhHigh, fhLow)).toBe(true);

    // 三连对 AA2233（A作1）
    const tube = analyzeCombos(
      [
        makeCardId(14, 0, 0),
        makeCardId(14, 1, 0),
        makeCardId(2, 0, 0),
        wild,
        makeCardId(3, 0, 0),
        makeCardId(3, 2, 0),
      ],
      level,
    ).find((c) => c.type === 'tube');
    expect(tube).toBeDefined();
    expect(tube!.mainPower).toBe(1);

    // 钢板 KKKAAA
    const plate = analyzeCombos(
      [
        makeCardId(13, 0, 0),
        makeCardId(13, 1, 0),
        makeCardId(13, 2, 0),
        makeCardId(14, 0, 0),
        makeCardId(14, 1, 0),
        wild,
      ],
      level,
    ).find((c) => c.type === 'plate');
    expect(plate).toBeDefined();
    expect(plate!.mainPower).toBe(13);
  });

  it('炸弹绝对层级：四大天王 > 6炸 > 同花顺 > 5炸 > 4炸 > 常规牌型', () => {
    const level = 7 as const;
    const singleBig = analyzeCombos([makeCardId(16, 4, 0)], level)[0]!;
    const bomb4Lvl = analyzeCombos(
      [makeCardId(7, 0, 0), makeCardId(7, 1, 0), makeCardId(7, 2, 0), makeCardId(7, 3, 0)],
      level,
    )[0]!;
    const bomb5Three = analyzeCombos(
      [
        makeCardId(3, 0, 0),
        makeCardId(3, 1, 0),
        makeCardId(3, 2, 0),
        makeCardId(3, 3, 0),
        makeCardId(3, 0, 1),
      ],
      level,
    )[0]!;
    const sfMin = analyzeCombos(
      [
        makeCardId(14, 0, 0),
        makeCardId(2, 0, 0),
        makeCardId(3, 0, 0),
        makeCardId(4, 0, 0),
        makeCardId(5, 0, 0),
      ],
      level,
    )[0]!;
    const bomb6Two = analyzeCombos(
      [
        makeCardId(2, 0, 0),
        makeCardId(2, 1, 0),
        makeCardId(2, 2, 0),
        makeCardId(2, 3, 0),
        makeCardId(2, 0, 1),
        makeCardId(2, 1, 1),
      ],
      level,
    )[0]!;
    const kingBomb = analyzeCombos(
      [
        makeCardId(15, 4, 0),
        makeCardId(15, 4, 1),
        makeCardId(16, 4, 0),
        makeCardId(16, 4, 1),
      ],
      level,
    )[0]!;

    expect(beats(bomb4Lvl, singleBig)).toBe(true);
    expect(beats(bomb5Three, bomb4Lvl)).toBe(true);
    expect(beats(sfMin, bomb5Three)).toBe(true);
    expect(beats(bomb6Two, sfMin)).toBe(true);
    expect(beats(kingBomb, bomb6Two)).toBe(true);
    expect(beats(bomb6Two, kingBomb)).toBe(false);
    // 同花顺同牌点不比花色
    const sfHearts = analyzeCombos(
      [
        makeCardId(14, 1, 0),
        makeCardId(2, 1, 0),
        makeCardId(3, 1, 0),
        makeCardId(4, 1, 0),
        makeCardId(5, 1, 0),
      ],
      level,
    )[0]!;
    expect(beats(sfHearts, sfMin)).toBe(false);
  });

  it('findBeatingCombos 与 findStraightFlushes 精准定位候血压牌', () => {
    const level = 2 as const;
    const hand = [
      makeCardId(5, 0, 0),
      makeCardId(6, 0, 0),
      makeCardId(7, 0, 0),
      makeCardId(8, 0, 0),
      makeCardId(9, 0, 0),
      makeCardId(10, 2, 0),
      makeCardId(10, 3, 0),
    ];
    expect(findStraightFlushes(hand, level)).toHaveLength(1);
    const targetPair9 = analyzeCombos([makeCardId(9, 1, 0), makeCardId(9, 2, 0)], level)[0]!;
    const beatsList = findBeatingCombos(hand, targetPair9, level);
    // 第一候选为对10（非炸弹），第二候选为同花顺
    expect(beatsList[0]!.type).toBe('pair');
    expect(beatsList[0]!.mainPower).toBe(10);
    expect(beatsList.some((c) => c.type === 'straightFlush')).toBe(true);
  });
});
