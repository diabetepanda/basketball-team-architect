/**
 * 交易規則模組（階段 5）
 * ============================================================
 * 只做「合法性」，不管價值判斷（AI 估價／接受與否是另一模組的事）。
 *
 * 規則來源：2023 CBA 基本款，無 apron（依任務書）。
 * 數值全部放 BALANCE.trade（見 src/config.ts）；以下數字是「待查核的初值」，
 * 研究員查核後按研究檔修正並註明來源，不得在程式各處寫死。
 *
 * 涵蓋：
 * - 薪資匹配：有薪資空間的隊伍，交易後薪資不超過薪資帽即可直接吸收；
 *   超帽隊伍換入上限分級（換出 $0–$7.5M：200%＋$25 萬；$7.5M–$29M：
 *   換出＋$750 萬；$29M 以上：125%＋$25 萬）；超稅隊伍一律 125%＋$25 萬。
 *   換入／換出以當季年薪計。
 * - TPE（交易特例）：可用來吸收別隊球員（吸收額度 ≤ TPE 金額），不能與
 *   其他球員薪資合併使用（TPE 吸收的部分不計入薪資匹配，剩餘部分才按換出
 *   薪資算匹配；絕不把 TPE 額度加進換出薪資），也不能用來簽自由球員。
 * - 名單限制：例行賽 14–15 人標準；休賽期最多 21 人。
 * - 交易限制：剛簽約自由球員（簽約後 3 個月或 12 月 15 日，取較晚者）、
 *   剛交易來的球員 60 天內不得與其他球員合併換出、剛續約加薪 ≥20% 者
 *   6 個月內不得交易、不可交易條款（no-trade clause）、交易截止日後
 *   到總冠軍賽結束前不得交易。
 * - Stepien 規則：交易後任一隊不得連續兩年沒有第一輪選秀權。
 * - 選秀權保護與順延：保護觸發時順延下一年（最多順延年數放設定檔，
 *   預設 2 年），到期後轉第二輪（convertsToSecondRound 為 true 時）。
 *   選秀尚未上線（階段 6），年份到了的選秀權先作廢（status 'expired'）
 *   並寫進異動紀錄；順位先用該隊當季戰績排名推算（pickSlotForTeam，
 *   階段 6 會接上真正的選秀）。
 *
 * 資料模型（見 src/types.ts）：
 * - DraftPick：currentTeamId 為現持有者（舊欄位 ownerTeamId 為別名）；
 *   owedTeamId 記下「因保護尚未移交、未來應移交的球隊」，保護觸發順延時
 *   靠它記住債權；status 為 held／used／expired／conveyed。
 * - League.draftPicks 與 League.picks 同步（同一批物件）；舊存檔只有 picks
 *   時由 normalizeLeagueTradeFields 回填。
 * - TPE 放在 Team.tradeExceptions（舊存檔缺失時補 []）。
 * - Contract 記錄 signedDate／acquiredViaTradeDate／extensionDate／
 *   extensionRaisePct（舊存檔缺失時補 null，signedDate 由 signedOn 回填、
 *   acquiredViaTradeDate 由 acquiredOn 回填）。
 */
import { BALANCE } from '../config.ts';
import { teamNameZh } from './displayText.ts';
import type {
  Contract,
  DraftPick,
  DraftPickProtection,
  DraftPickStatus,
  HistoryRecord,
  League,
  Player,
  Team,
  TradeException,
  TradeProposal,
  Transaction,
} from '../types.ts';
import {
  checkRosterLimits,
  minimumSalary,
  playerCurrentSalary,
  playerIsExpired,
  salaryCapForSeason,
  taxLineForSeason,
  teamPayrollForSeason,
  yearsOfServiceOf,
} from './salary.ts';
import {
  addDaysISO,
  contractCurrentSalary,
  displayName,
  findContract,
  findPlayer,
  findTeam,
  syncPlayerContractSnapshot,
} from './personnelUtil.ts';
import { scheduleDatesForYear } from './schedule.ts';
import { settleWaiversAfterCut, trimTeamToRegularLimits } from './waivers.ts';
import { normalizeDraftPickSource } from './draftPickSource.ts';
import { formatDraftPick, formatDraftPickWithOrigin } from './draftPickDisplay.ts';
import { findDpe, useDpe } from './injuries.ts';

// ------------------------------------------------------------------ 型別

export interface TradeValidation {
  ok: boolean;
  violations: string[];
}

export interface TradeResult extends TradeValidation {
  transaction: Transaction | null;
  /** 交易後自動裁員（階段 5 修正回合）：休賽期交易把名單推到 15 人以上時，
   * 依裁員計畫裁掉的球員（走讓渡，已立即結算）；無裁員時為空陣列。 */
  autoWaived: Array<{ teamId: string; playerId: string }>;
}

export interface DraftPickOverviewEntry {
  id: string;
  season: number;
  round: 1 | 2;
  originalTeamId: string;
  currentTeamId: string;
  /** 保護條件中文說明；無保護為 null */
  protection: string | null;
  status: DraftPickStatus;
  owedTeamId: string | null;
}

export interface DraftPickOverviewTeam {
  teamId: string;
  picks: DraftPickOverviewEntry[];
}

export interface DraftPickSettleAction {
  pickId: string;
  /** rollover＝保護觸發順延、convert＝轉第二輪、convey＝移交、
   * expire＝作廢（選秀未開放時的舊行為）、keep＝選秀已開放、自家選秀權
   * 留待選秀使用（階段 6 draftOpen 模式，不寫異動紀錄）。 */
  action: 'rollover' | 'convert' | 'convey' | 'expire' | 'keep';
  note: string;
}

// ------------------------------------------------------------------ 日期工具

function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

/** YYYY-MM-DD 加 N 個月（月底溢出時夾到該月最後一天，如 10/31＋3 個月＝1/31）。 */
export function addMonthsISO(date: string, months: number): string {
  const d = parseDate(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return formatDate(d);
}

/** 兩日期相差天數（b − a；YYYY-MM-DD 字串可直接相減比較，但天數須經 UTC 換算）。 */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86_400_000);
}

function isValidDateString(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseDate(s).getTime());
}

// ------------------------------------------------------------------ 選秀權：讀取／正規化

/** 選秀權清單（draftPicks 優先，退回 picks；不寫回，純讀取用）。 */
export function draftPickList(league: League): DraftPick[] {
  if (Array.isArray(league.draftPicks)) return league.draftPicks;
  if (Array.isArray(league.picks)) return league.picks;
  return [];
}

/**
 * 某隊目前可交易的選秀權清單（交易頁／提案生成共用，階段 10）：
 * 只含 held 且 tradeable 者，並排除當屆選秀已使用（已選人）或已
 * 沒收的順位——即使舊存檔的已用順位 tradeable 仍為 true（階段 10
 * 前 makePick 只改 status），也以 draftState 結果為準擋下。
 */
export function tradeableDraftPicks(league: League, teamId: string): DraftPick[] {
  const usedPickIds = new Set<string>();
  const state = league.draftState;
  if (state) {
    for (let i = 0; i < Math.min(state.nextPickIndex, state.slots.length); i++) {
      const slot = state.slots[i]!;
      if (slot.pickId) usedPickIds.add(slot.pickId);
    }
  }
  return draftPickList(league).filter(
    (p) => p.currentTeamId === teamId && p.status === 'held'
      && p.tradeable !== false && !usedPickIds.has(p.id),
  );
}

/** 保護條款單一子句解析（階段 6 修正回合）：
 * - 前 N 順位保護：'1-N'、可帶球隊前綴 'MIN 1-5'、可帶年份
 *   '1-5 in 2027/2028/2029'、可帶「次年不保護」'1-14 in 2027, unprotected 2028'
 *   （次年不保護 ⇒ 最多只順延 1 年，rolloverYears = 1）。
 * - 區間保護：'31-55'、'DET 56-60'、'MIN 6-30'（low > 1 者）——順位落
 *   在 [low, high] 時觸發；topN 設為 low-1（判定一律走 range，
 *   見 isProtectionTriggered）。
 * 子句可帶球隊前綴；不帶前綴者視為該條目原屬球隊的條款（呼叫端負責對照）。
 * 回傳 null 表示不是可解析的保護子句。 */
function parseProtectionClause(clause: string): DraftPickProtection | null {
  const s = clause.trim();
  const top = s.match(/^(?:[A-Z]{3}\s+)?1(?:-(\d+))?(?:\s+in\s+\d{4}(?:\/\d{4})*)?(?:\s*,\s*unprotected\s+\d{4})?$/);
  if (top) {
    return {
      topN: top[1] ? Math.max(1, Math.min(30, Number(top[1]))) : 1,
      rolloverYears: /unprotected\s+\d{4}/.test(s) ? 1 : BALANCE.trade.protectionMaxRolloverYears,
      convertsToSecondRound: false,
    };
  }
  const range = s.match(/^(?:[A-Z]{3}\s+)?(\d+)-(\d+)$/);
  if (range) {
    const low = Number(range[1]);
    const high = Number(range[2]);
    if (low > 1 && low <= high && high <= 60) {
      return {
        topN: Math.max(1, low - 1),
        rolloverYears: BALANCE.trade.protectionMaxRolloverYears,
        convertsToSecondRound: false,
        range: { low, high },
      };
    }
  }
  return null;
}

/** 分段受讓解析：'17-30 (to SAC) / 1-16 (to OKC)' → 每段的順位區間與受讓球隊。
 * 段內未寫 (to XXX) 者以 fallbackTeamId 為受讓球隊；任一段解析不出
 * 或區間非法 → 整體回傳 null（不憑空捏造）。 */
function parseConveyRanges(
  s: string,
  fallbackTeamId?: string,
): { low: number; high: number; teamId: string }[] | null {
  const parts = s.split('/');
  if (parts.length < 2) return null; // 單段不是分段受讓
  const out: { low: number; high: number; teamId: string }[] = [];
  for (const raw of parts) {
    const m = raw.trim().match(/^(\d+)-(\d+)(?:\s*\(to\s+([A-Z]{3})\))?$/);
    if (!m) return null;
    const low = Number(m[1]);
    const high = Number(m[2]);
    const teamId = m[3]
      ? normalizeOwnershipTeamCode(m[3])
      : fallbackTeamId
        ? normalizeOwnershipTeamCode(fallbackTeamId)
        : undefined;
    if (!teamId || low < 1 || low > high || high > 60) return null;
    out.push({ low, high, teamId });
  }
  return out;
}

/** 在摘要文字中找某隊的保護條款（階段 6 修正回合；舊存檔相容）：
 * 在「條件轉讓 LAC/PHI（BOS相關，保護 LAC 1-16; PHI 9-30）」這類總覽
 * 摘要中取出 'LAC 1-16'（前 N）或 'PHI 9-30'（區間）。只認明確寫著
 * 該隊代碼的條款；裸寫的 '1-4' 無法歸屬，不猜。 */
function findTeamClauseInText(s: string, teamId: string): DraftPickProtection | null {
  const team = normalizeOwnershipTeamCode(teamId);
  // 注意：交替須包在 (?:...) 內，否則 `A|B\s+...` 會被解析為 `A` 或 `B\s+...`，
  // 裸球隊代碼即誤判為匹配（capture group 為 undefined，topN 成 NaN）。
  const alt = team === 'UTA' ? '(?:UTA|UTH)' : team === 'BKN' ? '(?:BKN|BRK)' : team;
  const top = s.match(new RegExp(`(?:^|[^A-Z])${alt}\\s+1-(\\d+)`));
  if (top) {
    return {
      topN: Math.max(1, Math.min(30, Number(top[1]))),
      rolloverYears: BALANCE.trade.protectionMaxRolloverYears,
      convertsToSecondRound: false,
    };
  }
  const range = s.match(new RegExp(`(?:^|[^A-Z])${alt}\\s+(\\d+)-(\\d+)`));
  if (range) {
    const low = Number(range[1]);
    const high = Number(range[2]);
    if (low > 1 && low <= high && high <= 60) {
      return {
        topN: Math.max(1, low - 1),
        rolloverYears: BALANCE.trade.protectionMaxRolloverYears,
        convertsToSecondRound: false,
        range: { low, high },
      };
    }
  }
  return null;
}

/** 多方條件字串中取出屬於某隊的保護子句（階段 6 修正回合）：
 * - 'LAC 1-16; PHI 9-30' 對 LAC → 前 16 順位保護；對 PHI → 9-30 區間保護。
 * - 單一子句字串（'1-4'、'31-55'、'1-14 in 2027, unprotected 2028'）
 *   整串解析；裸寫法只有在 bareBelongsToTeam（該條目原屬即本隊）時才歸屬本隊，
 *   互換池條目不得用裸寫法猜歸屬。
 * - 摘要字串（總覽中文說明）只取明確寫著本隊代碼的條款。
 * 皆無符合者回傳 null（呼叫端保留原文摘要）。 */
export function parseProtectionClauseForTeam(
  protection: string | null,
  teamId: string,
  opts: { bareBelongsToTeam?: boolean } = {},
): DraftPickProtection | null {
  if (protection === null) return null;
  const team = normalizeOwnershipTeamCode(teamId);
  // 1. 整串是單一子句 → 直接解析（有前綴者須是本隊；裸寫法視 bareBelongsToTeam）。
  const whole = parseProtectionClause(protection);
  if (whole) {
    const prefix = protection.trim().match(/^([A-Z]{3})\s+\d/);
    if (!prefix) return opts.bareBelongsToTeam === true ? whole : null;
    return normalizeOwnershipTeamCode(prefix[1] as string) === team ? whole : null;
  }
  // 2. 多子句（以 ';' 分隔）→ 只取明確寫著本隊的子句。
  for (const raw of protection.split(';')) {
    const clause = raw.trim();
    const prefix = clause.match(/^([A-Z]{3})\s+\d/);
    if (!prefix || normalizeOwnershipTeamCode(prefix[1] as string) !== team) continue;
    const parsed = parseProtectionClause(clause);
    if (parsed) return parsed;
  }
  // 3. 摘要字串：在文中找本隊條款。
  return findTeamClauseInText(protection, team);
}

