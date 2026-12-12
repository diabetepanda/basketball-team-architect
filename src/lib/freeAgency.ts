/**
 * 自由球員市場（階段 4）
 * ============================================================
 * - 市場狀態：開放期（moratorium，第 0 天）→ 第一波（第 1–6 天，球星先決定）
 *   → 第二波（第 7–30 天，角色球員陸續決定）→ 賽季中（第 31 天起，仍可簽底薪）。
 *   球員依 Overall 分派決定日（球星早、邊緣球員晚），決定日當天依綜合滿意度
 *   從所有報價（玩家＋AI）中挑選，未達門檻則留市、要價續降、幾天後再決定一次。
 * - 期望薪資：依 Overall 分層＋年齡係數（見 expectedSalary），最高難度要價 ×1.15。
 * - 偏好權重：薪水／爭冠機會／上場時間／在隊忠誠度（年輕球員重上場時間，
 *   老將球星重爭冠；最高難度爭冠與上場時間權重再提高）。
 * - 沒人要的球員：第 3 天起每天要價下降（第 20 天起加速），
 *   下限為底薪或原要價 60% 取高者（見 BALANCE.salary.askingFloorPct）。
 * - 球員接受或拒絕報價時，決定原因以結構化欄位回傳（見 DayDecision.decisionReason）：
 *   只描述大概原因（別隊出價較高／想去爭冠隊／上場時間不夠等），
 *   不揭露 AI 的確切數字（滿意度分數、報價金額皆不進原因文案）。
 * - 報價提示：只回傳「目前領先的報價大概是什麼等級」與「他在意什麼」，
 *   不揭露 AI 的確切數字（見 leadingOfferHint）。
 * - RFA 與資格報價（QO）：QO ＝ 前一年薪 ×125%（不低於底薪）；別隊可開
 *   報價單（offer sheet），原球隊 2 天內決定配對與否，逾期未決視為放棄。
 * - cap hold：自家未簽回的自由球員按 Bird 資格佔住空間（full 150%／
 *   early 130%／nonBird 120% 前一年薪），先用空間簽外人再用 Bird 簽回
 *   自家人會被擋（見 submitOffer 的保留額檢查與漏洞測試 2）。
 *   salary.ts 的 validateOffer 看不到 cap hold（ctx 沒有自由球員清單），
 *   故保留額檢查做在本模組（API 缺口見 phase4-design.md §2）。
 * - 裁員簽回封鎖：被裁 30 天內不得與原球隊簽約（見 personnelUtil.noteWaived）。
 * - 狀態存在模組層 WeakMap（以 league 為 key），不進 league 存檔——
 *   與 seasonFlow.ts 的季後賽進行中狀態同樣的已知限制。
 */
import { BALANCE } from '../config.ts';
import { teamNameZh } from './displayText.ts';
import type { Contract, League, Player, SerializedFreeAgencyState, Team } from '../types.ts';
import type { Rng } from './rng.ts';
import {
  capHoldAmount,
  checkRosterLimits,
  maxSalary,
  midLevelAmount,
  minimumSalary,
  minimumSalaryForSeason,
  salaryCapForSeason,
  teamPayroll,
  validateOffer,
  type BirdRights,
  type ExceptionKind,
  type Offer,
} from './salary.ts';
import {
  buildContract,
  contractBirdRights,
  contractCurrentSalary,
  displayName,
  findContract,
  findPlayer,
  findTeam,
  lastSeasonRecord,
  markExceptionUsed,
  recordPersonnelMove,
  standardCountOf,
  syncPlayerContractSnapshot,
  targetMinutesOf,
  teamDeadMoneyList,
  teamExceptionsUsed,
  teamPlayers,
  waivedBlockUntil,
  yearsOfService,
  type DeadMoneyEntry,
} from './personnelUtil.ts';
import { findDpe, injurySalaryDiscount, useDpe } from './injuries.ts';
import { staffBonusBreakdown } from './staff.ts';

// ------------------------------------------------------------------ 型別

export type FreeAgencyPhase = 'closed' | 'moratorium' | 'wave1' | 'wave2' | 'inSeason';

export interface OfferRecord extends Offer {
  dayIndex: number;
  date: string;
  avgAnnual: number;
}

export interface FAPlayerEntry {
  playerId: string;
  prevTeamId: string | null;
  prevSalary: number | null;
  askingSalary: number;
  askingYears: number;
  originalAsking: number;
  decisionDay: number;
  decided: boolean;
  signedTeamId: string | null;
  retries: number;
  isRfa: boolean;
}

export interface RfaEntry {
  playerId: string;
  originalTeamId: string;
  qualifyingOffer: number;
  offerSheet: OfferRecord | null;
  matched: boolean | null;
  matchDeadlineDay: number;
}

export interface FreeAgencyState {
  seasonYear: number;
  startDate: string;
  dayIndex: number;
  /** 市場總天數（階段 4b 第三輪：重試的決定日不得超過此天，否則球員在滿意度
   * 剛跨過門檻時市場已結束；預設 30 天，runFreeAgency 可覆寫）。 */
  maxDays: number;
  /** 市場是否已由 endFreeAgencyMarket（offseason.ts）提前關閉。
   * 關閉後 freeAgencyPhase 回傳 'closed'、advanceFreeAgencyDay 不再推進；
   * 未簽約者留在池內，之後由補滿流程處理。階段 4 第二輪修正新增。 */
  closed: boolean;
  difficulty: 'normal' | 'hard';
  players: Record<string, FAPlayerEntry>;
  offers: Record<string, OfferRecord[]>;
  rfa: Record<string, RfaEntry>;
  /** 玩家撤回出價紀錄（階段 10 反作弊：撤回冷卻，見 guided.ts）。
   * key＝playerId；舊存檔缺失時視為無紀錄。 */
  withdrawnOffers?: Record<string, { teamId: string; dayIndex: number; avgAnnual: number }>;
}

export interface PreferenceWeights {
  salary: number;
  contention: number;
  minutes: number;
  loyalty: number;
}

const states = new WeakMap<League, FreeAgencyState>();

export function getFreeAgencyState(league: League): FreeAgencyState | undefined {
  return states.get(league);
}

export function setFreeAgencyState(league: League, state: FreeAgencyState): void {
  states.set(league, state);
}

// ------------------------------------------------------------------ 期望薪資與偏好

/** Overall 分層基礎年薪：佔當季薪資帽的比例（見 BALANCE.salary.expectedSalaryCapPctByOverall；
 * 階段 4c：舊版固定 2026 名目數字 × 薪資帽成長比，效果雖等價，但階梯本身是錯的——
 * 頂薪帶僅真實 0.82、中段帶 1.5–2.2 倍。本版直接以真實中位佔比校準）。
 * 60 以下回傳底薪佔比（底薪／薪資帽，隨賽季浮動）。 */
function baseSalaryCapPct(overall: number): number {
  for (const band of BALANCE.salary.expectedSalaryCapPctByOverall) {
    if (overall >= band.minOverall) return band.pct;
  }
  return minimumSalary(0) / salaryCapForSeason(BALANCE.salary.baseSeasonYear);
}

/**
 * 年齡係數（見 BALANCE.salary.ageFactorYoung／ageFactorOld）：
 * 年輕段各級相同；31 歲以上依 Overall 級別遞減——球星幾乎不降薪
 * （真實 93+ 球員 33 歲以上中位約為 28–32 歲的 0.98），角色球員才明顯縮水。
 * 舊版 35+ 全級 0.65，是老將球星要價僅真實 0.5、頂薪帶十年只漲 12% 的主因之一。
 */
function ageFactor(age: number, overall: number): number {
  if (age <= 24) return BALANCE.salary.ageFactorYoung[0];
  if (age <= 27) return BALANCE.salary.ageFactorYoung[1];
  if (age <= 30) return BALANCE.salary.ageFactorYoung[2];
  const idx = age <= 32 ? 0 : age <= 34 ? 1 : 2;
  const table = BALANCE.salary.ageFactorOld;
  if (overall >= 90) return table.star90[idx];
  if (overall >= 85) return table.star85[idx];
  if (overall >= 80) return table.mid80[idx];
  return table.role[idx];
}

/**
 * 期望年薪：Overall 分層佔薪資帽比例 × 年齡係數，夾在 [底薪，頂薪] 之間；
 * 最高難度（hard）要價 ×1.15。基礎直接以當季薪資帽的比例計算——
 * 頂薪（maxSalary）本就是薪資帽的 25%／30%／35%，期望薪資與頂薪同速成長，
 * 不再有「多年合約年份滯後＋期望尺度偏低」的雙重拖累。
 * 階段 4b 的 capRatio 寫法已由本函式取代（效果等價，見 config 註解）。
 */
export function expectedSalary(
  player: Player,
  seasonYear: number,
  opts: { difficulty?: 'normal' | 'hard'; cfoDiscount?: number } = {},
): number {
  const cap = salaryCapForSeason(seasonYear);
  const yos = yearsOfService(player, seasonYear);
  // 階段 7：傷病折扣（injurySalaryDiscount：傷病史＋當前受傷；無傷病史且
  // 健康者為 1.0，舊測試與舊經濟數字不受影響）。
  // 階段 8：財務長折扣（cfoDiscount：A+ −1.5%／F ＋1%，見 staff.ts；
  // 未傳時為 0，不影響舊測試與中立估價）。
  const cfo = 1 + (opts.cfoDiscount ?? 0);
  const raw = baseSalaryCapPct(player.overall) * cap * ageFactor(player.age, player.overall) * injurySalaryDiscount(player) * cfo;
  const hard = opts.difficulty === 'hard' ? 1.15 : 1;
  return Math.round(
    Math.max(minimumSalaryForSeason(yos, seasonYear), Math.min(maxSalary(yos, cap), raw * hard)),
  );
}

