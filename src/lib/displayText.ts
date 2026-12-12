/**
 * 玩家可見文字（最後小修：介面不得露出英文代碼／程式內部名稱）
 * ============================================================
 * - 獎項代碼（SixthMan／AllNBA1／…）一律經 AWARD_LABEL_ZH 轉中文獎項名
 *   （與 artifact Phase3Pages 的 AWARD_LABEL_ZH 同一套文字，兩邊須一致）。
 * - 球員 id（如 LAL-luka-doncic）一律顯示中文名（無中文名時英文名），
 *   查不到球員時顯示「未知球員」，絕不把 id 原樣丟給玩家。
 * - 球隊 id（如 LAL）一律顯示中文隊名，查不到顯示「未知球隊」。
 * - 士氣／化學反應的比賽影響以中文說明句呈現（moraleChemistryText），
 *   不露出 avgMorale／moraleEffect／chemistryEffect 等欄位名與公式。
 * - 選秀權歸屬來源說明以玩家看得懂的中文呈現（draftPickSourceNoteZh），
 *   不露出 source／real／estimated 等內部欄位值。
 * - sanitizePlayerText：舊存檔已寫死的事件／歷史文字清洗——把已知的
 *   獎項代碼、球員 id、球隊代碼、內部欄位名換成中文顯示名。
 *   events.syncInfoEventsFromLeague 同步前會對既有文字跑一次（冪等）。
 */
import type { AwardType, League } from '../types.ts';

/** 獎項中文名（唯一來源；artifact 端 AWARD_LABEL_ZH 須與此一致）。 */
export const AWARD_LABEL_ZH: Record<AwardType, string> = {
  MVP: '年度 MVP',
  ROY: '年度最佳新秀',
  DPOY: '最佳防守球員',
  SixthMan: '最佳第六人',
  MIP: '進步最多球員',
  CoachOfYear: '年度最佳教練',
  AllNBA1: '年度第一隊',
  AllNBA2: '年度第二隊',
  AllNBA3: '年度第三隊',
  AllDefense1: '年度防守第一隊',
  AllDefense2: '年度防守第二隊',
  AllRookie1: '年度新秀第一隊',
  AllRookie2: '年度新秀第二隊',
};

export function awardLabelZh(type: string | null | undefined): string {
  if (!type) return '獎項';
  return AWARD_LABEL_ZH[type as AwardType] ?? '獎項';
}

/** 球員顯示名：中文優先、否則英文；查不到回「未知球員」（不露出 id）。 */
export function playerNameZh(league: League, playerId: string | null | undefined): string {
  if (!playerId) return '未知球員';
  const p = league.players.find((x) => x.id === playerId);
  return p ? (p.nameZh ?? p.name) : '未知球員';
}

/** 球隊顯示名：中文隊名；查不到回「未知球隊」（不露出球隊代碼）。 */
export function teamNameZh(league: League, teamId: string | null | undefined): string {
  if (!teamId) return '未知球隊';
  const t = league.teams.find((x) => x.id === teamId);
  return t ? t.nameZh : '未知球隊';
}

export interface MoraleChemistryBreakdownLike {
  avgMorale: number;
  moraleNeutral: number;
  moraleEffect: number;
  chemistry: number;
  chemistryNeutral: number;
  chemistryEffect: number;
  total: number;
}

