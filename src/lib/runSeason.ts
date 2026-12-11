/**
 * 完整賽季驅動（階段 3 整合層）
 * ============================================================
 * - runFullSeason(league, rng, opts?)：從 league.season.currentDate 一路跑完
 *   例行賽 → 明星賽（明星賽週內）→ 附加賽 → 季後賽（逐輪）→ 頒獎 →
 *   休賽期 → 換季，回傳每季摘要。供 scripts/run-ten-seasons.ts 使用，
 *   也是階段 3 各模組接起來的證明（例行賽／附加賽／季後賽／明星賽／
 *   獎項／歷史／換季／歸檔全走同一條路）。
 *   流程細節：
 *   - 例行賽用 season.ts 的 simulateUntil＋applySimulatedGames（純函式＋寫回），
 *     明星賽週前停一次、打明星賽（allstar.ts），再打完例行賽。
 *   - 附加賽與季後賽走 playoffs.ts（simulatePlayIn／createBracket＋
 *     runBracketRound 逐輪）；每輪比賽經 applySimulatedGames 寫回。
 *   - 頒獎：例行賽數據（aggregateSeasonStats，只餵例行賽比賽）＋排名
 *     （computeStandings＋rankConference）＋球員／球隊／職員 → selectAwards；
 *     ballotsToAwards 寫入 season.awards，season.championTeamId 寫入冠軍；
 *     再以 toPlayoffBracketResult 轉接後呼叫 recordSeason＋appendSeasonHistory。
 *   - MIP 的上季 ppg：有上一季 SeasonHistory 時取上一季例行賽 ppg，
 *     否則取 player.stats2025_26.ppg（第一季）。
 *   - 最後呼叫 rolloverSeason 換季（歸檔舊賽季比賽、新賽程、新賽季游標）。
 *     回傳的摘要是換季「前」的賽季結果。
 * - playoffsRunner：seasonFlow.ts 的 PlayoffRunner adapter（約 10 行概念，
 *   見各方法的註解）：把 playoffs.ts 的函式包成 seasonFlow 注入介面，
 *   並把 bracket.east／west／finals 的 games 以 flattenBracketGames 攤平成
 *   games 陣列。附加賽結果除了 seasonFlow 的形狀外，另帶 playoffs.ts 的
 *   seeds（供 createBracket 決定第 7／8 種子）。
 * - toPlayoffBracketResult(bracket, playInResult?)：把 playoffs.ts 的
 *   PlayoffBracket 轉成 history.ts 要的 PlayoffBracketResult：
 *   由 bracket.series 逐輪推導每隊 PlayoffResult（冠軍／亞軍／分區決賽／
 *   準決賽／首輪；附加賽淘汰者為 'playIn'；其餘未列出者 recordSeason
 *   視為 'missedPlayoffs'）。
 * - buildLeagueFromRoster(players, opts?)：由名單 JSON 建 League
 *   （與 scripts/calibrate-phase2.ts 的 buildLeague 同結構，外加
 *   league.contracts——由 contractsFromRoster 從球員合約快照建出——
 *   與 seasonHistory／archivedGames／expiredContracts 空陣列）。
 * - 決定性：亂數只用傳入的 Rng；同一種子、同一聯盟 → 完全同一結果
 *   （見 tests/determinism.test.ts）。
 */
import { BALANCE, TEAMS_META } from '../config.ts';
import type { AwardBallot, Game, League, PlayoffBracketResult, PlayoffResult, Player, Team } from '../types.ts';
import { createRng, hashSeed } from './rng.ts';
import type { Rng } from './rng.ts';
import { generateSchedule, scheduleDatesForYear, seasonIdForYear } from './schedule.ts';
import { addDays, applySimulatedGames, simulateUntil } from './season.ts';
import { aggregateSeasonStats, leagueAverages } from './seasonStats.ts';
import { computeStandings, rankConference, type StandingRow } from './standings.ts';
import {
  createBracket,
  flattenBracketGames,
  runBracketRound,
  simulatePlayIn,
  simulateSeries,
  simulatePlayoffs,
  aggregatePlayoffStats,
  type PlayoffBracket,
  type PlayoffBracketState,
  type PlayoffRound,
  type PlayInResult as PlayoffsPlayInResult,
  type PlayoffSeries as PlayoffsSeries,
} from './playoffs.ts';
import { allStarMvpScore, simulateAllStarGame, type AllStarResult } from './allstar.ts';
import { ballotsToAwards, selectAwards } from './awards.ts';
import { appendSeasonHistory, recordSeason } from './history.ts';
import { contractsFromRoster, rolloverSeason, type RolloverResult } from './rollover.ts';
import { enforceOpeningDayRosters, type OpeningDayEnforcementResult } from './offseason.ts';
import { createInitialDraftPicks, type DraftPickOwnershipData } from './trade.ts';
import { DRAFT_PICK_OWNERSHIP } from './draftPickOwnershipData.ts';
import type { PlayoffRunner, PlayInResult as FlowPlayInResult, PlayoffSeries as FlowPlayoffSeries, PlayoffBracket as FlowPlayoffBracket } from './seasonFlow.ts';
import type { RotationPlan } from './sim.ts';
import { advanceInjuries, applyGameInjuries, teamsPlayedOn } from './injuries.ts';
import { generateLeagueStaff } from './staff.ts';
import { defaultPlayerMorale, defaultTeamChemistry } from './morale.ts';
import { applyAutoTacticsToAllTeams } from './tactics.ts';
import { assignAiPersonalities, syncTeamPhases } from './aiBehavior.ts';
import { ensureEventState } from './events.ts';

