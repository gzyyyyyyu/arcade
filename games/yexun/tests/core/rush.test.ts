import { describe, expect, it } from 'vitest';
import { createWorld, fingerprint, loadoutCost, loadoutOk, Pick, rushEnterMap, rushPresets, rushResult, rushRoute, step, type Setup, type World } from '../../src/core/index.ts';
import { applyRushCard, rushSoft, rushWeaponStats } from '../../src/core/rush-flow.ts';
import type { WeaponStats } from '../../src/content/weapons.ts';
import { SCHOOLS } from '../../src/content/guide.ts';
import { RUSH_API } from '../../src/core/step.ts';
import { decodePicks, encodePicks } from '../../src/replay/format.ts';
import { CHARACTER_IDS } from '../../src/content/meta.ts';
import { MAPS } from '../../src/content/maps.ts';
import { ARENA } from '../../src/content/player.ts';
import { AFFIX_FX } from '../../src/content/rushFoes.ts';
import { ENEMIES, ENEMY_BY_KIND, MARKETBOSS } from '../../src/content/enemies.ts';
import { EVENT_FX, RELIC_FX, RUSH, RUSH_FOES, RUSH_HEX_FX, RUSH_TOTAL, SCHOOL_RELICS, YELOU } from '../../src/content/rush.ts';
import { MAX_WEAPON_LEVEL } from '../../src/content/weapons.ts';
import { AFFIX_BIT, rushSkipToFinal, yelouDrip } from '../../src/core/foes/index.ts';

describe('连战：路线图', () => {
  it('同种子逐位相同，换种子不同；10 只不重复；每列至少一条普通、同列不重图', () => {
    expect(JSON.stringify(rushRoute(7))).toBe(JSON.stringify(rushRoute(7)));
    expect(JSON.stringify(rushRoute(7))).not.toBe(JSON.stringify(rushRoute(8)));
    for (let seed = 1; seed <= 200; seed++) {
      const r = rushRoute(seed);
      expect(r.foes.length).toBe(RUSH.stages);
      expect(new Set(r.foes).size).toBe(RUSH.stages);
      expect(r.layers.length).toBe(RUSH.stages);
      r.layers.forEach((col, k) => {
        expect(col.length).toBe(k === 0 ? RUSH.firstPaths : RUSH.paths);
        expect(col.some((o) => !o.elite)).toBe(true);
        expect(new Set(col.map((o) => o.map)).size).toBe(col.length);
        for (const o of col) if (o.elite) expect(o.stop).toBeNull();
      });
      for (const o of r.layers[RUSH.stages - 1]!) expect(o.stop === 'rest' || o.stop === 'shop').toBe(true);
      const all = r.layers.flat();
      expect(all.filter((o) => o.stop === 'shop').length).toBeGreaterThanOrEqual(RUSH.minShops);
      expect(all.filter((o) => o.stop === 'rest').length).toBeGreaterThanOrEqual(RUSH.minRests);
      for (const o of r.layers[0]!) expect(o.stop).not.toBe('shop');
    }
  });
});

describe('连战：配装', () => {
  it('每个角色三套推荐都合法、点数不超', () => {
    for (const c of CHARACTER_IDS) {
      for (const l of rushPresets(c)) {
        expect(loadoutOk(l), `${c} ${JSON.stringify(l)}`).toBe(true);
        expect(loadoutCost(l)).toBeLessThanOrEqual(RUSH.budget);
      }
    }
  });

  it('不合法的配装：别的流派心法、池外被动、超点数、第二件和起手一样', () => {
    const [steady, strong, dual] = rushPresets('xiaodao');
    expect(loadoutOk({ ...steady, xinfa: 'fire' })).toBe(false);
    expect(loadoutOk({ ...steady, passives: [{ id: 'qiandai', level: 1 }] })).toBe(false);
    expect(loadoutOk({ ...dual, second: dual.start })).toBe(false);
    const over = { ...strong, passives: [{ id: 'xiantao', level: 2 }, { id: 'zhusha', level: 2 }] } as const;
    expect(loadoutCost(over)).toBeGreaterThan(RUSH.budget);
    expect(loadoutOk(over)).toBe(false);
  });

  it('开局按配装给：起手 3 级、等级固定；没配装补「稳」', () => {
    const w = createWorld({ seed: 3, mode: 'vigil', danger: 2, rush: true });
    const l = rushPresets('xiaodao')[0];
    expect(w.setup.rushLoadout).toEqual(l);
    expect(w.weapons.map((o) => [o.id, o.level])).toEqual([[l.start, 3]]);
    expect(w.level).toBe(RUSH.level);
    expect(w.mapId).toBe(w.rush!.layers[0]![0]!.map);
  });
});

// ───────────────────────── 流程 ─────────────────────────

type Policy = { route?: (w: World) => number; stop?: (w: World) => number; card?: (w: World) => number };

