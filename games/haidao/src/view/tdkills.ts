/**
 * 同一拍倒下的敌人按位置扎堆（纯函数，tests/tdkills.test.ts 锁住）：一炮溅射同时打死几个 = 一堆。
 * 画面拿它做两件事：每堆只飘一个合计的击杀金（不再一串「+1」），一堆 ≥ 3 个出「三杀」这类字。
 */

export interface Kill {
  x: number;
  y: number;
  gold: number;
}

export interface KillPile {
  /** 堆的中心（成员的平均位置） */
  x: number;
  y: number;
  n: number;
  gold: number;
}

/** 两个倒下的人离第一个成员不超过 radius（世界像素）就算一堆；按传入顺序贪心分，结果确定 */
export function pileKills(kills: readonly Kill[], radius: number): KillPile[] {
  const piles: Array<KillPile & { ax: number; ay: number; sx: number; sy: number }> = [];
  const r2 = radius * radius;
  for (const k of kills) {
    const p = piles.find((q) => (q.ax - k.x) ** 2 + (q.ay - k.y) ** 2 <= r2);
    if (p) {
      p.n++;
      p.gold += k.gold;
      p.sx += k.x;
      p.sy += k.y;
    } else piles.push({ ax: k.x, ay: k.y, sx: k.x, sy: k.y, x: k.x, y: k.y, n: 1, gold: k.gold });
  }
  return piles.map((p) => ({ x: p.sx / p.n, y: p.sy / p.n, n: p.n, gold: p.gold }));
}

/** 一堆几个人时飘的字；不到 3 个没有 */
export function multiKillText(n: number): string | null {
  if (n < 3) return null;
  return n >= 6 ? '一网打尽！' : `${'三四五'[n - 3]}杀！`;
}

/** 三杀以上顿帧的最小间隔（毫秒）：大波里臼炮一秒一个三杀，每次都顿会卡成幻灯片 */
export const MULTI_STOP_GAP_MS = 3000;