// ------------------------------------------------------------------ 完整賽季摘要

export interface SeasonSummary {
  season: number;
  champion: string | null;
  runnerUp: string | null;
  fmvp: string | null;
  mvp: string | null;
  roy: string | null;
  awards: AwardBallot[];
  /** 例行賽最終排名（rankConference 輸出，含 seed） */
  standings: StandingRow[];
  /** 冠軍的例行賽種子（1–8；供各種子奪冠次數統計） */
  championSeed: number | null;
  /** 聯盟平均：例行賽 vs 季後賽（leagueAverages 輸出） */
  regularAvg: ReturnType<typeof leagueAverages>;
  playoffAvg: ReturnType<typeof leagueAverages>;
  /** 明星賽摘要（skipAllStar 時為 null） */
  allStar: { date: string; mvpPlayerId: string; homeScore: number; awayScore: number } | null;
  /** 本季打完的比賽場數（例行賽 1230＋附加賽 6＋季後賽，不含明星賽） */
  gamesPlayed: number;
  /** 換季結果（歸檔場數、新到期合約、新賽季開幕日）；提早停止時為佔位值（未換季） */
  rollover: RolloverResult;
  /** 是否因 shouldStop 回呼而提早停止（只在例行賽推進段發生；true 時本季未打完，獎項／季後賽／換季皆未執行） */
  stoppedEarly: boolean;
  /** 階段 5 修正回合：開季前強制裁員結果（第一天開打前執行；名單已合法時
   * waived 為空陣列；中途停止後再次呼叫 runFullSeason 繼續推進時亦會再執行，
   * 但名單已合法故為空操作）。 */
  openingDayTrim: OpeningDayEnforcementResult | null;
}

export interface RunFullSeasonOptions {
  /**
   * 每日鉤子（階段 5 整合）：例行賽每模擬完一天呼叫一次（date 為當天日期，
   * 在當天比賽模擬完之後、寫回前；呼叫端不得依賴 league.season.currentDate，
   * 因為 runFullSeason 是整段模擬完才一次寫回）。用途：AI 交易定期掃描、
   * 讓渡每日結算等流程層工作（見 tradeFlow.runDailyTradeDuties）。
   */
  onDay?: (date: string) => void;
  /** 每輪前手動改輪替：key = teamId（附加賽與季後賽皆用） */
  rotationOverrides?: Record<string, RotationPlan>;
  /** 階段 7：帶傷上陣決定（playerId → true 硬上／false 不硬上；玩家隊
   * 由 UI 傳入明確決定；未傳入者走 decidePlayThroughInjury——玩家隊
   * 預設不硬上、AI 依情況自動決定）。 */
  playThroughDecisions?: Record<string, boolean>;
  /** 跳過明星賽（預設 false：明星賽週內打一場） */
  skipAllStar?: boolean;
  /** 每打完一輪季後賽呼叫一次（供腳本／UI 在輪間暫停或記錄） */
  onRound?: (round: PlayoffRound, series: PlayoffsSeries[]) => void;
  /**
   * 例行賽推進中呼叫；回傳 true 即停止（只在例行賽推進段檢查，季後賽段不檢查）。
   * 停止時 runFullSeason 回傳 stoppedEarly=true 的部分摘要：已打比賽已寫回 league、
   * currentDate 停在當天結束、狀態一致可存檔；之後再次呼叫 runFullSeason 可繼續
   * （明星賽只打一次：已有明星賽比賽時不再重打）。
   */
  shouldStop?: () => boolean;
  /**
   * 跳過季末換季（預設 false：打完即換季）。
   * 供 UI 流程／驗證腳本使用：季後賽打完、頒獎後停在休賽期（phase='offseason'、
   * currentSeason 仍為本季、currentDate 停在總決賽結束日），由整合層先跑休賽期
   * （beginOffseason／endFreeAgencyMarket），再以 completeOffseasonAndRollover
   * 換季——休賽期新簽合約的 signedOn 落在剛結束賽季的例行賽結束日之後，
   * 換季時須跳過遞減（見 rollover.ts 階段 4 第二輪修正）。跳過時回傳的
   * summary.rollover 為佔位值（fromSeason＝toSeason＝本季），stoppedEarly=false。
   */
  skipRollover?: boolean;
}

