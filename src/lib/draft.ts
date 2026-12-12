/**
 * 選秀大會模組（階段 6 第二波）
 * ============================================================
 * - 狀態機：DraftState 記錄目前順位（nextPickIndex）、輪到誰（slot.holderTeamId）、
 *   已選結果；輪到玩家時由呼叫端暫停（makePick 只在呼叫時選），AI 順位以
 *   autoPickCurrent／runDraftToEnd 自動選；fastForwardToNextUserPick 快轉到
 *   下一個玩家順位。
 * - AI 選人：只讀該隊自己的球探視圖（teamProspectView，估計值＋整數區間，
 *   絕不讀真實值），評分＝價值（即戰力／潛力依球隊定位加權）＋微調（位置需求
 *   ＋球隊個性，沿用階段 5 交易 AI 的 aiPersonality，合計夾 ±2、前 5 順位 ±1）
 *   ＋隨機抖動。各隊偏差不同＋需求不同，自然選出不同人選。
 * - 選秀日交易：applyDraftDayTrade 沿用 validateTrade／applyTrade（階段 5
 *   全部規則含反作弊護欄）；AI 對 AI 的選秀日交易在選秀開始前跑一次
 *   runAiTrades（每屆 0–2 筆，見 BALANCE.draft.aiDraftDayTradesMax——
 *   簡化：選秀「當天」交易等價於選秀開始前交易，順位持有者隨後以
 *   buildDraftSlots 重新判定）。
 * - 簽約權：選中當下新秀即帶 draftRights（持有者＝選中球隊，到期年＝選秀年＋3，
 *   見 rookieContracts.ts），簽約時清除；未簽約前只能交易簽約權
 *   （validateTrade 擋下「把未簽約新秀當球員交易」）。
 * - 選秀結果（DraftPickResult）只含球探評估（估計值＋區間），不含真實值。
 * - 流程編排：runDraftPhase（樂透→結算→選秀日 AI 交易→選秀→首輪簽約→
 *   夏季聯賽→落選者進自由市場→歸檔），供腳本與休賽期流程呼叫。
 */
import { BALANCE } from '../config.ts';
import { teamNameZh } from './displayText.ts';
import type {
  DraftLotteryResult,
  DraftPickResult,
  DraftProspect,
  DraftResult,
  DraftSlot,
  DraftState,
  League,
  Player,
  Position,
  SummerLeagueLine,
  Team,
  TradeProposal,
} from '../types.ts';
import type { Rng } from './rng.ts';
import { generateDraftClass, prospectToPlayer } from './draftProspects.ts';
import { publicProspectViewForLeague, teamProspectViewForLeague, defaultScoutState } from './scouting.ts';
import type { TeamProspectView } from './scouting.ts';
import { drawLottery, buildDraftOrder, buildDraftSlots, createLotteryRng, revealLotteryAll } from './lottery.ts';
import {
  settleDraftPicksForSeason,
  rebuildExpiredDraftPicks,
  validateTrade,
  applyTrade,
} from './trade.ts';
import { runAiTrades } from './tradeAi.ts';
import type { AiTradesResult } from './tradeAi.ts';
import {
  signRookieScale,
  signSecondRound,
  holdDraftRights,
  runSummerLeague,
} from './rookieContracts.ts';
import type { SummerLeagueResult } from './rookieContracts.ts';
import {
  addDaysISO,
  findTeam,
  findPlayer,
  recordPersonnelMove,
  teamPlayers,
  standardCountOf,
  contractCurrentSalary,
} from './personnelUtil.ts';
import { remainingGuaranteedSalary, waivePlayer } from './waivers.ts';
import { scheduleDatesForYear, upcomingSeasonYear } from './schedule.ts';
import { lockScoutSnapshot } from './staff.ts';

// ------------------------------------------------------------------ 狀態機

export function createDraftState(
  draftYear: number,
  date: string,
  slots: DraftSlot[],
): DraftState {
  return {
    year: draftYear,
    date,
    slots,
    nextPickIndex: 0,
    results: [],
    status: 'inProgress',
    aiDraftDayTrades: 0,
  };
}

