/**
 * 引導式王朝與休賽期流程（階段 9B 邏輯層，兩版 UI 共用 API）
 * ============================================================
 * 開新王朝：選隊後背景模擬完整 2026-27（例行／附加／季後／獎項／傷病、
 * AI 日常交易與事件），停在 2027 休賽期第一關 seasonReview。
 * 之後每季季末以 startGuidedOffseason 進入 12 關狀態機：
 * seasonReview → retirement → staff → lottery → draft → options →
 * qualifyingOffers → freeAgency → summerLeague → trainingCamp →
 * preseason → opening（順序固定、不可跳關、每關可交給 AI）。
 *
 * 時序口徑（與階段 9 校準連跑一致）：休賽期在 rollover 之後進行——
 * 合約年限／年齡已在換季時各扣／加一次，各關顯示即為新賽季口徑，
 * opening 不再重複 rollover。pre-rollover 的聯盟（UI skipRollover 流程）
 * 在 startGuidedOffseason 時先正規化換季一次，之後同一條路徑。
 *
 * 鐵人：guided 狀態、談判 session、職員挖角、選秀交易提案、季前賽結果
 * 與三個 WeakMap 狀態（offseason／freeAgency／negotiation）全部同步進
 * League 存檔；隨機結果先寫入狀態再回傳，serialize／deserialize 後
 * pending／談判／FA／選秀／挖角／季前賽完全一致，不可重抽。
 *
 * 通知原則：AI 對 AI 行為不產生玩家通知；只有玩家相關事件
 * （AI 交易提案、職員挖角、RFA 出價、玩家出價的 FA 簽別隊、球員選項
 * 結果、選秀順位交易提案）進 notifications。
 */
import { BALANCE, VERSION } from '../config.ts';
import { teamNameZh } from './displayText.ts';
import type {
  DynastySaveMeta, GuidedNotification, GuidedOffseasonState, GuidedStepId,
  GuidedStepSummary, League, Player, StaffRole, Team, TradeProposal,
} from '../types.ts';
import { createRng, hashSeed, type Rng } from './rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from './runSeason.ts';
import { runDailyTradeDuties } from './tradeFlow.ts';
import {
  pendingDecisionEvents, resolveDecisionEvent, syncInfoEventsFromLeague,
  ensureEventState,
} from './events.ts';
import { deserializeLeague, rolloverSeason, serializeLeague } from './rollover.ts';
import {
  checkRosterLimits, minimumSalaryForSeason, salaryCapForSeason,
  taxLineForSeason, teamPayroll, type ExceptionKind, type Offer,
} from './salary.ts';
import {
  contractCurrentSalary, displayName, findContract, findPlayer, findTeam,
  recordPersonnelMove, standardCountOf, syncPlayerContractSnapshot, teamPlayers,
  yearsOfService,
} from './personnelUtil.ts';
import { applyOffseasonGrowth, applyPlayerGrowth, syncTargetMinutesFromRotation } from './growth.ts';
import { processRetirements } from './retirement.ts';
import {
  autoSetTraining, autoTrainingFocusFor, autoTrainingIntensityFor,
} from './training.ts';
import {
  STAFF_ROLES, STAFF_ROLE_ZH, STAFF_SKILL_KEYS, ageStaff, aiStaffDecisions, fireStaff,
  expiredStaffOfTeam, gradeScore, hireStaff, lockScoutSnapshot, refreshStaffMarket,
  releaseExpiredStaff,
  staffByRole, staffCapRemaining, staffOfTeam, teamStaffPayroll,
  teamStaffView,
} from './staff.ts';
import {
  chemistryOf, fireCoachIfNeeded, updateChemistryMonthly, updateMoraleMonthly,
} from './morale.ts';
import {
  buildDraftOrder, buildDraftSlots, createLotteryRng, drawLottery,
  isLotteryFullyRevealed, lotteryRevealCount, publicLotteryView,
  revealLotteryAll, revealLotteryNext,
} from './lottery.ts';
import {
  applyDraftDayTrade, autoPickCurrent, createDraftState, currentPick,
  fastForwardToNextUserPick, isDraftDone, makePick, runDraftDayAiTrades,
  runDraftToEnd, teamViewsForDraft, trimTeamToOffseasonLimit,
} from './draft.ts';
import { generateDraftClass, prospectToPlayer } from './draftProspects.ts';
import { defaultScoutState } from './scouting.ts';
import { ensureDraftPicks, rebuildExpiredDraftPicks, settleDraftPicksForSeason, validateTrade } from './trade.ts';
import {
  holdDraftRights, processHeldDraftRights, runSummerLeague,
  signRookieScale, signSecondRound,
} from './rookieContracts.ts';
import {
  aiFillRosters, aiTeamsMakeOffers, canAdvanceToNextSeason,
  distributeShortfall, exportOffseasonState, getOffseasonPendingDecisions,
  getOffseasonState, isRfaEligible, processExpiringContracts,
  resolveUserExpiringDecision, restoreOffseasonState,
  trimRostersToRegularLimit, type PendingDecision,
} from './offseason.ts';
import {
  addFreeAgentToMarket, advanceFreeAgencyDay, closeFreeAgencyMarket,
  createFreeAgencyState, expectedSalary, freeAgencyPhase, getFreeAgencyState,
  issueQualifyingOffer, listUnsignedFreeAgents, pendingRfaMatches,
  resolveRfaMatch, signPlayerFromOffer, submitOffer,
  type FreeAgencyState,
} from './freeAgency.ts';
import { extensionDemand } from './negotiation.ts';
import { defaultRotation, validateTargetMinutes, type RotationPlan } from './rotation.ts';
import {
  applyAutoTacticsToAiTeams, autoTacticsForTeam, setTeamTactics,
  tacticsFit, tacticsStyleOf, tacticsStyleZh,
} from './tactics.ts';
import { playoffResultZh } from './history.ts';
import { canSimulate, simulateGame } from './sim.ts';
import { applyGameInjuries } from './injuries.ts';
import { syncTeamPhases } from './aiBehavior.ts';
import { addDays } from './season.ts';
import { scheduleDatesForYear, seasonIdForYear } from './schedule.ts';
import { aiClaimWaivers, resolveWaivers, waiverStatus } from './waivers.ts';
import { runAiTrades } from './tradeAi.ts';
import {
  GUIDED_STEPS, GUIDED_STEP_DESCRIPTIONS, GUIDED_STEP_TITLES,
  addGuidedNotification, derivedGuidedRng, nextGuidedRng, recordGuidedHistory,
  requireGuidedState, restoreGuidedWeakMaps, syncGuidedWeakMaps,
  touchDynastyMeta,
} from './guidedState.ts';
import {
  acceptGuidedCounterOffer, guidedNegotiationView, settlePendingAgreements,
  startGuidedNegotiation, submitGuidedNegotiationOffer,
} from './guidedNegotiation.ts';

export { GUIDED_STEPS, GUIDED_STEP_TITLES, GUIDED_STEP_DESCRIPTIONS };
export type { GuidedStepId };

// ------------------------------------------------------------------ 王朝 metadata／相容性

/** 建立王朝 metadata（純函式）。 */
export function createDynastyMeta(input: {
  id?: string;
  name?: string;
  userTeamId: string;
  seed: number;
  ironman?: boolean;
  now?: string;
  currentSeason?: number;
}): DynastySaveMeta {
  const now = input.now ?? new Date().toISOString();
  return {
    id: input.id ?? `dynasty-${input.userTeamId}-${input.seed}`,
    name: input.name ?? `${input.userTeamId} 王朝`,
    userTeamId: input.userTeamId,
    seed: input.seed,
    createdAt: now,
    updatedAt: now,
    currentSeason: input.currentSeason ?? BALANCE.season.startYear,
    record: null,
    step: null,
    version: 1,
    ironman: input.ironman ?? false,
    cashCompensationTotal: 0,
  };
}

/** 更新王朝 metadata（純函式，回傳新物件不改原物件）。 */
export function updateDynastyMeta(
  meta: DynastySaveMeta,
  patch: Partial<DynastySaveMeta>,
  now?: string,
): DynastySaveMeta {
  return { ...meta, ...patch, id: meta.id, createdAt: meta.createdAt, updatedAt: now ?? new Date().toISOString() };
}

/** 由 League 萃取 metadata（無 dynasty 欄位的舊存檔以聯盟欄位合成）。 */
export function extractDynastyMeta(league: League): DynastySaveMeta {
  if (league.dynasty) {
    touchDynastyMeta(league);
    return structuredClone(league.dynasty);
  }
  const meta = createDynastyMeta({
    id: league.id,
    name: league.name,
    userTeamId: league.userTeamId,
    seed: league.seed ?? 0,
    currentSeason: league.currentSeason,
    now: league.createdAt,
  });
  meta.updatedAt = league.updatedAt;
  meta.step = league.guidedOffseason ? league.guidedOffseason.currentStep : null;
  const history = (league.seasonHistory ?? []).at(-1);
  const rec = history?.teamRecords.find((r) => r.teamId === league.userTeamId);
  if (history && rec) meta.record = { wins: rec.wins, losses: rec.losses, season: history.season };
  return meta;
}

export interface DynastyCompatibility {
  ok: boolean;
  errors: string[];
  meta: DynastySaveMeta | null;
  /** 是否為舊存檔（無 guided／dynasty 欄位，可相容讀入後再 startGuided）。 */
  legacy: boolean;
}

/**
 * 驗證存檔相容性（純函式，不改資料）：形狀錯誤給清楚訊息；
 * 舊存檔（階段 9 以前、無 guided 欄位）視為相容（legacy=true）。
 */
export function validateDynastyCompatibility(data: unknown): DynastyCompatibility {
  const errors: string[] = [];
  if (typeof data !== 'object' || data === null) {
    return { ok: false, errors: ['存檔不是物件，無法讀取'], meta: null, legacy: false };
  }
  const rec = data as Record<string, unknown>;
  if (typeof rec.id !== 'string') errors.push('存檔缺少聯盟 id');
  if (!Array.isArray(rec.teams) || rec.teams.length === 0) errors.push('存檔缺少球隊清單（teams）');
  if (!Array.isArray(rec.players)) errors.push('存檔缺少球員清單（players）');
  if (typeof rec.season !== 'object' || rec.season === null) errors.push('存檔缺少賽季狀態（season）');
  if (typeof rec.version !== 'number') errors.push('存檔缺少格式版本（version）');
  if (typeof rec.version === 'number' && rec.version > 1) {
    errors.push(`存檔格式版本 ${rec.version} 比目前支援的版本 1 新，請更新遊戲後再讀取`);
  }
  const teams = Array.isArray(rec.teams) ? (rec.teams as Array<Record<string, unknown>>) : [];
  if (typeof rec.userTeamId === 'string' && teams.length > 0
    && !teams.some((t) => t.id === rec.userTeamId)) {
    errors.push(`玩家球隊 ${rec.userTeamId} 不在存檔的球隊清單內`);
  }
  const guided = rec.guidedOffseason as Record<string, unknown> | null | undefined;
  if (guided != null) {
    if (typeof guided !== 'object') errors.push('引導式休賽期狀態形狀錯誤');
    else {
      if (guided.version !== 1) errors.push(`引導式休賽期狀態版本 ${String(guided.version)} 不支援（目前支援 1）`);
      if (typeof guided.seasonYear !== 'number') errors.push('引導式休賽期狀態缺少賽季年份');
      if (typeof guided.currentStep !== 'string'
        || !(GUIDED_STEPS as readonly string[]).includes(guided.currentStep as string)
        && guided.currentStep !== 'done') {
        errors.push(`引導式休賽期目前步驟 ${String(guided.currentStep)} 不合法`);
      }
    }
  }
  const legacy = rec.dynasty === undefined && rec.guidedOffseason === undefined;
  let meta: DynastySaveMeta | null = null;
  if (errors.length === 0) {
    try {
      meta = extractDynastyMeta(data as League);
    } catch {
      meta = null;
    }
  }
  return { ok: errors.length === 0, errors, meta, legacy };
}

/** 深拷貝聯盟（多王朝互不影響：每份存檔各自 clone 後操作）。 */
export function cloneLeague(league: League): League {
  syncGuidedWeakMaps(league);
  const copy = structuredClone(league);
  restoreGuidedWeakMaps(copy);
  return copy;
}

/** 序列化王朝存檔（先同步 WeakMap 狀態與 metadata，再走既有壓縮序列化）。 */
export function serializeDynasty(league: League): string {
  syncGuidedWeakMaps(league);
  touchDynastyMeta(league);
  return serializeLeague(league);
}

/** 讀取王朝存檔：相容性驗證 → 反序列化 → 還原 WeakMap 狀態。 */
export function deserializeDynasty(json: string): League {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('讀檔失敗：不是有效的 JSON');
  }
  const compat = validateDynastyCompatibility(parsed);
  if (!compat.ok) {
    throw new Error(`讀檔失敗：${compat.errors.join('；')}`);
  }
  const league = deserializeLeague(json);
  restoreGuidedWeakMaps(league);
  return league;
}

// ------------------------------------------------------------------ 選隊摘要

export interface GuidedTeamSummary {
  teamId: string;
  name: string;
  nameZh: string;
  conference: string;
  core: Array<{ playerId: string; name: string; overall: number; age: number; salary: number; yearsRemaining: number }>;
  payroll: number;
  capSpace: number;
  taxDistance: number;
  overTax: boolean;
  futureFirstRoundPicks: number;
  futureSecondRoundPicks: number;
  phase: Team['phase'];
  phaseReason: string;
  avgCoreAge: number;
  difficultyLabel: string;
  difficultyScore: number;
}

/**
 * 選隊摘要 API：每隊核心、薪資／空間／稅、未來首輪／次輪數、定位／原因、
 * 難度標示（依年齡／定位／薪資／籤確定性產生，同輸入同輸出）。
 */
export function guidedTeamSelectionSummary(league: League): GuidedTeamSummary[] {
  syncTeamPhases(league);
  const seasonYear = league.currentSeason;
  const cap = salaryCapForSeason(seasonYear);
  const tax = taxLineForSeason(seasonYear);
  return league.teams.map((team) => {
    const players = teamPlayers(league, team.id).slice()
      .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
    const core = players.slice(0, 3).map((p) => {
      const c = findContract(league, p.id);
      return {
        playerId: p.id, name: displayName(p), overall: p.overall, age: p.age,
        salary: c ? contractCurrentSalary(c) : 0,
        yearsRemaining: c?.yearsRemaining ?? 0,
      };
    });
    const payroll = teamPayroll(team, players, seasonYear).payroll;
    const picks = (league.draftPicks ?? league.picks ?? [])
      .filter((p) => p.currentTeamId === team.id && p.status === 'held' && p.season > seasonYear);
    const firsts = picks.filter((p) => p.round === 1).length;
    const seconds = picks.filter((p) => p.round === 2).length;
    const avgCoreAge = core.length
      ? Math.round((core.reduce((s, c) => s + c.age, 0) / core.length) * 10) / 10 : 0;
    const phase = team.phase;
    let difficultyLabel: string;
    if (phase === 'contender' && avgCoreAge >= 30) difficultyLabel = '爭冠但老化';
    else if (phase === 'contender') difficultyLabel = '爭冠窗口期';
    else if (phase === 'rebuilding' && avgCoreAge <= 25) difficultyLabel = '年輕重建';
    else if (phase === 'rebuilding') difficultyLabel = '重建陣痛期';
    else if (payroll > tax) difficultyLabel = '競爭中但薪資吃緊';
    else difficultyLabel = '競爭中段';
    // 難度分數 1（易）–5（難）：定位、核心年齡、薪資壓力、選秀資產。
    let score = phase === 'contender' ? 1 : phase === 'competitive' ? 3 : 4;
    if (avgCoreAge >= 31) score += 1;
    if (payroll > tax) score += 1;
    if (firsts >= 8) score -= 1;
    if (firsts <= 4) score += 1;
    score = Math.max(1, Math.min(5, score));
    return {
      teamId: team.id, name: team.name, nameZh: team.nameZh,
      conference: team.conference, core, payroll,
      capSpace: cap - payroll, taxDistance: tax - payroll,
      overTax: payroll > tax,
      futureFirstRoundPicks: firsts, futureSecondRoundPicks: seconds,
      phase, phaseReason: team.phaseReason ?? '',
      avgCoreAge, difficultyLabel, difficultyScore: score,
    };
  });
}

// ------------------------------------------------------------------ 開新王朝

export interface CreateGuidedDynastyInput {
  players: Player[];
  deadMoney?: Array<{ teamId: string; playerId: string; amount: number; seasonsRemaining: number }>;
  userTeamId: string;
  seed: number;
  dynastyId?: string;
  name?: string;
  ironman?: boolean;
  now?: string;
}

export interface CreateGuidedDynastyResult {
  league: League;
  meta: DynastySaveMeta;
  backgroundSeason: SeasonSummary;
  view: GuidedStepView;
}

/**
 * 開新王朝：建聯盟 → 背景模擬完整 2026-27（AI 日常交易／事件，
 * 玩家隊由 AI 代打、AI 提案自動拒絕）→ 停在 2027 休賽期 seasonReview。
 */
export function createGuidedDynasty(input: CreateGuidedDynastyInput): CreateGuidedDynastyResult {
  const players = structuredClone(input.players);
  const league = buildLeagueFromRoster(players, {
    id: input.dynastyId ?? `dynasty-${input.userTeamId}-${input.seed}`,
    name: input.name ?? `${input.userTeamId} 王朝`,
    userTeamId: input.userTeamId,
    seed: input.seed,
    deadMoney: input.deadMoney,
  });
  league.dynasty = createDynastyMeta({
    id: league.id, name: league.name, userTeamId: input.userTeamId,
    seed: input.seed, ironman: input.ironman, now: input.now,
  });
  ensureEventState(league);
  const tradeRng = createRng(input.seed * 100 + 7);
  const summary = runFullSeason(league, createRng(input.seed), {
    onDay: (date) => {
      runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
      // 背景季玩家隊由 AI 代打：AI 提案一律拒絕，不堆積決策。
      for (const ev of pendingDecisionEvents(league)) {
        if (ev.kind === 'aiTradeProposal') {
          resolveDecisionEvent(league, ev.id, 'dismissed', date);
        }
      }
    },
  });
  // 背景季結束：其餘決策事件標已處理（回顧只看摘要），資訊事件同步。
  for (const ev of pendingDecisionEvents(league)) {
    resolveDecisionEvent(league, ev.id, 'dismissed', league.season.currentDate);
  }
  syncInfoEventsFromLeague(league);
  const view = startGuidedOffseason(league);
  return { league, meta: extractDynastyMeta(league), backgroundSeason: summary, view };
}

// ------------------------------------------------------------------ 休賽期啟動

function guidedDate(seasonYear: number, monthDay: string): string {
  return `${seasonYear}-${monthDay}`;
}

