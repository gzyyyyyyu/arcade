/**
 * 守岛「一点就成」：
 * - 点空木台弹造塔转盘（复用基地的操作环 RingMenu：靠边整圈内收、钮 48 像素），点哪座就造哪座，不开半屏面板、不暂停；
 *   推荐的那座描金，钱不够的灰着、点了说还差多少；「详情」开原来的造塔面板（介绍、射程、克制、水手营）。
 * - 钱够升阶时塔头上出「↑ 价」小牌，点一下直接升；3 阶还没选路线时出「路线」小牌，点开塔面板选分叉。
 * 只发和面板同样的操作（build / up），规则核心不知道这一层。
 */
import type { TdScene } from './TdScene.ts';
import { RingMenu, RING_ICON, type RingItem } from './ringmenu.ts';
import { BUILDINGS } from '../content/index.ts';
import { tdBuildBlock, tdUpCost, type TdTowerKind } from '../core/index.ts';
import { tdRuleBlock } from '../core/tdquery.ts';
import { campAt } from '../core/tdcamp.ts';
import { UNIT } from '../core/types.ts';
import { sfx } from './audio/sfx.ts';
import { buildSound, upgradeSound } from './audio/pick.ts';
import { el } from './ui.ts';
import { towerIcon, openerLeft, pendingTier } from './td-ui.ts';
import { act } from './tdinput.ts';
import { closeSheet, showSlot, wreckOf } from './tdsheet.ts';
import { twoSteps, toCss } from './tdpadguide.ts';
import { W, TEMP_KINDS, buildCost } from './tdcommon.ts';
import { ftx } from './tdhud.ts';
import { measureInsets } from './camfit.ts';

/** 塔头小牌离台子中心最多抬多高（世界像素）：3 阶塔最高约这么高 */
const CHIP_MAX_LIFT = 110;

/** 塔头小牌：升阶（钱够）或选路线（3 阶没选分叉） */
interface Chip {
  b: HTMLButtonElement;
  sig: string;
  x: number;
  y: number;
}

export class TdQuick {
  readonly ring: RingMenu;
  /** 转盘开在哪块木台（-1 没开） */
  slot = -1;
  private readonly chips = new Map<number, Chip>();
  private readonly bs: TdScene;

  constructor(bs: TdScene) {
    this.bs = bs;
    this.ring = new RingMenu(bs.ui, () => visibleArea(bs));
  }

  /** 这块台能直接用转盘造吗：空台、没沉船、没被挑战或英雄 / 敌人挡着；不能的走原来的面板（面板会说清为什么） */
  canRing(i: number): boolean {
    const s = this.bs.s;
    const sl = s.slots[i];
    if (!sl || sl.tower >= 0 || wreckOf(this.bs, sl) || campAt(s, i)) return false;
    return !tdRuleBlock(s, i) && tdBuildBlock(s, i) === null;
  }

  openRing(i: number): void {
    const bs = this.bs;
    const s = bs.s;
    closeSheet(bs);
    sfx('tap');
    const can = new Set<TdTowerKind>(s.unlocked);
    const after = twoSteps(bs);
    const step = after && !after.up && after.slot === i ? after : bs.next?.step;
    const rec = openerLeft(s) ? s.level.opener?.find((o) => o.slot === i)?.kind : step && !step.up ? step.kind : undefined;
    const items: RingItem[] = TEMP_KINDS.filter((k) => can.has(k)).map((k) => {
      const cost = buildCost(s, i, k);
      const short = s.gold < cost;
      return {
        id: `build-${k}`,
        kind: k,
        cls: `hd-tdq-build${k === rec ? ' rec' : ''}`,
        label: String(cost),
        icon: '',
        img: towerIcon(k, 2, 30),
        off: short,
        onTap: () => this.build(i, k),
      };
    });
    items.push({ id: 'info', label: '详情', icon: RING_ICON.info, cls: 'hd-tdq-info', onTap: () => showSlot(bs, i) });
    this.ring.open(i, items);
    this.slot = i;
    this.ring.button('info')?.setAttribute('title', '塔的介绍、射程和克制');
    for (const k of TEMP_KINDS) {
      const b = this.ring.button(`build-${k}`);
      if (!b) continue;
      b.title = `${BUILDINGS[k].name}（${buildCost(s, i, k)} 金）`;
      // 压着 / 悬停：地上画这座塔 1 阶的射程圈（和面板的塔卡一样）
      const on = (): void => {
        bs.previewKind = k;
      };
      const off = (): void => {
        if (bs.previewKind === k) bs.previewKind = null;
      };
      b.addEventListener('pointerenter', on);
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerleave', off);
      b.addEventListener('pointercancel', off);
    }
    this.follow();
  }

  closeRing(): void {
    if (this.slot < 0) return;
    this.ring.close();
    this.slot = -1;
    this.bs.previewKind = null;
  }

  private build(i: number, k: TdTowerKind): void {
    const bs = this.bs;
    const s = bs.s;
    const cost = buildCost(s, i, k);
    if (s.gold < cost) {
      sfx('error');
      const sl = s.slots[i]!;
      const w = W((sl.x + 1) * UNIT, (sl.y + 1) * UNIT);
      ftx(bs, w.x, w.y - 30, `还差 ${cost - s.gold} 金`, '#ff9a8a', 15);
      return;
    }
    sfx(buildSound(false));
    act(bs, { type: 'build', slot: i, kind: k });
    this.closeRing();
  }