/** 保護是否觸發（階段 6 修正回合）：
 * - 分段受讓（conveyRanges）：不是「保護」，不觸發（結算另以段決定受讓隊）。
 * - 區間保護（range）：順位落在 [low, high] 時觸發（含邊界）。
 * - 前 N 保護：順位 ≤ topN 時觸發（含邊界：剛好第 N 順位即觸發）。 */
export function isProtectionTriggered(
  protection: DraftPickProtection | null,
  slot: number,
): boolean {
  if (!protection || protection.conveyRanges) return false;
  if (protection.range) return slot >= protection.range.low && slot <= protection.range.high;
  return slot <= protection.topN;
}

/** 舊字串保護解析為物件（階段 6 修正回合擴充）：
 * - 英文舊寫法 'top-4 protected'／'lottery protected'（原有行為）。
 * - 裸寫法 '1-4'／'31-55'／'1-14 in 2027, unprotected 2028'。
 * - 傳入 teamId 時，另自多方條件／摘要字串中取出該隊的條款
 *   （例：LAC 的籤保護字串為摘要「條件轉讓 LAC/PHI（BOS相關，保護
 *   LAC 1-16; PHI 9-30）」，舊存檔亦可據此正確結算）。
 * 不傳 teamId 時不挖摘要（顯示層無球隊上下文，挖第一條可能張冠李戴）。
 * 解析不出者視為無保護（舊資料無從得知條件，不憑空捏造）。 */
export function parseProtectionString(s: string, teamId?: string): DraftPickProtection | null {
  const top = s.match(/top[-\s]?(\d+)/i);
  if (top) {
    return {
      topN: Math.max(1, Math.min(30, Number(top[1]))),
      rolloverYears: BALANCE.trade.protectionMaxRolloverYears,
      convertsToSecondRound: /second/i.test(s),
    };
  }
  if (/lottery/i.test(s)) {
    return {
      topN: 14,
      rolloverYears: BALANCE.trade.protectionMaxRolloverYears,
      convertsToSecondRound: /second/i.test(s),
    };
  }
  if (teamId) {
    const clause = parseProtectionClauseForTeam(s, teamId, { bareBelongsToTeam: true });
    if (clause) return clause;
  }
  const bare = parseOwnershipProtection(s);
  return typeof bare === 'object' ? bare : null;
}

/** 單張選秀權正規化（舊存檔相容；冪等操作）。
 * - currentTeamId 缺失 → 由 ownerTeamId 回填，再由 originalTeamId 回填。
 * - protection 字串 → 解析為物件；物件缺欄位 → 補預設值。
 * - status 缺失／非法 → 'held'；owedTeamId 缺失時，若現持有者不是原屬球隊，
 *   視為該持有者即受讓球隊（交易出去的選秀權，債權人就是現持有者）。
 * - source 缺失／非法 → 'estimated'（見 draftPickSource.normalizeDraftPickSource；
 *   舊存檔缺欄位不代表查核確認過，不得預設為 'real'）。 */
export function normalizeDraftPick(raw: unknown): DraftPick {
  if (!raw || typeof raw !== 'object') {
    throw new Error('選秀權資料不是物件，無法讀入');
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id.length === 0) {
    throw new Error('選秀權缺少 id，無法讀入');
  }
  const originalTeamId = typeof r.originalTeamId === 'string' && r.originalTeamId.length > 0
    ? r.originalTeamId
    : typeof r.currentTeamId === 'string' ? r.currentTeamId
      : typeof r.ownerTeamId === 'string' ? r.ownerTeamId : '';
  if (originalTeamId.length === 0) {
    throw new Error(`選秀權 ${r.id} 缺少 originalTeamId，無法讀入`);
  }
  const currentTeamId = typeof r.currentTeamId === 'string' && r.currentTeamId.length > 0
    ? r.currentTeamId
    : typeof r.ownerTeamId === 'string' && r.ownerTeamId.length > 0
      ? r.ownerTeamId
      : originalTeamId;
  const season = typeof r.season === 'number' && Number.isFinite(r.season) ? Math.floor(r.season) : 0;
  const round = r.round === 2 ? 2 : 1;
  let protection: DraftPickProtection | string | null = null;
  if (r.protection && typeof r.protection === 'object') {
    const p = r.protection as Record<string, unknown>;
    const topN = typeof p.topN === 'number' && Number.isFinite(p.topN)
      ? Math.max(1, Math.min(30, Math.floor(p.topN)))
      : null;
    if (topN !== null) {
      protection = {
        topN,
        rolloverYears: typeof p.rolloverYears === 'number' && Number.isFinite(p.rolloverYears)
          ? Math.max(0, Math.floor(p.rolloverYears))
          : BALANCE.trade.protectionMaxRolloverYears,
        convertsToSecondRound: p.convertsToSecondRound === true,
      };
      // 階段 6 修正回合：區間保護／分段受讓一併保留（驗證後才保留，非法者捨棄）。
      const range = p.range as Record<string, unknown> | undefined;
      if (range && typeof range === 'object') {
        const low = Number(range.low);
        const high = Number(range.high);
        if (Number.isFinite(low) && Number.isFinite(high) && low >= 1 && low <= high && high <= 60) {
          protection.range = { low: Math.floor(low), high: Math.floor(high) };
        }
      }
      if (Array.isArray(p.conveyRanges)) {
        const cleaned = (p.conveyRanges as unknown[])
          .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
          .map((x) => ({
            low: Math.floor(Number(x.low)),
            high: Math.floor(Number(x.high)),
            teamId: typeof x.teamId === 'string' ? x.teamId : '',
          }))
          .filter((x) => x.teamId.length > 0 && x.low >= 1 && x.low <= x.high && x.high <= 60);
        if (cleaned.length > 0) protection.conveyRanges = cleaned;
      }
    }
  } else if (typeof r.protection === 'string' && r.protection.length > 0) {
    // 字串寫法原樣保留（不解析為物件）：估價模組 protectionFactor 讀字串，
    // 交易模組讀取時以 parseProtectionString 即時解析（見 settleDraftPicksForSeason）。
    protection = r.protection;
  }
  const status: DraftPickStatus = r.status === 'held' || r.status === 'used'
    || r.status === 'expired' || r.status === 'conveyed' || r.status === 'forfeited'
    ? r.status
    : 'held';
  const owedTeamId = typeof r.owedTeamId === 'string' && r.owedTeamId.length > 0
    ? r.owedTeamId
    : currentTeamId !== originalTeamId ? currentTeamId : null;
  return {
    id: r.id,
    currentTeamId,
    originalTeamId,
    season,
    round,
    protection,
    status,
    owedTeamId,
    rolloversUsed: typeof r.rolloversUsed === 'number' && Number.isFinite(r.rolloversUsed)
      ? Math.max(0, Math.floor(r.rolloversUsed))
      : 0,
    ownerTeamId: currentTeamId,
    // 有條件持有（保護／互換池／條件轉讓）的選秀權 tradeable 為 false
    // （見 applyDraftPickOwnership）：持有中但不可直接交易；未指定時按
    // status 補齊（held 可交易，其餘不可）。
    tradeable: typeof r.tradeable === 'boolean' ? r.tradeable : status === 'held',
    // 來源標示（階段 5 修正回合）：舊存檔缺欄位時補 'estimated'，不破壞舊存檔。
    source: normalizeDraftPickSource(r.source),
  };
}

/** 聯盟交易相關欄位正規化（舊存檔相容；就地寫回並回傳 league）：
 * - draftPicks／picks 二者取其一為準同步為同一陣列（皆空時留空陣列，不憑空產生；
 *   開局 420 張由 createInitialDraftPicks／ensureDraftPicks 建出）。
 * - 每張選秀權走 normalizeDraftPick；每隊 tradeExceptions 缺失補 []。
 * - 合約的交易限制日期缺失時由舊欄位回填（與 salary.normalizeContract 同規則）。 */
export function normalizeLeagueTradeFields(league: League): League {
  const raw = (Array.isArray(league.draftPicks) && league.draftPicks.length > 0
    ? league.draftPicks
    : Array.isArray(league.picks) ? league.picks : []) as unknown[];
  const picks = raw.map((p) => normalizeDraftPick(p));
  league.picks = picks;
  league.draftPicks = picks;
  for (const t of league.teams ?? []) {
    if (!Array.isArray(t.tradeExceptions)) t.tradeExceptions = [];
    t.tradeExceptions = (t.tradeExceptions as unknown[])
      .filter((e) => e && typeof e === 'object' && typeof (e as Record<string, unknown>).id === 'string')
      .map((e) => {
        const r = e as Record<string, unknown>;
        return {
          id: r.id as string,
          teamId: typeof r.teamId === 'string' ? r.teamId : t.id,
          amount: typeof r.amount === 'number' && Number.isFinite(r.amount) ? Math.max(0, Math.floor(r.amount)) : 0,
          createdDate: typeof r.createdDate === 'string' ? r.createdDate : league.season.currentDate,
          expiresDate: typeof r.expiresDate === 'string'
            ? r.expiresDate
            : addDaysISO(typeof r.createdDate === 'string' ? r.createdDate : league.season.currentDate, BALANCE.trade.tpeExpiryDays),
          sourcePlayerId: typeof r.sourcePlayerId === 'string' ? r.sourcePlayerId : null,
        } as TradeException;
      });
  }
  for (const c of league.contracts ?? []) {
    const rec = c as unknown as Record<string, unknown>;
    if (typeof rec.signedDate !== 'string') {
      rec.signedDate = typeof rec.signedOn === 'string' ? rec.signedOn : null;
    }
    if (typeof rec.acquiredViaTradeDate !== 'string') {
      rec.acquiredViaTradeDate = typeof rec.acquiredOn === 'string' ? rec.acquiredOn : null;
    }
    if (typeof rec.extensionDate !== 'string') rec.extensionDate = null;
    if (typeof rec.extensionRaisePct !== 'number') rec.extensionRaisePct = null;
  }
  return league;
}

/** 開局選秀權：每隊未來 draftPickFutureYears 年的首輪＋次輪（30 隊共 420 張），
 * 現屬球隊預設為原屬球隊；傳入 ownership（研究檔 draft-picks-2026-27.json
 * 的真實歸屬）時一併套用（見 applyDraftPickOwnershipToPicks），
 * 未傳時維持預設原屬持有。
 * source 先給預設值 'estimated'，傳入 ownership 時由
 * applyDraftPickOwnershipToPicks 按 target.kind 覆寫（noData→estimated，
 * 其餘→real）；未傳 ownership 時維持 'estimated'（未經查核，不得預設 real）。 */
export function createInitialDraftPicks(
  teams: Team[],
  startSeason: number,
  ownership?: DraftPickOwnershipData,
): DraftPick[] {
  const years = BALANCE.trade.draftPickFutureYears;
  const picks: DraftPick[] = [];
  for (const t of teams) {
    for (let y = startSeason; y < startSeason + years; y++) {
      for (const round of [1, 2] as const) {
        picks.push({
          id: `PICK-${t.id}-${y}-R${round}`,
          currentTeamId: t.id,
          originalTeamId: t.id,
          season: y,
          round,
          protection: null,
          status: 'held',
          owedTeamId: null,
          rolloversUsed: 0,
          ownerTeamId: t.id,
          tradeable: true,
          // 來源預設值（階段 5 修正回合）：未套用研究檔前一律 'estimated'；
          // 傳入 ownership 時由 applyDraftPickOwnershipToPicks 覆寫。
          source: 'estimated',
        });
      }
    }
  }
  if (ownership) applyDraftPickOwnershipToPicks(picks, ownership);
  return picks;
}

/** 聯盟尚無任何選秀權時補建開局 420 張（賽季為 currentSeason＋1 起 7 年），
 * 並同步 league.picks／draftPicks 與各隊 draftPickIds。
 * 階段 10：已有選秀權時改為滾動補齊未來視野——確保每隊在
 * currentSeason＋1 .. currentSeason＋draftPickFutureYears 每年首輪＋次輪
 * 各有一張原屬選秀權（缺者以原屬持有補建，source='estimated'）。
 * 舊版只建開局 7 年、從不補新年份，2034 年後全聯盟無未來籤：
 * 選秀提案恆 0、重建賣核心換不到籤、AI 交易資產枯竭（30 季校準診斷）。
 * 保護順延移入該年的籤（originalTeamId＋season＋round 已存在）不重複補建。
 * 傳入 ownership 時一併套用真實歸屬（見 createInitialDraftPicks）。 */
export function ensureDraftPicks(
  league: League,
  ownership?: DraftPickOwnershipData,
  opts: { includeCurrentSeason?: boolean } = {},
): DraftPick[] {
  normalizeLeagueTradeFields(league);
  if (league.picks.length === 0) {
    const picks = createInitialDraftPicks(league.teams, league.currentSeason + 1, ownership);
    league.picks = picks;
    league.draftPicks = picks;
    syncDraftPickIds(league);
    return picks;
  }
  const years = BALANCE.trade.draftPickFutureYears;
  const existing = new Set(league.picks.map(
    (p) => `${p.originalTeamId}|${p.season}|${p.round}`));
  let added = 0;
  for (const t of league.teams) {
    const firstYear = league.currentSeason + (opts.includeCurrentSeason ? 0 : 1);
    for (let y = firstYear; y <= league.currentSeason + years; y++) {
      for (const round of [1, 2] as const) {
        if (existing.has(`${t.id}|${y}|${round}`)) continue;
        league.picks.push({
          id: `PICK-${t.id}-${y}-R${round}`,
          currentTeamId: t.id,
          originalTeamId: t.id,
          season: y,
          round,
          protection: null,
          status: 'held',
          owedTeamId: null,
          rolloversUsed: 0,
          ownerTeamId: t.id,
          tradeable: true,
          source: 'estimated',
        });
        added += 1;
      }
    }
  }
  if (added > 0) {
    league.draftPicks = league.picks;
    syncDraftPickIds(league);
  }
  return league.picks;
}

