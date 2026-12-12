/**
 * 薪資規則模組（階段 4 正式版，2026-12-08 取代 stub）
 * ============================================================
 * 只做軟帽制（soft cap），不做 apron，不算收入／利潤／稅金金額。
 * 所有數值來自 BALANCE.salary（見 src/config.ts）；數字來源與已知限制
 * 見 research_notes/basketball-sim-phase1/phase4-design.md §2
 * （原 src/lib/salary.md 已於 2026-12-08 整合時合併進該文件後刪除）。
 *
 * 函式簽名為階段 4 的固定 API（自由球員／談判／裁員／休賽期模組直接引用）。
 * 與 stub 的差異（皆為任務書要求或真實規則修正，呼叫端不需改動）：
 * - teamPayroll：改按 teamId 篩選、計入死錢與 cap hold；
 *   另保留可選第 3 參數 seasonYear（freeAgency／negotiation／waivers 皆以此呼叫）。
 * - minimumSalary：改用真實 2025-26 底薪表（stub 的 2–4／6–9 年資值為概數）。
 * - capHoldAmount：無上一季薪資資料時以該年資底薪估算（stub 以 Overall 估算為暫代）。
 * - validateOffer：依任務書檢查頂薪（依球員實際年資）、年限（一般 4 年／Bird 5 年，
 *   另加中產細分上限：全額 4 年／縮水 2 年／空間 3 年／底薪 2 年）、
 *   加薪上限（只限加薪；降幅不限，見下方說明）、名單人數、例外重複使用、
 *   超稅限制；另見下方 ctx 說明。
 * - checkRosterLimits：休賽期上限 21 人、例行賽下限 14 人（stub 為 15／13 人）。
 *
 * 降幅限制（未實施，有意的簡化）：真實 CBA 的年薪降幅亦受限（Bird 8%／非 Bird 5%，
 * 以首年年薪為基準），但本專案測試明定「降薪不受加薪上限限制」
 * （tests/salary.test.ts），故 validateOffer 只限加薪、不擋降薪。
 * 若日後要補降幅限制，須同步改該測試並檢查自由球員模組的遞減年薪建構。
 *
 * validateOffer 的 ctx 說明（API 缺口，沿用 stub 的設計）：
 * - ctx.players 通常是「該隊名單」（freeAgency／negotiation 皆如此傳入），
 *   目標自由球員不在其中；此時跳過需球員資料的檢查（頂薪以 35% 上限寬鬆判定、
 *   底薪以 10 年資底薪寬鬆判定），由呼叫端以 league 資料補查
 *   （freeAgency 的 cap hold／Bird 檢查即在此層）。
 *   例外：Bird 檢查不再跳過（階段 4 第二輪修正）——自由球員的 Bird 資格
 *   由呼叫端以 ctx.birdRights 傳入（見 freeAgency.birdRightsOnFreeAgent），
 *   未傳入者直接擋下（fail closed）；目標仍在該隊名單內者以 yearsInTeam 推斷。
 * - 目標球員在 ctx.players 內時（續約），或呼叫端另傳 ctx.targetPlayer 時，
 *   執行完整檢查（實際年資頂薪、Bird 年資、仍有合約在身）。
 * - 名單檢查：目標球員已在該隊名單內（續約）時不加 1，否則加 1。
 * - ctx.capHolds（可選，階段 4 整合新增）：呼叫端已知的、未計入 teamPayroll
 *   的額外 cap hold 總額（例如自由球員市場狀態裡自家未簽球員的保留額）；
 *   傳入時 capSpace 例外的檢查改以「capSpace − capHolds」為準。
 *   目前 freeAgency／negotiation 仍在各自的 submitOffer／proposeOffer 先算
 *   teamCapHoldsTotal 並以自家訊息擋下（責任歸屬見 phase4-design.md §3），
 *   故兩處不重複傳入；此欄位供未來想把檢查收進 validateOffer 的呼叫端使用，
 *   不傳時行為與舊版完全一致（預設 0，不影響既有測試）。
 */
import { BALANCE } from '../config.ts';
import { seasonIdForYear } from './schedule.ts';
import type { Contract, Player, Team } from '../types.ts';

// ------------------------------------------------------------------ 型別

/** 簽約時可用的例外／空間種類（不含 rookieScale／tenDay，那兩種不在 Offer 內） */
export type ExceptionKind =
  | 'capSpace' | 'fullMLE' | 'taxpayerMLE' | 'room' | 'minimum'
  | 'bird' | 'earlyBird' | 'nonBird' | 'dpe';

/** 報價（自由球員模組傳入 validateOffer） */
export interface Offer {
  playerId: string;
  teamId: string;
  years: number;
  annualSalaries: number[];
  exception: ExceptionKind;
  playerOption?: boolean;
  teamOption?: boolean;
  /** 階段 7：用傷病特例（DPE）簽約時，指定要使用的特例 id
   * （見 injuries.ts DisabledPlayerException；未指定時 validateOffer
   * 對 dpe 例外直接擋下）。 */
  dpeId?: string;
}

export type BirdRights = 'full' | 'early' | 'nonBird' | 'none';

/** 球隊薪資總覽（stub 時代的介面名，保留相容）。 */
export interface TeamPayroll {
  payroll: number; /** 標準合約當季薪資＋死錢（不含 cap hold） */
  deadMoney: number; /** 當季死錢總額（已含在 payroll 內，單獨列出） */
  capSpace: number; /** 薪資帽 − payroll − cap hold（可為負數，表示超帽） */
  roomBelowTax: number; /** 奢侈稅線 − payroll（可為負數，表示超稅） */
  exceptionsAvailable: ExceptionKind[];
}

/** TeamPayroll 的別名。 */
export type PayrollSummary = TeamPayroll;

/** validateOffer 的回傳（stub 時代的介面名，保留相容）。 */
export interface OfferValidation {
  ok: boolean;
  violations: string[];
}

// ------------------------------------------------------------------ 內部工具

/** 取整到千位（薪資數字一律 USD 整數）。 */
function round1k(n: number): number {
  return Math.round(n / 1000) * 1000;
}

/** 成長率（預設 +7%，上限 +10%）：模型採固定成長率，故上限目前不觸發，
 * 但寫進計算裡，未來改浮動成長率時自動生效。 */
function growthRate(): number {
  return Math.min(BALANCE.salary.capGrowth, BALANCE.salary.capGrowthMax);
}

