/** 战绩页的纯逻辑：页签（总览 + 玩过的每个游戏）、局数和胜率文字。 */
import type { CareerView } from '../../api.ts';
import { num } from '../../lib/format.ts';

interface StatsTab {
  /** 'all' 或游戏 id */
  id: string;
  game: string | null;
}

/** 总览排第一，后面是玩过的游戏，按 order 给的顺序（大厅顺序）排 */
export function statsTabs(games: Record<string, CareerView>, order: (id: string) => number): StatsTab[] {
  const ids = Object.keys(games).sort((a, b) => order(a) - order(b));
  return [{ id: 'all', game: null }, ...ids.map((game) => ({ id: game, game }))];
}

/** 上过桌却没有局数：这个游戏不报局数和胜负（夜巡只报上桌），不是数据坏了 */
export const noRounds = (c: Pick<CareerView, 'n' | 'rounds'>) => c.rounds === 0 && c.n > 0;

/** 局数：不报局数的游戏写上桌几次，没打过显示破折号 */
export function roundsText(c: Pick<CareerView, 'n' | 'rounds'>): string {
  if (noRounds(c)) return `上桌 ${num(c.n)} 次`;
  return c.rounds > 0 ? num(c.rounds) : '—';
}

/** 胜率：不报胜负的游戏写"不分胜负"，没打过显示破折号 */
export function rateText(c: Pick<CareerView, 'n' | 'rounds' | 'wins'>): string {
  if (noRounds(c)) return '不分胜负';
  return c.rounds > 0 ? `${Math.round((c.wins / c.rounds) * 100)}%` : '—';
}