  private up(i: number): void {
    const bs = this.bs;
    const s = bs.s;
    const t = s.towers.find((q) => q.id === s.slots[i]?.tower);
    if (!t) return;
    const tier = t.tier ?? Math.min(3, (s.slots[i]?.ups ?? 0) + 1);
    if (s.gold < tdUpCost(t.kind, tier - 1)) return;
    sfx(upgradeSound(tier >= 2));
    act(bs, { type: 'up', slot: i });
  }

  /** 每帧调：转盘跟着木台走；塔头小牌按钱和阶增删、跟着塔走 */
  frame(): void {
    this.follow();
    this.syncChips();
  }

  private follow(): void {
    const bs = this.bs;
    if (this.slot < 0) return;
    if (!this.canRing(this.slot) || bs.s.over || bs.sheet) return this.closeRing();
    const sl = bs.s.slots[this.slot]!;
    const w = W((sl.x + 1) * UNIT, (sl.y + 1) * UNIT);
    const p = toCss(bs, w.x, w.y);
    const o = bs.ui.getBoundingClientRect();
    this.ring.follow(p.x - o.left, p.y - o.top);
  }

  private syncChips(): void {
    const bs = this.bs;
    const s = bs.s;
    // 面板、转盘开着，技能瞄准中，或者打完了：小牌全收起，别挡着要点的东西
    const hide = s.over || bs.sheet !== null || this.slot >= 0 || bs.mode !== 'none';
    const want = new Map<number, string>();
    if (!hide) {
      s.slots.forEach((sl, i) => {
        const t = sl.tower >= 0 ? s.towers.find((q) => q.id === sl.tower) : undefined;
        if (!t || campAt(s, i)) return;
        const tier = t.tier ?? Math.min(3, sl.ups + 1);
        if (tier >= 3) {
          if (pendingTier(t.kind, t.level, t.branch)) want.set(i, 'route');
          return;
        }
        const cost = tdUpCost(t.kind, tier - 1);
        if (cost >= 0 && s.gold >= cost) want.set(i, `up|${cost}|${tier}`);
      });
    }
    for (const [i, c] of this.chips) {
      if (want.get(i) === c.sig) continue;
      c.b.remove();
      this.chips.delete(i);
    }
    const o = bs.ui.getBoundingClientRect();
    for (const [i, sig] of want) {
      let c = this.chips.get(i);
      if (!c) {
        c = { b: this.chip(i, sig), sig, x: Number.NaN, y: Number.NaN };
        this.chips.set(i, c);
      }
      const sl = s.slots[i]!;
      const t = s.towers.find((q) => q.id === sl.tower);
      const im = t ? bs.tsp.get(t.id)?.img : undefined;
      const w = W((sl.x + 1) * UNIT, (sl.y + 1) * UNIT);
      // 牌子挂在塔图的头顶（塔高矮不一，按图的上沿）；图还没建好时按台子中心往上一截。
      // 驻守塔的图上方留着旗和光的空白，上沿离塔身很远：最高只到台子中心往上 CHIP_MAX_LIFT
      const top = im ? Math.max(im.getBounds().top, w.y - CHIP_MAX_LIFT) : w.y - 60;
      const p = toCss(bs, w.x, top);
      // 塔在屏外不挂牌；贴边时牌子往里收，不被屏幕切掉
      const half = c.b.offsetWidth / 2 || 22;
      const rx = Math.round(p.x - o.left);
      const y = Math.round(p.y - o.top);
      const out = rx < 0 || rx > o.width || y < 0 || y > o.height;
      const x = out ? -1 : Math.min(o.width - half - 4, Math.max(half + 4, rx));
      if (x === c.x && y === c.y) continue;
      c.x = x;
      c.y = y;
      c.b.style.display = out ? 'none' : '';
      c.b.style.left = `${x}px`;
      c.b.style.top = `${y}px`;
    }
  }

  private chip(i: number, sig: string): HTMLButtonElement {
    const route = sig === 'route';
    const b = el('button', `hd-tdq-chip${route ? ' route' : ''}`, undefined, this.bs.ui);
    b.type = 'button';
    b.dataset.slot = String(i);
    const face = el('span', 'hd-tdq-face', undefined, b);
    if (route) {
      face.textContent = '路线';
      b.title = '选这座塔的路线（分叉）';
    } else {
      const [, cost, tier] = sig.split('|');
      el('b', '', '↑', face);
      face.append(cost!);
      b.title = `升到 ${Number(tier) + 1} 阶（${cost} 金）`;
    }
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (route) showSlot(this.bs, i);
      else this.up(i);
    });
    return b;
  }

  destroy(): void {
    this.closeRing();
    for (const c of this.chips.values()) c.b.remove();
    this.chips.clear();
  }
}

/** 转盘能摆的地方：顶部条以下、底部（侧边）操作区以内（CSS 像素，相对界面根）；和镜头构图同一份量法 */
function visibleArea(bs: TdScene): { l: number; r: number; t: number; b: number } {
  const o = bs.ui.getBoundingClientRect();
  const m = measureInsets(bs.ui, o.width, o.height);
  return { l: m.left + 4, r: o.width - m.right - 4, t: m.top + 4, b: o.height - m.bottom - 4 };
}
