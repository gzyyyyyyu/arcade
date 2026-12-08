/**
 * 格子图和公共小工具：战斗（battle.ts）和守岛（td.ts）共用。
 * 格子是岛加一圈海滩；流场是 8 邻格 Dijkstra（直走 10 斜走 14、墙能走但贵、斜着不许从两个占格的缝里挤）。
 * 这里的结果是登陆战指纹和金标准的一部分，改动要保证逐格不变。
 * 格子占用 occ：0 空地、1 墙（能砸开）、2 别的东西（不能走）。
 * 岛能按主寨等级向四周扩 ext 圈（HQ_LEVELS.ext，只有玩家自己的岛）：一局的世界是 [-ext-BEACH, ISLAND+ext+BEACH)，
 * 格子数组按最大扩展 EXT_MAX 定长，所以同一个格子在哪个 ext 下下标都一样；判边界一律带局的 ext。
 */
import { BEACH, EXT_MAX, ISLAND, UNIT } from './types.ts';

const OFF = BEACH + EXT_MAX;
export const GRID = ISLAND + 2 * OFF;
export const INF = 0x3fffffff;
/** 堆里把（代价, 格子下标）打成一个数：代价 × PACK + 下标；PACK 要大于格子数，排序才和先比代价再比下标一样 */
const PACK = 2048;
const NEIGHBORS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 10], [0, 1, 10], [-1, 0, 10], [0, -1, 10],
  [1, 1, 14], [-1, 1, 14], [-1, -1, 14], [1, -1, 14],
];
/** NEIGHBORS 拆成三列给热循环用（前 4 个是直走） */
const DX = NEIGHBORS.map((v) => v[0]);
const DY = NEIGHBORS.map((v) => v[1]);
const STEP = NEIGHBORS.map((v) => v[2]);

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : Math.min(v, hi);
}

/** 两点距离的平方 */
export function d2(ax: number, ay: number, bx: number, by: number): number {
  return (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
}

/** 点到线段距离的平方（整数近似：投影比例按千分之一取整） */
export function segD2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const L = vx * vx + vy * vy;
  if (L === 0) return d2(px, py, ax, ay);
  let k = Math.floor((((px - ax) * vx + (py - ay) * vy) * 1000) / L);
  k = k < 0 ? 0 : Math.min(k, 1000);
  return d2(px, py, ax + Math.floor((vx * k) / 1000), ay + Math.floor((vy * k) / 1000));
}

/** 格子在这一局的世界里（岛加海滩）；ext 是岛扩了几圈 */
export function inGrid(ext: number, cx: number, cy: number): boolean {
  const lo = -BEACH - ext;
  const hi = ISLAND + BEACH + ext;
  return cx >= lo && cy >= lo && cx < hi && cy < hi;
}

/** 格子在岛上（不含海滩） */
export function inIsle(ext: number, cx: number, cy: number): boolean {
  return cx >= -ext && cy >= -ext && cx < ISLAND + ext && cy < ISLAND + ext;
}

export function cellIdx(cx: number, cy: number): number {
  const x = cx + OFF < 0 ? 0 : cx + OFF >= GRID ? GRID - 1 : cx + OFF;
  const y = cy + OFF < 0 ? 0 : cy + OFF >= GRID ? GRID - 1 : cy + OFF;
  return y * GRID + x;
}

export function cellOf(x: number, y: number): number {
  return cellIdx(Math.floor(x / UNIT), Math.floor(y / UNIT));
}

/** 格子中心（单位） */
export function cellX(idx: number): number {
  return ((idx % GRID) - OFF) * UNIT + UNIT / 2;
}
export function cellY(idx: number): number {
  return (Math.floor(idx / GRID) - OFF) * UNIT + UNIT / 2;
}

/** 小根堆：元素是（代价, 格子下标）打成的数 */
function heapOf(): { push: (v: number) => void; pop: () => number; size: () => number } {
  const heap: number[] = [];
  return {
    size: () => heap.length,
    push(v) {
      heap.push(v);
      let i = heap.length - 1;
      while (i > 0) {
        const par = (i - 1) >> 1;
        if ((heap[par] as number) <= v) break;
        heap[i] = heap[par] as number;
        i = par;
      }
      heap[i] = v;
    },
    pop() {
      const top = heap[0] as number;
      const last = heap.pop() as number;
      if (heap.length > 0) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && (heap[c + 1] as number) < (heap[c] as number)) c++;
          if ((heap[c] as number) >= last) break;
          heap[i] = heap[c] as number;
          i = c;
        }
        heap[i] = last;
      }
      return top;
    },
  };
}

/** 斜着从 (cx,cy) 走 (ox,oy) 会不会从两个占格的缝里挤 */
function squeezed(occ: ArrayLike<number>, cx: number, cy: number, ox: number, oy: number): boolean {
  return ox !== 0 && oy !== 0 && ((occ[cellIdx(cx + ox, cy)] ?? 0) > 0 || (occ[cellIdx(cx, cy + oy)] ?? 0) > 0);
}