/** 目前順位（跳過已沒收的順位不計入——forfeited 由 autoPickCurrent 直接跳過）。 */
export function currentPick(state: DraftState): DraftSlot | null {
  if (state.status === 'done') return null;
  return state.slots[state.nextPickIndex] ?? null;
}

/** 選秀是否已選完（不含已沒收順位）。 */
export function isDraftDone(state: DraftState): boolean {
  return state.status === 'done' || state.nextPickIndex >= state.slots.length;
}

/** 該隊在本次選秀的全部視圖（供 AI 選人與介面排序用；只含估計值）。 */
export function teamViewsForDraft(league: League, teamId: string): TeamProspectView[] {
  const scoutState = league.draftScoutState ?? defaultScoutState();
  return (league.prospects ?? []).map((p) => teamProspectViewForLeague(league, p, teamId, scoutState));
}

// ------------------------------------------------------------------ AI 選人

function needBonusFor(top2Avg: number): number {
  const table = BALANCE.draft.aiPick.needBonusByTop2Avg;
  for (const row of table) {
    if (top2Avg <= row.maxAvg) return row.bonus;
  }
  return table[table.length - 1]?.bonus ?? 0;
}

/** 該隊各位置「前二平均 Overall」（位置缺口用；只計標準名單）。 */
export function positionTop2Avg(league: League, teamId: string): Partial<Record<Position, number>> {
  const byPos = new Map<Position, number[]>();
  for (const p of teamPlayers(league, teamId)) {
    const arr = byPos.get(p.position) ?? [];
    arr.push(p.overall);
    byPos.set(p.position, arr);
  }
  const out: Partial<Record<Position, number>> = {};
  for (const [pos, arr] of byPos) {
    arr.sort((a, b) => b - a);
    const top2 = arr.slice(0, 2);
    out[pos] = top2.reduce((s, v) => s + v, 0) / top2.length;
  }
  return out;
}

/** AI 選人評分分解（不含隨機抖動；供測試與診斷用，數值皆為 OVR 點數）。 */
export interface AiPickScore {
  /** 價值＝估計 Overall×定位權重＋估計潛力×定位權重（自家球探估計值）。 */
  value: number;
  /** 位置需求加成（主／副位置取最大者；進微調合計前的值）。 */
  needBonus: number;
  /** 個性微調（進微調合計前的值）。 */
  personalityBonus: number;
  /** 需求＋個性合計微調（已夾在 ±maxAdjustment 內；前 5 順位 ±topPickMaxAdjustment）。 */
  adjustment: number;
  /** 不含抖動的總分（＝價值＋微調）。 */
  scoreBeforeJitter: number;
}

/**
 * 單一新秀的 AI 選人評分分解（階段 6 修正回合）：
 * 價值為主、需求＋個性只作微調且合計受夾取；pick 為順位時，前 5 順位微調更緊。
 * top2Avg 可由呼叫端預算傳入（aiPickForTeam 每輪只算一次），未傳時現算。
 */
export function aiPickScoreBreakdown(
  league: League,
  team: Team,
  view: TeamProspectView,
  opts: { pick?: number; top2Avg?: Partial<Record<Position, number>> } = {},
): AiPickScore {
  const cfg = BALANCE.draft.aiPick;
  const phase = team.phase === 'contender' || team.phase === 'rebuilding' ? team.phase : 'competitive';
  const value =
    view.estimatedOverall * cfg.currentWeight[phase] +
    view.estimatedPotential * cfg.potentialWeight[phase];
  const top2 = opts.top2Avg ?? positionTop2Avg(league, team.id);
  const positions = [view.position, ...view.secondaryPositions];
  const needBonus = Math.max(
    ...positions.map((pos) => needBonusFor(top2[pos] ?? 0)),
  );
  let personalityBonus = 0;
  const personality = team.aiPersonality ?? 'balanced';
  if (personality === 'aggressive' && view.estimatedPotential >= cfg.personalityPotentialThreshold) {
    personalityBonus += cfg.personalityPotentialBonus;
  }
  if (personality === 'conservative') {
    const width = view.overallRange[1] - view.overallRange[0];
    if (width <= cfg.personalitySafeRangeWidth) personalityBonus += cfg.personalitySafeBonus;
  }
  if (personality === 'youthFirst' && view.age <= cfg.personalityYouthMaxAge) {
    personalityBonus += cfg.personalityYouthBonus;
  }
  if (personality === 'veteranFirst' && view.age >= cfg.personalityVeteranMinAge) {
    personalityBonus += cfg.personalityVeteranBonus;
  }
  const maxAdj =
    opts.pick != null && opts.pick <= cfg.topPickGuardMaxPick
      ? cfg.topPickMaxAdjustment
      : cfg.maxAdjustment;
  const adjustment = Math.max(-maxAdj, Math.min(maxAdj, needBonus + personalityBonus));
  return {
    value,
    needBonus,
    personalityBonus,
    adjustment,
    scoreBeforeJitter: value + adjustment,
  };
}

