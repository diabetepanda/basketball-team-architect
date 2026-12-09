/**
 * 階段 5 驗收：10 季連跑（含休賽期、交易上線後）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase5-ten-season-run.ts [種子...]
 * 以 phase4c-ten-season-run.ts 為基底，新增交易統計：
 * - 賽季中／休賽期 AI 對 AI 交易（筆數、截止日前分布、明星交易、中立價值差
 *   分布與最不公平 5 筆、重建賣老將／爭冠買即戰力、validateTrade 違規數）；
 * - AI 主動向玩家隊的提案次數與例子（腳本無玩家可決定，僅記錄提案）；
 * - 讓渡認領：休賽期裁員已改走讓渡名單（trimRostersToRegularLimit viaWaivers
 *   true）＋賽季中每日讓渡結算（onDay 鉤子），認領數應不再是 0。
 * 結果寫入 scripts/phase5b-ten-season-results.json（階段 5 修正回合重跑，註明最新；
 * 修正前的階段 5 結果保留在 scripts/phase5-ten-season-results.json，僅供對照）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, canAdvanceToNextSeason, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { expectedSalary, getFreeAgencyState } from '../src/lib/freeAgency.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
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
import { listWaiverClaims, type WaiverClaimRecord } from '../src/lib/waivers.ts';
import { runAiTrades, type AiTradesResult } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { valuePick, valuePlayerNeutral } from '../src/lib/valuation.ts';
import { addDays } from '../src/lib/season.ts';
import { draftPickList } from '../src/lib/trade.ts';
import type { League, Player, TradeProposal } from '../src/types.ts';

// 階段 4c：任務指定分級（93+、85–89、80–84、76–79、72–75、68–71）。
const TASK_BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: '93+', min: 93, max: 99 },
  { label: '85-89', min: 85, max: 89 },
  { label: '80-84', min: 80, max: 84 },
  { label: '76-79', min: 76, max: 79 },
  { label: '72-75', min: 72, max: 75 },
  { label: '68-71', min: 68, max: 71 },
];
// 研究檔真實分布的帶（contracts-2025-26.json meta.salaryBands2026_27_byOverall），供對照。
const REAL_BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: '93+', min: 93, max: 99 },
  { label: '85-89', min: 85, max: 89 },
  { label: '80-84', min: 80, max: 84 },
  { label: '76-79', min: 76, max: 79 },
  { label: '72-75', min: 72, max: 75 },
  { label: '68-71', min: 68, max: 71 },
];
const REAL_MEDIAN: Record<string, number> = {
  '93+': 50105628,
  '85-89': 40160643,
  '80-84': 19506097,
  '76-79': 6822000,
  '72-75': 3688320,
  '68-71': 2743309,
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

function salaryOf(league: League, player: Player): number {
  const c = findContract(league, player.id);
  return c ? contractCurrentSalary(c) : 0;
}

// ------------------------------------------------------------------ 交易統計（階段 5）

interface TradePlayerInfo { playerId: string; overall: number; age: number }
interface TradeRecord {
  date: string;
  fromTeamId: string;
  toTeamId: string;
  fromPlayers: TradePlayerInfo[];
  toPlayers: TradePlayerInfo[];
  fromPicks: string[];
  toPicks: string[];
  /** 交易當下雙方的定位（team.phase，掃描前已按戰績同步）。 */
  fromPhase: string;
  toPhase: string;
  /** 發現時的雙邊盈餘（evaluateCore，見 AiTradesResult.details）。 */
  surplusForFrom: number;
  surplusForTo: number;
  /** 中立價值差：|from 包裹中立價值 − to 包裹中立價值|／max（0–1，越大越不公平）。 */
  neutralDiffPct: number;
  /** 中立價值上拿到較多的一方（null＝相等）。 */
  neutralWinner: string | null;
  /** 重建賣老將：重建隊送出 30 歲以上、75+ 球員，且收到選秀權或 25 歲以下球員。 */
  rebuildingSell: boolean;
  /** 爭冠買即戰力：爭冠隊收到 28 歲以上、80+ 球員，且送出選秀權或 25 歲以下球員。 */
  contenderBuy: boolean;
  /** 是否涉及明星（任一方送出 85+ 球員）。 */
  involvesStar: boolean;
}

/** 交易當下（執行後立即）算出的中立價值差與角色標記。
 * 注意：球員中立價值與球隊無關，交易不改變合約／評分，故執行後算等於
 * 執行前算；選秀權中立價值以當下戰績推算的預期順位計。 */