/**
 * 階段 8：聯盟感知期望薪資——以該隊財務長的折扣調整期望薪資
 * （cfoSalaryDiscount，見 staff.ts staffBonusBreakdown；未生效／無財務長時為 0）。
 * 中立估價（valuation.ts）請用不帶球隊的 expectedSalary。
 */
export function expectedSalaryForTeam(league: League, player: Player, seasonYear: number): number {
  const discount = player.teamId
    ? staffBonusBreakdown(league, player.teamId).cfoSalaryDiscount
    : 0;
  return expectedSalary(player, seasonYear, { cfoDiscount: discount });
}

/** 期望年限：球星 4 年、主力 3 年、輪替 2 年、邊緣 1 年。 */
export function expectedYears(player: Player): number {
  if (player.overall >= 85) return 4;
  if (player.overall >= 78) return 3;
  if (player.overall >= 70) return 2;
  return 1;
}

/** 偏好權重（加總為 1）：年輕重上場時間、老將球星重爭冠、最高難度再提高爭冠與上場時間。 */
export function preferenceWeights(
  player: Player,
  opts: { difficulty?: 'normal' | 'hard' } = {},
): PreferenceWeights {
  let w: PreferenceWeights = { salary: 0.45, contention: 0.2, minutes: 0.2, loyalty: 0.15 };
  if (player.age <= 25) {
    w = { salary: 0.4, contention: 0.12, minutes: 0.33, loyalty: 0.15 };
  } else if (player.age >= 32 && player.overall >= 80) {
    w = { salary: 0.35, contention: 0.35, minutes: 0.15, loyalty: 0.15 };
  }
  if (opts.difficulty === 'hard') {
    w = {
      salary: w.salary - 0.05,
      contention: w.contention + 0.03,
      minutes: w.minutes + 0.02,
      loyalty: w.loyalty,
    };
  }
  return w;
}

const PREFERENCE_LABELS: Record<keyof PreferenceWeights, string> = {
  salary: '薪水',
  contention: '爭冠機會',
  minutes: '上場時間',
  loyalty: '留在原隊',
};

/** 球隊爭冠分數（0–100）：上季勝場優先（休賽期處理時勝場仍是上季的），
 * 無勝場資料時以輪替前 8 人平均 Overall 推算。
 * 階段 4b 第二輪：腳本流程先換季（戰績歸零）再跑休賽期，現值歸零時
 * 改讀最近一季 SeasonHistory（見 personnelUtil.lastSeasonRecord）。 */
export function teamContentionScore(league: League, team: Team): number {
  const played = team.wins + team.losses;
  if (played >= 20) return Math.round((team.wins / played) * 100);
  const last = lastSeasonRecord(league, team.id);
  if (last) return Math.round((last.wins / (last.wins + last.losses)) * 100);
  const players = teamPlayers(league, team.id).sort((a, b) => b.overall - a.overall).slice(0, 8);
  if (players.length === 0) return 40;
  const avg = players.reduce((s, p) => s + p.overall, 0) / players.length;
  if (avg >= 82) return 90;
  if (avg >= 78) return 75;
  if (avg >= 74) return 60;
  if (avg >= 70) return 45;
  return 30;
}

/** 球員在該隊的預計上場時間（依 Overall 在隊內排名：先發／主要輪替／板凳／邊緣）。 */
export function projectedMinutes(league: League, team: Team, player: Player): number {
  const roster = teamPlayers(league, team.id);
  const rank = roster.filter((p) => p.overall > player.overall).length + 1;
  if (rank <= 5) return 32;
  if (rank <= 8) return 24;
  if (rank <= 11) return 15;
  return 8;
}

export interface OfferScore {
  total: number;
  parts: { salary: number; contention: number; minutes: number; loyalty: number };
}

/** 綜合滿意度（0–100）：薪水（報價均薪／要價）、爭冠、預計上場時間 vs 目標時間、忠誠度。 */
export function scoreOffer(
  state: FreeAgencyState,
  league: League,
  player: Player,
  offer: Offer,
): OfferScore {
  const entry = state.players[player.id];
  const asking = entry?.askingSalary ?? expectedSalary(player, state.seasonYear, { difficulty: state.difficulty });
  const team = findTeam(league, offer.teamId);
  const w = preferenceWeights(player, { difficulty: state.difficulty });
  const avgAnnual = offer.annualSalaries.reduce((s, v) => s + v, 0) / offer.annualSalaries.length;
  // 階段 4c：薪水項不再封頂於 100——高於要價的報價應更有吸引力（見
  // BALANCE.salary.salaryScoreCap，上限 150）。舊版封頂時，溢價報價與要價
  // 報價同分，重建隊即使多付錢也搶不贏爭冠隊（薪水項打平、爭冠權重決勝），
  // 是重建隊實質薪資逐年崩跌、最低薪資線缺口全靠補發的機制原因之一。
  const salary = Math.min(BALANCE.salary.salaryScoreCap, Math.max(0, (avgAnnual / asking) * 100));
  const contention = team ? teamContentionScore(league, team) : 40;
  let minutes = 35;
  if (team) {
    const projected = projectedMinutes(league, team, player);
    // 階段 4b：真實球員沒有 targetMinutes 欄位時以 Overall 分層預設值計算；
    // 舊版直接以 undefined 運算，minutes＝NaN、total＝NaN，自由球員市場上
    // 所有真實球員的報價滿意度永遠是 NaN、永遠簽不下來（見 phase4b-diagnosis.md）。
    minutes = Math.min(100, Math.max(0, 100 - Math.abs(targetMinutesOf(player) - projected) * 2));
  }
  const loyalty =
    entry && offer.teamId === entry.prevTeamId
      ? 70 + Math.min(30, player.yearsInTeam * 5)
      : 30;
  const total = w.salary * salary + w.contention * contention + w.minutes * minutes + w.loyalty * loyalty;
  return { total: Math.round(total * 10) / 10, parts: { salary, contention, minutes, loyalty } };
}

/** 接受門檻：綜合滿意度 ≥60 才簽；球星（Overall ≥85）門檻提高到 65。 */
export function acceptanceThreshold(player: Player): number {
  return player.overall >= 85 ? 65 : 60;
}

// ------------------------------------------------------------------ 市場建立

export interface NewFreeAgentInfo {
  playerId: string;
  prevTeamId: string | null;
  prevSalary?: number | null;
  isRfa?: boolean;
  qualifyingOffer?: number | null;
  /** 階段 4b：母隊已放棄 Bird 權利（到期不續／球隊選項未執行）——市場登記時
   * prevTeamId 視為 null，cap hold 歸零，母隊也不再能以 Bird 簽回；
   * 跳出球員選項者與 RFA 不放棄（母隊仍想留人）。 */
  renounced?: boolean;
}

function decisionDayFor(player: Player, rng: Rng): number {
  if (player.overall >= 85) return rng.nextInt(1, 4);
  if (player.overall >= 78) return rng.nextInt(2, 7);
  if (player.overall >= 70) return rng.nextInt(4, 12);
  return rng.nextInt(7, 25);
}

function entryFor(
  league: League,
  player: Player,
  rng: Rng,
  seasonYear: number,
  difficulty: 'normal' | 'hard',
  extra?: NewFreeAgentInfo,
): FAPlayerEntry {
  const contract = findContract(league, player.id);
  const prevSalary = extra?.prevSalary ?? (contract ? contractCurrentSalary(contract) : null);
  const asking = expectedSalary(player, seasonYear, { difficulty });
  return {
    playerId: player.id,
    prevTeamId: extra?.renounced ? null : (extra?.prevTeamId ?? player.teamId),
    prevSalary,
    askingSalary: asking,
    askingYears: expectedYears(player),
    originalAsking: asking,
    decisionDay: decisionDayFor(player, rng),
    decided: false,
    signedTeamId: null,
    retries: 0,
    isRfa: extra?.isRfa ?? false,
  };
}

/**
 * 建立自由球員市場狀態：池內自由球員＋新到期／被裁的球員（extra）。
 * 已有狀態時不覆寫（重複呼叫回傳既有狀態）。
 */
export function createFreeAgencyState(
  league: League,
  opts: {
    rng: Rng;
    difficulty?: 'normal' | 'hard';
    startDate?: string;
    days?: number;
    extraFreeAgents?: NewFreeAgentInfo[];
  },
): FreeAgencyState {
  const existing = states.get(league);
  if (existing) {
    // 跨季重建：同一條聯盟連跑多季時，舊季的市場狀態（舊 seasonYear、舊球員池、
    // 已關閉的 dayIndex）必須丟棄，否則下一季的自由球員市場會沿用舊季狀態
    // （階段 4 整合修正；同一季內重複呼叫仍回傳既有狀態，resume 流程不受影響）。
    if (existing.seasonYear === league.currentSeason) {
      purgeRetiredFromMarket(existing, league);
      return existing;
    }
    states.delete(league);
  }
  const seasonYear = league.currentSeason;
  const difficulty = opts.difficulty ?? 'normal';
  const state: FreeAgencyState = {
    seasonYear,
    startDate: opts.startDate ?? league.season.currentDate,
    dayIndex: 0,
    maxDays: opts.days ?? 30,
    closed: false,
    difficulty,
    players: {},
    offers: {},
    rfa: {},
  };
  const extraByPlayer = new Map((opts.extraFreeAgents ?? []).map((i) => [i.playerId, i]));
  const poolPlayers = league.players.filter(
    // 階段 6 第二波：保留簽約權者（draftRights 在手）不是真正的自由球員，
    // 不進市場（否則別隊可繞過簽約權持有者直接簽走）；由 offseason.ts
    // startOffseason 的 processHeldDraftRights 每年重新評估（簽下或到期失效）。
    (p) => p.teamId === null && p.pool === 'freeAgent' && !p.draftRights && !p.retired,
  );
  for (const p of poolPlayers) {
    // 池內球員也可能帶有 extra 資訊（前東家／前年薪／RFA），須一併帶入登記，
    // 否則 cap hold 與 QO 讀不到 prevSalary 而退回底薪估算。
    const extra = extraByPlayer.get(p.id);
    state.players[p.id] = entryFor(league, p, opts.rng, seasonYear, difficulty, extra);
    // 階段 10 bug1 根因：池內 RFA 只在下方 extra 迴圈登記 rfa 紀錄，
    // 但池內球員已在 state.players，下方迴圈直接跳過——RFA 身份遺失，
    // 出價被當一般自由球員、原球隊配對流程永遠不觸發。此處同步登記。
    if (extra?.isRfa && extra.qualifyingOffer != null) {
      state.rfa[p.id] = {
        playerId: p.id,
        originalTeamId: extra.prevTeamId ?? '',
        qualifyingOffer: extra.qualifyingOffer,
        offerSheet: null,
        matched: null,
        matchDeadlineDay: 0,
      };
    }
  }
  for (const info of opts.extraFreeAgents ?? []) {
    const p = findPlayer(league, info.playerId);
    // 退休球員不得進市場（階段 9B 修正回合：退休公告後仍出現在自由市場）。
    if (!p || p.retired || state.players[p.id]) continue;
    state.players[p.id] = entryFor(league, p, opts.rng, seasonYear, difficulty, info);
    if (info.isRfa && info.qualifyingOffer != null) {
      state.rfa[p.id] = {
        playerId: p.id,
        originalTeamId: info.prevTeamId ?? '',
        qualifyingOffer: info.qualifyingOffer,
        offerSheet: null,
        matched: null,
        matchDeadlineDay: 0,
      };
    }
  }
  states.set(league, state);
  return state;
}

