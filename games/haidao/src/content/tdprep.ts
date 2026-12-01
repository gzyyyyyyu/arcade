/**
 * 守岛「整备 + 三选一」的数（DESIGN 10.4c，只在战役和海盗来袭）：每隔几波、首领波之前，等场上清空再给一段整备倒数，
 * 这时从卡池按种子抽三张挑一张。规则在 core/tdprep.ts，这里只放数。
 */

export type TdCardId = 'gold' | 'rapid' | 'skills' | 'bounty' | 'mend';

export const TD_PREP = {
  /** 第几波前整备：波号（从 0 数）是 every 的倍数，或者首领波 */
  every: 3,
  /** 清场后的整备倒数（拍，20 拍 = 1 秒） */
  ticks: 100,
  /** 该开打了场上还没清空，最多再等这么久（拍）；炮艇停在海上打不到时不至于卡住 */
  holdMax: 200,
} as const;

/** 单关的「最多等清场」（拍），覆盖 TD_PREP.holdMax。td32 首领波前的鹦鹉群绕开塔，等清场时宝藏被叼走（稳 3★ 90% → 40%），不等 */
export const TD_PREP_HOLD_BY_ID: Readonly<Record<string, number>> = { td32: 0 };

/**
 * 敌人血量（%，只在战役，海盗来袭不加）。等清场让波次不再叠着来，守方轻松了一大截，这里补回压力（td-sim 拉回共用难度线）：
 * - surge：整备后那一波 +surge%；
 * - levelPct：单关整局每一波的血量（离群关单拧，没写的 100）。
 */
export const TD_PREP_HP: { readonly surge: number; readonly levelPct: Readonly<Record<string, number>> } = {
  surge: 30,
  // td-sim 逐关调（稳 3★ 进共用难度线 ±20、新手 ≥1★ 不低于改前）；td08 雾里叼宝的等清场时没有下一波的溅射顺带打死，整关降血
  levelPct: { td08: 30, td16: 110, td19: 135, td20: 110, td21: 125, td22: 110, td23: 130, td24: 135, td25: 170, td26: 115, td27: 110, td28: 135, td29: 155, td30: 170, td32: 155, td33: 120, td34: 108, td35: 135, td36: 125 },
};

export interface TdCardDef {
  name: string;
  /** 卡上的一句（≤ 14 字，数从下面的字段拼） */
  desc: string;
}

export const TD_CARD: Readonly<Record<TdCardId, TdCardDef>> = {
  gold: { name: '补给船', desc: '立得金币' },
  rapid: { name: '加急装弹', desc: '全场塔本局攻速加快' },
  skills: { name: '养精蓄锐', desc: '英雄技能全部转好' },
  bounty: { name: '悬赏令', desc: '下一波击杀金加倍' },
  mend: { name: '找回宝藏', desc: '花金币找回 1 枚宝藏' },
};

/** 卡的数 */
export const TD_CARD_NUM = {
  /** 补给船：立得「下一波击杀金」的 goldPct% */
  goldPct: 60,
  /** 加急装弹：全场塔装填时间 × reloadPct%（可叠，本局有效） */
  reloadPct: 85,
  /** 悬赏令：下一波的击杀金 × bountyPct% */
  bountyPct: 200,
  /** 找回宝藏：花「下一波击杀金」× mendPct%（至少 mendMin） */
  mendPct: 150,
  mendMin: 120,
} as const;

/** 抽卡的池子顺序（按种子抽三张不重复的；找回宝藏只在丢过宝时进池） */
export const TD_CARD_POOL: readonly TdCardId[] = ['gold', 'rapid', 'skills', 'bounty', 'mend'];
