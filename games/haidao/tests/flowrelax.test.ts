/**
 * 流场就地更新（grid.flowRelax）和整张重算（flowFrom）逐格相同：登陆战打掉建筑后只更新空出来的格，指纹不能因此变。
 */
import { describe, expect, it } from 'vitest';
import { GRID, cellIdx, flowFrom, flowRelax, inGrid } from '../src/core/grid.ts';
import { ISLAND } from '../src/core/types.ts';

/** 测试里自己的小随机数（线性同余），只为造随机岛 */
function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 0x100000000;
  };
}

describe('流场就地更新', () => {
  it('随机岛上一格一格、一块一块打掉，和整张重算逐格相同', () => {
    const ext = 2;
    for (let seed = 1; seed <= 12; seed++) {
      const rnd = lcg(seed);
      // occ：0 空地、1 墙、2 硬建筑；按 2×2 块和单格墙随机摆
      const occ = new Int16Array(GRID * GRID);
      const blocks: number[][] = [];
      for (let k = 0; k < 60; k++) {
        const x = Math.floor(rnd() * ISLAND);
        const y = Math.floor(rnd() * ISLAND);
        const wall = rnd() < 0.5;
        const cells = wall ? [cellIdx(x, y)] : [cellIdx(x, y), cellIdx(x + 1, y), cellIdx(x, y + 1), cellIdx(x + 1, y + 1)];
        blocks.push(cells);
        for (const c of cells) occ[c] = wall ? 1 : 2;
      }
      const tx = 10;
      const ty = 10;
      const seedCell = (n: number): boolean => {
        const cx = (n % GRID) - (GRID - ISLAND) / 2;
        const cy = Math.floor(n / GRID) - (GRID - ISLAND) / 2;
        const ring = cx >= tx - 1 && cx <= tx + 2 && cy >= ty - 1 && cy <= ty + 2;
        const inside = cx >= tx && cx < tx + 2 && cy >= ty && cy < ty + 2;
        return ring && !inside && inGrid(ext, cx, cy);
      };
      const blocked = (n: number): boolean => occ[n] === 2;
      const mul = (n: number): number => ((occ[n] ?? 0) > 0 ? 7 : 1);
      const full = (): Int32Array =>
        flowFrom(
          occ,
          ext,
          (put) => {
            for (let n = 0; n < GRID * GRID; n++) if (seedCell(n)) put(n);
          },
          blocked,
          mul,
        );
      const dist = full();
      // 单数种子每打掉一块就更新；双数种子攒几块再一起更新（登陆战里流场要等有兵用时才更新）
      const every = seed % 2 === 1 ? 1 : 1 + (seed % 5);
      let pending: number[] = [];
      blocks.forEach((cells, k) => {
        const freed = cells.filter((c) => occ[c] !== 0);
        for (const c of freed) occ[c] = 0;
        pending.push(...freed);
        if ((k + 1) % every !== 0 && k !== blocks.length - 1) return;
        flowRelax(dist, occ, ext, pending, seedCell, blocked, mul);
        pending = [];
        const want = full();
        expect(dist.findIndex((v, i) => v !== want[i])).toBe(-1);
      });
    }
  });
});