/** 依 league.picks 重建各隊 draftPickIds（只列 status 為 held 的選秀權）。 */
export function syncDraftPickIds(league: League): void {
  const heldByTeam = new Map<string, string[]>();
  for (const p of draftPickList(league)) {
    if (p.status !== 'held') continue;
    const list = heldByTeam.get(p.currentTeamId) ?? [];
    list.push(p.id);
    heldByTeam.set(p.currentTeamId, list);
  }
  for (const t of league.teams) {
    t.draftPickIds = heldByTeam.get(t.id) ?? [];
  }
}

// ------------------------------------------------------------------ 真實選秀權歸屬套用（階段 5 整合）

/** 研究檔 draft-picks-2026-27.json 的一筆歸屬（來源：RealGM NBA Future Drafts
 * Detailed，2026-12-09 查核；專案內副本見 data/draft-picks-2026-27.json，
 * 程式用資料模組見 src/lib/draftPickOwnershipData.ts，由
 * scripts/generate-draft-pick-ownership.ts 自研究檔產生）。 */
export interface DraftPickOwnershipEntry {
  /** 選秀權原屬球隊（單一球隊代碼，如 'DAL'；互換池為 'A/B/C' 形式）。 */
  origin: string;
  /** 持有球隊；forfeited 時為 null。 */
  holder: string | null;
  /** 保護條件原文（如 '1-4'、'31-55'、'MIN 1-5'），無保護為 null。 */
  protection: string | null;
  type: 'own' | 'direct' | 'conditional' | 'swap' | 'pool' | 'forfeited';
  note: string;
}

/** 研究檔的 teams 結構：team → year → round → entries。 */
export type DraftPickOwnershipData = Record<string, Record<string, Record<string, DraftPickOwnershipEntry[]>>>;

export interface DraftPickOwnershipCoverage {
  firstRound: { total: number; real: number; default: number; forfeited: number; noData: number; skippedTraded: number };
  secondRound: { total: number; real: number; default: number; forfeited: number; noData: number; skippedTraded: number };
  /** 無資料可對照的格（原屬球隊的選秀權在研究檔中完全沒出現，維持預設原屬持有）。 */
  noDataSlots: string[];
  /** 已在遊戲中被交易過、故未覆寫的選秀權 id。 */
  skippedTradedPickIds: string[];
}

/** 研究檔的舊球隊代碼 → 專案代碼（RealGM 用 UTH／BRK，專案用 UTA／BKN）。 */
function normalizeOwnershipTeamCode(code: string): string {
  if (code === 'UTH') return 'UTA';
  if (code === 'BRK') return 'BKN';
  return code;
}

/** 保護條件原文 → 機器可用的保護物件；無法解析者回傳原文（字串形式保留，
 * 供總覽顯示；結算時由 parseProtectionString 依球隊再試解析）。
 * 可解析者（階段 6 修正回合擴充，見 parseProtectionClause／parseConveyRanges）：
 * 前 N 順位保護（'1-N'、可帶球隊前綴 'MIN 1-5'、可帶年份
 * '1-5 in 2027/2028/2029'、可帶「次年不保護」'1-14 in 2027, unprotected 2028'）、
 * 區間保護（'31-55' 等，保護的是該順位區間）、分段受讓
 * （'17-30 (to SAC) / 1-16 (to OKC)'）；多子句條件（'LAC 1-16; PHI 9-30'）
 * 須按球隊拆解，見 parseProtectionClauseForTeam，此處保留原文。
 * convertsToSecondRound 一律 false：研究檔的轉二輪案例（例：DEN 給 OKC，
 * 未兌現時改給「另一支」2029 二輪）轉的是別支籤，不是本支籤，
 * 本模型無法表達，列為階段 6 選秀結算的已知限制（見 phase5-design.md）。 */
export function parseOwnershipProtection(
  protection: string | null,
): DraftPickProtection | string | null {
  if (protection === null) return null;
  const clause = parseProtectionClause(protection);
  if (clause) return clause;
  const ranges = parseConveyRanges(protection);
  if (ranges) {
    return {
      topN: 30, // 佔位值：分段受讓不以 topN 判定，見 isProtectionTriggered
      rolloverYears: BALANCE.trade.protectionMaxRolloverYears,
      convertsToSecondRound: false,
      conveyRanges: ranges,
    };
  }
  return protection;
}

/** 多方條件／互換池的簡短中文說明（寫入 protection 字串，供總覽顯示）。 */
function conditionalSummary(entries: DraftPickOwnershipEntry[]): string {
  const parts: string[] = [];
  for (const e of entries) {
    if (!e.origin.includes('/')) continue;
    const kind = e.type === 'swap' ? '互換權' : e.type === 'pool' ? '互換池' : '條件轉讓';
    parts.push(`${kind} ${e.origin}（${e.holder ?? '無人'}相關${e.protection ? `，保護 ${e.protection}` : ''}）`);
  }
  if (parts.length === 0) {
    const holders = [...new Set(entries.map((e) => e.holder ?? '無'))].join('／');
    parts.push(`多方條件轉讓（${holders}，依順位決定，見研究檔）`);
  }
  return parts.join('；');
}

interface OwnershipTarget {
  currentTeamId: string;
  owedTeamId: string | null;
  protection: DraftPickProtection | string | null;
  status: DraftPickStatus;
  tradeable: boolean;
  /** 分類：real＝按真實歸屬、default＝預設原屬持有、forfeited＝沒收、noData＝無資料 */
  kind: 'real' | 'default' | 'forfeited' | 'noData';
}

/** 自一批歸屬條目中取出屬於某隊的第一條可解析保護子句（階段 6 修正回合）。
 * 只取明確寫著本隊代碼的子句（互換池條目的裸寫法 '1-4' 無法歸屬，不猜）；
 * 分段受讓由多筆 single 的分段邏輯處理，此處跳過。 */
function clauseFromEntries(
  entries: DraftPickOwnershipEntry[],
  teamId: string,
): DraftPickProtection | null {
  for (const e of entries) {
    const clause = parseProtectionClauseForTeam(e.protection, teamId, { bareBelongsToTeam: false });
    if (clause && !clause.conveyRanges) return clause;
  }
  return null;
}

/** 保護物件的比對鍵（前 N／順延年數／轉二輪／區間；分段受讓不參與一致比對）。 */
function protectionKey(p: DraftPickProtection): string {
  return JSON.stringify({
    t: p.topN, r: p.rolloverYears, c: p.convertsToSecondRound, range: p.range ?? null,
  });
}

/** 保護條件轉為順位段→受讓隊（階段 6 修正回合；供分段受讓合併用）：
 * - 分段物件 → 其 conveyRanges；
 * - 前 N 物件 → [{1, topN, fallbackTeamId}]；
 * - 區間物件 → [{low, high, fallbackTeamId}]；
 * - 字串 → 先整體解析（分段／前 N／區間），解析不出回傳 null。 */
function protectionRanges(
  protection: DraftPickProtection | string | null,
  fallbackTeamId: string,
): { low: number; high: number; teamId: string }[] | null {
  if (protection === null) return null;
  const parsed = typeof protection === 'string' ? parseOwnershipProtection(protection) : protection;
  if (typeof parsed === 'string' || parsed === null) return null;
  if (parsed.conveyRanges) return parsed.conveyRanges.map((r) => ({ ...r }));
  if (parsed.range) return [{ low: parsed.range.low, high: parsed.range.high, teamId: fallbackTeamId }];
  return [{ low: 1, high: parsed.topN, teamId: fallbackTeamId }];
}

/** 多筆 single 條目的保護是否一致（階段 6 修正回合）：
 * 全部可解析的保護相同（前 N／區間／順延年數／轉二輪），且非原屬的持有者
 * 只有唯一一隊（即受讓球隊）→ 回傳該保護與受讓隊；否則回傳 null。
 * 例：GSW 2030 兩筆皆 '1-20'、受讓 MEM；DEN 2029 兩筆皆 '1-5 in 2029/2030'、
 * 受讓 OKC；BOS 2028 次輪兩筆皆 '31-45'、受讓 NYK。 */
function agreementFromSingles(
  singles: DraftPickOwnershipEntry[],
  originalTeamId: string,
): { protection: DraftPickProtection; owedTeamId: string } | null {
  const creditors = new Set<string>();
  for (const e of singles) {
    if (e.holder) {
      const h = normalizeOwnershipTeamCode(e.holder);
      if (h !== originalTeamId) creditors.add(h);
    }
  }
  if (creditors.size !== 1) return null;
  let agreed: DraftPickProtection | null = null;
  for (const e of singles) {
    const parsed = parseOwnershipProtection(e.protection);
    const resolved = typeof parsed === 'string'
      ? parseProtectionClauseForTeam(parsed, originalTeamId, { bareBelongsToTeam: true })
      : parsed;
    if (resolved === null) continue; // 無保護意見（例：SAS 條目 protection 為 null）
    if (typeof resolved === 'string') return null; // 有無法解析的條件，不敢一致認定
    if (resolved.conveyRanges) return null; // 分段受讓走分段邏輯
    if (agreed === null) agreed = resolved;
    else if (protectionKey(agreed) !== protectionKey(resolved)) return null;
  }
  if (agreed === null) return null;
  return { protection: agreed, owedTeamId: [...creditors][0] as string };
}

/** 多筆 single 條目的分段受讓（階段 6 修正回合）：
 * 各條目的保護解析為順位段→受讓隊，合併後無衝突且覆蓋該輪全部順位
 * （首輪 1-30、次輪 31-60）→ 回傳分段受讓保護物件；否則回傳 null。
 * 例：SAS 2027：OKC 條目 '1-16'、SAC 條目 '17-30 (to SAC) / 1-16 (to OKC)'。 */
function splitFromSingles(
  singles: DraftPickOwnershipEntry[],
  originalTeamId: string,
  round: 1 | 2,
): DraftPickProtection | null {
  const spanLow = round === 1 ? 1 : 31;
  const spanHigh = round === 1 ? 30 : 60;
  const bySlot = new Map<number, string>();
  for (const e of singles) {
    const fallback = e.holder ? normalizeOwnershipTeamCode(e.holder) : originalTeamId;
    const ranges = protectionRanges(e.protection, fallback);
    if (!ranges) continue;
    for (const r of ranges) {
      for (let s = Math.max(spanLow, r.low); s <= Math.min(spanHigh, r.high); s++) {
        const prev = bySlot.get(s);
        if (prev !== undefined && prev !== r.teamId) return null; // 同順位兩隊，衝突
        bySlot.set(s, r.teamId);
      }
    }
  }
  if (bySlot.size !== spanHigh - spanLow + 1) return null; // 未覆蓋全部順位
  const conveyRanges: { low: number; high: number; teamId: string }[] = [];
  let start = spanLow;
  let cur = bySlot.get(spanLow) as string;
  for (let s = spanLow + 1; s <= spanHigh; s++) {
    const t = bySlot.get(s) as string;
    if (t !== cur) {
      conveyRanges.push({ low: start, high: s - 1, teamId: cur });
      start = s;
      cur = t;
    }
  }
  conveyRanges.push({ low: start, high: spanHigh, teamId: cur });
  return {
    topN: 30, // 佔位值：分段受讓不以 topN 判定，見 isProtectionTriggered
    rolloverYears: BALANCE.trade.protectionMaxRolloverYears,
    convertsToSecondRound: false,
    conveyRanges,
  };
}

/**
 * 由研究檔歸屬算出某支選秀權的目標狀態（純函式，不寫回）。
 * 映射規則（見 phase5-design.md §3）：
 * - 沒收（任一 single-origin entry 為 forfeited）：status 'forfeited'，
 *   不可交易（IND 2029 首輪縱有「給 LAC」的直送條目，仍以沒收為準）。
 * - 單一 origin 的 direct／conditional：現持有者＝holder（direct 無保護者
 *   tradeable true；有保護／條件者 tradeable false，保護條件解析後寫入）。
 * - 單一 origin 的 own：預設原屬持有。
 * - 互換池／多方條件（pool／swap／多個 single 條目並存，例：SAS 2027 首輪
 *   同時欠 OKC 與 SAC）：不預判贏家，現持有者維持原屬球隊、
 *   tradeable false、protection 寫入條件摘要字串。
 * - 研究檔完全沒提及該原屬球隊的選秀權（共 9 格）：noData，維持預設。
 * 階段 6 修正回合：多方條件中可解析的部分不再一律寫摘要——
 * - 單一條目附互換池時，取互換池中屬於本隊的保護子句（例：LAC 2028
 *   direct 條目無保護，BOS 條件條目含 'LAC 1-16' → 前 16 順位保護；
 *   修正前寫入摘要字串，結算解析不出而誤移交給 PHI）。
 * - 多筆 single 條目保護一致時（GSW 2030 '1-20'、DEN 2029 '1-5 in 2029/2030'、
 *   BOS 2028 次輪 '31-45'），取該保護、受讓隊為唯一非原屬持有者。
 * - 多筆 single 條目構成完整分段時（SAS 2027：1-16 給 OKC、17-30 給 SAC），
 *   取分段受讓（結算時依順位決定受讓隊）。
 * - 其餘仍維持原樣（不預判贏家、寫條件摘要）。
 */
