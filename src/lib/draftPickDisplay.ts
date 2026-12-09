/**
 * 選秀權顯示（階段 5 修正回合，唯一來源）
 * ============================================================
 * 交易紀錄、選秀權總覽、交易頁資料、異動紀錄顯示選秀權時一律呼叫
 * 本模組的 formatDraftPick（／附原屬球隊的 formatDraftPickWithOrigin），
 * 不得在各處自行拼字串。
 *
 * 過去的寫法有兩種毛病，皆由此修掉：
 * - `${season} 年第 ${round} 輪`：round 是數字 1／2，顯示為「第 1 輪」、
 *   「第 2 輪」，與「第一輪／第二輪」的中文寫法不一致；
 * - 介面端（artifact）以 `第 ${首／次}輪` 拼裝時，首輪字元遺失即變成
 *   「2033 年第 次輪選秀權」「2027 年第 首輪選秀權」——輪次字元不見了。
 * 本模組一律輸出「第一輪／第二輪」（不帶「第」字），例：
 * formatDraftPick({ season: 2033, round: 2 }) → '2033 年第二輪選秀權'；
 * formatDraftPick({ season: 2027, round: 1 }) → '2027 年第一輪選秀權'。
 * 保護條件有值時附加於後，例：'2027 年第一輪選秀權（前 4 順位保護）'。
 *
 * 本模組不依賴 trade.ts（純字串格式化），避免顯示層與交易規則層循環依賴；
 * trade.ts 內的 describeDraftPick 與各違規／結算文案應改為呼叫本模組
 * （見報告「整合代理待辦」；本修正回合依檔案分工不動 trade.ts）。
 */
import type { DraftPick } from '../types.ts';

/** formatDraftPick 接受的最小形狀（DraftPick 本體或其子集）。 */
export interface DraftPickLike {
  season: number;
  round: number | string;
  protection?: DraftPick['protection'];
}

/** 輪次中文：1 → '第一輪'，2 → '第二輪'；其他值回傳 null（不憑空編造輪次）。 */
export function draftPickRoundZh(round: number | string): '第一輪' | '第二輪' | null {
  const n = typeof round === 'string' ? Number(round) : round;
  if (n === 1) return '第一輪';
  if (n === 2) return '第二輪';
  return null;
}

/** 保護條件的簡短中文（無保護回傳 null）。 */
export function draftPickProtectionText(
  protection: DraftPick['protection'],
): string | null {
  if (protection === null || protection === undefined) return null;
  if (typeof protection === 'object') {
    if (protection.conveyRanges) {
      return `分段移交（${protection.conveyRanges.map((r) => `${r.low}-${r.high} 順位給 ${r.teamId}`).join('、')}）`;
    }
    if (protection.range) {
      const base = `第 ${protection.range.low}-${protection.range.high} 順位保護`;
      return protection.convertsToSecondRound ? `${base}，順延到期轉第二輪` : base;
    }
    const base = `前 ${protection.topN} 順位保護`;
    return protection.convertsToSecondRound ? `${base}，順延到期轉第二輪` : base;
  }
  // 字串寫法：可解析的前 N 順位保護（'1-4'、可帶球隊前綴 'MIN 1-5'、
  // 可帶年份 '1-5 in 2027/2028/2029'、可帶「次年不保護」
  // '1-14 in 2027, unprotected 2028'）轉為制式說法；其餘（互換池說明、
  // 次輪區間保護 '31-55'、多方條件）原樣回傳，讓顯示看得到條件文字。
  const m = protection.match(/^(?:[A-Z]{3}\s+)?1(?:-(\d+))?(?:\s+in\s+\d{4}(?:\/\d{4})*)?(?:\s*,\s*unprotected\s+\d{4})?$/);
  if (m) return `前 ${m[1] ? Number(m[1]) : 1} 順位保護`;
  return protection;
}

/**
 * 選秀權顯示（唯一來源）：
 * - '2033 年第二輪選秀權'、'2027 年第一輪選秀權'；
 * - 有保護：'2027 年第一輪選秀權（前 4 順位保護）'。
 * 輪次不明（非 1／2）時不編造輪次，只顯示年份（例：'2033 年選秀權'）；
 * 年份亦不明時回傳 '選秀權'。
 */
export function formatDraftPick(pick: DraftPickLike): string {
  const roundZh = draftPickRoundZh(pick.round);
  const season = typeof pick.season === 'number' && Number.isFinite(pick.season)
    ? Math.floor(pick.season)
    : null;
  const base = season !== null
    ? (roundZh ? `${season} 年${roundZh}選秀權` : `${season} 年選秀權`)
    : (roundZh ? `${roundZh}選秀權` : '選秀權');
  const protection = draftPickProtectionText(pick.protection ?? null);
  return protection ? `${base}（${protection}）` : base;
}

/**
 * 附原屬球隊的選秀權顯示（交易紀錄／異動紀錄用）：
 * '2033 年第二輪選秀權（原屬 SAC）'、
 * '2027 年第一輪選秀權（原屬 NOP，前 4 順位保護）'。
 * 原屬球隊不明時退回 formatDraftPick。
 */
export function formatDraftPickWithOrigin(
  pick: DraftPickLike & { originalTeamId?: string },
): string {
  const base = formatDraftPick(pick);
  if (!pick.originalTeamId) return base;
  const protection = draftPickProtectionText(pick.protection ?? null);
  // formatDraftPick 已附加保護說明，此處只補原屬球隊，避免保護文字重複。
  return protection
    ? base.replace(/（[^）]*）$/, `（原屬 ${pick.originalTeamId}，${protection}）`)
    : `${base}（原屬 ${pick.originalTeamId}）`;
}
