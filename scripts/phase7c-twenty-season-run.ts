/**
 * 階段 7 第二輪修正（7c）驗收：20 季連跑（含選秀＋成長／傷病／訓練／退休）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7c-twenty-season-run.ts [種子...]
 * 預設種子 1–20；鏈路與階段 6 完全相同（runFullSeason → runDraftPhase
 * → runOffseasonAuto → 休賽期 AI 交易 3 輪 → trim → 開季檢查）。
 * 在階段 6 收集之外，另收集任務書第六節全部內容：
 * 1. 季後賽系列賽勝率（onRound 回呼，種子對戰表）與奪冠分布，對照階段 3；
 * 2. 傷病（每季人次、平均缺席場數、重傷人數、永久下降人數、缺席 10+ 場球員占比）；
 * 3. 成長（各年齡層平均變化、聯盟 OVR 前 10 名逐季、10 年後能力分布 vs 初始）；
 * 4. 新秀 5 年後 OVR 與順位關係（bust／steal，定義見 aggregate.rookies）；
 * 5. 退休（每季人數與平均年齡）；
 * 6. 訓練強度三檔對照（讀 scripts/phase7-training-probe-results.json 併入）；
 * 7. 經濟（逐季超稅／補發／薪資中位數／明星留人／違規 0）；
 * 8. 存檔大小（須 < 6 MB）。
 * 結果寫入 scripts/phase7c-twenty-season-results.json（註明 latest: true）。
 * 7b 新增收集（任務書）：逐季 90+ 人數、退休明細（最年輕 5 位＋原因、聯盟總人數）、
 * 38+ 先發名單、單一能力單季變化最大 10 例、OVR 單季變化最大升／降各 10 例與原因。
 * 7c 新增收集：逐季人口分項（總人數／有合約／自由球員／雙向／新進／退休＋離開
 * 海外人數、存檔大小）、Curry 逐季 OVR／目標上場時間／先發與否、雙向名單人數。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, canAdvanceToNextSeason, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { expectedSalary, getFreeAgencyState } from '../src/lib/freeAgency.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import { seasonYearForDate } from '../src/lib/injuries.ts';
import { retirementReasonOf } from '../src/lib/retirement.ts';
import { defaultRotation } from '../src/lib/rotation.ts';
import { computeStandings, rankConference } from '../src/lib/standings.ts';
import type { PlayoffRound } from '../src/lib/playoffs.ts';
import type { PlayoffSeries as FlowPlayoffSeries } from '../src/lib/seasonFlow.ts';
import {
  teamPayroll,
  salaryCapForSeason,
  taxLineForSeason,
  minSalaryLineForSeason,
  checkRosterLimits,
} from '../src/lib/salary.ts';
import {
  findContract,
  findPlayer,
  teamPlayers,
  contractCurrentSalary,
  standardCountOf,
} from '../src/lib/personnelUtil.ts';
import { listWaiverClaims } from '../src/lib/waivers.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { trueOverallOf } from '../src/lib/draftProspects.ts';
import { publicProspectView, exposureLabelOf } from '../src/lib/scouting.ts';
import { addDays } from '../src/lib/season.ts';
import { OFFSEASON_PHASES } from '../src/lib/trade.ts';
import type { DraftProspect, League, Player } from '../src/types.ts';

function mean1(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

function salaryOf(league: League, player: Player): number {
  const c = findContract(league, player.id);
  return c ? contractCurrentSalary(c) : 0;
}

const BANDS = [
  { label: '1-5', test: (pick: number) => pick >= 1 && pick <= 5 },
  { label: '6-14', test: (pick: number) => pick >= 6 && pick <= 14 },
  { label: '15-30', test: (pick: number) => pick >= 15 && pick <= 30 },
  { label: 'round2', test: (pick: number) => pick >= 31 && pick <= 60 },
] as const;

interface BandStats {
  band: string;
  n: number;
  trueOverallMean: number;
  trueOverallMin: number;
  trueOverallMax: number;
  potentialMean: number;
  potentialMin: number;
  potentialMax: number;
}

interface DraftSeasonRow {
  draftYear: number;
  classStrength: number;
  classLabel: string;
  realCount: number;
  estimatedCount: number;
  bands: BandStats[];
  undrafted: { n: number; trueOverallMean: number; potentialMean: number };
  scoutError: {
    meanAbsError: number;
    byExposure: Array<{ exposure: string; n: number; meanAbsError: number }>;
    overestimated: number;
    underestimated: number;
    threshold: number;
  };
  aiPickSanity: {
    meanPickDistance: number;
    /** 前 5 順位的平均順位差（階段 6 修正回合新增：狀元選錯人主要發生在前段，須單獨看）。 */
    top5MeanDistance: number;
    perTeam: Array<{ teamId: string; picks: number; meanDistance: number }>;
    worstTeams: Array<{ teamId: string; meanDistance: number }>;
  };
  lottery: { firstPickSeed: number; firstPickTeamId: string; topFourTeamIds: string[] };
  rookieContracts: {
    round1Year1Total: number;
    round1Year1AvgPerTeamPctOfCap: number;
    round1FourYearTotal: number;
    round1Signed: number;
    round2Signed: number;
    rightsHeld: number;
  };
  aiDraftDayTrades: number;
  restoredPicks: number;
  lostPicks: number;
  settleActions: number;
  slotDuplicates: number;
}

interface SeasonRow {
  season: number;
  seed: number;
  champion: string | null;
  seconds: number;
  cap: number;
  taxLine: number;
  minLine: number;
  overTaxTeams: string[];
  belowFloorTeams: string[];
  draft: DraftSeasonRow;
  rosterDaily: { daysChecked: number; violationDays: number; violations: number };
  offseason: {
    signed: number;
    fillSigned: number;
    /** 補滿簽約首年最高金額（階段 7 收尾新增：驗收補滿溢價單張上限）。 */
    fillMaxFirstYear: number;
    /** 首年最高的補滿合約（球員／球隊／金額／例外種類）。 */
    fillMaxContract: { teamId: string; playerId: string; playerName: string; overall: number; firstYear: number; exception: string } | null;
    /** 空間例外補滿（v3 溢價簽約）的張數與首年總額。 */
    fillCapSpace: { n: number; totalUsd: number };
    shortfallDistributed: Array<{ teamId: string; total: number }>;
    shortfallStillBelow: Array<{ teamId: string; payroll: number; floor: number }>;
    starRetention: { expiring: number; retained: number; left: number };
    violations: string[];
    gateOk: boolean;
  };
  trades: { inSeason: number; offseason: number; validationsFailed: number };
  waiverClaims: number;
  saveMB: number;
  // ---- 階段 7 新增 ----
  series: SeriesRow[];
  championSeed: number | null;
  injuries: InjurySeasonRow;
  growth: GrowthSeasonRow;
  retirements: RetirementSeasonRow;
  /** 7b：本季開季 38 歲以上先發（姓名／年齡／Overall／球隊）。 */
  starters38Plus: Array<{ name: string; age: number; overall: number; teamId: string }>;
  /** 7c：本季開季人口分項（開季快照；退休＋離開為本季結束後休賽期的流出數）。 */
  population: {
    total: number; rostered: number; freeAgents: number; gLeague: number; twoWay: number;
    newEntrants: number; newEntrantsSigned: number;
    retired: number; overseasLeft: number;
    /** 本季休賽期實際進入聯盟的人數（含當季就退休者；見下方 flowCheck 註解）。 */
    entered: number;
  };
  /** 7c：本季開季 Curry 狀態（OVR／目標上場時間／是否先發；退休後只留 retired）。 */
  curry: { overall: number; age: number; teamId: string | null; targetMinutes: number; isStarter: boolean; retired: boolean };
  /** 7b：單一能力單季變化最大 10 例（升）與 10 例（降）。 */
  ratingExtremes: { topGains: RatingExtreme[]; topDeclines: RatingExtreme[] };
  /** 7b：OVR 單季變化最大 10 例（升）與 10 例（降）與原因。 */
  ovrExtremes: { topGains: OvrExtreme[]; topDeclines: OvrExtreme[] };
  medianPayroll: number;
  totalPayroll: number;
}

interface SeriesRow {
  season: number;
  round: PlayoffRound;
  highSeed: number;
  lowSeed: number;
  highTeamId: string;
  lowTeamId: string;
  winnerSeed: number;
  winnerTeamId: string;
  games: string;
}