/** 目前市場分段：moratorium（第 0 天）／wave1（1–6）／wave2（7–30）／inSeason（31+）；無人未簽時 closed。 */
export function freeAgencyPhase(state: FreeAgencyState): FreeAgencyPhase {
  // 階段 4 第二輪修正：提前關閉的市場（endFreeAgencyMarket）直接回傳 closed，
  // 不再依天數／未簽人數推算——天數跑滿但仍有人未簽時，市場也已結束。
  if (state.closed === true) return 'closed';
  const unsigned = Object.values(state.players).some((e) => !e.decided);
  if (!unsigned) return 'closed';
  if (state.dayIndex === 0) return 'moratorium';
  if (state.dayIndex <= 6) return 'wave1';
  if (state.dayIndex <= 30) return 'wave2';
  return 'inSeason';
}

/**
 * 提前關閉自由球員市場（階段 4 第二輪修正，供 offseason.endFreeAgencyMarket 呼叫）：
 * 關閉後 freeAgencyPhase 回傳 'closed'、advanceFreeAgencyDay 不再推進；
 * 未簽約者留在池內，不強制決定（之後由補滿流程以底薪簽下或留在市場）。
 * dayIndex 一併推到 maxDays，使「第 N 天」的顯示與天數上限一致。
 */
export function closeFreeAgencyMarket(state: FreeAgencyState): void {
  state.closed = true;
  state.dayIndex = state.maxDays;
}

/**
 * 清除市場內已退休球員的登記／報價／RFA（階段 9B 修正回合）：
 * 退休判定在市場建立前已跑，但舊存檔／跨流程殘留的登記可能仍含退休者
 * （退休公告後 7/1 仍在自由市場開價）。建市場與 guided 開市時呼叫，
 * 保證退休球員不出現在任何可簽約清單。回傳清除人數。
 */
export function purgeRetiredFromMarket(state: FreeAgencyState, league: League): number {
  let purged = 0;
  for (const playerId of Object.keys(state.players)) {
    const player = findPlayer(league, playerId);
    if (player && !player.retired) continue;
    delete state.players[playerId];
    delete state.offers[playerId];
    delete state.rfa[playerId];
    purged += 1;
  }
  return purged;
}

/** 未簽約的自由球員（依要價高到低）。 */
export function listUnsignedFreeAgents(
  state: FreeAgencyState,
  league: League,
): Array<{ player: Player; entry: FAPlayerEntry }> {
  return Object.values(state.players)
    .filter((e) => !e.decided)
    .map((e) => ({ player: findPlayer(league, e.playerId)!, entry: e }))
    .filter((r) => r.player && !r.player.retired && r.player.teamId === null)
    // 階段 4b 第三輪：按 Overall（再按要價）排序，而非只按要價——要價會隨市場
    // 下降，只按要價排序會讓降價求售的優質球員（例：OVR 79 要價降到 $8M）
    // 沉到隊尾、永遠輪不到出價；按 Overall 排序，降價的優質球員反而更搶手。
    .sort((a, b) => b.player.overall - a.player.overall || b.entry.askingSalary - a.entry.askingSalary);
}

// ------------------------------------------------------------------ cap hold

/**
 * 指定球隊對某自由球員的 Bird 權利（階段 4 第二輪修正，供 validateOffer 的
 * birdRights 傳入用；submitOffer／signPlayerFromOffer 皆經此函式）：
 * - 只有前東家（FA 登記的 prevTeamId）才可能擁有權利；其他球隊一律 'none'。
 * - 前東家已放棄權利者（renounceBirdRights 或到期放棄，登記的 prevTeamId
 *   已被清空為 null）亦為 'none'。
 * - 等級由合約欄位優先、否則以連續在隊年數推斷（與 capHoldForPlayer 同一推導；
 *   釋出時合約已刪除，故實務上以後者為準——yearsInTeam 在釋出時保留，
 *   見 offseason.releaseToFreeAgency）。
 */
export function birdRightsOnFreeAgent(
  state: FreeAgencyState,
  league: League,
  teamId: string,
  player: Player,
): BirdRights {
  const entry = state.players[player.id];
  if (!entry || entry.prevTeamId !== teamId) return 'none';
  return contractBirdRights(findContract(league, player.id) ?? null, player);
}

/**
 * 自家未簽回自由球員的 cap hold：以前一年薪 × Bird 資格係數
 * （full 150%／early 130%／nonBird 120%；無資格者 0）。
 * 前一年薪取自 FA 登記（prevSalary）或聯盟合約，皆無時退回 salary.ts 的估算。
 */
export function capHoldForPlayer(
  state: FreeAgencyState,
  league: League,
  player: Player,
): { amount: number; rights: ReturnType<typeof contractBirdRights> } {
  const entry = state.players[player.id];
  const contract = findContract(league, player.id);
  const rights = contractBirdRights(contract ?? null, player);
  const prev = entry?.prevSalary ?? (contract ? contractCurrentSalary(contract) : null);
  if (prev === null) {
    return { amount: capHoldAmount(player), rights };
  }
  const factor = rights === 'full' ? 1.5 : rights === 'early' ? 1.3 : rights === 'nonBird' ? 1.2 : 0;
  if (factor === 0) return { amount: 0, rights };
  return { amount: Math.max(Math.round(prev * factor), minimumSalaryForSeason(0, state.seasonYear)), rights };
}

/** 該隊所有未簽回自家自由球員的 cap hold 總額（簽外人時要先扣掉）。
 * 簽回自家球員時傳入 excludePlayerId：他自己的 hold 會被新合約取代，不再重複扣。 */
export function teamCapHoldsTotal(
  state: FreeAgencyState,
  league: League,
  teamId: string,
  excludePlayerId?: string,
): number {
  let total = 0;
  for (const entry of Object.values(state.players)) {
    if (entry.decided || entry.prevTeamId !== teamId) continue;
    if (excludePlayerId && entry.playerId === excludePlayerId) continue;
    const player = findPlayer(league, entry.playerId);
    if (!player) continue;
    total += capHoldForPlayer(state, league, player).amount;
  }
  return total;
}

// ------------------------------------------------------------------ 報價提示（不揭露確切數字）

export interface LeadingOfferHint {
  tier: '尚無報價' | '底薪等級' | '中產等級' | '高薪等級';
  caresAbout: string[];
  offersCount: number;
}

/**
 * 「目前領先的報價大概是什麼等級」與「他在意什麼」。
 * 只給等級（底薪／中產／高薪）與最在意的兩項偏好，絕不揭露任何報價金額。
 */
export function leadingOfferHint(
  state: FreeAgencyState,
  league: League,
  playerId: string,
): LeadingOfferHint {
  const player = findPlayer(league, playerId);
  const offers = state.offers[playerId] ?? [];
  const caresAbout = player
    ? (Object.entries(preferenceWeights(player, { difficulty: state.difficulty })) as Array<[keyof PreferenceWeights, number]>)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([k]) => PREFERENCE_LABELS[k])
    : [];
  if (!player || offers.length === 0) {
    return { tier: '尚無報價', caresAbout, offersCount: 0 };
  }
  const best = Math.max(...offers.map((o) => o.avgAnnual));
  const asking = state.players[playerId]?.askingSalary ?? best;
  let tier: LeadingOfferHint['tier'];
  if (best >= asking * 0.95) tier = '高薪等級';
  else if (best >= midLevelAmount('fullMLE', state.seasonYear) * 0.8) tier = '中產等級';
  else tier = '底薪等級';
  return { tier, caresAbout, offersCount: offers.length };
}

// ------------------------------------------------------------------ 報價提交

export interface SubmitOfferResult {
  ok: boolean;
  violations: string[];
  offer?: OfferRecord;
  isOfferSheet?: boolean;
}

function avgAnnualOf(offer: Offer): number {
  return Math.round(offer.annualSalaries.reduce((s, v) => s + v, 0) / offer.annualSalaries.length);
}

/**
 * 簽標準合約時的名單檢查（階段 4b）：
 * 只認「標準名單」超編／不足的問題（7d 已移除雙向合約，此處即全部名單檢查）。
 * 階段 5 修正回合：上限依當下階段取——例行賽 15 人、休賽期／訓練營 21 人。
 * 舊版寫死 'offseason'，例行賽簽人時只擋 >21 人（validateOffer 另有 15 人
 * 上限故實務上未漏簽，但兩處口徑不一致）。休賽期類階段與 trade.ts 的
 * OFFSEASON_PHASES 同一組（此處本地對照，避免 freeAgency→trade→waivers→
 * freeAgency 的循環 import）。
 */