/** 跑连战：菜单按 policy 选（缺省第 1 条路、离开驿站、挑第 1 张），对局里乱走；god = 血一直满、关底一碰就倒 */
function drive(w: World, ticks: number, p: Policy = {}, opts: { god?: boolean; kill?: boolean; onTick?: (w: World) => void } = {}): World {
  let s = w.setup.seed >>> 0;
  let dir = 1;
  for (let n = 0; n < ticks && w.phase !== 'over'; n++) {
    let choice = -1;
    if (w.phase === 'choose') {
      if (w.menu === 'route') choice = p.route?.(w) ?? Pick.Route;
      else if (w.menu === 'stop') choice = p.stop?.(w) ?? Pick.Leave;
      else choice = p.card?.(w) ?? 0;
    } else {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      if (s % 23 === 0) dir = s % 33;
      if (opts.god) w.hp = w.stats.hpMax;
      if (opts.kill) for (let i = 0; i < w.eRush.length; i++) if (w.eRush[i] && w.eAlive[i]) w.eHp[i] = Math.min(w.eHp[i]!, 1);
    }
    step(w, dir, choice);
    opts.onTick?.(w);
  }
  return w;
}

const setup = (seed: number, extra: Partial<Setup> = {}): Setup => ({ seed, mode: 'vigil', danger: 2, rush: true, ...extra });