function buildReview(league: League, completedSeason: number): NonNullable<GuidedOffseasonState['review']> {
  const history = (league.seasonHistory ?? []).find((h) => h.season === completedSeason)
    ?? (league.seasonHistory ?? []).at(-1);
  const userRec = history?.teamRecords.find((r) => r.teamId === league.userTeamId);
  const champion = history?.championTeamId ?? null;
  const awards = (history?.awards ?? []).map((b) => ({
    type: b.type,
    playerId: b.winnerPlayerId ?? b.candidates[0]?.playerId ?? null,
    teamId: b.winnerTeamId ?? null,
    coachId: b.winnerCoachId ?? b.candidates[0]?.coachId ?? null,
    // 舊存檔票選單無 coachName：由 staff 以 coachId 回查名字。
    coachName: b.winnerCoachName ?? b.candidates[0]?.coachName
      ?? (league.staff ?? []).find((s) => s.id === (b.winnerCoachId ?? b.candidates[0]?.coachId))?.name
      ?? null,
  }));
  const lines: string[] = [];
  if (champion) {
    const champTeam = findTeam(league, champion);
    lines.push(`${seasonIdForYear(completedSeason)} 總冠軍：${champTeam ? champTeam.nameZh : teamNameZh(league, champion)}`
      + (history?.runnerUpTeamId ? `，亞軍 ${teamNameZh(league, history.runnerUpTeamId)}` : ''));
  }
  if (history?.fmvpPlayerId) {
    const fmvp = findPlayer(league, history.fmvpPlayerId);
    lines.push(`總決賽 MVP：${fmvp ? displayName(fmvp) : '未知球員'}`);
  }
  const mvp = awards.find((a) => a.type === 'MVP');
  if (mvp?.playerId) {
    const p = findPlayer(league, mvp.playerId);
    lines.push(`年度 MVP：${p ? displayName(p) : '未知球員'}`);
  }
  const coy = awards.find((a) => a.type === 'CoachOfYear');
  if (coy?.coachName) {
    lines.push(`年度最佳教練：${coy.coachName}${coy.teamId ? `（${teamNameZh(league, coy.teamId)}）` : ''}`);
  }
  if (userRec) {
    lines.push(`你的球隊${teamNameZh(league, league.userTeamId)}：${userRec.wins} 勝 ${userRec.losses} 敗，季後賽結果：${playoffResultZh(userRec.playoffResult)}`);
  }
  return {
    championTeamId: champion,
    runnerUpTeamId: history?.runnerUpTeamId ?? null,
    fmvpPlayerId: history?.fmvpPlayerId ?? null,
    userRecord: userRec ? { wins: userRec.wins, losses: userRec.losses } : null,
    userPlayoffResult: userRec?.playoffResult ?? null,
    awards,
    lines,
  };
}

/**
 * 開始引導式休賽期（冪等：同一休賽期重複呼叫回傳既有狀態視圖）。
 * pre-rollover 聯盟（phase=offseason 等、剛打完一季）先正規化換季一次；
 * 合約年限只在換季時扣一次，之後各關與 opening 不再重複扣。
 */
export function startGuidedOffseason(league: League): GuidedStepView {
  const existing = league.guidedOffseason;
  if (existing && existing.currentStep !== 'done'
    && existing.seasonYear === league.currentSeason) {
    restoreGuidedWeakMaps(league);
    return guidedStepView(league);
  }
  // pre-rollover 正規化：剛結束賽季尚未換季 → 換季一次。
  const preRolloverPhases = ['offseason', 'awards', 'finals', 'playoffs', 'playIn'];
  if (preRolloverPhases.includes(league.season.phase)
    && (league.seasonHistory ?? []).some((h) => h.season === league.currentSeason)) {
    const seed = league.dynasty?.seed ?? league.seed ?? 0;
    rolloverSeason(league, createRng(hashSeed(`guided-rollover:${seed}:${league.currentSeason}`)));
  }
  const completedSeason = league.currentSeason - 1;
  if (!(league.seasonHistory ?? []).some((h) => h.season === completedSeason)) {
    throw new Error(
      `無法開始引導式休賽期：找不到 ${seasonIdForYear(completedSeason)} 的完整賽季紀錄`
      + `（目前賽季 ${seasonIdForYear(league.currentSeason)}、階段 ${league.season.phase}）；`
      + '請先打完一季，或開新王朝再進行',
    );
  }
  // 階段 10：選秀權滾動補齊（含本屆，修舊存檔未來籤枯竭，見 trade.ts）。
  ensureDraftPicks(league, undefined, { includeCurrentSeason: true });
  if (!league.dynasty) {
    league.dynasty = createDynastyMeta({
      id: league.id, name: league.name, userTeamId: league.userTeamId,
      seed: league.seed ?? 0, currentSeason: league.currentSeason,
    });
  }
  const now = new Date().toISOString();
  const state: GuidedOffseasonState = {
    version: 1,
    seasonYear: league.currentSeason,
    completedSeason,
    currentStep: 'seasonReview',
    completedSteps: [],
    stepSummaries: {},
    pendingRequirements: [],
    notifications: [],
    history: [],
    timing: { startedAt: now, updatedAt: now, stepStartedAt: now },
    rngCounter: 0,
    settled: { review: true },
    review: buildReview(league, completedSeason),
    negotiationSessions: {},
    offseasonState: null,
    freeAgencyState: null,
    negotiationState: null,
  };
  league.guidedOffseason = state;
  league.season.phase = 'offseason';
  league.season.currentDate = guidedDate(state.seasonYear, '06-16');
  recordGuidedHistory(league, 'seasonReview', 'start',
    `${state.seasonYear} 引導式休賽期開始（${VERSION.label}）`);
  touchDynastyMeta(league);
  syncGuidedWeakMaps(league);
  return guidedStepView(league);
}

/** 確保 guided 休賽期已開始（未開始則開始；已開始則還原 WeakMap）。 */
export function ensureGuidedOffseason(league: League): GuidedStepView {
  if (league.guidedOffseason && league.guidedOffseason.currentStep !== 'done') {
    restoreGuidedWeakMaps(league);
    return guidedStepView(league);
  }
  return startGuidedOffseason(league);
}

// ------------------------------------------------------------------ 內部：狀態與日期

function setGuidedDate(league: League, monthDay: string): void {
  const g = requireGuidedState(league);
  league.season.currentDate = guidedDate(g.seasonYear, monthDay);
}

/** 確保 offseason WeakMap 狀態存在且已拍季末 Overall 快照（成長結算前）。 */
function ensureOffseasonSnapshot(league: League): void {
  const g = requireGuidedState(league);
  const existing = exportOffseasonState(league);
  if (!existing || existing.seasonYear !== league.currentSeason) {
    restoreOffseasonState(league, {
      seasonYear: league.currentSeason,
      started: true,
      contractsDone: false,
      freeAgencyDone: false,
      generatedCount: 0,
      pending: [],
      released: [],
      expiringResult: null,
      log: [],
      preGrowthOverall: Object.fromEntries(league.players.map((p) => [p.id, p.overall])),
    });
  } else if (!existing.preGrowthOverall && !g.settled.growth) {
    existing.preGrowthOverall = Object.fromEntries(league.players.map((p) => [p.id, p.overall]));
    restoreOffseasonState(league, existing);
  }
}

/** 清除某球員的 pending 決定（談判簽約後用）。 */
function clearPendingForPlayer(league: League, playerId: string, kind?: string): void {
  const s = exportOffseasonState(league);
  if (!s) return;
  s.pending = s.pending.filter((d) => !(d.playerId === playerId && (!kind || d.kind === kind)));
  s.contractsDone = s.pending.length === 0;
  restoreOffseasonState(league, s);
}

/** 對帳：已續約的到期 pending 自動清除（guided 談判簽約路徑）。 */
function reconcilePending(league: League): void {
  const s = getOffseasonState(league);
  if (!s) return;
  for (const d of [...s.pending]) {
    if (d.kind !== 'expiring') continue;
    const player = findPlayer(league, d.playerId);
    const contract = findContract(league, d.playerId);
    if (player?.teamId === league.userTeamId && contract && contract.yearsRemaining >= 1) {
      clearPendingForPlayer(league, d.playerId, 'expiring');
    }
  }
}

function pendingOfKind(league: League, kinds: string[]): PendingDecision[] {
  reconcilePending(league);
  return getOffseasonPendingDecisions(league).filter((d) => kinds.includes(d.kind));
}

// ------------------------------------------------------------------ 退休／成長

function settleRetirement(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.retirement) return;
  setGuidedDate(league, '06-17');
  ensureOffseasonSnapshot(league);
  const rng = nextGuidedRng(league, 'retirement');
  autoSetTraining(league, rng, { onlyAiTeams: true });
  const growth = applyOffseasonGrowth(league, rng);
  const retirements = processRetirements(league, rng);
  g.retirement = {
    retired: retirements.retired.map((r) => {
      const p = findPlayer(league, r.playerId);
      return {
        playerId: r.playerId,
        name: p ? displayName(p) : r.playerId,
        teamId: r.teamId,
        age: r.age,
        overall: r.overall,
        reason: r.reason,
        isUserTeam: r.teamId === league.userTeamId,
      };
    }),
    growthChanged: growth.entries.length,
  };
  g.settled.growth = true;
  g.settled.retirement = true;
  recordGuidedHistory(league, 'retirement', 'settle',
    `成長結算 ${growth.entries.length} 人變化，退休 ${retirements.retired.length} 人`);
  syncGuidedWeakMaps(league);
}

// ------------------------------------------------------------------ 職員

function generateStaffPoachOffer(league: League): void {
  const g = requireGuidedState(league);
  if (!g.staff || g.staff.poachOffers.length > 0) return;
  const rng = nextGuidedRng(league, 'staff-poach');
  if (!rng.chance(BALANCE.guided.staffPoachChance)) return;
  const userStaff = staffOfTeam(league, league.userTeamId)
    .filter((s) => gradeScore((Object.values(s.skills)[0] ?? 'C') as never) >= 2);
  if (userStaff.length === 0) return;
  // 確定性挑選：洗牌後逐一找可挖角的 AI 隊（同職位較弱且薪資上限塞得下）。
  const shuffled = [...userStaff].sort(() => rng.next() - 0.5);
  for (const staff of shuffled) {
    const offeredSalary = Math.round(staff.salary * (1 + BALANCE.guided.staffPoachRaisePct));
    const candidates = league.teams
      .filter((t) => t.id !== league.userTeamId)
      .map((t) => ({ team: t, incumbent: staffByRole(league, t.id, staff.role) }))
      .filter(({ team, incumbent }) => {
        const payrollAfter = teamStaffPayroll(league, team.id)
          - (incumbent?.salary ?? 0) + offeredSalary;
        if (payrollAfter > BALANCE.staff.teamSalaryCap) return false;
        if (!incumbent) return true;
        const incGrade = gradeScore((Object.values(incumbent.skills)[0] ?? 'C') as never);
        const myGrade = gradeScore((Object.values(staff.skills)[0] ?? 'C') as never);
        return myGrade > incGrade;
      })
      .sort((a, b) => (a.team.id < b.team.id ? -1 : 1));
    if (candidates.length === 0) continue;
    const pick = candidates[Math.floor(rng.next() * candidates.length)]!;
    const offer = {
      id: `poach:${g.seasonYear}:${staff.id}:${pick.team.id}`,
      staffId: staff.id,
      staffName: staff.name,
      role: staff.role,
      fromTeamId: pick.team.id,
      currentSalary: staff.salary,
      offeredSalary,
      offeredYears: 3,
      compensation: Math.round(staff.salary * BALANCE.guided.staffPoachCompensationPct),
      status: 'pending' as const,
    };
    g.staff.poachOffers.push(offer);
    addGuidedNotification(league, {
      id: `notif:${offer.id}`,
      kind: 'staffPoach',
      date: league.season.currentDate,
      title: `${pick.team.nameZh}挖角你的${STAFF_ROLE_ZH[staff.role]}`,
      detail: `${pick.team.nameZh}出價年薪 $${offeredSalary.toLocaleString('en-US')} × 3 年挖角 ${staff.name}`
        + `（現年薪 $${staff.salary.toLocaleString('en-US')}）；加薪留人或放人拿 $${offer.compensation.toLocaleString('en-US')} 現金補償`,
      playerId: null,
      teamId: pick.team.id,
      staffId: staff.id,
    });
    return;
  }
}

function settleStaff(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.staff) return;
  setGuidedDate(league, '06-18');
  const rec = league as unknown as Record<string, unknown>;
  let market = (league.staffMarket ?? []).length;
  let aiFired = 0;
  let aiHired = 0;
  let promoted = 0;
  let demoted = 0;
  if (rec.phase8StaffSeason !== league.currentSeason) {
    rec.phase8StaffSeason = league.currentSeason;
    rec.phase8PrevRosters = Object.fromEntries(
      league.teams.map((t) => [t.id, [...t.rosterIds]]),
    );
    const rng = nextGuidedRng(league, 'staff');
    market = refreshStaffMarket(league, rng, league.season.currentDate).length;
    const ai = aiStaffDecisions(league, rng, league.season.currentDate);
    aiFired = ai.fired;
    aiHired = ai.hired;
    const aging = ageStaff(league, rng);
    promoted = aging.promoted;
    demoted = aging.demoted;
    // 到期職員（合約剩 0 年）不得繼續留任：AI 球隊自動續約 2 年
    // （年薪不變、職員薪資上限不因此改變）；玩家隊留待本關逐一決定
    // 續約或放走（pendingRequirements 擋關，見 guidedResolveExpiredStaff）。
    let aiRenewedExpired = 0;
    for (const team of league.teams) {
      if (team.id === league.userTeamId) continue;
      for (const member of expiredStaffOfTeam(league, team.id)) {
        member.contractYearsRemaining = 2;
        aiRenewedExpired += 1;
      }
    }
    rec.aiRenewedExpiredStaff = aiRenewedExpired;
    const firedCoaches = fireCoachIfNeeded(league, rng);
    for (const fc of firedCoaches) {
      if (fc.teamId === league.userTeamId) {
        addGuidedNotification(league, {
          id: `notif:firecoach:${g.seasonYear}:${fc.coachId}`,
          kind: 'info',
          date: league.season.currentDate,
          title: '你的總教練被開除了',
          detail: `${fc.coachName} 因戰績與球員不合被開除，請在職員市場聘用新教練`,
          playerId: null, teamId: fc.teamId, staffId: fc.coachId,
        });
      }
    }
    updateMoraleMonthly(league);
    updateChemistryMonthly(league);
  }
  g.staff = {
    marketCount: market, aiFired, aiHired, promoted, demoted,
    aiRenewedExpired: typeof rec.aiRenewedExpiredStaff === 'number' ? rec.aiRenewedExpiredStaff : 0,
    poachOffers: [], userActions: [],
  };
  generateStaffPoachOffer(league);
  g.settled.staff = true;
  recordGuidedHistory(league, 'staff', 'settle',
    `職員市場 ${market} 人、AI 開除 ${aiFired}／聘用 ${aiHired}、能力升 ${promoted}／降 ${demoted}`);
  syncGuidedWeakMaps(league);
}

export interface GuidedStaffView {
  userStaff: ReturnType<typeof teamStaffView>;
  market: Array<{ id: string; name: string; role: StaffRole; roleZh: string; salary: number; grade: string; age: number }>;
  poachOffers: NonNullable<GuidedOffseasonState['staff']>['poachOffers'];
  /** 合約到期（剩 0 年）待玩家決定續約或放走的自家職員。 */
  expiringStaff: Array<{
    id: string; name: string; role: StaffRole; roleZh: string;
    salary: number; contractYearsRemaining: number; expired: true;
  }>;
}

export function guidedStaffView(league: League): GuidedStaffView {
  const g = requireGuidedState(league);
  return {
    userStaff: teamStaffView(league, league.userTeamId),
    market: (league.staffMarket ?? []).map((s) => ({
      id: s.id, name: s.name, role: s.role, roleZh: STAFF_ROLE_ZH[s.role],
      salary: s.salary,
      grade: String(Object.values(s.skills)[0] ?? s.potential),
      age: s.age,
    })),
    poachOffers: structuredClone(g.staff?.poachOffers ?? []),
    expiringStaff: expiredStaffOfTeam(league, league.userTeamId).map((s) => ({
      id: s.id, name: s.name, role: s.role, roleZh: STAFF_ROLE_ZH[s.role],
      salary: s.salary, contractYearsRemaining: s.contractYearsRemaining, expired: true as const,
    })),
  };
}

/**
 * 玩家決定合約到期職員：續約（延長年限，年薪不變或依 guidedExtendStaff
 * 規則調整）或放走（合約自然結束、不付買斷、回市場）。
 */