/**
 * 賽季階段 → 名單口徑（與 trade.ts 的 OFFSEASON_PHASES 同一組，此處本地對照，
 * 避免 freeAgency→trade→waivers→freeAgency 的循環引用；見 standardRosterIssues）。
 * 供 validateOffer 的 phase 參數用：休賽期簽約／續約的名單上限為 21 人而非 15 人。
 * 階段 6 第二波新增：舊版 validateOffer 一律用 15 人，選秀後球隊帶著 16–17 人
 * 進休賽期，母隊續約與報價全被誤擋，明星留人率從 88% 掉到 38%。
 */
export function rosterPhaseForSeasonPhase(phase: League['season']['phase']): 'offseason' | 'regular' {
  return ['offseason', 'draft', 'freeAgency', 'summerLeague', 'preseason'].includes(phase) ? 'offseason' : 'regular';
}

function standardRosterIssues(team: Team, seasonPhase: League['season']['phase']): string[] {
  const check = checkRosterLimits(standardCountOf(team) + 1, rosterPhaseForSeasonPhase(seasonPhase));
  return check.issues.filter((issue) => issue.includes('標準名單'));
}

/**
 * 提交報價（玩家與 AI 走同一條路）：
 * 1. 球員須在市場內且未簽約；RFA 報價單走 offer sheet 分支。
 * 2. 裁員 30 天內不得簽回原球隊。
 * 3. capSpace 例外：先扣掉自家未簽自由球員的 cap hold，剩餘空間不夠即拒絕。
 * 4. validateOffer（薪資規則）＋名單上限檢查。
 * 注意：例外「使用」在簽約成交時才標記（見 signPlayerFromOffer），
 * 報價本身不消耗例外；成交時會重新驗證，故先報價、後成交的第二張
 * 中產報價會在成交時被擋（漏洞測試 3 亦覆蓋此路徑）。
 */
export function submitOffer(
  state: FreeAgencyState,
  league: League,
  offer: Offer,
): SubmitOfferResult {
  const player = findPlayer(league, offer.playerId);
  if (!player) {
    return { ok: false, violations: [`找不到球員 ${offer.playerId}`] };
  }
  const entry = state.players[offer.playerId];
  if (!entry || entry.decided) {
    return { ok: false, violations: [`${displayName(player)}不在自由球員市場內（已簽約或不在市場中）`] };
  }
  if (player.retired) {
    return { ok: false, violations: [`${displayName(player)}已退休，不能簽約`] };
  }
  if (player.teamId !== null) {
    return { ok: false, violations: [`${displayName(player)}目前仍有球隊，不能以自由球員身分簽約`] };
  }
  // 裁員簽回封鎖
  const block = waivedBlockUntil(league, offer.playerId, offer.teamId);
  if (block && league.season.currentDate <= block.blockedUntil) {
    return {
      ok: false,
      violations: [
        `${displayName(player)}在 ${block.waivedOn} 被${teamNameZh(league, offer.teamId)}裁掉，30 天內（至 ${block.blockedUntil}）不得與原球隊簽約`,
      ],
    };
  }
  const team = findTeam(league, offer.teamId);
  if (!team) {
    return { ok: false, violations: [`找不到球隊 ${offer.teamId}`] };
  }

  // RFA：別隊報價＝報價單，原球隊 2 天內決定配對與否；原球隊直接簽回走 Bird／capSpace 報價亦可，
  // 但須先撤銷 RFA 身分（以配對流程處理，見 resolveRfaMatch）。
  // 報價單未決時，原球隊不得繞過配對流程直接報價（否則球員簽回後報價單懸空、
  // 開季檢查永遠列為待決——階段 4 整合修正）；請以 resolveRfaMatch 配對該報價單。
  const rfa = state.rfa[offer.playerId];
  if (rfa?.offerSheet && rfa.matched === null && offer.teamId === rfa.originalTeamId) {
    return {
      ok: false,
      violations: [
        `${displayName(player)}已有${teamNameZh(league, rfa.offerSheet.teamId)}的報價單待決定，請先以配對流程決定是否配對（配對即以相同條件簽回），不得直接報價`,
      ],
    };
  }
  if (rfa && offer.teamId !== rfa.originalTeamId) {
    // 已有未決報價單時，第二隊的報價不得覆蓋第一隊的報價單（否則先來的
    // 報價無聲作廢、原球隊永遠看不到——階段 4 整合修正）。
    if (rfa.offerSheet && rfa.matched === null) {
      return {
        ok: false,
        violations: [
          `${displayName(player)}已有${teamNameZh(league, rfa.offerSheet.teamId)}的報價單待原球隊${teamNameZh(league, rfa.originalTeamId)}決定（截止第 ${rfa.matchDeadlineDay} 天），請等該報價單有結果後再報價`,
        ],
      };
    }
    const record: OfferRecord = { ...offer, dayIndex: state.dayIndex, date: league.season.currentDate, avgAnnual: avgAnnualOf(offer) };
    // 階段 10：RFA 報價單與一般報價同一套檢查——capSpace 須扣自家
    // cap hold、名單上限須合規。舊版 RFA 分支只做 validateOffer，
    // 可繞過 cap hold 佔位（反作弊漏洞）。
    if (offer.exception === 'capSpace') {
      const payrollInfo = teamPayroll(team, teamPlayers(league, team.id), state.seasonYear);
      const holds = teamCapHoldsTotal(state, league, team.id, offer.playerId);
      const effectiveSpace = payrollInfo.capSpace - holds;
      if (offer.annualSalaries[0] > effectiveSpace) {
        return {
          ok: false,
          violations: [
            `薪資空間不足（含 cap hold）：剩餘空間 $${effectiveSpace.toLocaleString('en-US')}（薪資帽空間 $${payrollInfo.capSpace.toLocaleString('en-US')}，自家未簽自由球員保留額 $${holds.toLocaleString('en-US')}），報價首年 $${offer.annualSalaries[0].toLocaleString('en-US')} 塞不進去；請先處理自家自由球員（簽回或放棄權利）再簽外人`,
          ],
        };
      }
    }
    const validation = validateOffer(
      { team, players: teamPlayers(league, team.id), seasonYear: state.seasonYear, birdRights: birdRightsOnFreeAgent(state, league, offer.teamId, player), phase: rosterPhaseForSeasonPhase(league.season.phase) },
      offer,
    );
    const rfaViolations = [...validation.violations, ...standardRosterIssues(team, league.season.phase)];
    if (rfaViolations.length > 0) {
      return { ok: false, violations: rfaViolations };
    }
    rfa.offerSheet = record;
    rfa.matchDeadlineDay = state.dayIndex + 2;
    (state.offers[offer.playerId] ??= []).push(record);
    return { ok: true, violations: [], offer: record, isOfferSheet: true };
  }

  // cap hold：capSpace 報價須先扣掉自家未簽自由球員的保留額（報價對象本人除外）
  if (offer.exception === 'capSpace') {
    const payrollInfo = teamPayroll(team, teamPlayers(league, team.id), state.seasonYear);
    const holds = teamCapHoldsTotal(state, league, team.id, offer.playerId);
    const effectiveSpace = payrollInfo.capSpace - holds;
    if (offer.annualSalaries[0] > effectiveSpace) {
      return {
        ok: false,
        violations: [
          `薪資空間不足（含 cap hold）：剩餘空間 $${effectiveSpace.toLocaleString('en-US')}（薪資帽空間 $${payrollInfo.capSpace.toLocaleString('en-US')}，自家未簽自由球員保留額 $${holds.toLocaleString('en-US')}），報價首年 $${offer.annualSalaries[0].toLocaleString('en-US')} 塞不進去；請先處理自家自由球員（簽回或放棄權利）再簽外人`,
        ],
      };
    }
  }

  // 階段 7：傷病特例（DPE）報價——須指定該隊未使用、未過期的特例，
  // 額度檢查交給 validateOffer（ctx.dpe）；未指定或特例不合法者直接擋下。
  let dpeCtx: { id: string; amount: number } | undefined;
  if (offer.exception === 'dpe') {
    if (!offer.dpeId) {
      return { ok: false, violations: ['用傷病特例簽約須先指定要使用哪一張特例，未指定無法驗證'] };
    }
    const dpe = findDpe(league, offer.dpeId);
    if (!dpe) {
      return { ok: false, violations: [`找不到傷病特例 ${offer.dpeId}`] };
    }
    if (dpe.teamId !== offer.teamId) {
      return { ok: false, violations: [`這張傷病特例屬於${teamNameZh(league, dpe.teamId)}，${teamNameZh(league, offer.teamId)}不能使用`] };
    }
    if (dpe.used) {
      return { ok: false, violations: [`傷病特例 ${offer.dpeId} 已經使用過了，每筆特例只能用一次`] };
    }
    if (league.season.currentDate > dpe.expiryDate) {
      return { ok: false, violations: [`傷病特例 ${offer.dpeId} 已於 ${dpe.expiryDate} 到期，不能再使用`] };
    }
    dpeCtx = { id: dpe.id, amount: dpe.amount };
  }

  // 薪資規則＋名單上限（標準名單部分，見 standardRosterIssues）
  // 階段 4 第二輪修正：Bird 例外須傳入該隊對此球員的權利等級（前東家對照），
  // 否則 validateOffer 對自由球員的 Bird 報價直接擋下（fail closed）。
  const validation = validateOffer(
    { team, players: teamPlayers(league, team.id), seasonYear: state.seasonYear, birdRights: birdRightsOnFreeAgent(state, league, offer.teamId, player), phase: rosterPhaseForSeasonPhase(league.season.phase), dpe: dpeCtx },
    offer,
  );
  const violations = [...validation.violations, ...standardRosterIssues(team, league.season.phase)];
  if (violations.length > 0) return { ok: false, violations };

  const record: OfferRecord = { ...offer, dayIndex: state.dayIndex, date: league.season.currentDate, avgAnnual: avgAnnualOf(offer) };
  (state.offers[offer.playerId] ??= []).push(record);
  return { ok: true, violations: [], offer: record };
}

