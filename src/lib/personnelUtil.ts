/**
 * 階段 4 共用 helper（personnelUtil）
 * ============================================================
 * 解決一個過渡期問題：`src/types.ts` 的 Contract／Team 新欄位
 * （salaryByYear、guaranteed: boolean[]、birdRights、deadMoney[]、
 * exceptionsUsed、repeaterTaxYears 等）已由薪資模組擴充完畢，
 * 但舊存檔仍可能只有舊形狀（normalizeContract／normalizeTeam 在讀檔時補齊）。
 * 本模組以執行期相容讀寫（新形狀優先，舊形狀退回）封裝所有新欄位存取，
 * 故新舊存檔皆可運作。
 *
 * 另含：異動紀錄（沿用 history.ts 的 Transaction／HistoryRecord 寫法）、
 * 年資推算、ID 生成。
 */
import type { Contract, League, Player, Team, Transaction } from '../types.ts';
import type { BirdRights, ExceptionKind } from './salary.ts';
import { contractYearLabels } from './salary.ts';
import { contractStartsNextSeason, seasonIdForYear, upcomingSeasonYear } from './schedule.ts';

type Rec = Record<string, unknown>;

function asRec(v: unknown): Rec {
  return (v ?? {}) as Rec;
}

// ------------------------------------------------------------------ 合約欄位

/** 每年年薪：新形狀 salaryByYear 優先，舊形狀 annualSalaries 退回。 */
export function contractSalaries(c: Contract): number[] {
  const rec = asRec(c);
  if (Array.isArray(rec.salaryByYear)) return [...(rec.salaryByYear as number[])];
  return [...(c.annualSalaries ?? [])];
}

/** 當季年薪（第 1 年）。 */
export function contractCurrentSalary(c: Contract): number {
  return contractSalaries(c)[0] ?? 0;
}

/** 合約每年薪資列的一列（球員視窗／薪資表頁／談判視窗共用）。 */
export interface ContractSalaryRow {
  seasonYear: number;
  seasonLabel: string;
  salary: number;
  guaranteed: boolean;
}

/**
 * 合約 salaryByYear[0] 所屬賽季（開季年）——階段 6 前置修復：
 * 與 rollover.ts 換季遞減共用同一規則（schedule.contractStartsNextSeason）：
 * - 換季前休賽期簽的合約（signedOn 在該季例行賽結束日當天或之後），
 *   首年為即將開始的賽季 → upcomingSeasonYear(league)（＝ currentSeason＋1）。
 * - 其餘合約（既有合約、季中簽約）首年為當季 → currentSeason。
 * 例：2028 年休賽期（currentSeason=2027）新簽的合約，salaryByYear[0]
 * 是 2028-29 年薪，首年標籤為 '2028-29'；既有合約的 salaryByYear[0]
 * 仍是 2027-28 年薪，首年標籤維持 '2027-28'。換季後 currentSeason
 * 已＋1，同一張新簽合約的 signedOn 不再落在新賽季結束日之後，
 * 首年自動回到 currentSeason，與 rollover 不遞減此類合約的處理一致。
 */
export function contractFirstSeasonYear(league: League, c: Contract): number {
  if (!contractStartsNextSeason(c, league.currentSeason)) return league.currentSeason;
  return upcomingSeasonYear(league);
}

/**
 * 合約每年薪資列（階段 4 第二輪修正，合約年份標籤的正規來源）：
 * salaryByYear[i] 永遠是「首年起算第 i 年」的年薪（rollover.ts 維護此不變量：
 * 換季時移出已打完的一年；休賽期新簽者第一年即為下季，不提前移出），
 * 故第 i 列的賽季標籤一律為 contractYearLabels(contractFirstSeasonYear(league, c), …)[i]
 * ——年份標題跟著合約首年走，已過去的年度不顯示。UI（球員視窗／薪資表／談判視窗）
 * 與異動紀錄顯示合約年份時應讀此函式，不得自行以固定起始年推算。
 * 保證：回傳列數 ＝ salaryByYear 長度；guaranteed 與 salaryByYear 對齊，
 * 缺失時視為保障。
 */