// ------------------------------------------------------------------ PlayoffRunner adapter（供 seasonFlow.ts 注入）

/**
 * playoffs.ts → seasonFlow.ts 的 adapter。
 * seasonFlow 不直接 import playoffs.ts，改由此物件注入；本 adapter 是兩者之間
 * 唯一的轉接點（約 10 行概念：形狀轉換＋games 攤平）。
 * 注意：runPlayIn 的回傳值除了 seasonFlow 的 PlayInResult 形狀外，另帶
 * playoffs.ts 的 seeds；createBracket 收到 seasonFlow 傳回的附加賽結果時，
 * 從該 seeds 欄位還原季後賽模組要的形狀（seasonFlow 本身不解讀它）。
 */
export const playoffsRunner: PlayoffRunner = {
  runPlayIn(league, rng, opts) {
    const result = simulatePlayIn(league, rng, {
      playThroughDecisions: (opts?.playThroughDecisions as Record<string, boolean> | undefined),
    });
    const out: FlowPlayInResult & { seeds: PlayoffsPlayInResult['seeds'] } = {
      qualifiedTeamIds: [...Object.values(result.seeds.east), ...Object.values(result.seeds.west)],
      eliminatedTeamIds: result.eliminated,
      games: result.games,
      seeds: result.seeds,
      // 階段 7：附加賽傷病（只回傳，seasonFlow 套用到聯盟）。
      injuries: result.injuries,
    };
    return out;
  },
  runSeries(league, homeTeamId, awayTeamId, round, rng, opts) {
    const s = simulateSeries(league, homeTeamId, awayTeamId, round as PlayoffRound, rng, {
      rotationOverrides: opts?.rotationOverrides as Record<string, RotationPlan> | undefined,
      playThroughDecisions: opts?.playThroughDecisions as Record<string, boolean> | undefined,
    });
    return toFlowSeries(s);
  },
  runPlayoffs(league, rng) {
    const bracket = simulatePlayoffs(league, rng);
    const out: FlowPlayoffBracket = {
      championTeamId: bracket.championTeamId,
      series: [...bracket.east, ...bracket.west, ...(bracket.finals ? [bracket.finals] : [])].map(toFlowSeries),
      games: flattenBracketGames(bracket),
    };
    return out;
  },
  createBracket(league, playInResult, rng) {
    const seeds = (playInResult as unknown as { seeds?: PlayoffsPlayInResult['seeds'] } | undefined)?.seeds;
    const playIn: PlayoffsPlayInResult | undefined = seeds
      ? { games: playInResult?.games ?? [], seeds, eliminated: playInResult?.eliminatedTeamIds ?? [] }
      : undefined;
    return createBracket(league, playIn, rng);
  },
  runBracketRound(league, bracketState, round, rng, opts) {
    const series = runBracketRound(league, bracketState as PlayoffBracketState, round as PlayoffRound, rng, {
      rotationOverrides: opts?.rotationOverrides as Record<string, RotationPlan> | undefined,
      playThroughDecisions: opts?.playThroughDecisions as Record<string, boolean> | undefined,
    });
    return series.map(toFlowSeries);
  },
};

function toFlowSeries(s: PlayoffsSeries): FlowPlayoffSeries {
  return {
    round: s.round,
    homeTeamId: s.homeTeamId,
    awayTeamId: s.awayTeamId,
    winnerTeamId: s.winnerTeamId,
    homeWins: s.homeWins,
    awayWins: s.awayWins,
    games: s.games,
    // 階段 7：系列賽傷病（只回傳，seasonFlow 套用到聯盟）。
    injuries: s.injuries,
  };
}

// ------------------------------------------------------------------ 轉接器：PlayoffBracket → PlayoffBracketResult