/** Dijkstra 主循环：从堆里已有的格往外松弛到底 */
function spread(
  dist: Int32Array,
  heap: ReturnType<typeof heapOf>,
  occ: ArrayLike<number>,
  ext: number,
  blocked: (idx: number) => boolean,
  stepMul: (idx: number) => number,
): void {
  // 热循环：邻格下标直接加偏移（邻格在界内时不会被 cellIdx 夹边，两种算法逐格一样）
  const lo = -BEACH - ext;
  const hi = ISLAND + BEACH + ext;
  while (heap.size() > 0) {
    const top = heap.pop();
    const idx = top % PACK;
    const d = Math.floor(top / PACK);
    if (d > (dist[idx] as number)) continue;
    const cx = (idx % GRID) - OFF;
    const cy = Math.floor(idx / GRID) - OFF;
    for (let k = 0; k < 8; k++) {
      const ox = DX[k] as number;
      const oy = DY[k] as number;
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < lo || ny < lo || nx >= hi || ny >= hi) continue;
      const n = idx + ox + oy * GRID;
      if (blocked(n)) continue;
      if (k >= 4 && ((occ[idx + ox] as number) > 0 || (occ[idx + oy * GRID] as number) > 0)) continue;
      const nd = d + (STEP[k] as number) * stepMul(n);
      if (nd < (dist[n] as number)) {
        dist[n] = nd;
        heap.push(nd * PACK + n);
      }
    }
  }
}

/**
 * 流场的通用核心：seeds 回调里调 seed(idx) 放终点（先放先入堆）；blocked 判能不能走；
 * stepMul 是进入该格的代价倍数（普通格 1）。守岛（flowField）和登陆战（battle.ts）各给自己的判法。
 */
export function flowFrom(
  occ: ArrayLike<number>,
  ext: number,
  seeds: (seed: (idx: number) => void) => void,
  blocked: (idx: number) => boolean,
  stepMul: (idx: number) => number,
): Int32Array {
  const dist = new Int32Array(GRID * GRID).fill(INF);
  const heap = heapOf();
  seeds((idx) => {
    if (blocked(idx) || dist[idx] === 0) return;
    dist[idx] = 0;
    heap.push(idx);
  });
  spread(dist, heap, occ, ext, blocked, stepMul);
  return dist;
}

/**
 * 一些格刚变空（建筑被打掉）后就地更新 flowFrom 算出的流场，结果和用新的 occ 整张重算逐格相同。
 * 为什么只看这些格和它们的 8 个邻格：格变空只会让路变短——这格能走了或不贵了（进它的边变便宜），
 * 斜着贴它走的缝解禁了（解禁的斜边两头都是它的邻格）；别的边都没变。所以只重算这些格的入边，
 * 变短的再按 Dijkstra 往外传。isSeed 和 flowFrom 的 seeds 是同一组终点格。
 */
export function flowRelax(
  dist: Int32Array,
  occ: ArrayLike<number>,
  ext: number,
  freed: readonly number[],
  isSeed: (idx: number) => boolean,
  blocked: (idx: number) => boolean,
  stepMul: (idx: number) => number,
): void {
  const heap = heapOf();
  const relaxInto = (vx: number, vy: number): void => {
    if (!inGrid(ext, vx, vy)) return;
    const v = cellIdx(vx, vy);
    if (blocked(v)) return;
    let best = isSeed(v) ? 0 : (dist[v] as number);
    for (const [ox, oy, base] of NEIGHBORS) {
      const ux = vx - ox;
      const uy = vy - oy;
      if (!inGrid(ext, ux, uy)) continue;
      const du = dist[cellIdx(ux, uy)] as number;
      if (du >= INF || squeezed(occ, ux, uy, ox, oy)) continue;
      const nd = du + base * stepMul(v);
      if (nd < best) best = nd;
    }
    if (best < (dist[v] as number)) {
      dist[v] = best;
      heap.push(best * PACK + v);
    }
  };
  for (const r of freed) {
    const rx = (r % GRID) - OFF;
    const ry = Math.floor(r / GRID) - OFF;
    relaxInto(rx, ry);
    for (const [ox, oy] of NEIGHBORS) relaxInto(rx + ox, ry + oy);
  }
  spread(dist, heap, occ, ext, blocked, stepMul);
}

/**
 * 到一组终点格的代价流场。wallCost：墙格的代价倍数；0 表示墙不能走（英雄）。
 * 终点格本身被占（宝藏箱、障碍）时，改用它四周能站的格做终点。
 */
export function flowField(occ: Uint8Array, ext: number, goals: number[], wallCost: number): Int32Array {
  const blocked = (idx: number): boolean => {
    const o = occ[idx] ?? 0;
    return o === 2 || (o === 1 && wallCost === 0);
  };
  return flowFrom(
    occ,
    ext,
    (seed) => {
      for (const g of goals) {
        if (!blocked(g)) {
          seed(g);
          continue;
        }
        const gx = (g % GRID) - OFF;
        const gy = Math.floor(g / GRID) - OFF;
        for (const [ox, oy] of NEIGHBORS) if (inGrid(ext, gx + ox, gy + oy)) seed(cellIdx(gx + ox, gy + oy));
      }
    },
    blocked,
    (n) => ((occ[n] ?? 0) === 1 ? wallCost : 1),
  );
}

/** 下一步该走的格（流场里最低的邻格）；已经在终点或没有路时返回 -1 */
export function nextCell(occ: ArrayLike<number>, ext: number, f: Int32Array, x: number, y: number): number {
  const cx = Math.floor(x / UNIT);
  const cy = Math.floor(y / UNIT);
  const here = f[cellIdx(cx, cy)] as number;
  if (here === 0) return -1;
  let best = -1;
  let bestD = here;
  for (const [ox, oy] of NEIGHBORS) {
    const nx = cx + ox;
    const ny = cy + oy;
    if (!inGrid(ext, nx, ny)) continue;
    if (squeezed(occ, cx, cy, ox, oy)) continue;
    const n = cellIdx(nx, ny);
    const d = f[n] as number;
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}