export function contractSalaryRows(
  league: League,
  c: Contract,
): ContractSalaryRow[] {
  const salaries = contractSalaries(c);
  const guaranteed = contractGuaranteedYears(c);
  const firstYear = contractFirstSeasonYear(league, c);
  const labels = contractYearLabels(firstYear, salaries.length);
  return salaries.map((salary, i) => ({
    seasonYear: firstYear + i,
    seasonLabel: labels[i] as string,
    salary,
    guaranteed: guaranteed[i] ?? true,
  }));
}

/** 合約總額（唯一權威）：salaryByYear 加總。不得以「首年年薪 × 年數」估算——
 * Grimes 案：首年 $13,953,489 × 4 ＝ $55,813,956（≈ 使用者回報的 $55.8M），
 * 與正確總額 $60,000,000 不符，該數字在 repo 內無其他出處。 */
export function contractTotalSalary(c: Contract): number {
  return contractSalaries(c).reduce((s, v) => s + v, 0);
}

// ------------------------------------------------------------------ 球員視窗／薪資表頁／談判視窗資料
//
// 階段 5 遺留修復（任務一）：球員視窗、談判視窗、薪資表頁三處的年份標籤
// 皆由此處產出，全部以 contractSalaryRows／contractYearLabels 為唯一來源。
// 視窗端不得自行拼年份；2027-28 球員視窗仍從「2026-27」開始，即是視窗端
// 手寫年份所致——邏輯層的 contractSalaryRows 在 2027-28 對 Curry
// （rollover 後 salaryByYear [55,700,000、60,156,000]）本就回傳
// ['2027-28', '2028-29']，見 tests/phase5-legacy-fixes.test.ts。
//
// 階段 6 前置修復（任務 1）：休賽期新簽合約的 salaryByYear[0] 是下季年薪，
// 其薪資列首年改由 contractFirstSeasonYear 判定（＝ upcomingSeasonYear），
// 不再一律從 currentSeason 起算；既有合約維持當季起算。報價列另有
// negotiationOfferYearRowsForLeague（聯盟版），依報價種類決定首年。

/** 球員視窗合約資料：球員＋合約＋每年薪資列（標籤從合約首年開始、與薪資陣列對齊）。 */
export interface PlayerContractView {
  playerId: string;
  playerName: string;
  contractId: string | null;
  rows: ContractSalaryRow[];
  totalSalary: number;
}

export function playerContractView(league: League, playerId: string): PlayerContractView | null {
  const player = findPlayer(league, playerId);
  if (!player) return null;
  const contract = findContract(league, playerId) ?? null;
  const rows = contract ? contractSalaryRows(league, contract) : [];
  return {
    playerId,
    playerName: displayName(player),
    contractId: contract?.id ?? null,
    rows,
    totalSalary: contract ? contractTotalSalary(contract) : 0,
  };
}

/** 薪資表頁資料：每名球員的合約薪資列＋球隊死錢（當年認列金額與剩餘認列年數的標籤）。
 * 表頭 seasonYear／seasonLabel 寫的是「帳本現在開在哪個賽季」
 * （＝ league.currentSeason，休賽期仍為剛結束的賽季——休賽期薪資運算
 * 與死錢認列皆以該季帳本計，見 salary.ts teamPayroll）；
 * 每名球員的薪資列首年則由 contractSalaryRows 依合約首年判定
 * （既有合約為當季、休賽期新簽者為下季），兩者不強制相同。
 * 死錢列標籤亦從當季開始：死錢按 seasonsRemaining 逐年認列，認列自裁員
 * 當季帳本起算、換季時遞減，與 teamPayroll 的認列口徑一致
 * （見 tests/phase5-legacy-fixes.test.ts Grimes 案）。 */
export interface TeamSalaryTableEntry {
  playerId: string;
  playerName: string;
  rows: ContractSalaryRow[];
  totalSalary: number;
}

export interface TeamSalaryTableDeadMoney {
  playerId: string;
  /** 當年認列金額（與 teamPayroll 的死錢口徑一致）。 */
  amount: number;
  seasonsRemaining: number;
  /** 剩餘認列年度的標籤（從當季開始）。 */
  seasonLabels: string[];
}

export interface TeamSalaryTable {
  teamId: string;
  seasonYear: number;
  seasonLabel: string;
  players: TeamSalaryTableEntry[];
  deadMoney: TeamSalaryTableDeadMoney[];
}