/**
 * AI 選人（階段 6 第二波，修正回合重調權重）：只讀傳入的「該隊自己的球探視圖」，
 * 絕不接觸 DraftProspect 真實值。
 * 評分＝價值（估計即戰力×定位權重＋估計潛力×定位權重）＋微調（位置需求＋個性，
 * 合計夾 ±2，前 5 順位 ±1）＋隨機抖動；取最高分者。
 * views 須為該隊視圖（teamProspectView 產出）；takenIds 為已選新秀 id；
 * opts.pick 為目前順位（autoPickCurrent 傳入；未傳時以前 5 順位外計，即 ±2）。
 */
export function aiPickForTeam(
  league: League,
  team: Team,
  views: readonly TeamProspectView[],
  takenIds: ReadonlySet<string>,
  rng: Rng,
  opts: { pick?: number } = {},
): string | null {
  const cfg = BALANCE.draft.aiPick;
  const top2 = positionTop2Avg(league, team.id);
  let bestId: string | null = null;
  let bestScore = -Infinity;
  for (const v of views) {
    if (takenIds.has(v.id)) continue;
    const breakdown = aiPickScoreBreakdown(league, team, v, { pick: opts.pick, top2Avg: top2 });
    const score = breakdown.scoreBeforeJitter + rng.normal(0, cfg.jitterSd);
    if (score > bestScore) {
      bestScore = score;
      bestId = v.id;
    }
  }
  return bestId;
}

// ------------------------------------------------------------------ 選人執行

/**
 * 選下一個順位（玩家或 AI 皆經此函式）：
 * - 標記新秀 draftedByTeamId／draftedPick；底層選秀權物件（若有）標為已用；
 * - 建立未簽約新秀球員（teamId＝持有球隊、帶 draftRights、尚未進 rosterIds，
 *   合約由簽約流程另建）；結果只含球探評估；
 * - 寫異動紀錄（type 'draft'）。
 * forfeited 順位直接跳過（不產結果、不產球員）。
 */
