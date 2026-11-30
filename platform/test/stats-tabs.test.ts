import { describe, expect, it } from 'vitest';
import { rateText, roundsText, statsTabs } from '../src/pages/stats/stats-logic.ts';
import type { CareerView } from '../src/api.ts';

const c = (o: Partial<CareerView> = {}): CareerView => ({ n: 1, net: 0, wnet: 0, rounds: 0, wins: 0, best: 0, titles: [], max: {}, sum: {}, ...o }) as CareerView;
const order = (id: string) => ['kaipan', 'texas', 'mahjong'].indexOf(id);

describe('战绩页页签', () => {
  it('总览在最前，其后是玩过的游戏，按大厅顺序', () => {
    const tabs = statsTabs({ mahjong: c(), kaipan: c(), texas: c() }, order);
    expect(tabs.map((t) => t.id)).toEqual(['all', 'kaipan', 'texas', 'mahjong']);
    expect(tabs[0]!.game).toBeNull();
  });
  it('没玩过任何游戏只有总览', () => {
    expect(statsTabs({}, order).map((t) => t.id)).toEqual(['all']);
  });
  it('胜率四舍五入，没打过是破折号', () => {
    expect(rateText(c({ rounds: 1000, wins: 213 }))).toBe('21%');
    expect(rateText(c({ rounds: 25, wins: 1 }))).toBe('4%');
    expect(rateText(c({ n: 0 }))).toBe('—');
  });
  it('上过桌却没有局数（夜巡不报局数和胜负）：局数写上桌几次，胜率写不分胜负，不显示破折号', () => {
    expect(roundsText(c({ n: 1234 }))).toBe('上桌 1,234 次');
    expect(rateText(c({ n: 3 }))).toBe('不分胜负');
    expect(roundsText(c({ n: 3, rounds: 1200 }))).toBe('1,200');
    expect(roundsText(c({ n: 0 }))).toBe('—');
  });
});
