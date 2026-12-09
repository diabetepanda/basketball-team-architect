/**
 * 階段 7 經濟診斷探針：後段經濟失衡（超稅歸零＋補發爆發）的機制分解。
 * 跑法：node scripts/phase7-economy-probe.ts（種子 1–10，約 6 分鐘）
 * 鏈路與 scripts/phase6-ten-season-run.ts 完全相同（runFullSeason → runDraftPhase
 * → 休賽期 → 休賽期 AI 交易 → trim），休賽期以 startOffseason＋手動市場迴圈＋
 * 手動收尾重現 runOffseasonAuto（同一函式、同一 rng 順序），僅在唯讀點量測。
 * 驗證：彙總的超稅逐季／補發逐季／明星留人須與 calibration-results.json 的
 * phase7Tax.tenSeasonRun 一致（超稅 [12,12,9,6,4,1,3,1,0,0]、補發 51 隊次
 * $899M、明星留人 82.4%），否則複寫鏈路有偏差、探針數字不可信。
 * 每季量測：開季薪資分布／期望薪資總量 vs 實際總薪資／新秀級距與底薪佔比、
 * 退休帶走的薪資、成長年齡帶、市場開盤池子、市場溢價成交、市場結束時各隊
 * 缺口與名單（是否被 15 人上限卡住）、補滿簽約、補發。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng, type Rng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import {
  aiFillRosters,
  aiTeamsMakeOffers,
  canAdvanceToNextSeason,
  getOffseasonState,
  startOffseason,
  trimRostersToRegularLimit,
  distributeShortfall,
} from '../src/lib/offseason.ts';
import {
  advanceFreeAgencyDay,
  createFreeAgencyState,
  expectedSalary,
  freeAgencyPhase,
  getFreeAgencyState,
  issueQualifyingOffer,
  listUnsignedFreeAgents,
  pendingRfaMatches,
  resolveRfaMatch,
  type FreeAgencyState,
} from '../src/lib/freeAgency.ts';
import {
  checkRosterLimits,
  minSalaryLineForSeason,
  salaryCapForSeason,
  taxLineForSeason,
  teamPayroll,
} from '../src/lib/salary.ts';
import {
  contractCurrentSalary,
  findContract,
  findPlayer,
  standardCountOf,
  teamPlayers,
} from '../src/lib/personnelUtil.ts';
import { aiClaimWaivers, listWaiverClaims, resolveWaivers } from '../src/lib/waivers.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { addDays } from '../src/lib/season.ts';
import { OFFSEASON_PHASES } from '../src/lib/trade.ts';
import type { League, Player } from '../src/types.ts';

const M = 1e6;
const r1 = (n: number): number => Math.round(n * 10) / 10;

function med(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}
function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
}
function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

interface PayrollStats {
  totalM: number; medianM: number; p25M: number; p75M: number; minM: number; maxM: number;
  overTax: number; belowFloor: number;
  payrollsM: number[];
}

function payrollStats(league: League, year: number): PayrollStats {
  const payrolls = league.teams.map((t) => teamPayroll(t, teamPlayers(league, t.id), year).payroll);
  const tax = taxLineForSeason(year);
  const floor = minSalaryLineForSeason(year);
  return {
    totalM: r1(payrolls.reduce((a, b) => a + b, 0) / M),
    medianM: r1(med(payrolls) / M),
    p25M: r1(pct(payrolls, 0.25) / M),
    p75M: r1(pct(payrolls, 0.75) / M),
    minM: r1(Math.min(...payrolls) / M),
    maxM: r1(Math.max(...payrolls) / M),
    overTax: payrolls.filter((p) => p > tax).length,
    belowFloor: payrolls.filter((p) => p < floor).length,
    payrollsM: payrolls.map((p) => r1(p / M)),
  };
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

interface SeasonProbe {
  season: number; seed: number; champion: string | null; seconds: number;
  capM: number; taxM: number; floorM: number;
  start: PayrollStats;
  startRosteredOverallMean: number; startRosteredOverallMedian: number;
  startRosteredBands: Record<string, number>;
  draftClass: { year: number; draftedN: number; draftedMeanOverall: number; topPickOverall: number; top5MeanOverall: number; potential85plusN: number; overall75plusN: number; undraftedN: number; undraftedMeanOverall: number };
  startExpectedMassM: number; startActualPayrollM: number;
  startRookieScaleM: number; startMinimumM: number; startBirdM: number; startCapSpaceM: number;
  startRosteredN: number; startRookieScaleN: number; startMinimumN: number;
  retirements: { n: number; salaryM: number; avgOverall: number; avgAge: number; byAge: Record<string, { n: number; salaryM: number }>; byBand: Record<string, number> };
  growthByAge: Record<string, { n: number; avgDelta: number }>;
  marketStart: {
    poolN: number; poolByBand: Record<string, number>; poolAsking75plusM: number;
    teamsBelowFloor: number; belowFloorGapTotalM: number;
    belowFloorTeams: Array<{ teamId: string; payrollM: number; gapM: number; rosterCount: number }>;
  };
  market: {
    daysRun: number; signed: number;
    offersTotal: number; premiumOffers: number;
    premiumSignings: { n: number; firstYearM: number };
    signingsByException: Record<string, { n: number; firstYearM: number }>;
    unsignedAtEnd: number; unsignedAtEndByBand: Record<string, number>;
  };
  marketEnd: {
    belowFloorN: number; belowFloorGapTotalM: number;
    slotBlockedN: number; slotBlockedGapM: number;
    belowFloorTeams: Array<{ teamId: string; payrollM: number; gapM: number; rosterCount: number }>;
  };
  fill: { signed: number; firstYearM: number; byException: Record<string, { n: number; firstYearM: number }> };
  shortfall: { teams: number; totalM: number };
  end: PayrollStats;
  newContracts: Record<string, { n: number; firstYearM: number; avgYears: number }>;
  starRetention: { expiring: number; retained: number };
  saveMB: number;
  trades: { inSeason: number; offseason: number };
  waiverClaims: number;
  violations: number;
}

function teamGapRow(league: League, year: number): Array<{ teamId: string; payrollM: number; gapM: number; rosterCount: number }> {
  const floor = minSalaryLineForSeason(year);
  return league.teams
    .map((t) => {
      const payroll = teamPayroll(t, teamPlayers(league, t.id), year).payroll;
      return { teamId: t.id, payrollM: r1(payroll / M), gapM: r1(Math.max(0, floor - payroll) / M), rosterCount: standardCountOf(t) };
    })
    .filter((r) => r.gapM > 0)
    .sort((a, b) => b.gapM - a.gapM);
}

function main(): void {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
  const rows: SeasonProbe[] = [];
  let totalViolations = 0;

  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const t0 = performance.now();
    const seasonYear = league.currentSeason;
    const cap = salaryCapForSeason(seasonYear);
    const tax = taxLineForSeason(seasonYear);
    const floor = minSalaryLineForSeason(seasonYear);
    const start = payrollStats(league, seasonYear);

    // ---- 開季薪資結構 ----
    const rostered = league.players.filter((p) => p.teamId !== null && !p.retired && !(league.teams.find((t) => t.id === p.teamId)?.twoWayIds ?? []).includes(p.id));
    const rosteredOvrs = rostered.map((p) => p.overall);
    const startRosteredBands: Record<string, number> = {};
    for (const o of rosteredOvrs) {
      const b = bandOf(o);
      startRosteredBands[b] = (startRosteredBands[b] ?? 0) + 1;
    }
    const startExpectedMassM = r1(rostered.reduce((s, p) => s + expectedSalary(p, seasonYear), 0) / M);
    let rookieScaleM = 0; let minimumM = 0; let birdM = 0; let capSpaceM = 0;
    let rookieScaleN = 0; let minimumN = 0;
    for (const c of league.contracts ?? []) {
      const first = c.salaryByYear[0] ?? c.annualSalaries[0] ?? 0;
      if (c.signingException === 'rookieScale') { rookieScaleM += first; rookieScaleN += 1; }
      else if (c.signingException === 'minimum') { minimumM += first; minimumN += 1; }
      else if (c.signingException === 'bird' || c.signingException === 'earlyBird' || c.signingException === 'nonBird') birdM += first;
      else if (c.signingException === 'capSpace') capSpaceM += first;
    }

    // ---- 打完整季 ----
    const waiverClaimsBefore = new Map(listWaiverClaims(league).map((c) => [c.playerId, c.date]));
    const tradeRng = createRng(seed * 100 + 7);
    let inSeasonTrades = 0; let validationsFailed = 0;
    let daysChecked = 0; let violationDays = 0; let rosterViolations = 0;
    const checkAll = (): void => {
      daysChecked += 1;
      const phase = OFFSEASON_PHASES.has(league.season.phase) ? 'offseason' : 'regular';
      let dayBad = false;
      for (const team of league.teams) {
        const check = checkRosterLimits(standardCountOf(team), team.twoWayIds.length, phase);
        if (!check.ok) { rosterViolations += check.issues.length; dayBad = true; }
      }
      if (dayBad) violationDays += 1;
    };
    const s: SeasonSummary = runFullSeason(league, createRng(seed), {
      onDay: (date) => {
        const d = runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        if (d.trades) { inSeasonTrades += d.trades.executed.length; validationsFailed += d.trades.validations.filter((v) => !v.ok).length; }
        checkAll();
      },
    });
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止`);
    void daysChecked; void violationDays;

    // ---- 休賽期前快照（到期明星＋休賽期前球員狀態）----
    const expiredIdsPre = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
    const expiringStars = league.players
      .filter((p) => p.overall >= 85 && p.teamId !== null)
      .filter((p) => {
        const c = findContract(league, p.id);
        return expiredIdsPre.has(p.id) || (c !== undefined && c.yearsRemaining <= 1);
      })
      .map((p) => ({ playerId: p.id, from: p.teamId as string }));
    // ---- 選秀（與 phase6 連跑同鏈；選秀在休賽期之前，漏掉會讓新秀永遠不進聯盟）----
    runDraftPhase(league, createRng(seed * 1000 + 77));
    // 選秀班品質：本屆新秀（draftYear＝選秀年）的 Overall／潛力分布——
    // 人才管線是否補得上退休球星，是期望薪資總量能否維持的關鍵。
    const draftYear = league.currentSeason;
    const draftees = league.players.filter((p) => p.draftYear === draftYear && p.draftPick !== null && !p.retired);
    const undrafted = league.players.filter((p) => p.draftYear === draftYear && p.draftPick === null && !p.retired);
    const topPick = draftees.find((p) => p.draftPick === 1);
    const top5 = draftees.filter((p) => (p.draftPick ?? 99) <= 5);
    const draftClass = {
      year: draftYear,
      draftedN: draftees.length,
      draftedMeanOverall: r1(mean(draftees.map((p) => p.overall))),
      topPickOverall: topPick?.overall ?? 0,
      top5MeanOverall: r1(mean(top5.map((p) => p.overall))),
      potential85plusN: draftees.filter((p) => p.potential >= 85).length,
      overall75plusN: draftees.filter((p) => p.overall >= 75).length,
      undraftedN: undrafted.length,
      undraftedMeanOverall: r1(mean(undrafted.map((p) => p.overall))),
    };
    const preOff = new Map<string, { salary: number; overall: number; age: number; teamId: string | null; retired: boolean }>();
    for (const p of league.players) {
      const c = findContract(league, p.id);
      preOff.set(p.id, { salary: c ? contractCurrentSalary(c) : 0, overall: p.overall, age: p.age, teamId: p.teamId, retired: !!p.retired });
    }
    const contractIdsBeforeOff = new Set((league.contracts ?? []).map((c) => c.id));
    const offYear = league.currentSeason;

    // ---- 休賽期第一段（成長＋退休＋到期處理；與 runOffseasonAuto 同鏈）----
    const offRng = createRng(seed * 1000 + 11);
    const started = startOffseason(league, offRng, { generateCount: 0, autoUserTeam: true });
    if (started.waitingForUser) throw new Error('自動模式不應停等');
    // 退休量測
    const retiredNow = league.players.filter((p) => p.retired && !preOff.get(p.id)?.retired);
    const retByAge: Record<string, { n: number; salaryM: number }> = {};
    const retByBand: Record<string, number> = {};
    let retSalary = 0;
    for (const p of retiredNow) {
      const pre = preOff.get(p.id)!;
      retSalary += pre.salary;
      const b = ageBandOf(pre.age);
      const row = retByAge[b] ?? { n: 0, salaryM: 0 };
      row.n += 1; row.salaryM = r1(row.salaryM + pre.salary / M);
      retByAge[b] = row;
      const band = bandOf(pre.overall);
      retByBand[band] = (retByBand[band] ?? 0) + 1;
    }
    // 成長量測（休賽期前後 Overall 差）
    const growthByAge: Record<string, { n: number; avgDelta: number }> = {};
    for (const p of league.players) {
      const pre = preOff.get(p.id);
      if (!pre || pre.retired || p.retired) continue;
      const b = ageBandOf(pre.age);
      const row = growthByAge[b] ?? { n: 0, sum: 0 };
      (row as unknown as { sum: number }).sum += p.overall - pre.overall;
      row.n += 1;
      growthByAge[b] = row as unknown as { n: number; avgDelta: number };
    }
    for (const b of Object.keys(growthByAge)) {
      const row = growthByAge[b]!;
      growthByAge[b] = { n: row.n, avgDelta: r1(((row as unknown as { sum: number }).sum ?? 0) / row.n) };
    }

    // ---- 市場開盤快照（在建立市場狀態前量測池子；建立狀態本身消耗 rng，與 resumeOffseason 同點）----
    const poolAtStart = league.players.filter((p) => p.teamId === null && p.pool === 'freeAgent' && !p.draftRights && !p.retired);
    const poolByBand: Record<string, number> = {};
    let poolAsking75plus = 0;
    for (const p of poolAtStart) {
      const b = bandOf(p.overall);
      poolByBand[b] = (poolByBand[b] ?? 0) + 1;
      if (p.overall >= 75) poolAsking75plus += expectedSalary(p, offYear);
    }
    const marketStartBelow = teamGapRow(league, offYear);

    // ---- 手動市場迴圈（重現 resumeOffseason＋runFreeAgency，含 RFA 自動配對迴圈）----
    const oState = getOffseasonState(league)!;
    const released = oState.released;
    const mkFa = (): FreeAgencyState => {
      const fa = createFreeAgencyState(league, {
        rng: offRng, difficulty: 'normal',
        extraFreeAgents: released.map((f) => ({ playerId: f.playerId, prevTeamId: f.prevTeamId, prevSalary: f.prevSalary, isRfa: f.isRfa, qualifyingOffer: f.qualifyingOffer, renounced: f.renounced })),
      });
      for (const f of released) {
        if (f.isRfa && f.qualifyingOffer !== null && fa.players[f.playerId] && !fa.rfa[f.playerId]) {
          issueQualifyingOffer(fa, league, f.playerId);
        }
      }
      return fa;
    };
    let offersTotal = 0; let premiumOffers = 0;
    let premiumSigningsN = 0; let premiumSigningsM = 0;
    const signingsByException: Record<string, { n: number; firstYearM: number }> = {};
    const seenDecided = new Set<string>();
    const seenOfferRefs = new Set<object>();
    const runMarketLoop = (fa: FreeAgencyState): { daysRun: number; signed: number; remaining: number; stoppedForUserDecision: boolean } => {
      const maxDays = 30;
      fa.maxDays = maxDays;
      let daysRun = 0; let stoppedForUserDecision = false;
      for (let d = 0; d < maxDays; d++) {
        if (freeAgencyPhase(fa) === 'closed') break;
        if (fa.dayIndex >= maxDays) break;
        const offersBefore = new Set<object>();
        for (const list of Object.values(fa.offers)) for (const o of list) offersBefore.add(o);
        aiTeamsMakeOffers(fa, league, offRng, { autoUserTeam: true });
        for (const list of Object.values(fa.offers)) {
          for (const o of list) {
            if (offersBefore.has(o) || seenOfferRefs.has(o)) continue;
            seenOfferRefs.add(o);
            offersTotal += 1;
            const entry = fa.players[o.playerId];
            if (entry && (o.annualSalaries[0] ?? 0) > entry.originalAsking * 1.3) premiumOffers += 1;
          }
        }
        advanceFreeAgencyDay(fa, league, offRng);
        daysRun += 1;
        for (const entry of Object.values(fa.players)) {
          if (!entry.decided || seenDecided.has(entry.playerId)) continue;
          seenDecided.add(entry.playerId);
          if (!entry.signedTeamId) continue;
          const player = findPlayer(league, entry.playerId);
          const c = findContract(league, entry.playerId);
          if (!player || !c) continue;
          const first = c.salaryByYear[0] ?? c.annualSalaries[0] ?? 0;
          const ex = c.signingException ?? 'null';
          const row = signingsByException[ex] ?? { n: 0, firstYearM: 0 };
          row.n += 1; row.firstYearM = r1(row.firstYearM + first / M);
          signingsByException[ex] = row;
          if (first > entry.originalAsking * 1.3) { premiumSigningsN += 1; premiumSigningsM = r1(premiumSigningsM + first / M); }
        }
        if (pendingRfaMatches(fa).some((r) => r.originalTeamId === league.userTeamId)) { stoppedForUserDecision = true; break; }
      }
      const pendingUserRfa = (): boolean => pendingRfaMatches(fa).some((r) => r.originalTeamId === league.userTeamId);
      let guard = 0;
      while (!pendingUserRfa() && pendingRfaMatches(fa).length > 0 && guard < 5) {
        advanceFreeAgencyDay(fa, league, offRng);
        daysRun += 1;
        guard += 1;
      }
      if (pendingUserRfa()) stoppedForUserDecision = true;
      const remaining = listUnsignedFreeAgents(fa, league).length;
      const st = getOffseasonState(league);
      if (st) st.freeAgencyDone = st.freeAgencyDone || remaining === 0 || daysRun >= maxDays;
      return { daysRun, signed: Object.values(fa.players).filter((e) => e.decided).length, remaining, stoppedForUserDecision };
    };
    const runTail = (): { fill: ReturnType<typeof aiFillRosters>; trim: ReturnType<typeof trimRostersToRegularLimit>; claims: Array<{ playerId: string; claimedByTeamId: string }>; shortfall: ReturnType<typeof distributeShortfall>; gate: ReturnType<typeof canAdvanceToNextSeason> } => {
      const fillContractsBefore = new Set((league.contracts ?? []).map((c) => c.id));
      const fill = aiFillRosters(league, offRng, { autoUserTeam: true });
      const fillByEx: Record<string, { n: number; firstYearM: number }> = {};
      let fillM = 0;
      for (const c of league.contracts ?? []) {
        if (fillContractsBefore.has(c.id)) continue;
        const first = c.salaryByYear[0] ?? c.annualSalaries[0] ?? 0;
        fillM = r1(fillM + first / M);
        const ex = c.signingException ?? 'null';
        const row = fillByEx[ex] ?? { n: 0, firstYearM: 0 };
        row.n += 1; row.firstYearM = r1(row.firstYearM + first / M);
        fillByEx[ex] = row;
      }
      fillResult = { signed: fill.signed.length, firstYearM: fillM, byException: fillByEx };
      const trim = trimRostersToRegularLimit(league, { autoUserTeam: true });
      const claimDate = addDays(league.season.currentDate, 2);
      const settleDate = addDays(league.season.currentDate, 3);
      const claims = aiClaimWaivers(league, { date: claimDate, autoUserTeam: true });
      resolveWaivers(league, { date: settleDate, autoUserTeam: true });
      const shortfall = distributeShortfall(league);
      const st = getOffseasonState(league);
      if (st) st.freeAgencyDone = true;
      const gate = canAdvanceToNextSeason(league);
      return { fill, trim, claims, shortfall, gate };
    };
    let fillResult: { signed: number; firstYearM: number; byException: Record<string, { n: number; firstYearM: number }> } = { signed: 0, firstYearM: 0, byException: {} };
    let marketEndBelow: Array<{ teamId: string; payrollM: number; gapM: number; rosterCount: number }> = [];
    let marketDaysRun = 0; let marketSigned = 0;
    const resumeOnce = (): { waitingForUser: boolean; tail: ReturnType<typeof runTail> | null } => {
      const fa = mkFa();
      const m = runMarketLoop(fa);
      marketDaysRun = m.daysRun; marketSigned = m.signed;
      if (m.stoppedForUserDecision) return { waitingForUser: true, tail: null };
      marketEndBelow = teamGapRow(league, offYear);
      const tail = runTail();
      return { waitingForUser: false, tail };
    };
    let resumeRes = resumeOnce();
    // RFA 自動配對迴圈（與 runOffseasonAuto 同寫法）
    for (let round = 0; round < 10; round++) {
      const fa = getFreeAgencyState(league);
      const pendingUser = fa ? pendingRfaMatches(fa).filter((r) => r.originalTeamId === league.userTeamId) : [];
      if (!resumeRes.waitingForUser && pendingUser.length === 0) break;
      if (pendingUser.length === 0) break;
      for (const rfa of pendingUser) {
        const player = league.players.find((p) => p.id === rfa.playerId);
        const avg = rfa.offerSheet ? Math.round(rfa.offerSheet.annualSalaries.reduce((s, v) => s + v, 0) / rfa.offerSheet.annualSalaries.length) : Number.POSITIVE_INFINITY;
        const expected = player ? expectedSalary(player, league.currentSeason) : 0;
        const wantMatch = player !== undefined && avg <= Math.round(expected * 1.1);
        let decided = resolveRfaMatch(fa!, league, rfa.playerId, wantMatch);
        if (!decided.ok && wantMatch) decided = resolveRfaMatch(fa!, league, rfa.playerId, false);
        const settled = fa!.rfa[rfa.playerId]?.matched;
        if (settled === null || settled === undefined) throw new Error(`RFA 配對自動決定失敗：${rfa.playerId}`);
      }
      resumeRes = resumeOnce();
    }
    if (resumeRes.waitingForUser) throw new Error('休賽期自動流程 10 輪後仍在停等');
    const tail = resumeRes.tail!;
    const shortfallTotalM = r1(tail.shortfall.distributed.reduce((s, d) => s + d.total, 0) / M);

    // 市場結束時缺口分析：名單已滿 15 人（無法再簽）vs 仍有名額
    const slotBlocked = marketEndBelow.filter((r) => r.rosterCount >= 15);
    const unsignedAtEnd = listUnsignedFreeAgents(getFreeAgencyState(league)!, league);
    const unsignedAtEndByBand: Record<string, number> = {};
    for (const { player } of unsignedAtEnd) {
      const b = bandOf(player.overall);
      unsignedAtEndByBand[b] = (unsignedAtEndByBand[b] ?? 0) + 1;
    }

    // ---- 休賽期 AI 交易（與 phase6 連跑同鏈）----
    syncTeamPhases(league);
    let offseasonTrades = 0;
    for (const back of [14, 7, 0]) {
      const r = runAiTrades(league, addDays(league.season.currentDate, -back), tradeRng);
      offseasonTrades += r.executed.length;
      validationsFailed += r.validations.filter((v) => !v.ok).length;
    }
    const postTradeTrim = trimRostersToRegularLimit(league, { autoUserTeam: true });
    void postTradeTrim;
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
    totalViolations += violations.length;
    const end = payrollStats(league, offYear);
    const waiverClaims = listWaiverClaims(league).filter((c) => waiverClaimsBefore.get(c.playerId) !== c.date);

    // 整個休賽期新合約（依例外分類）
    const newContracts: Record<string, { n: number; firstYearM: number; avgYears: number }> = {};
    for (const c of league.contracts ?? []) {
      if (contractIdsBeforeOff.has(c.id)) continue;
      const ex = c.signingException ?? 'null';
      const first = c.salaryByYear[0] ?? c.annualSalaries[0] ?? 0;
      const row = newContracts[ex] ?? { n: 0, firstYearM: 0, yearsSum: 0 };
      row.n += 1; row.firstYearM = r1(row.firstYearM + first / M);
      (row as unknown as { yearsSum: number }).yearsSum = ((row as unknown as { yearsSum: number }).yearsSum ?? 0) + c.yearsRemaining;
      newContracts[ex] = row;
    }
    for (const ex of Object.keys(newContracts)) {
      const row = newContracts[ex]!;
      (row as unknown as { avgYears: number }).avgYears = r1(((row as unknown as { yearsSum: number }) ?? 0) / row.n);
      delete (row as unknown as { yearsSum?: number }).yearsSum;
    }

    const seconds = r1((performance.now() - t0) / 1000);
    // 存檔大小以 serializeLeague（壓縮編碼，與 phase6 連跑同一口徑）計，
    // 不是 JSON.stringify(league) 的原始大小。
    const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
    rows.push({
      season: s.season, seed, champion: s.champion, seconds,
      capM: r1(cap / M), taxM: r1(tax / M), floorM: r1(floor / M),
      start,
      startRosteredOverallMean: r1(mean(rosteredOvrs)),
      startRosteredOverallMedian: r1(med(rosteredOvrs)),
      startRosteredBands,
      draftClass,
      startExpectedMassM, startActualPayrollM: start.totalM,
      startRookieScaleM: r1(rookieScaleM / M), startMinimumM: r1(minimumM / M),
      startBirdM: r1(birdM / M), startCapSpaceM: r1(capSpaceM / M),
      startRosteredN: rostered.length, startRookieScaleN: rookieScaleN, startMinimumN: minimumN,
      retirements: {
        n: retiredNow.length, salaryM: r1(retSalary / M),
        avgOverall: r1(mean(retiredNow.map((p) => preOff.get(p.id)!.overall))),
        avgAge: r1(mean(retiredNow.map((p) => preOff.get(p.id)!.age))),
        byAge: retByAge, byBand: retByBand,
      },
      growthByAge,
      marketStart: {
        poolN: poolAtStart.length, poolByBand, poolAsking75plusM: r1(poolAsking75plus / M),
        teamsBelowFloor: marketStartBelow.length,
        belowFloorGapTotalM: r1(marketStartBelow.reduce((s, r) => s + r.gapM, 0)),
        belowFloorTeams: marketStartBelow,
      },
      market: {
        daysRun: marketDaysRun, signed: marketSigned,
        offersTotal, premiumOffers,
        premiumSignings: { n: premiumSigningsN, firstYearM: premiumSigningsM },
        signingsByException,
        unsignedAtEnd: unsignedAtEnd.length, unsignedAtEndByBand,
      },
      marketEnd: {
        belowFloorN: marketEndBelow.length,
        belowFloorGapTotalM: r1(marketEndBelow.reduce((s, r) => s + r.gapM, 0)),
        slotBlockedN: slotBlocked.length,
        slotBlockedGapM: r1(slotBlocked.reduce((s, r) => s + r.gapM, 0)),
        belowFloorTeams: marketEndBelow,
      },
      fill: fillResult,
      shortfall: { teams: tail.shortfall.distributed.length, totalM: shortfallTotalM },
      end,
      newContracts,
      starRetention: { expiring: starDetails.length, retained: starDetails.filter((d) => d.retained).length },
      saveMB,
      trades: { inSeason: inSeasonTrades, offseason: offseasonTrades },
      waiverClaims: waiverClaims.length,
      violations: violations.length,
    });
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds}s）：冠軍 ${s.champion}｜開季超稅 ${start.overTax}、低於底線 ${start.belowFloor}｜` +
      `退休 ${retiredNow.length} 人 $${r1(retSalary / M)}M｜市場成交 ${marketSigned} 人、溢價 ${premiumSigningsN} 張 $${premiumSigningsM}M｜` +
      `市場結束低於底線 ${marketEndBelow.length} 隊（滿 15 人卡住 ${slotBlocked.length} 隊）｜補發 ${tail.shortfall.distributed.length} 隊 $${shortfallTotalM}M｜` +
      `明星留人 ${starDetails.filter((d) => d.retained).length}/${starDetails.length}｜違規 ${violations.length}｜存檔 ${saveMB}MB`,
    );
  }

  const agg = {
    overTaxPerSeason: rows.map((r) => r.start.overTax),
    avgOverTax: r1(mean(rows.map((r) => r.start.overTax))),
    shortfallTeams10: rows.reduce((a, r) => a + r.shortfall.teams, 0),
    shortfallTotalM10: r1(rows.reduce((a, r) => a + r.shortfall.totalM, 0)),
    shortfallPerSeason: rows.map((r) => ({ season: r.season, teams: r.shortfall.teams, totalM: r.shortfall.totalM })),
    starRetention: {
      expiring: rows.reduce((a, r) => a + r.starRetention.expiring, 0),
      retained: rows.reduce((a, r) => a + r.starRetention.retained, 0),
      rate: r1((rows.reduce((a, r) => a + r.starRetention.retained, 0) / Math.max(1, rows.reduce((a, r) => a + r.starRetention.expiring, 0))) * 100),
    },
    totalViolations,
    medianPayrollMPerSeason: rows.map((r) => r.start.medianM),
    totalPayrollMPerSeason: rows.map((r) => r.start.totalM),
    expectedMassMPerSeason: rows.map((r) => r.startExpectedMassM),
    rosteredOverallMeanPerSeason: rows.map((r) => r.startRosteredOverallMean),
  };
  writeFileSync('scripts/phase7-economy-probe-results.json', JSON.stringify({ generatedAt: new Date().toISOString(), aggregate: agg, seasons: rows }, null, 2));
  // 存下最終聯盟（供存檔大小拆解實驗用：逐欄位刪除量測 serializeLeague 佔比）。
  writeFileSync('scripts/phase7-economy-probe-final-league.json', serializeLeague(league));
  console.log('最終聯盟存檔：scripts/phase7-economy-probe-final-league.json');
  console.log('\n=== 彙總（對照 phase7Tax：超稅 [12,12,9,6,4,1,3,1,0,0]、補發 51 隊次 $899M、明星留人 82.4%）===');
  console.log(JSON.stringify(agg, null, 2));
  console.log('寫入 scripts/phase7-economy-probe-results.json');
}

main();