function ownershipTargetFor(
  originalTeamId: string,
  season: number,
  round: 1 | 2,
  entries: DraftPickOwnershipEntry[],
): OwnershipTarget {
  const def: OwnershipTarget = {
    currentTeamId: originalTeamId, owedTeamId: null, protection: null,
    status: 'held', tradeable: true, kind: 'default',
  };
  const mentioning = entries.filter((e) => e.origin.split('/').map(normalizeOwnershipTeamCode).includes(originalTeamId));
  if (mentioning.length === 0) return { ...def, kind: 'noData' };
  const singles = mentioning.filter((e) => !e.origin.includes('/'));
  if (singles.some((e) => e.type === 'forfeited')) {
    return {
      currentTeamId: originalTeamId, owedTeamId: null, protection: null,
      status: 'forfeited', tradeable: false, kind: 'forfeited',
    };
  }
  const pools = mentioning.filter((e) => e.origin.includes('/'));
  if (singles.length === 0) {
    // 只有互換池：試著取出屬於本隊的保護子句（例：UTH 1-5 之於 UTA 的籤）；
    // 取不出則維持原樣（不預判贏家，有條件持有）。
    const clause = clauseFromEntries(pools, originalTeamId);
    return {
      currentTeamId: originalTeamId, owedTeamId: null,
      protection: clause ?? conditionalSummary(pools), status: 'held', tradeable: false, kind: 'real',
    };
  }
  if (singles.length > 1) {
    // 多個 single 條目並存（多方條件轉讓）：先試「一致」與「分段」，
    // 都不行才維持原樣（不預判，維持原屬、有條件持有）。
    const agreed = agreementFromSingles(singles, originalTeamId);
    if (agreed) {
      return {
        currentTeamId: originalTeamId, owedTeamId: agreed.owedTeamId,
        protection: agreed.protection, status: 'held', tradeable: false, kind: 'real',
      };
    }
    const split = splitFromSingles(singles, originalTeamId, round);
    if (split) {
      return {
        currentTeamId: originalTeamId, owedTeamId: null,
        protection: split, status: 'held', tradeable: false, kind: 'real',
      };
    }
    return {
      currentTeamId: originalTeamId, owedTeamId: null,
      protection: conditionalSummary(mentioning), status: 'held', tradeable: false, kind: 'real',
    };
  }
  const single = singles[0] as DraftPickOwnershipEntry;
  const holder = single.holder ? normalizeOwnershipTeamCode(single.holder) : originalTeamId;
  const parsed = parseOwnershipProtection(single.protection);
  // 單一條目的保護字串無法整體解析時（例：多方條件 'LAC 1-16; PHI 9-30'），
  // 取出屬於本隊的子句（階段 6 修正回合：LAC 2028 的前 16 保護即因此遺失而誤移交）。
  const resolved = typeof parsed === 'string'
    ? (parseProtectionClauseForTeam(parsed, originalTeamId, { bareBelongsToTeam: true }) ?? parsed)
    : parsed;
  if (single.type === 'own' && holder === originalTeamId) {
    // 自家未交易；但若同時在互換池中，仍為有條件持有。
    if (pools.length > 0) {
      const clause = clauseFromEntries(pools, originalTeamId);
      return {
        currentTeamId: originalTeamId, owedTeamId: null,
        protection: clause ?? conditionalSummary(pools), status: 'held', tradeable: false, kind: 'real',
      };
    }
    return def;
  }
  // direct／conditional／swap（single）：歸屬給 holder；有保護或附互換池者不可直接交易。
  // 單一條目本身無保護、但互換池另有屬於本隊的保護子句時，亦取用該子句
  // （例：LAC 2028：direct 條目無保護，BOS 的條件條目含 'LAC 1-16'）。
  let protection: DraftPickProtection | string | null = resolved;
  if (protection === null && pools.length > 0) {
    protection = clauseFromEntries(pools, originalTeamId);
  }
  const conditional = single.type !== 'direct' || resolved !== null || pools.length > 0;
  return {
    currentTeamId: holder,
    owedTeamId: holder !== originalTeamId ? holder : null,
    protection: protection ?? (pools.length > 0 ? conditionalSummary(pools) : null),
    status: 'held',
    tradeable: !conditional,
    kind: 'real',
  };
}

/**
 * 把研究檔的真實選秀權歸屬套用到一批選秀權（就地寫回，回傳覆蓋率）。
 * 冪等：目標狀態只由（原屬球隊、年份、輪次）＋研究檔決定，重複套用結果相同；
 * 已在遊戲中被交易過的選秀權（currentTeamId 既非原屬、亦非目標持有者）
 * 不覆寫，計入 skippedTraded；非 held 狀態者（已結算／已沒收）不動，
 * 覆蓋率仍按目標狀態分類計算。
 * 來源標示（階段 5 修正回合）：同步寫入 pick.source——target.kind 為
 * noData 者 'estimated'，其餘（real／default／forfeited）皆 'real'：
 * 「預設」（default，176 張）是研究檔寫明「自家未交易」（type own），
 * 是 RealGM 查核確認仍持有；「沒收」（forfeited，5 張）亦經查核確認。
 * source 是研究檔事實，與持有狀態／是否已在遊戲中交易過無關，故在
 * 下方的 early continue 之前寫入（已結算／已交易過者亦同步標示）。
 */
export function applyDraftPickOwnershipToPicks(
  picks: DraftPick[],
  ownership: DraftPickOwnershipData,
): DraftPickOwnershipCoverage {
  // 索引：(year, round) → entries（origin／holder 代碼正規化後）。
  const bySlot = new Map<string, DraftPickOwnershipEntry[]>();
  for (const teamKey of Object.keys(ownership)) {
    const years = ownership[teamKey] ?? {};
    for (const year of Object.keys(years)) {
      const rounds = years[year] ?? {};
      for (const round of Object.keys(rounds)) {
        const key = `${year}-R${round}`;
        const list = bySlot.get(key) ?? [];
        for (const e of rounds[round] ?? []) {
          list.push({
            origin: e.origin.split('/').map(normalizeOwnershipTeamCode).join('/'),
            holder: e.holder ? normalizeOwnershipTeamCode(e.holder) : null,
            protection: e.protection,
            type: e.type,
            note: e.note,
          });
        }
        bySlot.set(key, list);
      }
    }
  }
  const coverage: DraftPickOwnershipCoverage = {
    firstRound: { total: 0, real: 0, default: 0, forfeited: 0, noData: 0, skippedTraded: 0 },
    secondRound: { total: 0, real: 0, default: 0, forfeited: 0, noData: 0, skippedTraded: 0 },
    noDataSlots: [],
    skippedTradedPickIds: [],
  };
  for (const pick of picks) {
    const bucket = pick.round === 1 ? coverage.firstRound : coverage.secondRound;
    bucket.total += 1;
    const entries = bySlot.get(`${pick.season}-R${pick.round}`) ?? [];
    const target = ownershipTargetFor(pick.originalTeamId, pick.season, pick.round, entries);
    if (target.kind === 'forfeited') bucket.forfeited += 1;
    else if (target.kind === 'real') bucket.real += 1;
    else if (target.kind === 'noData') {
      bucket.noData += 1;
      coverage.noDataSlots.push(`${pick.originalTeamId} ${pick.season} R${pick.round}`);
    } else bucket.default += 1;
    // 來源標示（階段 5 修正回合）：noData→estimated，其餘→real。
    // 研究檔事實，與狀態／交易與否無關，故在 early continue 之前寫入。
    pick.source = target.kind === 'noData' ? 'estimated' : 'real';
    if (pick.status !== 'held') continue; // 已結算／已沒收者不動
    const tradedAway = pick.currentTeamId !== pick.originalTeamId
      && pick.currentTeamId !== target.currentTeamId;
    if (tradedAway) {
      bucket.skippedTraded += 1;
      coverage.skippedTradedPickIds.push(pick.id);
      continue;
    }
    pick.currentTeamId = target.currentTeamId;
    pick.ownerTeamId = target.currentTeamId;
    pick.owedTeamId = target.owedTeamId;
    pick.protection = target.protection;
    pick.status = target.status;
    pick.tradeable = target.tradeable;
  }
  return coverage;
}

/** 把真實選秀權歸屬套用到聯盟（正規化 → 套用 → 同步各隊 draftPickIds）。 */
export function applyDraftPickOwnership(
  league: League,
  ownership: DraftPickOwnershipData,
): DraftPickOwnershipCoverage {
  normalizeLeagueTradeFields(league);
  const coverage = applyDraftPickOwnershipToPicks(draftPickList(league), ownership);
  syncDraftPickIds(league);
  return coverage;
}

// ------------------------------------------------------------------ TPE

/** 某隊持有的交易特例（未排序；含已到期者，呼叫端自行過濾）。 */
export function teamTradeExceptions(league: League, teamId: string): TradeException[] {
  const team = findTeam(league, teamId);
  if (!team) return [];
  return Array.isArray(team.tradeExceptions) ? team.tradeExceptions : [];
}

export function findTradeException(
  league: League,
  teamId: string,
  tpeId: string,
): TradeException | undefined {
  return teamTradeExceptions(league, teamId).find((e) => e.id === tpeId);
}

/** 移除全聯盟已到期的 TPE（expiresDate < date 當天仍可用，隔天才移除），回傳移除清單。 */
export function removeExpiredTradeExceptions(league: League, date: string): TradeException[] {
  const removed: TradeException[] = [];
  for (const t of league.teams) {
    if (!Array.isArray(t.tradeExceptions)) continue;
    const kept: TradeException[] = [];
    for (const e of t.tradeExceptions) {
      if (e.expiresDate < date) removed.push(e);
      else kept.push(e);
    }
    t.tradeExceptions = kept;
  }
  return removed;
}

/**
 * TPE 不能用來簽自由球員（只能用來吸收別隊球員）。
 * 本函式是該規則的唯一入口：永遠回傳不通過，供自由球員模組／UI 在有人
 * 試圖以 TPE 簽人時呼叫，訊息即為拒絕原因。
 */
export function validateTpeFreeAgentSigning(
  _league: League,
  teamId: string,
): TradeValidation {
  return {
    ok: false,
    violations: [
      `交易特例（TPE）不能用來簽自由球員：${teamId} 的交易特例只能用來吸收別隊球員（交易），不能作為簽約自由球員的薪資空間或例外`,
    ],
  };
}

// ------------------------------------------------------------------ 薪資

/** 球員當季年薪（交易用；合約已到期者為 0）。
 * 優先讀正規合約 salaryByYear[0]，其次讀球員快照，無資料時以該年資底薪估算。 */
export function playerTradeSalary(league: League, player: Player): number {
  if (playerIsExpired(player)) return 0;
  const contract = findContract(league, player.id);
  if (contract) return contractCurrentSalary(contract);
  const snap = playerCurrentSalary(player);
  if (snap !== null) return snap;
  return minimumSalary(yearsOfServiceOf(player, league.currentSeason));
}

/** 薪資匹配上限（超帽球隊；待查核初值，見 BALANCE.trade）：
 * 換出 $0–$7.5M：200%＋$25 萬；$7.5M–$29M：換出＋$750 萬；
 * $29M 以上：125%＋$25 萬；超稅球隊一律 125%＋$25 萬。 */
export function maxIncomingSalary(outgoing: number, overTax: boolean): number {
  const t = BALANCE.trade;
  if (overTax) {
    return Math.floor(outgoing * t.salaryMatchOverTaxPct) + t.salaryMatchOverTaxPlus;
  }
  if (outgoing <= t.salaryMatchTier1Max) {
    return Math.floor(outgoing * t.salaryMatchTier1Pct) + t.salaryMatchTier1Plus;
  }
  if (outgoing <= t.salaryMatchTier2Max) {
    return outgoing + t.salaryMatchTier2Plus;
  }
  return Math.floor(outgoing * t.salaryMatchTier3Pct) + t.salaryMatchTier3Plus;
}

// ------------------------------------------------------------------ 選秀順位推算

/** 某隊當季選秀順位推算（階段 6 會接上真正的選秀）：
 * 依當季戰績排名，勝率最低者為第 1 順位；勝率相同時勝場少者居前，
 * 再相同時以球隊 id 排序（確定性）。戰績來源優先讀
 * league.season.standings，缺失時讀 Team.wins／losses。 */
export function pickSlotForTeam(league: League, teamId: string): number {
  const rows = league.teams.map((t) => {
    const s = league.season.standings?.[t.id];
    const wins = s ? s.wins : t.wins;
    const losses = s ? s.losses : t.losses;
    const games = wins + losses;
    return { teamId: t.id, wins, winPct: games > 0 ? wins / games : 0.5 };
  });
  rows.sort((a, b) => {
    if (a.winPct !== b.winPct) return a.winPct - b.winPct;
    if (a.wins !== b.wins) return a.wins - b.wins;
    return a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0;
  });
  const idx = rows.findIndex((r) => r.teamId === teamId);
  return idx === -1 ? rows.length : idx + 1;
}

/** 保護條件簡短中文（結算紀錄用）。 */
function protectionShortText(protection: DraftPickProtection): string {
  if (protection.conveyRanges) {
    return `分段受讓（${protection.conveyRanges.map((r) => `${r.low}-${r.high} 順位給 ${r.teamId}`).join('、')}）`;
  }
  if (protection.range) return `第 ${protection.range.low}-${protection.range.high} 順位區間保護`;
  return `前 ${protection.topN} 順位保護`;
}

/** 保護條件中文說明（總覽／紀錄用）；無保護為 null。
 * 字串寫法若解析不出（例：互換池說明「互換池 OKC/DEN/TOR…」），
 * 原樣回傳字串本身，讓總覽看得到條件文字；只有解析得出者才轉為制式說明。
 * 傳入 teamId 時，摘要字串亦可取出該隊的條款（舊存檔相容）。 */