export function guidedResolveExpiredStaff(
  league: League, staffId: string, renew: boolean, years = 2,
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const staff = expiredStaffOfTeam(league, league.userTeamId).find((s) => s.id === staffId);
  if (!staff) {
    return { ok: false, violations: ['這位職員不是合約到期的自家職員'], detail: '' };
  }
  if (renew) return guidedExtendStaff(league, staffId, { years });
  const r = releaseExpiredStaff(league, league.userTeamId, staffId);
  if (!r.ok) return { ok: false, violations: r.violations, detail: '' };
  const detail = `合約到期放走${STAFF_ROLE_ZH[staff.role]} ${staff.name}（不付買斷）`;
  g.staff?.userActions.push(detail);
  recordGuidedHistory(league, 'staff', 'expiredRelease', detail);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

/** 職員續約：延長年限／調整年薪（遵守職員薪資上限與加薪上限）。 */
export function guidedExtendStaff(
  league: League, staffId: string, input: { years: number; salary?: number },
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const staff = staffOfTeam(league, league.userTeamId).find((s) => s.id === staffId);
  if (!staff) return { ok: false, violations: ['你的球隊沒有這位職員'], detail: '' };
  if (input.years < 1 || input.years > BALANCE.guided.staffExtensionMaxYears) {
    return { ok: false, violations: [`續約年限須為 1–${BALANCE.guided.staffExtensionMaxYears} 年`], detail: '' };
  }
  const newSalary = input.salary ?? staff.salary;
  if (newSalary < staff.salary) {
    return { ok: false, violations: ['續約年薪不得低於現年薪'], detail: '' };
  }
  if (newSalary > Math.round(staff.salary * (1 + BALANCE.guided.staffExtensionMaxRaisePct))) {
    return { ok: false, violations: [`單次加薪上限 ${BALANCE.guided.staffExtensionMaxRaisePct * 100}%`], detail: '' };
  }
  const payrollAfter = teamStaffPayroll(league, league.userTeamId) - staff.salary + newSalary;
  if (payrollAfter > BALANCE.staff.teamSalaryCap) {
    return {
      ok: false,
      violations: [`職員薪資上限不足：續約後 $${payrollAfter.toLocaleString('en-US')} 超過上限 $${BALANCE.staff.teamSalaryCap.toLocaleString('en-US')}`],
      detail: '',
    };
  }
  staff.salary = newSalary;
  staff.contractYearsRemaining += input.years;
  const detail = `與${STAFF_ROLE_ZH[staff.role]} ${staff.name} 續約 ${input.years} 年（年薪 $${newSalary.toLocaleString('en-US')}，合約剩 ${staff.contractYearsRemaining} 年）`;
  g.staff?.userActions.push(detail);
  recordGuidedHistory(league, 'staff', 'extend', detail);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

export function guidedFireStaff(
  league: League, staffId: string,
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const staff = staffOfTeam(league, league.userTeamId).find((s) => s.id === staffId);
  const r = fireStaff(league, league.userTeamId, staffId, league.season.currentDate);
  if (!r.ok) return { ok: false, violations: r.violations, detail: '' };
  const detail = `解雇${staff ? STAFF_ROLE_ZH[staff.role] : ''} ${staff?.name ?? staffId}（買斷 $${(r.buyoutPaid ?? 0).toLocaleString('en-US')} 計入死錢）`;
  g.staff?.userActions.push(detail);
  recordGuidedHistory(league, 'staff', 'fire', detail);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

export function guidedHireStaff(
  league: League, staffId: string,
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const r = hireStaff(league, league.userTeamId, staffId, league.season.currentDate);
  if (!r.ok || !r.staff) return { ok: false, violations: r.violations, detail: '' };
  if (r.staff.contractYearsRemaining <= 0) r.staff.contractYearsRemaining = 2;
  const detail = `聘用${STAFF_ROLE_ZH[r.staff.role]} ${r.staff.name}（年薪 $${r.staff.salary.toLocaleString('en-US')}）`;
  g.staff?.userActions.push(detail);
  recordGuidedHistory(league, 'staff', 'hire', detail);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

/**
 * 處理職員挖角：加薪留人（至少匹配出價、遵守職員薪資上限）或放人
 * （職員轉隊，挖角隊支付現金補償入帳：dynasty.cashCompensationTotal
 * 與 transaction.cashUsd，補償不計薪資帽）。
 */
export function guidedResolveStaffPoach(
  league: League, offerId: string, keep: boolean, matchSalary?: number,
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const offer = g.staff?.poachOffers.find((o) => o.id === offerId);
  if (!offer) return { ok: false, violations: ['找不到這筆挖角出價'], detail: '' };
  if (offer.status !== 'pending') {
    return { ok: false, violations: ['此挖角出價已處理過（不可重抽）'], detail: '' };
  }
  const staff = staffOfTeam(league, league.userTeamId).find((s) => s.id === offer.staffId);
  if (!staff) return { ok: false, violations: ['該職員已不在你的球隊'], detail: '' };
  if (keep) {
    const salary = Math.max(offer.offeredSalary, matchSalary ?? offer.offeredSalary);
    const payrollAfter = teamStaffPayroll(league, league.userTeamId) - staff.salary + salary;
    if (payrollAfter > BALANCE.staff.teamSalaryCap) {
      return {
        ok: false,
        violations: [`職員薪資上限不足：留人後 $${payrollAfter.toLocaleString('en-US')} 超過上限 $${BALANCE.staff.teamSalaryCap.toLocaleString('en-US')}，無法加薪留人`],
        detail: '',
      };
    }
    staff.salary = salary;
    staff.contractYearsRemaining = Math.max(staff.contractYearsRemaining, offer.offeredYears);
    offer.status = 'kept';
    offer.resolvedSalary = salary;
    const detail = `加薪留住${STAFF_ROLE_ZH[staff.role]} ${staff.name}（年薪 $${salary.toLocaleString('en-US')}）`;
    g.staff?.userActions.push(detail);
    recordGuidedHistory(league, 'staff', 'poachKept', detail);
    syncGuidedWeakMaps(league);
    return { ok: true, violations: [], detail };
  }
  // 放人：挖角隊先解雇同職位現任者，再接手職員；補償入帳。
  const fromTeam = findTeam(league, offer.fromTeamId)!;
  const userTeam = findTeam(league, league.userTeamId)!;
  const incumbent = staffByRole(league, offer.fromTeamId, offer.role);
  if (incumbent) fireStaff(league, offer.fromTeamId, incumbent.id, league.season.currentDate);
  userTeam.staffIds = (userTeam.staffIds ?? []).filter((id) => id !== staff.id);
  staff.teamId = offer.fromTeamId;
  staff.salary = offer.offeredSalary;
  staff.contractYearsRemaining = offer.offeredYears;
  staff.hiredOn = league.season.currentDate;
  fromTeam.staffIds = [...(fromTeam.staffIds ?? []), staff.id];
  league.staffMarket = (league.staffMarket ?? []).filter((s) => s.id !== staff.id);
  offer.status = 'released';
  if (league.dynasty) {
    league.dynasty.cashCompensationTotal =
      (league.dynasty.cashCompensationTotal ?? 0) + offer.compensation;
  }
  const txn = recordPersonnelMove(league, {
    type: 'signing',
    teamIds: [offer.fromTeamId, league.userTeamId],
    playerIds: [],
    description: `${teamNameZh(league, offer.fromTeamId)}挖角${STAFF_ROLE_ZH[staff.role]} ${staff.name}，支付${teamNameZh(league, league.userTeamId)}現金補償 $${offer.compensation.toLocaleString('en-US')}`,
    date: league.season.currentDate,
  });
  txn.cashUsd = offer.compensation;
  const detail = `放行${STAFF_ROLE_ZH[staff.role]} ${staff.name} 前往${teamNameZh(league, offer.fromTeamId)}，收到現金補償 $${offer.compensation.toLocaleString('en-US')}`;
  g.staff?.userActions.push(detail);
  recordGuidedHistory(league, 'staff', 'poachReleased', detail);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

// ------------------------------------------------------------------ 樂透

function settleLottery(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.lottery) return;
  setGuidedDate(league, '06-21');
  const draftYear = g.seasonYear;
  const rng = nextGuidedRng(league, 'lottery');
  if ((league.prospects ?? []).length === 0 || league.draftClassMeta?.year !== draftYear) {
    const cls = generateDraftClass(draftYear, rng, { blockedNames: league.players });
    league.prospects = cls.prospects;
    league.draftClassMeta = { year: draftYear, classStrength: cls.classStrength, label: cls.classLabel };
  }
  league.draftScoutState = { ...(league.draftScoutState ?? defaultScoutState()), daysToDraft: 30 };
  rebuildExpiredDraftPicks(league, draftYear);
  if (!league.draftLottery || league.draftLottery.year !== draftYear) {
    league.draftLottery = drawLottery(league, createLotteryRng(rng), {
      year: draftYear, date: league.season.currentDate,
    });
    league.lotteryReveal = { year: draftYear, revealedCount: 0 };
  }
  lockScoutSnapshot(league, league.season.currentDate);
  const order = buildDraftOrder(league, league.draftLottery, rng);
  settleDraftPicksForSeason(league, draftYear, { draftOrder: order.slotByTeam, draftOpen: true });
  league.season.phase = 'draft';
  g.settled.lottery = true;
  recordGuidedHistory(league, 'lottery', 'draw', `${draftYear} 樂透已抽出，待逐一揭曉`);
  syncGuidedWeakMaps(league);
}

export function guidedLotteryView(league: League) {
  return publicLotteryView(league);
}

export function guidedRevealLotteryNext(
  league: League,
): { ok: boolean; violations: string[]; pick?: number; teamId?: string; revealedCount: number } {
  requireGuidedState(league);
  const r = revealLotteryNext(league);
  if (!r) {
    return {
      ok: false, violations: ['樂透已全部揭曉或尚未抽籤'],
      revealedCount: lotteryRevealCount(league),
    };
  }
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], pick: r.pick, teamId: r.teamId, revealedCount: r.revealedCount };
}

// ------------------------------------------------------------------ 選秀

/**
 * 選秀交易提案過期清理（階段 10）：提案在選秀開始時生成，但玩家
 * 快轉選秀後，提案涉及的順位可能已被使用（已選人）或持有者已變。
 * 舊版提案仍以 pending 顯示（BKN 用已選人的第 36 順位來換）。
 * 本函式把涉及已用／沒收順位、或選秀權已非 held／tradeable／
 * 持有者不符的 pending 提案標為 expired；選人、快轉、檢視與
 * 接受提案前皆呼叫。回傳本次過期筆數。
 */
export function expireStaleDraftTradeOffers(league: League): number {
  const g = league.guidedOffseason;
  const state = league.draftState;
  if (!g?.draft || !state) return 0;
  const usedPickIds = new Set<string>();
  for (let i = 0; i < Math.min(state.nextPickIndex, state.slots.length); i++) {
    const slot = state.slots[i]!;
    if (slot.pickId) usedPickIds.add(slot.pickId);
  }
  const pickById = new Map((league.draftPicks ?? []).map((p) => [p.id, p]));
  let expired = 0;
  for (const offer of g.draft.tradeOffers) {
    if (offer.status !== 'pending') continue;
    const ids = [...(offer.proposal.fromPicks ?? []), ...(offer.proposal.toPicks ?? [])];
    const stale = ids.some((id) => {
      if (usedPickIds.has(id)) return true;
      const pick = pickById.get(id);
      if (!pick) return true;
      if (pick.status !== 'held' || pick.tradeable === false) return true;
      const owner = (offer.proposal.fromPicks ?? []).includes(id)
        ? offer.proposal.fromTeamId : offer.proposal.toTeamId;
      return pick.currentTeamId !== owner;
    });
    if (stale) { offer.status = 'expired'; expired += 1; }
  }
  return expired;
}

function generateDraftTradeOffers(league: League): void {
  const g = requireGuidedState(league);
  if (!g.draft || g.draft.tradeOffers.length > 0) return;
  const state = league.draftState;
  if (!state) return;
  const rng = nextGuidedRng(league, 'draft-trade-offers');
  if (!rng.chance(BALANCE.guided.draftTradeOfferChance)) return;
  // 階段 9B 修正回合：舊版只試「AI 較前首輪換玩家首輪＋玩家未來次輪」
  // 一種形狀，且未先篩可交易選秀權（有條件持有者 tradeable=false，
  // validateTrade 必擋）——20 季提案恆為 0。新版多形狀逐一嘗試，
  // 只用 held 且 tradeable 的選秀權，每屆至多 draftTradeOfferMax 筆。
  const pickById = new Map((league.draftPicks ?? []).map((p) => [p.id, p]));
  // 階段 10：已選人的順位（nextPickIndex 之前）一律不可交易，
  // 即使舊存檔 tradeable 未關閉亦然。
  const usedSlotIndexes = new Set(
    state.slots.slice(0, state.nextPickIndex).map((s) => s.pick),
  );
  const slotTradeable = (s: (typeof state.slots)[number]): boolean => {
    if (!s.pickId || s.forfeited || usedSlotIndexes.has(s.pick)) return false;
    const pick = pickById.get(s.pickId);
    return !!pick && pick.status === 'held' && pick.tradeable !== false
      && pick.currentTeamId === s.holderTeamId;
  };
  const userSlots = state.slots.filter(
    (s) => s.holderTeamId === league.userTeamId && slotTradeable(s));
  const futureSecondOf = (teamId: string) => (league.draftPicks ?? [])
    .filter((p) => p.currentTeamId === teamId && p.status === 'held'
      && p.tradeable !== false && p.round === 2 && p.season > g.seasonYear)
    .sort((a, b) => a.season - b.season || (a.id < b.id ? -1 : 1))[0];
  const userFutureSecond = futureSecondOf(league.userTeamId);
  const candidates: Array<{ proposal: TradeProposal; explanation: string }> = [];
  // 形狀 D：玩家當屆無順位時，AI 以當屆次輪後段順位換玩家未來次輪籤。
  if (userSlots.length === 0 && userFutureSecond) {
    for (const aiSlot of state.slots.filter(
      (s) => s.holderTeamId !== league.userTeamId && s.round === 2
        && s.pick >= 40 && slotTradeable(s))) {
      candidates.push({
        proposal: {
          fromTeamId: aiSlot.holderTeamId, toTeamId: league.userTeamId,
          fromPlayers: [], toPlayers: [],
          fromPicks: [aiSlot.pickId!],
          toPicks: [userFutureSecond.id],
        },
        explanation: `${teamNameZh(league, aiSlot.holderTeamId)}提議以第 ${aiSlot.pick} 順位交換你的`
          + `${userFutureSecond.season} 年次輪籤`,
      });
    }
  }
  for (const userSlot of userSlots) {
    const aiSlots = state.slots.filter(
      (s) => s.holderTeamId !== league.userTeamId && s.round === userSlot.round
        && slotTradeable(s));
    // 形狀 A：AI 較前順位換玩家較後順位＋玩家未來次輪（玩家往上換）。
    for (const aiSlot of aiSlots.filter((s) => s.pick < userSlot.pick)
      .sort((a, b) => b.pick - a.pick)) {
      candidates.push({
        proposal: {
          fromTeamId: aiSlot.holderTeamId, toTeamId: league.userTeamId,
          fromPlayers: [], toPlayers: [],
          fromPicks: [aiSlot.pickId!],
          toPicks: userFutureSecond
            ? [userSlot.pickId!, userFutureSecond.id] : [userSlot.pickId!],
        },
        explanation: `${teamNameZh(league, aiSlot.holderTeamId)}提議以第 ${aiSlot.pick} 順位交換你的第 ${userSlot.pick} 順位`
          + (userFutureSecond ? `＋${userFutureSecond.season} 年次輪籤` : ''),
      });
    }
    // 形狀 B：AI 較後順位＋AI 未來次輪換玩家較前順位（玩家往下換補籤）。
    for (const aiSlot of aiSlots.filter((s) => s.pick > userSlot.pick)
      .sort((a, b) => a.pick - b.pick)) {
      const aiFutureSecond = futureSecondOf(aiSlot.holderTeamId);
      if (!aiFutureSecond && aiSlot.pick - userSlot.pick > 3) continue;
      candidates.push({
        proposal: {
          fromTeamId: aiSlot.holderTeamId, toTeamId: league.userTeamId,
          fromPlayers: [], toPlayers: [],
          fromPicks: aiFutureSecond
            ? [aiSlot.pickId!, aiFutureSecond.id] : [aiSlot.pickId!],
          toPicks: [userSlot.pickId!],
        },
        explanation: `${teamNameZh(league, aiSlot.holderTeamId)}提議以第 ${aiSlot.pick} 順位`
          + (aiFutureSecond ? `＋${aiFutureSecond.season} 年次輪籤` : '')
          + `交換你的第 ${userSlot.pick} 順位`,
      });
    }
  }
  // 確定性洗牌後逐一驗證，取前 draftTradeOfferMax 筆合法提案
  // （同隊至多一筆、同一玩家順位至多被一筆提案涉及）。
  const shuffled = candidates
    .map((c) => ({ c, key: rng.next() }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.c);
  const usedTeams = new Set<string>();
  const usedUserPicks = new Set<string>();
  for (const { proposal, explanation } of shuffled) {
    if (g.draft.tradeOffers.length >= BALANCE.guided.draftTradeOfferMax) break;
    if (usedTeams.has(proposal.fromTeamId)) continue;
    if ((proposal.toPicks ?? []).some((id) => usedUserPicks.has(id))) continue;
    // 第二筆提案機率減半，避免每屆都洗版（參考頻率每屆 0–3 次）。
    if (g.draft.tradeOffers.length >= 1 && !rng.chance(0.5)) continue;
    const check = validateTrade(league, proposal, league.season.currentDate);
    if (!check.ok) continue;
    const offer = {
      id: `draft-trade:${g.seasonYear}:${proposal.fromTeamId}:${(proposal.fromPicks ?? []).join('+')}-for-${(proposal.toPicks ?? []).join('+')}`,
      fromTeamId: proposal.fromTeamId,
      proposal: structuredClone(proposal),
      explanation,
      status: 'pending' as const,
    };
    g.draft.tradeOffers.push(offer);
    usedTeams.add(proposal.fromTeamId);
    for (const id of proposal.toPicks ?? []) usedUserPicks.add(id);
    addGuidedNotification(league, {
      id: `notif:${offer.id}`,
      kind: 'draftTradeOffer',
      date: league.season.currentDate,
      title: `${teamNameZh(league, proposal.fromTeamId)}提出選秀順位交易`,
      detail: explanation,
      playerId: null, teamId: proposal.fromTeamId,
    });
  }
}

function settleDraftSetup(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.draftSetup) return;
  setGuidedDate(league, '06-25');
  const draftYear = g.seasonYear;
  const rng = nextGuidedRng(league, 'draft');
  const aiTrades = runDraftDayAiTrades(league, league.season.currentDate, rng);
  const order = buildDraftOrder(league, league.draftLottery!, rng);
  const { slots } = buildDraftSlots(league, draftYear, order);
  const state = createDraftState(draftYear, league.season.currentDate, slots);
  state.aiDraftDayTrades = aiTrades.executed.length;
  league.draftState = state;
  league.season.phase = 'draft';
  g.draft = {
    aiDraftDayTrades: aiTrades.executed.length,
    tradeOffers: [],
    signedRound1: 0, signedRound2: 0, rightsHeld: 0, undraftedToMarket: 0,
    userPicks: [],
  };
  generateDraftTradeOffers(league);
  g.settled.draftSetup = true;
  recordGuidedHistory(league, 'draft', 'setup',
    `選秀大會開始（AI 選秀日交易 ${aiTrades.executed.length} 筆）`);
  syncGuidedWeakMaps(league);
}

export interface GuidedDraftView {
  year: number;
  currentPick: number | null;
  currentTeamId: string | null;
  isUserPick: boolean;
  done: boolean;
  results: NonNullable<League['draftState']>['results'];
  userUpcomingPicks: number[];
  tradeOffers: NonNullable<GuidedOffseasonState['draft']>['tradeOffers'];
  /** 玩家球探視圖（只含估計值）依評估排序的前 30 名未選新秀。 */
  availableProspects: Array<{
    prospectId: string; name: string; position: string;
    estimatedOverall: number; overallRange: [number, number];
    estimatedPotential: number; potentialRange: [number, number];
  }>;
  pendingSecondRoundDecisions: Array<{ playerId: string; name: string; pick: number }>;
}

function pendingSecondRoundDecisions(league: League): GuidedDraftView['pendingSecondRoundDecisions'] {
  const g = requireGuidedState(league);
  const state = league.draftState;
  if (!state || !isDraftDone(state) || g.settled.draftFinalized) return [];
  const out: GuidedDraftView['pendingSecondRoundDecisions'] = [];
  for (const r of state.results) {
    if (r.round !== 2 || r.teamId !== league.userTeamId) continue;
    const player = findPlayer(league, `p-${r.prospectId}`);
    if (player && player.draftRights && player.teamId === league.userTeamId && !findContract(league, player.id)) {
      out.push({ playerId: player.id, name: r.name, pick: r.pick });
    }
  }
  return out;
}

export function guidedDraftView(league: League): GuidedDraftView {
  expireStaleDraftTradeOffers(league);
  const g = requireGuidedState(league);
  const state = league.draftState;
  const slot = state ? currentPick(state) : null;
  const taken = new Set((state?.results ?? []).map((r) => r.prospectId));
  const views = teamViewsForDraft(league, league.userTeamId)
    .filter((v) => !taken.has(v.id))
    .sort((a, b) => b.estimatedOverall - a.estimatedOverall)
    .slice(0, 30)
    .map((v) => ({
      prospectId: v.id, name: v.name, position: v.position,
      estimatedOverall: v.estimatedOverall, overallRange: v.overallRange,
      estimatedPotential: v.estimatedPotential, potentialRange: v.potentialRange,
    }));
  return {
    year: g.seasonYear,
    currentPick: slot?.pick ?? null,
    currentTeamId: slot?.holderTeamId ?? null,
    isUserPick: slot?.holderTeamId === league.userTeamId,
    done: state ? isDraftDone(state) : false,
    results: structuredClone(state?.results ?? []),
    userUpcomingPicks: (state?.slots ?? [])
      .slice(state?.nextPickIndex ?? 0)
      .filter((s) => s.holderTeamId === league.userTeamId && !s.forfeited)
      .map((s) => s.pick),
    tradeOffers: structuredClone(g.draft?.tradeOffers ?? []),
    availableProspects: views,
    pendingSecondRoundDecisions: pendingSecondRoundDecisions(league),
  };
}

export function guidedMakeDraftPick(
  league: League, prospectId: string,
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const state = league.draftState;
  if (!state) return { ok: false, violations: ['選秀尚未開始'], detail: '' };
  const slot = currentPick(state);
  if (!slot) return { ok: false, violations: ['選秀已結束'], detail: '' };
  if (slot.holderTeamId !== league.userTeamId) {
    return { ok: false, violations: [`目前是第 ${slot.pick} 順位（${teamNameZh(league, slot.holderTeamId)}），不是你的順位`], detail: '' };
  }
  const result = makePick(league, state, prospectId, { date: league.season.currentDate });
  if (!result) return { ok: false, violations: ['該新秀已被選走或不存在'], detail: '' };
  g.draft?.userPicks.push({ pick: result.pick, prospectId, name: result.name });
  expireStaleDraftTradeOffers(league);
  const detail = `第 ${result.pick} 順位選中 ${result.name}（球探評估 ${result.estimatedOverall}，潛力 ${result.estimatedPotential}）`;
  recordGuidedHistory(league, 'draft', 'userPick', detail);
  maybeFinalizeDraft(league);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

/** 快轉到下一個玩家順位（AI 順位自動選完）。 */
export function guidedFastForwardDraft(
  league: League,
): { ok: boolean; violations: string[]; picksMade: number; stoppedAtUserPick: boolean } {
  requireGuidedState(league);
  const state = league.draftState;
  if (!state) return { ok: false, violations: ['選秀尚未開始'], picksMade: 0, stoppedAtUserPick: false };
  const rng = nextGuidedRng(league, 'draft-fastforward');
  const r = fastForwardToNextUserPick(league, state, rng, league.userTeamId);
  expireStaleDraftTradeOffers(league);
  maybeFinalizeDraft(league);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], picksMade: r.picks.length, stoppedAtUserPick: r.stoppedAtUserPick };
}

/** AI 代選目前順位（玩家順位亦可代選）。 */
export function guidedAutoPickDraft(
  league: League,
): { ok: boolean; violations: string[]; detail: string } {
  requireGuidedState(league);
  const state = league.draftState;
  if (!state || isDraftDone(state)) return { ok: false, violations: ['選秀已結束'], detail: '' };
  const rng = nextGuidedRng(league, 'draft-autopick');
  const r = autoPickCurrent(league, state, rng);
  expireStaleDraftTradeOffers(league);
  maybeFinalizeDraft(league);
  syncGuidedWeakMaps(league);
  return {
    ok: true, violations: [],
    detail: r ? `第 ${r.pick} 順位${teamNameZh(league, r.teamId)}選中 ${r.name}` : '順位已跳過（沒收）',
  };
}

export function guidedResolveDraftTradeOffer(
  league: League, offerId: string, accept: boolean,
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const offer = g.draft?.tradeOffers.find((o) => o.id === offerId);
  if (!offer) return { ok: false, violations: ['找不到這筆選秀交易提案'], detail: '' };
  expireStaleDraftTradeOffers(league);
  if (offer.status === 'expired') {
    return { ok: false, violations: ['此提案涉及的順位已被使用或持有者已變，提案已過期'], detail: '' };
  }
  if (offer.status !== 'pending') {
    return { ok: false, violations: ['此提案已處理過（不可重抽）'], detail: '' };
  }
  if (!accept) {
    offer.status = 'rejected';
    syncGuidedWeakMaps(league);
    return { ok: true, violations: [], detail: `拒絕${teamNameZh(league, offer.fromTeamId)}的順位交易提案` };
  }
  const state = league.draftState;
  if (!state) return { ok: false, violations: ['選秀尚未開始'], detail: '' };
  const r = applyDraftDayTrade(league, state, structuredClone(offer.proposal), league.season.currentDate);
  if (!r.ok) return { ok: false, violations: r.violations, detail: '' };
  offer.status = 'accepted';
  recordGuidedHistory(league, 'draft', 'tradeAccepted', offer.explanation);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail: `接受順位交易：${offer.explanation}` };
}

