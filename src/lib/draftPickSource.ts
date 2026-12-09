/**
 * 選秀權來源標示（階段 5 修正回合）
 * ============================================================
 * 每張選秀權的 source 欄位（見 types.ts DraftPick.source）：
 * - 'real'：RealGM 查核確認。研究檔 draft-picks-2026-27.json
 *   （RealGM NBA Future Drafts Detailed，2026-12-09 查核，首輪／次輪
 *   各 210/210 格）有該原屬球隊此年份此輪次的條目——含自家未交易、
 *   直接取得、條件／互換池，以及聯盟沒收的 5 張（IND 2029 首輪、
 *   LAC 2030–2033 首輪，沒收本身亦經查核確認）。
 * - 'estimated'：研究檔完全沒提及該原屬球隊此年份此輪次的選秀權
 *   （共 9 格，見 DRAFT_PICK_NO_DATA_SLOTS），或舊存檔缺 source 欄位
 *   時的預設。9 格維持預設原屬持有，勿自編歸屬。
 *
 * 注意「無資料」與「查核確認無持有」不同：研究檔某隊某年某輪持有為
 * 空陣列，是查核後確認該隊該年該輪無選秀權（已交易出／被沒收／在池中
 * 分不到），不是缺資料；只有原屬球隊在該（年份、輪次）完全沒出現的
 * 9 格才是研究缺口。
 *
 * 本模組為純函式（不寫回聯盟），供 trade.ts 的 normalizeDraftPick
 * （舊存檔預設）與 applyDraftPickOwnershipToPicks（套用歸屬時同步
 * 寫入 source）呼叫——依檔案分工，本修正回合不動 trade.ts，呼叫端
 * 接線見報告「整合代理待辦」。
 */
import type { DraftPickOwnershipData } from './trade.ts';

/** 選秀權來源。 */
export type DraftPickSource = 'real' | 'estimated';

/**
 * 研究缺口：研究檔完全沒提及該原屬球隊選秀權的 9 格
 * （2026-12-09 全量查核，首輪 3 格、次輪 6 格）。
 * 格式：`${原屬球隊} ${年份} R${輪次}`。
 * 此清單亦寫入研究檔 meta.noDataSlots（見 draft-picks-2026-27.json）。
 */
export const DRAFT_PICK_NO_DATA_SLOTS: readonly string[] = [
  'WAS 2029 R1',
  'TOR 2031 R1',
  'TOR 2033 R1',
  'PHI 2028 R2',
  'CHI 2029 R2',
  'ORL 2029 R2',
  'ATL 2033 R2',
  'BOS 2032 R2',
  'BOS 2033 R2',
] as const;

/** 研究缺口的鍵（`${原屬球隊}-${年份}-R${輪次}`），供快速比對。 */
export function draftPickNoDataSlotKey(
  originalTeamId: string,
  season: number,
  round: 1 | 2,
): string {
  return `${originalTeamId}-${season}-R${round}`;
}

/** 是否為 9 格研究缺口之一。 */
export function isDraftPickNoDataSlot(
  originalTeamId: string,
  season: number,
  round: 1 | 2,
): boolean {
  return (DRAFT_PICK_NO_DATA_SLOTS as readonly string[]).includes(
    `${originalTeamId} ${season} R${round}`,
  );
}

/** 研究檔的舊球隊代碼 → 專案代碼（RealGM 用 UTH／BRK，專案用 UTA／BKN）。 */
function normalizeOwnershipTeamCode(code: string): string {
  if (code === 'UTH') return 'UTA';
  if (code === 'BRK') return 'BKN';
  return code;
}

/**
 * 依研究檔判定某支選秀權的來源（純函式）：
 * 研究檔該（年份、輪次）任一條目的 origin 包含該原屬球隊 → 'real'；
 * 完全沒提及 → 'estimated'（研究缺口）。
 * 判定規則與 trade.ts ownershipTargetFor 的 mentioning 過濾一致
 * （origin 以 '/' 拆分後比對，代碼先正規化）。
 */
export function draftPickSourceFor(
  originalTeamId: string,
  season: number,
  round: 1 | 2,
  ownership: DraftPickOwnershipData,
): DraftPickSource {
  const normOriginal = normalizeOwnershipTeamCode(originalTeamId);
  for (const teamKey of Object.keys(ownership)) {
    const years = ownership[teamKey] ?? {};
    const rounds = years[String(season)] ?? {};
    const entries = rounds[String(round)] ?? [];
    for (const e of entries) {
      const origins = e.origin.split('/').map(normalizeOwnershipTeamCode);
      if (origins.includes(normOriginal)) return 'real';
    }
  }
  return 'estimated';
}

/**
 * 舊存檔／外部資料的 source 正規化（唯一預設規則）：
 * 值為 'real'／'estimated' 時原樣保留；其餘（缺失、非法值）一律補
 * 'estimated' 並標示——舊存檔缺欄位不代表查核確認過，不得預設為 'real'，
 * 也不破壞舊存檔（只補欄位，不改歸屬／狀態）。
 */
export function normalizeDraftPickSource(raw: unknown): DraftPickSource {
  return raw === 'real' || raw === 'estimated' ? raw : 'estimated';
}

/**
 * 單張選秀權的 source 讀取（含舊存檔預設）：
 * 有合法 source 者回傳該值；缺失／非法者回傳 'estimated'。
 */
export function draftPickSourceOf(pick: { source?: unknown } | null | undefined): DraftPickSource {
  return normalizeDraftPickSource(pick?.source);
}