export function protectionDescription(
  protection: DraftPickProtection | string | null,
  rolloversUsed = 0,
  teamId?: string,
): string | null {
  if (typeof protection === 'string') {
    const p = parseProtectionString(protection, teamId);
    if (!p) return protection;
    return protectionDescription(p, rolloversUsed);
  }
  if (!protection) return null;
  if (protection.conveyRanges) return protectionShortText(protection);
  if (protection.range) {
    return `第 ${protection.range.low}-${protection.range.high} 順位保護（可順延 ${protection.rolloverYears} 年，已順延 ${rolloversUsed} 年，${
      protection.convertsToSecondRound ? '順延到期轉第二輪' : '順延到期直接移交'
    }）`;
  }
  return `前 ${protection.topN} 順位保護（可順延 ${protection.rolloverYears} 年，已順延 ${rolloversUsed} 年，${
    protection.convertsToSecondRound ? '順延到期轉第二輪' : '順延到期直接移交'
  }）`;
}

/** 選秀權總覽：每隊擁有的選秀權（status 為 held 者，含別隊原屬的選秀權與保護條件），
 * 依球隊 id、再依年份、輪次、原屬球隊排序。 */
export function getDraftPickOverview(league: League): DraftPickOverviewTeam[] {
  const byTeam = new Map<string, DraftPickOverviewEntry[]>();
  for (const t of league.teams) byTeam.set(t.id, []);
  for (const p of draftPickList(league)) {
    if (p.status !== 'held') continue;
    const list = byTeam.get(p.currentTeamId);
    if (!list) continue;
    list.push({
      id: p.id,
      season: p.season,
      round: p.round,
      originalTeamId: p.originalTeamId,
      currentTeamId: p.currentTeamId,
      protection: protectionDescription(p.protection, p.rolloversUsed ?? 0, p.originalTeamId),
      status: p.status,
      owedTeamId: p.owedTeamId ?? null,
    });
  }
  return league.teams
    .map((t) => t.id)
    .sort()
    .map((teamId) => ({
      teamId,
      picks: (byTeam.get(teamId) ?? []).sort((a, b) => {
        if (a.season !== b.season) return a.season - b.season;
        if (a.round !== b.round) return a.round - b.round;
        return a.originalTeamId < b.originalTeamId ? -1 : 1;
      }),
    }));
}

// ------------------------------------------------------------------ 交易截止日

/** 某賽季的交易截止日（schedule.ts，隨年份平移）。 */
export function tradeDeadlineForYear(year: number): string {
  return scheduleDatesForYear(year).tradeDeadline;
}

/** 休賽期類階段（交易截止日規則下視為「已可交易」；freeAgency.ts 的
 * 標準名單上限檢查共用同一組階段，見 standardRosterIssues）。 */
export const OFFSEASON_PHASES = new Set(['offseason', 'draft', 'freeAgency', 'summerLeague', 'preseason']);

/** 該日期是否落在「交易截止日後到總冠軍賽結束前」的禁交易區間。
 * 截止日當天仍可交易；截止日之後、階段尚未進入休賽期者皆禁。 */
export function isTradeDeadlineBlocked(league: League, date: string): boolean {
  const deadline = tradeDeadlineForYear(league.currentSeason);
  if (date <= deadline) return false;
  return !OFFSEASON_PHASES.has(league.season.phase);
}

// ------------------------------------------------------------------ validateTrade

/** 交易限制：剛簽約自由球員的解禁日（簽約後 3 個月與 12 月 15 日取較晚者）。
 * 12 月 15 日取簽約所屬賽季的該日（7–12 月簽約取當年，1–6 月簽約取前一年 12 月）。 */
export function freeAgentTradeUnlockDate(signedDate: string): string {
  const [y, m] = signedDate.split('-').map(Number);
  const seasonYear = m >= 7 ? y : y - 1;
  const dec15 = `${seasonYear}-${BALANCE.trade.freeAgentTradeBlockMonthDay}`;
  const plusMonths = addMonthsISO(signedDate, BALANCE.trade.freeAgentTradeBlockMonths);
  return dec15 > plusMonths ? dec15 : plusMonths;
}