export function teamSalaryTable(league: League, teamId: string): TeamSalaryTable | null {
  const team = findTeam(league, teamId);
  if (!team) return null;
  const players = teamPlayers(league, teamId)
    .map((p) => {
      const view = playerContractView(league, p.id);
      return view
        ? { playerId: p.id, playerName: view.playerName, rows: view.rows, totalSalary: view.totalSalary }
        : null;
    })
    .filter((e): e is TeamSalaryTableEntry => e !== null);
  const deadMoney = teamDeadMoneyList(team).map((e) => ({
    playerId: e.playerId,
    amount: e.amount,
    seasonsRemaining: e.seasonsRemaining,
    seasonLabels: contractYearLabels(league.currentSeason, e.seasonsRemaining),
  }));
  return {
    teamId,
    seasonYear: league.currentSeason,
    seasonLabel: seasonIdForYear(league.currentSeason),
    players,
    deadMoney,
  };
}

/** 談判視窗報價預覽列：報價 annualSalaries 每年的賽季標籤。
 * 自由球員報價首年即當季（startsNextSeason 預設 false）；續約延長報價的
 * 年薪自下一季起算，傳入 startsNextSeason: true（首列標籤為下季）。 */
export interface OfferYearRow {
  seasonYear: number;
  seasonLabel: string;
  salary: number;
}

export function negotiationOfferYearRows(
  seasonYear: number,
  annualSalaries: number[],
  opts: { startsNextSeason?: boolean } = {},
): OfferYearRow[] {
  const start = seasonYear + (opts.startsNextSeason === true ? 1 : 0);
  const labels = contractYearLabels(start, annualSalaries.length);
  return annualSalaries.map((salary, i) => ({
    seasonYear: start + i,
    seasonLabel: labels[i] as string,
    salary,
  }));
}

/**
 * 談判視窗報價預覽列（聯盟版，階段 6 前置修復）：
 * 首年所屬賽季由報價種類決定，呼叫端不須自行判斷是否為休賽期——
 * - 自由球員報價（kind: 'freeAgent'）：首年＝新簽合約首年
 *   ＝ upcomingSeasonYear(league)；休賽期為即將開始的賽季
 *   （例：2028 年休賽期 → '2028-29'），例行賽期間為當季。
 * - 續約延長報價（kind: 'extension'）：年薪自舊合約最後一季的下季起算，
 *   任何階段皆為 currentSeason＋1（休賽期時與即將開始的賽季相同；
 *   例行賽期間為下季）。
 * 純函式版 negotiationOfferYearRows 保留供直接指定起始年時使用；
 * 談判視窗應優先讀本函式。
 */
export function negotiationOfferYearRowsForLeague(
  league: League,
  annualSalaries: number[],
  opts: { kind: 'freeAgent' | 'extension' },
): OfferYearRow[] {
  const start = opts.kind === 'extension'
    ? league.currentSeason + 1
    : upcomingSeasonYear(league);
  const labels = contractYearLabels(start, annualSalaries.length);
  return annualSalaries.map((salary, i) => ({
    seasonYear: start + i,
    seasonLabel: labels[i] as string,
    salary,
  }));
}

/** 各年是否保障：新形狀 guaranteed: boolean[] 優先；
 * 舊形狀 guaranteed: boolean → 全部年份同值。 */
export function contractGuaranteedYears(c: Contract): boolean[] {
  const rec = asRec(c);
  const years = Math.max(1, c.yearsRemaining);
  if (Array.isArray(rec.guaranteed)) {
    const arr = rec.guaranteed as unknown[];
    const out: boolean[] = [];
    for (let i = 0; i < years; i++) out.push(arr[i] === true);
    return out;
  }
  return Array.from({ length: years }, () => c.guaranteed === true);
}

/** 寫入各年保障狀態（boolean[]，與正式型別一致）。 */
export function setContractGuaranteedYears(c: Contract, guaranteed: boolean[]): void {
  const rec = asRec(c);
  rec.guaranteed = [...guaranteed];
}