describe('连战：流程', () => {
  it('开局先看第 1 列路线图；选路换图、上场的首领血按关数', () => {
    const w = createWorld(setup(5));
    expect(w.phase).toBe('choose');
    expect(w.menu).toBe('route');
    const opt = w.rush!.layers[0]![1]!;
    step(w, 0, Pick.Route + 1);
    expect(w.rushPath).toEqual([1]);
    expect(w.mapId).toBe(opt.map);
    if (opt.stop) step(w, 0, Pick.Leave);
    expect(w.phase).toBe('play');
    drive(w, RUSH.first + 2);
    const foe = RUSH_FOES[w.rush!.foes[0]!];
    const hpMul = w.rushHpMul * (opt.elite ? RUSH.eliteHp : 1);
    const hps: number[] = [];
    for (let i = 0; i < w.eRush.length; i++) if (w.eRush[i] && w.eAlive[i]) hps.push(w.eHpMax[i]!);
    expect(hps.length).toBe(foe.kinds.length);
    for (const h of hps) expect(h).toBeCloseTo(RUSH.hp[0]! * foe.hpK * hpMul, 6);
    expect(w.level).toBe(RUSH.level);
  });

  it('清一关：给纸钱、喘口气后 5 张里挑 2 张，挑一张剩下的不重抽', () => {
    const x = createWorld(setup(9));
    // 一拍一拍推到第一次选卡（drive 每次从种子重起方向，所以这里自己转方向）
    let guard = 0;
    while (!(x.phase === 'choose' && x.menu === 'cards') && guard++ < 3000) {
      if (x.phase === 'choose') step(x, 0, x.menu === 'route' ? Pick.Route : Pick.Leave);
      else {
        x.hp = x.stats.hpMax;
        for (let i = 0; i < x.eRush.length; i++) if (x.eRush[i] && x.eAlive[i]) x.eHp[i] = Math.min(x.eHp[i]!, 1);
        step(x, 1 + ((guard >> 4) % 32), -1);
      }
    }
    expect(x.rushStage).toBe(1);
    expect(x.rushCoins).toBeGreaterThanOrEqual(RUSH.coins.normal);
    expect(x.choices.length).toBe(RUSH.hand);
    const elite = x.rush!.layers[0]![0]!.elite;
    expect(x.rushTake).toBe(elite ? RUSH.take.elite : RUSH.take.normal);
    const rest = x.choices.slice(1);
    step(x, 0, 0);
    expect(x.choices).toEqual(rest);
    expect(x.phase).toBe('choose');
    step(x, 0, 0);
    if (!elite) expect(x.menu).toBe('route');
  });

  it('锁住的卡留到下一手；放逐的不再出现', () => {
    const x = createWorld(setup(11));
    const toCards = (): void => {
      let g = 0;
      while (!(x.phase === 'choose' && x.menu === 'cards') && g++ < 4000) drive(x, 1, {}, { god: true, kill: true });
    };
    toCards();
    const locked = x.choices[4]!;
    step(x, 0, Pick.Lock + 4);
    expect(x.rushLocked).toEqual([locked]);
    const banned = x.choices.find((c) => c.kind === 'weapon' || c.kind === 'passive')!;
    const bi = x.choices.indexOf(banned);
    if (banned !== locked) step(x, 0, Pick.Ban + bi);
    while (x.menu === 'cards' && x.phase === 'choose') step(x, 0, x.choices.findIndex((c) => c !== locked));
    toCards();
    expect(x.choices[0]).toEqual(locked);
    if (banned !== locked) {
      expect(x.banned).toContain(banned.id);
      expect(x.choices.some((c) => c.id === banned.id)).toBe(false);
    }
  });

  it('稀有度：几级的卡升几级，新法器直接到这一级；符印进包、血葫芦加血上限', () => {
    const w = createWorld(setup(13));
    const have = w.weapons[0]!;
    const lv = have.level;
    applyRushCard(w, { kind: 'weapon', id: have.id, tier: 2 }, RUSH_API);
    expect(w.weapons[0]!.level).toBe(lv + 2);
    const hp = w.stats.hpMax;
    applyRushCard(w, { kind: 'relic', id: 'gourd', tier: 3 }, RUSH_API);
    expect(w.rushRelics).toEqual(['gourd']);
    expect(w.stats.hpMax).toBe(hp + 25);
  });

  it('换图：地形、水、冰、香炉对上新图，场上没有残留的怪和掉落，主角在中心', () => {
    const w = createWorld(setup(17));
    drive(w, 1, { route: () => Pick.Route }, {});
    if (w.phase === 'choose') step(w, 0, Pick.Leave);
    drive(w, RUSH.first + 30);
    expect(w.eCount).toBeGreaterThan(0);
    for (const map of ['bamboo', 'icelake', 'riverbank', 'temple'] as const) {
      rushEnterMap(w, map);
      expect(w.mapId).toBe(map);
      expect(w.blocks).toBe(MAPS[map].blocks);
      expect(w.water).toEqual(MAPS[map].water ?? []);
      expect(w.ice).toEqual(MAPS[map].ice ?? []);
      expect(w.incense).toEqual(MAPS[map].incense ?? []);
      expect(w.eCount).toBe(0);
      expect(w.eAlive.some((v) => v === 1)).toBe(false);
      expect(w.dAlive.some((v) => v === 1)).toBe(false);
      expect([w.x, w.y]).toEqual([ARENA.w / 2, ARENA.h / 2]);
    }
    // 竹林换出去再换回来，竹子血是满的
    rushEnterMap(w, 'bamboo');
    expect(w.blockHp.length).toBeGreaterThan(0);
    // 换完照常打
    drive(w, 300, {}, { god: true });
    expect(w.phase).not.toBe('over');
  });

  it('软限时：到点首领发狂，伤害、移速按档往上加，不判负', () => {
    const w = createWorld(setup(19));
    drive(w, 1);
    if (w.phase === 'choose') step(w, 0, Pick.Leave);
    drive(w, RUSH.first + 1);
    const i = w.eRush.findIndex((v, k) => v === 1 && w.eAlive[k] === 1);
    const dmg = w.eDmg[i]!;
    const speed = w.eSpeed[i]!;
    let rage = 0;
    drive(w, RUSH.soft + RUSH.enrage.every + 5, {}, { god: true, onTick: (x) => {
      rage = Math.max(rage, x.rushRage);
      // 首领打不死，只看发狂
      for (let k = 0; k < x.eRush.length; k++) if (x.eRush[k] && x.eAlive[k]) x.eHp[k] = x.eHpMax[k]!;
    } });
    expect(w.phase).not.toBe('over');
    expect(rage).toBe(2);
    expect(w.eAlive[i]).toBe(1);
      expect(w.eDmg[i]).toBeCloseTo(dmg * (1 + 2 * RUSH.enrage.dmg), 6);
      expect(w.eSpeed[i]).toBeCloseTo(speed * (1 + 2 * RUSH.enrage.speed), 6);
  });

  it('打通：10 关 + 终局，打倒 11 只就收工，战果全清', () => {
    const w = drive(createWorld(setup(23)), 60_000, {}, { god: true, kill: true });
    expect(w.phase).toBe('over');
    expect(w.won).toBe(true);
    expect(w.rushPath.length).toBe(RUSH.stages);
    const r = rushResult(w)!;
    expect(r).toMatchObject({ down: RUSH_TOTAL, total: RUSH_TOTAL, cleared: true, hexes: 0 });
    expect(r.ticks).toBe(w.rushEnd);
  });

  it('倒下：没有总限时，血掉光才收工；战果按打倒几只', () => {
    const w = drive(createWorld(setup(29, { danger: 4 })), 200_000);
    expect(w.phase).toBe('over');
    expect(w.won).toBe(false);
    const r = rushResult(w)!;
    expect(r.cleared).toBe(false);
    expect(r.down).toBe(w.rushDown);
  });
});

describe('连战：卡池', () => {
  const passives = (w: World): string[] => RUSH_API.pool(w).filter((p) => p.c.kind === 'passive').map((p) => p.c.id);
  it('引魂灯不进；灵芝只在手上有没进化的桃花雨时进；守夜照旧都进', () => {
    const w = createWorld(setup(5, { pool: 'all' }));
    expect(w.weapons.some((o) => o.id === 'petals')).toBe(false);
    expect(passives(w)).not.toContain('yinhun');
    expect(passives(w)).not.toContain('lingzhi');
    w.weapons.push({ ...w.weapons[0]!, id: 'petals', level: 1, evolved: false });
    expect(passives(w)).toContain('lingzhi');
    w.weapons[w.weapons.length - 1]!.evolved = true;
    expect(passives(w)).not.toContain('lingzhi');
    const v = createWorld({ seed: 5, mode: 'vigil', danger: 2, pool: 'all' });
    expect(passives(v)).toEqual(expect.arrayContaining(['yinhun', 'lingzhi']));
  });
});