export function validateTrade(
  league: League,
  proposal: TradeProposal,
  date: string,
): TradeValidation {
  const violations: string[] = [];
  const fmt = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
  const seasonYear = league.currentSeason;

  if (!isValidDateString(date)) {
    violations.push(`交易日期格式不正確：${date}，須為 YYYY-MM-DD`);
    return { ok: false, violations };
  }
  const fromTeam = findTeam(league, proposal.fromTeamId);
  const toTeam = findTeam(league, proposal.toTeamId);
  if (!fromTeam) violations.push(`交易球隊不存在：${proposal.fromTeamId}`);
  if (!toTeam) violations.push(`交易球隊不存在：${proposal.toTeamId}`);
  if (proposal.fromTeamId === proposal.toTeamId) {
    violations.push('交易雙方不能是同一隊：fromTeamId 與 toTeamId 相同');
  }
  if (!fromTeam || !toTeam) return { ok: false, violations };

  const fromPlayers = proposal.fromPlayers ?? [];
  const toPlayers = proposal.toPlayers ?? [];
  const fromPicks = proposal.fromPicks ?? [];
  const toPicks = proposal.toPicks ?? [];
  const fromTpeId = proposal.fromTpeId ?? null;
  const toTpeId = proposal.toTpeId ?? null;
  // 階段 7：傷病特例（DPE）換入球員（見 types.ts TradeProposal）。
  const fromDpeId = proposal.fromDpeId ?? null;
  const toDpeId = proposal.toDpeId ?? null;
  // 階段 6 第二波：未簽約新秀的簽約權（無薪資、不佔名單，見 types.ts TradeProposal）。
  const fromRights = proposal.fromRights ?? [];
  const toRights = proposal.toRights ?? [];

  // 雙方至少要出一樣東西（球員／選秀權／簽約權／TPE／DPE 使用皆算）
  const fromOfferCount = fromPlayers.length + fromPicks.length + fromRights.length + (fromTpeId ? 1 : 0) + (fromDpeId ? 1 : 0);
  const toOfferCount = toPlayers.length + toPicks.length + toRights.length + (toTpeId ? 1 : 0) + (toDpeId ? 1 : 0);
  if (fromOfferCount === 0) violations.push(`${fromTeam.id} 沒有提出任何籌碼（球員、選秀權、簽約權或交易特例皆無）`);
  if (toOfferCount === 0) violations.push(`${toTeam.id} 沒有提出任何籌碼（球員、選秀權、簽約權或交易特例皆無）`);

  // 同一球員／選秀權／簽約權不得出現在雙方
  for (const id of fromPlayers) {
    if (toPlayers.includes(id)) violations.push(`球員 ${id} 同時出現在交易雙方`);
  }
  for (const id of fromPicks) {
    if (toPicks.includes(id)) violations.push(`選秀權 ${id} 同時出現在交易雙方`);
  }
  for (const id of fromRights) {
    if (toRights.includes(id)) violations.push(`簽約權 ${id} 同時出現在交易雙方`);
  }
  if (new Set(fromPlayers).size !== fromPlayers.length) violations.push(`${fromTeam.id} 的球員名單有重複`);
  if (new Set(toPlayers).size !== toPlayers.length) violations.push(`${toTeam.id} 的球員名單有重複`);
  if (new Set(fromPicks).size !== fromPicks.length) violations.push(`${fromTeam.id} 的選秀權名單有重複`);
  if (new Set(toPicks).size !== toPicks.length) violations.push(`${toTeam.id} 的選秀權名單有重複`);
  if (new Set(fromRights).size !== fromRights.length) violations.push(`${fromTeam.id} 的簽約權名單有重複`);
  if (new Set(toRights).size !== toRights.length) violations.push(`${toTeam.id} 的簽約權名單有重複`);

  // 簽約權存在與歸屬：該球員須持有未簽約的簽約權（draftRights 在手），
  // 且簽約權在出讓方手上。簽約權無薪資、不佔名單，故不進薪資匹配與名單檢查。
  // 注意：未簽約新秀的 teamId 仍是選中球隊（持有者標記、尚未進名單），
  // 是否已簽約以 draftRights 是否存在判定（簽約時清除），不用 teamId 判定。
  const checkRights = (ids: string[], team: Team): Player[] => {
    const out: Player[] = [];
    for (const id of ids) {
      const p = league.players.find((x) => x.id === id);
      if (!p) {
        violations.push(`簽約權球員不存在：${id}`);
        continue;
      }
      if (!p.draftRights) {
        violations.push(`簽約權不存在：${displayName(p)}（${id}）沒有未簽約的簽約權可交易（已簽約或從未持有簽約權）`);
        continue;
      }
      if (p.draftRights.teamId !== team.id) {
        violations.push(`簽約權歸屬不符：${displayName(p)}（${id}）的簽約權目前在 ${p.draftRights.teamId} 手上，不在 ${team.id} 手上`);
        continue;
      }
      out.push(p);
    }
    return out;
  };
  checkRights(fromRights, fromTeam);
  checkRights(toRights, toTeam);

  // 球員存在與歸屬
  const playerById = new Map(league.players.map((p) => [p.id, p]));
  const checkPlayers = (ids: string[], team: Team, side: string): Player[] => {
    const out: Player[] = [];
    for (const id of ids) {
      const p = playerById.get(id);
      if (!p) {
        violations.push(`球員不存在：${id}（${side}）`);
        continue;
      }
      if (p.retired) {
        violations.push(`已退休球員不能交易：${displayName(p)}（${id}）已退休`);
        continue;
      }
      if (p.teamId !== team.id) {
        violations.push(
          `球員歸屬不符：${displayName(p)}（${id}）目前屬於 ${p.teamId ?? '自由球員'}，不在 ${team.id} 隊上，不能由 ${team.id} 交易出去`,
        );
        continue;
      }
      // 階段 6 第二波：未簽約新秀（帶 draftRights）不能當球員交易——
      // 他還沒有合約、不是名單球員，只能交易他的簽約權（fromRights／toRights）。
      if (p.draftRights) {
        violations.push(`未簽約新秀不能當球員交易：${displayName(p)}（${id}）尚未簽約，只能交易他的簽約權`);
        continue;
      }
      out.push(p);
    }
    return out;
  };
  const fromPlayerObjs = checkPlayers(fromPlayers, fromTeam, 'from');
  const toPlayerObjs = checkPlayers(toPlayers, toTeam, 'to');

  // 選秀權存在、歸屬與狀態
  const pickById = new Map(draftPickList(league).map((p) => [p.id, p]));
  const checkPicks = (ids: string[], team: Team): DraftPick[] => {
    const out: DraftPick[] = [];
    for (const id of ids) {
      const p = pickById.get(id);
      if (!p) {
        violations.push(`選秀權不存在：${id}`);
        continue;
      }
      if (p.currentTeamId !== team.id) {
        violations.push(`選秀權歸屬不符：${id}（${formatDraftPickWithOrigin(p)}）目前由 ${p.currentTeamId} 持有，不在 ${team.id} 手上`);
        continue;
      }
      if (p.status !== 'held') {
        violations.push(`選秀權不能交易：${id}（${formatDraftPick(p)}）狀態為「${p.status}」，只有持有中（held）的選秀權可以交易`);
        continue;
      }
      if (p.tradeable === false) {
        violations.push(`選秀權不能直接交易：${id}（${formatDraftPickWithOrigin(p)}）為有條件持有（保護／互換池／條件轉讓，歸屬須待選秀順位確定，不可當成無條件可交易的首輪）`);
        continue;
      }
      out.push(p);
    }
    return out;
  };
  const fromPickObjs = checkPicks(fromPicks, fromTeam);
  const toPickObjs = checkPicks(toPicks, toTeam);

  // TPE 存在、歸屬、未到期、有額度
  const checkTpe = (tpeId: string | null, team: Team): TradeException | null => {
    if (!tpeId) return null;
    const tpe = findTradeException(league, team.id, tpeId);
    if (!tpe) {
      violations.push(`交易特例不存在：${tpeId} 不屬於 ${team.id}`);
      return null;
    }
    if (tpe.amount <= 0) violations.push(`交易特例已用完：${tpeId}（${team.id}）剩餘額度為 ${fmt(tpe.amount)}`);
    if (date > tpe.expiresDate) {
      violations.push(`交易特例已到期：${tpeId}（${team.id}）已於 ${tpe.expiresDate} 到期（一年期），不能再使用`);
    }
    return tpe;
  };
  const fromTpe = checkTpe(fromTpeId, fromTeam);
  const toTpe = checkTpe(toTpeId, toTeam);

  // 階段 7：傷病特例（DPE）存在、歸屬、未使用、未到期；DPE 只能吸收
  // 第一名換入球員的薪資（不可合併多名球員、不可與換出薪資合併），
  // 該球員薪資不得超過特例額度。
  const checkDpe = (
    dpeId: string | null,
    team: Team,
    incomingPlayers: Player[],
  ): { id: string; amount: number } | null => {
    if (!dpeId) return null;
    const dpe = findDpe(league, dpeId);
    if (!dpe) {
      violations.push(`傷病特例不存在：${dpeId} 不屬於 ${team.id}`);
      return null;
    }
    if (dpe.teamId !== team.id) {
      violations.push(`傷病特例歸屬不符：${dpeId} 屬於 ${dpe.teamId}，${team.id} 不能使用`);
      return null;
    }
    if (dpe.used) {
      violations.push(`傷病特例已使用過：${dpeId}（${team.id}）每筆特例只能用一次`);
    }
    if (date > dpe.expiryDate) {
      violations.push(`傷病特例已到期：${dpeId}（${team.id}）已於 ${dpe.expiryDate} 到期，不能再使用`);
    }
    if (incomingPlayers.length === 0) {
      violations.push(`傷病特例使用不當：${team.id} 使用傷病特例 ${dpeId}，卻沒有換入任何球員（傷病特例只能用來換入一名球員）`);
      return dpe;
    }
    const first = incomingPlayers[0]!;
    const firstSalary = playerTradeSalary(league, first);
    if (firstSalary > dpe.amount) {
      violations.push(
        `傷病特例（DPE）額度不足：${team.id} 用特例 ${dpeId} 換入 ${displayName(first)}，其薪資 ${fmt(firstSalary)} 超過特例額度 ${fmt(dpe.amount)}（DPE 只能換入薪資不超過額度的一名球員）`,
      );
    }
    return dpe;
  };
  const fromDpe = checkDpe(fromDpeId, fromTeam, toPlayerObjs);
  const toDpe = checkDpe(toDpeId, toTeam, fromPlayerObjs);

  // 交易截止日：截止日後到總冠軍賽結束前不能交易
  if (isTradeDeadlineBlocked(league, date)) {
    violations.push(
      `交易截止日已過：${tradeDeadlineForYear(seasonYear)} 之後到總冠軍賽結束前不能交易（目前階段：${league.season.phase}，交易日 ${date}；須等到休賽期）`,
    );
  }

  // 個別球員的交易限制（NTC／剛簽約／剛續約加薪／剛交易合併／合約到期）
  const checkPlayerRestrictions = (players: Player[], team: Team): void => {
    const packageSize = players.length;
    for (const p of players) {
      const c: Contract | undefined = findContract(league, p.id);
      const label = `${displayName(p)}（${p.id}）`;
      if (c?.noTradeClause) {
        violations.push(`不可交易條款：${label} 的合約有不可交易條款（no-trade clause），不得被交易`);
      }
      if (playerIsExpired(p)) {
        violations.push(`合約已到期：${label} 的合約已到期（目前為自由球員狀態），不能交易`);
      }
      const signedDate = c?.signedDate ?? c?.signedOn ?? null;
      if (signedDate) {
        const unlock = freeAgentTradeUnlockDate(signedDate);
        if (date < unlock) {
          violations.push(
            `剛簽約限制：${label} 於 ${signedDate} 簽約，簽約後 3 個月或 12 月 15 日之前不能交易（取較晚者），解禁日為 ${unlock}，交易日 ${date} 尚在限制期內`,
          );
        }
      }
      const extDate = c?.extensionDate ?? null;
      const extRaise = typeof c?.extensionRaisePct === 'number' ? c.extensionRaisePct : null;
      if (extDate && extRaise !== null && extRaise >= BALANCE.trade.extensionTradeBlockRaisePct) {
        const unlock = addMonthsISO(extDate, BALANCE.trade.extensionTradeBlockMonths);
        if (date < unlock) {
          violations.push(
            `剛續約限制：${label} 於 ${extDate} 續約且加薪 ${Math.round(extRaise * 100)}%（≥20%），續約後 ${BALANCE.trade.extensionTradeBlockMonths} 個月內不能交易，解禁日為 ${unlock}，交易日 ${date} 尚在限制期內`,
          );
        }
      }
      const acquiredDate = c?.acquiredViaTradeDate ?? c?.acquiredOn ?? null;
      if (acquiredDate && packageSize >= 2) {
        const days = daysBetween(acquiredDate, date);
        if (days < BALANCE.trade.acquiredTradeBlockDays) {
          violations.push(
            `剛交易合併限制：${label} 於 ${acquiredDate} 才經交易取得，${BALANCE.trade.acquiredTradeBlockDays} 天內不能與其他球員合併成一包換出（取得後僅 ${days} 天；單獨換出可以，但 ${team.id} 本次一併送出 ${packageSize} 名球員）`,
          );
        }
      }
    }
  };
  checkPlayerRestrictions(fromPlayerObjs, fromTeam);
  checkPlayerRestrictions(toPlayerObjs, toTeam);

  // 薪資匹配（TPE／DPE 吸收的部分不計入匹配，剩餘部分才按換出薪資算）
  const salaryOf = (players: Player[]): number =>
    players.reduce((sum, p) => sum + playerTradeSalary(league, p), 0);
  const checkSalary = (
    team: Team,
    outgoingPlayers: Player[],
    incomingPlayers: Player[],
    tpe: TradeException | null,
    dpe: { id: string; amount: number } | null = null,
  ): void => {
    const outgoing = salaryOf(outgoingPlayers);
    const incoming = salaryOf(incomingPlayers);
    if (incoming === 0) return;
    const payroll = teamPayrollForSeason(team, league.players, seasonYear, league.contracts).payroll;
    const cap = salaryCapForSeason(seasonYear);
    const tax = taxLineForSeason(seasonYear);
    const tpeAmount = tpe ? tpe.amount : 0;
    // 階段 7：DPE 只吸收第一名換入球員的薪資（上限為特例額度）。
    const dpeAbsorbed = dpe && incomingPlayers.length > 0
      ? Math.min(salaryOf([incomingPlayers[0]!]), dpe.amount)
      : 0;
    const toMatch = Math.max(0, incoming - tpeAmount - dpeAbsorbed);
    if (toMatch === 0) return; // 全數由 TPE／DPE 吸收，不須薪資匹配
    if (tpe && incoming > tpeAmount) {
      // TPE 不能與換出薪資合併：剩餘部分只按換出薪資算匹配（見下方），不把 TPE 額度加進去。
    }
    if (payroll <= cap) {
      // 有薪資空間：交易後薪資不超過薪資帽即可直接吸收（TPE 吸收的部分不佔空間檢查）。
      const after = payroll - outgoing + toMatch;
      if (after > cap) {
        violations.push(
          `薪資空間不足：${team.id} 交易後總薪資 ${fmt(after)} 超過薪資帽 ${fmt(cap)}（目前總薪資 ${fmt(payroll)}，送出 ${fmt(outgoing)}，換入 ${fmt(incoming)}${
            tpe ? `，其中 ${fmt(Math.min(incoming, tpeAmount))} 由交易特例吸收` : ''
          }）`,
        );
      }
    } else {
      // 超帽：分級匹配（超稅隊伍一律 125%＋$25 萬）
      const overTax = payroll > tax;
      const maxIn = maxIncomingSalary(outgoing, overTax);
      if (toMatch > maxIn) {
        const tier = overTax
          ? '超稅球隊一律 125%＋$250,000'
          : outgoing <= BALANCE.trade.salaryMatchTier1Max
            ? '換出 $0–$7.5M：200%＋$250,000'
            : outgoing <= BALANCE.trade.salaryMatchTier2Max
              ? '換出 $7.5M–$29M：換出＋$7,500,000'
              : '換出 $29M 以上：125%＋$250,000';
        violations.push(
          `薪資匹配不符：${team.id} 換入 ${fmt(toMatch)} 超過上限 ${fmt(maxIn)}（${tier}；換出 ${fmt(outgoing)}，目前總薪資 ${fmt(payroll)}，${overTax ? `已超過奢侈稅線 ${fmt(tax)}` : `未超過奢侈稅線 ${fmt(tax)}`}${
            tpe ? `；其中 ${fmt(Math.min(incoming, tpeAmount))} 由交易特例吸收，不計入匹配` : ''
          }）`,
        );
      }
    }
  };
  // TPE／DPE 使用了卻沒有換入任何球員
  if (fromTpe && toPlayerObjs.length === 0) {
    violations.push(`交易特例使用不當：${fromTeam.id} 使用交易特例 ${fromTpe.id}，卻沒有換入任何球員（交易特例只能用來吸收別隊球員）`);
  }
  if (toTpe && fromPlayerObjs.length === 0) {
    violations.push(`交易特例使用不當：${toTeam.id} 使用交易特例 ${toTpe.id}，卻沒有換入任何球員（交易特例只能用來吸收別隊球員）`);
  }
  if (fromDpe && toPlayerObjs.length === 0) {
    violations.push(`傷病特例使用不當：${fromTeam.id} 使用傷病特例 ${fromDpe.id}，卻沒有換入任何球員（傷病特例只能用來換入一名球員）`);
  }
  if (toDpe && fromPlayerObjs.length === 0) {
    violations.push(`傷病特例使用不當：${toTeam.id} 使用傷病特例 ${toDpe.id}，卻沒有換入任何球員（傷病特例只能用來換入一名球員）`);
  }
  checkSalary(fromTeam, fromPlayerObjs, toPlayerObjs, fromTpe, fromDpe);
  checkSalary(toTeam, toPlayerObjs, fromPlayerObjs, toTpe, toDpe);

  // 名單限制（交易後雙方皆須在限制內）
  const countAfter = (team: Team, outPlayers: Player[], inPlayers: Player[]): { standard: number } => {
    return {
      standard: team.rosterIds.length - outPlayers.length + inPlayers.length,
    };
  };
  const rosterPhase = OFFSEASON_PHASES.has(league.season.phase) ? 'offseason' : 'regular';
  for (const [team, outP, inP] of [
    [fromTeam, fromPlayerObjs, toPlayerObjs],
    [toTeam, toPlayerObjs, fromPlayerObjs],
  ] as const) {
    const after = countAfter(team, outP, inP);
    const check = checkRosterLimits(after.standard, rosterPhase);
    for (const issue of check.issues) {
      violations.push(
        `名單限制：交易後 ${team.id} ${issue}（標準名單 ${after.standard} 人；${rosterPhase === 'offseason' ? '休賽期標準名單上限 21 人' : '例行賽標準名單須為 14–15 人'}）`,
      );
    }
  }

  // Stepien 規則：交易後任一隊不得連續兩年沒有第一輪選秀權。
  // 只擋「交易本身造成」的缺口：交易前該隊在該兩年至少有一年有首輪、
  // 交易後兩年皆無，才違規（交易前已連續兩年無首輪者——例：選秀權被沒收的
  // LAC 2030–2031——交易本身沒有造成缺口，不因此擋下該隊所有交易）。
  // 持有數只計「無條件持有」的首輪（status held 且 tradeable 不是 false）：
  // 有條件持有（保護／互換池）按研究檔 §4.2 以「可能無籤」的最壞情況計，
  // 不算持有（見 trade-rules-2025-26.md §4.2）。
  const allPicks = draftPickList(league);
  if (allPicks.length > 0) {
    const holderBefore = new Map<string, string>();
    const holderAfter = new Map<string, string>();
    for (const p of allPicks) {
      if (p.status !== 'held' || p.tradeable === false) continue;
      holderBefore.set(p.id, p.currentTeamId);
      holderAfter.set(p.id, p.currentTeamId);
    }
    for (const pick of fromPickObjs) holderAfter.set(pick.id, toTeam.id);
    for (const pick of toPickObjs) holderAfter.set(pick.id, fromTeam.id);
    const futureSeasons = [...new Set(
      allPicks.filter((p) => p.status === 'held' && p.season > seasonYear).map((p) => p.season),
    )].sort((a, b) => a - b);
    const holdsFirst = (holder: Map<string, string>, teamId: string, season: number): boolean =>
      allPicks.some((p) => {
        if (p.status !== 'held' || p.tradeable === false || p.round !== 1 || p.season !== season) return false;
        return holder.get(p.id) === teamId;
      });
    for (const team of [fromTeam, toTeam]) {
      for (let i = 0; i + 1 < futureSeasons.length; i++) {
        const y1 = futureSeasons[i] as number;
        const y2 = futureSeasons[i + 1] as number;
        if (y2 !== y1 + 1) continue; // 只檢查連續兩年
        const hadOne = holdsFirst(holderBefore, team.id, y1) || holdsFirst(holderBefore, team.id, y2);
        const hasNoneAfter = !holdsFirst(holderAfter, team.id, y1) && !holdsFirst(holderAfter, team.id, y2);
        if (hadOne && hasNoneAfter) {
          violations.push(
            `Stepien 規則：交易後 ${team.id} 在 ${y1} 年與 ${y2} 年連續兩年沒有第一輪選秀權（不得連續兩年沒有首輪）`,
          );
        }
      }
    }
  }

  return { ok: violations.length === 0, violations };
}

// ------------------------------------------------------------------ applyTrade

let tpeCounter = 0;

function nextTpeId(league: League, teamId: string, date: string): string {
  tpeCounter += 1;
  const n = league.teams.reduce((sum, t) => sum + (t.tradeExceptions ?? []).length, 0) + tpeCounter;
  return `TPE-${teamId}-${date}-${n}`;
}

function describePick(p: DraftPick): string {
  return formatDraftPickWithOrigin(p);
}

function describeSide(
  players: Player[],
  picks: DraftPick[],
  tpeAbsorbed: number,
  rights: Player[] = [],
): string {
  const parts: string[] = [];
  for (const p of players) parts.push(displayName(p));
  for (const pk of picks) parts.push(describePick(pk));
  for (const p of rights) parts.push(`${displayName(p)}（簽約權）`);
  if (tpeAbsorbed > 0) parts.push(`以交易特例吸收 $${tpeAbsorbed.toLocaleString('en-US')}`);
  return parts.length > 0 ? parts.join('、') : '無';
}

/**
 * 執行交易：先 validate，通過後才更新名單、薪資表（合約 teamId 與快照）、
 * 選秀權歸屬、TPE（產生／消耗）、球員的交易取得日、輪替（被換走的人移出
 * 輪替），並寫進異動／歷史紀錄；不通過時不動任何狀態。
 * 交易後自動裁員（階段 5 修正回合）：休賽期／季前交易用 21 人上限合法地
 * 把球隊推到 16–17 人，之後若無裁員或開季檢查，球隊會帶著 16 人開季、
 * 例行賽規則反而把他鎖死在 16 人；故成交後任一方標準名單 >15 人
 * 即依裁員計畫立刻裁掉（走讓渡，死錢最少、價值最低者先裁，
 * 與開季前裁員同一順序——執行面近似 tradeAi.incomingWaiveCost 的裁員計畫；
 * 該函式留在 tradeAi.ts 作 AI 估價用，本處不直接引用以避免 trade↔tradeAi
 * 循環 import），並立即結算讓渡。例行賽交易驗證已擋 >15 人，此處為空操作。
 * 回傳 { ok, violations, transaction, autoWaived }；不通過時 transaction 為 null。
 */