// ------------------------------------------------------------------ 成交簽約

function contractTypeForException(exception: ExceptionKind): Contract['type'] {
  switch (exception) {
    case 'bird': return 'bird';
    case 'minimum': return 'minimum';
    case 'fullMLE': case 'taxpayerMLE': case 'room': return 'midLevel';
    default: return 'standard';
  }
}

export interface SignResult {
  ok: boolean;
  violations: string[];
  contract?: Contract;
}

/**
 * 依報價成交簽約（球員決定日挑中報價、RFA 配對、玩家手動確認皆走此函式）：
 * 成交時重新驗證一次 validateOffer＋cap hold＋例外重複使用，
 * 避免「先報價佔位、後成交鑽漏洞」。
 */
export function signPlayerFromOffer(
  state: FreeAgencyState,
  league: League,
  playerId: string,
  offer: Offer,
): SignResult {
  const player = findPlayer(league, playerId);
  const entry = state.players[playerId];
  if (!player || !entry || entry.decided) {
    return { ok: false, violations: ['球員不在市場內或已簽約'] };
  }
  if (player.retired) {
    return { ok: false, violations: [`${displayName(player)}已退休，不能簽約`] };
  }
  const team = findTeam(league, offer.teamId);
  if (!team) return { ok: false, violations: [`找不到球隊 ${offer.teamId}`] };

  // RFA 報價單未決時，原球隊不得繞過配對流程直接成交（見 submitOffer 的同款防護；
  // 唯一合法路徑是 resolveRfaMatch 配對——該函式先把 matched 設為 true 再呼叫本函式，
  // 故此處只擋 matched === null 的情形）。
  const rfa = state.rfa[playerId];
  if (rfa?.offerSheet && rfa.matched === null && offer.teamId === rfa.originalTeamId) {
    return { ok: false, violations: [`${displayName(player)}已有${teamNameZh(league, rfa.offerSheet.teamId)}的報價單待決定，請先以配對流程決定是否配對，不得直接成交`] };
  }

  // 成交時重驗：cap hold（capSpace 例外；成交對象本人的 hold 除外）＋validateOffer＋名單上限
  if (offer.exception === 'capSpace') {
    const payrollInfo = teamPayroll(team, teamPlayers(league, team.id), state.seasonYear);
    const holds = teamCapHoldsTotal(state, league, team.id, playerId);
    if (offer.annualSalaries[0] > payrollInfo.capSpace - holds) {
      return { ok: false, violations: ['薪資空間不足（含自家自由球員 cap hold），無法成交'] };
    }
  }
  // 階段 7：DPE 成交——特例須仍未使用、未過期（報價後、成交前被用掉
  // 或過期者在此擋下）；額度檢查交給 validateOffer（ctx.dpe）。
  let dpeCtx: { id: string; amount: number } | undefined;
  if (offer.exception === 'dpe') {
    if (!offer.dpeId) {
      return { ok: false, violations: ['用傷病特例簽約須先指定要使用哪一張特例，未指定無法驗證'] };
    }
    const dpe = findDpe(league, offer.dpeId);
    if (!dpe) {
      return { ok: false, violations: [`找不到傷病特例 ${offer.dpeId}`] };
    }
    if (dpe.teamId !== offer.teamId) {
      return { ok: false, violations: [`這張傷病特例屬於${teamNameZh(league, dpe.teamId)}，${teamNameZh(league, offer.teamId)}不能使用`] };
    }
    if (dpe.used) {
      return { ok: false, violations: [`傷病特例 ${offer.dpeId} 已經使用過了，每筆特例只能用一次`] };
    }
    if (league.season.currentDate > dpe.expiryDate) {
      return { ok: false, violations: [`傷病特例 ${offer.dpeId} 已於 ${dpe.expiryDate} 到期，不能再使用`] };
    }
    dpeCtx = { id: dpe.id, amount: dpe.amount };
  }
  const validation = validateOffer(
    { team, players: teamPlayers(league, team.id), seasonYear: state.seasonYear, birdRights: birdRightsOnFreeAgent(state, league, offer.teamId, player), phase: rosterPhaseForSeasonPhase(league.season.phase), dpe: dpeCtx },
    offer,
  );
  const violations = [...validation.violations, ...standardRosterIssues(team, league.season.phase)];
  if (violations.length > 0) return { ok: false, violations };

  const rights: ReturnType<typeof contractBirdRights> =
    offer.exception === 'bird' ? 'full'
    : offer.exception === 'earlyBird' ? 'early'
    : offer.exception === 'nonBird' ? 'nonBird'
    : contractBirdRights(findContract(league, playerId) ?? null, player);
  const contract = buildContract({
    id: `contract-${playerId}-${team.id}-${state.seasonYear}`,
    playerId,
    teamId: team.id,
    type: contractTypeForException(offer.exception),
    annualSalaries: [...offer.annualSalaries],
    playerOption: offer.playerOption ?? false,
    teamOption: offer.teamOption ?? false,
    exception: offer.exception,
    birdRights: rights,
    birdYears: player.yearsInTeam,
    signedOn: league.season.currentDate,
  });
  if (!league.contracts) league.contracts = [];
  league.contracts.push(contract);
  player.teamId = team.id;
  player.pool = undefined;
  player.yearsInTeam = offer.exception === 'bird' || offer.exception === 'earlyBird' || offer.exception === 'nonBird'
    ? player.yearsInTeam
    : 0;
  team.rosterIds.push(playerId);
  syncPlayerContractSnapshot(player, contract);
  if (offer.exception === 'fullMLE' || offer.exception === 'taxpayerMLE'
    || offer.exception === 'room' || offer.exception === 'capSpace') {
    // capSpace 一併標記（階段 10 例外順序：用過空間後不得再用中產）。
    markExceptionUsed(team, offer.exception);
  }
  // 階段 7：DPE 成交即標記用掉（每筆特例只能用一次；用掉後 validateOffer
  // 與 submitOffer 都會擋下重複使用）。
  if (offer.exception === 'dpe' && offer.dpeId) {
    useDpe(league, offer.dpeId, league.season.currentDate);
  }
  entry.decided = true;
  entry.signedTeamId = team.id;
  const avg = avgAnnualOf(offer);
  recordPersonnelMove(league, {
    type: 'signing',
    teamIds: [team.id],
    playerIds: [playerId],
    description: `${team.id} 以 ${offer.years} 年、均薪 $${avg.toLocaleString('en-US')} 簽下 ${displayName(player)}`,
  });
  return { ok: true, violations: [], contract };
}

// ------------------------------------------------------------------ 按日推進

export interface DayDecision {
  playerId: string;
  signed: boolean;
  teamId: string | null;
  // 注意：本介面刻意不回傳滿意度分數（2026-12-08 階段 4 修正回合裁決，
  // 見 phase4-design.md §14 裁決 2）：舊版 bestScore 欄位會把 AI 的確切
  // 滿意度數字交給 UI，UI 若直接顯示即洩漏。內部排名仍用 scoreOffer 的
  // 分數（見 advanceFreeAgencyDay 的區域變數 bestScore），只不對外暴露；
  // 介面一律讀 decisionReason（結構化原因，不含數字）。
  /** 人類可讀的原因（不含 AI 確切數字；與 decisionReason.text 一致）。 */
  reason: string;
  /**
   * 結構化決定原因（階段 4 修正回合）：
   * 介面應讀此欄位而非自行拼裝文案。text 只做大概描述
   * （別隊出價較高／想去爭冠隊／上場時間不夠等），
   * 絕不含滿意度分數、報價金額等 AI 確切數字。
   */
  decisionReason: DecisionReason;
}

/** 球員接受／拒絕報價的結構化原因代碼。 */
export type DecisionReasonCode =
  | 'acceptedBestOffer' // 接受綜合條件最好的報價
  | 'noOffers' // 尚無任何報價，繼續等待
  | 'belowThreshold' // 最佳報價未達接受門檻
  | 'signingFailed'; // 最佳報價成交驗證失敗

export interface DecisionReason {
  code: DecisionReasonCode;
  /** 大概原因（繁體中文，不含確切數字）。 */
  text: string;
}

const DECISION_FACTOR_TEXT: Record<
  keyof PreferenceWeights,
  { reject: string; accept: string }
> = {
  salary: { reject: '報價薪水低於他的要價', accept: '薪水最接近他的要價' },
  contention: { reject: '想去更有爭冠機會的球隊', accept: '爭冠機會最吸引他' },
  minutes: { reject: '在這裡上場時間不夠', accept: '上場時間最符合他的期待' },
  loyalty: { reject: '想換個環境試試', accept: '想留在原隊' },
};

/**
 * 由最佳報價的滿意度分項推算決定原因：
 * - 接受：權重×分項最高者為最吸引他的因素；
 * - 拒絕（未達門檻）：權重×（100−分項）最大者為最主要的落差。
 * 只回傳因素名稱對應的文案，不回傳任何分數或金額。
 */
export function describeDecisionReason(
  state: FreeAgencyState,
  league: League,
  player: Player,
  bestOffer: Offer | null,
  accepted: boolean,
): DecisionReason {
  if (!bestOffer) {
    return { code: 'noOffers', text: '尚無報價，繼續等待' };
  }
  const score = scoreOffer(state, league, player, bestOffer);
  const w = preferenceWeights(player, { difficulty: state.difficulty });
  const keys = Object.keys(w) as Array<keyof PreferenceWeights>;
  let topKey: keyof PreferenceWeights = 'salary';
  let topValue = -Infinity;
  for (const k of keys) {
    const v = accepted ? w[k] * score.parts[k] : w[k] * (100 - score.parts[k]);
    if (v > topValue) {
      topValue = v;
      topKey = k;
    }
  }
  const teamId = bestOffer.teamId;
  if (accepted) {
    return {
      code: 'acceptedBestOffer',
      text: `接受${teamNameZh(league, teamId)}的報價（${DECISION_FACTOR_TEXT[topKey].accept}）`,
    };
  }
  return { code: 'belowThreshold', text: DECISION_FACTOR_TEXT[topKey].reject };
}