describe('连战：驿站', () => {
  /** 找一条带某种驿站的种子和列 */
  function find(kind: 'rest' | 'event', event?: string): { seed: number; col: number; path: number } {
    for (let seed = 1; seed < 500; seed++) {
      const r = rushRoute(seed);
      const p = r.layers[0]!.findIndex((o) => o.stop === kind && (!event || o.event === event));
      if (p >= 0) return { seed, col: 0, path: p };
    }
    throw new Error('找不到');
  }

  it('商店：钱够才买，买了扣钱、每格（含重抽、放逐）只卖一次；满血不卖回血', () => {
    // 第 1 列不出商店：拿一条普通路改成商店
    const w = createWorld(setup(1));
    const path = w.rush!.layers[0]!.findIndex((o) => !o.elite);
    w.rush!.layers[0]![path]!.stop = 'shop';
    step(w, 0, Pick.Route + path);
    expect(w.menu).toBe('stop');
    expect(w.stop).toBe('shop');
    const heal = w.stopGoods.findIndex((g) => g.kind === 'heal');
    step(w, 0, Pick.Buy + heal);
    expect(w.stopGoods[heal]!.sold).toBe(false);
    w.rushCoins = 100;
    const ban = w.stopGoods.findIndex((g) => g.kind === 'ban');
    const bans = w.bans;
    step(w, 0, Pick.Buy + ban);
    step(w, 0, Pick.Buy + ban);
    expect(w.bans).toBe(bans + 1);
    expect(w.rushCoins).toBe(100 - RUSH.prices.ban);
    step(w, 0, Pick.Buy + heal);
    expect(w.stopGoods[heal]!.sold).toBe(false);
    expect(w.rushCoins).toBe(100 - RUSH.prices.ban);
    w.hp = w.stats.hpMax / 2;
    step(w, 0, Pick.Buy + heal);
    expect(w.stopGoods[heal]!.sold).toBe(true);
    const coins = w.rushCoins;
    step(w, 0, Pick.Buy + heal);
    expect(w.rushCoins).toBe(coins);
    step(w, 0, Pick.Leave);
    expect(w.phase).toBe('play');
  });

  it('休整：回血或一件法器升两级', () => {
    const { seed, path } = find('rest');
    const w = createWorld(setup(seed));
    step(w, 0, Pick.Route + path);
    const lv = w.weapons[0]!.level;
    step(w, 0, Pick.Rest + 1);
    expect(w.weapons[0]!.level).toBe(lv + RUSH.restLevels);
    expect(w.phase).toBe('play');
  });

  it('事件：古井许愿下一手多 2 张；无名碑放逐 +2', () => {
    const a = find('event', 'well');
    const w = createWorld(setup(a.seed));
    step(w, 0, Pick.Route + a.path);
    expect(w.stopChoices.length).toBe(2);
    step(w, 0, Pick.Event + 1);
    expect(w.rushNext.hand).toBe(2);
    let g = 0;
    while (!(w.phase === 'choose' && w.menu === 'cards') && g++ < 4000) drive(w, 1, {}, { god: true, kill: true });
    expect(w.choices.length).toBe(RUSH.hand + 2);
    const b = find('event', 'stele');
    const v = createWorld(setup(b.seed));
    const bans = v.bans;
    step(v, 0, Pick.Route + b.path);
    step(v, 0, Pick.Event);
    expect(v.bans).toBe(bans + 2);
  });
});

describe('连战：确定性', () => {
  it('同种子同选择（路线、商店、事件、休整、锁、放逐、重抽）：逐拍指纹相同', () => {
    const policy: Policy = {
      route: (w) => Pick.Route + (w.rushStage % w.rush!.layers[w.rushStage]!.length),
      stop: (w) => {
        if (w.stop === 'shop') {
          const k = w.stopGoods.findIndex((g) => !g.sold && g.price <= w.rushCoins && g.kind !== 'ban' && g.kind !== 'reroll');
          return k >= 0 ? Pick.Buy + k : Pick.Leave;
        }
        if (w.stop === 'event') return Pick.Event;
        if (w.stop === 'rest') return Pick.Rest + 1;
        return Pick.Leave;
      },
      card: (w) => (w.rerolls > 0 && w.rushStage === 2 ? Pick.Reroll : w.rushLocks > 0 && w.rushLocked.length === 0 ? Pick.Lock + w.choices.length - 1 : 0),
    };
    const run = (): number[] => {
      const out: number[] = [];
      drive(createWorld(setup(31, { rushHexes: ['fierce', 'poor'] })), 30_000, policy, { god: true, kill: true, onTick: (w) => w.tick % 60 === 0 && out.push(fingerprint(w)) });
      return out;
    };
    const a = run();
    expect(a.length).toBeGreaterThan(10);
    expect(run()).toEqual(a);
  });
});

describe('连战：录像', () => {
  it('新选择码（锁、路、买、离开、事件、休整）录像编码装得下', () => {
    const picks = [Pick.Lock + 4, Pick.Route + 2, Pick.Buy + 5, Pick.Leave, Pick.Event + 2, Pick.Rest + 6].map((choice, k) => ({ tick: k * 100, choice }));
    expect(decodePicks(encodePicks(picks))).toEqual(picks);
  });
});