export function applyTrade(
  league: League,
  proposal: TradeProposal,
  date: string,
): TradeResult {
  normalizeLeagueTradeFields(league);
  const validation = validateTrade(league, proposal, date);
  if (!validation.ok) {
    return { ok: false, violations: validation.violations, transaction: null, autoWaived: [] };
  }
  const seasonYear = league.currentSeason;
  const fromTeam = findTeam(league, proposal.fromTeamId) as Team;
  const toTeam = findTeam(league, proposal.toTeamId) as Team;
  const fmt = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

  const fromPlayers = (proposal.fromPlayers ?? []).map((id) => findPlayer(league, id) as Player);
  const toPlayers = (proposal.toPlayers ?? []).map((id) => findPlayer(league, id) as Player);
  const fromPicks = (proposal.fromPicks ?? []).map(
    (id) => draftPickList(league).find((p) => p.id === id) as DraftPick,
  );
  const toPicks = (proposal.toPicks ?? []).map(
    (id) => draftPickList(league).find((p) => p.id === id) as DraftPick,
  );
  const fromTpe = proposal.fromTpeId ? findTradeException(league, fromTeam.id, proposal.fromTpeId) ?? null : null;
  const toTpe = proposal.toTpeId ? findTradeException(league, toTeam.id, proposal.toTpeId) ?? null : null;

  // 交易前薪資（TPE 產生判定用：超帽隊伍送出多於換入時產生新 TPE）
  const payrollBefore = new Map<string, number>();
  for (const t of [fromTeam, toTeam]) {
    payrollBefore.set(
      t.id,
      teamPayrollForSeason(t, league.players, seasonYear, league.contracts).payroll,
    );
  }
  const cap = salaryCapForSeason(seasonYear);
  const salaryOf = (players: Player[]): number =>
    players.reduce((sum, p) => sum + playerTradeSalary(league, p), 0);
  const fromOut = salaryOf(fromPlayers);
  const toOut = salaryOf(toPlayers);

  // ---- 移動球員：名單、teamId、Bird 年數歸零、交易取得日、輪替移除 ----
  const movePlayers = (players: Player[], from: Team, to: Team): void => {
    for (const p of players) {
      from.rosterIds = from.rosterIds.filter((id) => id !== p.id);
      to.rosterIds.push(p.id);
      p.teamId = to.id;
      p.yearsInTeam = 0; // 換隊後連續在隊年數歸零（Bird 權利重新累計）
      // 輪替：被換走的人移出原隊輪替（先發／板凳／目標分鐘皆清）
      from.rotation.starters = (from.rotation.starters ?? []).filter((id) => id !== p.id);
      from.rotation.benchOrder = (from.rotation.benchOrder ?? []).filter((id) => id !== p.id);
      if (from.rotation.targetMinutes) delete from.rotation.targetMinutes[p.id];
      const c = findContract(league, p.id);
      if (c) {
        c.teamId = to.id;
        c.acquiredOn = date;
        c.acquiredViaTradeDate = date;
        c.birdYears = 0;
        c.birdRights = 'none';
        syncPlayerContractSnapshot(p, c);
      }
    }
  };
  movePlayers(fromPlayers, fromTeam, toTeam);
  movePlayers(toPlayers, toTeam, fromTeam);

  // ---- 移動選秀權：歸屬、債權人、draftPickIds 同步 ----
  const movePicks = (picks: DraftPick[], to: Team): void => {
    for (const p of picks) {
      p.currentTeamId = to.id;
      p.ownerTeamId = to.id;
      p.owedTeamId = to.id !== p.originalTeamId ? to.id : null;
    }
  };
  movePicks(fromPicks, toTeam);
  movePicks(toPicks, fromTeam);
  syncDraftPickIds(league);

  // ---- 移動簽約權（階段 6 第二波）：未簽約新秀的簽約權換手（球員本身尚未簽約，
  // 只改 draftRights.teamId 與 nbaRights；無薪資、不佔名單）----
  const fromRightsObjs = (proposal.fromRights ?? []).map((id) => findPlayer(league, id) as Player);
  const toRightsObjs = (proposal.toRights ?? []).map((id) => findPlayer(league, id) as Player);
  const moveRights = (players: Player[], to: Team): void => {
    for (const p of players) {
      if (p.draftRights) p.draftRights = { ...p.draftRights, teamId: to.id };
      p.nbaRights = to.id;
    }
  };
  moveRights(fromRightsObjs, toTeam);
  moveRights(toRightsObjs, fromTeam);

  // ---- TPE 消耗：吸收額度＝換入薪資與 TPE 金額取小者；用完即移除 ----
  const consumeTpe = (team: Team, tpe: TradeException | null, incoming: number): number => {
    if (!tpe) return 0;
    const absorbed = Math.min(incoming, tpe.amount);
    tpe.amount -= absorbed;
    if (tpe.amount <= 0) {
      team.tradeExceptions = (team.tradeExceptions ?? []).filter((e) => e.id !== tpe.id);
    }
    return absorbed;
  };
  const fromAbsorbed = consumeTpe(fromTeam, fromTpe, toOut);
  const toAbsorbed = consumeTpe(toTeam, toTpe, fromOut);

  // ---- 階段 7：DPE 消耗——每筆特例只能用一次，成交即標 used=true
  // （validateTrade 已驗證特例歸屬、未使用、未過期、額度足夠）。
  if (proposal.fromDpeId) useDpe(league, proposal.fromDpeId, date);
  if (proposal.toDpeId) useDpe(league, proposal.toDpeId, date);

  // ---- TPE 產生：超帽隊伍送出薪資多於換入時，差額成為新 TPE（一年期） ----
  const generated: Array<{ teamId: string; amount: number }> = [];
  const maybeGenerate = (team: Team, outgoing: number, incoming: number): void => {
    const before = payrollBefore.get(team.id) ?? 0;
    if (before <= cap) return; // 薪資帽下隊伍不產生 TPE（直接以薪資空間吸收）
    if (outgoing <= incoming) return;
    const topPlayer = (team === fromTeam ? fromPlayers : toPlayers)
      .sort((a, b) => playerTradeSalary(league, b) - playerTradeSalary(league, a))[0];
    const tpe: TradeException = {
      id: nextTpeId(league, team.id, date),
      teamId: team.id,
      amount: outgoing - incoming,
      createdDate: date,
      expiresDate: addDaysISO(date, BALANCE.trade.tpeExpiryDays),
      sourcePlayerId: topPlayer ? topPlayer.id : null,
    };
    if (!team.tradeExceptions) team.tradeExceptions = [];
    team.tradeExceptions.push(tpe);
    generated.push({ teamId: team.id, amount: tpe.amount });
  };
  maybeGenerate(fromTeam, fromOut, toOut);
  maybeGenerate(toTeam, toOut, fromOut);

  // ---- 交易後自動裁員（階段 5 修正回合，見本函式文件說明）----
  // 先裁員、再寫異動紀錄，讓交易紀錄的描述一併註明裁員結果；
  // 讓渡立即結算（認領日＋2 天、結算日＋3 天），避免被裁球員在無逐日推進
  // 的流程裡一直停在讓渡名單上（pool 已隱藏、進不了自由球員市場）。
  // autoUserTeam 不傳（預設 false）：玩家球隊不由 AI 代認領（與
  // completeMarketTail 的 UI 流程一致；腳本流程的認領由每日流程與
  // completeMarketTail 的 autoUserTeam:true 覆蓋）。
  const autoWaived: Array<{ teamId: string; playerId: string }> = [];
  for (const t of [fromTeam, toTeam]) {
    const trimmed = trimTeamToRegularLimits(league, t, date);
    autoWaived.push(...trimmed.waived);
  }
  if (autoWaived.length > 0) {
    settleWaiversAfterCut(league, date);
  }

  // ---- 異動／歷史紀錄 ----
  const description = `${fromTeam.id} 得到 ${describeSide(toPlayers, toPicks, fromAbsorbed, toRightsObjs)}；${toTeam.id} 得到 ${describeSide(fromPlayers, fromPicks, toAbsorbed, fromRightsObjs)}${autoWaived.length > 0
    ? `（交易後名單超編，依裁員計畫裁掉 ${autoWaived.map((w) => { const p = findPlayer(league, w.playerId); return p ? displayName(p) : w.playerId; }).join('、')}，走讓渡）`
    : ''
    }`;
  const txnId = `txn-${seasonYear}-trade-${league.transactions.length + 1}`;
  const transaction: Transaction = {
    id: txnId,
    date,
    season: seasonYear,
    type: 'trade',
    teamIds: [fromTeam.id, toTeam.id],
    playerIds: [...fromPlayers.map((p) => p.id), ...toPlayers.map((p) => p.id), ...fromRightsObjs.map((p) => p.id), ...toRightsObjs.map((p) => p.id)],
    pickIds: [...fromPicks.map((p) => p.id), ...toPicks.map((p) => p.id)],
    cashUsd: 0,
    description,
    aiEvaluation: null,
  };
  league.transactions.push(transaction);
  const history: HistoryRecord = {
    id: `hist-${seasonYear}-trade-${league.transactions.length}`,
    season: seasonYear,
    date,
    kind: 'trade',
    title: description,
    detail: [
      `${fromTeam.id} 送出 ${fmt(fromOut)}、換入 ${fmt(toOut)}`,
      `${toTeam.id} 送出 ${fmt(toOut)}、換入 ${fmt(fromOut)}`,
      ...generated.map((g) => `${g.teamId} 產生交易特例 ${fmt(g.amount)}（一年期）`),
    ].join('；'),
    teamId: fromTeam.id,
    playerId: fromPlayers[0]?.id ?? toPlayers[0]?.id ?? null,
  };
  league.history.push(history);
  league.updatedAt = new Date().toISOString();

  return { ok: true, violations: [], transaction, autoWaived };
}

// ------------------------------------------------------------------ 選秀權結算（階段 6 前的暫行處理）

function recordPickSettle(
  league: League,
  pick: DraftPick,
  note: string,
  kind: HistoryRecord['kind'],
): void {
  const date = league.season.currentDate;
  league.transactions.push({
    id: `txn-${league.currentSeason}-pick-${league.transactions.length + 1}`,
    date,
    season: league.currentSeason,
    type: 'draft',
    teamIds: [pick.originalTeamId, pick.currentTeamId].filter((v, i, a) => a.indexOf(v) === i),
    playerIds: [],
    pickIds: [pick.id],
    cashUsd: 0,
    description: note,
    aiEvaluation: null,
  });
  league.history.push({
    id: `hist-${league.currentSeason}-pick-${league.history.length + 1}`,
    season: league.currentSeason,
    date,
    kind,
    title: note,
    detail: '',
    teamId: pick.currentTeamId,
    playerId: null,
  });
}

/**
 * 選秀權結算（階段 6 開放前的暫行處理；年份到了的選秀權在此處理）：
 * - 保護觸發（原屬球隊順位 ≤ topN）且尚可順延 → 順延至下一年，持有者回到
 *   原屬球隊，債權人（owedTeamId）保留，下一年再判定。
 * - 保護觸發、順延用完、convertsToSecondRound 為 true → 轉為第二輪、
 *   下一年選秀，移交給受讓球隊。
 * - 保護觸發、順延用完、不轉第二輪 → 保護到期，選秀權直接移交給受讓球隊。
 * - 未觸發保護：有受讓球隊者移交（status 'conveyed'，階段 6 選秀使用）；
 *   自家選秀權則作廢（status 'expired'，選秀尚未開放）。
 * 每筆處理皆寫進異動／歷史紀錄；回傳處理清單。
 *
 * 階段 6 第二波（opts.draftOpen = true，選秀已開放）：
 * - 順位改以 opts.draftOrder（樂透＋戰績排出的真實順位）判定保護，
 *   未傳時退回 pickSlotForTeam（舊行為；第二輪退回 30＋戰績排名）。
 * - 自家選秀權不再作廢：留在本年待選秀使用（action 'keep'，不寫異動紀錄）。
 * - 保護觸發順延時，優先把債權「合併」進原屬球隊下一年同輪的自家選秀權
 *   （該物件改記 owedTeamId／protection／rolloversUsed，不可交易），
 *   本年選秀權留在原屬球隊手上待選秀使用；下一年無乾淨的自家選秀權可合併時
 *   才退回舊做法（本物件 season＋1，本年順位由原屬球隊以「無對應物件」
 *   持有，見 lottery.ts buildDraftSlots）。合併是為了不讓同一（原屬球隊、
 *   年份、輪次）出現兩張選秀權物件（舊做法的順延會複製出一張，
 *   下一年選秀時同一順位會出現兩個持有者）。
 * - 轉第二輪時同理：優先合併進原屬球隊下一年第二輪的自家選秀權。
 * 階段 6 修正回合（保護條款範圍判斷）：
 * - 保護觸發改以 isProtectionTriggered 判定：前 N 保護為順位 ≤ topN（含邊界）、
 *   區間保護為順位落在 [low, high] 內（含邊界）；分段受讓（conveyRanges，
 *   例：SAS 2027：1-16 給 OKC、17-30 給 SAC）依順位段決定受讓隊。
 * - 字串保護以原屬球隊為準解析（parseProtectionString 傳 teamId），故舊存檔
 *   的摘要字串（例：LAC 2028「條件轉讓 LAC/PHI（BOS相關，保護 LAC 1-16; PHI 9-30）」）
 *   亦可正確觸發，不再誤判為無保護而移交。
 * - 保護觸發但無債權人時（自家持有、互換池條件已消滅），義務消滅、本年順位
 *   由原屬球隊使用，不順延（避免下一年憑空多出有條件選秀權）。
 * - draftOpen 的 keep 分支清除有條件持有狀態（protection 歸 null、
 *   tradeable 歸 true）：結算完確定歸屬的選秀權必須可以交易
 *   （例：LAL 2028 首輪／次輪結算前標有條件、不可交易，結算後須可交易）。
 */