/**
 * 選項年在 salaryByYear 內的索引（第 0 年＝當季；階段 5 遺留修復，死錢口徑用）：
 * - 無球員／球隊選項 → null（沒有選項年可排除）。
 * - optionYear 為 'YYYY-YY' 字串時，索引 ＝ 該年起始年 − 當季起始年；
 *   選項年已過去（索引 < 0）或超出合約範圍（索引 ≥ 長度）時回傳 null——
 *   該年已不在剩餘年薪內，無須排除。
 * - 有選項旗標但未標明年份時，視選項年為最後一年（型別註解：optionYear
 *   即 salaryByYear 陣列末年）。
 * 注意：只定位選項年，不判斷是否執行——執行狀態見 optionYearExercised。
 */
export function optionYearIndex(c: Contract, seasonYear: number): number | null {
  if (!c.playerOption && !c.teamOption) return null;
  const len = contractSalaries(c).length;
  if (len === 0) return null;
  if (typeof c.optionYear === 'string' && /^\d{4}-\d{2}$/.test(c.optionYear)) {
    const idx = parseInt(c.optionYear.slice(0, 4), 10) - seasonYear;
    return idx >= 0 && idx < len ? idx : null;
  }
  return len - 1;
}

/** 選項是否已被執行（球員選項由球員執行、球隊選項由球隊執行）。
 * 缺失／false＝未執行：選項年薪資不算保障薪資（見 waivers.ts）。 */
export function optionYearExercised(c: Contract): boolean {
  return c.optionExercised === true;
}

/**
 * 不保障合約的保障日（階段 6 修正回合修正，見下）：
 * - 合約有明確寫入的 guaranteeDate 時回傳它（簽約時寫入的絕對日期，
 *   不隨季別改變——顯示與死錢共用同一值，不會「看起來是舊資料」）。
 * - 新秀級距合約（rookieScale）沒有 1 月 10 日保障日：前 2 年全額保障、
 *   第 3、4 年是球隊選項（10 月 31 日前決定），回傳 null。
 *   舊版對它亦回傳預設值 `${seasonYear+1}-01-10`（例：2027 簽約者顯示
 *   2028-01-10），是錯的：那只是「當季通用預設日」，不是該合約的條款。
 * - 其餘無明確日期的合約：預設為當季 1 月 10 日（舊行為，死錢計算用）。
 */
export function contractGuaranteeDate(c: Contract, seasonYear: number): string | null {
  const rec = asRec(c);
  if (typeof rec.guaranteeDate === 'string' && rec.guaranteeDate) return rec.guaranteeDate;
  if (c.type === 'rookieScale') return null;
  return `${seasonYear + 1}-01-10`;
}

/** Bird 資格：合約新欄位優先，否則以球員 yearsInTeam 推算。 */
export function contractBirdRights(c: Contract | null, player: Player): BirdRights {
  if (c) {
    const v = asRec(c).birdRights;
    if (v === 'full' || v === 'early' || v === 'nonBird' || v === 'none') return v;
  }
  if (player.yearsInTeam >= 3) return 'full';
  if (player.yearsInTeam === 2) return 'early';
  if (player.yearsInTeam === 1) return 'nonBird';
  return 'none';
}

/** 合約來源：'real'（真實合約）／'estimated'（匯入資料缺失、階段 4 估算）。 */
export function contractSource(c: Contract): 'real' | 'estimated' {
  const v = asRec(c).contractSource;
  return v === 'estimated' ? 'estimated' : 'real';
}

/** 簽約時用的例外（新欄位；舊合約無此欄位時回傳 null）。 */
export function contractSigningException(c: Contract): ExceptionKind | null {
  const v = asRec(c).signingException;
  return typeof v === 'string' ? (v as ExceptionKind) : null;
}

/**
 * 建立新合約（階段 4 新簽／續約／認領共用）。
 * 以正式形狀寫入（salaryByYear、guaranteed: boolean[]、birdRights 等，
 * 見 types.ts 階段 4 新增欄位）；annualSalaries 與 salaryByYear 同步。
 * yearsRemaining 含當季。
 */