const RESULT_BY_ROUND: Record<PlayoffRound, PlayoffResult> = {
  firstRound: 'firstRound',
  conferenceSemis: 'semifinals',
  conferenceFinals: 'conferenceFinals',
  finals: 'runnerUp', // 總冠軍賽敗者為亞軍（勝者隨後覆寫為 champion）
};

export function toPlayoffBracketResult(
  bracket: PlayoffBracket,
  playInResult?: PlayoffsPlayInResult,
): PlayoffBracketResult {
  const results: Record<string, PlayoffResult> = {};
  const allSeries = [...bracket.east, ...bracket.west, ...(bracket.finals ? [bracket.finals] : [])];
  for (const s of allSeries) {
    const loser = s.winnerTeamId === s.homeTeamId ? s.awayTeamId : s.homeTeamId;
    results[loser] = RESULT_BY_ROUND[s.round];
  }
  if (bracket.championTeamId) results[bracket.championTeamId] = 'champion';
  if (bracket.runnerUpTeamId) results[bracket.runnerUpTeamId] = 'runnerUp';
  for (const teamId of playInResult?.eliminated ?? []) {
    if (!results[teamId]) results[teamId] = 'playIn';
  }
  return {
    championTeamId: bracket.championTeamId,
    runnerUpTeamId: bracket.runnerUpTeamId,
    fmvpPlayerId: bracket.fmvpPlayerId,
    results,
  };
}

// ------------------------------------------------------------------ 建聯盟

