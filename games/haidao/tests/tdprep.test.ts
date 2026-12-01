import { describe, expect, it } from 'vitest';
import { createTd, runTdBot, stepTd, tdBotActions, tdGrowthSetup } from '../src/core/index.ts';
import { tdLiveSetup } from '../src/core/tdlive.ts';
import { cardOk, mendCost, prepHpPct, prepOpen, prepWave, supplyGold } from '../src/core/tdprep.ts';
import { TD_PREP, TD_PREP_HP } from '../src/content/tdprep.ts';
import type { TdEvent, TdSetup } from '../src/core/index.ts';

const camp = (id = 'td05', seed = 1): TdSetup => {
  const r = tdGrowthSetup(id, 'suggest', seed);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

/** 稳机器人守到第一次整备开始（它还没来得及挑卡），返回状态和那一拍的整备事件 */
function toPrep(setup: TdSetup) {
  const s = createTd(setup);
  const bot = tdBotActions('normal', setup.seed);
  for (let i = 0; i < 20 * 600; i++) {
    const ev = stepTd(s, bot(s));
    const p = ev.find((e): e is Extract<TdEvent, { type: 'prep' }> => e.type === 'prep');
    if (p) return { s, p };
    if (s.over) break;
  }
  throw new Error('没进整备');
}

describe('整备 + 三选一（只在战役、海盗来袭）', () => {
  it('整备波：每 3 波和首领波；实盘没有', () => {
    const s = createTd(camp());
    const n = s.level.waves.length;
    for (let w = 0; w < n; w++) expect(prepWave(s, w)).toBe(w >= 1 && (w % TD_PREP.every === 0 || !!s.level.waves[w]!.boss));
    const live = createTd(tdLiveSetup('small', 1));
    expect(live.deep).toBeUndefined();
    for (let w = 0; w < live.level.waves.length; w++) expect(prepWave(live, w)).toBe(false);
  });

  it('等清场才进整备，整备倒数 10 秒，抽三张不重复，同种子同一套', () => {
    const { s, p } = toPrep(camp());
    expect(p.wave).toBe(TD_PREP.every);
    expect(prepOpen(s)).toBe(true);
    expect(s.next - s.tick).toBe(TD_PREP.ticks - 1); // 进整备那一拍走完 tick 已 +1
    expect(new Set(p.cards).size).toBe(3);
    if (s.lost === 0) expect(p.cards).not.toContain('mend');
    expect(toPrep(camp()).p.cards).toEqual(p.cards);
  });

  it('挑卡：补给船立得金，一次整备只挑一张；整备完下一波照常开打', () => {
    const { s, p } = toPrep(camp());
    const id = p.cards.includes('gold') ? 'gold' : p.cards[0]!;
    const g0 = s.gold;
    const add = id === 'gold' ? supplyGold(s) : 0;
    const ev = stepTd(s, [{ t: s.tick, type: 'card', id }]);
    expect(ev).toContainEqual({ type: 'card', id });
    expect(s.gold - g0).toBeGreaterThanOrEqual(add);
    const other = p.cards.find((c) => c !== id)!;
    expect(cardOk(s, other)).toBe(false);
    const w = s.wave;
    for (let i = 0; i <= TD_PREP.ticks && s.wave === w; i++) stepTd(s, []);
    expect(s.wave).toBe(w + 1);
    expect(prepOpen(s)).toBe(false);
  });

  it('找回宝藏要丢过宝、钱够', () => {
    const { s } = toPrep(camp());
    s.deep!.prep!.cards = ['mend', 'gold', 'rapid'];
    s.lost = 0;
    expect(cardOk(s, 'mend')).toBe(false);
    s.lost = 2;
    s.vault -= 2;
    s.gold = mendCost(s) - 1;
    expect(cardOk(s, 'mend')).toBe(false);
    s.gold = mendCost(s);
    stepTd(s, [{ t: s.tick, type: 'card', id: 'mend' }]);
    expect(s.lost).toBe(1);
    expect(s.gold).toBe(0);
  });

  it('整备后那一波血更厚（单关血量再乘上去）；实盘、海盗来袭一律 100', () => {
    const s = createTd(camp());
    const base = TD_PREP_HP.levelPct[s.level.id] ?? 100;
    expect(prepHpPct(s, 1)).toBe(base);
    expect(prepHpPct(s, TD_PREP.every)).toBe(Math.floor((base * (100 + TD_PREP_HP.surge)) / 100));
    const live = createTd(tdLiveSetup('small', 1));
    for (let w = 0; w < live.level.waves.length; w++) expect(prepHpPct(live, w)).toBe(100);
    const home = createTd(camp());
    home.mode = 'home';
    expect(prepHpPct(home, TD_PREP.every)).toBe(100);
  });

  it('机器人会挑卡，整局可复现', () => {
    const a = runTdBot(camp('td07', 3), 'normal');
    const b = runTdBot(camp('td07', 3), 'normal');
    expect(a.actions.some((x) => x.type === 'card')).toBe(true);
    expect(a.actions).toEqual(b.actions);
    expect(a.result).toEqual(b.result);
  });
});