/** 玩家次輪新秀簽約／保留簽約權決定（選秀後待辦，不可遺失）。 */
export function guidedResolveSecondRoundPick(
  league: League, playerId: string, sign: boolean,
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const player = findPlayer(league, playerId);
  if (!player || player.draftRights?.teamId !== league.userTeamId) {
    return { ok: false, violations: ['該球員不是你的次輪待決新秀'], detail: '' };
  }
  if (sign) {
    const signed = signSecondRound(league, player, g.seasonYear, { date: league.season.currentDate });
    if (!signed) return { ok: false, violations: ['簽約失敗（名單可能已滿休賽期上限）'], detail: '' };
    if (g.draft) g.draft.signedRound2 += 1;
  } else {
    holdDraftRights(league, player, g.seasonYear, { date: league.season.currentDate });
    if (g.draft) g.draft.rightsHeld += 1;
  }
  const detail = sign
    ? `簽下次輪新秀 ${displayName(player)}（2 年底薪）`
    : `保留 ${displayName(player)} 簽約權`;
  recordGuidedHistory(league, 'draft', 'secondRound', detail);
  maybeFinalizeDraft(league);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

/**
 * 選秀完成結算（冪等）：首輪全簽、AI 次輪依球探門檻簽／保留權利、
 * 玩家次輪待決清單（未決前不 finalize）、落選者進自由市場、歸檔。
 */
function maybeFinalizeDraft(league: League, autoUserSecondRound = false): void {
  const g = requireGuidedState(league);
  const state = league.draftState;
  if (!state || !isDraftDone(state) || g.settled.draftFinalized) return;
  if (!g.settled.draftSignings) {
    const scoutState = league.draftScoutState ?? defaultScoutState();
    let signed1 = 0;
    let signed2 = 0;
    let rights = 0;
    for (const r of state.results) {
      const player = findPlayer(league, `p-${r.prospectId}`);
      const prospect = (league.prospects ?? []).find((p) => p.id === r.prospectId);
      if (!player || !prospect) continue;
      if (r.round === 1) {
        if (signRookieScale(league, player, r.pick, g.seasonYear, { date: league.season.currentDate })) signed1 += 1;
      } else if (r.teamId === league.userTeamId && !autoUserSecondRound) {
        continue; // 玩家次輪待決（pendingSecondRoundDecisions）
      } else {
        const view = teamViewsForDraft(league, r.teamId).find((v) => v.id === r.prospectId);
        if ((view?.estimatedOverall ?? 0) >= BALANCE.draft.secondRoundSignEstimateThreshold) {
          if (signSecondRound(league, player, g.seasonYear, { date: league.season.currentDate })) signed2 += 1;
          else { holdDraftRights(league, player, g.seasonYear, { date: league.season.currentDate }); rights += 1; }
        } else {
          holdDraftRights(league, player, g.seasonYear, { date: league.season.currentDate });
          rights += 1;
        }
      }
      void scoutState;
    }
    if (g.draft) {
      g.draft.signedRound1 = signed1;
      g.draft.signedRound2 += signed2;
      g.draft.rightsHeld += rights;
    }
    g.settled.draftSignings = true;
  }
  if (pendingSecondRoundDecisions(league).length > 0) return;
  // 落選者進自由市場（夏季聯賽前先入池，FA 關可簽）。
  const rng = nextGuidedRng(league, 'draft-undrafted');
  const draftedIds = new Set(state.results.map((r) => r.prospectId));
  let undrafted = 0;
  for (const prospect of (league.prospects ?? []).filter((p) => !draftedIds.has(p.id))) {
    if (findPlayer(league, `p-${prospect.id}`)) continue;
    const player = prospectToPlayer(prospect, {
      teamId: 'FA', pick: 0, playerId: `p-${prospect.id}`, date: league.season.currentDate,
    });
    player.teamId = null;
    player.pool = 'freeAgent';
    player.draftPick = null;
    player.isUndraftedRookie = true;
    if (rng.chance(BALANCE.draft.undraftedGemChance)) {
      player.truePotentialCeiling = Math.min(
        player.truePotentialCeiling + BALANCE.draft.undraftedGemCeilingBonus,
        BALANCE.draft.ceilingMax,
      );
    }
    player.dataNotes = `${prospect.draftYear} 選秀落選新秀（${prospect.dataSource === 'real' ? '真實預測名單' : '隨機生成'}），可簽底薪合約`;
    league.players.push(player);
    undrafted += 1;
  }
  if (g.draft) g.draft.undraftedToMarket = undrafted;
  // 新秀成長補結算：原 offseason 路徑選秀在成長結算之前，當屆新秀（含落選者）
  // 會吃到當年成長；guided 退休關在選秀之前結算成長，若不補，每屆新秀永久少
  // 一年成長、聯盟均值逐年下滑（階段 9B 校準後段崩落根因）。此處對當屆新秀
  // 補跑同一次成長（冪等旗標 settled.rookieGrowth，讀檔不重抽），
  // 訓練設定比照 autoSetTraining（AI 隊自動、玩家隊保留手動）。
  // 階段 9B 修正回合：補結算前先同步上場時間——原路徑 applyOffseasonGrowth
  // 在成長前 syncTargetMinutesFromRotation，新秀拿到輪替分鐘；guided 補結算
  // 若直接 applyPlayerGrowth，prospectToPlayer 寫的 targetMinutes=0 使新秀
  // 成長係數恆 ×0.5，每屆永久少約 1–2 點，20 季聯盟均值掉到 75.2–75.6
  // （診斷：年輕球員均值 76.8→73.0，階段 9 路徑同期約 75.5）。
  if (!g.settled.rookieGrowth) {
    syncTargetMinutesFromRotation(league);
    const growthRng = nextGuidedRng(league, 'rookie-growth');
    const report = (league.growthReports ?? []).find((r) => r.season === g.seasonYear);
    for (const player of league.players) {
      if (player.draftYear !== g.seasonYear || player.retired) continue;
      if (player.teamId && player.teamId !== league.userTeamId) {
        player.trainingFocus = autoTrainingFocusFor(player);
        player.trainingIntensity = autoTrainingIntensityFor(player, growthRng);
      }
      const entry = applyPlayerGrowth(player, league, growthRng);
      if (entry && report) report.entries.push(entry);
    }
    g.settled.rookieGrowth = true;
  }
  // AI 隊名單超編裁員（休賽期 21 人上限；玩家隊除外）。
  for (const team of league.teams) {
    if (team.id === league.userTeamId) continue;
    trimTeamToOffseasonLimit(league, team, league.season.currentDate);
  }
  // 歸檔（夏季聯賽數據於 summerLeague 關補上）；prospects 保留到夏季聯賽後清空。
  const existing = (league.draftHistory ?? []).find((d) => d.year === g.seasonYear);
  if (!existing && league.draftLottery) {
    league.draftHistory = [...(league.draftHistory ?? []), {
      year: g.seasonYear,
      date: state.date,
      lottery: league.draftLottery,
      results: state.results,
      summerLeague: [],
    }];
  }
  revealLotteryAll(league);
  for (const offer of g.draft?.tradeOffers ?? []) {
    if (offer.status === 'pending') offer.status = 'expired';
  }
  league.season.phase = 'offseason';
  g.settled.draftFinalized = true;
  recordGuidedHistory(league, 'draft', 'finalize',
    `選秀完成：首輪簽約 ${g.draft?.signedRound1 ?? 0}、次輪簽約 ${g.draft?.signedRound2 ?? 0}、保留權利 ${g.draft?.rightsHeld ?? 0}、落選進市場 ${undrafted}`);
}

// ------------------------------------------------------------------ 選項

function settleOptions(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.options) return;
  setGuidedDate(league, '06-27');
  ensureOffseasonSnapshot(league);
  const rng = nextGuidedRng(league, 'options');
  const result = processExpiringContracts(league, rng, {
    scope: 'options', autoPlayerOptions: true,
  });
  g.options = { decisions: structuredClone(result.decisions) };
  for (const d of result.decisions) {
    if (d.teamId !== league.userTeamId) continue;
    if (d.action !== 'optIn' && d.action !== 'optOut') continue;
    const player = findPlayer(league, d.playerId);
    addGuidedNotification(league, {
      id: `notif:playerOption:${g.seasonYear}:${d.playerId}`,
      kind: 'playerOption',
      date: league.season.currentDate,
      title: `${player ? displayName(player) : '未知球員'} 球員選項決定`,
      detail: d.detail,
      playerId: d.playerId, teamId: d.teamId,
    });
  }
  g.settled.options = true;
  recordGuidedHistory(league, 'options', 'settle',
    `選項處理：自動決定 ${result.decisions.length} 項，待玩家決定 ${result.pending.length} 項`);
  syncGuidedWeakMaps(league);
}

export function guidedOptionsView(league: League) {
  const g = requireGuidedState(league);
  return {
    pending: pendingOfKind(league, ['teamOption']).map((d) => {
      const player = findPlayer(league, d.playerId);
      const contract = findContract(league, d.playerId);
      return {
        ...d,
        playerName: player ? displayName(player) : d.playerId,
        overall: player?.overall ?? 0,
        salary: contract ? contractCurrentSalary(contract) : 0,
        marketValue: player ? expectedSalary(player, g.seasonYear) : 0,
      };
    }),
    decisions: structuredClone(g.options?.decisions ?? []),
  };
}

/** 玩家決定自家球隊選項（執行／放棄）。 */
export function guidedResolveTeamOption(
  league: League, playerId: string, pickUp: boolean,
): { ok: boolean; violations: string[]; detail: string } {
  requireGuidedState(league);
  const pending = pendingOfKind(league, ['teamOption']).find((d) => d.playerId === playerId);
  if (!pending) return { ok: false, violations: ['該球員沒有待決的球隊選項'], detail: '' };
  const r = resolveUserExpiringDecision(
    league, pending, pickUp ? 'teamPickUp' : 'teamDecline',
    { rng: nextGuidedRng(league, 'option-resolve') },
  );
  syncGuidedWeakMaps(league);
  return { ok: r.ok, violations: r.violations, detail: r.detail };
}

// ------------------------------------------------------------------ 資格報價／到期合約

function settleQualifyingOffers(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.qualifyingOffers) return;
  setGuidedDate(league, '06-29');
  ensureOffseasonSnapshot(league);
  // 持有簽約權重新評估（剛選完那屆不推翻，見 processHeldDraftRights）。
  const rights = processHeldDraftRights(league, g.seasonYear, {
    date: league.season.currentDate,
    onlyBeforeDraftYear: g.seasonYear,
  });
  const rng = nextGuidedRng(league, 'qualifying-offers');
  const result = processExpiringContracts(league, rng, { scope: 'expiring' });
  g.qualifyingOffers = { decisions: structuredClone(result.decisions) };
  g.settled.qualifyingOffers = true;
  recordGuidedHistory(league, 'qualifyingOffers', 'settle',
    `到期處理：自動決定 ${result.decisions.length} 項，待玩家決定 ${result.pending.length} 項；`
    + `簽約權重評簽下 ${rights.signed.length}、失效 ${rights.expired.length}`);
  syncGuidedWeakMaps(league);
}

export function guidedQualifyingOffersView(league: League) {
  const g = requireGuidedState(league);
  return {
    pending: pendingOfKind(league, ['expiring']).map((d) => {
      const player = findPlayer(league, d.playerId);
      const contract = findContract(league, d.playerId);
      const demand = player ? extensionDemand(league, player) : null;
      return {
        ...d,
        playerName: player ? displayName(player) : d.playerId,
        overall: player?.overall ?? 0,
        age: player?.age ?? 0,
        prevSalary: contract ? contractCurrentSalary(contract) : 0,
        rfaEligible: player ? isRfaEligible(player, g.seasonYear) : false,
        askingAvg: demand?.askingAvg ?? 0,
        askingYears: demand?.askingYears ?? 0,
      };
    }),
    decisions: structuredClone(g.qualifyingOffers?.decisions ?? []),
  };
}

/**
 * 玩家決定到期球員：發資格報價（RFA）或放棄（成為自由球員）。
 * 續約走 guidedNegotiation（startGuidedNegotiation kind='extension'），
 * 簽約後 pending 自動對帳清除。不提前建立自由市場（FA 關才建）。
 */
export function guidedResolveExpiring(
  league: League, playerId: string, choice: 'qualifyingOffer' | 'renounce',
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const pending = pendingOfKind(league, ['expiring']).find((d) => d.playerId === playerId);
  if (!pending) return { ok: false, violations: ['該球員沒有待決的到期合約'], detail: '' };
  const player = findPlayer(league, playerId)!;
  const contract = findContract(league, playerId);
  const prevTeamId = player.teamId;
  const prevSalary = contract ? contractCurrentSalary(contract) : null;
  if (choice === 'qualifyingOffer' && !isRfaEligible(player, g.seasonYear)) {
    return { ok: false, violations: [`${displayName(player)}年資超過 3 年，不具 RFA 資格，不能發資格報價`], detail: '' };
  }
  const team = prevTeamId ? findTeam(league, prevTeamId) : undefined;
  if (team) team.rosterIds = team.rosterIds.filter((id) => id !== playerId);
  if (contract && league.contracts) {
    league.contracts = league.contracts.filter((c) => c.id !== contract.id);
  }
  player.teamId = null;
  player.pool = 'freeAgent';
  syncPlayerContractSnapshot(player, null);
  const qo = choice === 'qualifyingOffer'
    ? Math.max(
      minimumSalaryForSeason(yearsOfService(player, g.seasonYear), g.seasonYear),
      Math.round((prevSalary ?? 0) * 1.25),
    )
    : null;
  const s = exportOffseasonState(league);
  if (s) {
    if (!s.released.some((r) => r.playerId === playerId)) {
      s.released.push({
        playerId, prevTeamId, prevSalary,
        isRfa: choice === 'qualifyingOffer',
        qualifyingOffer: qo,
        renounced: choice === 'renounce',
      });
    }
    s.pending = s.pending.filter((d) => !(d.playerId === playerId && d.kind === 'expiring'));
    s.contractsDone = s.pending.length === 0;
    restoreOffseasonState(league, s);
  }
  const detail = choice === 'qualifyingOffer'
    ? `對 ${displayName(player)} 發出資格報價 $${(qo ?? 0).toLocaleString('en-US')}，成為受限自由球員`
    : `${displayName(player)} 合約到期未續約，成為自由球員`;
  recordGuidedHistory(league, 'qualifyingOffers', choice, detail);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

// ------------------------------------------------------------------ 自由市場

function settleFreeAgencySetup(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.freeAgencySetup) return;
  const startDate = guidedDate(g.seasonYear, '07-01');
  const signingOpensDate = addDays(startDate, BALANCE.guided.faMoratoriumDays);
  league.season.currentDate = startDate;
  league.season.phase = 'freeAgency';
  const offseason = getOffseasonState(league);
  const rng = nextGuidedRng(league, 'free-agency-setup');
  const fa = createFreeAgencyState(league, {
    rng,
    startDate,
    days: BALANCE.guided.faMarketDays,
    extraFreeAgents: (offseason?.released ?? []).map((f) => ({
      playerId: f.playerId,
      prevTeamId: f.prevTeamId,
      prevSalary: f.prevSalary,
      isRfa: f.isRfa,
      qualifyingOffer: f.qualifyingOffer,
      renounced: f.renounced,
    })),
  });
  fa.startDate = startDate;
  fa.maxDays = BALANCE.guided.faMarketDays;
  for (const f of offseason?.released ?? []) {
    if (f.isRfa && f.qualifyingOffer !== null && fa.players[f.playerId] && !fa.rfa[f.playerId]) {
      issueQualifyingOffer(fa, league, f.playerId);
    }
  }
  g.freeAgency = {
    startDate,
    moratoriumEndDate: addDays(signingOpensDate, -1),
    signingOpensDate,
    dayIndex: fa.dayIndex,
    closed: false,
    signedCount: 0,
    userTargetPlayerIds: [],
  };
  g.settled.freeAgencySetup = true;
  recordGuidedHistory(league, 'freeAgency', 'open',
    `自由市場開市（${startDate} 談判，${signingOpensDate} 起正式簽約）`);
  syncGuidedWeakMaps(league);
}

function faStateOrThrow(league: League): FreeAgencyState {
  const fa = getFreeAgencyState(league);
  if (!fa) throw new Error('自由球員市場尚未建立（請先進入自由市場關）');
  return fa;
}

function signingAllowedNow(league: League): boolean {
  const g = requireGuidedState(league);
  return !!g.freeAgency && league.season.currentDate >= g.freeAgency.signingOpensDate;
}