function toTradeRecord(
  league: League,
  detail: { proposal: TradeProposal; surplusForFrom: number; surplusForTo: number },
  date: string,
): TradeRecord {
  const p = detail.proposal;
  const info = (id: string): TradePlayerInfo => {
    const pl = findPlayer(league, id);
    return { playerId: id, overall: pl?.overall ?? 0, age: pl?.age ?? 0 };
  };
  const pickById = new Map(draftPickList(league).map((x) => [x.id, x]));
  const neutralOf = (playerIds: string[], pickIds: string[]): number =>
    playerIds.reduce((s, id) => s + valuePlayerNeutral(findPlayer(league, id)!, league), 0)
    + pickIds.reduce((s, id) => s + (pickById.get(id) ? valuePick(pickById.get(id)!, league, {}) : 0), 0);
  const neutralFrom = neutralOf(p.fromPlayers ?? [], p.fromPicks ?? []);
  const neutralTo = neutralOf(p.toPlayers ?? [], p.toPicks ?? []);
  const denom = Math.max(neutralFrom, neutralTo, 1);
  const fromTeam = league.teams.find((t) => t.id === p.fromTeamId);
  const toTeam = league.teams.find((t) => t.id === p.toTeamId);
  const fromPlayers = (p.fromPlayers ?? []).map(info);
  const toPlayers = (p.toPlayers ?? []).map(info);
  const sentVeteran = (list: TradePlayerInfo[]) => list.some((x) => x.age >= 30 && x.overall >= 75);
  const gotPick = (picks: string[]) => picks.length > 0;
  const gotYoung = (list: TradePlayerInfo[]) => list.some((x) => x.age <= 25);
  const gotWinNow = (list: TradePlayerInfo[]) => list.some((x) => x.age >= 28 && x.overall >= 80);
  return {
    date,
    fromTeamId: p.fromTeamId,
    toTeamId: p.toTeamId,
    fromPlayers,
    toPlayers,
    fromPicks: [...(p.fromPicks ?? [])],
    toPicks: [...(p.toPicks ?? [])],
    fromPhase: fromTeam?.phase ?? '?',
    toPhase: toTeam?.phase ?? '?',
    surplusForFrom: detail.surplusForFrom,
    surplusForTo: detail.surplusForTo,
    neutralDiffPct: Math.abs(neutralFrom - neutralTo) / denom,
    neutralWinner: neutralFrom === neutralTo ? null : neutralFrom > neutralTo ? p.toTeamId : p.fromTeamId,
    rebuildingSell:
      (fromTeam?.phase === 'rebuilding' && sentVeteran(fromPlayers) && (gotPick(p.toPicks ?? []) || gotYoung(toPlayers)))
      || (toTeam?.phase === 'rebuilding' && sentVeteran(toPlayers) && (gotPick(p.fromPicks ?? []) || gotYoung(fromPlayers))),
    contenderBuy:
      (fromTeam?.phase === 'contender' && gotWinNow(toPlayers) && (gotPick(p.fromPicks ?? []) || gotYoung(fromPlayers)))
      || (toTeam?.phase === 'contender' && gotWinNow(fromPlayers) && (gotPick(p.toPicks ?? []) || gotYoung(toPlayers))),
    involvesStar: [...fromPlayers, ...toPlayers].some((x) => x.overall >= 85),
  };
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
  payrolls: Array<{ teamId: string; payroll: number; deadMoney: number; capSpace: number }>;
  payrollMedian: number;
  payrollMin: number;
  payrollMax: number;
  salaryBands: Array<{ band: string; n: number; mean: number; median: number }>;
  realBandComparison: Array<{ band: string; n: number; median: number; medianCapPct: number | null; realMedian2026_27: number; realMedianCapPct: number }>;
  offseason: {
    signed: number;
    marketSigned: number;
    fillSigned: number;
    generatedCount: number;
    shortfallDistributed: Array<{ teamId: string; total: number }>;
    shortfallStillBelow: Array<{ teamId: string; payroll: number; floor: number }>;
    topFaFirstWaveSigned: number;
    rfaDecisions: Array<{ playerId: string; matched: boolean }>;
    topFreeAgents: Array<{
      playerId: string;
      overall: number;
      age: number;
      fromTeamId: string | null;
      expectedSalary: number;
      signedTeamId: string | null;
      firstYearSalary: number | null;
      years: number | null;
      firstWave: boolean;
      renewed: boolean;
      returnedToOriginal: boolean;
      destination: 'contender' | 'capSpace' | 'other' | 'unsigned';
    }>;
    starRetention: { expiring: number; retained: number; left: number; details: Array<{ playerId: string; overall: number; from: string; to: string | null; retained: boolean }> };
    violations: string[];
    gateOk: boolean;
  };
  /** 階段 5：本季 AI／手動認領讓渡球員的次數與例子
   * （球員、原隊、認領隊、承接合約），由 waivers.listWaiverClaims 收集。
   * 休賽期裁員已改走讓渡名單、季中有每日讓渡結算，認領數不再預期為 0。 */
  waiverClaims: { count: number; claims: WaiverClaimRecord[] };
  /** 階段 5：本季交易統計（賽季中 onDay 鉤子＋休賽期 3 輪掃描收集）。 */
  trades: {
    inSeason: TradeRecord[];
    offseason: TradeRecord[];
    scans: number;
    aiProposals: Array<{ date: string; fromTeamId: string; reasonDirection: string }>;
    /** 成交前一刻 validateTrade 檢查失敗的筆數（應為 0）。 */
    validationsFailed: number;
    /** 休賽期開季前裁員人數（走讓渡名單者）與其中被認領人數。 */
    offseasonTrimWaived: number;
    offseasonTrimClaimed: number;
    /** 階段 5 修正回合：3 輪休賽期交易後補裁員的人數（applyTrade 已自動裁員，
     * 此處應為 0；>0 表示有交易繞過自動裁員，須追查）。 */
    postTradeTrimWaived: number;
  };
  saveMB: number;
}