interface InjurySeasonRow {
  incidents: number;
  incidentsPerTeam: number;
  majorIncidents: number;
  majorPerTeam: number;
  avgGamesMissedPerIncident: number;
  permanentDeclinePlayers: number;
  playersMissed10Plus: number;
  playersMissed10PlusPct: number;
  rosteredPlayers: number;
}

interface GrowthSeasonRow {
  byAge: Record<string, { n: number; avgDelta: number }>;
  top10: Array<{ name: string; overall: number; age: number; teamId: string | null }>;
  rosteredMean: number;
  rosteredMedian: number;
  rosteredBands: Record<string, number>;
  /** 7b：90+ 人數（目標：每季都有 90+ 球員）。 */
  n90Plus: number;
}

interface RetirementSeasonRow {
  n: number;
  avgAge: number;
  avgOverall: number;
  byAge: Record<string, number>;
  /** 7b：最年輕 5 位（姓名／年齡／Overall／原因）。 */
  youngest5: Array<{ name: string; age: number; overall: number; reason: string }>;
  /** 7b：按原因分組計數。 */
  byReason: Record<string, number>;
  /** 7b：本季開季聯盟球員總數（未退休者；目標：維持穩定）。 */
  totalPlayers: number;
}

interface RatingExtreme {
  season: number;
  name: string;
  age: number;
  teamId: string | null;
  key: string;
  delta: number;
  overallDelta: number;
}

interface OvrExtreme {
  season: number;
  name: string;
  age: number;
  teamId: string | null;
  overallDelta: number;
  reason: string;
}

interface RookieTrack {
  draftYear: number;
  pick: number | null;
  playerId: string;
  name: string;
  overallAtDraft: number;
  potential: number;
}

interface RookieFiveYearRow {
  draftYear: number;
  pick: number | null;
  playerId: string;
  name: string;
  overallAtDraft: number;
  potential: number;
  overall5y: number;
  retiredBy5y: boolean;
  bust: boolean;
  steal: boolean;
}

function bandOf(overall: number): string {
  if (overall >= 85) return '85+';
  if (overall >= 80) return '80-84';
  if (overall >= 75) return '75-79';
  if (overall >= 70) return '70-74';
  return '<70';
}

function ageBandOf(age: number): string {
  if (age <= 24) return '19-24';
  if (age <= 29) return '25-29';
  if (age <= 34) return '30-34';
  return '35+';
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round(((sorted[mid - 1]! + sorted[mid]!) / 2) * 10) / 10 : sorted[mid]!;
}

function p25Of(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * 0.25)]!;
}

function p75Of(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * 0.75)]!;
}

/** 季後賽對戰表種子（沿用 run-twenty-seasons.ts 的做法：第 7／8 種子為附加賽結果）。 */
function bracketSeeds(league: League): { seed1: string[]; seedOf: Map<string, number> } {
  const regularGames = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
  const teamIds = league.teams.map((t) => t.id);
  const meta = league.teams.map((t) => ({ id: t.id, conference: t.conference, division: t.division }));
  const rows = rankConference(computeStandings(regularGames, teamIds), regularGames, meta);
  const seedOf = new Map<string, number>();
  for (const r of rows) if (r.seed <= 6) seedOf.set(r.teamId, r.seed);
  const winnerOf = (gameId: string): string => {
    const g = league.games.find((x) => x.id === gameId);
    if (!g || g.homeScore === null || g.awayScore === null) throw new Error(`附加賽比賽 ${gameId} 找不到或未打完`);
    return g.homeScore > g.awayScore ? g.homeTeamId : g.awayTeamId;
  };
  for (const prefix of ['E', 'W']) {
    seedOf.set(winnerOf(`PI-${league.currentSeason}-${prefix}78`), 7);
    seedOf.set(winnerOf(`PI-${league.currentSeason}-${prefix}8`), 8);
  }
  return { seed1: rows.filter((r) => r.seed === 1).map((r) => r.teamId), seedOf };
}

function bandStatsFor(band: (typeof BANDS)[number], prospects: DraftProspect[], pickOf: Map<string, number>): BandStats {
  const inBand = prospects.filter((p) => {
    const pick = pickOf.get(p.id);
    return pick !== undefined && band.test(pick);
  });
  const overalls = inBand.map((p) => trueOverallOf(p));
  const pots = inBand.map((p) => p.truePotentialCeiling);
  return {
    band: band.label,
    n: inBand.length,
    trueOverallMean: mean1(overalls),
    trueOverallMin: overalls.length ? Math.min(...overalls) : 0,
    trueOverallMax: overalls.length ? Math.max(...overalls) : 0,
    potentialMean: mean1(pots),
    potentialMin: pots.length ? Math.min(...pots) : 0,
    potentialMax: pots.length ? Math.max(...pots) : 0,
  };
}

