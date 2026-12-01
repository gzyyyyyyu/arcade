/**
 * 敌人脚下的护甲标记：人堆里一眼分出谁穿什么（布衣 / 重甲 / 木船 / 飞禽）。
 * 颜色和克制表的护甲色块同一套；红绿色弱也分得开：四种形状各不相同（圆圈、菱形、三角、十字圈），外面一道深描边。
 * 克制表的列头画同样的小图（armorMarkSvg），玩家对得上。只读状态，不进规则。
 */
import type Phaser from 'phaser';
import type { TdArmor } from '../core/td2types.ts';

export const ARMOR_LOOK: Readonly<Record<TdArmor, { color: number; css: string }>> = {
  cloth: { color: 0xb98f55, css: '#b98f55' },
  heavy: { color: 0x66737f, css: '#66737f' },
  wood: { color: 0x86562b, css: '#86562b' },
  air: { color: 0x3d9ad1, css: '#3d9ad1' },
};

const INK = 0x2b1a15;

/** 菱形、三角按路径画（每帧几百个，不新建点数组）；圆圈、十字圈用椭圆 */
function outline(g: Phaser.GameObjects.Graphics, a: TdArmor, x: number, y: number, r: number, fill: boolean): void {
  const h = r / 2;
  if (a === 'cloth' || a === 'air') {
    if (fill) g.fillEllipse(x, y, r * 2, h * 2);
    else g.strokeEllipse(x, y, r * 2, h * 2);
    return;
  }
  g.beginPath();
  if (a === 'heavy') {
    g.moveTo(x, y - h);
    g.lineTo(x + r, y);
    g.lineTo(x, y + h);
    g.lineTo(x - r, y);
  } else {
    g.moveTo(x, y - h * 1.1);
    g.lineTo(x + r, y + h * 0.8);
    g.lineTo(x - r, y + h * 0.8);
  }
  g.closePath();
  if (fill) g.fillPath();
  else g.strokePath();
}

/** 画一个标记：深色粗描边垫底，再一道彩色线，里面淡淡填一层；飞禽圈里加一个十字。k 是大小倍数（精英、首领大一圈） */
export function drawArmorMark(g: Phaser.GameObjects.Graphics, a: TdArmor, x: number, y: number, k: number, u: number): void {
  const r = 13 * k;
  const col = ARMOR_LOOK[a].color;
  g.fillStyle(col, 0.28);
  outline(g, a, x, y, r, true);
  g.lineStyle(4.5 * u, INK, 0.55);
  outline(g, a, x, y, r, false);
  g.lineStyle(2.4 * u, col, 0.95);
  outline(g, a, x, y, r, false);
  if (a === 'air') {
    const c = 8 * k;
    g.lineBetween(x - c, y, x + c, y).lineBetween(x, y - c / 2, x, y + c / 2);
  }
}

/** 界面上的同款小图（克制表列头），14 像素 */
export function armorMarkSvg(a: TdArmor): string {
  const c = ARMOR_LOOK[a].css;
  const body =
    a === 'heavy'
      ? '<path d="M7 2 L12.5 7 L7 12 L1.5 7 Z"/>'
      : a === 'wood'
        ? '<path d="M7 2 L12.5 11.5 L1.5 11.5 Z"/>'
        : a === 'air'
          ? '<circle cx="7" cy="7" r="5"/><path d="M3.5 7 H10.5 M7 3.5 V10.5"/>'
          : '<circle cx="7" cy="7" r="5"/>';
  return `<svg class="hd-armmark" width="14" height="14" viewBox="0 0 14 14" fill="${c}" fill-opacity=".3" stroke="${c}" stroke-width="2" stroke-linejoin="round">${body}</svg>`;
}