describe('连战：打倒几只按关算', () => {
  it('双煞一关两只都倒了 down 只 +1；倒第一只不加', () => {
    let seed = 1;
    while (RUSH_FOES[rushRoute(seed).foes[0]!].kinds.length < 2) seed++;
    const w = createWorld(setup(seed));
    step(w, 0, Pick.Route);
    if (w.phase === 'choose') step(w, 0, Pick.Leave);
    drive(w, RUSH.first + 2);
    const slots = [...w.eRush.keys()].filter((i) => w.eRush[i] && w.eAlive[i]);
    expect(slots.length).toBe(2);
    let downs: number[] = [];
    // 一只一只打：先只压第一只的血，倒了再压第二只
    for (const i of slots) {
      for (let g = 0; g < 3000 && w.eAlive[i] && w.eRush[i]; g++) {
        w.eHp[i] = Math.min(w.eHp[i]!, 1);
        drive(w, 1, {}, { god: true });
      }
      expect(w.eRush[i]).toBe(0);
      downs = [...downs, w.rushDown];
    }
    expect(downs[0]).toBe(0);
    expect(w.rushDown).toBe(1);
    expect(rushResult(w)!.down).toBe(1);
  });
});

describe('连战：接上首领路（夜漏君、词缀、精英招式）', () => {
  const kindOf = (w: World, i: number) => ENEMIES[w.eKind[i]!]!.kind;
  const bosses = (w: World) => [...w.eRush.keys()].filter((i) => w.eRush[i] && w.eAlive[i]);
  const enter = (w: World): World => {
    step(w, 0, Pick.Route);
    if (w.phase === 'choose') step(w, 0, Pick.Leave);
    return drive(w, RUSH.first + 2);
  };

  it('终局是夜漏君，血按 YELOU；终局不吃软限时发狂', () => {
    const w = enter(createWorld(setup(31)));
    rushSkipToFinal(w, RUSH.stages);
    drive(w, 32, {}, { god: true });
    const [i] = bosses(w);
    expect(kindOf(w, i!)).toBe(RUSH.finalKind);
    expect(RUSH.finalKind).toBe('yelou');
    expect(w.eHpMax[i!]).toBeCloseTo(YELOU.hp * w.rushHpMul, 6);
    drive(w, RUSH.soft + RUSH.enrage.every * 2, {}, { god: true, onTick: (x) => {
      for (const k of bosses(x)) x.eHp[k] = x.eHpMax[k]!;
    } });
    expect(w.rushRage).toBe(0);
  });

  it('词缀生效：咒「凶」第 1 关就带词缀，抽到「铁」血 ×1.25', () => {
    let hit = false;
    for (let seed = 1; seed < 80 && !hit; seed++) {
      const w = enter(createWorld(setup(seed, { rushHexes: ['fierce'] })));
      const opt = w.rush!.layers[0]![0]!;
      for (const i of bosses(w)) {
        expect(w.eAffix[i]).not.toBe(0);
        if (!(w.eAffix[i]! & AFFIX_BIT.tough)) continue;
        const base = RUSH.hp[0]! * RUSH_FOES[w.rush!.foes[0]!].hpK * w.rushHpMul * (opt.elite ? RUSH.eliteHp : 1);
        expect(w.eHpMax[i]).toBeCloseTo(base * AFFIX_FX.tough, 6);
        hit = true;
      }
    }
    expect(hit).toBe(true);
  });

  it('精英招式伤害随关数涨：鬼市主的钱弹按 eAtk 乘', () => {
    const got: number[] = [];
    for (const k of [0, RUSH.stages - 1]) {
      const w = enter(createWorld(setup(37)));
      const i = RUSH_API.spawn(w, 'marketboss');
      const atk = RUSH.dmg[k]! / ENEMY_BY_KIND.marketboss.dmg;
      w.eAtk[i] = atk;
      const want = MARKETBOSS.dmg * atk;
      let seen = false;
      drive(w, MARKETBOSS.every[0]! + 30, {}, { god: true, onTick: (x) => {
        for (let s = 0; s < x.sAlive.length; s++) if (x.sAlive[s] && x.sDmg[s] === want) seen = true;
      } });
      expect(seen).toBe(true);
      got.push(want);
    }
    expect(got[1]!).toBeGreaterThan(got[0]!);
  });
});