export function makePick(
  league: League,
  state: DraftState,
  prospectId: string,
  opts: { date?: string } = {},
): DraftPickResult | null {
  const slot = currentPick(state);
  if (!slot) return null;
  if (slot.forfeited) {
    state.nextPickIndex += 1;
    if (state.nextPickIndex >= state.slots.length) state.status = 'done';
    return null;
  }
  const prospect = (league.prospects ?? []).find((p) => p.id === prospectId);
  if (!prospect || prospect.draftedByTeamId) return null;
  const date = opts.date ?? state.date;
  const holder = slot.holderTeamId;
  prospect.draftedByTeamId = holder;
  prospect.draftedPick = slot.pick;
  if (slot.pickId) {
    const pickObj = (league.draftPicks ?? []).find((p) => p.id === slot.pickId);
    // 階段 10：已用順位同時關閉 tradeable——舊版只改 status，交易頁
    // 若只篩 tradeable 會把已選人的順位列入可交易清單（BKN 第 36
    // 順位已選人仍出現在提案的 bug）。
    if (pickObj) { pickObj.status = 'used'; pickObj.tradeable = false; }
  }
  const player: Player = prospectToPlayer(prospect, {
    teamId: holder,
    pick: slot.pick,
    playerId: `p-${prospect.id}`,
    date,
  });
  // 未簽約新秀：簽約權在選中球隊手上（到期年見 rookieContracts.ts），
  // 簽約時清除；未簽約前只能交易簽約權、不能當球員交易。
  player.draftRights = { teamId: holder, expiryYear: state.year + BALANCE.draft.secondRoundRightsExpiryYears };
  player.pool = undefined;
  league.players.push(player);
  const scoutState = league.draftScoutState ?? defaultScoutState();
  const view = publicProspectViewForLeague(league, prospect, scoutState);
  const result: DraftPickResult = {
    pick: slot.pick,
    round: slot.round,
    teamId: holder,
    prospectId: prospect.id,
    name: prospect.name,
    nameZh: prospect.nameZh,
    position: prospect.position,
    estimatedOverall: view.estimatedOverall,
    overallRange: view.overallRange,
    estimatedPotential: view.estimatedPotential,
    potentialRange: view.potentialRange,
    source: prospect.source,
    dataSource: prospect.dataSource,
  };
  state.results.push(result);
  state.nextPickIndex += 1;
  if (state.nextPickIndex >= state.slots.length) state.status = 'done';
  recordPersonnelMove(league, {
    type: 'draft',
    teamIds: [holder],
    playerIds: [player.id],
    description: `第 ${slot.pick} 順位：${teamNameZh(league, holder)}選中 ${prospect.nameZh ?? prospect.name}（${prospect.position}，球探評估 ${view.estimatedOverall}，潛力 ${view.estimatedPotential}）`,
    date,
  });
  return result;
}

/** AI 自動選目前順位（forfeited 順位直接跳過）。 */
export function autoPickCurrent(
  league: League,
  state: DraftState,
  rng: Rng,
): DraftPickResult | null {
  const slot = currentPick(state);
  if (!slot) return null;
  if (slot.forfeited) {
    state.nextPickIndex += 1;
    if (state.nextPickIndex >= state.slots.length) state.status = 'done';
    return autoPickCurrent(league, state, rng);
  }
  const team = findTeam(league, slot.holderTeamId);
  if (!team) return null;
  const taken = new Set(state.results.map((r) => r.prospectId));
  const views = teamViewsForDraft(league, team.id);
  const pickId = aiPickForTeam(league, team, views, taken, rng, { pick: slot.pick });
  if (!pickId) return null;
  return makePick(league, state, pickId);
}

/** 快轉到下一個玩家順位（AI 順位自動選完；輪到玩家或選完時停下）。 */
export function fastForwardToNextUserPick(
  league: League,
  state: DraftState,
  rng: Rng,
  userTeamId: string,
): { picks: DraftPickResult[]; stoppedAtUserPick: boolean } {
  const picks: DraftPickResult[] = [];
  for (;;) {
    const slot = currentPick(state);
    if (!slot) return { picks, stoppedAtUserPick: false };
    if (slot.holderTeamId === userTeamId) return { picks, stoppedAtUserPick: true };
    const r = autoPickCurrent(league, state, rng);
    if (r) picks.push(r);
    else if (isDraftDone(state)) return { picks, stoppedAtUserPick: false };
  }
}

/** 選完整場（其餘順位全部由 AI 代選，含玩家順位）。 */
export function runDraftToEnd(
  league: League,
  state: DraftState,
  rng: Rng,
): DraftPickResult[] {
  const picks: DraftPickResult[] = [];
  for (;;) {
    if (isDraftDone(state)) return picks;
    const before = state.nextPickIndex;
    const r = autoPickCurrent(league, state, rng);
    if (r) picks.push(r);
    if (state.nextPickIndex === before) break; // 無進展（無可選新秀），避免死迴圈
  }
  return picks;
}

// ------------------------------------------------------------------ 選秀日交易

/**
 * 選秀日交易（玩家用）：沿用階段 5 validateTrade／applyTrade 全部規則
 * （薪資配平、名單、交易限制、反作弊護欄），成功後把「尚未選到的順位」
 * 持有者同步為交易後持有者（已選順位不受影響）。
 */
