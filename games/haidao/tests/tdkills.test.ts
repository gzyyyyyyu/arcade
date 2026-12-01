import { describe, expect, it } from 'vitest';
import { multiKillText, pileKills } from '../src/view/tdkills.ts';

describe('同一拍倒下的人扎堆', () => {
  it('挨着的并成一堆，远的另起一堆，金币相加', () => {
    const p = pileKills(
      [
        { x: 0, y: 0, gold: 2 },
        { x: 30, y: 0, gold: 3 },
        { x: 500, y: 0, gold: 5 },
        { x: 0, y: 40, gold: 1 },
      ],
      60,
    );
    expect(p).toEqual([
      { x: 10, y: 40 / 3, n: 3, gold: 6 },
      { x: 500, y: 0, n: 1, gold: 5 },
    ]);
  });

  it('三个起才有连杀字', () => {
    expect([1, 2, 3, 4, 5, 6, 9].map(multiKillText)).toEqual([null, null, '三杀！', '四杀！', '五杀！', '一网打尽！', '一网打尽！']);
  });
});