export interface AdvanceDayResult {
  dayIndex: number;
  phase: FreeAgencyPhase;
  decisions: DayDecision[];
  askingDrops: Array<{ playerId: string; from: number; to: number }>;
  rfaAutoDeclined: string[];
}

/**
 * 推進自由球員市場一天：
 * - 未簽約者第 3 天起要價每天下降（第 20 天起加速），向「最佳報價與底線取高者」靠攏。
 * - 決定日到的球員：取綜合滿意度最高的報價，達門檻即成交；未達門檻則留市，
 *   2 天後再決定一次（門檻每次重試降 5 分，最低 50 分）。
 * - RFA 報價單逾期未決：原球隊視為放棄配對，球員與報價球隊成交。
 * - 每次決定皆回傳結構化原因（DayDecision.decisionReason），只描述大概原因，
 *   不含滿意度分數等 AI 確切數字。
 */
export function advanceFreeAgencyDay(
  state: FreeAgencyState,
  league: League,
  _rng: Rng,
  opts: { signingAllowed?: boolean } = {},
): AdvanceDayResult {
  // 階段 9B moratorium：signingAllowed=false 時只推進日期，
  // 不做任何簽約決定（球員決定日順延、RFA 報價單不逾期成交），
  // 要價亦不下降（談判期球員未被市場冷落，下降時鐘自開簽日起算）。
  const signingAllowed = opts.signingAllowed !== false;
  // 階段 4 第二輪修正：已關閉的市場不再推進（結束市場後按「推進一天」
  // 不應讓已關閉的市場復活、球員繼續決定）。
  if (state.closed === true) {
    return { dayIndex: state.dayIndex, phase: 'closed', decisions: [], askingDrops: [], rfaAutoDeclined: [] };
  }
  state.dayIndex += 1;
  const decisions: DayDecision[] = [];
  const askingDrops: AdvanceDayResult['askingDrops'] = [];
  const rfaAutoDeclined: string[] = [];

  // 要價下降（階段 4b 重寫）：
  // - 舊版只有「零報價者」才降：收到中產報價的球星要價永遠卡死，
  //   報價滿意度永遠低於門檻，最後只能領底薪。現改為：未簽約者第 3 天起
  //   每天下降，要價向「最佳報價與底線取高者」靠攏（有報價者亦降）。
  // - 底線＝原要價 × BALANCE.salary.askingFloorPct（預設 60%，不低於底薪）：
  //   球員不會降到明顯低於自己價值的程度；真的沒人要的，市場結束後才由
  //   補滿流程以底薪簽下。
  // - 市場尾段（第 askingLateMarketDay 天起）下降加速，確保市場結束前找到球隊。
  for (const entry of Object.values(state.players)) {
    if (entry.decided) continue;
    // moratorium 期間要價照常下降（市場冷卻不因不能正式簽約而停滯；
    // 與原 offseason 路徑同一經濟行為，避免 guided 價格系統性偏高）。
    if (state.dayIndex < 3) continue;
    const offers = state.offers[entry.playerId] ?? [];
    const bestAvg = offers.length > 0 ? Math.max(...offers.map((o) => o.avgAnnual)) : 0;
    const floor = Math.max(minimumSalaryForSeason(0, state.seasonYear), Math.round(entry.originalAsking * BALANCE.salary.askingFloorPct));
    const target = bestAvg > 0 ? Math.max(bestAvg, floor) : floor;
    if (entry.askingSalary <= target) continue;
    const rate = state.dayIndex >= BALANCE.salary.askingLateMarketDay
      ? BALANCE.salary.askingLateDropPerDay
      : BALANCE.salary.askingDropPerDay;
    const next = Math.max(target, Math.round(entry.askingSalary * (1 - rate)));
    if (next < entry.askingSalary) {
      askingDrops.push({ playerId: entry.playerId, from: entry.askingSalary, to: next });
      entry.askingSalary = next;
    }
  }

  if (!signingAllowed) {
    return {
      dayIndex: state.dayIndex,
      phase: freeAgencyPhase(state),
      decisions: [],
      askingDrops,
      rfaAutoDeclined: [],
    };
  }
  // AI 原球隊配對決定（階段 9B 修正回合）：舊版 AI 球隊從不決定配對，
  // 報價單一律逾期視為放棄——配對在 20 季內恆為 0 次。新版 AI 依合理價
  // 規則決定（均薪 ≤ 期望薪資 ×110% 配對留人，否則放走；與自動流程
  // 代玩家配對同一條線），配對成交失敗（名單／空間）改放走。
  // 玩家球隊的報價單不在此處理，等玩家決定（逾期規則見下）。
  for (const rfa of Object.values(state.rfa)) {
    if (!rfa.offerSheet || rfa.matched !== null) continue;
    if (rfa.originalTeamId === league.userTeamId) continue;
    const player = findPlayer(league, rfa.playerId);
    if (!player || player.retired) continue;
    const wantMatch = rfa.offerSheet.avgAnnual
      <= Math.round(expectedSalary(player, state.seasonYear) * 1.1);
    const decided = resolveRfaMatch(state, league, rfa.playerId, wantMatch);
    if (!decided.ok && wantMatch) {
      resolveRfaMatch(state, league, rfa.playerId, false);
    }
  }
  // RFA 逾期未決 → 視為放棄配對
  for (const rfa of Object.values(state.rfa)) {
    if (rfa.offerSheet && rfa.matched === null && state.dayIndex > rfa.matchDeadlineDay) {
      rfa.matched = false;
      rfaAutoDeclined.push(rfa.playerId);
      const sheet = rfa.offerSheet;
      signPlayerFromOffer(state, league, rfa.playerId, sheet);
    }
  }

  // 決定日到的球員
  const due = Object.values(state.players)
    .filter((e) => !e.decided && e.decisionDay <= state.dayIndex)
    .sort((a, b) => b.askingSalary - a.askingSalary);
  for (const entry of due) {
    const player = findPlayer(league, entry.playerId);
    if (!player) continue;
    const offers = [...(state.offers[entry.playerId] ?? [])];
    // RFA 有報價單者等配對決定，不在此自行決定
    if (state.rfa[entry.playerId]?.offerSheet && state.rfa[entry.playerId]?.matched === null) {
      continue;
    }
    if (offers.length === 0) {
      entry.retries += 1;
      // 階段 4b 第三輪：重試間隔 4 天 → 2 天。舊版球員每 4 天才有一次決定機會，
      // 要價每天降、門檻每重試降 5 分，6 次重試就把決定日推到第 31 天、超出
      // 30 天市場——滿意度剛跨過門檻時市場已結束（追蹤：OVR 75–79 未簽者
      // 決定日皆為 31、重試 6–7 次）。重試日亦不得超過市場總天數（maxDays），
      // 確保球員在市場最後一天仍有一次決定機會。
      entry.decisionDay = Math.min(state.dayIndex + 2, state.maxDays);
      decisions.push({ playerId: entry.playerId, signed: false, teamId: null, reason: '尚無報價，繼續等待', decisionReason: { code: 'noOffers', text: '尚無報價，繼續等待' } });
      continue;
    }
    let best: Offer | null = null;
    let bestScore = -1;
    for (const offer of offers) {
      const score = scoreOffer(state, league, player, offer).total;
      if (score > bestScore) {
        bestScore = score;
        best = offer;
      }
    }
    const threshold = Math.max(50, acceptanceThreshold(player) - entry.retries * 5);
    if (best && bestScore >= threshold) {
      // 階段 4b 第三輪：舊版最佳報價成交失敗時只試一張次佳報價，失敗就重試——
      // 市場上各隊報價多半在決定日前已被別人佔用，只試一張幾乎等於放棄。
      // 現改為依滿意度逐一試所有達標報價，試到成交為止。
      const ranked = offers
        .map((o) => ({ offer: o, score: scoreOffer(state, league, player, o).total }))
        .filter((x) => x.score >= threshold)
        .sort((a, b) => b.score - a.score);
      let signedOne: { offer: Offer; score: number } | null = null;
      for (const cand of ranked) {
        const s = signPlayerFromOffer(state, league, entry.playerId, cand.offer);
        if (s.ok) { signedOne = cand; break; }
      }
      if (signedOne) {
        const reason = describeDecisionReason(state, league, player, signedOne.offer, true);
        // 有多張報價且勝出者的均薪明顯高於次佳者時，補一句「別隊出價不如這份」
        // （只比較高低、不揭露金額）。
        const others = ranked.filter((x) => x.offer !== signedOne.offer);
        const bestAvg = avgAnnualOf(signedOne.offer);
        const nextAvg = others.length > 0 ? Math.max(...others.map((x) => avgAnnualOf(x.offer))) : 0;
        const finalReason: DecisionReason =
          others.length > 0 && bestAvg > nextAvg
            ? { code: reason.code, text: `${reason.text}，其他球隊的報價不如這份` }
            : reason;
        decisions.push({
          playerId: entry.playerId,
          signed: true,
          teamId: signedOne.offer.teamId,
          reason: finalReason.text,
          decisionReason: finalReason,
        });
      } else {
        entry.retries += 1;
        entry.decisionDay = Math.min(state.dayIndex + 2, state.maxDays);
        const reason: DecisionReason = { code: 'signingFailed', text: '報價成交失敗，繼續等待' };
        decisions.push({ playerId: entry.playerId, signed: false, teamId: null, reason: reason.text, decisionReason: reason });
      }
    } else {
      entry.retries += 1;
      entry.decisionDay = Math.min(state.dayIndex + 2, state.maxDays);
      const reason = describeDecisionReason(state, league, player, best, false);
      decisions.push({ playerId: entry.playerId, signed: false, teamId: null, reason: `最佳報價未達他的期待：${reason.text}`, decisionReason: reason });
    }
  }

  return {
    dayIndex: state.dayIndex,
    phase: freeAgencyPhase(state),
    decisions,
    askingDrops,
    rfaAutoDeclined,
  };
}

