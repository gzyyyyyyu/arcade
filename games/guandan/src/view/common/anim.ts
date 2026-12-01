import type Phaser from 'phaser';
import { SPEED_FACTOR, getSettings } from '../store.ts';

/**
 * 动画节奏：所有时长都经过 dur() 换算（设置里的动画速度；URL anim=0 时几乎瞬间完成，冒烟用）。
 * 动画用 Promise 串起来，事件按顺序 await 播放。
 */
export const anim = {
  /** URL 参数强制的倍速（null = 跟设置走） */
  forcedSpeed: null as number | null,
  /** anim=0：所有动画 0 时长 */
  instant: false,
};

const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/**
 * 系统设了「减少动态效果」：不震屏、不放装饰粒子、主页不晃不飘（会让人晕的那几样）；
 * 牌的飞行、淡入淡出照常（它们交代牌去了哪，去掉反而看不懂），每次现查，系统里切了马上生效
 */
export function reducedMotion(): boolean {
  return motionQuery?.matches ?? false;
}

export function speed(): number {
  return anim.forcedSpeed ?? SPEED_FACTOR[getSettings().speed];
}

export function dur(ms: number): number {
  if (anim.instant) return 0;
  return Math.round(ms / speed());
}

/**
 * 兜底：动画 Promise 最多等"时长 + 500 毫秒"（按真实时间）就当播完。补间被 kill 掉、场景时钟被拖住时 onComplete 不会来，
 * 牌桌的事件队列一直 await 就卡死了（降帧时补间可能一直不走完）；宁可画面跳一下，牌局不能停。
 */
export const SETTLE_SLACK_MS = 500;

export function settle(p: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms + SETTLE_SLACK_MS);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

export function tweenP(scene: Phaser.Scene, cfg: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
  const d = typeof cfg.duration === 'number' ? dur(cfg.duration) : cfg.duration;
  const delay = typeof cfg.delay === 'number' ? dur(cfg.delay) : cfg.delay;
  const p = new Promise<void>((resolve) => {
    if (d === 0 && !cfg.yoyo && !cfg.repeat) {
      // 0 时长直接落到终值，免得补间系统多走一帧
      scene.tweens.add({ ...cfg, duration: 0, delay: 0, onComplete: () => resolve() });
      return;
    }
    const done = cfg.onComplete;
    scene.tweens.add({
      ...cfg,
      duration: d,
      delay,
      onComplete: (...args: unknown[]) => {
        (done as ((...a: unknown[]) => void) | undefined)?.(...args);
        resolve();
      },
    });
  });
  const repeat = typeof cfg.repeat === 'number' && cfg.repeat > 0 ? cfg.repeat : 0;
  const total = (typeof delay === 'number' ? delay : 0) + (typeof d === 'number' ? d : 0) * (cfg.yoyo ? 2 : 1) * (repeat + 1);
  return settle(p, total);
}

export function wait(scene: Phaser.Scene, ms: number): Promise<void> {
  const d = dur(ms);
  if (d <= 0) return Promise.resolve();
  return settle(new Promise((resolve) => scene.time.delayedCall(d, () => resolve())), d);
}

let lastScene: string | null = null;

/**
 * 场景之间不硬切：从别的场景进来（主页 ↔ 牌桌）、或 force（主页切掼蛋 / 斗地主）时从暗处淡入 220 毫秒。
 * 同一场景重开（换窗口宽度、重连快照、云存档合并后重画）和启动第一屏不淡，免得一闪一闪
 */
export function fadeInScene(scene: Phaser.Scene, force = false): void {
  const key = scene.scene.key;
  const from = lastScene;
  lastScene = key;
  const d = dur(220);
  if (d > 0 && (force || (from !== null && from !== key))) scene.cameras.main.fadeIn(d, 26, 15, 8);
}