export type GuidedUserOfferStatusCode =
  | 'none' | 'considering' | 'offerSheetPendingMatch' | 'matched'
  | 'declined' | 'signedUser' | 'signedElsewhere' | 'withdrawnCooldown';

/** 玩家對某自由球員的出價狀態（階段 10：出價成功／失敗皆有明確狀態可查）。 */
export interface GuidedUserOfferStatus {
  playerId: string;
  playerName: string;
  /** 出價是否已登記進市場（fa.offers 含玩家隊報價）。 */
  registered: boolean;
  statusCode: GuidedUserOfferStatusCode;
  statusText: string;
  years: number | null;
  avgAnnual: number | null;
  annualSalaries: number[];
  exception: ExceptionKind | null;
  isRfa: boolean;
  isOfferSheet: boolean;
  originalTeamId: string | null;
  submittedDayIndex: number | null;
  /** 球員考慮期：預定決定日（市場 dayIndex）與距今市場天數。 */
  decisionDay: number | null;
  considerationDaysLeft: number | null;
  /** RFA 原球隊配對期限（市場 dayIndex 與日期；非 RFA 為 null）。 */
  matchDeadlineDay: number | null;
  matchDeadlineDate: string | null;
  signingOpensDate: string;
  offerCount: number;
}

/**
 * 查詢玩家對某球員的出價目前狀態（階段 10 修 RFA 出價無回饋）：
 * 已登記金額／年限／例外、考慮期、RFA 配對期限一律可查；無出價
 * 時 registered=false 並說明原因（未出價／撤回冷卻中）。
 */
export function guidedUserOfferStatus(
  league: League, playerId: string,
): GuidedUserOfferStatus {
  const g = requireGuidedState(league);
  const fa = faStateOrThrow(league);
  const player = findPlayer(league, playerId);
  const entry = fa.players[playerId];
  const rfa = fa.rfa[playerId];
  const offers = fa.offers[playerId] ?? [];
  const mine = offers.find((o) => o.teamId === league.userTeamId);
  const signingOpensDate = g.freeAgency?.signingOpensDate ?? '';
  const base: GuidedUserOfferStatus = {
    playerId,
    playerName: player ? displayName(player) : playerId,
    registered: !!mine,
    statusCode: 'none',
    statusText: '尚未出價',
    years: mine?.years ?? null,
    avgAnnual: mine?.avgAnnual ?? null,
    annualSalaries: mine ? [...mine.annualSalaries] : [],
    exception: mine?.exception ?? null,
    isRfa: !!entry?.isRfa || !!rfa,
    isOfferSheet: !!rfa && rfa.offerSheet?.teamId === league.userTeamId,
    originalTeamId: rfa?.originalTeamId ?? entry?.prevTeamId ?? null,
    submittedDayIndex: mine?.dayIndex ?? null,
    decisionDay: entry?.decisionDay ?? null,
    considerationDaysLeft: entry
      ? Math.max(0, entry.decisionDay - fa.dayIndex) : null,
    matchDeadlineDay: rfa?.offerSheet ? rfa.matchDeadlineDay : null,
    matchDeadlineDate: rfa?.offerSheet && g.freeAgency
      ? addDays(g.freeAgency.startDate, rfa.matchDeadlineDay) : null,
    signingOpensDate,
    offerCount: offers.length,
  };
  if (!mine) {
    const withdrawn = fa.withdrawnOffers?.[playerId];
    if (withdrawn && withdrawn.teamId === league.userTeamId
      && fa.dayIndex - withdrawn.dayIndex < BALANCE.guided.faWithdrawCooldownDays) {
      const left = BALANCE.guided.faWithdrawCooldownDays - (fa.dayIndex - withdrawn.dayIndex);
      return {
        ...base, statusCode: 'withdrawnCooldown',
        statusText: `已撤回出價，冷卻中（${left} 天後可再出價）`,
      };
    }
    return base;
  }
  if (entry?.decided) {
    return entry.signedTeamId === league.userTeamId
      ? { ...base, statusCode: 'signedUser', statusText: '已與你簽約' }
      : {
        ...base, statusCode: 'signedElsewhere',
        statusText: rfa?.matched === true
          ? `原球隊 ${rfa.originalTeamId} 已配對報價單，球員留隊`
          : `已與${teamNameZh(league, entry.signedTeamId)}簽約`,
      };
  }
  if (base.isOfferSheet && rfa?.matched === null) {
    return {
      ...base, statusCode: 'offerSheetPendingMatch',
      statusText: `報價單已登記，待原球隊 ${rfa.originalTeamId} 決定配對`
        + `（期限 ${base.matchDeadlineDate ?? `市場第 ${rfa.matchDeadlineDay} 天`}）`,
    };
  }
  if (base.isOfferSheet && rfa?.matched === true) {
    return { ...base, statusCode: 'matched', statusText: `原球隊 ${rfa.originalTeamId} 已配對` };
  }
  if (base.isOfferSheet && rfa?.matched === false) {
    return { ...base, statusCode: 'declined', statusText: `原球隊 ${rfa.originalTeamId} 未配對，球員將與你簽約` };
  }
  return {
    ...base, statusCode: 'considering',
    statusText: signingAllowedNow(league)
      ? `出價已登記，球員考慮中（預定市場第 ${entry?.decisionDay ?? '?'} 天決定）`
      : `出價已登記（moratorium 談判期，${signingOpensDate} 起才能正式簽約）`,
  };
}

export interface GuidedFreeAgencyView {
  date: string;
  dayIndex: number;
  phase: 'moratorium' | 'signing' | 'closed';
  signingOpensDate: string;
  userOffers: Array<{
    playerId: string; playerName: string; years: number; avgAnnual: number;
    status: string; statusCode: GuidedUserOfferStatusCode;
    exception: ExceptionKind | null; isOfferSheet: boolean;
    decisionDay: number | null; matchDeadlineDate: string | null;
    originalTeamId: string | null;
  }>;
  pendingRfaMatches: Array<{ playerId: string; playerName: string; offerTeamId: string; avgAnnual: number; matchDeadlineDay: number; matchDeadlineDate: string }>;
  topFreeAgents: Array<{
    playerId: string; name: string; overall: number; age: number; position: string;
    askingSalary: number; askingYears: number; prevTeamId: string | null; isRfa: boolean;
    offerCount: number; userHasOffer: boolean;
    userOfferStatusCode: GuidedUserOfferStatusCode;
  }>;
  signedCount: number;
  remainingCount: number;
}

export function guidedFreeAgencyView(league: League): GuidedFreeAgencyView {
  const g = requireGuidedState(league);
  const fa = faStateOrThrow(league);
  const userOffers: GuidedFreeAgencyView['userOffers'] = [];
  for (const [playerId, offers] of Object.entries(fa.offers)) {
    for (const o of offers) {
      if (o.teamId !== league.userTeamId) continue;
      const st = guidedUserOfferStatus(league, playerId);
      userOffers.push({
        playerId,
        playerName: st.playerName,
        years: o.years,
        avgAnnual: o.avgAnnual,
        status: st.statusText,
        statusCode: st.statusCode,
        exception: st.exception,
        isOfferSheet: st.isOfferSheet,
        decisionDay: st.decisionDay,
        matchDeadlineDate: st.matchDeadlineDate,
        originalTeamId: st.originalTeamId,
      });
    }
  }
  const topFreeAgents = listUnsignedFreeAgents(fa, league).slice(0, 30).map(({ player, entry }) => ({
    playerId: player.id,
    name: displayName(player),
    overall: player.overall,
    age: player.age,
    position: player.position,
    askingSalary: entry.askingSalary,
    askingYears: entry.askingYears,
    prevTeamId: entry.prevTeamId,
    isRfa: entry.isRfa,
    offerCount: (fa.offers[player.id] ?? []).length,
    userHasOffer: (fa.offers[player.id] ?? []).some((o) => o.teamId === league.userTeamId),
    userOfferStatusCode: guidedUserOfferStatus(league, player.id).statusCode,
  }));
  return {
    date: league.season.currentDate,
    dayIndex: fa.dayIndex,
    phase: fa.closed ? 'closed' : signingAllowedNow(league) ? 'signing' : 'moratorium',
    signingOpensDate: g.freeAgency?.signingOpensDate ?? '',
    userOffers,
    pendingRfaMatches: pendingRfaMatches(fa)
      .filter((r) => r.originalTeamId === league.userTeamId)
      .map((r) => {
        const player = findPlayer(league, r.playerId);
        return {
          playerId: r.playerId,
          playerName: player ? displayName(player) : r.playerId,
          offerTeamId: r.offerSheet?.teamId ?? '',
          avgAnnual: r.offerSheet?.avgAnnual ?? 0,
          matchDeadlineDay: r.matchDeadlineDay,
          matchDeadlineDate: g.freeAgency
            ? addDays(g.freeAgency.startDate, r.matchDeadlineDay) : '',
        };
      }),
    topFreeAgents,
    signedCount: Object.values(fa.players).filter((e) => e.decided).length,
    remainingCount: listUnsignedFreeAgents(fa, league).length,
  };
}

/**
 * 玩家出價（moratorium 期間可出價談判，7/6 前不成交；提高出價＝取代舊出價）。
 * 階段 10：未指定例外時依序試 Bird（自家）→ 薪資空間 → 全額中產 →
 * 縮水中產 → 空間中產 → 底薪，取第一個合法者（舊版預設 capSpace，
 * 超帽球隊出價必失敗且介面無回饋，看似出價沒送出）；全部失敗時
 * 回傳各例外失敗原因。成功／失敗皆附 guidedUserOfferStatus 狀態。
 */
export function guidedSubmitFreeAgentOffer(
  league: League,
  input: {
    playerId: string; years: number; avgAnnual?: number; annualSalaries?: number[];
    exception?: ExceptionKind; playerOption?: boolean; teamOption?: boolean;
  },
): {
  ok: boolean; violations: string[]; detail: string; isOfferSheet?: boolean;
  status: GuidedUserOfferStatus | null;
} {
  const g = requireGuidedState(league);
  const fa = faStateOrThrow(league);
  const statusOf = (): GuidedUserOfferStatus | null => {
    try { return guidedUserOfferStatus(league, input.playerId); } catch { return null; }
  };
  if (fa.closed) return { ok: false, violations: ['自由市場已關閉'], detail: '', status: statusOf() };
  const player = findPlayer(league, input.playerId);
  if (!player) return { ok: false, violations: ['找不到這位球員'], detail: '', status: null };
  const entry = fa.players[input.playerId];
  if (!entry) {
    return {
      ok: false,
      violations: [`${displayName(player)}不在自由球員市場內（已簽約或不在市場中）`],
      detail: '', status: statusOf(),
    };
  }
  // 撤回冷卻（反作弊）：撤回後冷卻天數內不得重新出價刷好感。
  const withdrawn = fa.withdrawnOffers?.[input.playerId];
  const hasExistingOffer = (fa.offers[input.playerId] ?? [])
    .some((o) => o.teamId === league.userTeamId);
  if (!hasExistingOffer && withdrawn && withdrawn.teamId === league.userTeamId
    && fa.dayIndex - withdrawn.dayIndex < BALANCE.guided.faWithdrawCooldownDays) {
    const left = BALANCE.guided.faWithdrawCooldownDays - (fa.dayIndex - withdrawn.dayIndex);
    return {
      ok: false,
      violations: [`你剛撤回對 ${displayName(player)} 的出價，冷卻中（${left} 天後可再出價）`],
      detail: '', status: statusOf(),
    };
  }
  const avg = input.avgAnnual ?? entry.askingSalary ?? expectedSalary(player, g.seasonYear);
  const step = Math.floor(avg * BALANCE.salary.maxRaiseNonBird * 0.5);
  const annualSalaries = input.annualSalaries
    ?? Array.from({ length: input.years }, (_, i) => avg - Math.floor((step * (input.years - 1)) / 2) + step * i);
  const candidates: ExceptionKind[] = input.exception
    ? [input.exception]
    : [
      ...(entry.prevTeamId === league.userTeamId && player.yearsInTeam >= 3
        ? ['bird' as ExceptionKind] : []),
      'capSpace', 'fullMLE', 'taxpayerMLE', 'room', 'minimum',
    ];
  // 提高／修改出價：先撤舊出價（RFA 報價單未決時 submitOffer 會擋下覆蓋）。
  const existing = fa.offers[input.playerId] ?? [];
  const failures: string[] = [];
  for (const exception of candidates) {
    fa.offers[input.playerId] = existing.filter((o) => o.teamId !== league.userTeamId);
    const offer: Offer = {
      playerId: input.playerId, teamId: league.userTeamId, years: input.years,
      annualSalaries, exception,
      playerOption: input.playerOption ?? false,
      teamOption: input.teamOption ?? false,
    };
    const r = submitOffer(fa, league, offer);
    if (!r.ok) {
      failures.push(...r.violations);
      continue;
    }
    // moratorium 期間登記的 RFA 報價單：配對時鐘自開簽日起算
    // （7/6＋2 天），不因談判期提前登記而逾期。
    if (r.isOfferSheet && !signingAllowedNow(league)) {
      const rfa = fa.rfa[input.playerId];
      if (rfa) {
        rfa.matchDeadlineDay = Math.max(
          rfa.matchDeadlineDay, BALANCE.guided.faMoratoriumDays + 2,
        );
      }
    }
    if (fa.withdrawnOffers) delete fa.withdrawnOffers[input.playerId];
    if (g.freeAgency && !g.freeAgency.userTargetPlayerIds.includes(input.playerId)) {
      g.freeAgency.userTargetPlayerIds.push(input.playerId);
    }
    const status = statusOf();
    const detail = `向 ${displayName(player)} 出價 ${input.years} 年、均薪 $${Math.round(annualSalaries.reduce((s, v) => s + v, 0) / annualSalaries.length).toLocaleString('en-US')}`
      + `（例外：${exception}；${status?.statusText ?? '出價已登記'}）`;
    recordGuidedHistory(league, 'freeAgency', 'userOffer', detail);
    syncGuidedWeakMaps(league);
    return { ok: true, violations: [], detail, isOfferSheet: r.isOfferSheet, status };
  }
  fa.offers[input.playerId] = existing;
  syncGuidedWeakMaps(league);
  return {
    ok: false,
    violations: [...new Set(failures)],
    detail: '', status: statusOf(),
  };
}

/** 撤回玩家出價（記錄撤回冷卻，見 guidedSubmitFreeAgentOffer）。 */
export function guidedWithdrawFreeAgentOffer(
  league: League, playerId: string,
): { ok: boolean; violations: string[]; detail: string; status: GuidedUserOfferStatus | null } {
  requireGuidedState(league);
  const fa = faStateOrThrow(league);
  const mine = (fa.offers[playerId] ?? []).find((o) => o.teamId === league.userTeamId);
  if (!mine) {
    return {
      ok: false, violations: ['你沒有對該球員的出價可撤回'], detail: '',
      status: guidedUserOfferStatus(league, playerId),
    };
  }
  fa.offers[playerId] = (fa.offers[playerId] ?? [])
    .filter((o) => o.teamId !== league.userTeamId);
  const rfa = fa.rfa[playerId];
  if (rfa?.offerSheet?.teamId === league.userTeamId && rfa.matched === null) {
    rfa.offerSheet = null;
  }
  fa.withdrawnOffers = fa.withdrawnOffers ?? {};
  fa.withdrawnOffers[playerId] = {
    teamId: league.userTeamId, dayIndex: fa.dayIndex, avgAnnual: mine.avgAnnual,
  };
  syncGuidedWeakMaps(league);
  const player = findPlayer(league, playerId);
  return {
    ok: true, violations: [],
    detail: `撤回對 ${player ? displayName(player) : '未知球員'} 的出價`
      + `（${BALANCE.guided.faWithdrawCooldownDays} 天冷卻後可再出價）`,
    status: guidedUserOfferStatus(league, playerId),
  };
}

/** 玩家決定 RFA 配對（7/6 前不能正式簽約，配對決定亦須等開簽）。 */
export function guidedResolveRfaMatch(
  league: League, playerId: string, match: boolean,
): { ok: boolean; violations: string[]; detail: string } {
  requireGuidedState(league);
  const fa = faStateOrThrow(league);
  if (!signingAllowedNow(league)) {
    return {
      ok: false,
      violations: [`moratorium 期間（7/6 前）只能談判不能正式簽約，配對決定請於 ${requireGuidedState(league).freeAgency?.signingOpensDate} 起處理`],
      detail: '',
    };
  }
  const player = findPlayer(league, playerId);
  const r = resolveRfaMatch(fa, league, playerId, match);
  syncGuidedWeakMaps(league);
  if (!r.ok) return { ok: false, violations: r.violations, detail: '' };
  const detail = match
    ? `配對報價單，留住 ${player ? displayName(player) : playerId}`
    : `不配對，${player ? displayName(player) : playerId} 前往報價球隊`;
  recordGuidedHistory(league, 'freeAgency', match ? 'rfaMatch' : 'rfaDecline', detail);
  return { ok: true, violations: [], detail };
}

function afterFreeAgencyDay(league: League): void {
  const g = requireGuidedState(league);
  const fa = faStateOrThrow(league);
  // moratorium 期間登記的 RFA 報價單（AI 或玩家）：配對期限自開簽日
  // 起算 2 天，不因談判期提前登記而在開簽前逾期（階段 10）。
  if (!signingAllowedNow(league)) {
    for (const rfa of Object.values(fa.rfa)) {
      if (rfa.offerSheet && rfa.matched === null) {
        rfa.matchDeadlineDay = Math.max(
          rfa.matchDeadlineDay, BALANCE.guided.faMoratoriumDays + 2,
        );
      }
    }
  }
  if (g.freeAgency) {
    g.freeAgency.dayIndex = fa.dayIndex;
    g.freeAgency.signedCount = Object.values(fa.players).filter((e) => e.decided).length;
  }
  // 玩家出價目標簽別隊 → 通知（只通知一次）。
  for (const playerId of g.freeAgency?.userTargetPlayerIds ?? []) {
    const entry = fa.players[playerId];
    if (entry?.decided && entry.signedTeamId && entry.signedTeamId !== league.userTeamId) {
      const player = findPlayer(league, playerId);
      addGuidedNotification(league, {
        id: `notif:fa-elsewhere:${g.seasonYear}:${playerId}`,
        kind: 'freeAgentSignedElsewhere',
        date: league.season.currentDate,
        title: `${player ? displayName(player) : '未知球員'} 簽了別隊`,
        detail: `你出價的自由球員 ${player ? displayName(player) : '未知球員'} 已與${teamNameZh(league, entry.signedTeamId)}簽約`,
        playerId, teamId: entry.signedTeamId,
      });
    }
  }
  // 自家 RFA 收到報價單 → 通知。
  for (const rfa of pendingRfaMatches(fa)) {
    if (rfa.originalTeamId !== league.userTeamId) continue;
    const player = findPlayer(league, rfa.playerId);
    addGuidedNotification(league, {
      id: `notif:rfa-sheet:${g.seasonYear}:${rfa.playerId}:${rfa.offerSheet?.teamId}`,
      kind: 'rfaOfferSheet',
      date: league.season.currentDate,
      title: `${player ? displayName(player) : '未知球員'} 收到報價單`,
      detail: `${teamNameZh(league, rfa.offerSheet?.teamId)}開出均薪 $${(rfa.offerSheet?.avgAnnual ?? 0).toLocaleString('en-US')} 的報價單，請決定是否配對（截止第 ${rfa.matchDeadlineDay} 天）`,
      playerId: rfa.playerId, teamId: rfa.offerSheet?.teamId ?? null,
    });
  }
  syncInfoEventsFromLeague(league);
  syncGuidedWeakMaps(league);
}