/** 以 fromYear 的 base 為基準，複利增長／回推到 toYear（取整到千位）。 */
function grown(base: number, fromYear: number, toYear: number): number {
  const diff = toYear - fromYear;
  const g = growthRate();
  const v = diff >= 0 ? base * Math.pow(1 + g, diff) : base / Math.pow(1 + g, -diff);
  return round1k(v);
}

/** 年資 → Bird 權利種類（連續在隊年數：≥3 年 Full、2 年 Early、1 年 Non-Bird）。 */
export function birdRightsForYears(yearsInTeam: number): BirdRights {
  if (yearsInTeam >= 3) return 'full';
  if (yearsInTeam === 2) return 'early';
  if (yearsInTeam === 1) return 'nonBird';
  return 'none';
}

// ------------------------------------------------------------------ 球員快照讀取
//
// 名單匯入時留在球員物件上的非正規化合約快照（不在 Player 型別內，見
// rollover.ts）：contract.{salary2026_27, yearsRemaining, lastSalary, expired}
// 與平鋪的 salary2026_27／contractYearsRemaining。rollover.ts 換季時同步
// 維護這份快照；正規合約以 league.contracts 為準。

interface PlayerSalarySnapshot {
  salary2026_27?: number | null;
  contractYearsRemaining?: number | null;
  contractType?: string;
  contract?: {
    salary2026_27?: number | null;
    yearsRemaining?: number | null;
    /** 合約到期時最後一季的年薪（rollover.ts 換季寫入，供 cap hold 用）。 */
    lastSalary?: number | null;
    /** 換季時由 1→0 到期者為 true（rollover.ts 寫入）；匯入缺口（0 年）為 falsy。 */
    expired?: boolean;
  } | null;
}

function snap(p: Player): PlayerSalarySnapshot {
  return p as unknown as PlayerSalarySnapshot;
}