export function buildContract(opts: {
  id: string;
  playerId: string;
  teamId: string;
  type: Contract['type'];
  annualSalaries: number[];
  guaranteed?: boolean[];
  playerOption?: boolean;
  teamOption?: boolean;
  optionYear?: string | null;
  /** 階段 5 遺留修復：選項已執行時傳 true（預設 false＝未執行）。 */
  optionExercised?: boolean;
  noTradeClause?: boolean;
  /** 階段 6 第二波：放寬為 Contract['signingException']，新秀合約以 'rookieScale'
   * 例外簽約（signingException 欄位本身已含 'rookieScale'，見 types.ts）。 */
  exception?: Contract['signingException'];
  birdRights?: BirdRights;
  birdYears?: number;
  contractSource?: 'real' | 'estimated';
  signedOn?: string | null;
  /** 階段 5：交易限制日期（未傳時 signedDate 由 signedOn 回填，其餘補 null） */
  signedDate?: string | null;
  acquiredViaTradeDate?: string | null;
  extensionDate?: string | null;
  extensionRaisePct?: number | null;
  /** 階段 6 修正回合：明確的保障日（YYYY-MM-DD；未傳＝無明確日期，
   * 顯示與死錢改讀 contractGuaranteeDate）。新秀級距合約不傳（無 1 月 10 日
   * 保障日）；次輪新秀傳第 2 年賽季的 1 月 10 日。 */
  guaranteeDate?: string | null;
}): Contract {
  const years = opts.annualSalaries.length;
  const guaranteed = opts.guaranteed ?? Array.from({ length: years }, () => true);
  return {
    id: opts.id,
    playerId: opts.playerId,
    teamId: opts.teamId,
    type: opts.type,
    annualSalaries: [...opts.annualSalaries],
    salaryByYear: [...opts.annualSalaries],
    yearsRemaining: years,
    guaranteed: [...guaranteed],
    // 階段 6 修正回合：簽約時有明確保障日時寫入（例：次輪新秀第 2 年非保障，
    // 保障日為第 2 年賽季的 1 月 10 日，見 rookieContracts.ts）；未傳時為 null，
    // 顯示與死錢改讀 contractGuaranteeDate（有明確日期者用它，否則按合約類型
    // 決定預設值或 null），不再由呼叫端以簽約季現算預設值。
    guaranteeDate: opts.guaranteeDate ?? null,
    playerOption: opts.playerOption ?? false,
    teamOption: opts.teamOption ?? false,
    optionYear: opts.optionYear ?? null,
    optionExercised: opts.optionExercised ?? false,
    noTradeClause: opts.noTradeClause ?? false,
    signedOn: opts.signedOn ?? null,
    acquiredOn: null,
    // 階段 5：簽約日未另傳時由 signedOn 回填（自由球員簽約的交易限制以此判定）
    signedDate: opts.signedDate ?? opts.signedOn ?? null,
    acquiredViaTradeDate: opts.acquiredViaTradeDate ?? null,
    extensionDate: opts.extensionDate ?? null,
    extensionRaisePct: opts.extensionRaisePct ?? null,
    deadMoney: 0,
    signingException: (opts.exception ?? null) as Contract['signingException'],
    birdRights: opts.birdRights ?? 'none',
    birdYears: opts.birdYears ?? 0,
    contractSource: opts.contractSource ?? 'real',
  };
}

/** 在球員物件上同步一份合約快照（rollover.ts 的既有慣例）：
 * salary.ts 的 teamPayroll／capHoldAmount 由此讀當季年薪。 */
export function syncPlayerContractSnapshot(player: Player, contract: Contract | null): void {
  const rec = asRec(player);
  if (contract === null) {
    delete rec.contract;
    return;
  }
  rec.contract = {
    annualSalaries: contractSalaries(contract),
    yearsRemaining: contract.yearsRemaining,
    salary2026_27: contractCurrentSalary(contract),
    birdRights: contractBirdRights(contract, player),
  };
}

// ------------------------------------------------------------------ 球隊欄位

export interface DeadMoneyEntry {
  playerId: string;
  amount: number;
  seasonsRemaining: number;
}

/** 球隊死錢清單（新欄位；舊存檔無此欄位時回傳空陣列）。 */
export function teamDeadMoneyList(team: Team): DeadMoneyEntry[] {
  const list = asRec(team).deadMoney;
  return Array.isArray(list) ? (list as DeadMoneyEntry[]) : [];
}

/** 寫回死錢清單（就地修改 team 物件）。 */
export function setTeamDeadMoneyList(team: Team, list: DeadMoneyEntry[]): void {
  asRec(team).deadMoney = list;
}

/** 本季已用掉的中產類例外（Team.exceptionsUsed，正式型別為 boolean 形；
 * salary.ts 的 exceptionUsed 以 truthy 判定，見 salary.ts 說明）。 */