/**
 * 推進自由市場一天：AI 競價 → 球員決定（moratorium 期間只談不簽）。
 * 自家 RFA 報價單未決時擋下推進（先決定配對，避免逾期被自動放走）。
 */
export function guidedAdvanceFreeAgencyDay(
  league: League, opts: { autoUserTeam?: boolean } = {},
): { ok: boolean; violations: string[]; date: string; dayIndex: number; signedToday: string[] } {
  const g = requireGuidedState(league);
  const fa = faStateOrThrow(league);
  if (fa.closed) {
    return { ok: false, violations: ['自由市場已關閉'], date: league.season.currentDate, dayIndex: fa.dayIndex, signedToday: [] };
  }
  const pendingUserRfa = pendingRfaMatches(fa)
    .filter((r) => r.originalTeamId === league.userTeamId);
  if (pendingUserRfa.length > 0 && !opts.autoUserTeam) {
    return {
      ok: false,
      violations: pendingUserRfa.map((r) => {
        const p = findPlayer(league, r.playerId);
        return `${p ? displayName(p) : r.playerId} 的 RFA 報價單待決定配對（截止第 ${r.matchDeadlineDay} 天）`;
      }),
      date: league.season.currentDate, dayIndex: fa.dayIndex, signedToday: [],
    };
  }
  const rng = nextGuidedRng(league, 'free-agency-day');
  aiTeamsMakeOffers(fa, league, rng, { autoUserTeam: opts.autoUserTeam });
  const nextDate = addDays(g.freeAgency!.startDate, fa.dayIndex + 1);
  league.season.currentDate = nextDate;
  const signingAllowed = nextDate >= g.freeAgency!.signingOpensDate;
  const result = advanceFreeAgencyDay(fa, league, rng, { signingAllowed });
  if (signingAllowed) settlePendingAgreements(league);
  afterFreeAgencyDay(league);
  return {
    ok: true, violations: [], date: nextDate, dayIndex: fa.dayIndex,
    signedToday: result.decisions.filter((d) => d.signed).map((d) => d.playerId),
  };
}

/** 提前關閉自由市場（須已開簽且無未決 RFA／口頭協議）。 */
export function guidedCloseFreeAgency(
  league: League,
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  const fa = faStateOrThrow(league);
  if (!signingAllowedNow(league)) {
    return { ok: false, violations: ['moratorium 期間不能關閉市場（7/6 起才能正式簽約）'], detail: '' };
  }
  const pending = pendingRfaMatches(fa).filter((r) => r.originalTeamId === league.userTeamId);
  if (pending.length > 0) {
    return { ok: false, violations: ['尚有自家 RFA 報價單未決定配對，不能關閉市場'], detail: '' };
  }
  settlePendingAgreements(league);
  closeFreeAgencyMarket(fa);
  if (g.freeAgency) {
    g.freeAgency.closed = true;
    g.freeAgency.dayIndex = fa.dayIndex;
    g.freeAgency.signedCount = Object.values(fa.players).filter((e) => e.decided).length;
  }
  const s = getOffseasonState(league);
  if (s) s.freeAgencyDone = true;
  recordGuidedHistory(league, 'freeAgency', 'close',
    `自由市場關閉（簽約 ${g.freeAgency?.signedCount ?? 0} 人）`);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail: '自由市場已關閉' };
}

// ------------------------------------------------------------------ 夏季聯盟

function settleSummerLeague(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.summerLeague) return;
  setGuidedDate(league, '08-02');
  league.season.phase = 'summerLeague';
  const rng = nextGuidedRng(league, 'summer-league');
  const result = runSummerLeague(league, g.seasonYear, rng, { date: league.season.currentDate });
  g.summerLeague = {
    lines: result.lines, gamesPlayed: result.gamesPlayed, teamsPlayed: result.teamsPlayed,
  };
  const history = (league.draftHistory ?? []).find((d) => d.year === g.seasonYear);
  if (history) history.summerLeague = result.lines;
  if (league.draftScoutState) {
    league.draftScoutState = { ...league.draftScoutState, daysToDraft: 0 };
  }
  // 夏季聯賽後清空當屆選秀班（球探誤差縮小已寫入 prospects 並反映在視圖）。
  league.prospects = [];
  league.season.phase = 'offseason';
  g.settled.summerLeague = true;
  recordGuidedHistory(league, 'summerLeague', 'settle',
    `夏季聯賽 ${result.gamesPlayed} 場、${result.teamsPlayed} 隊參賽，球探誤差縮小`);
  syncGuidedWeakMaps(league);
}

export function guidedSummerLeagueView(league: League) {
  const g = requireGuidedState(league);
  return structuredClone(g.summerLeague ?? { lines: [], gamesPlayed: 0, teamsPlayed: 0 });
}

// ------------------------------------------------------------------ 訓練營

export interface GuidedTrainingCampView {
  starters: string[];
  benchOrder: string[];
  targetMinutes: Record<string, number>;
  roles: Record<string, string>;
  tacticsStyle: string;
  /** 戰術風格中文（介面顯示用，勿顯示 tacticsStyle 代碼）。 */
  tacticsStyleZh: string;
  fitScore: number;
  chemistry: number;
  roster: Array<{ playerId: string; name: string; position: string; overall: number; age: number }>;
}

function campView(league: League): GuidedTrainingCampView {
  const team = findTeam(league, league.userTeamId)!;
  const players = teamPlayers(league, team.id);
  const rotation = team.rotation?.starters?.length === 5
    ? {
      starters: team.rotation.starters,
      benchOrder: team.rotation.benchOrder ?? [],
      targetMinutes: team.rotation.targetMinutes ?? {},
    }
    : defaultRotation(players);
  const fit = tacticsFit(players, rotation.targetMinutes, team.tactics);
  return {
    starters: [...rotation.starters],
    benchOrder: [...rotation.benchOrder],
    targetMinutes: { ...rotation.targetMinutes },
    roles: { ...(team.tactics.roles ?? {}) },
    tacticsStyle: tacticsStyleOf(team.tactics),
    tacticsStyleZh: tacticsStyleZh(tacticsStyleOf(team.tactics)),
    fitScore: Math.round(fit.fit * 1000) / 10,
    chemistry: Math.round(chemistryOf(league, team.id).score * 10) / 10,
    roster: players.slice().sort((a, b) => b.overall - a.overall).map((p) => ({
      playerId: p.id, name: displayName(p), position: p.position,
      overall: p.overall, age: p.age,
    })),
  };
}

export function guidedTrainingCampView(league: League): GuidedTrainingCampView {
  requireGuidedState(league);
  return campView(league);
}

/**
 * 訓練營設定：先發／輪替／分鐘／角色／戰術（驗證既有 rotation／tactics 規則）。
 * 未傳欄位沿用現值；auto 模式以 defaultRotation＋autoTactics 設定。
 */
export function guidedSetTrainingCamp(
  league: League,
  input: {
    starters?: string[];
    benchOrder?: string[];
    targetMinutes?: Record<string, number>;
    roles?: Record<string, string>;
    autoTactics?: boolean;
  } = {},
): { ok: boolean; violations: string[]; view?: GuidedTrainingCampView } {
  const g = requireGuidedState(league);
  setGuidedDate(league, '09-28');
  const team = findTeam(league, league.userTeamId)!;
  const players = teamPlayers(league, team.id);
  const rosterIds = new Set(players.map((p) => p.id));
  const current = campView(league);
  const starters = input.starters ?? current.starters;
  const benchOrder = input.benchOrder
    ?? players.map((p) => p.id).filter((id) => !starters.includes(id));
  const targetMinutes = input.targetMinutes ?? current.targetMinutes;
  const violations: string[] = [];
  if (starters.length !== 5) violations.push(`先發必須為 5 人，實際 ${starters.length} 人`);
  for (const id of [...starters, ...benchOrder]) {
    if (!rosterIds.has(id)) violations.push(`球員 ${id} 不在你的名單內`);
  }
  violations.push(...validateTargetMinutes(targetMinutes, [...starters, ...benchOrder]));
  if (violations.length > 0) return { ok: false, violations };
  team.rotation = {
    starters: [...starters], benchOrder: [...benchOrder],
    targetMinutes: { ...targetMinutes }, auto: false,
  } as Team['rotation'];
  if (input.autoTactics) {
    const tactics = autoTacticsForTeam(league, team.id);
    setTeamTactics(team, tactics);
  }
  if (input.roles) {
    team.tactics.roles = { ...team.tactics.roles, ...input.roles } as Team['tactics']['roles'];
  }
  const view = campView(league);
  g.trainingCamp = {
    userStarters: view.starters,
    userTargetMinutes: view.targetMinutes,
    tacticsStyle: view.tacticsStyle,
    fitScore: view.fitScore,
    chemistry: view.chemistry,
  };
  g.settled.trainingCampSet = true;
  recordGuidedHistory(league, 'trainingCamp', 'set',
    `訓練營設定完成（戰術配合 ${view.fitScore}、化學反應 ${view.chemistry}）`);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], view };
}

function settleTrainingCampAuto(league: League): void {
  const g = requireGuidedState(league);
  setGuidedDate(league, '09-28');
  // AI 隊自動戰術；玩家隊以預設輪替＋自動戰術（保守合理）。
  applyAutoTacticsToAiTeams(league);
  const team = findTeam(league, league.userTeamId)!;
  const players = teamPlayers(league, team.id);
  const rotation = defaultRotation(players);
  team.rotation = { ...rotation, auto: true } as Team['rotation'];
  setTeamTactics(team, autoTacticsForTeam(league, team.id));
  const view = campView(league);
  g.trainingCamp = {
    userStarters: view.starters,
    userTargetMinutes: view.targetMinutes,
    tacticsStyle: view.tacticsStyle,
    fitScore: view.fitScore,
    chemistry: view.chemistry,
  };
  g.settled.trainingCampSet = true;
  syncGuidedWeakMaps(league);
}

function finishTrainingCamp(league: League): void {
  const g = requireGuidedState(league);
  if (g.settled.trainingCamp) return;
  if (!g.settled.trainingCampSet) settleTrainingCampAuto(league);
  // 化學反應小幅上升（訓練營磨合；不影響能力成長）。
  for (const team of league.teams) {
    const chem = chemistryOf(league, team.id);
    chem.score = Math.min(100, chem.score + BALANCE.guided.trainingCampChemistryGain);
  }
  g.settled.trainingCamp = true;
  syncGuidedWeakMaps(league);
}

// ------------------------------------------------------------------ 季前賽

function cappedRotation(players: Player[], starCap: number): RotationPlan {
  const plan = defaultRotation(players);
  const byId = new Map(players.map((p) => [p.id, p]));
  let excess = 0;
  for (const [id, min] of Object.entries(plan.targetMinutes)) {
    const p = byId.get(id);
    if (p && p.overall >= BALANCE.guided.preseasonStarOverall && min > starCap) {
      excess += min - starCap;
      plan.targetMinutes[id] = starCap;
    }
  }
  // 超出分鐘分給非主力輪替球員（每人上限 36）。
  const receivers = Object.keys(plan.targetMinutes)
    .filter((id) => (byId.get(id)?.overall ?? 0) < BALANCE.guided.preseasonStarOverall)
    .sort((a, b) => (plan.targetMinutes[b] ?? 0) - (plan.targetMinutes[a] ?? 0));
  let i = 0;
  while (excess > 0 && receivers.length > 0) {
    const id = receivers[i % receivers.length]!;
    if ((plan.targetMinutes[id] ?? 0) < 36) {
      plan.targetMinutes[id] = (plan.targetMinutes[id] ?? 0) + 1;
      excess -= 1;
    }
    i += 1;
    if (i > 1000) break;
  }
  return plan;
}

/**
 * 跑季前賽（每隊 4–5 場真模擬，結果進存檔不重抽）：
 * 數據獨立保存，不進例行賽／生涯；傷病率為例行賽乘數
 * （BALANCE.guided.preseasonInjuryRateMultiplier）；化學反應小幅上升；
 * 玩家可設主力分鐘上限（userStarMinutesCap）。
 */
export function guidedRunPreseason(
  league: League, opts: { userStarMinutesCap?: number } = {},
): { ok: boolean; violations: string[]; detail: string } {
  const g = requireGuidedState(league);
  if (g.settled.preseason) {
    return { ok: false, violations: ['季前賽已打完（結果已進存檔，不可重抽）'], detail: '' };
  }
  const cap = opts.userStarMinutesCap ?? BALANCE.guided.preseasonStarMinutesCapDefault;
  if (cap < 0 || cap > 48) {
    return { ok: false, violations: ['主力分鐘上限須為 0–48'], detail: '' };
  }
  const rng = nextGuidedRng(league, 'preseason');
  const teamIds = league.teams.map((t) => t.id);
  const games: NonNullable<GuidedOffseasonState['preseason']>['games'] = [];
  const statsMap = new Map<string, { playerId: string; teamId: string; games: number; minutes: number; points: number; rebounds: number; assists: number }>();
  const injuries: NonNullable<GuidedOffseasonState['preseason']>['injuries'] = [];
  // 5 輪配對（圓桌法 round-robin：固定首隊、其餘旋轉，每隊 5 輪對手皆不同；
  // 階段 9B 修正回合——舊版整列平移配對，對手只在相鄰兩隊間打轉）。
  // 起始輪次依年份平移，避免每年同一組對手；最後一輪只打 10 場
  // （20 隊第 5 場、10 隊停在 4 場），入選配對亦依年份旋轉。
  const circleRounds: Array<Array<[string, string]>> = [];
  {
    const ring = [...teamIds];
    for (let r = 0; r < teamIds.length - 1; r++) {
      const pairs: Array<[string, string]> = [];
      for (let i = 0; i < ring.length / 2; i++) {
        pairs.push([ring[i]!, ring[ring.length - 1 - i]!]);
      }
      circleRounds.push(pairs);
      ring.splice(1, 0, ring.pop()!);
    }
  }
  for (let round = 0; round < 5; round++) {
    const pairs = circleRounds[(g.seasonYear + round) % circleRounds.length]!;
    const playPairs = round < 4
      ? pairs
      : Array.from({ length: 10 }, (_, i) => pairs[(g.seasonYear + i) % pairs.length]!);
    const date = addDays(guidedDate(g.seasonYear, '10-05'), round * 2);
    league.season.currentDate = date;
    for (const [homeId, awayId] of playPairs) {
      const homePlayers = teamPlayers(league, homeId);
      const awayPlayers = teamPlayers(league, awayId);
      const homeRotation = cappedRotation(homePlayers,
        homeId === league.userTeamId ? cap : BALANCE.guided.preseasonStarMinutesCapDefault);
      const awayRotation = cappedRotation(awayPlayers,
        awayId === league.userTeamId ? cap : BALANCE.guided.preseasonStarMinutesCapDefault);
      if (!canSimulate(homeRotation).ok || !canSimulate(awayRotation).ok) continue;
      const result = simulateGame(
        {
          gameId: `pre-${g.seasonYear}-r${round + 1}-${homeId}-vs-${awayId}`,
          date,
          season: g.seasonYear,
          home: { teamId: homeId, players: homePlayers, rotation: homeRotation, isBackToBack: false },
          away: { teamId: awayId, players: awayPlayers, rotation: awayRotation, isBackToBack: false },
        },
        rng,
        { injuries: true, injuryRateMultiplier: BALANCE.guided.preseasonInjuryRateMultiplier },
      );
      games.push({
        id: result.game.id, date, homeTeamId: homeId, awayTeamId: awayId,
        homeScore: result.game.homeScore ?? 0, awayScore: result.game.awayScore ?? 0,
      });
      for (const box of result.game.boxScore) {
        const owner = homePlayers.some((p) => p.id === box.playerId) ? homeId : awayId;
        const line = statsMap.get(box.playerId) ?? {
          playerId: box.playerId, teamId: owner, games: 0, minutes: 0, points: 0, rebounds: 0, assists: 0,
        };
        line.games += 1;
        line.minutes += box.minutes;
        line.points += box.points;
        line.rebounds += box.rebounds;
        line.assists += box.assists;
        statsMap.set(box.playerId, line);
      }
      if (result.injuries.length > 0) {
        applyGameInjuries(league, result.injuries, date);
        for (const inj of result.injuries) {
          injuries.push({
            playerId: inj.playerId, teamId: inj.teamId,
            injuryName: inj.injury.name, severity: inj.injury.severity,
            expectedReturnOn: inj.injury.expectedReturnOn,
          });
        }
      }
    }
  }
  for (const team of league.teams) {
    const chem = chemistryOf(league, team.id);
    chem.score = Math.min(100, chem.score + BALANCE.guided.preseasonChemistryGain);
  }
  g.preseason = {
    games,
    stats: [...statsMap.values()].sort((a, b) => b.points - a.points),
    injuries,
    userStarMinutesCap: cap,
  };
  g.settled.preseason = true;
  const detail = `季前賽 ${games.length} 場完成（每隊 4–5 場），傷病 ${injuries.length} 人次`;
  recordGuidedHistory(league, 'preseason', 'run', detail);
  syncGuidedWeakMaps(league);
  return { ok: true, violations: [], detail };
}

export function guidedPreseasonView(league: League) {
  const g = requireGuidedState(league);
  return structuredClone(g.preseason ?? { games: [], stats: [], injuries: [], userStarMinutesCap: BALANCE.guided.preseasonStarMinutesCapDefault });
}

// ------------------------------------------------------------------ 開季

export interface GuidedOpeningCheck {
  /** 全聯盟合規（所有球隊名單 14–15 且無玩家待決事項）；僅供顯示／結算後檢查。 */
  ok: boolean;
  issues: string[];
  /**
   * 只擋玩家完成開季關的事項：玩家隊名單不合規＋玩家待決事項。
   * AI 球隊名單問題不在此列——結算時由 AI 補滿／裁員處理，不擋玩家。
   */
  userIssues: string[];
  userRosterCount: number;
  userMissing: number;
  teams: Array<{ teamId: string; rosterCount: number; payroll: number; overTax: boolean; issues: string[] }>;
}

/** 玩家待決事項（休賽期 pending＋自家 RFA 配對；只列玩家隊）。 */
function userPendingDecisions(league: League): string[] {
  const out: string[] = [];
  for (const d of getOffseasonPendingDecisions(league)) {
    if (d.teamId === league.userTeamId) out.push(`待決定：${d.description}`);
  }
  const fa = getFreeAgencyState(league);
  if (fa) {
    for (const rfa of pendingRfaMatches(fa)) {
      if (rfa.originalTeamId === league.userTeamId
        && !out.some((s) => s.includes(rfa.playerId))) {
        out.push(`待決定：RFA ${rfa.playerId} 報價單配對`);
      }
    }
  }
  return out;
}

/**
 * 開季擋關事項（只看玩家）：玩家隊名單 <14 缺人／>15 超編、玩家待決事項。
 * AI 隊超編／缺人不在此列，advance 時 settleOpening 一併結算處理。
 */
function userOpeningBlockers(league: League): string[] {
  const out: string[] = [];
  const userTeam = findTeam(league, league.userTeamId)!;
  const count = standardCountOf(userTeam);
  if (count < BALANCE.salary.rosterMinRegular) {
    out.push(`你的名單 ${count} 人，仍缺 ${BALANCE.salary.rosterMinRegular - count} 人（開季需 ${BALANCE.salary.rosterMinRegular}–${BALANCE.salary.rosterMaxRegular} 人，可一鍵底薪補滿）`);
  } else if (count > BALANCE.salary.rosterMaxRegular) {
    out.push(`你的名單 ${count} 人，超編 ${count - BALANCE.salary.rosterMaxRegular} 人（開季需 ${BALANCE.salary.rosterMinRegular}–${BALANCE.salary.rosterMaxRegular} 人，請先裁員或交易）`);
  }
  out.push(...userPendingDecisions(league));
  return out;
}

