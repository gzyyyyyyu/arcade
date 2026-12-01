/** 牌桌上的临时节点和小动画（table.ts 拆分） */
import { chipPile, makeCard, setCard } from '../art.ts';
import type { Pt } from '../layout.ts';

export function place(e: HTMLElement, p: Pt): void {
  e.style.left = `${p.x}px`;
  e.style.top = `${p.y}px`;
}

export function chipNode(amount: number, cls = ''): HTMLElement {
  const d = document.createElement('div');
  d.className = `fly-chips ${cls}`;
  d.innerHTML = chipPile(amount);
  return d;
}

export function backNode(cls: string): HTMLElement {
  const c = makeCard(`${cls} fly`);
  setCard(c, null);
  return c;
}

/** 翻牌：翻到侧面时抬起一点（放大 6%），翻正时压回桌面，像从桌上掀起来，不是原地换贴图 */
export function flipIn(c: HTMLElement, ms: number): void {
  c.animate(
    [
      { transform: 'translate(-50%, -50%) rotateY(180deg) scale(1)' },
      { transform: 'translate(-50%, -50%) rotateY(90deg) scale(1.06)', offset: 0.5 },
      { transform: 'translate(-50%, -50%) rotateY(0deg) scale(1)' },
    ],
    { duration: ms, easing: 'ease-out' },
  );
}

/**
 * 临时节点从 a 飞到 b 的关键帧（相对位移，舞台坐标）。plain（省内存、减少动态效果、不认识的节点）：一段直线，缓动交给动画本身。
 * 否则沿一条微拱的弧线逐点取样（先快后慢，像扔出去再收住，动画本身用 linear）：
 * 牌从牌堆转着飞出、落位摆正；fade < 1 是飞回牌堆（弃牌、收牌），边转边缩；筹码飞到半路鼓一点。总时长不变，不拖节奏。
 */
export function flightFrames(kind: 'card' | 'chips' | 'other', a: Pt, b: Pt, fade: number, plain: boolean): Keyframe[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (plain || kind === 'other') {
    return [
      { transform: 'translate(-50%, -50%) translate(0px, 0px)', opacity: 1 },
      { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px)`, opacity: fade },
    ];
  }
  const back = fade < 1;
  const dist = Math.hypot(dx, dy);
  const lift = kind === 'chips' ? Math.min(40, 10 + dist * 0.12) : Math.min(28, dist * 0.08);
  const turn = (dx >= 0 ? 1 : -1) * (back ? 220 : 180);
  const n = 14;
  const out: Keyframe[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const e = 1 - (1 - t) ** 3;
    const u = 1 - e;
    // 二次贝塞尔：起点 0、控制点在中点上方 lift、终点 (dx, dy)
    const x = 2 * u * e * (dx / 2) + e * e * dx;
    const y = 2 * u * e * (dy / 2 - lift) + e * e * dy;
    let tf = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (kind === 'card') tf += back ? ` rotate(${(turn * e).toFixed(1)}deg) scale(${(1 - 0.35 * e).toFixed(3)})` : ` rotate(${(-turn * u).toFixed(1)}deg) scale(${(0.72 + 0.28 * e).toFixed(3)})`;
    else tf += ` scale(${(1 + 0.12 * Math.sin(Math.PI * t)).toFixed(3)})`;
    out.push({ transform: tf, opacity: 1 + (fade - 1) * e });
  }
  return out;
}

/** 转牌、河牌的慢翻：翻起来时放大一点、带一圈金光，落定后恢复；省内存、减少动态效果时退回普通翻牌 */
export function flipHot(c: HTMLElement, ms: number): void {
  if (document.documentElement.classList.contains('lowfx')) return flipIn(c, ms);
  const glow = 'drop-shadow(0 0 14px rgba(255, 214, 110, .95))';
  c.animate(
    [
      { transform: 'translate(-50%, -50%) rotateY(180deg) scale(1)', filter: 'none' },
      { transform: 'translate(-50%, -50%) rotateY(90deg) scale(1.3)', filter: glow, offset: 0.45 },
      { transform: 'translate(-50%, -50%) rotateY(0deg) scale(1.22)', filter: glow, offset: 0.75 },
      { transform: 'translate(-50%, -50%) rotateY(0deg) scale(1)', filter: 'none' },
    ],
    { duration: ms, easing: 'ease-out' },
  );
}

/** 池子收进筹码时鼓一下 */
export function bump(e: HTMLElement): void {
  e.animate([{ transform: 'translate(-50%, -50%) scale(1)' }, { transform: 'translate(-50%, -50%) scale(1.12)' }, { transform: 'translate(-50%, -50%) scale(1)' }], { duration: 300 });
}

/** 几个矩形的外框；一个都没有回 null */
export function union(rs: readonly DOMRect[]): DOMRect | null {
  if (!rs.length) return null;
  const l = Math.min(...rs.map((r) => r.left));
  const t = Math.min(...rs.map((r) => r.top));
  return new DOMRect(l, t, Math.max(...rs.map((r) => r.right)) - l, Math.max(...rs.map((r) => r.bottom)) - t);
}