describe('连战 0.39：祠堂、新事件、半程奇遇、快清连击', () => {
  /** 第 1 列挑一条普通路，改成指定驿站后走上去 */
  function at(seed: number, patch: Partial<NonNullable<World['rush']>['layers'][number][number]>, extra: Partial<Setup> = {}): World {
    const w = createWorld(setup(seed, extra));
    const path = w.rush!.layers[0]!.findIndex((o) => !o.elite);
    Object.assign(w.rush!.layers[0]![path]!, { event: undefined, ...patch });
    step(w, 0, Pick.Route + path);
    return w;
  }
  /** 推到这一关清完、到选卡（slow = 把开打时间往前挪，算没快清） */
  function clear(w: World, slow = false): void {
    let g = 0;
    while (!(w.phase === 'choose' && w.menu === 'cards') && g++ < 4000) {
      if (w.phase === 'choose') step(w, 0, w.menu === 'route' ? Pick.Route : Pick.Leave);
      else {
        w.hp = w.stats.hpMax;
        if (slow) w.rushFrom = w.tick - RUSH.coins.fastTicks - 1;
        for (let i = 0; i < w.eRush.length; i++) if (w.eRush[i] && w.eAlive[i]) w.eHp[i] = Math.min(w.eHp[i]!, 1);
        step(w, 1 + ((g >> 4) % 32), -1);
      }
    }
  }
  const bossHp = (w: World): number[] => {
    const out: number[] = [];
    for (let i = 0; i < w.eRush.length; i++) if (w.eRush[i] && w.eAlive[i]) out.push(w.eHpMax[i]!);
    return out;
  };

  it('路线图：祠堂每局 1 到 shrine.max 处，在 shrine.from 列以后、倒数第二列以前，不在精英路，一列最多一处', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = rushRoute(seed);
      const cols = r.layers.map((col) => col.filter((o) => o.stop === 'shrine').length);
      const n = cols.reduce((a, b) => a + b, 0);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(RUSH.shrine.max);
      cols.forEach((c, k) => {
        expect(c).toBeLessThanOrEqual(1);
        if (c) expect(k >= RUSH.shrine.from && k <= RUSH.stages - 2, `seed ${seed} 列 ${k}`).toBe(true);
      });
      for (const o of r.layers.flat()) if (o.stop === 'shrine') expect(o.elite).toBe(false);
    }
  });

  it('祠堂：三个不同符印、不花钱，拿一个就开打；不拿也能走', () => {
    const w = at(3, { stop: 'shrine' });
    expect(w.stop).toBe('shrine');
    expect(w.stopGoods.length).toBe(RUSH.shrine.offer);
    expect(new Set(w.stopGoods.map((g) => g.relic)).size).toBe(RUSH.shrine.offer);
    for (const g of w.stopGoods) expect(g).toMatchObject({ kind: 'relic', price: 0 });
    const coins = w.rushCoins;
    const want = w.stopGoods[1]!.relic!;
    step(w, 0, Pick.Buy + 1);
    expect(w.rushRelics).toContain(want);
    expect(w.rushCoins).toBe(coins);
    expect(w.phase).toBe('play');
    const v = at(3, { stop: 'shrine' });
    step(v, 0, Pick.Leave);
    expect(v.rushRelics.length).toBe(0);
    expect(v.phase).toBe('play');
  });

  it('庙祝签：首领有词缀就少一条；没有就给纸钱', () => {
    const mask = (w: World): number => {
      let m = 0;
      for (let i = 0; i < w.eRush.length; i++) if (w.eRush[i] && w.eAlive[i]) m |= w.eAffix[i]!;
      return m;
    };
    const ctl = at(4, { stop: 'event', event: 'lots', affixes: ['tough'] });
    step(ctl, 0, Pick.Event + 1);
    drive(ctl, RUSH.first + 2);
    expect(mask(ctl)).toBe(AFFIX_BIT.tough);
    const w = at(4, { stop: 'event', event: 'lots', affixes: ['tough'] });
    step(w, 0, Pick.Event);
    drive(w, RUSH.first + 2);
    expect(mask(w)).toBe(0);
    const v = at(4, { stop: 'event', event: 'lots', affixes: [] });
    const coins = v.rushCoins;
    step(v, 0, Pick.Event);
    expect(v.rushCoins).toBe(coins + EVENT_FX.lotsCoins);
  });

  it('渡口：这一关首领血打折，过关少挑 1 张；下一关恢复', () => {
    const a = at(6, { stop: null });
    drive(a, RUSH.first + 2);
    const w = at(6, { stop: 'event', event: 'ferry' });
    step(w, 0, Pick.Event);
    drive(w, RUSH.first + 2);
    const base = bossHp(a);
    bossHp(w).forEach((h, i) => expect(h).toBeCloseTo(base[i]! * EVENT_FX.ferryHp, 6));
    clear(w);
    const elite = w.rush!.layers[0]!.find((o) => o.stop === 'event')!.elite;
    expect(w.rushTake).toBe((elite ? RUSH.take.elite : RUSH.take.normal) - 1);
    expect(w.rushNext.cut).toBe(false);
  });

  it('打更人：押不起不收；押了快清拿回 watchWin，慢了只亏押注', () => {
    const p = at(7, { stop: 'event', event: 'watchman' });
    p.rushCoins = EVENT_FX.watchBet - 1;
    step(p, 0, Pick.Event);
    expect(p.rushCoins).toBe(EVENT_FX.watchBet - 1);
    expect(p.rushWatch).toBe(false);
    const run = (slow: boolean): number => {
      const w = at(7, { stop: 'event', event: 'watchman' });
      w.rushCoins = 20;
      step(w, 0, Pick.Event);
      expect(w.rushCoins).toBe(20 - EVENT_FX.watchBet);
      clear(w, slow);
      expect(w.rushWatch).toBe(false);
      return w.rushCoins;
    };
    const fast = run(false);
    const slow = run(true);
    expect(fast - slow).toBe(EVENT_FX.watchWin + RUSH.coins.fast);
  });

  it('走马灯：一件挪 lanternLevels 级给另一件；没法挪只能离开', () => {
    const w = createWorld(setup(8));
    const path = w.rush!.layers[0]!.findIndex((o) => !o.elite);
    Object.assign(w.rush!.layers[0]![path]!, { stop: 'event', event: 'lantern' });
    const second = rushPresets('xiaodao')[2].second!;
    applyRushCard(w, { kind: 'weapon', id: second }, RUSH_API);
    w.weapons[0]!.level = 5;
    step(w, 0, Pick.Route + path);
    const t = w.stopChoices.findIndex((c) => c.trade);
    expect(t).toBeGreaterThanOrEqual(0);
    const { from, to } = w.stopChoices[t]!.trade!;
    const lv = (id: string): number => w.weapons.find((o) => o.id === id)!.level;
    const [f0, t0] = [lv(from), lv(to)];
    step(w, 0, Pick.Event + t);
    expect(lv(from)).toBe(f0 - EVENT_FX.lanternLevels);
    expect(lv(to)).toBe(t0 + EVENT_FX.lanternLevels);
    const v = at(8, { stop: 'event', event: 'lantern' });
    expect(v.stopChoices).toEqual([{ event: 'lantern', option: 0 }]);
  });

  it('半程奇遇：第 boon.after 关挑完卡来三选一，挑完回路线图；回满血加血上限', () => {
    const w = createWorld(setup(23));
    drive(w, 60_000, {}, { god: true, kill: true, onTick: (x) => { if (x.menu === 'stop' && x.stopEvent === 'boon') x.phase = 'over'; } });
    expect(w.rushStage).toBe(RUSH.boon.after);
    w.phase = 'choose';
    expect(w.stopChoices.map((c) => c.option)).toContain(2);
    const max = w.stats.hpMax;
    w.hp = 1;
    step(w, 0, Pick.Event + w.stopChoices.findIndex((c) => c.option === 2));
    expect(w.rushBoonHp).toBe(1);
    expect(w.stats.hpMax).toBeCloseTo(max * (1 + RUSH.boon.hpMax), 6);
    expect(w.hp).toBeCloseTo(w.stats.hpMax, 6);
    expect(w.menu).toBe('route');
  });

  it('半程奇遇：法器那项升 boon.levels 级（不超满级）', () => {
    const w = createWorld(setup(23));
    drive(w, 60_000, {}, { god: true, kill: true, onTick: (x) => { if (x.menu === 'stop' && x.stopEvent === 'boon') x.phase = 'over'; } });
    w.phase = 'choose';
    const k = w.stopChoices.findIndex((c) => c.weapon);
    expect(k).toBeGreaterThanOrEqual(0);
    const id = w.stopChoices[k]!.weapon!;
    const lv = w.weapons.find((o) => o.id === id)!.level;
    step(w, 0, Pick.Event + k);
    expect(w.weapons.find((o) => o.id === id)!.level).toBe(Math.min(MAX_WEAPON_LEVEL, lv + RUSH.boon.levels));
  });

  it('快清连击：快清叠层、2 层起多纸钱、4 层起下一手多 1 张；慢一关清零', () => {
    const w = createWorld(setup(11));
    const take = (x: World): void => {
      while (x.phase === 'choose' && x.menu === 'cards') step(x, 0, 0);
    };
    clear(w);
    expect(w.rushStreak).toBe(1);
    take(w);
    const c1 = w.rushCoins;
    clear(w);
    expect(w.rushStreak).toBe(2);
    const elite = w.rushElite;
    expect(w.rushCoins - c1).toBe((elite ? RUSH.coins.elite : RUSH.coins.normal) + RUSH.coins.fast + RUSH.streak.coins);
    take(w);
    clear(w);
    take(w);
    clear(w);
    expect(w.rushStreak).toBe(RUSH.streak.handFrom);
    expect(w.choices.length).toBeGreaterThanOrEqual(RUSH.hand + 1);
    take(w);
    clear(w, true);
    expect(w.rushStreak).toBe(0);
  });

  it('强化段：按种子挑一段（三段都会出），同种子相同', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const h = rushRoute(seed).hard;
      expect([0, 1, 2]).toContain(h);
      expect(rushRoute(seed).hard).toBe(h);
      seen.add(h);
    }
    expect(seen.size).toBe(3);
  });

  it('强化段：夜漏君那一段招式间隔 ×hard.pace；五更强化滴漏改 hard.drip', () => {
    const final = (hard: 0 | 1 | 2, onTick?: (w: World) => void): { w: World; i: number } => {
      const w = createWorld(setup(31));
      (w.rush as { hard: number }).hard = hard;
      step(w, 0, Pick.Route);
      if (w.phase === 'choose') step(w, 0, Pick.Leave);
      drive(w, RUSH.first + 2);
      rushSkipToFinal(w, RUSH.stages);
      drive(w, 32, {}, { god: true, onTick });
      const i = [...w.eRush.keys()].find((k) => w.eRush[k] && w.eAlive[k])!;
      return { w, i };
    };
    const plain = final(1);
    const hard = final(0);
    expect(plain.w.eT[plain.i]! - hard.w.eT[hard.i]!).toBe(YELOU.drum.every / 2 - Math.round(YELOU.drum.every * YELOU.hard.pace) / 2);
    const low = (w: World): void => {
      for (let k = 0; k < w.eRush.length; k++) if (w.eRush[k] && w.eAlive[k] && w.eHp[k]! > w.eHpMax[k]! * 0.2) w.eHp[k] = w.eHpMax[k]! * 0.2;
    };
    const d1 = final(1, low).w;
    const d2 = final(2, low).w;
    expect(yelouDrip(d1)).toBeGreaterThan(0);
    expect(yelouDrip(d1) - yelouDrip(d2)).toBe(YELOU.drip - YELOU.hard.drip);
  });

  it('流派符印：本流派凑够 need 件，本流派法器才多效果；同一个带两个叠两次', () => {
    const w = createWorld(setup(1));
    w.weapons.length = 0;
    w.passives = {};
    const sc = SCHOOLS.talisman;
    const ws = (): WeaponStats => ({ dmg: 1, cd: 1, amount: 1, area: 1 }) as unknown as WeaponStats;
    const run = (id: (typeof sc.weapons)[number]): WeaponStats => {
      const o = ws();
      rushWeaponStats(w, id, o);
      return o;
    };
    for (const p of sc.passives.slice(0, SCHOOL_RELICS.need - 1)) w.passives[p] = 1;
    w.rushRelics = ['fubag'];
    expect(run('talisman').cd).toBe(1);
    w.passives[sc.passives[SCHOOL_RELICS.need - 1]!] = 1;
    const base = (() => {
      w.rushRelics = [];
      return run('talisman');
    })();
    w.rushRelics = ['fubag'];
    expect(run('talisman').cd).toBeCloseTo(base.cd * SCHOOL_RELICS.fubag.cd, 9);
    expect(run('bell').cd).toBe(1);
    w.rushRelics = ['fubag', 'fubag'];
    expect(run('talisman').cd).toBeCloseTo(base.cd * SCHOOL_RELICS.fubag.cd ** 2, 9);
    w.rushRelics = ['swordbox'];
    expect(run('talisman').amount).toBe(1);
  });

  it('更香：快清的下一手多 1 张；钱匣：纸钱存到 chestFrom 以上每关多 chest', () => {
    const pair = (relic: 'joss' | 'chest', coins = 0): [World, World] => {
      const a = createWorld(setup(11));
      const b = createWorld(setup(11));
      b.rushRelics.push(relic);
      for (const w of [a, b]) {
        w.rushCoins = coins;
        clear(w);
      }
      return [a, b];
    };
    const [a, b] = pair('joss');
    expect(b.choices.length - a.choices.length).toBe(1);
    const [c, d] = pair('chest', RELIC_FX.chestFrom);
    expect(d.rushCoins - c.rushCoins).toBe(RELIC_FX.chest);
    const [e, f] = pair('chest', RELIC_FX.chestFrom - 20);
    expect(f.rushCoins).toBe(e.rushCoins);
  });

  it('咒「急」：软限时改 hurrySoft', () => {
    expect(rushSoft(createWorld(setup(1)))).toBe(RUSH.soft);
    expect(rushSoft(createWorld(setup(1, { rushHexes: ['hurry'] })))).toBe(RUSH_HEX_FX.hurrySoft);
  });

  it('咒「孤」：不能锁、不能放逐；商店不卖放逐，无名碑只能摸，符印不出锁', () => {
    const w = createWorld(setup(11, { rushHexes: ['alone'] }));
    expect(w.bans).toBe(0);
    clear(w);
    expect(w.rushLocks).toBe(0);
    const before = w.choices.map((c) => c.id).join();
    step(w, 0, Pick.Lock);
    step(w, 0, Pick.Ban);
    expect(w.rushLocked.length).toBe(0);
    expect(w.banned.length).toBe(0);
    expect(w.choices.map((c) => c.id).join()).toBe(before);
    expect(at(3, { stop: 'shop' }, { rushHexes: ['alone'] }).stopGoods.some((g) => g.kind === 'ban')).toBe(false);
    expect(at(3, { stop: 'shop' }).stopGoods.some((g) => g.kind === 'ban')).toBe(true);
    expect(at(3, { stop: 'event', event: 'stele' }, { rushHexes: ['alone'] }).stopChoices.map((c) => c.option)).toEqual([1]);
    for (let seed = 1; seed <= 40; seed++) expect(at(seed, { stop: 'shrine' }, { rushHexes: ['alone'] }).stopGoods.map((g) => g.relic)).not.toContain('lock');
  });
});
