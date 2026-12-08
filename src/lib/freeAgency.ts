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
 * - 沒人要的球員：第 3 天起每天要價 −3%，下限為底薪或原要價 50% 取高者。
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
import type { Contract, League, Player, Team } from '../types.ts';
import type { Rng } from './rng.ts';
import {
  capHoldAmount,
  checkRosterLimits,
  maxSalary,
  midLevelAmount,
  minimumSalary,
  salaryCapForSeason,
  teamPayroll,
  validateOffer,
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
  markExceptionUsed,
  recordPersonnelMove,
  standardCountOf,
  syncPlayerContractSnapshot,
  teamDeadMoneyList,
  teamExceptionsUsed,
  teamPlayers,
  waivedBlockUntil,
  yearsOfService,
  type DeadMoneyEntry,
} from './personnelUtil.ts';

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
  difficulty: 'normal' | 'hard';
  players: Record<string, FAPlayerEntry>;
  offers: Record<string, OfferRecord[]>;
  rfa: Record<string, RfaEntry>;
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

/** Overall 分層基礎年薪（2026-27 概數，見 phase4-design.md §3）。 */
function baseSalaryByOverall(overall: number): number {
  if (overall >= 93) return 48_000_000;
  if (overall >= 90) return 40_000_000;
  if (overall >= 87) return 32_000_000;
  if (overall >= 84) return 25_000_000;
  if (overall >= 81) return 19_000_000;
  if (overall >= 78) return 14_000_000;
  if (overall >= 75) return 10_000_000;
  if (overall >= 72) return 7_000_000;
  if (overall >= 69) return 4_500_000;
  if (overall >= 66) return 3_000_000;
  if (overall >= 63) return 2_200_000;
  if (overall >= 60) return 1_800_000;
  return minimumSalary(0);
}

function ageFactor(age: number): number {
  if (age <= 24) return 1.1;
  if (age <= 27) return 1.05;
  if (age <= 30) return 1.0;
  if (age <= 32) return 0.9;
  if (age <= 34) return 0.78;
  return 0.65;
}

/**
 * 期望年薪：Overall 分層 × 年齡係數，夾在 [底薪，頂薪] 之間；
 * 最高難度（hard）要價 ×1.15。
 */