export function applyDraftDayTrade(
  league: League,
  state: DraftState,
  proposal: TradeProposal,
  date: string,
): { ok: boolean; violations: string[] } {
  const check = validateTrade(league, proposal, date);
  if (!check.ok) return { ok: false, violations: check.violations };
  const applied = applyTrade(league, proposal, date);
  if (!applied) return { ok: false, violations: ['交易執行失敗'] };
  // 同步尚未選到的順位持有者（選秀權物件的 currentTeamId 已由 applyTrade 更新）。
  const tradedPickIds = new Set([...(proposal.fromPicks ?? []), ...(proposal.toPicks ?? [])]);
  for (let i = state.nextPickIndex; i < state.slots.length; i++) {
    const slot = state.slots[i]!;
    if (slot.pickId && tradedPickIds.has(slot.pickId)) {
      const pickObj = (league.draftPicks ?? []).find((p) => p.id === slot.pickId);
      if (pickObj) slot.holderTeamId = pickObj.currentTeamId;
    }
  }
  return { ok: true, violations: [] };
}

/**
 * AI 對 AI 選秀日交易（階段 6 第二波）：選秀開始前跑一次 runAiTrades，
 * 每屆 0–2 筆（rng 抽；BALANCE.draft.aiDraftDayTradesMax 為上限），
 * 不含玩家隊。簡化說明：真實選秀日交易多發生在選秀進行中，本模擬以
 * 「選秀開始前同一天」等價處理，順位持有者隨後由 buildDraftSlots 判定。
 */
export function runDraftDayAiTrades(
  league: League,
  date: string,
  rng: Rng,
): AiTradesResult {
  const max = BALANCE.draft.aiDraftDayTradesMax;
  const count = Math.floor(rng.next() * (max + 1));
  if (count === 0) {
    return { executed: [], transactions: [], validations: [], details: [] };
  }
  return runAiTrades(league, date, rng, { maxTrades: count, chance: 1, includeUserTeam: false });
}

// ------------------------------------------------------------------ 名單超編裁員（休賽期 21 人上限）

/**
 * 選秀＋簽約後，名單超過休賽期上限（21 人）的 AI 隊自動裁員：
 * 裁保障薪資最低者、再比 Overall（沿用 waivers.trimTeamToRegularLimits
 * 的同一裁員口徑，僅上限改為休賽期 21 人）。玩家隊不自動裁（由玩家決定）。
 */
export function trimTeamToOffseasonLimit(
  league: League,
  team: Team,
  date: string,
): { waived: string[] } {
  const waived: string[] = [];
  const max = BALANCE.salary.rosterMaxOffseason;
  while (standardCountOf(team) > max) {
    const candidates = teamPlayers(league, team.id);
    if (candidates.length === 0) break;
    const sorted = [...candidates].sort((a, b) => {
      const ca = league.contracts.find((c) => c.playerId === a.id);
      const cb = league.contracts.find((c) => c.playerId === b.id);
      const ga = ca ? remainingGuaranteedSalary(ca, date, league.currentSeason) : 0;
      const gb = cb ? remainingGuaranteedSalary(cb, date, league.currentSeason) : 0;
      const sa = ca ? contractCurrentSalary(ca) : 0;
      const sb = cb ? contractCurrentSalary(cb) : 0;
      return ga - gb || a.overall - b.overall || sb - sa || a.id.localeCompare(b.id);
    });
    const cut = sorted[0]!;
    const result = waivePlayer(league, cut.id, { viaWaivers: true, date });
    if (!result.ok) break;
    waived.push(cut.id);
  }
  return { waived };
}

// ------------------------------------------------------------------ 流程編排

export interface DraftPhaseResult {
  result: DraftResult;
  /** 本屆選秀班（真實值僅供腳本統計用，歸檔的 DraftResult 只含估計值）。 */
  draftedProspects: DraftProspect[];
  undraftedProspects: DraftProspect[];
  restoredPicks: number;
  lostPicks: number;
  settleActions: number;
  slotDuplicates: Array<{ pick: number; pickIds: string[] }>;
  aiDraftDayTrades: number;
  signedRound1: number;
  signedRound2: number;
  rightsHeld: number;
  trimmedPlayers: number;
}