export function buildLeagueFromRoster(
  players: Player[],
  opts: {
    id?: string;
    name?: string;
    userTeamId?: string;
    seed?: number;
    /** 開季死錢（階段 4 整合：contracts-2025-26.json 的 lastKnownDeadCap2026_27，
     * 見 data/roster-2026-27.json 頂層 deadMoney；未傳時各隊死錢為空）。
     * 寫入 Team.deadMoney，換季時認列年數 −1（見 rollover.ts）。 */
    deadMoney?: Array<{ teamId: string; playerId: string; amount: number; seasonsRemaining: number }>;
    /** 不套用真實選秀權歸屬（預設套用；見上方 initialPicks 說明）。 */
    skipRealDraftPickOwnership?: boolean;
    /** 開局球隊定位覆寫（階段 5 整合：未傳時以 classifyTeam 按輪替前 8 人
     * 平均 Overall 推算——開季尚無戰績；傳入時直接採用，供測試固定定位用）。 */
    teamPhases?: Record<string, 'contender' | 'competitive' | 'rebuilding'>;
  } = {},
): League {
  // 階段 4b：名單匯入的真實球員沒有 targetMinutes／satisfaction／morale 欄位
  // （585 人皆無）；不補的話 scoreOffer 會算出 NaN、自由球員市場上真實球員
  // 永遠簽不下來（見 phase4b-diagnosis.md）。在此按 Overall 分層補預設值，
  // 已有值者不覆寫；各模組另有 targetMinutesOf／satisfactionOf 防禦性預設值。
  for (const p of players) {
    const rec = p as unknown as Record<string, unknown>;
    if (typeof rec.targetMinutes !== 'number' || !Number.isFinite(rec.targetMinutes as number)) {
      rec.targetMinutes = p.overall >= 85 ? 32 : p.overall >= 78 ? 26 : p.overall >= 70 ? 18 : 10;
    }
    if (typeof rec.satisfaction !== 'number' || !Number.isFinite(rec.satisfaction as number)) {
      rec.satisfaction = 70;
    }
    if (typeof rec.morale !== 'number' || !Number.isFinite(rec.morale as number)) {
      rec.morale = 80;
    }
    // 階段 7：真實名單匯入的球員沒有 fatigue／health／injury 欄位
    // （皆為 undefined）：疲勞視為 0、健康、無傷病。缺了這三個預設值，
    // injuryProbability 會算出 NaN（rng.chance(NaN) 永遠 false，整季零受傷），
    // 且 rotationWithoutInjured 會把 undefined 誤判為受傷。
    if (typeof rec.fatigue !== 'number' || !Number.isFinite(rec.fatigue as number)) {
      rec.fatigue = 0;
    }
    if (typeof rec.health !== 'string') {
      rec.health = 'healthy';
    }
    if (rec.injury === undefined) {
      rec.injury = null;
    }
  }
  const deadByTeam = new Map<string, Array<{ playerId: string; amount: number; seasonsRemaining: number }>>();
  for (const e of opts.deadMoney ?? []) {
    const list = deadByTeam.get(e.teamId) ?? [];
    list.push({ playerId: e.playerId, amount: e.amount, seasonsRemaining: e.seasonsRemaining });
    deadByTeam.set(e.teamId, list);
  }
  const teams: Team[] = TEAMS_META.map((t) => ({
    id: t.id,
    name: t.name,
    nameZh: t.nameZh,
    abbreviation: t.abbreviation,
    conference: t.conference,
    division: t.division,
    city: t.city,
    colors: { primary: '#000000', secondary: '#ffffff' },
    // 全部球員進 rosterIds（7d 已移除雙向合約）。
    rosterIds: players.filter((p) => p.teamId === t.id).map((p) => p.id),
    gLeagueIds: [],
    deadMoney: deadByTeam.get(t.id) ?? [],
    gLeagueIds: [],
    tactics: {
      pace: 50,
      threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 0, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true },
    staffIds: [],
    draftPickIds: [],
    phase: 'competitive',
    aiPersonality: 'balanced',
    wins: 0,
    losses: 0,
  }));
  const dates = scheduleDatesForYear(BALANCE.season.startYear);
  // 階段 5：開局每隊自己未來 7 年的首輪＋次輪共 420 張（2027–2033 年），
  // 真實已交易出去的歸屬按研究檔套用（見 trade.ts applyDraftPickOwnership，
  // 資料見 src/lib/draftPickOwnershipData.ts；opts.skipRealDraftPickOwnership
  // 可關閉，回到全數原屬持有——供不需要真實歸屬的舊測試／對照用）。
  const initialPicks = createInitialDraftPicks(
    teams,
    BALANCE.season.startYear + 1,
    opts.skipRealDraftPickOwnership ? undefined : DRAFT_PICK_OWNERSHIP,
  );
  for (const t of teams) {
    t.draftPickIds = initialPicks.filter((p) => p.currentTeamId === t.id).map((p) => p.id);
  }
  const league: League = {
    id: opts.id ?? 'league',
    name: opts.name ?? 'League',
    currentSeason: BALANCE.season.startYear,
    season: {
      id: seasonIdForYear(BALANCE.season.startYear),
      year: BALANCE.season.startYear,
      currentDate: addDays(dates.seasonStart, -1),
      // 階段 7：新遊戲是季前（開幕日前一天），不是例行賽——與換季後
      // rolloverSeason 的 preseason 一致；runFullSeason 開打時再設為 regular。
      phase: 'preseason',
      standings: {},
      championTeamId: null,
      awards: [],
    },
    teams,
    players,
    prospects: [],
    picks: initialPicks,
    draftPicks: initialPicks,
    staff: [],
    games: [],
    transactions: [],
    history: [],
    seasonHistory: [],
    contracts: contractsFromRoster(players as unknown as Parameters<typeof contractsFromRoster>[0]),
    expiredContracts: [],
    archivedGames: [],
    growthReports: [],
    userTeamId: opts.userTeamId ?? 'LAL',
    seed: opts.seed ?? 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
  };
  // 階段 5 整合：開局定位由 classifyTeam 按輪替前 8 人平均 Overall 推算
  // （開季尚無戰績；戰績出來後 tradeFlow 每次掃描前會按當季戰績重算）。
  // opts.teamPhases 可直接指定（供測試固定定位）。定位影響估價的偏好加成
  // 與交易區塊。
  // 階段 7 修正：本段舊版寫在 `return {...} as League;` 之後，是永遠執行
  // 不到的死碼（且 `league` 在該位置根本未定義）——開局 30 隊實際全是
  // 寫死的 'competitive'，定位機制等於休眠；現移到 return 之前真正執行。
  // 階段 9：開局個性以種子亂數生成（同種子兩次開局相同）、定位綜合判定
  // 並寫入原因字串；opts.teamPhases 覆寫者保留覆寫定位、原因標明覆寫。
  assignAiPersonalities(league, createRng(hashSeed(`phase9-personality:${opts.seed ?? 0}`)));
  syncTeamPhases(league, { force: true });
  if (opts.teamPhases) {
    for (const t of league.teams) {
      const override = opts.teamPhases[t.id];
      if (override) {
        t.phase = override;
        t.phaseReason = `${t.phaseReason ?? ''}（開局覆寫定位）`;
      }
    }
  }
  // 階段 9：事件佇列／設定／紀錄簿重置（新遊戲不帶舊事件）。
  league.decisionEvents = [];
  league.infoEvents = [];
  league.eventSettings = undefined;
  league.leagueRecords = undefined;
  league.coreExtensionLog = [];
  league.minutesDemandWatch = {};
  ensureEventState(league);
  // 階段 8：開局生成 30 隊職員（總教練用真實姓名，其餘生成姓名）、
  // 士氣／化學反應預設狀態、全聯盟（含玩家隊）自動戰術——玩家預設戰術與 AI 同邏輯，不開局被扣配合分。
  // 新遊戲重置必須包含這三者（見 tests/phase8-reset.test.ts）。
  generateLeagueStaff(league, createRng(hashSeed(`phase8-opening:${league.id}:${opts.seed ?? 0}`)), dates.seasonStart);
  league.playerMorale = {};
  league.teamChemistry = {};
  league.tradeDemands = [];
  league.staffMarket = [];
  for (const p of league.players) {
    if (p.teamId) league.playerMorale[p.id] = defaultPlayerMorale(p.id);
  }
  for (const t of league.teams) {
    league.teamChemistry[t.id] = defaultTeamChemistry(t.id);
  }
  applyAutoTacticsToAllTeams(league);
  return league;
}