export function expectedSalary(
  player: Player,
  seasonYear: number,
  opts: { difficulty?: 'normal' | 'hard' } = {},
): number {
  const cap = salaryCapForSeason(seasonYear);
  const yos = yearsOfService(player, seasonYear);
  const raw = baseSalaryByOverall(player.overall) * ageFactor(player.age);
  const hard = opts.difficulty === 'hard' ? 1.15 : 1;
  return Math.round(
    Math.max(minimumSalary(yos), Math.min(maxSalary(yos, cap), raw * hard)),
  );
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
 * 無勝場資料時以輪替前 8 人平均 Overall 推算。 */
export function teamContentionScore(league: League, team: Team): number {
  const played = team.wins + team.losses;
  if (played >= 20) return Math.round((team.wins / played) * 100);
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
  const salary = Math.min(100, Math.max(0, (avgAnnual / asking) * 100));
  const contention = team ? teamContentionScore(league, team) : 40;
  let minutes = 35;
  if (team) {
    const projected = projectedMinutes(league, team, player);
    minutes = Math.min(100, Math.max(0, 100 - Math.abs(player.targetMinutes - projected) * 2));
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
    prevTeamId: extra?.prevTeamId ?? player.teamId,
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
    extraFreeAgents?: NewFreeAgentInfo[];
  },
): FreeAgencyState {
  const existing = states.get(league);
  if (existing) {
    // 跨季重建：同一條聯盟連跑多季時，舊季的市場狀態（舊 seasonYear、舊球員池、
    // 已關閉的 dayIndex）必須丟棄，否則下一季的自由球員市場會沿用舊季狀態
    // （階段 4 整合修正；同一季內重複呼叫仍回傳既有狀態，resume 流程不受影響）。
    if (existing.seasonYear === league.currentSeason) return existing;
    states.delete(league);
  }
  const seasonYear = league.currentSeason;
  const difficulty = opts.difficulty ?? 'normal';
  const state: FreeAgencyState = {
    seasonYear,
    startDate: opts.startDate ?? league.season.currentDate,
    dayIndex: 0,
    difficulty,
    players: {},
    offers: {},
    rfa: {},
  };
  const extraByPlayer = new Map((opts.extraFreeAgents ?? []).map((i) => [i.playerId, i]));
  const poolPlayers = league.players.filter(
    (p) => p.teamId === null && p.pool === 'freeAgent',
  );
  for (const p of poolPlayers) {
    // 池內球員也可能帶有 extra 資訊（前東家／前年薪／RFA），須一併帶入登記，
    // 否則 cap hold 與 QO 讀不到 prevSalary 而退回底薪估算。
    state.players[p.id] = entryFor(league, p, opts.rng, seasonYear, difficulty, extraByPlayer.get(p.id));
  }
  for (const info of opts.extraFreeAgents ?? []) {
    const p = findPlayer(league, info.playerId);
    if (!p || state.players[p.id]) continue;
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
  const unsigned = Object.values(state.players).some((e) => !e.decided);
  if (!unsigned) return 'closed';
  if (state.dayIndex === 0) return 'moratorium';
  if (state.dayIndex <= 6) return 'wave1';
  if (state.dayIndex <= 30) return 'wave2';
  return 'inSeason';
}

/** 未簽約的自由球員（依要價高到低）。 */
export function listUnsignedFreeAgents(
  state: FreeAgencyState,
  league: League,
): Array<{ player: Player; entry: FAPlayerEntry }> {
  return Object.values(state.players)
    .filter((e) => !e.decided)
    .map((e) => ({ player: findPlayer(league, e.playerId)!, entry: e }))
    .filter((r) => r.player)
    .sort((a, b) => b.entry.askingSalary - a.entry.askingSalary);
}

// ------------------------------------------------------------------ cap hold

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
  return { amount: Math.max(Math.round(prev * factor), minimumSalary(0)), rights };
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
  if (player.teamId !== null) {
    return { ok: false, violations: [`${displayName(player)}目前仍有球隊，不能以自由球員身分簽約`] };
  }
  // 裁員簽回封鎖
  const block = waivedBlockUntil(league, offer.playerId, offer.teamId);
  if (block && league.season.currentDate <= block.blockedUntil) {
    return {
      ok: false,
      violations: [
        `${displayName(player)}在 ${block.waivedOn} 被 ${offer.teamId} 裁掉，30 天內（至 ${block.blockedUntil}）不得與原球隊簽約`,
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
        `${displayName(player)}已有 ${rfa.offerSheet.teamId} 的報價單待決定，請先以配對流程決定是否配對（配對即以相同條件簽回），不得直接報價`,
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
          `${displayName(player)}已有 ${rfa.offerSheet.teamId} 的報價單待原球隊 ${rfa.originalTeamId} 決定（截止第 ${rfa.matchDeadlineDay} 天），請等該報價單有結果後再報價`,
        ],
      };
    }
    const record: OfferRecord = { ...offer, dayIndex: state.dayIndex, date: league.season.currentDate, avgAnnual: avgAnnualOf(offer) };
    const validation = validateOffer(
      { team, players: teamPlayers(league, team.id), seasonYear: state.seasonYear },
      offer,
    );
    if (!validation.ok) {
      return { ok: false, violations: validation.violations };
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

  // 薪資規則＋名單上限
  const validation = validateOffer(
    { team, players: teamPlayers(league, team.id), seasonYear: state.seasonYear },
    offer,
  );
  const rosterCheck = checkRosterLimits(standardCountOf(team) + 1, team.twoWayIds.length, 'offseason');
  const violations = [...validation.violations];
  if (!rosterCheck.ok) violations.push(...rosterCheck.issues);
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
  const team = findTeam(league, offer.teamId);
  if (!team) return { ok: false, violations: [`找不到球隊 ${offer.teamId}`] };

  // RFA 報價單未決時，原球隊不得繞過配對流程直接成交（見 submitOffer 的同款防護；
  // 唯一合法路徑是 resolveRfaMatch 配對——該函式先把 matched 設為 true 再呼叫本函式，
  // 故此處只擋 matched === null 的情形）。
  const rfa = state.rfa[playerId];
  if (rfa?.offerSheet && rfa.matched === null && offer.teamId === rfa.originalTeamId) {
    return { ok: false, violations: [`${displayName(player)}已有 ${rfa.offerSheet.teamId} 的報價單待決定，請先以配對流程決定是否配對，不得直接成交`] };
  }

  // 成交時重驗：cap hold（capSpace 例外；成交對象本人的 hold 除外）＋validateOffer＋名單上限
  if (offer.exception === 'capSpace') {
    const payrollInfo = teamPayroll(team, teamPlayers(league, team.id), state.seasonYear);
    const holds = teamCapHoldsTotal(state, league, team.id, playerId);
    if (offer.annualSalaries[0] > payrollInfo.capSpace - holds) {
      return { ok: false, violations: ['薪資空間不足（含自家自由球員 cap hold），無法成交'] };
    }
  }
  const validation = validateOffer(
    { team, players: teamPlayers(league, team.id), seasonYear: state.seasonYear },
    offer,
  );
  const rosterCheck = checkRosterLimits(standardCountOf(team) + 1, team.twoWayIds.length, 'offseason');
  const violations = [...validation.violations, ...(!rosterCheck.ok ? rosterCheck.issues : [])];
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
  if (offer.exception === 'fullMLE' || offer.exception === 'taxpayerMLE' || offer.exception === 'room') {
    markExceptionUsed(team, offer.exception);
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
  bestScore: number | null;
  reason: string;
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
 * - 沒人要的球員（零報價且第 3 天起）要價每天 −3%，下限為底薪或原要價 50% 取高者。
 * - 決定日到的球員：取綜合滿意度最高的報價，達門檻即成交；未達門檻則留市，
 *   4 天後再決定一次（最多重試 2 次，第 2 次起門檻降 5 分）。
 * - RFA 報價單逾期未決：原球隊視為放棄配對，球員與報價球隊成交。
 */
export function advanceFreeAgencyDay(
  state: FreeAgencyState,
  league: League,
  _rng: Rng,
): AdvanceDayResult {
  state.dayIndex += 1;
  const decisions: DayDecision[] = [];
  const askingDrops: AdvanceDayResult['askingDrops'] = [];
  const rfaAutoDeclined: string[] = [];

  // 要價下降（零報價者）
  for (const entry of Object.values(state.players)) {
    if (entry.decided) continue;
    const offers = state.offers[entry.playerId] ?? [];
    if (offers.length === 0 && state.dayIndex >= 3) {
      const floor = Math.max(minimumSalary(0), Math.round(entry.originalAsking * 0.5));
      const next = Math.max(floor, Math.round(entry.askingSalary * 0.97));
      if (next < entry.askingSalary) {
        askingDrops.push({ playerId: entry.playerId, from: entry.askingSalary, to: next });
        entry.askingSalary = next;
      }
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
      entry.decisionDay = state.dayIndex + 4;
      decisions.push({ playerId: entry.playerId, signed: false, teamId: null, bestScore: null, reason: '尚無報價，繼續等待' });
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
      const signed = signPlayerFromOffer(state, league, entry.playerId, best);
      if (signed.ok) {
        decisions.push({ playerId: entry.playerId, signed: true, teamId: best.teamId, bestScore, reason: `接受 ${best.teamId} 的報價（滿意度 ${bestScore}）` });
      } else {
        // 最佳報價成交時驗證失敗（例：例外已被他隊成交佔用）→ 改試次佳報價
        const fallback = offers
          .filter((o) => o !== best)
          .map((o) => ({ offer: o, score: scoreOffer(state, league, player, o).total }))
          .filter((x) => x.score >= threshold)
          .sort((a, b) => b.score - a.score)[0];
        if (fallback) {
          const signed2 = signPlayerFromOffer(state, league, entry.playerId, fallback.offer);
          decisions.push({
            playerId: entry.playerId,
            signed: signed2.ok,
            teamId: signed2.ok ? fallback.offer.teamId : null,
            bestScore: fallback.score,
            reason: signed2.ok ? `最佳報價成交失敗，改接受 ${fallback.offer.teamId}（滿意度 ${fallback.score}）` : `報價成交失敗：${signed2.violations.join('；')}`,
          });
        } else {
          entry.retries += 1;
          entry.decisionDay = state.dayIndex + 4;
          decisions.push({ playerId: entry.playerId, signed: false, teamId: null, bestScore, reason: `最佳報價成交失敗：${signed.violations.join('；')}` });
        }
      }
    } else {
      entry.retries += 1;
      entry.decisionDay = state.dayIndex + 4;
      decisions.push({ playerId: entry.playerId, signed: false, teamId: null, bestScore, reason: `最佳報價滿意度 ${bestScore} 未達門檻 ${threshold}，繼續等待` });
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
    minimumSalary(yos),
    entry.prevSalary !== null ? Math.round(entry.prevSalary * 1.25) : minimumSalary(yos),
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
];
const GEN_LAST_NAMES = [
  'Johnson', 'Williams', 'Brown', 'Davis', 'Miller', 'Wilson', 'Moore', 'Taylor',
  'Anderson', 'Thomas', 'Jackson', 'White', 'Harris', 'Martin', 'Thompson', 'Garcia',
];
const GEN_POSITIONS: Player['position'][] = ['PG', 'SG', 'SF', 'PF', 'C'];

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
 * Overall 55–72、年齡 20–27，標示 generated: true、dataNotes 註明「生成」。
 * 可設種子（經傳入的 Rng），同一種子產出同一批球員。
 */
export function generateReplacementFreeAgents(
  league: League,
  rng: Rng,
  opts: { count?: number; seasonYear?: number } = {},
): Player[] {
  const count = opts.count ?? 12;
  const seasonYear = opts.seasonYear ?? league.currentSeason;
  const out: Player[] = [];
  const usedIds = new Set(league.players.map((p) => p.id));
  for (let i = 0; i < count; i++) {
    const overall = rng.nextInt(55, 72);
    const id = `gen-fa-${seasonYear}-${i + 1}`;
    if (usedIds.has(id)) continue;
    usedIds.add(id);
    const first = rng.pick(GEN_FIRST_NAMES);
    const last = rng.pick(GEN_LAST_NAMES);
    const ratings = Object.fromEntries(
      RATING_KEYS.map((k) => [k, Math.max(25, Math.min(99, overall + rng.nextInt(-8, 8)))]),
    ) as Player['ratings'];
    const player = {
      id,
      teamId: null,
      name: `${first} ${last}`,
      nameZh: null,
      position: GEN_POSITIONS[i % GEN_POSITIONS.length],
      secondaryPositions: [],
      jersey: null,
      age: rng.nextInt(20, 27),
      heightCm: rng.nextInt(185, 213),
      weightKg: rng.nextInt(82, 115),
      wingspanCm: null,
      hand: 'R',
      nationality: 'USA',
      draftYear: null,
      draftPick: null,
      yearsInTeam: 0,
      ratings,
      overall,
      potential: Math.min(99, overall + rng.nextInt(0, 8)),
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
      pool: 'freeAgent',
      gleagueTeam: null,
      nbaRights: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as unknown as Player;
    // 標示為生成球員（待 types.ts 補 `generated?: boolean` 正式欄位）
    (player as unknown as Record<string, unknown>).generated = true;
    league.players.push(player);
    out.push(player);
  }
  return out;
}

// ------------------------------------------------------------------ 工具（供 waivers／offseason 共用）

/** 供裁員／買斷／休賽期放棄後把球員送進市場（市場已建立時登記，否則下次建市場時由 pool 掃入）。 */
export function addFreeAgentToMarket(
  state: FreeAgencyState | undefined,
  league: League,
  playerId: string,
  prevTeamId: string | null,
  rng: Rng,
  prevSalary: number | null = null,
): void {
  if (!state) return;
  const player = findPlayer(league, playerId);
  if (!player) return;
  const existing = state.players[playerId];
  if (existing) {
    // 市場建立時 pool 掃入的登記可能缺前東家／前年薪
    // （球員在建市場前已先釋出，teamId／合約皆已清空），有正確資訊時補上，
    // 否則 cap hold 與 QO 讀不到 prevSalary 而退回底薪估算。
    if (existing.prevTeamId == null && prevTeamId != null) existing.prevTeamId = prevTeamId;
    if (existing.prevSalary == null && prevSalary != null) existing.prevSalary = prevSalary;
    return;
  }
  state.players[playerId] = entryFor(league, player, rng, state.seasonYear, state.difficulty, {
    playerId,
    prevTeamId,
    prevSalary,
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
export function __clearFreeAgencyStateForTests(league: League): void {
  states.delete(league);
}