export function settleDraftPicksForSeason(
  league: League,
  draftYear: number,
  opts: {
    draftOrder?: { round1: Map<string, number>; round2: Map<string, number> };
    draftOpen?: boolean;
  } = {},
): DraftPickSettleAction[] {
  normalizeLeagueTradeFields(league);
  const draftOpen = opts.draftOpen === true;
  const actions: DraftPickSettleAction[] = [];
  const due = draftPickList(league).filter((p) => p.status === 'held' && p.season === draftYear);
  /** 本年真實順位（樂透＋戰績；未傳 draftOrder 時退回戰績排名，舊行為）。 */
  const slotFor = (pick: DraftPick): number => {
    if (opts.draftOrder) {
      const map = pick.round === 1 ? opts.draftOrder.round1 : opts.draftOrder.round2;
      const slot = map.get(pick.originalTeamId);
      if (typeof slot === 'number') return slot;
    }
    return pick.round === 1
      ? pickSlotForTeam(league, pick.originalTeamId)
      : 30 + pickSlotForTeam(league, pick.originalTeamId);
  };
  /** 找下一年同輪的「乾淨」自家選秀權（持有中、無債權、無保護），供順延合併用。 */
  const cleanNextYearPick = (pick: DraftPick, round: 1 | 2): DraftPick | undefined =>
    draftPickList(league).find(
      (q) =>
        q.status === 'held' &&
        q.originalTeamId === pick.originalTeamId &&
        q.season === draftYear + 1 &&
        q.round === round &&
        (q.owedTeamId === null || q.owedTeamId === undefined) &&
        q.protection === null,
    );
  for (const pick of due) {
    const slot = slotFor(pick);
    // 字串保護以原屬球隊為準解析（舊存檔的摘要字串亦可取出本隊條款，
    // 例：LAC 2028 摘要中的 'LAC 1-16'；見 parseProtectionString）。
    const protection = typeof pick.protection === 'string'
      ? parseProtectionString(pick.protection, pick.originalTeamId)
      : pick.protection;
    // 分段受讓（例：SAS 2027：1-16 給 OKC、17-30 給 SAC）：順位落在哪段
    // 就移交給該段球隊；無段命中時退回一般邏輯（不憑空決定受讓隊）。
    if (protection?.conveyRanges) {
      const hit = protection.conveyRanges.find((r) => slot >= r.low && slot <= r.high);
      if (hit) {
        pick.status = 'conveyed';
        pick.currentTeamId = hit.teamId;
        pick.ownerTeamId = hit.teamId;
        pick.owedTeamId = null;
        const note = `選秀權分段移交：${teamNameZh(league, pick.originalTeamId)}的 ${formatDraftPick(pick)}落在第 ${slot} 順位，依條件移交給${teamNameZh(league, hit.teamId)}（${hit.low}-${hit.high} 順位段）`;
        recordPickSettle(league, pick, note, 'trade');
        actions.push({ pickId: pick.id, action: 'convey', note });
        continue;
      }
    }
    const triggered = protection !== null && isProtectionTriggered(protection, slot);
    if (triggered && protection) {
      // 無債權人：保護觸發即義務消滅（例：互換池中本隊籤的保護、或條件
      // 已因保護而消滅），本年順位由原屬球隊使用，不順延——順延須有
      // 等待的受讓球隊，否則下一年會憑空多出有條件選秀權。
      if (!pick.owedTeamId || pick.owedTeamId === pick.originalTeamId) {
        const label = formatDraftPick(pick);
        pick.currentTeamId = pick.originalTeamId;
        pick.ownerTeamId = pick.originalTeamId;
        pick.owedTeamId = null;
        pick.protection = null;
        pick.tradeable = true;
        const note = `選秀權保護觸發、義務消滅：${teamNameZh(league, pick.originalTeamId)}的 ${label}落在第 ${slot} 順位（${protectionShortText(protection)}），無受讓球隊，本年順位由原屬球隊使用`;
        actions.push({ pickId: pick.id, action: 'keep', note });
        continue;
      }
      const maxRollover = protection.rolloverYears ?? BALANCE.trade.protectionMaxRolloverYears;
      const used = pick.rolloversUsed ?? 0;
      if (used < maxRollover) {
        if (draftOpen) {
          const target = cleanNextYearPick(pick, pick.round);
          if (target) {
            target.owedTeamId = pick.owedTeamId;
            target.protection = { ...protection, rolloverYears: maxRollover };
            target.rolloversUsed = used + 1;
            target.tradeable = false;
            pick.currentTeamId = pick.originalTeamId;
            pick.ownerTeamId = pick.originalTeamId;
            // 債權已移至下一年選秀權，原物件清除債權與保護（本年由原屬球隊使用）。
            pick.owedTeamId = null;
            pick.protection = null;
            // 階段 7 第二輪修正（7c）：本年選秀權已是原屬球隊的乾淨自家籤，
            // 必須恢復可交易——舊版只清債權與保護、未恢復 tradeable，
            // 該籤會永久停在 tradeable=false、選秀日交易被 validateTrade 擋下。
            pick.tradeable = true;
            const note = `選秀權保護觸發：${teamNameZh(league, pick.originalTeamId)}的 ${formatDraftPick(pick)}落在第 ${slot} 順位（${protectionShortText(protection)}），債權合併至 ${draftYear + 1} 年同輪選秀權（已順延 ${used + 1}/${maxRollover} 年），本年順位由原屬球隊使用`;
            recordPickSettle(league, pick, note, 'milestone');
            actions.push({ pickId: pick.id, action: 'rollover', note });
            continue;
          }
          // 無乾淨的下一年選秀權可合併時退回舊做法（本物件 season＋1）。
        }
        // 紀錄須先取年份（改 season 後 formatDraftPick 會顯示新年份）。
        const label = formatDraftPick(pick);
        pick.season = draftYear + 1;
        pick.rolloversUsed = used + 1;
        pick.currentTeamId = pick.originalTeamId;
        pick.ownerTeamId = pick.originalTeamId;
        const note = `選秀權保護觸發：${teamNameZh(league, pick.originalTeamId)}的 ${label}落在第 ${slot} 順位（${protectionShortText(protection)}），順延至 ${draftYear + 1} 年（已順延 ${used + 1}/${maxRollover} 年）`;
        recordPickSettle(league, pick, note, 'milestone');
        actions.push({ pickId: pick.id, action: 'rollover', note });
        continue;
      }
      if (protection.convertsToSecondRound) {
        const to = pick.owedTeamId ?? pick.currentTeamId;
        if (draftOpen) {
          const target = cleanNextYearPick(pick, 2);
          if (target) {
            target.owedTeamId = to;
            target.protection = null;
            target.tradeable = false;
            pick.currentTeamId = pick.originalTeamId;
            pick.ownerTeamId = pick.originalTeamId;
            // 債權已移至下一年第二輪選秀權，原物件清除債權與保護（本年首輪由原屬球隊使用）。
            pick.owedTeamId = null;
            pick.protection = null;
            // 階段 7 第二輪修正（7c）：同順延合併——本年首輪已是乾淨自家籤，
            // 恢復可交易（見上，舊版遺漏 tradeable 恢復）。
            pick.tradeable = true;
            const note = `選秀權保護順延用完：${teamNameZh(league, pick.originalTeamId)}的 ${formatDraftPick({ season: draftYear, round: 1 })}轉為 ${draftYear + 1} 年第二輪、債權合併至下一年第二輪選秀權，移交給${teamNameZh(league, to)}，本年首輪順位由原屬球隊使用`;
            recordPickSettle(league, pick, note, 'trade');
            actions.push({ pickId: pick.id, action: 'convert', note });
            continue;
          }
          // 無乾淨的下一年第二輪選秀權可合併時退回舊做法。
        }
        pick.round = 2;
        pick.season = draftYear + 1;
        pick.protection = null;
        pick.currentTeamId = to;
        pick.ownerTeamId = to;
        pick.owedTeamId = null;
        // 階段 7 第二輪修正（7c）：轉輪後已是受讓球隊的乾淨次輪籤（無保護、
        // 無債權），恢復可交易；舊版未恢復，該籤下一年選秀前無法交易。
        pick.tradeable = true;
        const note = `選秀權保護順延用完：${teamNameZh(league, pick.originalTeamId)}的 ${formatDraftPick({ season: draftYear, round: 1 })}轉為 ${draftYear + 1} 年第二輪，移交給${teamNameZh(league, to)}`;
        recordPickSettle(league, pick, note, 'trade');
        actions.push({ pickId: pick.id, action: 'convert', note });
        continue;
      }
      const to = pick.owedTeamId ?? pick.currentTeamId;
      pick.status = 'conveyed';
      pick.currentTeamId = to;
      pick.ownerTeamId = to;
      const note = `選秀權保護到期：${teamNameZh(league, pick.originalTeamId)}的 ${formatDraftPick(pick)}保護順延已用完，直接移交給${teamNameZh(league, to)}`;
      recordPickSettle(league, pick, note, 'trade');
      actions.push({ pickId: pick.id, action: 'convey', note });
      continue;
    }
    if (pick.owedTeamId) {
      // 未觸發保護且有受讓球隊 → 移交（即使現持有者已是受讓球隊，狀態改為
      // conveyed 表示本年選秀義務已履行；階段 6 選秀以此為使用對象）。
      // 只有自家選秀權（無受讓球隊）才作廢：無人可移交、又無選秀可用。
      const to = pick.owedTeamId;
      pick.status = 'conveyed';
      pick.currentTeamId = to;
      pick.ownerTeamId = to;
      const note = `選秀權移交：${teamNameZh(league, pick.originalTeamId)}的 ${formatDraftPick(pick)}移交給${teamNameZh(league, to)}（原屬球隊第 ${slot} 順位，未觸發保護）`;
      recordPickSettle(league, pick, note, 'trade');
      actions.push({ pickId: pick.id, action: 'convey', note });
      continue;
    }
    if (draftOpen) {
      // 選秀已開放：自家選秀權留待本年選秀使用，不作廢、不寫異動紀錄；
      // 歸屬既已確定，清除有條件持有狀態（保護／互換池摘要），使選秀權可交易
      // （例：LAL 2028 首輪結算前標有條件、不可交易，總覽卻顯示 LAL 持有
      // 第 30 順位；結算後須可交易，否則選秀日交易被 validateTrade 擋下）。
      const label = formatDraftPick(pick);
      const hadCondition = pick.protection !== null || pick.tradeable === false;
      pick.protection = null;
      pick.tradeable = true;
      actions.push({ pickId: pick.id, action: 'keep', note: `選秀權保留：${teamNameZh(league, pick.originalTeamId)}的 ${label}留待本年選秀使用${hadCondition ? '（有條件狀態已清除，可交易）' : ''}` });
      continue;
    }
    pick.status = 'expired';
    const note = `選秀權到期作廢：${teamNameZh(league, pick.originalTeamId)}的 ${formatDraftPick(pick)}年份已到，先作廢`;
    recordPickSettle(league, pick, note, 'milestone');
    actions.push({ pickId: pick.id, action: 'expire', note });
  }
  syncDraftPickIds(league);
  league.updatedAt = new Date().toISOString();
  return actions;
}

// ------------------------------------------------------------------ 舊存檔作廢選秀權（階段 6 第二波）

export interface ExpiredDraftPickNotice {
  /** 可恢復：年份就是即將到來的選秀年（該年選秀尚未舉行，恢復後可正常使用）。 */
  restorable: DraftPick[];
  /** 已失去：年份早於即將到來的選秀年，該屆選秀已過，無法恢復（僅列出供報告）。 */
  lost: DraftPick[];
}

/**
 * 偵測舊存檔裡已作廢的選秀權（階段 5 選秀未開放時 settle 產生的 status
 * 'expired'）。本函式只偵測、不改任何資料；是否恢復由呼叫端
 * （runDraftPhase）決定並寫進異動紀錄，讀檔本身絕不默默改資料。
 * 注意：階段 5 的作廢分支只對「自家選秀權」（無受讓球隊）觸發，
 * 故作廢者皆為原屬球隊自己的選秀權，恢復時歸還原屬球隊、無人受損。
 */
export function detectExpiredDraftPicks(league: League, draftYear: number): ExpiredDraftPickNotice {
  normalizeLeagueTradeFields(league);
  const expired = draftPickList(league).filter((p) => p.status === 'expired');
  return {
    restorable: expired.filter((p) => p.season === draftYear),
    lost: expired.filter((p) => p.season < draftYear),
  };
}

/**
 * 重建舊存檔作廢的選秀權（階段 6 第二波，runDraftPhase 在結算前呼叫）：
 * 年份等於本屆選秀年者，恢復為持有中（status 'held'、持有者回到原屬球隊、
 * 可交易），並寫進異動／歷史紀錄（明示「階段 5 時作廢，階段 6 開放選秀後恢復」）；
 * 年份早於本屆者已無法恢復（該屆選秀已過），保持作廢、僅列入回傳供報告。
 * 回傳 { restored, lost }。
 */
export function rebuildExpiredDraftPicks(
  league: League,
  draftYear: number,
): { restored: DraftPick[]; lost: DraftPick[] } {
  const notice = detectExpiredDraftPicks(league, draftYear);
  for (const pick of notice.restorable) {
    pick.status = 'held';
    pick.currentTeamId = pick.originalTeamId;
    pick.ownerTeamId = pick.originalTeamId;
    pick.owedTeamId = null;
    pick.tradeable = true;
    const note = `舊存檔選秀權重建：${teamNameZh(league, pick.originalTeamId)}的 ${formatDraftPick(pick)}在階段 5 選秀未開放時作廢，階段 6 開放選秀後恢復為原屬球隊持有（本屆選秀可正常使用）`;
    recordPickSettle(league, pick, note, 'milestone');
  }
  if (notice.restorable.length > 0) {
    syncDraftPickIds(league);
    league.updatedAt = new Date().toISOString();
  }
  return { restored: notice.restorable, lost: notice.lost };
}
