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
import { seasonIdForYear } from './schedule.ts';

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

/**
 * 合約每年薪資列（階段 4 第二輪修正，合約年份標籤的正規來源）：
 * salaryByYear[i] 永遠是「當季起算第 i 年」的年薪（rollover.ts 維護此不變量：
 * 換季時移出已打完的一年；休賽期新簽者第一年即為下季，不提前移出），
 * 故第 i 列的賽季標籤一律為 seasonIdForYear(league.currentSeason + i)——
 * 年份標題跟著當季走，已過去的年度不顯示。UI（球員視窗／薪資表／談判視窗）
 * 與異動紀錄顯示合約年份時應讀此函式，不得自行以固定起始年推算。
 * 保證：回傳列數 ＝ salaryByYear 長度；guaranteed 與 salaryByYear 對齊，
 * 缺失時視為保障。
 */
export function contractSalaryRows(
  league: League,
  c: Contract,
): Array<{ seasonYear: number; seasonLabel: string; salary: number; guaranteed: boolean }> {
  const salaries = contractSalaries(c);
  const guaranteed = contractGuaranteedYears(c);
  return salaries.map((salary, i) => ({
    seasonYear: league.currentSeason + i,
    seasonLabel: seasonIdForYear(league.currentSeason + i),
    salary,
    guaranteed: guaranteed[i] ?? true,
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

/** 不保障合約的保障日（新欄位；無則預設為當季 1 月 10 日）。 */
export function contractGuaranteeDate(c: Contract, seasonYear: number): string {
  const rec = asRec(c);
  if (typeof rec.guaranteeDate === 'string' && rec.guaranteeDate) return rec.guaranteeDate;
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
  noTradeClause?: boolean;
  exception?: ExceptionKind | null;
  birdRights?: BirdRights;
  birdYears?: number;
  contractSource?: 'real' | 'estimated';
  signedOn?: string | null;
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
    guaranteeDate: null,
    playerOption: opts.playerOption ?? false,
    teamOption: opts.teamOption ?? false,
    optionYear: opts.optionYear ?? null,
    noTradeClause: opts.noTradeClause ?? false,
    signedOn: opts.signedOn ?? null,
    acquiredOn: null,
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

export function findPlayer(league: League, playerId: string): Player | undefined {
  return league.players.find((p) => p.id === playerId);
}

export function findTeam(league: League, teamId: string): Team | undefined {
  return league.teams.find((t) => t.id === teamId);
}

export function findContract(league: League, playerId: string): Contract | undefined {
  return (league.contracts ?? []).find((c) => c.playerId === playerId);
}

export function teamPlayers(league: League, teamId: string): Player[] {
  const team = findTeam(league, teamId);
  if (!team) return [];
  const ids = new Set(team.rosterIds);
  return league.players.filter((p) => ids.has(p.id));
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

export function teamTwoWayPlayers(league: League, teamId: string): Player[] {
  const team = findTeam(league, teamId);
  if (!team) return [];
  const ids = new Set(team.twoWayIds);
  return league.players.filter((p) => ids.has(p.id));
}

/** 標準名單人數（rosterIds 計數；與 checkRosterLimits 的輸入一致）。 */
export function standardCountOf(team: Team): number {
  return team.rosterIds.length;
}

// ------------------------------------------------------------------ 異動紀錄

let txnCounter = 0;

/**
 * 簽約／續約／裁員／買斷／認領寫入 Transaction＋HistoryRecord
 * （沿用 history.ts 的寫法：Transaction.type 限 trade／signing／waive／
 * buyout／draft／extension；HistoryRecord.kind 限 championship／award／
 * record／milestone／trade／signing／injury／retirement——裁員與買斷
 * 在 HistoryRecord 記為 milestone，因為沒有專屬 kind）。
 * id 以聯盟既有筆數＋序號生成，同一聯盟內不重複（不依賴亂數與時間）。
 */
export function recordPersonnelMove(
  league: League,
  move: {
    type: Transaction['type'];
    teamIds: string[];
    playerIds: string[];
    description: string;
    date?: string;
  },
): Transaction {
  const date = move.date ?? league.season.currentDate;
  txnCounter += 1;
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
  };
  league.transactions.push(txn);
  const historyKind =
    move.type === 'signing' || move.type === 'extension' ? 'signing' : 'milestone';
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
