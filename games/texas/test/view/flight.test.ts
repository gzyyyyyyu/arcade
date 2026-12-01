/**
 * 牌和筹码飞行的关键帧（src/view/table/nodes.ts 的 flightFrames）：落点准、发出的牌落地摆正、飞回牌堆的淡到 fade，省动效时退回一段直线。
 */
import { describe, expect, it } from 'vitest';
import { flightFrames } from '../../src/view/table/nodes.ts';

const a = { x: 600, y: 120 };
const b = { x: 300, y: 500 };
const tf = (k: Keyframe): string => String(k.transform);

describe('flightFrames', () => {
  it('发牌：从牌堆转着飞出，最后一帧正好落在 b、角度归零、原大小、不透明', () => {
    const f = flightFrames('card', a, b, 1, false);
    expect(f.length).toBeGreaterThan(10);
    expect(tf(f[0]!)).toContain('translate(0.0px, 0.0px)');
    expect(tf(f[0]!)).toMatch(/rotate\(180\.0deg\)/);
    const last = f.at(-1)!;
    expect(tf(last)).toContain('translate(-300.0px, 380.0px)');
    expect(tf(last)).toContain('rotate(0.0deg) scale(1.000)');
    expect(last.opacity).toBe(1);
  });

  it('飞回牌堆：边转边缩，透明度落到 fade', () => {
    const last = flightFrames('card', b, a, 0.4, false).at(-1)!;
    expect(tf(last)).toContain('translate(300.0px, -380.0px)');
    expect(tf(last)).toContain('scale(0.650)');
    expect(last.opacity).toBeCloseTo(0.4);
  });

  it('筹码走弧线：半路高过两端连线，落点原大小', () => {
    const f = flightFrames('chips', { x: 0, y: 0 }, { x: 200, y: 0 }, 1, false);
    const ys = f.map((k) => Number(/translate\([-\d.]+px, ([-\d.]+)px\)/.exec(tf(k))![1]));
    expect(Math.min(...ys)).toBeLessThan(-10);
    expect(ys.at(-1)).toBe(0);
    expect(tf(f.at(-1)!)).toContain('scale(1.000)');
  });

  it('省内存、减少动态效果和不认识的节点：两帧直线，不转不缩', () => {
    for (const f of [flightFrames('card', a, b, 1, true), flightFrames('other', a, b, 0.3, false)]) {
      expect(f).toHaveLength(2);
      expect(tf(f[1]!)).toBe('translate(-50%, -50%) translate(-300px, 380px)');
      expect(tf(f[1]!)).not.toContain('rotate');
    }
  });
});