/** 開季合規檢查：名單 14–15、待決事項、職員空缺（警告）、薪資概況。 */
export function guidedOpeningCheck(league: League): GuidedOpeningCheck {
  const g = requireGuidedState(league);
  const issues: string[] = [];
  const teams = league.teams.map((team) => {
    const count = standardCountOf(team);
    const check = checkRosterLimits(count, 'regular');
    const payroll = teamPayroll(team, teamPlayers(league, team.id), g.seasonYear).payroll;
    return {
      teamId: team.id, rosterCount: count, payroll,
      overTax: payroll > taxLineForSeason(g.seasonYear),
      issues: check.issues,
    };
  });
  for (const t of teams) {
    for (const issue of t.issues) issues.push(`${teamNameZh(league, t.teamId)}：${issue}`);
  }
  issues.push(...userPendingDecisions(league));
  const userTeam = findTeam(league, league.userTeamId)!;
  const userCount = standardCountOf(userTeam);
  return {
    ok: issues.length === 0,
    issues,
    userIssues: userOpeningBlockers(league),
    userRosterCount: userCount,
    userMissing: Math.max(0, BALANCE.salary.rosterMinRegular - userCount),
    teams,
  };
}

/**
 * 一鍵底薪補滿（玩家隊；合法底薪例外、位置結構優先）：
 * 先從市場剩餘自由球員以底薪簽到 14 人（缺 PG／C 覆蓋時優先該位置）；
 * 市場池簽空（或市場已關閉且無未簽約者）時，擴大候選池至聯盟中無合約、
 * 不在任何隊名單的球員（G League 池、落選者等），登記進市場後走同一條
 * submitOffer／signPlayerFromOffer 驗證以底薪簽約。排除：有 draftRights 者、
 * 已在隊者、仍有合約者、已退休者、讓渡名單上者、市場已決定（已簽約）者。
 * detail 與 violations 一致：缺人簽不到時明說缺幾人、市場與無合約池剩餘幾人。
 */
export function guidedFillUserRosterMinimum(
  league: League,
): { ok: boolean; violations: string[]; signed: string[]; detail: string } {
  const g = requireGuidedState(league);
  const fa = getFreeAgencyState(league);
  if (!fa) {
    return { ok: false, violations: ['自由市場尚未建立'], signed: [], detail: '自由市場尚未建立，無法補人' };
  }
  if (!signingAllowedNow(league) && !fa.closed) {
    return {
      ok: false,
      violations: ['moratorium 期間不能正式簽約（7/6 起）'],
      signed: [],
      detail: 'moratorium 期間不能正式簽約（7/6 起），尚未補人',
    };
  }
  const team = findTeam(league, league.userTeamId)!;
  const signed: string[] = [];
  const tried = new Set<string>();
  // 市場外無合約池（尚未登記進市場者；已登記者走市場候選，不重複計算）。
  const expandedPool = (): Player[] => {
    const rostered = new Set(league.teams.flatMap((t) => t.rosterIds));
    return league.players.filter((p) =>
      p.teamId === null && !p.draftRights && !p.retired && !rostered.has(p.id)
      && !findContract(league, p.id) && !fa.players[p.id]
      && !waiverStatus(league, p.id).onWaivers);
  };
  while (standardCountOf(team) < BALANCE.salary.rosterMinRegular) {
    const roster = teamPlayers(league, team.id);
    const hasPg = roster.some((p) => p.position === 'PG' || (p.secondaryPositions ?? []).includes('PG'));
    const hasC = roster.some((p) => p.position === 'C' || (p.secondaryPositions ?? []).includes('C'));
    const byCoverThenOverall = (a: Player, b: Player) => {
      const cover = (p: Player) =>
        ((!hasPg && (p.position === 'PG' || (p.secondaryPositions ?? []).includes('PG')))
          || (!hasC && (p.position === 'C' || (p.secondaryPositions ?? []).includes('C')))) ? 0 : 1;
      return cover(a) - cover(b) || b.overall - a.overall;
    };
    let player = listUnsignedFreeAgents(fa, league)
      .map(({ player: p }) => p)
      .filter((p) => !tried.has(p.id) && !p.draftRights && p.teamId === null)
      .sort(byCoverThenOverall)[0];
    if (!player) {
      // 市場池已空：擴大到聯盟無合約池，登記進市場後同一條驗證簽約。
      player = expandedPool()
        .filter((p) => !tried.has(p.id))
        .sort(byCoverThenOverall)[0];
      if (!player) break;
      addFreeAgentToMarket(fa, league, player.id, null,
        derivedGuidedRng(league, 'fill-minimum-pool'));
    }
    const offer: Offer = {
      playerId: player.id, teamId: team.id, years: 1,
      annualSalaries: [minimumSalaryForSeason(yearsOfService(player, g.seasonYear), g.seasonYear)],
      exception: 'minimum',
    };
    const submitted = submitOffer(fa, league, offer);
    if (!submitted.ok) { tried.add(player.id); continue; }
    // 直接成交（底薪例外；submitOffer 已驗證，成交再驗一次）。
    const signedResult = signPlayerFromOffer(fa, league, player.id, offer).ok;
    if (!signedResult) { tried.add(player.id); continue; }
    signed.push(player.id);
  }
  syncGuidedWeakMaps(league);
  const count = standardCountOf(team);
  const missing = Math.max(0, BALANCE.salary.rosterMinRegular - count);
  if (missing === 0) {
    return {
      ok: true,
      violations: [],
      signed,
      detail: signed.length > 0
        ? `以底薪補進 ${signed.length} 人，名單達 ${count} 人`
        : `名單已達 ${count} 人，無需補人`,
    };
  }
  const marketRemaining = listUnsignedFreeAgents(fa, league)
    .filter(({ player }) => !player.draftRights && player.teamId === null).length;
  const poolRemaining = expandedPool().length;
  const reason = `仍缺 ${missing} 人（市場未簽約剩餘 ${marketRemaining} 人、聯盟無合約池剩餘 ${poolRemaining} 人，皆無法以底薪簽下）`;
  return {
    ok: false,
    violations: [reason],
    signed,
    detail: signed.length > 0 ? `以底薪補進 ${signed.length} 人，${reason}` : reason,
  };
}


/**
 * 開季結算：AI 交易（僅首次）→ AI 補滿／裁員／讓渡／補發。
 * opts.force＝結算後仍不合規時的重試：只重跑補滿／裁員／讓渡／補發
 * （不重跑 AI 交易，避免名單再被交易攪動；補發因 teamPayroll 已含
 * shortfallDistribution 而冪等），filled／trimmed／shortfallTotal 累計。
 */
function settleOpening(
  league: League,
  autoUserTeam: boolean,
  opts: { force?: boolean } = {},
): void {
  const g = requireGuidedState(league);
  if (g.settled.opening && !opts.force) return;
  const isRetry = g.settled.opening === true;
  const dates = scheduleDatesForYear(g.seasonYear);
  league.season.currentDate = addDays(dates.seasonStart, -1);
  const rng = nextGuidedRng(league, 'opening');
  // 休賽期 AI 交易（原路徑校準口徑：市場後 3 輪 AI 交易再裁員；
  // guided 開季結算比照，避免超編老將直接被裁掉流失）。重試不重跑。
  if (!isRetry) {
    for (const back of [14, 7, 0]) {
      runAiTrades(league, addDays(league.season.currentDate, -back), rng, {
        includeUserTeam: autoUserTeam,
      });
    }
  }
  // AI 補滿＋守底線、裁員到 15、讓渡認領、補發（與 completeMarketTail 同口徑）。
  const fill = aiFillRosters(league, rng, { autoUserTeam });
  if (autoUserTeam) guidedFillUserRosterMinimum(league);
  const trim = trimRostersToRegularLimit(league, { autoUserTeam });
  const claimDate = addDays(league.season.currentDate, 2);
  const settleDate = addDays(league.season.currentDate, 3);
  aiClaimWaivers(league, { date: claimDate, autoUserTeam });
  resolveWaivers(league, { date: settleDate, autoUserTeam });
  // 階段 9B 修正回合第二輪：裁員／讓渡結算後再補一輪守底線（與
  // completeMarketTail 同口徑）——裁員造成的底線缺口先簽人補、補不上才補發。
  const fill2 = aiFillRosters(league, rng, { autoUserTeam });
  fill.signed.push(...fill2.signed);
  fill.waived.push(...fill2.waived);
  if (autoUserTeam) guidedFillUserRosterMinimum(league);
  if (fill2.waived.length > 0) {
    aiClaimWaivers(league, { date: claimDate, autoUserTeam });
    resolveWaivers(league, { date: settleDate, autoUserTeam });
  }
  const shortfall = distributeShortfall(league);
  syncTeamPhases(league);
  syncInfoEventsFromLeague(league);
  const prev = g.opening;
  g.opening = {
    checks: guidedOpeningCheck(league).issues,
    filled: [...(prev?.filled ?? []), ...fill.signed],
    trimmed: [
      ...(prev?.trimmed ?? []),
      ...trim.waived.map((w) => ({ teamId: w.teamId, playerId: w.playerId })),
    ],
    shortfallTotal: (prev?.shortfallTotal ?? 0)
      + shortfall.distributed.reduce((s, d) => s + d.total, 0),
    settleAttempts: (prev?.settleAttempts ?? 0) + 1,
    nonCompliantAcknowledged: prev?.nonCompliantAcknowledged,
  };
  g.settled.opening = true;
  recordGuidedHistory(league, 'opening', 'settle',
    `開季結算${isRetry ? '（重試）' : ''}：補滿簽約 ${fill.signed.length}、裁員 ${trim.waived.length}、補發 $${g.opening.shortfallTotal.toLocaleString('en-US')}`);
  syncGuidedWeakMaps(league);
}

// ------------------------------------------------------------------ 狀態機

function pendingRequirementsOf(league: League): string[] {
  const g = requireGuidedState(league);
  const step = g.currentStep;
  const out: string[] = [];
  switch (step) {
    case 'seasonReview':
      if (!g.settled.review) out.push('賽季回顧尚未結算');
      break;
    case 'retirement':
      if (!g.settled.retirement) out.push('退休與成長結算尚未完成');
      break;
    case 'staff': {
      if (!g.settled.staff) out.push('職員結算尚未完成');
      for (const offer of g.staff?.poachOffers ?? []) {
        if (offer.status === 'pending') {
          out.push(`職員挖角待決定：${offer.staffName}（${teamNameZh(league, offer.fromTeamId)}出價）`);
        }
      }
      for (const member of expiredStaffOfTeam(league, league.userTeamId)) {
        out.push(`職員合約到期待決定：${STAFF_ROLE_ZH[member.role]} ${member.name}（續約或放走）`);
      }
      for (const role of STAFF_ROLES) {
        if (!staffByRole(league, league.userTeamId, role)) {
          out.push(`職員空缺：${STAFF_ROLE_ZH[role]}（可聘用或交給 AI）`);
        }
      }
      break;
    }
    case 'lottery': {
      if (!g.settled.lottery) out.push('樂透抽籤尚未結算');
      else {
        const view = publicLotteryView(league);
        if (!view?.fullyRevealed) out.push(`樂透揭曉中（${view?.revealedCount ?? 0}/14）`);
      }
      break;
    }
    case 'draft': {
      if (!g.settled.draftSetup) out.push('選秀準備尚未完成');
      const state = league.draftState;
      if (state && !isDraftDone(state)) {
        const slot = currentPick(state);
        out.push(slot?.holderTeamId === league.userTeamId
          ? `輪到你選秀（第 ${slot?.pick} 順位）`
          : `選秀進行中（第 ${slot?.pick} 順位）`);
      }
      for (const offer of g.draft?.tradeOffers ?? []) {
        if (offer.status === 'pending') out.push(`選秀順位交易提案待決定：${teamNameZh(league, offer.fromTeamId)}`);
      }
      for (const p of pendingSecondRoundDecisions(league)) {
        out.push(`次輪新秀待決定簽約／保留權利：${p.name}（第 ${p.pick} 順位）`);
      }
      if (state && isDraftDone(state) && !g.settled.draftFinalized
        && pendingSecondRoundDecisions(league).length === 0
        && (g.draft?.tradeOffers ?? []).every((o) => o.status !== 'pending')) {
        out.push('選秀結算尚未完成');
      }
      break;
    }
    case 'options':
      for (const d of pendingOfKind(league, ['teamOption'])) {
        out.push(`球隊選項待決定：${d.description}`);
      }
      break;
    case 'qualifyingOffers':
      for (const d of pendingOfKind(league, ['expiring'])) {
        out.push(`到期合約待決定（續約／資格報價／放棄）：${d.description}`);
      }
      break;
    case 'freeAgency': {
      const fa = getFreeAgencyState(league);
      if (!fa) out.push('自由市場尚未建立');
      else if (!fa.closed) {
        out.push(signingAllowedNow(league)
          ? '自由市場尚未關閉（推進日期或關閉市場）'
          : `moratorium 談判期（${g.freeAgency?.signingOpensDate} 起正式簽約）`);
        for (const rfa of pendingRfaMatches(fa)) {
          if (rfa.originalTeamId === league.userTeamId) {
            const p = findPlayer(league, rfa.playerId);
            out.push(`RFA 報價單待決定配對：${p ? displayName(p) : rfa.playerId}`);
          }
        }
      }
      break;
    }
    case 'summerLeague':
      if (!g.settled.summerLeague) out.push('夏季聯賽尚未結算');
      break;
    case 'trainingCamp':
      if (!g.settled.trainingCampSet) out.push('訓練營設定尚未完成（設定輪替／戰術或交給 AI）');
      break;
    case 'preseason':
      if (!g.settled.preseason) out.push('季前賽尚未進行');
      break;
    case 'opening': {
      if (!g.settled.opening) {
        // 結算前只擋玩家自己的事：玩家隊名單不合規＋玩家待決事項。
        // AI 隊超編／缺人不擋玩家，advance 時 settleOpening 一併處理；
        // 玩家合規時 pending 為空，canAdvance=true，手動完成即結算。
        out.push(...userOpeningBlockers(league));
        break;
      }
      // 結算後：玩家待決事項永遠擋（須玩家決定）；球隊名單不合規
      // 先如實列出原因並說明出路，玩家再按一次完成（或交給 AI）後
      // nonCompliantAcknowledged 寫入，重試結算一次仍不合規也放行，
      // 不讓 settled 旗標把玩家卡死。
      out.push(...userPendingDecisions(league));
      const check = guidedOpeningCheck(league);
      const rosterIssues = check.teams.flatMap(
        (t) => t.issues.map((issue) => `${teamNameZh(league, t.teamId)}：${issue}`));
      if (rosterIssues.length > 0 && !g.opening?.nonCompliantAcknowledged) {
        out.push(...rosterIssues.map((issue) => `開季結算後仍不合規：${issue}`));
        out.push('可再按一次「完成」重試結算（補滿／裁員／讓渡），若仍無法合規將帶著上述狀態開季；或交給 AI 結算');
      }
      break;
    }
    case 'done':
      break;
  }
  return out;
}

function summarizeStep(league: League, step: GuidedStepId): { lines: string[]; data: Record<string, unknown> } {
  const g = requireGuidedState(league);
  switch (step) {
    case 'seasonReview': {
      const r = g.review;
      return {
        lines: r ? [...r.lines] : [],
        data: { championTeamId: r?.championTeamId ?? null, userRecord: r?.userRecord ?? null },
      };
    }
    case 'retirement': {
      const list = g.retirement?.retired ?? [];
      return {
        lines: [
          `全聯盟退休 ${list.length} 人${list.filter((r) => r.isUserTeam).length > 0
            ? `，你的球隊 ${list.filter((r) => r.isUserTeam).length} 人` : ''}`,
          ...list.slice(0, 10).map((r) => `${r.name}（${r.age} 歲，${r.teamId ? teamNameZh(league, r.teamId) : '自由球員'}）退休`),
        ],
        data: { retiredCount: list.length, userRetired: list.filter((r) => r.isUserTeam).length },
      };
    }
    case 'staff': {
      const s = g.staff;
      return {
        lines: [
          `AI 職員開除 ${s?.aiFired ?? 0}／聘用 ${s?.aiHired ?? 0}`,
          ...((s?.poachOffers.length ?? 0) > 0
            ? (s?.poachOffers ?? []).map((o) => `挖角：${o.staffName} → ${o.status === 'accepted' ? '已放行' : o.status === 'rejected' ? '已拒絕' : o.status === 'expired' ? '已逾期' : '待決定'}`)
            : ['本季無職員挖角']),
          ...((league.dynasty?.cashCompensationTotal ?? 0) > 0
            ? [`累計職員補償入帳 $${(league.dynasty?.cashCompensationTotal ?? 0).toLocaleString('en-US')}（不計薪資帽）`] : []),
        ],
        data: {
          aiFired: s?.aiFired ?? 0,
          aiHired: s?.aiHired ?? 0,
          poachStatus: s?.poachOffers[0]?.status ?? null,
          cashCompensationTotal: league.dynasty?.cashCompensationTotal ?? 0,
        },
      };
    }
    case 'lottery': {
      const view = publicLotteryView(league);
      return {
        lines: (view?.entries ?? [])
          .filter((e) => e.revealed && e.finalPick !== null)
          .sort((a, b) => (a.finalPick ?? 0) - (b.finalPick ?? 0))
          .map((e) => `第 ${e.finalPick} 順位：${teamNameZh(league, e.teamId)}`),
        data: { revealedCount: view?.revealedCount ?? 0 },
      };
    }
    case 'draft': {
      const history = (league.draftHistory ?? []).find((d) => d.year === g.seasonYear);
      const userPicks = g.draft?.userPicks ?? [];
      return {
        lines: [
          `選秀完成 ${history?.results.length ?? 0} 順位`,
          ...userPicks.map((p) => `你以第 ${p.pick} 順位選進 ${p.name}`),
          `首輪簽約 ${g.draft?.signedRound1 ?? 0}、次輪簽約 ${g.draft?.signedRound2 ?? 0}、保留權利 ${g.draft?.rightsHeld ?? 0}、落選進市場 ${g.draft?.undraftedToMarket ?? 0}`,
          `選秀交易提案 ${(g.draft?.tradeOffers ?? []).length} 筆`,
        ],
        data: {
          picks: history?.results.length ?? 0,
          userPicks: userPicks.map((p) => p.pick),
          signedRound1: g.draft?.signedRound1 ?? 0,
          signedRound2: g.draft?.signedRound2 ?? 0,
          rightsHeld: g.draft?.rightsHeld ?? 0,
          undraftedToMarket: g.draft?.undraftedToMarket ?? 0,
          tradeOffers: (g.draft?.tradeOffers ?? []).map((o) => o.status),
        },
      };
    }
    case 'options': {
      const decisions = g.options?.decisions ?? [];
      return {
        lines: decisions.filter((d) => d.teamId === league.userTeamId).map((d) => d.detail),
        data: { decisions: decisions.length },
      };
    }
    case 'qualifyingOffers': {
      const decisions = g.qualifyingOffers?.decisions ?? [];
      const released = exportOffseasonState(league)?.released ?? [];
      return {
        lines: [
          `到期處理 ${decisions.length} 項（AI 續約 ${decisions.filter((d) => d.action === 'reSign').length} 筆、`
            + `資格報價 ${decisions.filter((d) => d.action === 'qualifyingOffer').length} 筆、`
            + `放棄 ${decisions.filter((d) => d.action === 'renounce').length} 筆）`,
          `進入自由市場（含 RFA）${released.length} 人`,
        ],
        data: {
          decisions: decisions.length,
          released: released.length,
          rfa: released.filter((r) => r.isRfa).length,
          // 階段 9B 修正回合校準：AI 到期續約筆數（reSign）與放棄筆數。
          reSign: decisions.filter((d) => d.action === 'reSign').length,
          renounce: decisions.filter((d) => d.action === 'renounce').length,
          qualifyingOffer: decisions.filter((d) => d.action === 'qualifyingOffer').length,
        },
      };
    }
    case 'freeAgency': {
      const fa = getFreeAgencyState(league);
      const signed = fa ? Object.values(fa.players).filter((e) => e.decided) : [];
      const userSigned = signed.filter((e) => e.signedTeamId === league.userTeamId);
      const extensions = Object.values(g.negotiationSessions).filter(
        (s) => s.kind === 'extension' && s.status === 'accepted');
      return {
        lines: [
          `自由市場簽約 ${signed.length} 人，你簽進 ${userSigned.length} 人`,
          `談判續約成交 ${extensions.length} 筆`,
          `受限制自由球員報價單 ${fa ? Object.values(fa.rfa).filter((r) => r.offerSheet).length : 0} 筆，`
            + `原球隊配對 ${fa ? Object.values(fa.rfa).filter((r) => r.matched === true).length : 0} 筆`,
        ],
        data: {
          signed: signed.length,
          userSigned: userSigned.length,
          extensionsAccepted: extensions.length,
          rfaCount: fa ? Object.keys(fa.rfa).length : 0,
          rfaOfferSheets: fa ? Object.values(fa.rfa).filter((r) => r.offerSheet).length : 0,
          rfaMatched: fa ? Object.values(fa.rfa).filter((r) => r.matched === true).length : 0,
          userRfaOfferSheets: fa
            ? Object.values(fa.rfa).filter((r) => r.offerSheet && r.originalTeamId === league.userTeamId).length
            : 0,
        },
      };
    }
    case 'summerLeague': {
      const s = g.summerLeague;
      return {
        lines: [`夏季聯賽 ${s?.gamesPlayed ?? 0} 場、${s?.teamsPlayed ?? 0} 隊，球探誤差縮小`],
        data: { games: s?.gamesPlayed ?? 0, players: s?.lines.length ?? 0 },
      };
    }
    case 'trainingCamp': {
      const c = g.trainingCamp;
      return {
        lines: c ? [`戰術：${tacticsStyleZh(c.tacticsStyle)}，配合 ${c.fitScore}，化學反應 ${c.chemistry}`] : [],
        data: { fitScore: c?.fitScore ?? null, chemistry: c?.chemistry ?? null },
      };
    }
    case 'preseason': {
      const p = g.preseason;
      const userGames = (p?.games ?? []).filter(
        (x) => x.homeTeamId === league.userTeamId || x.awayTeamId === league.userTeamId);
      const userWins = userGames.filter((x) => (
        (x.homeTeamId === league.userTeamId && x.homeScore > x.awayScore)
        || (x.awayTeamId === league.userTeamId && x.awayScore > x.homeScore))).length;
      return {
        lines: [
          `季前賽 ${p?.games.length ?? 0} 場，你的球隊 ${userWins} 勝 ${userGames.length - userWins} 負`,
          `傷病 ${p?.injuries.length ?? 0} 人次（傷病率為例行賽 ${BALANCE.guided.preseasonInjuryRateMultiplier} 倍）`,
        ],
        data: {
          games: p?.games.length ?? 0, userWins, userGames: userGames.length,
          injuries: p?.injuries.length ?? 0,
        },
      };
    }
    case 'opening': {
      const check = guidedOpeningCheck(league);
      const nonCompliant = check.teams.filter((t) => t.issues.length > 0);
      return {
        lines: [
          `你的名單 ${check.userRosterCount} 人`,
          `補發 $${(g.opening?.shortfallTotal ?? 0).toLocaleString('en-US')}`,
          ...nonCompliant.map((t) =>
            `結算後仍不合規：${teamNameZh(league, t.teamId)}名單 ${t.rosterCount} 人（${t.issues.join('；')}）`),
        ],
        data: {
          userRosterCount: check.userRosterCount,
          shortfallTotal: g.opening?.shortfallTotal ?? 0,
          overTaxTeams: check.teams.filter((t) => t.overTax).length,
          nonCompliantTeams: nonCompliant.map((t) => t.teamId),
        },
      };
    }
    default:
      return { lines: [], data: {} };
  }
}