/**
 * 選秀階段編排（階段 6 第二波）：
 * 例行賽結束後呼叫（league.season.phase 應為 'offseason'；已在 'draft'
 * 階段者表示先前中斷，續跑本屆剩餘步驟）。
 * 順序：生成選秀班（樂透前）→ 重建舊存檔作廢選秀權 → 樂透 → 結算保護
 * → 選秀日 AI 交易 → 建順位 → 選秀大會（全自動；互動式由呼叫端在
 * createDraftState 後自行操作 state）→ 首輪簽約 → 夏季聯賽 → 落選者
 * 進自由市場 → 歸檔（DraftResult，只含估計值）→ 清空當屆選秀班。
 * draftYear 預設為即將開始的賽季年（upcomingSeasonYear：換季前流程為
 * 剛結束賽季＋1，換季後流程為 currentSeason；兩種流程皆為「剛結束那季
 * 的下一屆選秀」，例：2026-27 賽季結束後選 2027 屆）。
 * 互動式流程：呼叫端可先以 runDraftPhase({ interactive: true }) 跑到
 * 選秀開始前再自行操作；本函式預設全自動跑完。
 */
export function runDraftPhase(
  league: League,
  rng: Rng,
  opts: { draftYear?: number } = {},
): DraftPhaseResult {
  const draftYear = opts.draftYear ?? upcomingSeasonYear(league);
  // 冪等：本屆已歸檔者直接回傳既有結果（不重跑、不重複簽約）。
  const archived = (league.draftHistory ?? []).find((d) => d.year === draftYear);
  if (archived && league.draftState?.year === draftYear && league.draftState.status === 'done') {
    return {
      result: archived,
      draftedProspects: [],
      undraftedProspects: [],
      restoredPicks: 0,
      lostPicks: 0,
      settleActions: 0,
      slotDuplicates: [],
      aiDraftDayTrades: league.draftState.aiDraftDayTrades,
      signedRound1: 0,
      signedRound2: 0,
      rightsHeld: 0,
      trimmedPlayers: 0,
    };
  }
  const prevEnd = scheduleDatesForYear(draftYear - 1).seasonEnd;
  const lotteryDate = addDaysISO(prevEnd, BALANCE.draft.lotteryDaysAfterSeasonEnd);
  const draftDate = addDaysISO(prevEnd, BALANCE.draft.draftDaysAfterSeasonEnd);
  const summerLeagueDate = addDaysISO(prevEnd, BALANCE.draft.summerLeagueDaysAfterSeasonEnd);

  // 1) 選秀班（樂透前生成；已有本屆班者沿用）。
  // 去重：隨機生成者不得與聯盟現有球員同名（中英文皆查；現役＋自由球員＋
  // G League＋歷屆新秀皆在 league.players 內，見 draftProspects.ts）。
  if ((league.prospects ?? []).length === 0 || league.draftClassMeta?.year !== draftYear) {
    const cls = generateDraftClass(draftYear, rng, { blockedNames: league.players });
    league.prospects = cls.prospects;
    league.draftClassMeta = { year: draftYear, classStrength: cls.classStrength, label: cls.classLabel };
  }
  league.draftScoutState = {
    ...(league.draftScoutState ?? defaultScoutState()),
    daysToDraft: 60,
  };
  league.season.phase = 'draft';

  // 2) 舊存檔作廢選秀權重建（本屆者恢復、更早者僅列入報告）。
  const { restored, lost } = rebuildExpiredDraftPicks(league, draftYear);

  // 3) 樂透（獨立 RNG：見 lottery.ts createLotteryRng——不得直接用選秀班
  // 生成後的那條串流抽，否則樂透落在固定串流位置；揭曉狀態歸零，待介面
  // 逐一揭曉，見 lottery.ts 揭曉閘門）。
  const lottery: DraftLotteryResult = drawLottery(league, createLotteryRng(rng), { year: draftYear, date: lotteryDate });
  league.draftLottery = lottery;
  league.lotteryReveal = { year: draftYear, revealedCount: 0 };
  league.draftScoutState = { ...league.draftScoutState, daysToDraft: 30 };
  // 階段 8：選秀前 30 天鎖定各隊球探等級快照（見 staff.ts lockScoutSnapshot）——
  // 當屆評估一律用快照等級，臨時換球探不改變當屆評估。
  lockScoutSnapshot(league, lotteryDate);

  // 4) 順位與保護結算（draftOpen：自家選秀權保留待選，不作廢）。
  const order = buildDraftOrder(league, lottery, rng);
  const settleActions = settleDraftPicksForSeason(league, draftYear, {
    draftOrder: order.slotByTeam,
    draftOpen: true,
  });

  // 5) 選秀日 AI 對 AI 交易（選秀開始前；順位持有者隨後判定）。
  const aiTrades = runDraftDayAiTrades(league, draftDate, rng);

  // 6) 建順位（交易後持有者為準）。
  const { slots, duplicates } = buildDraftSlots(league, draftYear, order);
  const state = createDraftState(draftYear, draftDate, slots);
  state.aiDraftDayTrades = aiTrades.executed.length;
  league.draftState = state;

  // 7) 選秀大會（全自動；互動式呼叫端請改用 state 操作）。
  runDraftToEnd(league, state, rng);

  // 8) 首輪簽約（全簽）；次輪：球探評估達門檻者簽底薪，否則保留簽約權。
  const scoutState = league.draftScoutState;
  let signedRound1 = 0;
  let signedRound2 = 0;
  let rightsHeld = 0;
  for (const r of state.results) {
    const player = findPlayer(league, `p-${r.prospectId}`);
    const prospect = (league.prospects ?? []).find((p) => p.id === r.prospectId);
    if (!player || !prospect) continue;
    if (r.round === 1) {
      const signed = signRookieScale(league, player, r.pick, draftYear, { date: draftDate });
      if (signed) signedRound1 += 1;
    } else {
      const view = teamProspectViewForLeague(league, prospect, r.teamId, scoutState);
      if (view.estimatedOverall >= BALANCE.draft.secondRoundSignEstimateThreshold) {
        const signed = signSecondRound(league, player, draftYear, { date: draftDate });
        if (signed) signedRound2 += 1;
      } else {
        holdDraftRights(league, player, draftYear, { date: draftDate });
        rightsHeld += 1;
      }
    }
  }

  // 9) 名單超編自動裁員（休賽期 21 人上限；玩家隊除外）。
  let trimmedPlayers = 0;
  for (const team of league.teams) {
    if (team.id === league.userTeamId) continue;
    const { waived } = trimTeamToOffseasonLimit(league, team, draftDate);
    trimmedPlayers += waived.length;
  }

  // 10) 夏季聯賽（選秀後 5 場簡化比賽；球探誤差再縮小）。
  league.season.phase = 'summerLeague';
  const summerLeague: SummerLeagueResult = runSummerLeague(league, draftYear, rng, { date: summerLeagueDate });
  league.draftScoutState = { ...league.draftScoutState, daysToDraft: 0 };

  // 11) 落選者進自由球員市場（底薪可簽，標示為落選新秀）。
  const draftedIds = new Set(state.results.map((r) => r.prospectId));
  const undraftedProspects = (league.prospects ?? []).filter((p) => !draftedIds.has(p.id));
  for (const prospect of undraftedProspects) {
    const player: Player = prospectToPlayer(prospect, {
      teamId: 'FA',
      pick: 0,
      playerId: `p-${prospect.id}`,
      date: summerLeagueDate,
    });
    player.teamId = null;
    player.pool = 'freeAgent';
    player.draftPick = null;
    player.isUndraftedRookie = true;
    // 7d 落選秀 gem 尾巴（見 BALANCE.draft.undraftedGemChance）：
    // 極少數落選新秀藏著被球探低估的真實上限——選秀時球探看到的
    // scoutedPotential 不變（estimateProspect 在選秀前已快照），gem 只在
    // 落選轉球員時揭曉，故選秀 AI 不會因此提前選走他；翻身只發生在落選者身上。
    if (rng.chance(BALANCE.draft.undraftedGemChance)) {
      player.truePotentialCeiling = Math.min(
        player.truePotentialCeiling + BALANCE.draft.undraftedGemCeilingBonus,
        BALANCE.draft.ceilingMax,
      );
    }
    player.dataNotes = `${prospect.draftYear} 選秀落選新秀（${prospect.dataSource === 'real' ? '真實預測名單' : '隨機生成'}），可簽底薪合約`;
    league.players.push(player);
  }

  // 12) 歸檔（只含估計值）→ 回到休賽期 → 清空當屆選秀班（節省存檔）。
  const draftedProspects = (league.prospects ?? []).filter((p) => draftedIds.has(p.id));
  const result: DraftResult = {
    year: draftYear,
    date: draftDate,
    lottery,
    results: state.results,
    summerLeague: summerLeague.lines,
  };
  league.draftHistory = [...(league.draftHistory ?? []), result];
  state.status = 'done';
  // 選秀完成＝順位已全部公開，樂透揭曉狀態一次補滿（未揭曉前玩家可見
  // 資料不得含樂透順位，見 lottery.ts 揭曉閘門）。
  revealLotteryAll(league);
  league.season.phase = 'offseason';
  league.prospects = [];

  return {
    result,
    draftedProspects,
    undraftedProspects,
    restoredPicks: restored.length,
    lostPicks: lost.length,
    settleActions: settleActions.length,
    slotDuplicates: duplicates,
    aiDraftDayTrades: aiTrades.executed.length,
    signedRound1,
    signedRound2,
    rightsHeld,
    trimmedPlayers,
  };
}