// ------------------------------------------------------------------ RFA／資格報價

export interface QualifyingOfferResult {
  ok: boolean;
  violations: string[];
  qualifyingOffer?: number;
}

/**
 * 發出資格報價（QO）：金額 ＝ 前一年薪 ×125%（不低於底薪）。
 * 球員成為 RFA：別隊可開報價單，原球隊有權配對。
 */
export function issueQualifyingOffer(
  state: FreeAgencyState,
  league: League,
  playerId: string,
): QualifyingOfferResult {
  const player = findPlayer(league, playerId);
  const entry = state.players[playerId];
  if (!player || !entry) {
    return { ok: false, violations: [`找不到市場內的球員 ${playerId}`] };
  }
  if (entry.decided) {
    return { ok: false, violations: [`${displayName(player)}已簽約，不能發資格報價`] };
  }
  const yos = yearsOfService(player, state.seasonYear);
  const qo = Math.max(
    minimumSalaryForSeason(yos, state.seasonYear),
    entry.prevSalary !== null ? Math.round(entry.prevSalary * 1.25) : minimumSalaryForSeason(yos, state.seasonYear),
  );
  entry.isRfa = true;
  state.rfa[playerId] = {
    playerId,
    originalTeamId: entry.prevTeamId ?? '',
    qualifyingOffer: qo,
    offerSheet: null,
    matched: null,
    matchDeadlineDay: 0,
  };
  return { ok: true, violations: [], qualifyingOffer: qo };
}

/** 待原球隊決定的 RFA 報價單（配對與否）；球員已簽約者不列入
 * （報價單已失效，見 signPlayerFromOffer 的防護）。 */
export function pendingRfaMatches(
  state: FreeAgencyState,
): RfaEntry[] {
  return Object.values(state.rfa).filter(
    (r) => r.offerSheet !== null && r.matched === null && !state.players[r.playerId]?.decided,
  );
}

export interface RfaMatchResult {
  ok: boolean;
  violations: string[];
  matched?: boolean;
  contract?: Contract;
}

/**
 * 原球隊決定是否配對 RFA 報價單：
 * - 配對：以報價單相同條件與原球隊簽約（成交時重新驗證薪資規則）。
 * - 不配對：球員與報價球隊成交。
 */
export function resolveRfaMatch(
  state: FreeAgencyState,
  league: League,
  playerId: string,
  match: boolean,
): RfaMatchResult {
  const rfa = state.rfa[playerId];
  if (!rfa || !rfa.offerSheet) {
    return { ok: false, violations: ['此球員沒有待決定的報價單'] };
  }
  if (rfa.matched !== null) {
    return { ok: false, violations: ['此報價單已決定過配對與否'] };
  }
  const sheet = rfa.offerSheet;
  if (match) {
    // 配對以原球隊自己的例外成交（Bird／Early Bird／Non-Bird 依權利；無權利走 capSpace），
    // 而非照抄報價球隊的例外——報價單的 exception 反映的是對方球隊的狀況
    // （例：對方以 capSpace 報價，原球隊超帽時照抄會被 cap hold 檢查擋下；
    // 真實 CBA 配對走原球隊的 Bird 權利。階段 4 整合修正）。
    const contract = findContract(league, playerId);
    const player = findPlayer(league, playerId);
    if (!player) return { ok: false, violations: [`找不到球員 ${playerId}`] };
    const rights = contractBirdRights(contract ?? null, player);
    const matchException: ExceptionKind =
      rights !== 'none'
        ? rights === 'full' ? 'bird' : rights === 'early' ? 'earlyBird' : 'nonBird'
        : 'capSpace';
    const offer: Offer = { ...sheet, teamId: rfa.originalTeamId, exception: matchException };
    // 先標記已配對，再成交：signPlayerFromOffer 會擋「報價單未決時原球隊直接成交」，
    // 配對路徑必須先翻轉此標記；成交失敗時翻回 null。
    rfa.matched = true;
    const signed = signPlayerFromOffer(state, league, playerId, offer);
    if (!signed.ok) {
      rfa.matched = null;
      return { ok: false, violations: signed.violations };
    }
    return { ok: true, violations: [], matched: true, contract: signed.contract };
  }
  rfa.matched = false;
  const signed = signPlayerFromOffer(state, league, playerId, sheet);
  if (!signed.ok) return { ok: false, violations: signed.violations };
  return { ok: true, violations: [], matched: false, contract: signed.contract };
}

/** 放棄自家自由球員的 Bird 權利（cap hold 歸零；呼叫端通常在簽外人前使用）。 */
export function renounceBirdRights(
  state: FreeAgencyState,
  league: League,
  playerId: string,
): { ok: boolean; freedHold: number } {
  const entry = state.players[playerId];
  const player = findPlayer(league, playerId);
  if (!entry || !player) return { ok: false, freedHold: 0 };
  const freedHold = capHoldForPlayer(state, league, player).amount;
  entry.prevTeamId = null;
  return { ok: true, freedHold };
}

// ------------------------------------------------------------------ 補位自由球員生成（無選秀時的替代來源）

const GEN_FIRST_NAMES = [
  'Jaylen', 'Marcus', 'Darius', 'Chris', 'Andre', 'Devon', 'Malik', 'Terrence',
  'Jordan', 'Kevin', 'Anthony', 'Isaiah', 'Brandon', 'Caleb', 'Derek', 'Elijah',
  'Jalen', 'Tyrese', 'Desmond', 'Austin', 'Cole', 'Jaden', 'Quentin', 'Tariq',
  'Malachi', 'Dante', 'Rashad', 'Keon', 'Marquis', 'DeAndre', 'Xavier', 'Noah',
];
const GEN_LAST_NAMES = [
  'Johnson', 'Williams', 'Brown', 'Davis', 'Miller', 'Wilson', 'Moore', 'Taylor',
  'Anderson', 'Thomas', 'Jackson', 'White', 'Harris', 'Martin', 'Thompson', 'Garcia',
  'Robinson', 'Clark', 'Lewis', 'Walker', 'Hall', 'Allen', 'Young', 'King',
  'Wright', 'Scott', 'Green', 'Adams', 'Baker', 'Nelson', 'Carter', 'Mitchell',
];
/**
 * 生成球員姓名的中文音譯（階段 4 第二輪修正）：
 * 真實球員的 nameZh 是「名·姓」繁體音譯（例：Jalen Johnson → 傑倫·強森，
 * Jr. 冠「小」，例：小麥可·波特）；舊版生成球員把 nameZh 直接設成英文名，
 * 顯示名（displayName 走 nameZh 優先）因而全是英文，與真實球員不一致。
 * 現按同一格式音譯：名單內已有真實球員用例者沿用該譯名（見上列），
 * 其餘採台灣常用音譯（Devon 戴文、Derek 德瑞克、Cole 柯爾、Tariq 塔里克、
 * Dante 但丁、Rashad 拉沙德、Marquis 馬奎斯、Xavier 澤維爾、Moore 摩爾、
 * Taylor 泰勒、Garcia 賈西亞、Lewis 路易斯、King 金恩、Wright 萊特、
 * Scott 史考特、Baker 貝克）；「生成」標籤仍以 generated: true 與
 * dataNotes 標示，不受姓名影響。
 */
const GEN_FIRST_NAMES_ZH: Record<string, string> = {
  Jaylen: '傑倫', Marcus: '馬可仕', Darius: '達瑞斯', Chris: '克里斯', Andre: '安德烈',
  Devon: '戴文', Malik: '馬利克', Terrence: '泰倫斯', Jordan: '喬丹', Kevin: '凱文',
  Anthony: '安東尼', Isaiah: '以賽亞', Brandon: '布蘭登', Caleb: '凱勒布', Derek: '德瑞克',
  Elijah: '以利亞', Jalen: '傑倫', Tyrese: '泰瑞斯', Desmond: '德斯蒙德', Austin: '奧斯汀',
  Cole: '柯爾', Jaden: '傑登', Quentin: '昆汀', Tariq: '塔里克', Malachi: '馬拉基',
  Dante: '但丁', Rashad: '拉沙德', Keon: '基昂', Marquis: '馬奎斯', DeAndre: '迪安德瑞',
  Xavier: '澤維爾', Noah: '諾亞',
};
const GEN_LAST_NAMES_ZH: Record<string, string> = {
  Johnson: '強森', Williams: '威廉斯', Brown: '布朗', Davis: '戴維斯', Miller: '米勒',
  Wilson: '威爾森', Moore: '摩爾', Taylor: '泰勒', Anderson: '安德森', Thomas: '湯瑪斯',
  Jackson: '傑克森', White: '懷特', Harris: '哈里斯', Martin: '馬丁', Thompson: '湯普森',
  Garcia: '賈西亞', Robinson: '羅賓森', Clark: '克拉克', Lewis: '路易斯', Walker: '沃克',
  Hall: '霍爾', Allen: '艾倫', Young: '楊', King: '金恩', Wright: '萊特',
  Scott: '史考特', Green: '格林', Adams: '亞當斯', Baker: '貝克', Nelson: '尼爾森',
  Carter: '卡特', Mitchell: '米契爾',
};
const GEN_POSITIONS: Player['position'][] = ['PG', 'SG', 'SF', 'PF', 'C'];
/** 依位置的身高／體重範圍（避免 213 公分的控衛這種不寫實組合）。 */
const GEN_PHYSIQUE: Record<Player['position'], { height: [number, number]; weight: [number, number] }> = {
  PG: { height: [183, 196], weight: [79, 95] },
  SG: { height: [193, 201], weight: [88, 102] },
  SF: { height: [198, 208], weight: [95, 110] },
  PF: { height: [203, 211], weight: [102, 118] },
  C: { height: [208, 218], weight: [108, 125] },
};