function enterStep(league: League, step: GuidedStepId): void {
  const g = requireGuidedState(league);
  g.currentStep = step;
  switch (step) {
    case 'seasonReview': break; // startGuidedOffseason 已結算
    case 'retirement': settleRetirement(league); break;
    case 'staff': settleStaff(league); break;
    case 'lottery': settleLottery(league); break;
    case 'draft': settleDraftSetup(league); break;
    case 'options': settleOptions(league); break;
    case 'qualifyingOffers': settleQualifyingOffers(league); break;
    case 'freeAgency': settleFreeAgencySetup(league); break;
    case 'summerLeague': settleSummerLeague(league); break;
    case 'trainingCamp':
      setGuidedDate(league, '09-28');
      applyAutoTacticsToAiTeams(league);
      break;
    case 'preseason': setGuidedDate(league, '10-05'); break;
    case 'opening': {
      const dates = scheduleDatesForYear(g.seasonYear);
      league.season.currentDate = addDays(dates.seasonStart, -1);
      break;
    }
    case 'done': break;
  }
  g.pendingRequirements = pendingRequirementsOf(league);
  touchDynastyMeta(league);
  syncGuidedWeakMaps(league);
}

export interface GuidedStepView {
  step: GuidedStepId;
  title: string;
  description: string;
  progress: { index: number; total: number; completed: GuidedStepId[] };
  nextStep: GuidedStepId | null;
  pendingRequirements: string[];
  canAdvance: boolean;
  summary: { lines: string[]; data: Record<string, unknown> } | null;
  seasonYear: number;
  date: string;
}

/** 目前關卡視圖（標題／說明／進度／下一關／待辦／可否前進／摘要）。 */
export function guidedStepView(league: League): GuidedStepView {
  const g = requireGuidedState(league);
  g.pendingRequirements = pendingRequirementsOf(league);
  const idx = g.currentStep === 'done' ? GUIDED_STEPS.length : GUIDED_STEPS.indexOf(g.currentStep);
  return {
    step: g.currentStep,
    title: GUIDED_STEP_TITLES[g.currentStep],
    description: GUIDED_STEP_DESCRIPTIONS[g.currentStep],
    progress: { index: idx, total: GUIDED_STEPS.length, completed: [...g.completedSteps] },
    nextStep: g.currentStep === 'done' ? null : (GUIDED_STEPS[idx + 1] ?? 'done'),
    pendingRequirements: [...g.pendingRequirements],
    canAdvance: g.pendingRequirements.length === 0 && g.currentStep !== 'done',
    summary: g.stepSummaries[g.currentStep]
      ? structuredClone(g.stepSummaries[g.currentStep]!)
      : summarizeStep(league, g.currentStep),
    seasonYear: g.seasonYear,
    date: league.season.currentDate,
  };
}

function finishOffseason(league: League): void {
  const g = requireGuidedState(league);
  g.currentStep = 'done';
  g.pendingRequirements = [];
  const dates = scheduleDatesForYear(g.seasonYear);
  league.season.currentDate = addDays(dates.seasonStart, -1);
  league.season.phase = 'preseason';
  if (!league.guidedHistory) league.guidedHistory = [];
  if (!league.guidedHistory.some((h) => h.seasonYear === g.seasonYear)) {
    // 歸檔瘦身：歷史只留摘要／通知／紀錄，WeakMap 快照與季前賽逐人數據不進歷史
    // （存檔大小控制；當年完整狀態仍在 guidedOffseason）。
    const archived = structuredClone(g);
    archived.offseasonState = null;
    archived.freeAgencyState = null;
    archived.negotiationState = null;
    if (archived.preseason) archived.preseason = { ...archived.preseason, stats: [] };
    if (archived.summerLeague) archived.summerLeague = { ...archived.summerLeague, lines: [] };
    league.guidedHistory.push(archived);
  }
  if (league.dynasty) {
    league.dynasty.step = 'done';
    league.dynasty.currentSeason = g.seasonYear;
    league.dynasty.updatedAt = league.season.currentDate;
  }
  recordGuidedHistory(league, 'opening', 'finish',
    `${g.seasonYear} 賽季開季準備完成（合約未重複扣年）`);
  syncGuidedWeakMaps(league);
}

/**
 * 前進到下一關：未完成回 ok:false＋missing（不可跳關）。
 * 完成時寫入 stepSummaries／completedSteps 並進入下一關（結算該關）。
 */
export function advanceGuidedStep(
  league: League,
): { ok: boolean; missing: string[]; step: GuidedStepId; summary?: { lines: string[]; data: Record<string, unknown> } } {
  const g = requireGuidedState(league);
  if (g.currentStep === 'done') {
    return { ok: false, missing: ['休賽期已完成'], step: 'done' };
  }
  // 離開前結算：訓練營化學／開季結算。
  if (g.currentStep === 'trainingCamp' && g.settled.trainingCampSet) finishTrainingCamp(league);
  if (g.currentStep === 'opening') {
    if (!g.settled.opening) {
      // 玩家合規即結算（AI 補滿／裁員／讓渡／補發）；AI 隊問題不擋玩家。
      if (userOpeningBlockers(league).length === 0) settleOpening(league, false);
    } else if (g.opening?.nonCompliantAcknowledged
      && guidedOpeningCheck(league).teams.some((t) => t.issues.length > 0)) {
      // 已向玩家說明結算後不合規：完成前重試結算一次，仍不合規也放行。
      settleOpening(league, false, { force: true });
    }
  }
  const missing = pendingRequirementsOf(league);
  if (g.currentStep === 'opening' && g.settled.opening && missing.length > 0
    && guidedOpeningCheck(league).teams.some((t) => t.issues.length > 0)
    && g.opening && !g.opening.nonCompliantAcknowledged) {
    // 本次回傳已列明原因與出路；下一次完成走重試＋放行路徑。
    g.opening.nonCompliantAcknowledged = true;
  }
  g.pendingRequirements = missing;
  if (missing.length > 0) {
    syncGuidedWeakMaps(league);
    return { ok: false, missing, step: g.currentStep };
  }
  const finished = g.currentStep;
  const summary = summarizeStep(league, finished);
  g.stepSummaries[finished] = { step: finished, lines: summary.lines, data: summary.data };
  if (!g.completedSteps.includes(finished)) g.completedSteps.push(finished);
  const idx = GUIDED_STEPS.indexOf(finished);
  const next = GUIDED_STEPS[idx + 1];
  if (!next) {
    finishOffseason(league);
    return { ok: true, missing: [], step: 'done', summary };
  }
  enterStep(league, next);
  return { ok: true, missing: [], step: next, summary };
}

/** completeGuidedStep：advanceGuidedStep 的別名（語意：完成本關）。 */
export function completeGuidedStep(league: League) {
  return advanceGuidedStep(league);
}

// ------------------------------------------------------------------ 交給 AI（auto）

/**
 * 本關交給 AI 代行（保守合規），完成後前進到下一關，只回摘要。
 * 玩家相關決策以保守規則處理（職員挖角加薪留人、RFA 合理價配對、
 * 選秀交易拒絕、球隊選項價值規則、底薪補滿）。
 */
export function autoGuidedStep(
  league: League,
): { ok: boolean; missing: string[]; step: GuidedStepId; summary?: { lines: string[]; data: Record<string, unknown> } } {
  const g = requireGuidedState(league);
  switch (g.currentStep) {
    case 'seasonReview':
    case 'retirement':
    case 'summerLeague':
      break; // 進入時已結算
    case 'staff': {
      // 到期職員：先續約 2 年（年薪不變）；續約被擋（上限等）才放走，
      // 空缺由下方聘用邏輯補上。
      for (const member of expiredStaffOfTeam(league, league.userTeamId)) {
        const renewed = guidedResolveExpiredStaff(league, member.id, true, 2);
        if (!renewed.ok) guidedResolveExpiredStaff(league, member.id, false);
      }
      for (const role of STAFF_ROLES) {
        if (!staffByRole(league, league.userTeamId, role)) {
          const candidates = (league.staffMarket ?? [])
            .filter((s) => s.role === role && s.teamId === null)
            .sort((a, b) => gradeScore((b.skills as Record<string, Parameters<typeof gradeScore>[0]>)[STAFF_SKILL_KEYS[role][0]!]) - gradeScore((a.skills as Record<string, Parameters<typeof gradeScore>[0]>)[STAFF_SKILL_KEYS[role][0]!]));
          // 依等級由高至低逐一嘗試（最高等級者可能使職員薪資超上限，
          // 舊版只試第一名，聘不到就空缺卡關）。
          for (const c of candidates) {
            if (guidedHireStaff(league, c.id).ok) break;
          }
        }
      }
      for (const offer of g.staff?.poachOffers ?? []) {
        if (offer.status !== 'pending') continue;
        const member = staffByRole(league, league.userTeamId, offer.role);
        const payrollAfter = teamStaffPayroll(league, league.userTeamId)
          - (member?.salary ?? 0) + offer.offeredSalary;
        guidedResolveStaffPoach(league, offer.id,
          payrollAfter <= BALANCE.staff.teamSalaryCap);
      }
      break;
    }
    case 'lottery':
      while (!publicLotteryView(league)?.fullyRevealed) {
        guidedRevealLotteryNext(league);
      }
      break;
    case 'draft': {
      for (const offer of g.draft?.tradeOffers ?? []) {
        if (offer.status === 'pending') guidedResolveDraftTradeOffer(league, offer.id, false);
      }
      if (league.draftState) runDraftToEnd(league, league.draftState, nextGuidedRng(league, 'draft-auto'));
      maybeFinalizeDraft(league, false);
      for (const p of pendingSecondRoundDecisions(league)) {
        const prospectId = p.playerId.replace(/^p-/, '');
        const view = teamViewsForDraft(league, league.userTeamId)
          .find((v) => v.id === prospectId);
        const wantSign = (view?.estimatedOverall ?? 0) >= BALANCE.draft.secondRoundSignEstimateThreshold;
        const resolved = guidedResolveSecondRoundPick(league, p.playerId, wantSign);
        if (!resolved.ok && wantSign) guidedResolveSecondRoundPick(league, p.playerId, false);
      }
      break;
    }
    case 'options': {
      for (const d of pendingOfKind(league, ['teamOption'])) {
        const player = findPlayer(league, d.playerId)!;
        const contract = findContract(league, d.playerId);
        const salary = contract ? contractCurrentSalary(contract) : 0;
        guidedResolveTeamOption(league, d.playerId,
          expectedSalary(player, g.seasonYear) >= salary * 0.9);
      }
      break;
    }
    case 'qualifyingOffers': {
      for (const d of pendingOfKind(league, ['expiring'])) {
        const player = findPlayer(league, d.playerId)!;
        // 保守合規：核心球員（OVR ≥78，同 AI 續約門檻）先以要價談續約，
        // 談成才留隊；談不成才發 QO／放棄（避免 auto 把自家核心全放走）。
        let renewed = false;
        if (player.overall >= 78) {
          const started = startGuidedNegotiation(league, {
            playerId: d.playerId, kind: 'extension',
          });
          if (started.ok && started.session) {
            const view = guidedNegotiationView(league, started.session.id);
            if (view) {
              const r = submitGuidedNegotiationOffer(league, started.session.id, {
                years: view.askingYears, avgAnnual: view.askingAvg,
              });
              renewed = r.accepted === true;
              if (!renewed && r.counter
                && r.counter.avgAnnual <= view.askingAvg * 1.1) {
                renewed = acceptGuidedCounterOffer(league, started.session.id).accepted === true;
              }
            }
          }
        }
        if (renewed) continue;
        if (isRfaEligible(player, g.seasonYear)) {
          guidedResolveExpiring(league, d.playerId, 'qualifyingOffer');
        } else {
          guidedResolveExpiring(league, d.playerId, 'renounce');
        }
      }
      break;
    }
    case 'freeAgency': {
      const fa = faStateOrThrow(league);
      let guard = 0;
      while (!fa.closed && guard < BALANCE.guided.faMarketDays + 5) {
        guard += 1;
        // RFA 自動配對（合理價）。
        for (const rfa of pendingRfaMatches(fa)) {
          if (rfa.originalTeamId !== league.userTeamId) continue;
          const player = findPlayer(league, rfa.playerId)!;
          const match = (rfa.offerSheet?.avgAnnual ?? 0)
            <= expectedSalary(player, g.seasonYear) * 1.1;
          guidedResolveRfaMatch(league, rfa.playerId, match);
        }
        if (fa.dayIndex >= BALANCE.guided.faMarketDays - 1 && signingAllowedNow(league)) {
          guidedCloseFreeAgency(league);
          break;
        }
        const r = guidedAdvanceFreeAgencyDay(league, { autoUserTeam: true });
        if (!r.ok) break;
      }
      if (!fa.closed && signingAllowedNow(league)) guidedCloseFreeAgency(league);
      break;
    }
    case 'trainingCamp':
      settleTrainingCampAuto(league);
      finishTrainingCamp(league);
      break;
    case 'preseason':
      if (!g.settled.preseason) guidedRunPreseason(league, {});
      break;
    case 'opening':
      // 交給 AI：已結算但不合規時 force 重試（含玩家隊補滿／裁員）；
      // AI 結算後仍不合規也放行（原因留在 opening.checks 與本關摘要），
      // 不讓 auto 路徑卡死。玩家待決事項仍由 pendingRequirements 擋下。
      settleOpening(league, true, { force: g.settled.opening === true });
      if (g.opening) g.opening.nonCompliantAcknowledged = true;
      break;
    case 'done':
      return { ok: false, missing: ['休賽期已完成'], step: 'done' };
  }
  return advanceGuidedStep(league);
}

/** 全部關卡交給 AI 跑完（校準／一鍵完成休賽期）。回傳每關摘要。 */
export function autoGuidedOffseason(
  league: League,
): Array<{ step: GuidedStepId; lines: string[]; data: Record<string, unknown> }> {
  const g = requireGuidedState(league);
  const out: Array<{ step: GuidedStepId; lines: string[]; data: Record<string, unknown> }> = [];
  let guard = 0;
  while (g.currentStep !== 'done' && guard < GUIDED_STEPS.length + 2) {
    guard += 1;
    const finishedStep = g.currentStep;
    const r = autoGuidedStep(league);
    if (r.summary) out.push({ step: finishedStep, lines: r.summary.lines, data: r.summary.data });
    if (!r.ok) {
      throw new Error(`auto 休賽期卡在 ${finishedStep}：${r.missing.join('；')}`);
    }
  }
  return out;
}

// ------------------------------------------------------------------ 通知

/** 玩家相關通知（AI 球隊行為不產生通知）。 */
export function guidedNotifications(league: League, opts: { unreadOnly?: boolean } = {}) {
  const g = requireGuidedState(league);
  return structuredClone(g.notifications.filter((n) => !opts.unreadOnly || !n.read));
}

export function markGuidedNotificationsRead(league: League, ids?: string[]): void {
  const g = requireGuidedState(league);
  for (const n of g.notifications) {
    if (!ids || ids.includes(n.id)) n.read = true;
  }
  syncGuidedWeakMaps(league);
}

export {
  startGuidedNegotiation, guidedNegotiationView, submitGuidedNegotiationOffer,
  acceptGuidedCounterOffer, endGuidedNegotiation, settlePendingAgreements,
  negotiationAcceptProbability, effectiveAskingAvg, cfoEstimateErrorPp,
  isEarlyExtensionEligible, isExtensionEligible,
} from './guidedNegotiation.ts';