function signedPct(v: number): string {
  const pct = v * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

/**
 * 士氣／化學反應比賽影響的中文說明句（陣容頁／球員頁共用）：
 * 「平均士氣 62（中性 55），對命中率影響 +0.8%；化學反應 58（中性 50），
 *   對命中率影響 +0.4%；合計 +1.2%」
 * 影響量是命中率修正（百分點），不是勝率，文字照實寫命中率。
 */
export function moraleChemistryText(bd: MoraleChemistryBreakdownLike): string {
  return `平均士氣 ${Math.round(bd.avgMorale)}（中性 ${bd.moraleNeutral}），`
    + `對命中率影響 ${signedPct(bd.moraleEffect)}；`
    + `化學反應 ${Math.round(bd.chemistry)}（中性 ${bd.chemistryNeutral}），`
    + `對命中率影響 ${signedPct(bd.chemistryEffect)}；`
    + `合計 ${signedPct(bd.total)}`;
}

/**
 * 選秀權歸屬來源說明（交易頁選秀權總覽用，玩家看得懂的版本；
 * 查核細節——哪 9 張、來源網站——放校準／數據說明頁，不放交易頁）。
 */
export function draftPickSourceNoteZh(): string {
  return '選秀權歸屬已逐張查核：420 張中有 411 張確認無誤，'
    + '其餘 9 張查不到可靠資料，先以原屬球隊持有估算，總覽中會標「估算」。';
}

/** 已知內部欄位名／代碼 → 中文（舊文字清洗用；長字串先換，避免部分命中）。 */
const CODE_TEXT_ZH: Array<[string, string]> = [
  ['avgMorale', '平均士氣'],
  ['moraleEffect', '士氣影響'],
  ['chemistryEffect', '化學反應影響'],
  ['moraleNeutral', '士氣中性值'],
  ['chemistryNeutral', '化學反應中性值'],
  ['simEffectCap', '影響上限'],
  ['fgDelta', '命中率修正'],
  ['SixthMan', '最佳第六人'],
  ['CoachOfYear', '年度最佳教練'],
  ['AllDefense1', '年度防守第一隊'],
  ['AllDefense2', '年度防守第二隊'],
  ['AllRookie1', '年度新秀第一隊'],
  ['AllRookie2', '年度新秀第二隊'],
  ['AllNBA1', '年度第一隊'],
  ['AllNBA2', '年度第二隊'],
  ['AllNBA3', '年度第三隊'],
  ['DPOY', '最佳防守球員'],
  ['ROY', '年度最佳新秀'],
  ['MIP', '進步最多球員'],
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 清洗一段已產生的玩家可見文字（舊存檔事件／歷史／交易紀錄）：
 * 球員 id → 中文名、球隊代碼 → 中文隊名、獎項代碼與內部欄位名 → 中文。
 * 查不到的球員 id 形狀（球隊代碼-英文名）換成「未知球員」。
 * 冪等：已是中文的文字原樣回傳。
 */
export function sanitizePlayerText(league: League, text: string): string {
  if (!text) return text;
  // 快速路徑：沒有連續英文字母就不可能含代碼／id（每日同步大量文字時免掃全名單）
  if (!/[A-Za-z]{2,}/.test(text)) return text;
  let out = text;
  // 球員 id（已知者換中文名；長 id 先換）
  const players = [...league.players].sort((a, b) => b.id.length - a.id.length);
  for (const p of players) {
    if (out.includes(p.id)) out = out.split(p.id).join(p.nameZh ?? p.name);
  }
  // 獎項代碼／內部欄位名
  for (const [code, zh] of CODE_TEXT_ZH) {
    out = out.replace(new RegExp(`\\b${escapeRegExp(code)}\\b`, 'g'), zh);
  }
  // MVP：獨立出現時換「年度 MVP」，已有「年度」前綴者不重複
  out = out.replace(/(?<!年度)\bMVP\b/g, '年度 MVP');
  // 球隊代碼（獨立單字）→ 中文隊名
  for (const t of league.teams) {
    out = out.replace(new RegExp(`\\b${escapeRegExp(t.id)}\\b`, 'g'), t.nameZh);
  }
  // 查不到的球員 id 形狀（例 LAL-luka-doncic、T1-p0）→ 未知球員
  out = out.replace(/\b[A-Z]{2,4}\d?-[a-z0-9]+(?:-[a-z0-9]+)*\b/g, '未知球員');
  return out;
}