// ------------------------------------------------------------------ 完整賽季

/** 例行賽比賽（明星賽／附加賽／季後賽除外） */
function regularGamesOf(league: League): Game[] {
  return league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
}

/** 上季場均得分（MIP 用）：有上一季 SeasonHistory 時取上一季例行賽 ppg，否則 undefined（selectAwards 退回 stats2025_26） */
function prevSeasonPpgOf(league: League): Record<string, number> {
  const prev = (league.seasonHistory ?? []).at(-1);
  if (!prev) return {};
  const out: Record<string, number> = {};
  for (const row of prev.playerSeasons) out[row.playerId] = row.regular.ppg;
  return out;
}

export function runFullSeason(league: League, rng: Rng, opts: RunFullSeasonOptions = {}): SeasonSummary {
  const season = league.currentSeason;
  const dates = scheduleDatesForYear(season);
  const teamIds = league.teams.map((t) => t.id);
  const meta = league.teams.map((t) => ({ id: t.id, conference: t.conference, division: t.division }));

  // 階段 5 整合修正：開季即把階段設為例行賽。換季後階段停在 'offseason'，
  // 連跑下一季時若不重設，onDay 內的 runScheduledAiTrades 會把整季誤判為
  // 休賽期窗口、跳過交易截止日檢查（第一輪 10 季連跑實測：第 2–10 季
  // 截止日後仍成交 50 筆，皆為此因；第 1 季因開局 phase='regular' 不受影響）。
  // 季後賽／總冠軍賽階段不在此細分：截止日規則只分「休賽期」與「非休賽期」，
  // 'regular' 已能正確擋下截止日後交易；賽季末仍由下方收尾設為 awards／offseason。
  league.season.phase = 'regular';

  // 階段 5 修正回合：開季前名單檢查＋強制裁員——休賽期／季前交易用 21 人上限
  // 把球隊推到 16–17 人、或開局資料本身超編（MIL／LAC 標準 16 人），若無開季
  // 檢查會帶著 16 人打完整季。本函式在第一天開打前把超編球隊裁回 15 人，走讓渡
  // 並立即結算；名單已合法時為空操作、可重複呼叫（中途停止後再次呼叫
  // runFullSeason 繼續推進時亦然）。
  // 注意：沿用上一輪整合修掉的「換季後階段殘留」教訓——此處只裁員、不動 phase。
  const openingDayTrim = enforceOpeningDayRosters(league);

  // ---- 例行賽（明星賽週前停一次、打明星賽、再打完）----
  if (league.games.length === 0) {
    league.games = generateSchedule(season, rng);
  }
  let allStarSummary: SeasonSummary['allStar'] = null;

  /** 提早停止時的部分摘要：已打比賽已寫回、currentDate 停在當天結束；
   * 獎項／季後賽／換季皆未執行（rollover 為佔位值），之後再次呼叫
   * runFullSeason 可繼續推進（明星賽已有比賽時不再重打）。 */
  const partialSummary = (): SeasonSummary => {
    const playedRegular = regularGamesOf(league);
    const finalRegular = playedRegular.filter((g) => g.status === 'final');
    return {
      season,
      champion: null,
      runnerUp: null,
      fmvp: null,
      mvp: null,
      roy: null,
      awards: [],
      standings: rankConference(computeStandings(playedRegular, teamIds), playedRegular, meta),
      championSeed: null,
      regularAvg: leagueAverages(playedRegular),
      playoffAvg: leagueAverages([]),
      allStar: allStarSummary,
      gamesPlayed: finalRegular.length,
      rollover: { fromSeason: season, toSeason: season, archivedGames: 0, expiredContracts: [], newSeasonStart: '' },
      stoppedEarly: true,
      openingDayTrim,
    };
  };

  let { played, stoppedEarly, lastDate } = simulateUntil(
    league,
    addDays(dates.allStarBreakStart, -1),
    rng,
    opts.shouldStop,
    (date, dayPlayed, dayInjuries) => {
      // 階段 7：例行賽每日傷病——套用當天比賽傷病、每日推進（復出／復發／
      // 缺席場數計數），再跑呼叫端的每日鉤子（AI 交易／讓渡）。
      if (dayInjuries && dayInjuries.length > 0) applyGameInjuries(league, dayInjuries, date);
      advanceInjuries(league, date, rng, { gamesToday: teamsPlayedOn(dayPlayed ?? [], date) });
      opts.onDay?.(date);
    },
  );
  applySimulatedGames(league, played, lastDate);
  if (stoppedEarly) return partialSummary();

  // 明星賽只打一次：中途停止後再次呼叫 runFullSeason 繼續推進時，
  // 若明星賽已打過（league.games 已有 isAllStar 比賽），不再重打；
  // 摘要沿用既有比賽（MVP 由 box score 重算，與 allstar.ts 內部演算法一致）。
  if (!opts.skipAllStar) {
    const existingAllStar = league.games.find((g) => g.isAllStar);
    if (existingAllStar) {
      const mvpRows = existingAllStar.boxScore.map((row) => ({
        playerId: row.playerId,
        score: allStarMvpScore(row),
        points: row.points,
      }));
      mvpRows.sort((a, b) => b.score - a.score || b.points - a.points || (a.playerId < b.playerId ? -1 : 1));
      allStarSummary = {
        date: existingAllStar.date,
        mvpPlayerId: mvpRows[0]?.playerId ?? '',
        homeScore: existingAllStar.homeScore ?? 0,
        awayScore: existingAllStar.awayScore ?? 0,
      };
    } else {
      const allStar: AllStarResult = simulateAllStarGame(league, rng);
      applySimulatedGames(league, [allStar.game], allStar.date);
      allStarSummary = {
        date: allStar.date,
        mvpPlayerId: allStar.mvpPlayerId,
        homeScore: allStar.game.homeScore ?? 0,
        awayScore: allStar.game.awayScore ?? 0,
      };
    }
  }

  ({ played, stoppedEarly, lastDate } = simulateUntil(
    league,
    dates.seasonEnd,
    rng,
    opts.shouldStop,
    (date, dayPlayed, dayInjuries) => {
      // 階段 7：同上（明星賽後半段）。
      if (dayInjuries && dayInjuries.length > 0) applyGameInjuries(league, dayInjuries, date);
      advanceInjuries(league, date, rng, { gamesToday: teamsPlayedOn(dayPlayed ?? [], date) });
      opts.onDay?.(date);
    },
  ));
  applySimulatedGames(league, played, lastDate);
  if (stoppedEarly) return partialSummary();

  const regularGames = regularGamesOf(league);
  if (regularGames.filter((g) => g.status === 'final').length !== 1230) {
    throw new Error(
      `完整賽季失敗：例行賽只打了 ${regularGames.filter((g) => g.status === 'final').length} 場，應為 1230 場`,
    );
  }

  // ---- 附加賽 ----
  // 階段 7：附加賽傷病由 simulatePlayIn 回傳（本模組不改 league，
  // 見 playoffs.ts 模組開頭說明）；此處套用到聯盟、再逐日推進
  // （復出／復發／缺席場數計數，日期為附加賽各比賽日）。
  const playIn = simulatePlayIn(league, rng, {
    rotationOverrides: opts.rotationOverrides,
    playThroughDecisions: opts.playThroughDecisions,
  });
  applySimulatedGames(
    league,
    playIn.games,
    playIn.games.map((g) => g.date).sort().at(-1)!,
  );
  {
    const playInLast = playIn.games.map((g) => g.date).sort().at(-1)!;
    if (playIn.injuries.length > 0) applyGameInjuries(league, playIn.injuries, playInLast);
    const playInDates = [...new Set(playIn.games.map((g) => g.date))].sort();
    for (const d of playInDates) {
      advanceInjuries(league, d, rng, { gamesToday: teamsPlayedOn(playIn.games, d) });
    }
  }

  // ---- 季後賽（逐輪）----
  const bracketState = createBracket(league, playIn, rng);
  {
    const playInLast = playIn.games.map((g) => g.date).sort().at(-1)!;
    const roundStart = bracketState.nextStartDate;
    let d = addDays(playInLast, 1);
    while (d < roundStart) {
      advanceInjuries(league, d, rng);
      d = addDays(d, 1);
    }
  }
  const rounds: PlayoffRound[] = ['firstRound', 'conferenceSemis', 'conferenceFinals', 'finals'];
  for (const round of rounds) {
    const series = runBracketRound(league, bracketState, round, rng, {
      rotationOverrides: opts.rotationOverrides,
      playThroughDecisions: opts.playThroughDecisions,
    });
    const games = series.flatMap((s) => s.games);
    applySimulatedGames(
      league,
      games,
      games.map((g) => g.date).sort().at(-1)!,
    );
    opts.onRound?.(round, series);
    // 階段 7：本輪傷病套用到聯盟、再逐日推進（本輪各比賽日），
    // 最後推進輪間空檔日（下一輪開打日前一天為止）。
    {
      const roundLast = games.map((g) => g.date).sort().at(-1)!;
      const roundInjuries = series.flatMap((s) => s.injuries);
      if (roundInjuries.length > 0) applyGameInjuries(league, roundInjuries, roundLast);
      const roundDates = [...new Set(games.map((g) => g.date))].sort();
      for (const d of roundDates) {
        advanceInjuries(league, d, rng, { gamesToday: teamsPlayedOn(games, d) });
      }
    }
    if (round !== 'finals') {
      const roundLast = games.map((g) => g.date).sort().at(-1)!;
      const nextStart = bracketState.nextStartDate;
      let d = addDays(roundLast, 1);
      while (d < nextStart) {
        advanceInjuries(league, d, rng);
        d = addDays(d, 1);
      }
    }
  }
  const bracket: PlayoffBracket = {
    season: bracketState.season,
    east: bracketState.east,
    west: bracketState.west,
    finals: bracketState.finals,
    championTeamId: bracketState.championTeamId ?? '',
    runnerUpTeamId: bracketState.runnerUpTeamId ?? '',
    fmvpPlayerId: bracketState.fmvpPlayerId ?? '',
    seeds: bracketState.seeds,
  };
  league.season.championTeamId = bracket.championTeamId;

  // ---- 頒獎＋歷史 ----
  const lines = aggregateSeasonStats(regularGames, league.players);
  const standingsRows = rankConference(
    computeStandings(regularGames, teamIds),
    regularGames,
    meta,
  );
  const ballots = selectAwards({
    season,
    lines,
    standings: standingsRows,
    players: league.players,
    teams: league.teams,
    staff: league.staff,
    prevSeasonPpg: prevSeasonPpgOf(league),
  });
  league.season.awards = ballotsToAwards(ballots, season);
  league.season.phase = 'awards';
  const playoffLines = aggregatePlayoffStats(league.games, league.players);
  const history = recordSeason(league, toPlayoffBracketResult(bracket, playIn), ballots, lines, playoffLines);
  appendSeasonHistory(league, history);
  league.season.phase = 'offseason';

  const regularAvg = leagueAverages(regularGames);
  const playoffAvg = leagueAverages(league.games.filter((g) => g.isPlayoff));
  const championSeed =
    standingsRows.find((r) => r.teamId === bracket.championTeamId)?.seed ?? null;
  const ballotWinner = (type: string): string | null =>
    ballots.find((b) => b.type === type)?.winnerPlayerId ?? null;
  const gamesPlayed =
    regularGames.length + playIn.games.length + flattenBracketGames(bracket).length;

  const summary: SeasonSummary = {
    season,
    champion: bracket.championTeamId,
    runnerUp: bracket.runnerUpTeamId,
    fmvp: bracket.fmvpPlayerId,
    mvp: ballotWinner('MVP'),
    roy: ballotWinner('ROY'),
    awards: ballots,
    standings: standingsRows,
    championSeed,
    regularAvg,
    playoffAvg,
    allStar: allStarSummary,
    gamesPlayed,
    rollover: { fromSeason: season, toSeason: season, archivedGames: 0, expiredContracts: [], newSeasonStart: '' },
    stoppedEarly: false,
    openingDayTrim,
  };

  // ---- 換季（歸檔舊賽季、新賽程、新賽季游標）----
  // skipRollover=true 時停在休賽期不換季（UI 流程：休賽期先於換季，見上方選項說明）。
  if (!opts.skipRollover) {
    summary.rollover = rolloverSeason(league, rng);
  }
  return summary;
}

/** 供腳本使用的預設入口：由名單 JSON 建聯盟、跑一季（與 runFullSeason 相同，僅多做建聯盟一步） */
export function runSeasonFromRoster(players: Player[], seed: number): { league: League; summary: SeasonSummary } {
  const league = buildLeagueFromRoster(players, { seed });
  const summary = runFullSeason(league, createRng(seed));
  return { league, summary };
}
