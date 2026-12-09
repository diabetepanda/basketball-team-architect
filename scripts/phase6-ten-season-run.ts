/**
 * 階段 6 第二波驗收：10 季連跑（含選秀）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase6-ten-season-run.ts [種子...]
 * 預設種子 1–10（與階段 5 相同流程＋選秀）：
 * 每季：runFullSeason（含季中 AI 交易＋逐日名單檢查）→ runDraftPhase
 * （樂透→結算→選秀日 AI 交易→選秀→首輪簽約→夏季聯賽→落選者進自由市場）
 * → runOffseasonAuto（generateCount: 0，選秀已補人）→ 休賽期 AI 交易 3 輪
 * → trim → 開季檢查。
 * 收集：每屆新秀真實能力／潛力分布（依順位分組）、球探誤差（依曝光度）、
 * AI 選人合理性（與真實最佳人選的順位差）、樂透結果、新秀合約總額、
 * 逐日名單檢查、階段 5 指標（超稅／補發／交易／明星留人／讓渡認領）、存檔大小。
 * 結果寫入 scripts/phase6-ten-season-results.json（註明 latest: true）。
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
    shortfallDistributed: Array<{ teamId: string; total: number }>;
    shortfallStillBelow: Array<{ teamId: string; payroll: number; floor: number }>;
    starRetention: { expiring: number; retained: number; left: number };
    violations: string[];
    gateOk: boolean;
  };
  trades: { inSeason: number; offseason: number; validationsFailed: number };
  waiverClaims: number;
  saveMB: number;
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
      return { teamId: team.id, payroll: info.payroll };
    });
    const overTaxTeams = payrolls.filter((p) => p.payroll > taxLine).map((p) => p.teamId);
    const belowFloorTeams = payrolls.filter((p) => p.payroll < minLine).map((p) => p.teamId);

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
    const s: SeasonSummary = runFullSeason(league, createRng(seed), {
      onDay: (date) => {
        const d = runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        if (d.trades) {
          inSeasonTrades += d.trades.executed.length;
          validationsFailed += d.trades.validations.filter((v) => !v.ok).length;
        }
        checkAll(date);
      },
    });
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，10 季連跑中止`);

    // ---- 休賽期前快照（到期明星）----
    const expiredIdsPre = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
    const expiringStars = league.players
      .filter((p) => p.overall >= 85 && p.teamId !== null)
      .filter((p) => {
        const c = findContract(league, p.id);
        return expiredIdsPre.has(p.id) || (c !== undefined && c.yearsRemaining <= 1);
      })
      .map((p) => ({ playerId: p.id, from: p.teamId as string }));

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

    // ---- 休賽期（選秀已補人，不再生成替補自由球員）----
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    syncTeamPhases(league);
    let offseasonTrades = 0;
    for (const back of [14, 7, 0]) {
      const date = addDays(league.season.currentDate, -back);
      const r = runAiTrades(league, date, tradeRng);
      offseasonTrades += r.executed.length;
      validationsFailed += r.validations.filter((v) => !v.ok).length;
    }
    const postTradeTrim = trimRostersToRegularLimit(league, { autoUserTeam: true });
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
    });
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：冠軍 ${s.champion}｜` +
      `選秀 ${draftYear}（${draftRow.classLabel} ${draftRow.classStrength}、狀元種子 #${draftRow.lottery.firstPickSeed} ${draftRow.lottery.firstPickTeamId}、球探誤差 ${draftRow.scoutError.meanAbsError}、AI 順位差 ${draftRow.aiPickSanity.meanPickDistance}、首輪第 1 年總額 $${(round1Year1Total / 1e6).toFixed(1)}M（平均每隊 $${(round1Year1Total / 30 / 1e6).toFixed(1)}M／帽 ${draftRow.rookieContracts.round1Year1AvgPerTeamPctOfCap}%））｜` +
      `超稅 ${overTaxTeams.length} 隊、低於最低薪資線 ${belowFloorTeams.length} 隊｜` +
      `休賽期成交 ${off.freeAgency.signed} 人、明星留人 ${starDetails.filter((d) => d.retained).length}/${starDetails.length}｜` +
      `交易 ${inSeasonTrades}＋${offseasonTrades} 筆、違規 ${validationsFailed} 項｜` +
      `讓渡認領 ${waiverClaims.length} 人｜逐日名單違規 ${violationDays} 天／${rosterViolations} 項｜` +
      `補發 ${off.shortfall.distributed.length} 隊（$${(off.shortfall.distributed.reduce((a, d) => a + d.total, 0) / 1e6).toFixed(1)}M）｜` +
      `違規 ${violations.length} 項｜存檔 ${saveMB} MB`,
    );
    if (violations.length > 0) {
      for (const v of violations) console.log(`  違規：${v}`);
    }
    if (postTradeTrim.waived.length > 0) {
      console.log(`  休賽期交易後補裁員 ${postTradeTrim.waived.length} 人`);
    }
  }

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
      shortfallDistributedTeams10Seasons: rows.reduce((a, r) => a + r.offseason.shortfallDistributed.length, 0),
      shortfallDistributedTotalUsd: rows.reduce((a, r) => a + r.offseason.shortfallDistributed.reduce((s, d) => s + d.total, 0), 0),
      shortfallPerSeason: rows.map((r) => ({
        season: r.season,
        teams: r.offseason.shortfallDistributed.length,
        totalUsd: r.offseason.shortfallDistributed.reduce((s, d) => s + d.total, 0),
      })),
      totalViolations,
      rosterDailyViolationDays10Seasons: rows.reduce((a, r) => a + r.rosterDaily.violationDays, 0),
      rosterDailyViolations10Seasons: rows.reduce((a, r) => a + r.rosterDaily.violations, 0),
      tradesInSeason10Seasons: rows.reduce((a, r) => a + r.trades.inSeason, 0),
      tradesOffseason10Seasons: rows.reduce((a, r) => a + r.trades.offseason, 0),
      tradesValidationsFailed10Seasons: rows.reduce((a, r) => a + r.trades.validationsFailed, 0),
      starRetention10Seasons: {
        expiring: rows.reduce((a, r) => a + r.offseason.starRetention.expiring, 0),
        retained: rows.reduce((a, r) => a + r.offseason.starRetention.retained, 0),
        rate: (() => {
          const exp = rows.reduce((a, r) => a + r.offseason.starRetention.expiring, 0);
          const ret = rows.reduce((a, r) => a + r.offseason.starRetention.retained, 0);
          return exp > 0 ? Math.round((ret / exp) * 1000) / 10 : null;
        })(),
      },
      waiverClaims10Seasons: rows.reduce((a, r) => a + r.waiverClaims, 0),
      // 選秀彙總
      draftBands10Seasons: BANDS.map((b) => {
        const list = allBands.filter((x) => x.band === b.label);
        return {
          band: b.label,
          n: list.reduce((a, x) => a + x.n, 0),
          trueOverallMean: mean1(list.map((x) => x.trueOverallMean)),
          potentialMean: mean1(list.map((x) => x.potentialMean)),
        };
      }),
      undrafted10Seasons: {
        n: rows.reduce((a, r) => a + r.draft.undrafted.n, 0),
        trueOverallMean: mean1(rows.map((r) => r.draft.undrafted.trueOverallMean)),
        potentialMean: mean1(rows.map((r) => r.draft.undrafted.potentialMean)),
      },
      scoutError10Seasons: {
        meanAbsError: mean1(rows.map((r) => r.draft.scoutError.meanAbsError)),
        byExposure: (['high', 'medium', 'low'] as const).map((ex) => ({
          exposure: ex,
          n: rows.reduce((a, r) => a + (r.draft.scoutError.byExposure.find((x) => x.exposure === ex)?.n ?? 0), 0),
          meanAbsError: mean1(rows.map((r) => r.draft.scoutError.byExposure.find((x) => x.exposure === ex)?.meanAbsError ?? 0)),
        })),
        overestimated: rows.reduce((a, r) => a + r.draft.scoutError.overestimated, 0),
        underestimated: rows.reduce((a, r) => a + r.draft.scoutError.underestimated, 0),
      },
      aiPickMeanDistance10Seasons: mean1(rows.map((r) => r.draft.aiPickSanity.meanPickDistance)),
      aiPickTop5MeanDistance10Seasons: mean1(rows.map((r) => r.draft.aiPickSanity.top5MeanDistance)),
      aiPickTop5MeanDistancePerSeason: rows.map((r) => ({ season: r.season, draftYear: r.draft.draftYear, top5MeanDistance: r.draft.aiPickSanity.top5MeanDistance })),
      aiPickWorstTeams10Seasons: (() => {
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
      lotteryFirstPickSeeds10Seasons: lotteryFirstPickSeeds,
      rookieContracts10Seasons: {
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
    },
  };
  writeFileSync('scripts/phase6-ten-season-results.json', JSON.stringify(out, null, 2));
  console.log(`\n完成：${rows.length} 季，總違規 ${totalViolations} 項，結果已寫入 scripts/phase6-ten-season-results.json`);
  console.log(`存檔拆解（最後一季）：${JSON.stringify(saveBreakdownMB)}`);
}

main();