// ------------------------------------------------------------------ 流程進度（供 seasonFlow offseasonSteps 用）

/**
 * 球員的夏季聯賽數據（階段 7：供球員視窗顯示）。
 * 查 League.draftHistory（歷屆 DraftResult.summerLeague），由近到遠找該球員
 * 最近一屆的數據行；沒打過夏季聯賽者回傳 null。資料已在歸檔裡（邏輯層
 * 保證正確）；介面層球員視窗尚未接上此函式者，顯示時呼叫它即可（見回報）。
 */
export function summerLeagueLineForPlayer(
  league: League,
  playerId: string,
): SummerLeagueLine | null {
  const history = [...(league.draftHistory ?? [])].sort((a, b) => b.year - a.year);
  for (const d of history) {
    const line = d.summerLeague.find((l) => l.playerId === playerId);
    if (line) return line;
  }
  return null;
}

export interface DraftProgress {
  stage: 'none' | 'preDraft' | 'lottery' | 'draft' | 'summerLeague' | 'done';
  draftYear: number;
  currentPick: number | null;
  currentTeamId: string | null;
  picksDone: number;
  picksTotal: number;
}

/** 休賽期目前的選秀進度（舊存檔無選秀欄位時回傳 stage 'none'，不壞）。 */
export function getDraftProgress(league: League): DraftProgress {
  const draftYear = upcomingSeasonYear(league);
  const state = league.draftState;
  const phase = league.season.phase;
  if (state && state.year === draftYear && state.status === 'done') {
    return { stage: 'done', draftYear, currentPick: null, currentTeamId: null, picksDone: state.results.length, picksTotal: state.slots.length };
  }
  if (state && state.year === draftYear && state.status === 'inProgress') {
    const slot = currentPick(state);
    return {
      stage: 'draft',
      draftYear,
      currentPick: slot?.pick ?? null,
      currentTeamId: slot?.holderTeamId ?? null,
      picksDone: state.results.length,
      picksTotal: state.slots.length,
    };
  }
  if (phase === 'summerLeague') {
    return { stage: 'summerLeague', draftYear, currentPick: null, currentTeamId: null, picksDone: state?.results.length ?? 0, picksTotal: state?.slots.length ?? 60 };
  }
  if (league.draftLottery && league.draftLottery.year === draftYear) {
    return { stage: 'lottery', draftYear, currentPick: null, currentTeamId: null, picksDone: 0, picksTotal: 60 };
  }
  if ((league.prospects ?? []).length > 0 && league.draftClassMeta?.year === draftYear) {
    return { stage: 'preDraft', draftYear, currentPick: null, currentTeamId: null, picksDone: 0, picksTotal: 60 };
  }
  return { stage: 'none', draftYear, currentPick: null, currentTeamId: null, picksDone: 0, picksTotal: 60 };
}