function main(): void {
  const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const runSeeds = seeds.length > 0 ? seeds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${runSeeds.join(', ')}`);

  const league = buildLeagueFromRoster(structuredClone(players), { seed: runSeeds[0], deadMoney: data.deadMoney });
  const rows: SeasonRow[] = [];
  let totalViolations = 0;

  for (const seed of runSeeds) {
    const t0 = performance.now();
    const seasonYear = league.currentSeason;
    const cap = salaryCapForSeason(seasonYear);
    const taxLine = taxLineForSeason(seasonYear);
    const minLine = minSalaryLineForSeason(seasonYear);

    // ---- 開季前名單快照 ----
    const payrolls = league.teams.map((team) => {
      const info = teamPayroll(team, teamPlayers(league, team.id), seasonYear);
      return { teamId: team.id, payroll: info.payroll, deadMoney: info.deadMoney, capSpace: info.capSpace };
    });
    const payrollValues = payrolls.map((p) => p.payroll);
    const overTaxTeams = payrolls.filter((p) => p.payroll > taxLine).map((p) => p.teamId);
    const belowFloorTeams = payrolls.filter((p) => p.payroll < minLine).map((p) => p.teamId);
    const signedPlayers = league.players.filter((p) => p.teamId !== null);
    // 薪資帶只計標準合約球員（排除雙向）：研究檔的真實分布以 434 名標準合約
    // 球員統計（25+33+78+139+119+40），含雙向會把低帶中位拉到雙向薪資 $678,882。
    const twoWayIds = new Set(league.teams.flatMap((t) => t.twoWayIds));
    const standardPlayers = signedPlayers.filter((p) => !twoWayIds.has(p.id));
    const salaryBands = TASK_BANDS.map((band) => {
      const salaries = standardPlayers
        .filter((p) => p.overall >= band.min && p.overall <= band.max)
        .map((p) => salaryOf(league, p))
        .filter((s) => s > 0);
      return { band: band.label, n: salaries.length, mean: mean(salaries), median: median(salaries) };
    });
    const realBandComparison = REAL_BANDS.map((band) => {
      const salaries = standardPlayers
        .filter((p) => p.overall >= band.min && p.overall <= band.max)
        .map((p) => salaryOf(league, p))
        .filter((s) => s > 0);
      const med = median(salaries);
      // 階段 4c：同時列出中位佔當季薪資帽比例，看每一級是否穩定跟著薪資帽走。
      return { band: band.label, n: salaries.length, median: med, medianCapPct: cap > 0 ? Math.round((med / cap) * 1000) / 10 : null, realMedian2026_27: REAL_MEDIAN[band.label], realMedianCapPct: Math.round((REAL_MEDIAN[band.label] / salaryCapForSeason(2026)) * 1000) / 10 };
    });

    // ---- 打完整季 ----
    // 階段 5：onDay 鉤子接每日交易流程工作（讓渡每日結算＋定期 AI 交易
    // 掃描＋AI 主動向玩家隊提案）；交易用獨立 rng（不干擾比賽 rng）。
    // 讓渡認領計數：期滿結果以 playerId 為鍵的 Map 存放，同一球員多季
    // 重複被認領會覆蓋舊筆數——只比筆數會漏算（第一輪連跑實測：2031／
    // 2034／2035 季各漏 1 筆，裁員認領 1–2 人但筆數差為 0–1）；故開季前
    // 快照 playerId → 認領日期，季末以日期差分計數。
    const waiverClaimsBefore = new Map(listWaiverClaims(league).map((c) => [c.playerId, c.date]));
    const tradeRng = createRng(seed * 100 + 7);
    const inSeasonTrades: TradeRecord[] = [];
    const aiProposals: Array<{ date: string; fromTeamId: string; reasonDirection: string }> = [];
    let tradeScans = 0;
    let validationsFailed = 0;
    const s: SeasonSummary = runFullSeason(league, createRng(seed), {
      onDay: (date) => {
        const d = runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        if (d.trades) {
          tradeScans += 1;
          for (const det of d.trades.details) inSeasonTrades.push(toTradeRecord(league, det, date));
          validationsFailed += d.trades.validations.filter((v) => !v.ok).length;
        }
        if (d.proposal) {
          aiProposals.push({
            date,
            fromTeamId: d.proposal.fromTeamId,
            reasonDirection: d.proposal.reasonDirection,
          });
        }
      },
    });
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，10 季連跑中止`);
    const playoffTeams = new Set(s.standings.filter((r) => r.seed <= 8).map((r) => r.teamId));

    // ---- 休賽期前快照（自由球員池、空間、到期明星）----
    // 階段 4b：頂級自由球員＝本季真正進入市場的前 10 名——合約到期者
    // （yearsRemaining ≤1 或已到期）＋池中剩餘者，依 Overall 排序。
    // 舊版只取休賽期開始時池中者，量到的是上一季沒人要的殘留者。
    const capSpaceAtStart = new Map(
      league.teams.map((team) => [team.id, teamPayroll(team, teamPlayers(league, team.id), league.currentSeason).capSpace]),
    );
    const expiredIdsPre = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
    const topFa = league.players
      .filter((p) => {
        if (p.teamId === null && p.pool === 'freeAgent') return true;
        if (p.teamId === null) return false;
        const c = findContract(league, p.id);
        return expiredIdsPre.has(p.id) || (c !== undefined && c.yearsRemaining <= 1);
      })
      .sort((a, b) => b.overall - a.overall)
      .slice(0, 10)
      .map((p) => ({
        playerId: p.id,
        overall: p.overall,
        age: p.age,
        fromTeamId: p.teamId,
        expectedSalary: expectedSalary(p, league.currentSeason),
      }));
    const expiredIds = expiredIdsPre;
    const expiringStars = league.players
      .filter((p) => p.overall >= 85 && p.teamId !== null)
      .filter((p) => {
        const c = findContract(league, p.id);
        return expiredIds.has(p.id) || (c !== undefined && c.yearsRemaining <= 1);
      })
      .map((p) => ({ playerId: p.id, overall: p.overall, from: p.teamId as string }));

    // ---- 休賽期 ----
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11));
    // 階段 5：休賽期 AI 交易掃描 3 輪（休賽期窗口內：開幕日前 14／7／0 天，
    // currentDate 為開幕日前一天；直接走 runAiTrades＋syncTeamPhases，
    // 不經 runScheduledAiTrades 的 WeakMap 間隔——腳本的 3 輪即為間隔）。
    syncTeamPhases(league);
    const offseasonTrades: TradeRecord[] = [];
    for (const back of [14, 7, 0]) {
      const date = addDays(league.season.currentDate, -back);
      const r: AiTradesResult = runAiTrades(league, date, tradeRng);
      for (const det of r.details) offseasonTrades.push(toTradeRecord(league, det, date));
      validationsFailed += r.validations.filter((v) => !v.ok).length;
    }
    // 階段 5 修正回合：休賽期交易後補裁員＋開季檢查——交易用 21 人上限可把
    // 球隊推到 16–17 人，applyTrade 雖已自動裁員，此處再補一次 trim 當作
    // 收尾檢查點（之後的 gate 檢查若仍失敗，違規計入本季）。
    const postTradeTrim = trimRostersToRegularLimit(league, { autoUserTeam: true });
    // 休賽期開季前裁員（走讓渡名單）與其中被認領者：beginOffseason 已把
    // trim／claims 帶回（階段 5 整合修正，之前被丟掉）。
    const offseasonTrimWaived = off.trim.waived.length;
    const offseasonTrimClaimed = off.claims.length;

    // ---- 休賽期後統計 ----
    const faState = getFreeAgencyState(league);
    const genYear = league.currentSeason;
    const generatedCount = league.players.filter((p) => p.id.startsWith(`gen-fa-${genYear}-`)).length;
    const topFreeAgents = topFa.map((t) => {
      const now = findPlayer(league, t.playerId)!;
      const c = findContract(league, t.playerId);
      let destination: 'contender' | 'capSpace' | 'other' | 'unsigned' = 'unsigned';
      if (now.teamId) {
        destination = playoffTeams.has(now.teamId)
          ? 'contender'
          : (capSpaceAtStart.get(now.teamId) ?? 0) >= 15_000_000
            ? 'capSpace'
            : 'other';
      }
      // 第一波：成交報價的 dayIndex ≤6（wave1）；母隊續約者無市場報價，renewed＝true。
      const entry = faState?.players[t.playerId];
      const offers = faState?.offers[t.playerId] ?? [];
      const signedOffer = now.teamId ? offers.find((o) => o.teamId === now.teamId) : undefined;
      const firstWave = signedOffer !== undefined && signedOffer.dayIndex <= 6;
      const renewed = entry === undefined && now.teamId === t.fromTeamId && t.fromTeamId !== null;
      return {
        playerId: t.playerId,
        overall: t.overall,
        age: t.age,
        fromTeamId: t.fromTeamId,
        expectedSalary: t.expectedSalary,
        signedTeamId: now.teamId,
        firstYearSalary: c ? contractCurrentSalary(c) : null,
        years: c ? c.yearsRemaining : null,
        firstWave,
        renewed,
        // 階段 4c：是否回原隊（母隊續約 renewed 已含；市場重簽回原隊亦算）。
        returnedToOriginal: now.teamId !== null && t.fromTeamId !== null && now.teamId === t.fromTeamId,
        destination,
      };
    });
    const starDetails = expiringStars.map((star) => {
      const now = findPlayer(league, star.playerId)!;
      const retained = now.teamId === star.from;
      return { ...star, to: now.teamId, retained };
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
      if (c.signingException === 'taxpayerMLE' && c.yearsRemaining > 2) violations.push(`${c.playerId}：縮水中產合約 ${c.yearsRemaining} 年超過 2 年上限`);
    }
    totalViolations += violations.length;
    const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    // 階段 5：本季新增的讓渡認領——以認領日期差分（同一球員重複被認領
    // 時日期會變，筆數差分會漏算；見上方 waiverClaimsBefore 註解）。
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
      payrolls,
      payrollMedian: median(payrollValues),
      payrollMin: Math.min(...payrollValues),
      payrollMax: Math.max(...payrollValues),
      salaryBands,
      realBandComparison,
      offseason: {
        signed: off.freeAgency.signed,
        marketSigned: off.freeAgency.signed,
        fillSigned: off.fill.signed.length,
        generatedCount,
        shortfallDistributed: off.shortfall.distributed.map((d) => ({ teamId: d.teamId, total: d.total })),
        shortfallStillBelow: off.shortfall.stillBelow,
        topFaFirstWaveSigned: topFreeAgents.filter((f) => f.signedTeamId !== null && (f.firstWave || f.renewed)).length,
        rfaDecisions: off.rfaAutoDecisions,
        topFreeAgents,
        starRetention: {
          expiring: starDetails.length,
          retained: starDetails.filter((d) => d.retained).length,
          left: starDetails.filter((d) => !d.retained).length,
          details: starDetails,
        },
        violations,
        gateOk: gate.ok,
      },
      waiverClaims: { count: waiverClaims.length, claims: waiverClaims },
      trades: {
        inSeason: inSeasonTrades,
        offseason: offseasonTrades,
        scans: tradeScans,
        aiProposals,
        validationsFailed,
        offseasonTrimWaived,
        offseasonTrimClaimed,
        postTradeTrimWaived: postTradeTrim.waived.length,
      },
      saveMB,
    });
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：冠軍 ${s.champion}｜` +
      `超稅 ${overTaxTeams.length} 隊、低於最低薪資線 ${belowFloorTeams.length} 隊｜` +
      `薪資中位 $${(median(payrollValues) / 1e6).toFixed(1)}M｜` +
      `休賽期成交 ${off.freeAgency.signed} 人（市場 ${off.freeAgency.signed}／補滿 ${off.fill.signed.length}）、前 10 自由球員第一波簽約 ${topFreeAgents.filter((f) => f.signedTeamId !== null && (f.firstWave || f.renewed)).length}/10、明星留人 ${starDetails.filter((d) => d.retained).length}/${starDetails.length}｜` +
      `讓渡認領 ${waiverClaims.length} 人（休賽期裁員 ${offseasonTrimWaived} 人、認領 ${offseasonTrimClaimed} 人）｜` +
      `交易 ${inSeasonTrades.length}＋${offseasonTrades.length} 筆（季中＋休賽期）、AI 提案 ${aiProposals.length} 次、交易違規 ${validationsFailed} 項｜` +
      `補發 ${off.shortfall.distributed.length} 隊（$${(off.shortfall.distributed.reduce((a, d) => a + d.total, 0) / 1e6).toFixed(1)}M）、生成 ${generatedCount} 人｜` +
      `違規 ${violations.length} 項｜存檔 ${saveMB} MB`,
    );
    if (violations.length > 0) {
      for (const v of violations) console.log(`  違規：${v}`);
    }
  }

  const allTopFa = rows.flatMap((r) => r.offseason.topFreeAgents);
  const allStars = rows.flatMap((r) => r.offseason.starRetention.details);
  const destCounts: Record<string, number> = {};
  for (const f of allTopFa) destCounts[f.destination] = (destCounts[f.destination] ?? 0) + 1;
  // ---- 階段 5：交易彙總 ----
  const allTrades = rows.flatMap((r) => [...r.trades.inSeason, ...r.trades.offseason]);
  const allInSeason = rows.flatMap((r) => r.trades.inSeason);
  const allOffseason = rows.flatMap((r) => r.trades.offseason);
  const neutralDiffs = allTrades.map((t) => t.neutralDiffPct).sort((a, b) => a - b);
  const worst5 = [...allTrades].sort((a, b) => b.neutralDiffPct - a.neutralDiffPct).slice(0, 5);
  const fairnessBuckets = { '<5%': 0, '5-10%': 0, '10-20%': 0, '>20%': 0 };
  for (const t of allTrades) {
    if (t.neutralDiffPct < 0.05) fairnessBuckets['<5%'] += 1;
    else if (t.neutralDiffPct < 0.1) fairnessBuckets['5-10%'] += 1;
    else if (t.neutralDiffPct < 0.2) fairnessBuckets['10-20%'] += 1;
    else fairnessBuckets['>20%'] += 1;
  }
  const starTrades = allTrades.filter((t) => t.involvesStar);
  const allWaiverClaims = rows.flatMap((r) => r.waiverClaims.claims);
  // 存檔大小拆解（最後一季）：各大陣列的 JSON 大小，說明哪部分最大。
  const last = league;
  const saveBreakdownMB: Record<string, number> = {};
  for (const [key, value] of [
    ['players', last.players], ['games', last.games], ['history', last.history],
    ['contracts', last.contracts], ['seasonHistory', last.seasonHistory],
    ['transactions', last.transactions], ['archivedGames', last.archivedGames],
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
      avgBelowFloorTeams: Math.round((rows.reduce((a, r) => a + r.belowFloorTeams.length, 0) / rows.length) * 10) / 10,
      totalViolations,
      topFreeAgentDestinations10Seasons: destCounts,
      topFreeAgentsSigned: allTopFa.filter((f) => f.signedTeamId !== null).length,
      topFreeAgentsTotal: allTopFa.length,
      topFreeAgentsFirstWaveSigned: allTopFa.filter((f) => f.signedTeamId !== null && (f.firstWave || f.renewed)).length,
      topFreeAgentsFirstWaveSignedPerSeason: rows.map((r) => r.offseason.topFaFirstWaveSigned),
      topFreeAgentsSignedPerSeason: rows.map((r) => r.offseason.topFreeAgents.filter((f) => f.signedTeamId !== null).length),
      topFreeAgentsAvgActualVsExpectedPct: (() => {
        // 含母隊續約者（續約價＝要價，含談判因素加成，故比值可略高於 100%）。
        const ratios = allTopFa
          .filter((f) => f.signedTeamId !== null && f.firstYearSalary !== null && f.expectedSalary > 0)
          .map((f) => (f.firstYearSalary as number) / f.expectedSalary);
        return ratios.length > 0 ? Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100) : null;
      })(),
      shortfallDistributedTeams10Seasons: rows.reduce((a, r) => a + r.offseason.shortfallDistributed.length, 0),
      shortfallDistributedTotalUsd: rows.reduce((a, r) => a + r.offseason.shortfallDistributed.reduce((s, d) => s + d.total, 0), 0),
      shortfallStillBelowTeams10Seasons: rows.reduce((a, r) => a + r.offseason.shortfallStillBelow.length, 0),
      generatedPerSeason: rows.map((r) => r.offseason.generatedCount),
      // 階段 5：讓渡認領合計（休賽期裁員走讓渡名單＋季中每日結算後，
      // 認領數應不再是 0；例子見各季 waiverClaims.claims）。
      waiverClaims10Seasons: {
        total: rows.reduce((a, r) => a + r.waiverClaims.count, 0),
        perSeason: rows.map((r) => r.waiverClaims.count),
        offseasonTrimWaived10Seasons: rows.reduce((a, r) => a + r.trades.offseasonTrimWaived, 0),
        offseasonTrimClaimed10Seasons: rows.reduce((a, r) => a + r.trades.offseasonTrimClaimed, 0),
        examples: allWaiverClaims.slice(0, 10).map((c) => {
          const p = findPlayer(league, c.playerId);
          return {
            ...c,
            overall: p?.overall ?? null,
            age: p?.age ?? null,
          };
        }),
      },
      // 階段 5：交易彙總（10 季）。
      trades10Seasons: {
        total: allTrades.length,
        inSeason: allInSeason.length,
        offseason: allOffseason.length,
        perSeason: rows.map((r) => ({ season: r.season, inSeason: r.trades.inSeason.length, offseason: r.trades.offseason.length })),
        scansPerSeason: rows.map((r) => r.trades.scans),
        // 截止日前分布：賽季中交易按月份（開幕 10 月～截止 2 月）；截止日後應為 0。
        inSeasonByMonth: (() => {
          const counts: Record<string, number> = {};
          for (const t of allInSeason) counts[t.date.slice(0, 7)] = (counts[t.date.slice(0, 7)] ?? 0) + 1;
          return counts;
        })(),
        afterDeadlineInSeason: allInSeason.filter((t) => {
          const y = Number(t.date.slice(0, 4));
          return t.date > `${y}-02-08` && t.date < `${y}-06-01`;
        }).length,
        starTrades: starTrades.length,
        starTradeDetails: starTrades.map((t) => ({
          date: t.date,
          fromTeamId: t.fromTeamId,
          toTeamId: t.toTeamId,
          stars: [...t.fromPlayers, ...t.toPlayers].filter((x) => x.overall >= 85),
          fromPicks: t.fromPicks,
          toPicks: t.toPicks,
        })),
        neutralFairness: {
          medianDiffPct: neutralDiffs.length > 0 ? Math.round(neutralDiffs[Math.floor(neutralDiffs.length / 2)] * 1000) / 10 : null,
          maxDiffPct: neutralDiffs.length > 0 ? Math.round(neutralDiffs[neutralDiffs.length - 1] * 1000) / 10 : null,
          buckets: fairnessBuckets,
          worst5: worst5.map((t) => ({
            date: t.date,
            fromTeamId: t.fromTeamId,
            toTeamId: t.toTeamId,
            neutralDiffPct: Math.round(t.neutralDiffPct * 1000) / 10,
            neutralWinner: t.neutralWinner,
            fromPlayers: t.fromPlayers,
            toPlayers: t.toPlayers,
            fromPicks: t.fromPicks,
            toPicks: t.toPicks,
          })),
        },
        rebuildingSellTrades: allTrades.filter((t) => t.rebuildingSell).length,
        contenderBuyTrades: allTrades.filter((t) => t.contenderBuy).length,
        rebuildingSellExamples: allTrades.filter((t) => t.rebuildingSell).slice(0, 5).map((t) => ({
          date: t.date, fromTeamId: t.fromTeamId, toTeamId: t.toTeamId,
          fromPlayers: t.fromPlayers, toPlayers: t.toPlayers, fromPicks: t.fromPicks, toPicks: t.toPicks,
        })),
        contenderBuyExamples: allTrades.filter((t) => t.contenderBuy).slice(0, 5).map((t) => ({
          date: t.date, fromTeamId: t.fromTeamId, toTeamId: t.toTeamId,
          fromPlayers: t.fromPlayers, toPlayers: t.toPlayers, fromPicks: t.fromPicks, toPicks: t.toPicks,
        })),
        validationsFailed: rows.reduce((a, r) => a + r.trades.validationsFailed, 0),
        aiProposals10Seasons: rows.reduce((a, r) => a + r.trades.aiProposals.length, 0),
        aiProposalExamples: rows.flatMap((r) => r.trades.aiProposals).slice(0, 10),
      },
      starRetention10Seasons: {
        expiring: allStars.length,
        retained: allStars.filter((d) => d.retained).length,
        rate: allStars.length > 0 ? Math.round((allStars.filter((d) => d.retained).length / allStars.length) * 1000) / 10 : null,
      },
      saveSizeMB: {
        afterSeason1: rows[0]?.saveMB ?? null,
        afterSeason10: rows.at(-1)?.saveMB ?? null,
        growthPerSeasonMB: rows.length > 1
          ? Math.round((((rows.at(-1)!.saveMB - rows[0].saveMB) / (rows.length - 1)) * 100)) / 100
          : null,
        phase3ReferenceMB: { afterSeason0: 0.97, afterSeason3: 2.73 },
        // 階段 5：最後一季的存檔拆解（各大陣列 JSON 大小）。
        breakdownMB: saveBreakdownMB,
      },
      avgSalaryBandMedian10Seasons: REAL_BANDS.map((band) => ({
        band: band.label,
        simulatedMedian: median(rows.flatMap((r) => r.realBandComparison.filter((b) => b.band === band.label).map((b) => b.median))),
        realMedian2026_27: REAL_MEDIAN[band.label],
      })),
    },
    notes: [
      '超稅／低於最低薪資線是開季前名單的狀態（超稅不違規、只計數；違規以 validate／checkRosterLimits／開季檢查實際檢查為準）。低於最低薪資線為開季前（上季休賽期補發後）的狀態。',
      '頂級自由球員＝本季真正進入市場的前 10 名（到期合約＋池中剩餘，休賽期前快照）；目的地 contender＝上季打進季後賽（種子 1–8）的球隊，capSpace＝休賽期開始時薪資空間 ≥ $15M 的球隊。第一波＝成交報價 dayIndex ≤6；renewed＝母隊續約、未進市場——續約發生在市場開市前，計入第一波簽約（同樣是立刻以期望薪資簽下）。',
      '明星留人＝Overall ≥85 且合約到期（yearsRemaining ≤1 或已到期）的球員，休賽期後仍在原隊的比例（含續約與自由球員重簽）。',
      '第 2 季起沒有新秀加入（選秀是階段 6），名單逐季老化、到期球員由生成補位自由球員（標 generated，每年約 60 人）與既有自由球員補充。',
      '存檔大小以 serializeLeague 的 JSON 字串長度計；階段 3 對照值見 scripts/save-measure.json（0 季 0.97 MB、3 季 2.73 MB）。',
      '最低薪資線補發（shortfall distribution）：開季前仍低於底線的球隊，差額按年薪比例補發給自家球員，計入總薪資；shortfallStillBelow 應為 0。',
      '讓渡認領（waiverClaims）：每季新增的讓渡認領筆數與例子（球員、原隊、認領隊、承接合約首年年薪／年限）。階段 5 起休賽期裁員走讓渡名單（2 天期滿結算、AI 認領）且季中有每日讓渡結算；認領須同時滿足「期望薪資 ≥ 合約首年年薪」且認領隊有名額＋（薪資空間或底薪例外），被裁者多為低價邊緣球員，故認領數仍可能偏低——見 phase5-design.md §8 說明。',
      '交易（trades10Seasons）：AI 對 AI 交易的賽季中／休賽期筆數、截止日前分布（賽季中交易皆在截止日前）、中立價值差分布與最不公平 5 筆、重建賣老將／爭冠買即戰力筆數、成交前一刻 validateTrade 違規數（應為 0）。AI 提案為 AI 主動向玩家隊提案的次數（腳本無玩家可決定，僅記錄提案）。',
      '存檔拆解（saveSizeMB.breakdownMB）：最後一季 serializeLeague 各大陣列的 JSON 大小；若 10 季超過 10 MB，以此判斷哪部分最大（通常為 games／archivedGames 比賽逐場紀錄，可壓縮為只留彙總或刪舊季明細）。',
    ],
  };
  writeFileSync('scripts/phase5b-ten-season-results.json', JSON.stringify(out, null, 2));
  console.log(`\n10 季完成：違規總計 ${totalViolations} 項；頂級 FA 去向 ${JSON.stringify(destCounts)}；前 10 自由球員第一波簽約 ${out.aggregate.topFreeAgentsFirstWaveSigned}/${out.aggregate.topFreeAgentsTotal}；明星留人 ${out.aggregate.starRetention10Seasons.retained}/${out.aggregate.starRetention10Seasons.expiring}；讓渡認領 ${out.aggregate.waiverClaims10Seasons.total} 人；交易 ${out.aggregate.trades10Seasons.total} 筆（季中 ${out.aggregate.trades10Seasons.inSeason}／休賽期 ${out.aggregate.trades10Seasons.offseason}）、交易違規 ${out.aggregate.trades10Seasons.validationsFailed} 項；補發 ${out.aggregate.shortfallDistributedTeams10Seasons} 隊次、補發後仍低於底線 ${out.aggregate.shortfallStillBelowTeams10Seasons} 隊次；存檔 ${rows[0]?.saveMB} → ${rows.at(-1)?.saveMB} MB；結果已寫入 scripts/phase5b-ten-season-results.json`);
}

main();