/** 球員當季薪資（快照；無資料時回傳 null，由呼叫端以底薪估算）。 */
export function playerCurrentSalary(player: Player): number | null {
  const s = snap(player);
  const v = s.contract?.salary2026_27 ?? s.salary2026_27 ?? null;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** 球員合約剩餘年數（快照；無資料時回傳 null）。
 * 注意：0 = 匯入資料缺口（56 名 2026-27 名單球員皆為 0，顯然仍在合約內），
 * 不等於到期；到期以 playerIsExpired 的 expired 標記判定。 */
export function playerYearsRemaining(player: Player): number | null {
  const s = snap(player);
  const v = s.contract?.yearsRemaining ?? s.contractYearsRemaining ?? null;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** 球員合約是否已到期（換季 1→0 者；匯入缺口 0 年者為 false）。 */
export function playerIsExpired(player: Player): boolean {
  return snap(player).contract?.expired === true;
}

/** 球員上一季（到期合約最後一年）年薪：到期時 rollover 寫入的 lastSalary，
 * 否則以當季薪資快照代替，無資料時回傳 null。 */
export function playerLastSalary(player: Player): number | null {
  const s = snap(player);
  const v = s.contract?.lastSalary ?? playerCurrentSalary(player);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** 球員年資（球季數）：draftYear 已知者以開季年相減（新秀為 0），
 * 未知者以年齡 −19 估算（多數球員 19–22 歲進聯盟，標「估算」）。 */
export function yearsOfServiceOf(player: Player, seasonYear: number = BALANCE.season.startYear): number {
  if (typeof player.draftYear === 'number') return Math.max(0, seasonYear - player.draftYear);
  return Math.max(0, player.age - 19);
}

// ------------------------------------------------------------------ 薪資帽／稅線

/** 合約年份標籤（唯一權威，階段 5 遺留修復）：
 * 從 seasonYear 起算 count 年的賽季標籤（例：contractYearLabels(2027, 2)
 * → ['2027-28', '2028-29']）。球員視窗、談判視窗、薪資表頁、異動紀錄
 * 顯示合約年份時一律呼叫本函式（或 personnelUtil.contractSalaryRows，
 * 其內部即呼叫本函式），不得自行以固定起始年或手寫模板推算——
 * 2027-28 球員視窗仍從「2026-27」開始，即是視窗端手寫年份所致；
 * 已過去的年度不顯示（salaryByYear 長度已由 rollover 維護，呼叫端傳入
 * 剩餘年數即可）。count ≤ 0 時回傳空陣列。 */
export function contractYearLabels(seasonYear: number, count: number): string[] {
  const n = Math.max(0, Math.floor(count));
  return Array.from({ length: n }, (_, i) => seasonIdForYear(seasonYear + i));
}

/** 薪資帽（seasonYear 為起始年，如 2026 代表 2026-27 賽季）。
 * 2026 錨定官方數字 $164,961,000；2025 為實際值 $154,647,000；
 * 2027 以後以 2026 為基準 × (1+7%)^n；2025 以前由 2025 回推。 */
export function salaryCapForSeason(seasonYear: number): number {
  if (seasonYear === BALANCE.salary.baseSeasonYear) return BALANCE.salary.cap;
  if (seasonYear < BALANCE.salary.baseSeasonYear) {
    return grown(BALANCE.salary.cap2025, 2025, seasonYear);
  }
  return grown(BALANCE.salary.cap, BALANCE.salary.baseSeasonYear, seasonYear);
}

/** 奢侈稅線。2026 錨定官方數字 $200,428,000；2025 為實際值 $187,895,000；
 * 其餘年份與薪資帽同一增長模型。 */
export function taxLineForSeason(seasonYear: number): number {
  if (seasonYear === BALANCE.salary.baseSeasonYear) return BALANCE.salary.luxuryTaxLine;
  if (seasonYear < BALANCE.salary.baseSeasonYear) {
    return grown(BALANCE.salary.luxuryTaxLine2025, 2025, seasonYear);
  }
  return grown(BALANCE.salary.luxuryTaxLine, BALANCE.salary.baseSeasonYear, seasonYear);
}

/** 最低薪資線 = 薪資帽 × 90%（2026：$148,465,000，與官方數字一致）。 */
export function minSalaryLineForSeason(seasonYear: number): number {
  return round1k(salaryCapForSeason(seasonYear) * BALANCE.salary.minTeamSalaryPct);
}

// ------------------------------------------------------------------ 底薪／頂薪／加薪

/** 底薪（2026-27 年資表，官方精確值；年資超過 10 年用 10 年以上檔，負值視為 0 年）。
 * 未來賽季請用 minimumSalaryForSeason（依薪資帽成長等比調整）。 */
export function minimumSalary(yearsOfService: number): number {
  const table = BALANCE.salary.minimumSalaryByService;
  const idx = Math.min(Math.max(0, Math.floor(yearsOfService)), table.length - 1);
  return table[idx] as number;
}

/** 底薪（指定賽季）：2026-27 表 × 該季薪資帽／2026 薪資帽，取整到千位。 */
export function minimumSalaryForSeason(yearsOfService: number, seasonYear: number): number {
  const ratio = salaryCapForSeason(seasonYear) / BALANCE.salary.cap;
  return round1k(minimumSalary(yearsOfService) * ratio);
}

/** 頂薪：年資 0–6 年為薪資帽 25%、7–9 年 30%、10 年以上 35%（取整到元）。 */
export function maxSalary(yearsOfService: number, cap: number): number {
  const pct = yearsOfService >= 10
    ? BALANCE.salary.maxSalaryPct.third
    : yearsOfService >= 7
      ? BALANCE.salary.maxSalaryPct.second
      : BALANCE.salary.maxSalaryPct.first;
  return Math.floor(cap * pct);
}

/** 加薪上限（以首年年薪為基準）：Bird 續約 8%、其他 5%。 */
export function maxRaisePct(isBird: boolean): number {
  return isBird ? BALANCE.salary.maxRaiseBird : BALANCE.salary.maxRaiseNonBird;
}

/** 中產類例外額度（指定賽季；CBA 公式，見 phase4-design.md §2.2）：
 * 全額中產＝薪資帽 ×9.12%、空間中產＝薪資帽 ×5.678%（2025-26 與 2026-27
 * 實際值皆與公式一致：$14,104,000／$15,044,000、$8,781,000／$9,366,000）；
 * 縮水中產與薪資帽同速成長（2025 $5,685,000 → 2026 $6,064,000）。 */
export function midLevelAmount(kind: 'fullMLE' | 'taxpayerMLE' | 'room', seasonYear: number): number {
  if (kind === 'fullMLE') {
    return round1k(salaryCapForSeason(seasonYear) * BALANCE.salary.fullMLEPct);
  }
  if (kind === 'room') {
    return round1k(salaryCapForSeason(seasonYear) * BALANCE.salary.roomMLEPct);
  }
  if (seasonYear >= BALANCE.salary.baseSeasonYear) {
    return grown(BALANCE.salary.taxpayerMLE2026, BALANCE.salary.baseSeasonYear, seasonYear);
  }
  return grown(BALANCE.salary.taxpayerMLE2025, 2025, seasonYear);
}

/** 新秀薪資（指定順位首年年薪；順位夾在 1–30；未來賽季依薪資帽成長調整）。
 * 表為 2026-27 值，由 2025 梯 120% 表 × 薪資帽成長率推算（見 config.ts 註解），標「推算」。 */
export function rookieScaleSalary(pick: number, seasonYear: number = BALANCE.season.startYear): number {
  const table = BALANCE.salary.rookieScaleByPick;
  const idx = Math.min(Math.max(1, Math.floor(pick)), table.length) - 1;
  const ratio = salaryCapForSeason(seasonYear) / BALANCE.salary.cap;
  return round1k((table[idx] as number) * ratio);
}

/**
 * 首輪新秀合約 4 年年薪（階段 6 第二波，見 rookieContracts.ts）：
 * 2025 梯 120% 表（BALANCE.draft.rookieScale2025ByPick）× 該季薪資帽／
 * 2025 薪資帽，取整到千位；與 rookieScaleSalary 同一推算做法，
 * 首年與 rookieScaleByPick 一致（2027 年狀元約 $15,780,000）。
 * 前 2 年保證，第 3、4 年為球隊選項（由 rookieContracts.ts 寫入合約）。 */
export function rookieScaleSalaries(pick: number, seasonYear: number): number[] {
  const table = BALANCE.draft.rookieScale2025ByPick;
  const idx = Math.min(Math.max(1, Math.floor(pick)), table.length) - 1;
  const ratio = salaryCapForSeason(seasonYear) / BALANCE.salary.cap2025;
  return (table[idx] as readonly number[]).map((v) => round1k(v * ratio));
}

// ------------------------------------------------------------------ Cap hold

/** Cap hold（精確版）：依 Bird 種類與上一季薪資。
 * Full Bird 取上一季薪資 150% 與該年資底薪較大者；Early Bird 130%；Non-Bird 120%；
 * 無 Bird 權利者無 cap hold（0）。 */
export function capHoldFromLastSalary(
  lastSalary: number,
  birdRights: BirdRights,
  yearsOfService: number,
): number {
  if (birdRights === 'none') return 0;
  const pct = BALANCE.salary.capHoldPct[birdRights];
  return Math.max(Math.round(lastSalary * pct), minimumSalary(yearsOfService));
}

/** Cap hold（球員版）：Bird 種類由 yearsInTeam 推斷（≥3 年 Full、2 年 Early、
 * 1 年 Non-Bird、0 年無）；上一季薪資由快照讀取，無資料時以該年資底薪估算。 */
export function capHoldAmount(player: Player): number {
  const bird = birdRightsForYears(player.yearsInTeam);
  if (bird === 'none') return 0;
  const yos = yearsOfServiceOf(player);
  const last = playerLastSalary(player) ?? minimumSalary(yos);
  return capHoldFromLastSalary(last, bird, yos);
}

// ------------------------------------------------------------------ 球隊薪資

/** 例外使用紀錄讀取（Team.exceptionsUsed 統一為 boolean 形，見 phase4-design.md §9 裁決 1；
 * 舊存檔的 number 寫法以 truthy 判定，亦認）。 */
export function exceptionUsed(team: Team, kind: 'fullMLE' | 'taxpayerMLE' | 'room'): boolean {
  const used = team.exceptionsUsed ?? {};
  const v = (used as Record<string, unknown>)[kind];
  return v === true || (typeof v === 'number' && v >= 1);
}

/** 球隊薪資總覽（指定賽季；contracts 為可選的正規合約表）。
 * - payroll：標準合約當季薪資＋死錢；不含 cap hold。
 * - 到期合約的球員（rollover 寫入快照的 expired 標記）不計薪資，改計 cap hold；
 *   匯入缺口（yearsRemaining 為 0 但無 expired 標記者）視為仍在合約內，計薪資。
 * - roomBelowTax 未計入 cap hold（hold 在續約談判前可放棄，稅以實際薪資為準）。
 * - exceptionsAvailable 的 room 為啟發式判定（見 phase4-design.md §2.6）。
 * - 未傳入 contracts 時以球員快照判定到期；傳入時以合約為準（同樣讀快照的 expired 標記）。 */
export function teamPayrollForSeason(
  team: Team,
  players: Player[],
  seasonYear: number,
  contracts?: Contract[],
): TeamPayroll {
  const cap = salaryCapForSeason(seasonYear);
  const tax = taxLineForSeason(seasonYear);
  const contractByPlayer = new Map((contracts ?? []).map((c) => [c.playerId, c]));
  let salaries = 0;
  let holds = 0;
  const birdKinds = new Set<'bird' | 'earlyBird' | 'nonBird'>();

  for (const p of players) {
    if (p.teamId !== team.id) continue;
    const yos = yearsOfServiceOf(p, seasonYear);
    const fallback = minimumSalary(yos);
    const c = contractByPlayer.get(p.id);
    if (playerIsExpired(p)) {
      // 到期：不計薪資，改計 cap hold（Bird 種類以合約欄位優先，快照次之）。
      const bird = c ? c.birdRights : birdRightsForYears(p.yearsInTeam);
      holds += capHoldFromLastSalary(playerLastSalary(p) ?? fallback, bird, yos);
      if (bird === 'full') birdKinds.add('bird');
      else if (bird === 'early') birdKinds.add('earlyBird');
      else if (bird === 'nonBird') birdKinds.add('nonBird');
      continue;
    }
    if (c) {
      salaries += c.salaryByYear[0] ?? c.annualSalaries[0] ?? playerCurrentSalary(p) ?? fallback;
    } else {
      salaries += playerCurrentSalary(p) ?? fallback;
    }
  }

  const deadMoney = (team.deadMoney ?? [])
    .filter((e) => e.seasonsRemaining >= 1)
    .reduce((sum, e) => sum + Math.max(0, e.amount), 0);
  // 階段 4b：最低薪資線差額補發（見 offseason.distributeShortfall）計入總薪資；
  // 只認 seasonYear 相符的補發（跨季舊紀錄不重複計入）。
  const shortfall = team.shortfallDistribution?.seasonYear === seasonYear
    ? Math.max(0, team.shortfallDistribution.total)
    : 0;
  const payroll = salaries + deadMoney + shortfall;
  const capSpace = cap - payroll - holds;
  const roomBelowTax = tax - payroll;

  const exceptionsAvailable: ExceptionKind[] = [];
  if (capSpace > 0) exceptionsAvailable.push('capSpace');
  if (capSpace <= 0) {
    if (roomBelowTax > 0) {
      if (!exceptionUsed(team, 'fullMLE')) exceptionsAvailable.push('fullMLE');
    } else if (!exceptionUsed(team, 'taxpayerMLE')) {
      exceptionsAvailable.push('taxpayerMLE');
    }
    // Room 例外：僅供「因用掉薪資空間而超帽」的球隊；此處以「超帽幅度在一個
    // Room 例外額度內、未用過任何中產」啟發式判定（見 phase4-design.md §2.6）。
    if (
      roomBelowTax > 0 && !exceptionUsed(team, 'fullMLE') && !exceptionUsed(team, 'taxpayerMLE')
      && !exceptionUsed(team, 'room')
      && payroll <= cap + midLevelAmount('room', seasonYear)
    ) {
      exceptionsAvailable.push('room');
    }
  }
  exceptionsAvailable.push('minimum');
  if (birdKinds.has('bird')) exceptionsAvailable.push('bird');
  if (birdKinds.has('earlyBird')) exceptionsAvailable.push('earlyBird');
  if (birdKinds.has('nonBird')) exceptionsAvailable.push('nonBird');

  return { payroll, deadMoney, capSpace, roomBelowTax, exceptionsAvailable };
}

/** 球隊薪資總覽（當前賽季 = BALANCE.season.startYear；第 3 參數可指定賽季，
 * freeAgency／negotiation／waivers 皆以此形式呼叫）。 */
export function teamPayroll(
  team: Team,
  players: Player[],
  seasonYear: number = BALANCE.season.startYear,
): TeamPayroll {
  return teamPayrollForSeason(team, players, seasonYear);
}

// ------------------------------------------------------------------ 報價驗證

/** 報價驗證：檢查薪資空間或例外額度、頂薪上限、年限上限（含中產細分年限）、加薪上限、
 * 名單人數、重複使用同一例外、超過稅線的限制。違規原因以繁體中文寫明違反哪條規則。
 * 不檢查球員意願、談判拉鋸（自由球員模組負責）；年限上限採任務書規則
 * （一般 4 年／Bird 續約 5 年），另加真實 CBA 的中產細分上限（全額 4 年／縮水 2 年／
 * 空間 3 年／底薪 2 年，整合時已實施，見 phase4-design.md §9 裁決 4）。
 * 目標球員的取得方式（見本檔開頭 ctx 說明）：ctx.targetPlayer 優先，
 * 其次在 ctx.players 內尋找；皆無時，頂薪／底薪採寬鬆上限、Bird 檢查跳過。
 * - Bird 權利（階段 4 第二輪修正）：例外 bird／earlyBird／nonBird 只能由
 *   擁有該球員 Bird 權利的球隊使用，權利等級 Full ≥ Early ≥ Non-Bird
 *   （bird 須 Full、earlyBird 須 Early 以上、nonBird 須 Non-Bird 以上）。
 *   權利來源：ctx.birdRights（呼叫端傳入，自由球員以前東家對照，
 *   見 freeAgency.birdRightsOnFreeAgent）優先；未傳時，目標仍在該隊
 *   名單內者以 yearsInTeam 推斷；自由球員未傳權利者無法驗證 → 直接擋下
 *   （fail closed），呼叫端須補傳 birdRights。舊版只在目標仍在該隊名單內
 *   時檢查，自由球員的 Bird 報價一律放行，是已知漏洞（見 phase4-design.md）。 */
export function validateOffer(
  ctx: { team: Team; players: Player[]; seasonYear: number; targetPlayer?: Player; capHolds?: number; birdRights?: BirdRights; phase?: 'offseason' | 'regular'; dpe?: { id: string; amount: number } },
  offer: Offer,
): OfferValidation {
  const violations: string[] = [];
  const { team, players, seasonYear } = ctx;
  const cap = salaryCapForSeason(seasonYear);
  const tax = taxLineForSeason(seasonYear);
  const summary = teamPayrollForSeason(team, players, seasonYear);
  // 呼叫端已知的額外 cap hold（未計入 teamPayroll 者）：capSpace 檢查改以扣除後為準。
  const extraHolds = typeof ctx.capHolds === 'number' && Number.isFinite(ctx.capHolds)
    ? Math.max(0, ctx.capHolds)
    : 0;
  const effectiveCapSpace = summary.capSpace - extraHolds;
  const fmt = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

  if (offer.teamId !== team.id) {
    violations.push(`報價球隊不符：報價寫的是 ${offer.teamId}，上下文球隊是 ${team.id}`);
  }
  const player = ctx.targetPlayer ?? players.find((p) => p.id === offer.playerId) ?? null;
  const playerKnown = player !== null;
  if (playerKnown && player.teamId !== null && player.teamId !== team.id) {
    violations.push(`球員仍有合約在身：${player.name} 目前屬於 ${player.teamId}，不是自由球員`);
  }
  if (offer.playerOption && offer.teamOption) {
    violations.push('選項衝突：最後一年不能同時是球員選項與球隊選項');
  }
  if (!Number.isInteger(offer.years) || offer.years < 1) {
    violations.push(`年限不合法：報價 ${offer.years} 年，年限至少 1 年`);
    return { ok: violations.length === 0, violations };
  }
  if (!Array.isArray(offer.annualSalaries) || offer.annualSalaries.length !== offer.years) {
    violations.push(`年薪陣列長度不符：報價 ${offer.years} 年，但 annualSalaries 有 ${offer.annualSalaries?.length ?? 0} 筆`);
    return { ok: violations.length === 0, violations };
  }
  if (offer.annualSalaries.some((s) => typeof s !== 'number' || s <= 0)) {
    violations.push('年薪不合法：每年年薪都必須大於 0');
    return { ok: violations.length === 0, violations };
  }

  const yos = playerKnown ? yearsOfServiceOf(player, seasonYear) : null;
  const isBird = offer.exception === 'bird';
  const firstYear = offer.annualSalaries[0] as number;

  // 年限上限：一般 4 年、Bird 續約 5 年；另加中產細分上限（真實 CBA）：
  // 全額中產 4 年、縮水中產 2 年、空間中產 3 年、底薪 2 年。
  const maxYears = isBird ? BALANCE.salary.maxContractYearsBird : BALANCE.salary.maxContractYears;
  if (offer.years > maxYears) {
    violations.push(
      `年限超過上限：報價 ${offer.years} 年，${isBird ? 'Bird 續約最多 5 年' : '非 Bird 合約最多 4 年'}`,
    );
  }
  const exceptionMaxYears: Partial<Record<ExceptionKind, number>> = {
    fullMLE: 4,
    taxpayerMLE: 2,
    room: 3,
    minimum: 2,
    dpe: BALANCE.injury.dpeMaxYears,
  };
  const excMax = exceptionMaxYears[offer.exception];
  if (typeof excMax === 'number' && offer.years > excMax) {
    const label = offer.exception === 'fullMLE' ? '全額中產' : offer.exception === 'taxpayerMLE' ? '縮水中產' : offer.exception === 'room' ? '空間中產' : offer.exception === 'dpe' ? '傷病特例（DPE）' : '底薪';
    violations.push(`年限超過上限：報價 ${offer.years} 年，${label}合約最多 ${excMax} 年`);
  }

  // 頂薪上限：首年年薪不得超過該年資的頂薪（球員未知時以 35% 寬鬆判定）。
  const max = yos === null ? maxSalary(10, cap) : maxSalary(yos, cap);
  if (firstYear > max) {
    const pct = yos === null ? 35 : yos >= 10 ? 35 : yos >= 7 ? 30 : 25;
    violations.push(
      `首年年薪超過頂薪上限：報價 ${fmt(firstYear)}，${yos === null ? '頂薪最高為薪資帽 35%' : `年資 ${yos} 年的頂薪為薪資帽 ${pct}%`}（${fmt(max)}）`,
    );
  }

  // 加薪上限：之後每年加薪不得超過首年年薪 × 上限（Bird 8%、其他 5%）。
  const raiseCap = maxRaisePct(isBird) * firstYear;
  for (let i = 1; i < offer.annualSalaries.length; i++) {
    const raise = (offer.annualSalaries[i] as number) - (offer.annualSalaries[i - 1] as number);
    if (raise > raiseCap) {
      violations.push(
        `第 ${i + 1} 年加薪超過上限：加薪 ${fmt(raise)}，上限為首年年薪 × ${isBird ? '8%（Bird 續約）' : '5%'}（${fmt(raiseCap)}）`,
      );
    }
  }

  // 超過稅線的限制：只能用縮水中產、底薪或 Bird 續約。
  const overTax = summary.roomBelowTax <= 0;
  if (overTax && (offer.exception === 'capSpace' || offer.exception === 'fullMLE' || offer.exception === 'room')) {
    violations.push(
      `球隊已超過奢侈稅線（總薪資 ${fmt(summary.payroll)}，稅線 ${fmt(tax)}），只能使用縮水中產、底薪或 Bird 續約，不得使用${offer.exception === 'capSpace' ? '薪資空間' : offer.exception === 'fullMLE' ? '全額中產' : '空間中產'}`,
    );
  } else if (offer.exception === 'capSpace') {
    if (firstYear > effectiveCapSpace) {
      violations.push(
        `薪資空間不足：首年年薪 ${fmt(firstYear)}，球隊薪資空間僅 ${fmt(effectiveCapSpace)}（薪資帽 ${fmt(cap)}，已計入 cap hold 與死錢${extraHolds > 0 ? `，含呼叫端傳入的額外保留額 ${fmt(extraHolds)}` : ''}）`,
      );
    }
  } else if (offer.exception === 'fullMLE' || offer.exception === 'taxpayerMLE' || offer.exception === 'room') {
    const kind = offer.exception;
    const label = kind === 'fullMLE' ? '全額中產' : kind === 'taxpayerMLE' ? '縮水中產' : '空間中產';
    if (exceptionUsed(team, kind)) {
      violations.push(`${label}本季已使用過（每季限用一次）`);
    }
    // 例外使用順序（階段 10 反作弊）：本季已用薪資空間簽約者，不得再用
    // 全額／縮水中產（先用空間衝到帽上、再用中產是雙重佔便宜；真實 CBA
    // 用掉空間後只剩空間中產）。空間中產與全額／縮水中產互斥。
    if ((kind === 'fullMLE' || kind === 'taxpayerMLE')
      && (team.exceptionsUsed as Record<string, unknown> | undefined)?.capSpace === true) {
      violations.push(
        `例外使用順序不符：${team.id} 本季已用薪資空間簽約，不得再使用${label}（請改用空間中產或底薪）`,
      );
    }
    if (kind === 'room' && (exceptionUsed(team, 'fullMLE') || exceptionUsed(team, 'taxpayerMLE'))) {
      violations.push(
        `例外使用順序不符：${team.id} 本季已使用全額／縮水中產，不得再使用空間中產`,
      );
    }
    const amount = midLevelAmount(kind, seasonYear);
    if (firstYear > amount) {
      violations.push(
        `${label}額度不足：首年年薪 ${fmt(firstYear)}，${seasonIdForYear(seasonYear)} 賽季${label}額度為 ${fmt(amount)}`,
      );
    }
    if (kind === 'fullMLE' && summary.roomBelowTax <= 0) {
      violations.push(
        `全額中產須在稅線下使用：球隊總薪資 ${fmt(summary.payroll)} 已超過奢侈稅線 ${fmt(tax)}，請改用縮水中產`,
      );
    }
    if (kind === 'taxpayerMLE' && summary.roomBelowTax > 0) {
      violations.push(
        `縮水中產僅供超稅球隊使用：球隊總薪資 ${fmt(summary.payroll)} 尚未超過奢侈稅線 ${fmt(tax)}，請改用全額中產`,
      );
    }
    if (kind === 'room' && summary.capSpace > 0) {
      violations.push(
        '空間中產僅供超帽球隊使用：球隊目前仍有薪資空間，請直接以薪資空間簽約',
      );
    }
  } else if (offer.exception === 'minimum') {
    // 底薪上限用賽季值（隨薪資帽成長；2026 年取整到千位，見 minimumSalaryForSeason）。
    // 球員未知時以 10 年資底薪（最高檔）寬鬆判定。
    const min = minimumSalaryForSeason(yos ?? 10, seasonYear);
    if (firstYear > min) {
      violations.push(
        `底薪超過上限：報價首年 ${fmt(firstYear)}，${yos === null ? '底薪最高為' : `年資 ${yos} 年的底薪為`} ${fmt(min)}`,
      );
    }
  } else if (offer.exception === 'dpe') {
    // 階段 7：傷病特例（DPE）簽約——須由呼叫端傳入 ctx.dpe（該筆特例的
    // id 與剩餘額度，見 freeAgency.submitOffer）；首年年薪不得超過額度，
    // 且不得超過稅線限制（DPE 不受超稅限制，與全額中產不同）。
    if (!ctx.dpe) {
      violations.push(
        '傷病特例（DPE）簽約須指定特例：呼叫端須傳入 ctx.dpe（特例 id 與額度），未傳入者無法驗證',
      );
    } else if (firstYear > ctx.dpe.amount) {
      violations.push(
        `傷病特例（DPE）額度不足：報價首年 ${fmt(firstYear)}，特例 ${ctx.dpe.id} 額度為 ${fmt(ctx.dpe.amount)}（用 DPE 簽約者年薪不得超過額度）`,
      );
    }
  } else if (offer.exception === 'bird' || offer.exception === 'earlyBird' || offer.exception === 'nonBird') {
    // Bird 檢查（階段 4 第二輪修正）：只有擁有該球員 Bird 權利的球隊才能用
    // Bird 例外簽他，權利等級 Full ≥ Early ≥ Non-Bird（bird 須 Full、
    // earlyBird 須 Early 以上、nonBird 須 Non-Bird 以上；等級高者可用低一級的例外）。
    // 權利來源：ctx.birdRights（呼叫端傳入，自由球員以前東家對照）優先；
    // 未傳時，目標仍在該隊名單內者以 yearsInTeam 推斷；自由球員未傳權利者
    // 無法驗證 → 直接擋下（fail closed），呼叫端須補傳 birdRights。
    // 舊版只在目標仍在該隊名單內時檢查，自由球員的 Bird 報價一律放行。
    const need = offer.exception === 'bird' ? 3 : offer.exception === 'earlyBird' ? 2 : 1;
    const label = offer.exception === 'bird' ? 'Bird 續約（Full Bird）' : offer.exception === 'earlyBird' ? 'Early Bird 續約' : 'Non-Bird 續約';
    let rights: BirdRights | null = ctx.birdRights ?? null;
    if (rights === null && playerKnown && player.teamId === team.id) {
      rights = birdRightsForYears(player.yearsInTeam);
    }
    if (rights === null) {
      violations.push(
        `${label}的 Bird 權利無法確認：${playerKnown ? player.name : '該球員'}是自由球員，須由呼叫端傳入 birdRights（前東家對照）才能用 Bird 例外簽約`,
      );
    } else {
      const level = rights === 'full' ? 3 : rights === 'early' ? 2 : rights === 'nonBird' ? 1 : 0;
      if (level < need) {
        const have = rights === 'full' ? 'Full Bird' : rights === 'early' ? 'Early Bird' : rights === 'nonBird' ? 'Non-Bird' : '無 Bird 權利';
        violations.push(
          `${label}的 Bird 權利不足：${playerKnown ? player.name : '該球員'}對 ${team.id} 僅有${have}，${label}須連續在隊滿 ${need} 年（${need === 3 ? 'Full Bird' : need === 2 ? 'Early Bird' : 'Non-Bird'}）`,
        );
      }
    }
  }

  // 名單人數：簽下後標準名單不得超過上限。休賽期上限 21 人（ctx.phase === 'offseason'，
  // 由呼叫端按 league.season.phase 傳入，見 freeAgency.rosterPhaseForSeasonPhase），
  // 例行賽上限 15 人；未傳 phase 時預設例行賽（fail closed，保護季中簽約路徑）。
  // 階段 6 第二波修正：舊版一律用 15 人，選秀後球隊帶著 16–17 人進休賽期，
  // 續約談判（negotiateExtension）與自由市場報價全被誤擋，明星續約失敗後被釋出，
  // 10 季明星留人率從 88% 掉到 38%。目標球員已在該隊名單內（續約）時不加 1。
  const rosterLimit = ctx.phase === 'offseason' ? BALANCE.salary.rosterMaxOffseason : BALANCE.salary.rosterMaxRegular;
  const standardCount = players.filter(
    (p) => p.teamId === team.id,
  ).length;
  const alreadyOnTeam = playerKnown && player.teamId === team.id;
  const after = standardCount + (alreadyOnTeam ? 0 : 1);
  if (after > rosterLimit) {
    violations.push(
      `名單人數超過上限：簽下後標準名單為 ${after} 人，${ctx.phase === 'offseason' ? '休賽期' : '例行賽'}上限為 ${rosterLimit} 人（須先裁員或交易清出名額）`,
    );
  }

  return { ok: violations.length === 0, violations };
}

// ------------------------------------------------------------------ 名單人數

/** 名單人數檢查：休賽期標準名單最多 21 人；例行賽標準名單 14–15 人。
 * 階段 7 第三輪修正（7d）：雙向合約已移除，本函式不再收雙向人數。 */
export function checkRosterLimits(
  standardCount: number,
  phase: 'offseason' | 'regular',
): { ok: boolean; issues: string[] } {
  const issues: string[] = [];
  if (standardCount < 0) {
    issues.push('人數不可為負數');
  }
  if (phase === 'offseason') {
    if (standardCount > BALANCE.salary.rosterMaxOffseason) {
      issues.push(`標準名單 ${standardCount} 人，超過休賽期上限 ${BALANCE.salary.rosterMaxOffseason} 人`);
    }
  } else {
    if (standardCount < BALANCE.salary.rosterMinRegular) {
      issues.push(`例行賽標準名單 ${standardCount} 人，低於下限 ${BALANCE.salary.rosterMinRegular} 人`);
    }
    if (standardCount > BALANCE.salary.rosterMaxRegular) {
      issues.push(`例行賽標準名單 ${standardCount} 人，超過上限 ${BALANCE.salary.rosterMaxRegular} 人`);
    }
  }
  return { ok: issues.length === 0, issues };
}

// ------------------------------------------------------------------ Stretch／死錢／重複納稅

/** Stretch 攤提：剩餘年數 ×2＋1 年攤提，每年認列金額取整到元（分位以下捨去）。 */
export function stretchDeadMoney(amount: number, yearsRemaining: number): { annual: number; seasons: number } {
  const yrs = Math.max(0, Math.floor(yearsRemaining));
  const seasons = yrs * BALANCE.salary.stretchMultiplier + BALANCE.salary.stretchExtraYears;
  return { annual: Math.floor(amount / seasons), seasons };
}

/** 是否為重複納稅隊：連續 3 季以上超過奢侈稅線。 */
export function isRepeaterTeam(repeaterTaxYears: number): boolean {
  return repeaterTaxYears >= BALANCE.salary.repeaterThresholdYears;
}

// ------------------------------------------------------------------ 舊存檔相容

const SIGNING_EXCEPTIONS = new Set([
  'capSpace', 'fullMLE', 'taxpayerMLE', 'room', 'minimum',
  'bird', 'earlyBird', 'nonBird', 'rookieScale', 'tenDay',
]);
const BIRD_RIGHTS = new Set(['full', 'early', 'nonBird', 'none']);
const CONTRACT_TYPES = new Set(['standard', 'rookieScale', 'tenDay', 'minimum', 'midLevel', 'bird']);

/** 舊合約讀入補齊（階段 4 前的存檔缺新欄位時以合理預設補齊）：
 * - salaryByYear 缺失 → 由 annualSalaries 複製；皆缺失 → 以新秀底薪估算。
 * - salaryByYear 補到 yearsRemaining 長度（未知未來年薪以最後已知年薪重複填補）；
 *   yearsRemaining 為 0 且有薪資資料者為匯入缺口，保留 1 筆當季薪資；
 *   yearsRemaining 為 0 且無薪資資料者為已到期，salaryByYear 留空。
 * - guaranteed 舊 boolean → 展開為每年同一值；缺失 → 每年皆 true。
 * - birdRights 缺失 → 由 birdYears 推斷；signingException 缺失 → null；
 *   contractSource 缺失 → 'estimated'（有任何欄位是補齊的亦標 'estimated'）。
 * - annualSalaries 保留舊值（僅在缺失時以 salaryByYear 補齊）；
 *   salaryByYear 為正規欄位，讀取年薪請優先用它（見 personnelUtil.contractSalaries）。
 * id／playerId／teamId 缺失時拋錯（無法憑空捏造身份）。 */
export function normalizeContract(raw: unknown): Contract {
  if (!raw || typeof raw !== 'object') {
    throw new Error('合約資料不是物件，無法讀入');
  }
  const r = raw as Record<string, unknown>;
  const reqStr = (key: string): string => {
    const v = r[key];
    if (typeof v !== 'string' || v.length === 0) throw new Error(`合約缺少 ${key}，無法讀入`);
    return v;
  };
  const id = reqStr('id');
  const playerId = reqStr('playerId');
  const teamId = reqStr('teamId');

  let derived = false;
  const numArray = (v: unknown): number[] =>
    Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : [];
  const annual = numArray(r.annualSalaries);
  const byYearRaw = numArray(r.salaryByYear);
  let salaryByYear = byYearRaw.length > 0 ? [...byYearRaw] : [...annual];
  const hadSalary = salaryByYear.length > 0;
  if (!hadSalary) {
    salaryByYear = [BALANCE.salary.minimumSalaryRookie];
    derived = true;
  }
  const yearsRaw = r.yearsRemaining;
  const yearsRemaining = typeof yearsRaw === 'number' && Number.isFinite(yearsRaw)
    ? Math.max(0, Math.floor(yearsRaw))
    : null;
  if (yearsRemaining === null) derived = true;
  const years = yearsRemaining ?? salaryByYear.length;
  if (years === 0) {
    // 0 年：有薪資資料 = 匯入缺口，保留 1 筆當季薪資；無薪資資料 = 已到期，留空。
    salaryByYear = hadSalary ? [salaryByYear[0] as number] : [];
  } else {
    const last = salaryByYear[salaryByYear.length - 1] as number;
    while (salaryByYear.length < years) salaryByYear.push(last);
    if (salaryByYear.length > years) salaryByYear.length = years;
  }

  let guaranteed: boolean[];
  if (Array.isArray(r.guaranteed)) {
    const arr = r.guaranteed.filter((b): b is boolean => typeof b === 'boolean');
    const fill = arr.length > 0 ? (arr[arr.length - 1] as boolean) : true;
    guaranteed = [...arr];
    while (guaranteed.length < years) guaranteed.push(fill);
    if (guaranteed.length > years) guaranteed.length = years;
    if (arr.length === 0) derived = true;
  } else if (typeof r.guaranteed === 'boolean') {
    guaranteed = Array<boolean>(years).fill(r.guaranteed);
    derived = true;
  } else {
    guaranteed = Array<boolean>(years).fill(true);
    derived = true;
  }

  const birdYearsRaw = r.birdYears;
  const birdYears = typeof birdYearsRaw === 'number' && Number.isFinite(birdYearsRaw)
    ? Math.max(0, Math.floor(birdYearsRaw))
    : 0;
  if (typeof birdYearsRaw !== 'number') derived = true;
  const birdRights = typeof r.birdRights === 'string' && BIRD_RIGHTS.has(r.birdRights)
    ? (r.birdRights as BirdRights)
    : birdRightsForYears(birdYears);
  if (typeof r.birdRights !== 'string' || !BIRD_RIGHTS.has(r.birdRights)) derived = true;

  const signingException = typeof r.signingException === 'string' && SIGNING_EXCEPTIONS.has(r.signingException)
    ? (r.signingException as Contract['signingException'])
    : null;
  // signingException 為 null 是合法值（例外未知），不標 derived；
  // 缺失（undefined）或非法字串才算補齊。
  if (r.signingException === undefined
    || (typeof r.signingException === 'string' && !SIGNING_EXCEPTIONS.has(r.signingException))) {
    derived = true;
  }

  const contractSource = r.contractSource === 'real' || r.contractSource === 'estimated'
    ? r.contractSource
    : 'estimated';
  if (r.contractSource !== 'real' && r.contractSource !== 'estimated') derived = true;

  return {
    id,
    playerId,
    teamId,
    type: typeof r.type === 'string' && CONTRACT_TYPES.has(r.type)
      ? (r.type as Contract['type'])
      : 'standard',
    annualSalaries: annual.length > 0 ? [...annual] : [...salaryByYear],
    salaryByYear,
    yearsRemaining: years,
    guaranteed,
    guaranteeDate: typeof r.guaranteeDate === 'string' ? r.guaranteeDate : null,
    playerOption: r.playerOption === true,
    teamOption: r.teamOption === true,
    optionYear: typeof r.optionYear === 'string' ? r.optionYear : null,
    // 階段 5 遺留修復：選項執行狀態（缺失＝未執行，不計入保障薪資）。
    optionExercised: r.optionExercised === true,
    noTradeClause: r.noTradeClause === true,
    signedOn: typeof r.signedOn === 'string' ? r.signedOn : null,
    acquiredOn: typeof r.acquiredOn === 'string' ? r.acquiredOn : null,
    // 階段 5 交易限制日期：新欄位缺失時由舊欄位回填（signedOn／acquiredOn），
    // 續約欄位無舊對應者補 null。
    signedDate: typeof r.signedDate === 'string'
      ? r.signedDate
      : typeof r.signedOn === 'string' ? r.signedOn : null,
    acquiredViaTradeDate: typeof r.acquiredViaTradeDate === 'string'
      ? r.acquiredViaTradeDate
      : typeof r.acquiredOn === 'string' ? r.acquiredOn : null,
    extensionDate: typeof r.extensionDate === 'string' ? r.extensionDate : null,
    extensionRaisePct: typeof r.extensionRaisePct === 'number' && Number.isFinite(r.extensionRaisePct)
      ? r.extensionRaisePct
      : null,
    deadMoney: typeof r.deadMoney === 'number' && Number.isFinite(r.deadMoney) ? Math.max(0, r.deadMoney) : 0,
    signingException,
    birdRights,
    birdYears,
    contractSource: derived ? 'estimated' : contractSource,
  };
}

/** 舊球隊讀入補齊（就地填寫並回傳）：deadMoney 預設 []、exceptionsUsed 預設 {}、
 * repeaterTaxYears 預設 0；死錢項目清理為合法數字。 */
export function normalizeTeam(raw: unknown): Team {
  if (!raw || typeof raw !== 'object') {
    throw new Error('球隊資料不是物件，無法讀入');
  }
  const t = raw as Team;
  // 階段 7 第三輪修正（7d）：雙向合約已移除，舊存檔殘留的 twoWayIds 直接丟棄
  // （該批球員的去向由 deserializeLeague 的 normalizeLegacyTwoWay 處理）。
  delete (t as unknown as Record<string, unknown>).twoWayIds;
  if (!Array.isArray(t.deadMoney)) t.deadMoney = [];
  t.deadMoney = t.deadMoney
    .filter((e) => e && typeof e === 'object')
    .map((e) => ({
      playerId: typeof e.playerId === 'string' ? e.playerId : '',
      amount: typeof e.amount === 'number' && Number.isFinite(e.amount) ? Math.max(0, Math.floor(e.amount)) : 0,
      seasonsRemaining: typeof e.seasonsRemaining === 'number' && Number.isFinite(e.seasonsRemaining)
        ? Math.max(0, Math.floor(e.seasonsRemaining))
        : 0,
    }))
    .filter((e) => e.playerId.length > 0 && e.seasonsRemaining >= 1);
  if (typeof t.exceptionsUsed !== 'object' || t.exceptionsUsed === null) t.exceptionsUsed = {};
  if (typeof t.repeaterTaxYears !== 'number' || !Number.isFinite(t.repeaterTaxYears)) t.repeaterTaxYears = 0;
  // 階段 5：交易特例清單缺失時補 []（舊存檔相容）
  if (!Array.isArray(t.tradeExceptions)) t.tradeExceptions = [];
  return t;
}