const RATING_KEYS = [
  'closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk',
  'postControl', 'hands', 'ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision',
  'passingIQ', 'interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ',
  'lateralQuickness', 'offensiveRebound', 'defensiveRebound', 'speed', 'acceleration',
  'strength', 'vertical', 'stamina', 'hustle', 'durability', 'offensiveConsistency',
  'defensiveConsistency', 'intangibles',
] as const;

/**
 * 生成補位自由球員（階段 6 選秀開放前，每年休賽期讓各隊補得滿名單用）：
 * 數量預設約一屆選秀（BALANCE.salary.replacementFreeAgentsPerSeason＝60 人）。
 * 能力與年齡有分布——大部分偏低、少數年輕有潛力：
 * - 60%：Overall 55–64、年齡 20–27（輪替邊緣／板凳末端）；
 * - 25%：Overall 65–71、年齡 20–25（可用輪替）；
 * - 10%：Overall 72–76、年齡 20–23、潛力 ＋5–12（年輕即戰力）；
 * - 5%：Overall 73–78、年齡 19–22、潛力 ＋8–15（少數高潛力新秀，階段 6 的暫代品）。
 * 舊版 12 人、Overall 均勻 55–72，三年就把聯盟年輕人耗盡、且沒有高潛力者。
 * 名字與真實球員同一顯示方式（英文名＋中文名欄位皆有，displayName 走同一條路；
 * 中文名按「名·姓」音譯，Jr. 冠「小」，見 GEN_*_NAMES_ZH），
 * 並以 `generated: true`（正式欄位，見 types.ts）與 dataNotes「生成」標示。
 * 可設種子（經傳入的 Rng），同一種子產出同一批球員；同批內姓名不重複。
 */
export function generateReplacementFreeAgents(
  league: League,
  rng: Rng,
  opts: { count?: number; seasonYear?: number } = {},
): Player[] {
  const count = opts.count ?? BALANCE.salary.replacementFreeAgentsPerSeason;
  const seasonYear = opts.seasonYear ?? league.currentSeason;
  const out: Player[] = [];
  const usedIds = new Set(league.players.map((p) => p.id));
  const usedNames = new Set(league.players.map((p) => p.name));
  for (let i = 0; i < count; i++) {
    const roll = rng.next();
    let overall: number;
    let age: number;
    let potentialBonus: number;
    if (roll < 0.6) {
      overall = rng.nextInt(55, 64);
      age = rng.nextInt(20, 27);
      potentialBonus = rng.nextInt(0, 6);
    } else if (roll < 0.85) {
      overall = rng.nextInt(65, 71);
      age = rng.nextInt(20, 25);
      potentialBonus = rng.nextInt(2, 8);
    } else if (roll < 0.95) {
      overall = rng.nextInt(72, 76);
      age = rng.nextInt(20, 23);
      potentialBonus = rng.nextInt(5, 12);
    } else {
      overall = rng.nextInt(73, 78);
      age = rng.nextInt(19, 22);
      potentialBonus = rng.nextInt(8, 15);
    }
    const id = `gen-fa-${seasonYear}-${i + 1}`;
    if (usedIds.has(id)) continue;
    usedIds.add(id);
    // 姓名同批內不重複（組合有限時重抽，最多 200 次，之後加後綴避免死迴圈）。
    // 中文名與真實球員同一格式（名·姓音譯；Jr. 冠「小」，見 GEN_*_NAMES_ZH）。
    let name = '';
    let nameZh = '';
    for (let attempt = 0; attempt < 200; attempt++) {
      const first = rng.pick(GEN_FIRST_NAMES);
      const last = rng.pick(GEN_LAST_NAMES);
      const candidate = `${first} ${last}`;
      if (!usedNames.has(candidate)) {
        name = candidate;
        nameZh = `${GEN_FIRST_NAMES_ZH[first] ?? first}·${GEN_LAST_NAMES_ZH[last] ?? last}`;
        break;
      }
    }
    if (!name) {
      const first = rng.pick(GEN_FIRST_NAMES);
      const last = rng.pick(GEN_LAST_NAMES);
      name = `${first} ${last} Jr.`;
      nameZh = `小${GEN_FIRST_NAMES_ZH[first] ?? first}·${GEN_LAST_NAMES_ZH[last] ?? last}`;
    }
    usedNames.add(name);
    const position = GEN_POSITIONS[i % GEN_POSITIONS.length] as Player['position'];
    const physique = GEN_PHYSIQUE[position];
    const ratings = Object.fromEntries(
      RATING_KEYS.map((k) => [k, Math.max(25, Math.min(99, overall + rng.nextInt(-8, 8)))]),
    ) as Player['ratings'];
    // 階段 7 收尾（2026-12-09）：耐久不跟著 Overall 走——55–64 分球員的
    // durability 會被抽到 55 左右（新鮮生成均值 63.9，低於真實名單 68.2），
    // 是晚季傷病率偏高的推手之一；下限見 BALANCE.injury.generatedDurabilityFloor，
    // durability 不計入 Overall，不影響能力校準。
    ratings.durability = Math.max(ratings.durability, BALANCE.injury.generatedDurabilityFloor);
    const player = {
      id,
      teamId: null,
      name,
      nameZh,
      position,
      secondaryPositions: [],
      jersey: null,
      age,
      heightCm: rng.nextInt(physique.height[0], physique.height[1]),
      weightKg: rng.nextInt(physique.weight[0], physique.weight[1]),
      wingspanCm: null,
      hand: 'R',
      nationality: 'USA',
      draftYear: null,
      draftPick: null,
      yearsInTeam: 0,
      ratings,
      overall,
      potential: Math.min(99, overall + potentialBonus),
      badges: [],
      health: 'healthy',
      fatigue: 0,
      morale: 80,
      satisfaction: 80,
      injury: null,
      coachRelationship: 0,
      trainingFocus: null,
      targetMinutes: 12,
      isUntouchable: false,
      dataSource: 'estimated',
      dataNotes: '生成球員（階段 4 補位自由球員，階段 6 選秀開放前的替代來源）',
      generated: true,
      pool: 'freeAgent',
      gleagueTeam: null,
      nbaRights: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as unknown as Player;
    league.players.push(player);
    out.push(player);
  }
  return out;
}

// ------------------------------------------------------------------ 工具（供 waivers／offseason 共用）

/** 供裁員／買斷／休賽期放棄後把球員送進市場（市場已建立時登記，否則下次建市場時由 pool 掃入）。
 * renounced=true 時以前東家已放棄 Bird 權利論處（登記的 prevTeamId 為 null，
 * 不佔前東家 cap hold）：裁員／讓渡期滿者適用——合約終止後 Bird 權利消滅，
 * 前東家只剩死錢，不再有保留額（2026-12-08 階段 4 修正回合裁決，見
 * phase4-design.md §14 裁決 3）。到期合約的放棄走 offseason 的 renounced
 * 標記，不經此參數。 */
export function addFreeAgentToMarket(
  state: FreeAgencyState | undefined,
  league: League,
  playerId: string,
  prevTeamId: string | null,
  rng: Rng,
  prevSalary: number | null = null,
  renounced = false,
): void {
  if (!state) return;
  const player = findPlayer(league, playerId);
  if (!player) return;
  // 階段 6 第二波：保留簽約權者不進市場（見 createFreeAgencyState 的排除）。
  if (player.draftRights) return;
  // 退休球員不進市場（階段 9B 修正回合）。
  if (player.retired) return;
  const existing = state.players[playerId];
  if (existing) {
    // 市場建立時 pool 掃入的登記可能缺前東家／前年薪
    // （球員在建市場前已先釋出，teamId／合約皆已清空），有正確資訊時補上，
    // 否則 cap hold 與 QO 讀不到 prevSalary 而退回底薪估算。
    if (existing.prevTeamId == null && prevTeamId != null) existing.prevTeamId = prevTeamId;
    if (existing.prevSalary == null && prevSalary != null) existing.prevSalary = prevSalary;
    // 已放棄 Bird 權利者（例：裁員後才建市場、登記已先由 pool 掃入）須清掉
    // 殘留的前東家，否則 teamCapHoldsTotal 繼續扣著這名球員的 hold。
    if (renounced) existing.prevTeamId = null;
    return;
  }
  state.players[playerId] = entryFor(league, player, rng, state.seasonYear, state.difficulty, {
    playerId,
    prevTeamId,
    prevSalary,
    renounced,
  });
}

/** 供 offseason.ts 讀取：球隊死錢清單（轉 export，避免重複 import personnelUtil）。 */
export function teamDeadMoneyEntries(team: Team): DeadMoneyEntry[] {
  return teamDeadMoneyList(team);
}

/** 供測試／UI：某隊已用例外。 */
export function exceptionsUsedBy(team: Team): Partial<Record<ExceptionKind, boolean>> {
  return teamExceptionsUsed(team);
}

/** 供測試：重設模組狀態（測試間隔離用）。 */
/** 階段 9B：市場狀態序列化（guided 同步進 League 存檔，讀檔不重抽）。 */
export function exportFreeAgencyState(league: League): SerializedFreeAgencyState | null {
  const s = states.get(league);
  return s ? (structuredClone(s) as unknown as SerializedFreeAgencyState) : null;
}

/** 階段 9B：由存檔還原市場狀態（覆寫 WeakMap）。 */
export function restoreFreeAgencyState(league: League, data: SerializedFreeAgencyState | null): void {
  if (!data) { states.delete(league); return; }
  states.set(league, structuredClone(data) as unknown as FreeAgencyState);
}

export function __clearFreeAgencyStateForTests(league: League): void {
  states.delete(league);
}