export function teamExceptionsUsed(team: Team): Partial<Record<ExceptionKind, boolean>> {
  const rec = asRec(team).exceptionsUsed;
  return rec && typeof rec === 'object' ? (rec as Partial<Record<ExceptionKind, boolean>>) : {};
}

/** 標記某例外本季已使用（就地修改 team 物件；寫入 boolean true，符合正式型別）。 */
export function markExceptionUsed(team: Team, exception: ExceptionKind): void {
  const rec = asRec(team);
  const used = teamExceptionsUsed(team);
  used[exception] = true;
  rec.exceptionsUsed = used;
}

/** 奢侈稅重複課稅年數（新欄位；舊存檔無此欄位時為 0）。 */
export function teamRepeaterYears(team: Team): number {
  const v = asRec(team).repeaterTaxYears;
  return typeof v === 'number' ? v : 0;
}

// ------------------------------------------------------------------ 日期 helper

/** YYYY-MM-DD 加 N 天（UTC 計算，避免時區問題）。 */
export function addDaysISO(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 日期比較：a < b 時回傳負數，相等 0，a > b 正數（字串 YYYY-MM-DD 可直接比較）。 */
export function compareDate(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ------------------------------------------------------------------ 裁員簽回封鎖登記

/**
 * 裁員後 30 天內不得與原球隊簽回（見 waivers.ts／漏洞測試 4）。
 * 登記存在模組層 WeakMap（以 league 為 key），不進 league 存檔——
 * 與 seasonFlow.ts 的季後賽進行中狀態同樣的已知限制。
 */
const waivedBlocks = new WeakMap<League, Map<string, { teamId: string; date: string }>>();

/** 登記一次裁員（waivers.ts 裁員時呼叫）。 */
export function noteWaived(league: League, playerId: string, teamId: string, date: string): void {
  let map = waivedBlocks.get(league);
  if (!map) {
    map = new Map();
    waivedBlocks.set(league, map);
  }
  map.set(playerId, { teamId, date });
}

/**
 * 查詢簽回封鎖：該球員被指定球隊裁掉未滿 30 天時回傳封鎖到期日，
 * 否則回傳 null（不同球隊簽約不受限；滿 30 天後可簽回，但死錢仍計入薪資）。
 */
export function waivedBlockUntil(
  league: League,
  playerId: string,
  teamId: string,
): { blockedUntil: string; waivedOn: string } | null {
  const rec = waivedBlocks.get(league)?.get(playerId);
  if (!rec || rec.teamId !== teamId) return null;
  return { blockedUntil: addDaysISO(rec.date, 30), waivedOn: rec.date };
}

// ------------------------------------------------------------------ 年資／查詢

/** 年資推算：draftYear 已知者以開季年相減，否則以年齡估算（年齡−19），夾在 0–15。 */
export function yearsOfService(player: Player, seasonYear: number): number {
  if (typeof player.draftYear === 'number') {
    return Math.max(0, Math.min(15, seasonYear - player.draftYear));
  }
  return Math.max(0, Math.min(15, player.age - 19));
}

/**
 * 球員目標上場時間（階段 4b 缺失值預設）：
 * 名單匯入的真實球員沒有 targetMinutes 欄位（585 人皆無），舊版 scoreOffer
 * 直接以 undefined 運算出 NaN，導致自由球員市場上所有真實球員永遠簽不下來。
 * 預設值依 Overall 分層（與 projectedMinutes 的先發／輪替／板凳分層一致）；
 * 有值者沿用原值。
 */
export function targetMinutesOf(player: Player): number {
  const v = (player as unknown as Record<string, unknown>).targetMinutes;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (player.overall >= 85) return 32;
  if (player.overall >= 78) return 26;
  if (player.overall >= 70) return 18;
  return 10;
}

/**
 * 球員滿意度（階段 4b 缺失值預設）：名單匯入的真實球員沒有 satisfaction 欄位；
 * 缺失時視為 70（中性偏正向），避免 `undefined < 50` 這類比較靜默失效、
 * 也避免日後有算式直接拿它運算出 NaN。
 */
export function satisfactionOf(player: Player): number {
  const v = (player as unknown as Record<string, unknown>).satisfaction;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return 70;
}

// 階段 9B 修正回合效能：球員／合約索引快取（WeakMap，依陣列參照＋長度失效）。
// league.players 隨季數累積退休球員（20 季後約 2000 人），findPlayer／
// teamPlayers／findContract 的線性掃描在自由市場逐日競價與 AI 交易估價中
// 被呼叫數百萬次，是休賽期逐年變慢的主因之一。索引只加速查找、不改結果：
// 回傳同一物件參照，teamPlayers 維持 league.players 原順序（以序號排序）。
// 失效條件：陣列參照改變或長度改變即重建；球員物件本身原地修改不影響索引
// （id 不變）。合約可能原地替換（negotiation 以同索引換新合約），故合約
// 快取另驗證該索引處仍是同一物件，否則重建。
interface PlayerIndex {
  ref: Player[];
  len: number;
  byId: Map<string, { player: Player; ordinal: number }>;
}
const playerIndexes = new WeakMap<League, PlayerIndex>();

function playerIndexOf(league: League): PlayerIndex {
  const cached = playerIndexes.get(league);
  if (cached && cached.ref === league.players && cached.len === league.players.length) {
    return cached;
  }
  const byId = new Map<string, { player: Player; ordinal: number }>();
  league.players.forEach((player, ordinal) => {
    if (!byId.has(player.id)) byId.set(player.id, { player, ordinal });
  });
  const index: PlayerIndex = { ref: league.players, len: league.players.length, byId };
  playerIndexes.set(league, index);
  return index;
}

export function findPlayer(league: League, playerId: string): Player | undefined {
  return playerIndexOf(league).byId.get(playerId)?.player;
}

export function findTeam(league: League, teamId: string): Team | undefined {
  return league.teams.find((t) => t.id === teamId);
}

/**
 * 某隊最近一季勝率（階段 8）：例行賽進行中用 team.wins／losses；
 * 換季後勝敗已歸零時，改讀最近一筆 seasonHistory 的 teamRecords。
 * 沒有紀錄時回 0.5。供休賽期教練開除／AI 職員決策用——runFullSeason
 * 內含換季，休賽期流程跑在新賽季、team.wins 已是 0–0，直接讀 wins
 * 會讓所有球隊勝率都變 0.5、戰績差的教練永遠不被開除（2026-12-11 校準發現）。
 */
export function lastSeasonWinPct(league: League, teamId: string): number {
  const team = findTeam(league, teamId);
  const played = (team?.wins ?? 0) + (team?.losses ?? 0);
  if (played > 0) return (team?.wins ?? 0) / played;
  const history = league.seasonHistory ?? [];
  const last = history[history.length - 1];
  const rec = last?.teamRecords?.find((r) => r.teamId === teamId);
  if (rec && rec.wins + rec.losses > 0) return rec.wins / (rec.wins + rec.losses);
  return 0.5;
}

interface ContractIndex {
  ref: Contract[];
  len: number;
  byPlayerId: Map<string, { contract: Contract; index: number }>;
}
const contractIndexes = new WeakMap<League, ContractIndex>();

export function findContract(league: League, playerId: string): Contract | undefined {
  const contracts = league.contracts ?? [];
  let cached = contractIndexes.get(league);
  if (!cached || cached.ref !== contracts || cached.len !== contracts.length) {
    const byPlayerId = new Map<string, { contract: Contract; index: number }>();
    contracts.forEach((contract, index) => {
      if (!byPlayerId.has(contract.playerId)) byPlayerId.set(contract.playerId, { contract, index });
    });
    cached = { ref: contracts, len: contracts.length, byPlayerId };
    contractIndexes.set(league, cached);
  }
  const hit = cached.byPlayerId.get(playerId);
  // 查無即無合約：合約新增走 push（長度變）或 filter 重assign（參照變），
  // 原地替換只發生在同一球員的既有索引（negotiation），不會讓無合約者
  // 在參照與長度不變下憑空多出一張合約。
  if (!hit) return undefined;
  if (contracts[hit.index] !== hit.contract) {
    // 原地替換合約物件：重建後再查。
    contractIndexes.delete(league);
    return findContract(league, playerId);
  }
  return hit.contract;
}

export function teamPlayers(league: League, teamId: string): Player[] {
  const team = findTeam(league, teamId);
  if (!team) return [];
  const index = playerIndexOf(league);
  const seen = new Set<string>();
  const entries: Array<{ player: Player; ordinal: number }> = [];
  for (const id of team.rosterIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const hit = index.byId.get(id);
    if (hit) entries.push(hit);
  }
  entries.sort((a, b) => a.ordinal - b.ordinal);
  return entries.map((e) => e.player);
}

/**
 * 上季戰績（階段 4b 第二輪）：rollover 換季時會把 Team.wins／losses 歸零，
 * 腳本流程（runFullSeason 內部先換季）跑休賽期時現值已是 0；此時改讀
 * 最近一季 SeasonHistory 的戰績。UI 流程（休賽期在換季前跑）現值仍在，
 * 優先用現值。無戰績資料時回傳 null，呼叫端退回 Overall 推算。
 */
export function lastSeasonRecord(
  league: League,
  teamId: string,
): { wins: number; losses: number } | null {
  const last = (league.seasonHistory ?? []).at(-1);
  const rec = last?.teamRecords.find((r) => r.teamId === teamId);
  if (!rec || rec.wins + rec.losses < 20) return null;
  return { wins: rec.wins, losses: rec.losses };
}

/** 標準名單人數（rosterIds 計數；與 checkRosterLimits 的輸入一致）。 */
export function standardCountOf(team: Team): number {
  return team.rosterIds.length;
}

// ------------------------------------------------------------------ 異動紀錄

// 異動序號：按聯盟計數（WeakMap，見 recordPersonnelMove 說明）。
const txnCounters = new WeakMap<League, number>();

/**
 * 簽約／續約／裁員／買斷／認領寫入 Transaction＋HistoryRecord
 * （沿用 history.ts 的寫法：Transaction.type 限 trade／signing／waive／
 * buyout／draft／extension／retirement；HistoryRecord.kind 限 championship／award／
 * record／milestone／trade／signing／injury／retirement——裁員與買斷
 * 在 HistoryRecord 記為 milestone，因為沒有專屬 kind；退休記為 retirement）。
 * id 以聯盟既有筆數＋序號生成，同一聯盟內不重複（不依賴亂數與時間）。
 * 序號按聯盟計數（WeakMap）：舊版用模組共用計數器，同一進程跑兩個聯盟時
 * 第二個聯盟的異動 id 會接續第一個、決定性測試（同種子兩次整季逐字相同）
 * 失敗——階段 5 修正回合修復（runFullSeason 開季強制裁員首次在整季流程內
 * 產生異動紀錄，暴露此問題）。
 */
export function recordPersonnelMove(
  league: League,
  move: {
    type: Transaction['type'];
    teamIds: string[];
    playerIds: string[];
    description: string;
    date?: string;
    /** 裁員／買斷的死錢口徑（階段 5 遺留修復）：當年認列金額與剩餘保障總額，
     * 與薪資表頁同一口徑；不含死錢的異動不傳。 */
    annualDeadMoney?: number;
    totalDeadMoney?: number;
  },
): Transaction {
  const date = move.date ?? league.season.currentDate;
  const txnCounter = (txnCounters.get(league) ?? 0) + 1;
  txnCounters.set(league, txnCounter);
  const txn: Transaction = {
    id: `txn-${league.currentSeason}-${league.transactions.length + 1}-${txnCounter}`,
    date,
    season: league.currentSeason,
    type: move.type,
    teamIds: [...move.teamIds],
    playerIds: [...move.playerIds],
    pickIds: [],
    cashUsd: 0,
    description: move.description,
    aiEvaluation: null,
    annualDeadMoney: move.annualDeadMoney ?? null,
    totalDeadMoney: move.totalDeadMoney ?? null,
  };
  league.transactions.push(txn);
  const historyKind =
    move.type === 'retirement'
      ? 'retirement'
      : move.type === 'signing' || move.type === 'extension' ? 'signing' : 'milestone';
  league.history.push({
    id: `hist-${league.currentSeason}-personnel-${league.transactions.length}-${txnCounter}`,
    season: league.currentSeason,
    date,
    kind: historyKind,
    title: move.description,
    detail: '',
    teamId: move.teamIds[0] ?? null,
    playerId: move.playerIds[0] ?? null,
  });
  return txn;
}

/** 球員顯示名（中文優先，否則英文）。 */
export function displayName(player: Player): string {
  return player.nameZh ?? player.name;
}