function main(): void {
  const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const runSeeds = seeds.length > 0 ? seeds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${runSeeds.join(', ')}`);

  const league = buildLeagueFromRoster(structuredClone(players), { seed: runSeeds[0], deadMoney: data.deadMoney });
  const rows: SeasonRow[] = [];
  const allSeries: SeriesRow[] = [];
  const rookieTracks: RookieTrack[] = [];
  const rookieFiveYear: RookieFiveYearRow[] = [];
  let totalViolations = 0;
  let initialOverallDist: { mean: number; median: number; p25: number; p75: number; bands: Record<string, number> } | null = null;

  for (const seed of runSeeds) {
    const t0 = performance.now();
    const seasonYear = league.currentSeason;
    const cap = salaryCapForSeason(seasonYear);
    const taxLine = taxLineForSeason(seasonYear);
    const minLine = minSalaryLineForSeason(seasonYear);

    // ---- 開季前名單快照 ----
    const payrolls = league.teams.map((team) => {
      const info = teamPayroll(team, teamPlayers(league, team.id), seasonYear);
      return { teamId: team.id, payroll: info.payroll };
    });
    const overTaxTeams = payrolls.filter((p) => p.payroll > taxLine).map((p) => p.teamId);
    const belowFloorTeams = payrolls.filter((p) => p.payroll < minLine).map((p) => p.teamId);
    const sortedPayrolls = payrolls.map((p) => p.payroll).sort((a, b) => a - b);
    const medianPayroll = medianOf(sortedPayrolls);
    const totalPayroll = payrolls.reduce((a, p) => a + p.payroll, 0);

    // ---- 開季能力分布（階段 7 成長 §3）----
    const rosteredAtStart = league.players.filter((p) => p.teamId !== null && !p.retired);
    const rosteredOvrs = rosteredAtStart.map((p) => p.overall);
    const startBands: Record<string, number> = {};
    for (const o of rosteredOvrs) {
      const b = bandOf(o);
      startBands[b] = (startBands[b] ?? 0) + 1;
    }
    const startDist = {
      mean: mean1(rosteredOvrs),
      median: medianOf(rosteredOvrs),
      p25: p25Of(rosteredOvrs),
      p75: p75Of(rosteredOvrs),
      bands: startBands,
    };
    if (!initialOverallDist) initialOverallDist = startDist;
    const top10AtStart = [...rosteredAtStart]
      .sort((a, b) => b.overall - a.overall || a.age - b.age)
      .slice(0, 10)
      .map((p) => ({ name: p.name, overall: p.overall, age: p.age, teamId: p.teamId }));
    // ---- 7b：38+ 先發（以模擬實際用的 defaultRotation 先發為準）----
    const starters38Plus: Array<{ name: string; age: number; overall: number; teamId: string }> = [];
    for (const team of league.teams) {
      const teamRoster = league.players.filter((p) => p.teamId === team.id && !p.retired);
      const plan = defaultRotation(teamRoster);
      for (const id of plan.starters) {
        const p = teamRoster.find((x) => x.id === id);
        if (p && p.age >= 38) starters38Plus.push({ name: p.name, age: p.age, overall: p.overall, teamId: team.id });
      }
    }
    const totalPlayersAtStart = league.players.filter((p) => !p.retired).length;
    // ---- 7c：人口分項快照（開季）----
    // total＝聯盟內未退休球員（有合約＋自由球員＋G League 池＋簽約權持有者）；
    // newEntrants＝本屆選秀年（draftYear＝本季年）的新進球員（2026 季為開局
    // 名單內的 2026 屆新秀，之後各季為當年選秀班；含簽約權持有者）。
    const aliveAtStart = league.players.filter((p) => !p.retired);
    const twoWayAtStart = league.teams.reduce((a, t) => a + (t.twoWayIds ?? []).length, 0);
    const newEntrantsAtStart = aliveAtStart.filter((p) => p.draftYear === seasonYear);
    const populationSnapshot = {
      total: aliveAtStart.length,
      rostered: aliveAtStart.filter((p) => p.teamId !== null).length,
      freeAgents: aliveAtStart.filter((p) => p.teamId === null && p.pool === 'freeAgent').length,
      gLeague: aliveAtStart.filter((p) => p.teamId === null && p.pool === 'gLeague').length,
      twoWay: twoWayAtStart,
      newEntrants: newEntrantsAtStart.length,
      newEntrantsSigned: newEntrantsAtStart.filter((p) => p.teamId !== null).length,
    };
    // ---- 7c：Curry 開季狀態（目標上場時間＝輪替決定的計畫分鐘；是否先發以
    // defaultRotation 先發名單為準，與 7b starters38Plus 同口徑）。----
    const curryPlayer = league.players.find((p) => p.name === 'Stephen Curry');
    const curryTeamRoster = curryPlayer?.teamId
      ? league.players.filter((p) => p.teamId === curryPlayer.teamId && !p.retired)
      : [];
    const curryPlan = curryTeamRoster.length > 0 ? defaultRotation(curryTeamRoster) : null;
    const currySnapshot = curryPlayer
      ? {
          overall: curryPlayer.overall,
          age: curryPlayer.age,
          teamId: curryPlayer.teamId,
          targetMinutes: curryPlayer.targetMinutes ?? 0,
          isStarter: curryPlan ? curryPlan.starters.includes(curryPlayer.id) : false,
          retired: !!curryPlayer.retired,
        }
      : { overall: 0, age: 0, teamId: null, targetMinutes: 0, isStarter: false, retired: true };

    // ---- 新秀 5 年後量測（階段 7 新秀 §4）：選秀年＋5 的開季量測 ----
    for (const track of rookieTracks.filter((t) => t.draftYear + 5 === seasonYear)) {
      const player = findPlayer(league, track.playerId);
      if (!player) continue;
      const overall5y = player.overall;
      const bust = (track.pick ?? 99) <= 5 && overall5y < 75;
      const steal = (((track.pick ?? 99) >= 15 && overall5y >= 78) || (track.pick === null && overall5y >= 75));
      rookieFiveYear.push({
        draftYear: track.draftYear, pick: track.pick, playerId: track.playerId,
        name: track.name, overallAtDraft: track.overallAtDraft, potential: track.potential,
        overall5y, retiredBy5y: !!player.retired, bust, steal,
      });
    }

    // ---- 打完整季（季中 AI 交易＋逐日名單檢查）----
    const waiverClaimsBefore = new Map(listWaiverClaims(league).map((c) => [c.playerId, c.date]));
    const tradeRng = createRng(seed * 100 + 7);
    let inSeasonTrades = 0;
    let validationsFailed = 0;
    let daysChecked = 0;
    let violationDays = 0;
    let rosterViolations = 0;
    const checkAll = (date: string): void => {
      daysChecked += 1;
      const phase = OFFSEASON_PHASES.has(league.season.phase) ? 'offseason' : 'regular';
      let dayBad = false;
      for (const team of league.teams) {
        const check = checkRosterLimits(standardCountOf(team), team.twoWayIds.length, phase);
        if (!check.ok) {
          rosterViolations += check.issues.length;
          dayBad = true;
        }
      }
      if (dayBad) violationDays += 1;
    };
    const seriesBuffer: Array<{ round: PlayoffRound; series: FlowPlayoffSeries[] }> = [];
    let bracketSeedOf = new Map<string, number>();
    const s: SeasonSummary = runFullSeason(league, createRng(seed), {
      onDay: (date) => {
        const d = runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        if (d.trades) {
          inSeasonTrades += d.trades.executed.length;
          validationsFailed += d.trades.validations.filter((v) => !v.ok).length;
        }
        checkAll(date);
      },
      onRound: (round, series) => {
        if (round === 'firstRound') {
          bracketSeedOf = bracketSeeds(league).seedOf;
        }
        seriesBuffer.push({ round, series: series.map((x) => ({ ...x })) });
      },
    });
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，20 季連跑中止`);
    const seedOf = bracketSeedOf.size > 0 ? bracketSeedOf : new Map(s.standings.map((r) => [r.teamId, r.seed]));
    const seasonSeries: SeriesRow[] = [];
    for (const { round, series } of seriesBuffer) {
      for (const sr of series) {
        const hs = seedOf.get(sr.homeTeamId);
        const ls = seedOf.get(sr.awayTeamId);
        if (hs === undefined || ls === undefined) throw new Error(`系列賽種子查無：${sr.homeTeamId}／${sr.awayTeamId}`);
        const highSeed = Math.min(hs, ls);
        const lowSeed = Math.max(hs, ls);
        const highTeamId = highSeed === hs ? sr.homeTeamId : sr.awayTeamId;
        const lowTeamId = highSeed === hs ? sr.awayTeamId : sr.homeTeamId;
        const winnerSeed = sr.winnerTeamId === highTeamId ? highSeed : lowSeed;
        const row: SeriesRow = {
          season: s.season, round, highSeed, lowSeed, highTeamId, lowTeamId,
          winnerSeed, winnerTeamId: sr.winnerTeamId,
          games: `${sr.homeWins}-${sr.awayWins}`,
        };
        seasonSeries.push(row);
        allSeries.push(row);
      }
    }

    // ---- 傷病統計（階段 7 傷病 §2）：口徑與 phase7-injury-probe.ts 一致——
    // 人次＝已結案（injuryHistory，seasonYear＝本季）＋季末仍在養傷者；
    // 平均缺席場數只計已結案者（季末仍在養傷者的缺席持續累計中，不計入平均，
    // 否則長天數重傷會把平均拉高——探針 4.4–5.0 場即為此口徑）；
    // 永久下降只計實質下降者（任一能力 ≤ −2；中傷 −1 微降不計，探針同口徑）。
    const injuryEntries = league.players.flatMap((p) => (p.injuryHistory ?? []).filter((h) => h.seasonYear === seasonYear).map((h) => ({ player: p, entry: h })));
    const activeStartedThisSeason = league.players
      .filter((p) => p.injury !== null && p.injury !== undefined && seasonYearForDate(p.injury.startedOn) === seasonYear)
      .map((p) => ({ player: p, entry: { severity: p.injury!.severity, gamesMissed: p.injury!.gamesMissed, permanentDecline: {} as Record<string, number>, permanentEffect: p.injury!.permanentEffect } }));
    const allInjuryEntries = [...injuryEntries, ...activeStartedThisSeason];
    const missedByPlayer = new Map<string, number>();
    for (const { player, entry } of allInjuryEntries) {
      missedByPlayer.set(player.id, (missedByPlayer.get(player.id) ?? 0) + entry.gamesMissed);
    }
    const historyMissedSum = injuryEntries.reduce((a, x) => a + x.entry.gamesMissed, 0);
    const permDeclinePlayerIds = new Set<string>();
    for (const { player, entry } of injuryEntries) {
      if (Object.values(entry.permanentDecline ?? {}).some((v) => (v ?? 0) <= -2)) permDeclinePlayerIds.add(player.id);
    }
    for (const { player, entry } of activeStartedThisSeason) {
      if (Object.values(entry.permanentEffect ?? {}).some((v) => (v ?? 0) <= -2)) permDeclinePlayerIds.add(player.id);
    }
    const injuryRow: InjurySeasonRow = {
      incidents: allInjuryEntries.length,
      incidentsPerTeam: Math.round((allInjuryEntries.length / 30) * 10) / 10,
      majorIncidents: allInjuryEntries.filter((x) => x.entry.severity === 'major').length,
      majorPerTeam: Math.round((allInjuryEntries.filter((x) => x.entry.severity === 'major').length / 30) * 10) / 10,
      avgGamesMissedPerIncident: injuryEntries.length > 0 ? Math.round((historyMissedSum / injuryEntries.length) * 10) / 10 : 0,
      permanentDeclinePlayers: permDeclinePlayerIds.size,
      playersMissed10Plus: [...missedByPlayer.values()].filter((m) => m >= 10).length,
      playersMissed10PlusPct: rosteredAtStart.length > 0 ? Math.round(([...missedByPlayer.values()].filter((m) => m >= 10).length / rosteredAtStart.length) * 1000) / 10 : 0,
      rosteredPlayers: rosteredAtStart.length,
    };

    // ---- 休賽期前快照（到期明星）----
    const expiredIdsPre = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
    const expiringStars = league.players
      .filter((p) => p.overall >= 85 && p.teamId !== null)
      .filter((p) => {
        const c = findContract(league, p.id);
        return expiredIdsPre.has(p.id) || (c !== undefined && c.yearsRemaining <= 1);
      })
      .map((p) => ({ playerId: p.id, from: p.teamId as string }));

    // ---- 選秀前 ID 快照（流量恆等式用）：選秀＋休賽期間進入聯盟者，
    // 以此集合差分計數。不能只用 newEntrants（開季存活的新秀數）：落選秀
    // 進入自由球員池後、同一休賽期就可能海外離開（未簽約季數 0→1、75%），
    // 該批人既不在 newEntrants（已退休）也不在 retired（退休量測以休賽期前
    // 快照 preOff 為準、選秀後才進聯盟者不在 preOff 內），流量公式會每季
    // 少算約 7–10 人。見 phase7-design.md §11.11。
    // 注意：快照須含已退休者（全部 ID），不能只取未退休者——已退休球員
    // 永久留在 league.players 陣列裡，只取未退休者會把歷年退休者重複計入
    // entered（第一版 bug：entered 逐季累積 70→691）。----
    const preDraftIds = new Set(league.players.map((p) => p.id));
    // ---- 選秀 ----
    const draftRng = createRng(seed * 1000 + 77);
    const draftOut = runDraftPhase(league, draftRng);
    const draftYear = draftOut.result.year;
    const allProspects = [...draftOut.draftedProspects, ...draftOut.undraftedProspects];
    const pickOf = new Map(draftOut.result.results.map((r) => [r.prospectId, r.pick]));
    const bands = BANDS.map((b) => bandStatsFor(b, draftOut.draftedProspects, pickOf));
    const undraftedOveralls = draftOut.undraftedProspects.map((p) => trueOverallOf(p));
    const undraftedPots = draftOut.undraftedProspects.map((p) => p.truePotentialCeiling);
    // 球探誤差：選秀日玩家視圖（daysToDraft 30，選秀當下看到的評估）vs 真實值
    const scoutState = { grade: 'C' as const, focusedProspectIds: [], daysToDraft: 30 };
    const errors: Array<{ abs: number; diff: number; exposure: string }> = [];
    for (const p of draftOut.draftedProspects) {
      const view = publicProspectView(p, scoutState);
      const diff = view.estimatedOverall - trueOverallOf(p);
      errors.push({ abs: Math.abs(diff), diff, exposure: exposureLabelOf(p.exposure) });
    }
    const byExposure = (['high', 'medium', 'low'] as const).map((ex) => {
      const list = errors.filter((e) => e.exposure === ex);
      return { exposure: ex, n: list.length, meanAbsError: mean1(list.map((e) => e.abs)) };
    });
    // AI 選人合理性：每順位與「當時真實最佳人選」的順位差
    const remaining = [...allProspects].sort((a, b) => trueOverallOf(b) - trueOverallOf(a));
    const pickedTrueRank = new Map<string, number>();
    const distByTeam = new Map<string, number[]>();
    for (const r of draftOut.result.results) {
      const idx = remaining.findIndex((p) => p.id === r.prospectId);
      const distance = idx; // 0＝選了當時真實最佳人選
      pickedTrueRank.set(r.prospectId, idx + 1);
      const arr = distByTeam.get(r.teamId) ?? [];
      arr.push(distance);
      distByTeam.set(r.teamId, arr);
      remaining.splice(idx, 1);
    }
    const allDistances = draftOut.result.results.map((r) => pickedTrueRank.get(r.prospectId)! - 1);
    const meanDistance = mean1(allDistances);
    const top5Distances = draftOut.result.results
      .filter((r) => r.pick >= 1 && r.pick <= 5)
      .map((r) => pickedTrueRank.get(r.prospectId)! - 1);
    const top5MeanDistance = mean1(top5Distances);
    const perTeam = [...distByTeam.entries()]
      .map(([teamId, ds]) => ({ teamId, picks: ds.length, meanDistance: mean1(ds) }))
      .sort((a, b) => b.meanDistance - a.meanDistance);
    // 新秀合約：首輪第 1 年總額與佔薪資帽比
    const round1Year1Total = draftOut.result.results
      .filter((r) => r.round === 1)
      .reduce((sum, r) => {
        const player = findPlayer(league, `p-${r.prospectId}`);
        const c = player ? findContract(league, player.id) : undefined;
        return sum + (c ? c.annualSalaries[0] ?? 0 : 0);
      }, 0);
    const round1FourYearTotal = draftOut.result.results
      .filter((r) => r.round === 1)
      .reduce((sum, r) => {
        const player = findPlayer(league, `p-${r.prospectId}`);
        const c = player ? findContract(league, player.id) : undefined;
        return sum + (c ? c.annualSalaries.reduce((a, b) => a + b, 0) : 0);
      }, 0);
    const draftRow: DraftSeasonRow = {
      draftYear,
      classStrength: league.draftClassMeta?.classStrength ?? 0,
      classLabel: league.draftClassMeta?.label ?? '',
      realCount: allProspects.filter((p) => p.dataSource === 'real').length,
      estimatedCount: allProspects.filter((p) => p.dataSource === 'estimated').length,
      bands,
      undrafted: {
        n: draftOut.undraftedProspects.length,
        trueOverallMean: mean1(undraftedOveralls),
        potentialMean: mean1(undraftedPots),
      },
      scoutError: {
        meanAbsError: mean1(errors.map((e) => e.abs)),
        byExposure,
        overestimated: errors.filter((e) => e.diff >= 5).length,
        underestimated: errors.filter((e) => e.diff <= -5).length,
        threshold: 5,
      },
      aiPickSanity: {
        meanPickDistance: meanDistance,
        top5MeanDistance,
        perTeam,
        worstTeams: perTeam.slice(0, 3),
      },
      lottery: {
        firstPickSeed: draftOut.result.lottery.entries.find((e) => e.finalPick === 1)?.seed ?? 0,
        firstPickTeamId: draftOut.result.lottery.entries.find((e) => e.finalPick === 1)?.teamId ?? '',
        topFourTeamIds: [...draftOut.result.lottery.topFour],
      },
      rookieContracts: {
        round1Year1Total,
        // 佔薪資帽比以「平均每隊」計（30 張首輪合約的總額對單隊薪資帽無意義）。
        round1Year1AvgPerTeamPctOfCap: cap > 0 && draftOut.signedRound1 > 0
          ? Math.round(((round1Year1Total / draftOut.signedRound1) / cap) * 1000) / 10
          : 0,
        round1FourYearTotal,
        round1Signed: draftOut.signedRound1,
        round2Signed: draftOut.signedRound2,
        rightsHeld: draftOut.rightsHeld,
      },
      aiDraftDayTrades: draftOut.aiDraftDayTrades,
      restoredPicks: draftOut.restoredPicks,
      lostPicks: draftOut.lostPicks,
      settleActions: draftOut.settleActions,
      slotDuplicates: draftOut.slotDuplicates.length,
    };

    // ---- 新秀追蹤註冊（階段 7 新秀 §4）：本屆選秀班（依姓名＋選秀年連結球員）----
    for (const r of draftOut.result.results) {
      const prospect = allProspects.find((p) => p.id === r.prospectId);
      if (!prospect) continue;
      const player = league.players.find((p) => p.name === prospect.name && p.draftYear === draftYear);
      if (!player) continue;
      rookieTracks.push({
        draftYear, pick: r.pick, playerId: player.id, name: prospect.name,
        overallAtDraft: trueOverallOf(prospect), potential: prospect.truePotentialCeiling,
      });
    }
    for (const prospect of draftOut.undraftedProspects) {
      const player = league.players.find((p) => p.name === prospect.name && p.draftYear === draftYear);
      if (!player) continue;
      rookieTracks.push({
        draftYear, pick: null, playerId: player.id, name: prospect.name,
        overallAtDraft: trueOverallOf(prospect), potential: prospect.truePotentialCeiling,
      });
    }

    // ---- 休賽期前快照（成長／退休量測用）----
    const preOff = new Map<string, { overall: number; age: number; retired: boolean; teamId: string | null }>();
    for (const p of league.players) {
      preOff.set(p.id, { overall: p.overall, age: p.age, retired: !!p.retired, teamId: p.teamId });
    }

    // ---- 休賽期（選秀已補人，不再生成替補自由球員）----
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    // ---- 補滿合約統計（階段 7 收尾新增）：在休賽期 AI 交易前量測——
    // 交易後合約可能轉隊，屆時再查會失真。首年取合約 annualSalaries[0]。
    const fillContracts = off.fill.signed
      .map((s) => {
        const player = findPlayer(league, s.playerId);
        const c = findContract(league, s.playerId);
        return {
          teamId: s.teamId,
          playerId: s.playerId,
          playerName: player?.name ?? s.playerId,
          overall: player?.overall ?? 0,
          firstYear: c?.annualSalaries[0] ?? 0,
          exception: c?.signingException ?? '',
        };
      })
      .filter((f) => f.firstYear > 0);
    const fillMaxContract = fillContracts.length > 0
      ? fillContracts.reduce((a, b) => (b.firstYear > a.firstYear ? b : a))
      : null;
    const fillCapSpaceList = fillContracts.filter((f) => f.exception === 'capSpace');
    const fillCapSpace = {
      n: fillCapSpaceList.length,
      totalUsd: fillCapSpaceList.reduce((a, f) => a + f.firstYear, 0),
    };
    syncTeamPhases(league);
    let offseasonTrades = 0;
    for (const back of [14, 7, 0]) {
      const date = addDays(league.season.currentDate, -back);
      const r = runAiTrades(league, date, tradeRng);
      offseasonTrades += r.executed.length;
      validationsFailed += r.validations.filter((v) => !v.ok).length;
    }
    const postTradeTrim = trimRostersToRegularLimit(league, { autoUserTeam: true });
    // ---- 成長／退休量測（階段 7 成長 §3／退休 §5）：休賽期前後 Overall 差 ----
    const growthByAge: Record<string, { n: number; avgDelta: number }> = {};
    const growthSums = new Map<string, { n: number; sum: number }>();
    const retiredNow: Array<{ name: string; age: number; overall: number; reason: string }> = [];
    for (const p of league.players) {
      const pre = preOff.get(p.id);
      if (!pre) continue;
      if (p.retired && !pre.retired) {
        // 原因以退休前狀態計（teamId 須用退休前的值，否則 rostered 退休者
        // 會被誤標為「無合約且低於輪替水準」）。
        const reason = retirementReasonOf({ ...p, teamId: pre.teamId });
        retiredNow.push({ name: p.name, age: pre.age, overall: pre.overall, reason });
        continue;
      }
      if (pre.retired || p.retired) continue;
      const b = ageBandOf(pre.age);
      const row = growthSums.get(b) ?? { n: 0, sum: 0 };
      row.n += 1;
      row.sum += p.overall - pre.overall;
      growthSums.set(b, row);
    }
    for (const [b, row] of growthSums) {
      growthByAge[b] = { n: row.n, avgDelta: Math.round((row.sum / row.n) * 10) / 10 };
    }
    const retByAge: Record<string, number> = {};
    for (const r of retiredNow) {
      const b = ageBandOf(r.age);
      retByAge[b] = (retByAge[b] ?? 0) + 1;
    }
    const byReason: Record<string, number> = {};
    for (const r of retiredNow) byReason[r.reason] = (byReason[r.reason] ?? 0) + 1;
    const retirementRow: RetirementSeasonRow = {
      n: retiredNow.length,
      avgAge: mean1(retiredNow.map((r) => r.age)),
      avgOverall: mean1(retiredNow.map((r) => r.overall)),
      byAge: retByAge,
      youngest5: [...retiredNow].sort((a, b) => a.age - b.age || b.overall - a.overall).slice(0, 5),
      byReason,
      totalPlayers: totalPlayersAtStart,
    };
    // ---- 7b：成長極值（取自本季成長報告；topChanges 只存前 3 項，
    // 單一能力最大值必在某位球員的前 3 項內，故取得到）。----
    const growthReport = league.growthReports?.find((r) => r.season === seasonYear);
    const ratingExtremes: { topGains: RatingExtreme[]; topDeclines: RatingExtreme[] } = { topGains: [], topDeclines: [] };
    const ovrExtremes: { topGains: OvrExtreme[]; topDeclines: OvrExtreme[] } = { topGains: [], topDeclines: [] };
    if (growthReport) {
      const byId = new Map(league.players.map((p) => [p.id, p]));
      const allRating: RatingExtreme[] = [];
      for (const e of growthReport.entries) {
        const p = byId.get(e.playerId);
        for (const [key, delta] of e.topChanges) {
          allRating.push({ season: seasonYear, name: p?.name ?? e.playerId, age: p?.age ?? 0, teamId: p?.teamId ?? null, key, delta, overallDelta: e.overallDelta });
        }
      }
      ratingExtremes.topGains = [...allRating].sort((a, b) => b.delta - a.delta).slice(0, 10);
      ratingExtremes.topDeclines = [...allRating].sort((a, b) => a.delta - b.delta).slice(0, 10);
      const allOvr: OvrExtreme[] = growthReport.entries.map((e) => {
        const p = byId.get(e.playerId);
        return { season: seasonYear, name: p?.name ?? e.playerId, age: p?.age ?? 0, teamId: p?.teamId ?? null, overallDelta: e.overallDelta, reason: e.reason };
      });
      ovrExtremes.topGains = [...allOvr].sort((a, b) => b.overallDelta - a.overallDelta).slice(0, 10);
      ovrExtremes.topDeclines = [...allOvr].sort((a, b) => a.overallDelta - b.overallDelta).slice(0, 10);
    }
    const growthRow: GrowthSeasonRow = {
      byAge: growthByAge,
      top10: top10AtStart,
      rosteredMean: startDist.mean,
      rosteredMedian: startDist.median,
      rosteredBands: startDist.bands,
      n90Plus: rosteredAtStart.filter((p) => p.overall >= 90).length,
    };
    const starDetails = expiringStars.map((star) => {
      const now = findPlayer(league, star.playerId)!;
      return { ...star, to: now.teamId, retained: now.teamId === star.from };
    });
    const violations: string[] = [];
    const gate = canAdvanceToNextSeason(league);
    if (!gate.ok) violations.push(...gate.issues);
    for (const team of league.teams) {
      const check = checkRosterLimits(standardCountOf(team), team.twoWayIds.length, 'regular');
      for (const issue of check.issues) violations.push(`${team.id}：${issue}`);
    }
    for (const c of league.contracts) {
      if (c.yearsRemaining > 5) violations.push(`${c.playerId}：合約 ${c.yearsRemaining} 年超過 5 年上限`);
      if (c.signingException === 'minimum' && c.yearsRemaining > 2) violations.push(`${c.playerId}：底薪合約 ${c.yearsRemaining} 年超過 2 年上限`);
      if (c.signingException === 'rookieScale' && c.yearsRemaining > 4) violations.push(`${c.playerId}：新秀合約 ${c.yearsRemaining} 年超過 4 年上限`);
    }
    totalViolations += violations.length;
    const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    const waiverClaims = listWaiverClaims(league).filter((c) => waiverClaimsBefore.get(c.playerId) !== c.date);

    rows.push({
      season: s.season,
      seed,
      champion: s.champion,
      seconds,
      cap,
      taxLine,
      minLine,
      overTaxTeams,
      belowFloorTeams,
      draft: draftRow,
      rosterDaily: { daysChecked, violationDays, violations: rosterViolations },
      offseason: {
        signed: off.freeAgency.signed,
        fillSigned: off.fill.signed.length,
        fillMaxFirstYear: fillMaxContract?.firstYear ?? 0,
        fillMaxContract,
        fillCapSpace,
        shortfallDistributed: off.shortfall.distributed.map((d) => ({ teamId: d.teamId, total: d.total })),
        shortfallStillBelow: off.shortfall.stillBelow,
        starRetention: {
          expiring: starDetails.length,
          retained: starDetails.filter((d) => d.retained).length,
          left: starDetails.filter((d) => !d.retained).length,
        },
        violations,
        gateOk: gate.ok,
      },
      trades: { inSeason: inSeasonTrades, offseason: offseasonTrades, validationsFailed },
      waiverClaims: waiverClaims.length,
      saveMB,
      series: seasonSeries,
      championSeed: s.championSeed,
      injuries: injuryRow,
      growth: growthRow,
      retirements: retirementRow,
      starters38Plus,
      population: {
        ...populationSnapshot,
        retired: retirementRow.n,
        overseasLeft: retirementRow.byReason['長期無合約，離開聯盟（海外）'] ?? 0,
        entered: league.players.filter((p) => !preDraftIds.has(p.id)).length,
      },
      curry: currySnapshot,
      ratingExtremes,
      ovrExtremes,
      medianPayroll,
      totalPayroll,
    });
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：冠軍 ${s.champion}｜` +
      `選秀 ${draftYear}（${draftRow.classLabel} ${draftRow.classStrength}、狀元種子 #${draftRow.lottery.firstPickSeed} ${draftRow.lottery.firstPickTeamId}、球探誤差 ${draftRow.scoutError.meanAbsError}、AI 順位差 ${draftRow.aiPickSanity.meanPickDistance}、首輪第 1 年總額 $${(round1Year1Total / 1e6).toFixed(1)}M（平均每隊 $${(round1Year1Total / 30 / 1e6).toFixed(1)}M／帽 ${draftRow.rookieContracts.round1Year1AvgPerTeamPctOfCap}%））｜` +
      `超稅 ${overTaxTeams.length} 隊、低於最低薪資線 ${belowFloorTeams.length} 隊｜` +
      `休賽期成交 ${off.freeAgency.signed} 人、明星留人 ${starDetails.filter((d) => d.retained).length}/${starDetails.length}｜` +
      `交易 ${inSeasonTrades}＋${offseasonTrades} 筆、違規 ${validationsFailed} 項｜` +
      `讓渡認領 ${waiverClaims.length} 人｜逐日名單違規 ${violationDays} 天／${rosterViolations} 項｜` +
      `補發 ${off.shortfall.distributed.length} 隊（$${(off.shortfall.distributed.reduce((a, d) => a + d.total, 0) / 1e6).toFixed(1)}M）｜` +
      `補滿單張最高 $${((fillMaxContract?.firstYear ?? 0) / 1e6).toFixed(1)}M（${fillMaxContract ? `${fillMaxContract.playerName}／${fillMaxContract.teamId}／${fillMaxContract.exception}` : '無'}）、空間例外 ${fillCapSpace.n} 張 $${(fillCapSpace.totalUsd / 1e6).toFixed(1)}M｜` +
      `傷病 ${injuryRow.incidents} 人次（重傷 ${injuryRow.majorIncidents}、均缺 ${injuryRow.avgGamesMissedPerIncident} 場）｜` +
      `退休 ${retirementRow.n} 人（均齡 ${retirementRow.avgAge}、海外 ${retirementRow.byReason['長期無合約，離開聯盟（海外）'] ?? 0}）｜` +
      `人口 ${populationSnapshot.total}（有約 ${populationSnapshot.rostered}／自由 ${populationSnapshot.freeAgents}／雙向 ${populationSnapshot.twoWay}／新進 ${populationSnapshot.newEntrants}）｜` +
      `Curry ${currySnapshot.retired ? '已退休' : `${currySnapshot.overall} 分、${currySnapshot.targetMinutes} 分鐘、${currySnapshot.isStarter ? '先發' : '替補'}`}｜` +
      `違規 ${violations.length} 項｜存檔 ${saveMB} MB`,
    );
    if (violations.length > 0) {
      for (const v of violations) console.log(`  違規：${v}`);
    }
    if (postTradeTrim.waived.length > 0) {
      console.log(`  休賽期交易後補裁員 ${postTradeTrim.waived.length} 人`);
    }
  }

  // ---- 最終快照（2046 開季：20 季跑完後的狀態）----
  const finalSeasonYear = league.currentSeason;
  for (const track of rookieTracks.filter((t) => t.draftYear + 5 === finalSeasonYear)) {
    const player = findPlayer(league, track.playerId);
    if (!player) continue;
    const overall5y = player.overall;
    const bust = (track.pick ?? 99) <= 5 && overall5y < 75;
    const steal = (((track.pick ?? 99) >= 15 && overall5y >= 78) || (track.pick === null && overall5y >= 75));
    rookieFiveYear.push({
      draftYear: track.draftYear, pick: track.pick, playerId: track.playerId,
      name: track.name, overallAtDraft: track.overallAtDraft, potential: track.potential,
      overall5y, retiredBy5y: !!player.retired, bust, steal,
    });
  }
  const finalRostered = league.players.filter((p) => p.teamId !== null && !p.retired);
  const finalOvrs = finalRostered.map((p) => p.overall);
  const finalBands: Record<string, number> = {};
  for (const o of finalOvrs) {
    const b = bandOf(o);
    finalBands[b] = (finalBands[b] ?? 0) + 1;
  }
  const finalOverallDist = {
    season: finalSeasonYear,
    mean: mean1(finalOvrs),
    median: medianOf(finalOvrs),
    p25: p25Of(finalOvrs),
    p75: p75Of(finalOvrs),
    bands: finalBands,
    n: finalOvrs.length,
  };
  const finalTop10 = [...finalRostered]
    .sort((a, b) => b.overall - a.overall || a.age - b.age)
    .slice(0, 10)
    .map((p) => ({ name: p.name, overall: p.overall, age: p.age, teamId: p.teamId }));

  // ---- 彙總 ----
  const allBands = rows.flatMap((r) => r.draft.bands.map((b) => ({ ...b, draftYear: r.draft.draftYear })));
  const lotteryFirstPickSeeds: Record<number, number> = {};
  for (const r of rows) {
    lotteryFirstPickSeeds[r.draft.lottery.firstPickSeed] = (lotteryFirstPickSeeds[r.draft.lottery.firstPickSeed] ?? 0) + 1;
  }
  const saveBreakdownMB: Record<string, number> = {};
  for (const [key, value] of [
    ['players', league.players], ['games', league.games], ['history', league.history],
    ['contracts', league.contracts], ['seasonHistory', league.seasonHistory],
    ['transactions', league.transactions], ['archivedGames', league.archivedGames],
    ['prospects', league.prospects], ['draftHistory', league.draftHistory ?? []],
  ] as const) {
    saveBreakdownMB[key] = Math.round((JSON.stringify(value).length / 1024 / 1024) * 100) / 100;
  }
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    seeds: runSeeds,
    seasons: rows,
    aggregate: {
      avgOverTaxTeams: Math.round((rows.reduce((a, r) => a + r.overTaxTeams.length, 0) / rows.length) * 10) / 10,
      overTaxTeamsPerSeason: rows.map((r) => r.overTaxTeams.length),
      avgBelowFloorTeams: Math.round((rows.reduce((a, r) => a + r.belowFloorTeams.length, 0) / rows.length) * 10) / 10,
      shortfallDistributedTeams20Seasons: rows.reduce((a, r) => a + r.offseason.shortfallDistributed.length, 0),
      shortfallDistributedTotalUsd: rows.reduce((a, r) => a + r.offseason.shortfallDistributed.reduce((s, d) => s + d.total, 0), 0),
      shortfallPerSeason: rows.map((r) => ({
        season: r.season,
        teams: r.offseason.shortfallDistributed.length,
        totalUsd: r.offseason.shortfallDistributed.reduce((s, d) => s + d.total, 0),
      })),
      totalViolations,
      rosterDailyViolationDays20Seasons: rows.reduce((a, r) => a + r.rosterDaily.violationDays, 0),
      rosterDailyViolations20Seasons: rows.reduce((a, r) => a + r.rosterDaily.violations, 0),
      tradesInSeason20Seasons: rows.reduce((a, r) => a + r.trades.inSeason, 0),
      tradesOffseason20Seasons: rows.reduce((a, r) => a + r.trades.offseason, 0),
      tradesValidationsFailed20Seasons: rows.reduce((a, r) => a + r.trades.validationsFailed, 0),
      starRetention20Seasons: {
        expiring: rows.reduce((a, r) => a + r.offseason.starRetention.expiring, 0),
        retained: rows.reduce((a, r) => a + r.offseason.starRetention.retained, 0),
        rate: (() => {
          const exp = rows.reduce((a, r) => a + r.offseason.starRetention.expiring, 0);
          const ret = rows.reduce((a, r) => a + r.offseason.starRetention.retained, 0);
          return exp > 0 ? Math.round((ret / exp) * 1000) / 10 : null;
        })(),
      },
      waiverClaims20Seasons: rows.reduce((a, r) => a + r.waiverClaims, 0),
      // 選秀彙總
      draftBands20Seasons: BANDS.map((b) => {
        const list = allBands.filter((x) => x.band === b.label);
        return {
          band: b.label,
          n: list.reduce((a, x) => a + x.n, 0),
          trueOverallMean: mean1(list.map((x) => x.trueOverallMean)),
          potentialMean: mean1(list.map((x) => x.potentialMean)),
        };
      }),
      undrafted20Seasons: {
        n: rows.reduce((a, r) => a + r.draft.undrafted.n, 0),
        trueOverallMean: mean1(rows.map((r) => r.draft.undrafted.trueOverallMean)),
        potentialMean: mean1(rows.map((r) => r.draft.undrafted.potentialMean)),
      },
      scoutError20Seasons: {
        meanAbsError: mean1(rows.map((r) => r.draft.scoutError.meanAbsError)),
        byExposure: (['high', 'medium', 'low'] as const).map((ex) => ({
          exposure: ex,
          n: rows.reduce((a, r) => a + (r.draft.scoutError.byExposure.find((x) => x.exposure === ex)?.n ?? 0), 0),
          meanAbsError: mean1(rows.map((r) => r.draft.scoutError.byExposure.find((x) => x.exposure === ex)?.meanAbsError ?? 0)),
        })),
        overestimated: rows.reduce((a, r) => a + r.draft.scoutError.overestimated, 0),
        underestimated: rows.reduce((a, r) => a + r.draft.scoutError.underestimated, 0),
      },
      aiPickMeanDistance20Seasons: mean1(rows.map((r) => r.draft.aiPickSanity.meanPickDistance)),
      aiPickTop5MeanDistance20Seasons: mean1(rows.map((r) => r.draft.aiPickSanity.top5MeanDistance)),
      aiPickTop5MeanDistancePerSeason: rows.map((r) => ({ season: r.season, draftYear: r.draft.draftYear, top5MeanDistance: r.draft.aiPickSanity.top5MeanDistance })),
      aiPickWorstTeams20Seasons: (() => {
        const byTeam = new Map<string, number[]>();
        for (const r of rows) {
          for (const t of r.draft.aiPickSanity.perTeam) {
            const arr = byTeam.get(t.teamId) ?? [];
            arr.push(t.meanDistance);
            byTeam.set(t.teamId, arr);
          }
        }
        return [...byTeam.entries()]
          .map(([teamId, ds]) => ({ teamId, meanDistance: mean1(ds), seasons: ds.length }))
          .sort((a, b) => b.meanDistance - a.meanDistance)
          .slice(0, 5);
      })(),
      lotteryFirstPickSeeds20Seasons: lotteryFirstPickSeeds,
      rookieContracts20Seasons: {
        round1Year1TotalUsd: rows.reduce((a, r) => a + r.draft.rookieContracts.round1Year1Total, 0),
        round1Year1AvgPerTeamPctOfCapPerSeason: rows.map((r) => r.draft.rookieContracts.round1Year1AvgPerTeamPctOfCap),
        round1FourYearTotalUsd: rows.reduce((a, r) => a + r.draft.rookieContracts.round1FourYearTotal, 0),
        round1Signed: rows.reduce((a, r) => a + r.draft.rookieContracts.round1Signed, 0),
        round2Signed: rows.reduce((a, r) => a + r.draft.rookieContracts.round2Signed, 0),
        rightsHeld: rows.reduce((a, r) => a + r.draft.rookieContracts.rightsHeld, 0),
        aiDraftDayTrades: rows.reduce((a, r) => a + r.draft.aiDraftDayTrades, 0),
      },
      classStrengths: rows.map((r) => ({ draftYear: r.draft.draftYear, classStrength: r.draft.classStrength, classLabel: r.draft.classLabel })),
      saveMBLastSeason: rows[rows.length - 1]?.saveMB ?? 0,
      saveBreakdownMB,
      // ---- 階段 7 彙總 ----
      series20Seasons: (() => {
        const byMatchup = new Map<string, { n: number; highWins: number }>();
        for (const sr of allSeries) {
          const key = `${sr.highSeed}v${sr.lowSeed}`;
          const row = byMatchup.get(key) ?? { n: 0, highWins: 0 };
          row.n += 1;
          if (sr.winnerSeed === sr.highSeed) row.highWins += 1;
          byMatchup.set(key, row);
        }
        const firstRound = allSeries.filter((sr) => sr.round === 'firstRound');
        const firstRoundByMatchup = new Map<string, { n: number; highWins: number }>();
        for (const sr of firstRound) {
          const key = `${sr.highSeed}v${sr.lowSeed}`;
          const row = firstRoundByMatchup.get(key) ?? { n: 0, highWins: 0 };
          row.n += 1;
          if (sr.winnerSeed === sr.highSeed) row.highWins += 1;
          firstRoundByMatchup.set(key, row);
        }
        const championSeeds: Record<number, number> = {};
        for (const r of rows) {
          if (r.championSeed !== null && r.championSeed !== undefined) {
            championSeeds[r.championSeed] = (championSeeds[r.championSeed] ?? 0) + 1;
          }
        }
        return {
          totalSeries: allSeries.length,
          firstRoundSeries: firstRound.length,
          firstRoundWinRateByMatchup: [...firstRoundByMatchup.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([matchup, v]) => ({ matchup, n: v.n, highSeedWinRatePct: Math.round((v.highWins / v.n) * 1000) / 10 })),
          allRoundsWinRateByMatchup: [...byMatchup.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([matchup, v]) => ({ matchup, n: v.n, highSeedWinRatePct: Math.round((v.highWins / v.n) * 1000) / 10 })),
          champions: rows.map((r) => ({ season: r.season, champion: r.champion, championSeed: r.championSeed })),
          championSeeds,
          // 對照階段 3：20 季驗收 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；
          // repeat-200：1v8 82.0%、2v7 74.8%。
          phase3Reference: { seasons20: { '1v8': 67.5, '2v7': 75, championSeed1: 7 }, repeat200: { '1v8': 82.0, '2v7': 74.8 } },
        };
      })(),
      injuries20Seasons: {
        totalIncidents: rows.reduce((a, r) => a + r.injuries.incidents, 0),
        incidentsPerTeamPerSeason: mean1(rows.map((r) => r.injuries.incidentsPerTeam)),
        totalMajor: rows.reduce((a, r) => a + r.injuries.majorIncidents, 0),
        majorPerTeamPerSeason: mean1(rows.map((r) => r.injuries.majorPerTeam)),
        avgGamesMissedPerIncident: mean1(rows.map((r) => r.injuries.avgGamesMissedPerIncident)),
        permanentDeclinePlayers: rows.reduce((a, r) => a + r.injuries.permanentDeclinePlayers, 0),
        playersMissed10PlusPctAvg: mean1(rows.map((r) => r.injuries.playersMissed10PlusPct)),
        perSeason: rows.map((r) => ({ season: r.season, ...r.injuries })),
        // 現實 NBA 對照（任務書）：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、
        // 缺席 10+ 場約 15–20% 球員（後者含輪休，本模型只計傷病，差距須註明）。
        nbaReference: { incidentsPerTeamPerSeason: '5-8', majorPerTeamPerSeason: '1-2', missed10PlusPct: '15-20 (含輪休)' },
      },
      growth20Seasons: {
        byAge: (['19-24', '25-29', '30-34', '35+'] as const).map((band) => {
          const deltas: number[] = [];
          let n = 0;
          for (const r of rows) {
            const row = r.growth.byAge[band];
            if (row) {
              n += row.n;
              deltas.push(row.avgDelta * row.n);
            }
          }
          const total = deltas.reduce((a, b) => a + b, 0);
          return { band, n, avgDelta: n > 0 ? Math.round((total / n) * 100) / 100 : 0 };
        }),
        top10PerSeason: rows.map((r) => ({ season: r.season, top10: r.growth.top10 })),
        initialOverallDist,
        finalOverallDist,
        finalTop10,
        rosteredMeanPerSeason: rows.map((r) => ({ season: r.season, mean: r.growth.rosteredMean, median: r.growth.rosteredMedian })),
      },
      rookies5y: (() => {
        const drafted = rookieFiveYear.filter((r) => r.pick !== null);
        const top5 = drafted.filter((r) => (r.pick ?? 99) <= 5);
        const pick15plus = drafted.filter((r) => (r.pick ?? 0) >= 15);
        const undrafted = rookieFiveYear.filter((r) => r.pick === null);
        const bandMean = (label: string, list: RookieFiveYearRow[]): { band: string; n: number; meanOverall5y: number; meanOverallAtDraft: number } => ({
          band: label,
          n: list.length,
          meanOverall5y: mean1(list.map((r) => r.overall5y)),
          meanOverallAtDraft: mean1(list.map((r) => r.overallAtDraft)),
        });
        return {
          // bust：前 5 順位、5 年後 OVR < 75；steal：15 順位以後 5 年後 OVR ≥ 78，
          // 或落選 5 年後 OVR ≥ 75。
          definitions: {
            bust: '前 5 順位、5 年後 OVR < 75',
            steal: '15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75',
          },
          n: rookieFiveYear.length,
          classes: [...new Set(rookieFiveYear.map((r) => r.draftYear))].sort(),
          bustRateTop5Pct: top5.length > 0 ? Math.round((top5.filter((r) => r.bust).length / top5.length) * 1000) / 10 : 0,
          bustNTop5: top5.filter((r) => r.bust).length,
          top5N: top5.length,
          stealRate15PlusPct: pick15plus.length > 0 ? Math.round((pick15plus.filter((r) => r.steal).length / pick15plus.length) * 1000) / 10 : 0,
          stealN15Plus: pick15plus.filter((r) => r.steal).length,
          pick15PlusN: pick15plus.length,
          undraftedStealN: undrafted.filter((r) => r.steal).length,
          undraftedN: undrafted.length,
          byBand: [
            bandMean('1-5', drafted.filter((r) => (r.pick ?? 99) <= 5)),
            bandMean('6-14', drafted.filter((r) => (r.pick ?? 99) >= 6 && (r.pick ?? 99) <= 14)),
            bandMean('15-30', drafted.filter((r) => (r.pick ?? 99) >= 15 && (r.pick ?? 99) <= 30)),
            bandMean('31-60', drafted.filter((r) => (r.pick ?? 99) >= 31)),
            bandMean('undrafted', undrafted),
          ],
          bustExamples: top5.filter((r) => r.bust).slice(0, 5).map((r) => ({ name: r.name, draftYear: r.draftYear, pick: r.pick, overallAtDraft: r.overallAtDraft, overall5y: r.overall5y })),
          stealExamples: [...pick15plus.filter((r) => r.steal), ...undrafted.filter((r) => r.steal)]
            .sort((a, b) => b.overall5y - a.overall5y)
            .slice(0, 5)
            .map((r) => ({ name: r.name, draftYear: r.draftYear, pick: r.pick, overallAtDraft: r.overallAtDraft, overall5y: r.overall5y })),
          all: rookieFiveYear,
        };
      })(),
      retirements20Seasons: {
        total: rows.reduce((a, r) => a + r.retirements.n, 0),
        avgAge: mean1(rows.map((r) => r.retirements.avgAge)),
        perSeason: rows.map((r) => ({ season: r.season, ...r.retirements })),
        totalPlayersPerSeason: rows.map((r) => ({ season: r.season, totalPlayers: r.retirements.totalPlayers })),
        byReason20Seasons: (() => {
          const m: Record<string, number> = {};
          for (const r of rows) for (const [k, v] of Object.entries(r.retirements.byReason)) m[k] = (m[k] ?? 0) + v;
          return m;
        })(),
      },
      // ---- 7c 彙總：人口與 Curry ----
      population7c: {
        // 目標：10 季內每季總人數在開局 ±5% 內（開局 528 人 → 502–554 人）。
        openingTotal: rows[0]?.population.total ?? 0,
        targetBand: [Math.floor((rows[0]?.population.total ?? 0) * 0.95), Math.ceil((rows[0]?.population.total ?? 0) * 1.05)],
        perSeason: rows.map((r) => ({ season: r.season, ...r.population, saveMB: r.saveMB })),
        finalTotal: rows[rows.length - 1]?.population.total ?? 0,
        // 流量恆等式抽查：total(S+1) ＝ total(S) ＋ entered(S) － retired(S)，
        // 其中 entered(S)＝S 季休賽期實際進入聯盟人數（含當季就退休者），
        // retired(S)＝同一休賽期退休人數。不能用 newEntrants(S+1)（開季存活
        // 的新秀數）：同一休賽期進入又離開的落選秀會被漏算（見上方註解）。
        flowCheck: rows.slice(0, -1).map((r, i) => {
          const next = rows[i + 1]!;
          const expected = r.population.total + r.population.entered - r.population.retired;
          return { fromSeason: r.season, toSeason: next.season, expected, actual: next.population.total, ok: expected === next.population.total };
        }),
        totalRetired: rows.reduce((a, r) => a + r.population.retired, 0),
        totalOverseasLeft: rows.reduce((a, r) => a + r.population.overseasLeft, 0),
        totalNewEntrants: rows.reduce((a, r) => a + r.population.newEntrants, 0),
        saveMBPerSeason: rows.map((r) => ({ season: r.season, saveMB: r.saveMB })),
        saveMBLastSeason: rows[rows.length - 1]?.saveMB ?? 0,
      },
      curry7c: rows.map((r) => ({ season: r.season, ...r.curry })),
      // ---- 7b 彙總：極值與 38+ 先發 ----
      ratingExtremes20Seasons: {
        topGains: rows.flatMap((r) => r.ratingExtremes.topGains).sort((a, b) => b.delta - a.delta).slice(0, 10),
        topDeclines: rows.flatMap((r) => r.ratingExtremes.topDeclines).sort((a, b) => a.delta - b.delta).slice(0, 10),
      },
      ovrExtremes20Seasons: {
        topGains: rows.flatMap((r) => r.ovrExtremes.topGains).sort((a, b) => b.overallDelta - a.overallDelta).slice(0, 10),
        topDeclines: rows.flatMap((r) => r.ovrExtremes.topDeclines).sort((a, b) => a.overallDelta - b.overallDelta).slice(0, 10),
      },
      starters38Plus20Seasons: rows.flatMap((r) => r.starters38Plus.map((s) => ({ season: r.season, ...s }))),
      rosteredMeanPerSeason: rows.map((r) => ({ season: r.season, mean: r.growth.rosteredMean, n85Plus: r.growth.rosteredBands['85+'] ?? 0, n90Plus: r.growth.n90Plus })),
      trainingProbe: (() => {
        try {
          return JSON.parse(readFileSync('scripts/phase7-training-probe-results.json', 'utf-8')) as unknown;
        } catch {
          return null;
        }
      })(),
      economy20Seasons: {
        medianPayrollMPerSeason: rows.map((r) => ({ season: r.season, medianM: Math.round((r.medianPayroll / 1e6) * 10) / 10 })),
        totalPayrollMPerSeason: rows.map((r) => ({ season: r.season, totalM: Math.round((r.totalPayroll / 1e6) * 10) / 10 })),
        capMPerSeason: rows.map((r) => ({ season: r.season, capM: Math.round((r.cap / 1e6) * 10) / 10 })),
        floorMPerSeason: rows.map((r) => ({ season: r.season, floorM: Math.round((r.minLine / 1e6) * 10) / 10 })),
        taxMPerSeason: rows.map((r) => ({ season: r.season, taxM: Math.round((r.taxLine / 1e6) * 10) / 10 })),
      },
      // 階段 7 收尾：補滿合約（單張上限驗收——v3 無上限時 2035 年空間例外
      // 14 張共 $594.8M、平均 $42.5M／張；修法後上限為 max(期望薪資 ×1.5，全額中產））。
      fillContracts20Seasons: (() => {
        const all = rows.map((r) => ({ season: r.season, ...(r.offseason.fillMaxContract ?? { teamId: '', playerId: '', playerName: '', overall: 0, firstYear: 0, exception: '' }) }));
        const max = all.reduce((a, b) => (b.firstYear > a.firstYear ? b : a), all[0] ?? { season: 0, teamId: '', playerId: '', playerName: '', overall: 0, firstYear: 0, exception: '' });
        return {
          maxFirstYearUsd: max.firstYear,
          maxContract: max,
          perSeason: rows.map((r) => ({
            season: r.season,
            fillSigned: r.offseason.fillSigned,
            maxFirstYearUsd: r.offseason.fillMaxFirstYear,
            maxPlayer: r.offseason.fillMaxContract ? `${r.offseason.fillMaxContract.playerName}（${r.offseason.fillMaxContract.teamId}，OVR ${r.offseason.fillMaxContract.overall}，${r.offseason.fillMaxContract.exception}）` : null,
            capSpaceN: r.offseason.fillCapSpace.n,
            capSpaceTotalUsd: r.offseason.fillCapSpace.totalUsd,
          })),
          capSpaceTotalN20Seasons: rows.reduce((a, r) => a + r.offseason.fillCapSpace.n, 0),
          capSpaceTotalUsd20Seasons: rows.reduce((a, r) => a + r.offseason.fillCapSpace.totalUsd, 0),
        };
      })(),
    },
  };
  writeFileSync('scripts/phase7c-twenty-season-results.json', JSON.stringify(out, null, 2));
  console.log(`\n完成：${rows.length} 季，總違規 ${totalViolations} 項，結果已寫入 scripts/phase7c-twenty-season-results.json`);
  console.log(`存檔拆解（最後一季）：${JSON.stringify(saveBreakdownMB)}`);
}

main();
