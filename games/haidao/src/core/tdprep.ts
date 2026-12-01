/**
 * 整备 + 三选一（DESIGN 10.4c）：只在战役和海盗来袭（s.deep 有才走），悬赏守岛、大潮、护航逐位不变。
 * - 整备波：波号是 TD_PREP.every 的倍数、或者首领波。倒数到点时场上还有敌人就等清空（最多 holdMax 拍），
 *   清空后给 TD_PREP.ticks 拍整备倒数，按种子从卡池抽三张；整备里叫波照常按剩余倒数给奖励。
 * - 挑卡（'card' 操作）只在整备倒数里、每次整备挑一张。效果记在 s.deep 上，进指纹。
 * 纯函数、整数；随机只用按「种子 + 波号」开的 sfc32 流，不碰出兵那条流。
 */
import { TD_CARD_NUM, TD_CARD_POOL, TD_PREP, TD_PREP_HOLD_BY_ID, TD_PREP_HP, type TdCardId } from '../content/tdprep.ts';
import { Rng } from './rng.ts';
import { addGold, inner, waveGold, type TdState } from './tdstate.ts';
import type { TdEvent } from './tdtypes.ts';

/** 第 w 波开打前要不要整备 */
export function prepWave(s: TdState, w: number): boolean {
  if (!s.deep || s.escort || w < 1 || w >= s.level.waves.length) return false;
  return w % TD_PREP.every === 0 || !!s.level.waves[w]?.boss;
}

/**
 * 这一波敌人的血量百分比：只在战役（单关整局的 levelPct，整备波再加 surge）；别的局 100。
 * 海盗来袭按撑住的波数给奖励、不进难度线，整备照有但不加血，免得奖励变少。
 */
export function prepHpPct(s: TdState, w: number): number {
  if (s.mode !== 'campaign' || !s.deep) return 100;
  const base = TD_PREP_HP.levelPct[s.level.id] ?? 100;
  return prepWave(s, w) ? Math.floor((base * (100 + TD_PREP_HP.surge)) / 100) : base;
}

/** 整备最多多占的时间（每个整备波最多等清场 + 整备倒数），加到一局的时限上：海盗来袭 20 波原本就贴着 8 分钟 */
export function prepExtraTicks(s: TdState): number {
  if (!s.deep || s.escort) return 0;
  let n = 0;
  for (let w = 1; w < s.level.waves.length; w++) if (prepWave(s, w)) n++;
  return n * ((TD_PREP_HOLD_BY_ID[s.level.id] ?? TD_PREP.holdMax) + TD_PREP.ticks);
}

/** 场上清空：没有活着的敌人、没有排着要出的兵 */
export function fieldClear(s: TdState): boolean {
  return inner(s).spawns.length === 0 && !s.enemies.some((e) => e.mode === 'in' || e.mode === 'out');
}

/** 正在整备（倒数没走完、下一波还没开打）：界面和机器人看这个 */
export function prepOpen(s: TdState): boolean {
  return s.deep?.prep?.wave === s.wave && s.next > s.tick;
}

/** 找回宝藏要花多少金 */
export function mendCost(s: TdState): number {
  return Math.max(TD_CARD_NUM.mendMin, Math.floor((waveGold(s.level, s.wave) * TD_CARD_NUM.mendPct) / 100));
}

/** 补给船给多少金 */
export function supplyGold(s: TdState): number {
  return Math.floor((waveGold(s.level, s.wave) * TD_CARD_NUM.goldPct) / 100);
}

/** 这张卡现在挑得了吗（找回宝藏要丢过宝、钱够） */
export function cardOk(s: TdState, id: TdCardId): boolean {
  const p = s.deep?.prep;
  if (!p || !prepOpen(s) || p.picked || !p.cards.includes(id)) return false;
  return id !== 'mend' || (s.lost > 0 && s.gold >= mendCost(s));
}

function draw(s: TdState, seed: number, w: number): TdCardId[] {
  const pool = TD_CARD_POOL.filter((c) => c !== 'mend' || s.lost > 0);
  const rng = new Rng(seed, `td-prep-${w}`);
  for (let i = 0; i < 3 && i < pool.length - 1; i++) {
    const j = i + rng.int(pool.length - i);
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, 3);
}

/**
 * 倒数到点（s.next ≤ s.tick）时调：返回 true = 这一拍先别开打（在等清场，或者刚进整备）。
 * 已经整备过这一波就放行。
 */
export function prepHolds(s: TdState, ev: TdEvent[]): boolean {
  const d = s.deep;
  if (!d || !prepWave(s, s.wave) || d.prep?.wave === s.wave) return false;
  if (!fieldClear(s) && s.tick < s.next + (TD_PREP_HOLD_BY_ID[s.level.id] ?? TD_PREP.holdMax)) return true;
  d.prep = { wave: s.wave, cards: draw(s, d.seed, s.wave) };
  s.next = s.tick + TD_PREP.ticks;
  inner(s).cdTotal = TD_PREP.ticks;
  ev.push({ type: 'prep', wave: s.wave, cards: [...d.prep.cards] });
  return true;
}

/** 挑一张卡（不合规的操作忽略） */
export function pickCard(s: TdState, ev: TdEvent[], id: TdCardId): void {
  const d = s.deep;
  if (!d?.prep || !cardOk(s, id)) return;
  d.prep.picked = id;
  const h = s.hero;
  switch (id) {
    case 'gold':
      addGold(s, supplyGold(s));
      break;
    case 'rapid':
      d.reloadPct = Math.floor(((d.reloadPct ?? 100) * TD_CARD_NUM.reloadPct) / 100);
      inner(s).stats.clear();
      break;
    case 'skills':
      h.kegReady = Math.min(h.kegReady, s.tick);
      if (h.barricadeReady !== undefined) h.barricadeReady = Math.min(h.barricadeReady, s.tick);
      if (h.hookReady !== undefined) h.hookReady = Math.min(h.hookReady, s.tick);
      break;
    case 'bounty':
      d.bountyWave = s.wave;
      break;
    case 'mend':
      s.gold -= mendCost(s);
      s.lost -= 1;
      s.vault += 1;
      break;
  }
  ev.push({ type: 'card', id });
}

/** 指纹里整备这一段（只在有 s.deep 的局里进） */
export function prepPrint(s: TdState): number[] {
  const d = s.deep;
  if (!d) return [];
  return [-41, d.prep?.wave ?? -1, d.prep?.picked ? TD_CARD_POOL.indexOf(d.prep.picked) : -1, d.reloadPct ?? 100, d.bountyWave ?? -1];
}
