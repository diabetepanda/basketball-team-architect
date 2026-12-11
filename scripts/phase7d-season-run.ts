/**
 * 階段 7 第三輪修正（7d）驗收：N 季連跑（長期衰退＋經濟＋人口）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7d-season-run.ts <季數> <輸出前綴>
 * 例：node scripts/phase7d-season-run.ts 20 phase7d-twenty-season
 * → scripts/phase7d-twenty-season-results.json。
 * 鏈路與階段 6／7c 相同（runFullSeason → runDraftPhase → runOffseasonAuto
 * → 休賽期 AI 交易 3 輪 → trim → 開季檢查），種子 1–N。
 * 收集（7d 目標專用）：逐季開局能力分布（均值／中位數／85+／90+）、
 * 超稅隊數、補最低薪資線隊數與金額、人口、存檔大小、選秀班天花板、
 * 每屆選秀 5 年後 85+／90+、bust／steal、落選 5 年後 ≥75。
 * 與 7c 腳本的差異：checkRosterLimits 為 7d 兩參數簽名（無雙向）、
 * 人口快照無雙向欄位；其餘管線不動。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, canAdvanceToNextSeason, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import { teamPayroll, salaryCapForSeason, taxLineForSeason, minSalaryLineForSeason, checkRosterLimits } from '../src/lib/salary.ts';
import { findPlayer, teamPlayers, standardCountOf } from '../src/lib/personnelUtil.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { trueOverallOf } from '../src/lib/draftProspects.ts';
import { addDays } from '../src/lib/season.ts';
import { OFFSEASON_PHASES } from '../src/lib/trade.ts';
import type { League, Player } from '../src/types.ts';

function mean1(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}
function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : Math.round(((s[m - 1]! + s[m]!) / 2) * 10) / 10;
}
function pct(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
}

interface SeasonRow {
  season: number; seed: number; champion: string; seconds: number;
  opening: { n: number; mean: number; median: number; p25: number; p75: number; n85Plus: number; n90Plus: number };
  overTaxTeams: string[];
  belowFloorTeams: string[];
  shortfall: { teams: number; totalUsd: number; stillBelow: Array<{ teamId: string; payroll: number; floor: number }> };
  population: { total: number; rostered: number; freeAgents: number; gLeague: number; newEntrants: number };
  retirements: number;
  saveMB: number;
  draft: {
    draftYear: number; classStrength: number; classLabel: string;
    ceilingByBand: Record<string, number>; undrafted: { n: number; ceilingMean: number };
  };
  violations: string[];
}
interface RookieTrack { draftYear: number; pick: number | null; playerId: string; name: string; overallAtDraft: number; ceiling: number; }
interface RookieFiveYearRow extends RookieTrack { overall5y: number; retiredBy5y: boolean; bust: boolean; steal: boolean; }

function main(): void {
  const seasons = Number(process.argv[2] ?? 20);
  const prefix = process.argv[3] ?? `phase7d-${seasons}-season`;
  const runSeeds = Array.from({ length: seasons }, (_, i) => i + 1);
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名在隊球員（30 隊）；種子：1–${seasons}；連跑 ${seasons} 季`);

  const league = buildLeagueFromRoster(structuredClone(players), { seed: runSeeds[0], deadMoney: data.deadMoney });
  const rows: SeasonRow[] = [];
  const rookieTracks: RookieTrack[] = [];
  const rookieFiveYear: RookieFiveYearRow[] = [];
  let totalViolations = 0;

  const measureFiveYear = (seasonYear: number): void => {
    for (const track of rookieTracks.filter((t) => t.draftYear + 5 === seasonYear)) {
      const player = findPlayer(league, track.playerId);
      if (!player) continue;
      const overall5y = player.overall;
      const bust = (track.pick ?? 99) <= 5 && overall5y < 75;
      const steal = (((track.pick ?? 99) >= 15 && overall5y >= 78) || (track.pick === null && overall5y >= 75));
      rookieFiveYear.push({ ...track, overall5y, retiredBy5y: !!player.retired, bust, steal });
    }
  };

  for (const seed of runSeeds) {
    const t0 = performance.now();
    const seasonYear = league.currentSeason;
    const cap = salaryCapForSeason(seasonYear);
    const taxLine = taxLineForSeason(seasonYear);
    const minLine = minSalaryLineForSeason(seasonYear);

    // 開季快照（薪資／能力／人口）
    const payrolls = league.teams.map((team) => {
      const info = teamPayroll(team, teamPlayers(league, team.id), seasonYear);
      return { teamId: team.id, payroll: info.payroll };
    });
    const overTaxTeams = payrolls.filter((p) => p.payroll > taxLine).map((p) => p.teamId);
    const belowFloorTeams = payrolls.filter((p) => p.payroll < minLine).map((p) => p.teamId);
    const rosteredAtStart = league.players.filter((p) => p.teamId !== null && !p.retired);
    const rosteredOvrs = rosteredAtStart.map((p) => p.overall);
    const opening = {
      n: rosteredOvrs.length,
      mean: mean1(rosteredOvrs),
      median: medianOf(rosteredOvrs),
      p25: pct(rosteredOvrs, 0.25),
      p75: pct(rosteredOvrs, 0.75),
      n85Plus: rosteredOvrs.filter((o) => o >= 85).length,
      n90Plus: rosteredOvrs.filter((o) => o >= 90).length,
    };
    const aliveAtStart = league.players.filter((p) => !p.retired);
    const population = {
      total: aliveAtStart.length,
      rostered: aliveAtStart.filter((p) => p.teamId !== null).length,
      freeAgents: aliveAtStart.filter((p) => p.teamId === null && p.pool === 'freeAgent').length,
      gLeague: aliveAtStart.filter((p) => p.teamId === null && p.pool === 'gLeague').length,
      newEntrants: aliveAtStart.filter((p) => p.draftYear === seasonYear).length,
    };

    // 新秀 5 年後量測（選秀年＋5 的開季）
    measureFiveYear(seasonYear);

    // 打完整季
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
        const check = checkRosterLimits(standardCountOf(team), phase);
        if (!check.ok) { rosterViolations += check.issues.length; dayBad = true; }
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
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，連跑中止`);

    // 選秀
    const preDraftIds = new Set(league.players.map((p) => p.id));
    const draftOut = runDraftPhase(league, createRng(seed * 1000 + 77));
    const draftYear = draftOut.result.year;
    const allProspects = [...draftOut.draftedProspects, ...draftOut.undraftedProspects];
    const pickOf = new Map(draftOut.result.results.map((r) => [r.prospectId, r.pick]));
    const ceilingByBand: Record<string, number> = {};
    for (const [label, test] of [
      ['1-5', (pick: number) => pick >= 1 && pick <= 5],
      ['6-14', (pick: number) => pick >= 6 && pick <= 14],
      ['15-30', (pick: number) => pick >= 15 && pick <= 30],
      ['round2', (pick: number) => pick >= 31 && pick <= 60],
    ] as const) {
      const list = draftOut.draftedProspects.filter((p) => test(pickOf.get(p.id) ?? 99));
      ceilingByBand[label] = mean1(list.map((p) => p.truePotentialCeiling));
    }
    const undraftedCeilings = draftOut.undraftedProspects.map((p) => p.truePotentialCeiling);
    const draftRow: SeasonRow['draft'] = {
      draftYear,
      classStrength: league.draftClassMeta?.classStrength ?? 0,
      classLabel: league.draftClassMeta?.label ?? '',
      ceilingByBand,
      undrafted: { n: draftOut.undraftedProspects.length, ceilingMean: mean1(undraftedCeilings) },
    };
    // 新秀追蹤註冊（依姓名＋選秀年連結球員）
    for (const r of draftOut.result.results) {
      const prospect = allProspects.find((p) => p.id === r.prospectId);
      if (!prospect) continue;
      const player = league.players.find((p) => p.name === prospect.name && p.draftYear === draftYear);
      if (!player) continue;
      rookieTracks.push({ draftYear, pick: r.pick, playerId: player.id, name: prospect.name, overallAtDraft: trueOverallOf(prospect), ceiling: prospect.truePotentialCeiling });
    }
    for (const prospect of draftOut.undraftedProspects) {
      const player = league.players.find((p) => p.name === prospect.name && p.draftYear === draftYear);
      if (!player) continue;
      rookieTracks.push({ draftYear, pick: null, playerId: player.id, name: prospect.name, overallAtDraft: trueOverallOf(prospect), ceiling: prospect.truePotentialCeiling });
    }

    // 休賽期前快照（退休量測用）
    const preOff = new Map<string, { retired: boolean }>();
    for (const p of league.players) preOff.set(p.id, { retired: !!p.retired });
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    const retiredNow = league.players.filter((p) => p.retired && !preOff.get(p.id)?.retired).length;
    syncTeamPhases(league);
    let offseasonTrades = 0;
    for (const back of [14, 7, 0]) {
      const date = addDays(league.season.currentDate, -back);
      const r = runAiTrades(league, date, tradeRng);
      offseasonTrades += r.executed.length;
      validationsFailed += r.validations.filter((v) => !v.ok).length;
    }
    const postTradeTrim = trimRostersToRegularLimit(league, { autoUserTeam: true });

    // 違規檢查
    const violations: string[] = [];
    const gate = canAdvanceToNextSeason(league);
    if (!gate.ok) violations.push(...gate.issues);
    for (const team of league.teams) {
      const check = checkRosterLimits(standardCountOf(team), 'regular');
      for (const issue of check.issues) violations.push(`${team.id}：${issue}`);
    }
    for (const c of league.contracts) {
      if (c.yearsRemaining > 5) violations.push(`${c.playerId}：合約 ${c.yearsRemaining} 年超過 5 年上限`);
    }
    totalViolations += violations.length;
    const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    const shortfallTotal = off.shortfall.distributed.reduce((a, d) => a + d.total, 0);

    rows.push({
      season: s.season, seed, champion: s.champion, seconds,
      opening, overTaxTeams, belowFloorTeams,
      shortfall: { teams: off.shortfall.distributed.length, totalUsd: shortfallTotal, stillBelow: off.shortfall.stillBelow },
      population, retirements: retiredNow, saveMB, draft: draftRow, violations,
    });
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：冠軍 ${s.champion}｜均值 ${opening.mean}、85+ ${opening.n85Plus}、90+ ${opening.n90Plus}｜` +
      `超稅 ${overTaxTeams.length} 隊、低於底線 ${belowFloorTeams.length} 隊｜補發 ${off.shortfall.distributed.length} 隊（$${(shortfallTotal / 1e6).toFixed(1)}M）｜` +
      `人口 ${population.total}（有約 ${population.rostered}／自由 ${population.freeAgents}／G ${population.gLeague}）｜` +
      `選秀 ${draftYear}（${draftRow.classLabel} ${draftRow.classStrength}）｜交易 ${inSeasonTrades}＋${offseasonTrades} 筆、違規 ${validationsFailed} 項｜` +
      `逐日名單違規 ${violationDays} 天／${rosterViolations} 項｜退休 ${retiredNow} 人｜違規 ${violations.length} 項｜存檔 ${saveMB} MB`,
    );
    if (violations.length > 0) for (const v of violations) console.log(`  違規：${v}`);
    if (postTradeTrim.waived.length > 0) console.log(`  休賽期交易後補裁員 ${postTradeTrim.waived.length} 人`);
    void preDraftIds;
  }

  // 最終快照（跑完後的開季狀態）＋最後一屆 5 年後量測
  const finalSeasonYear = league.currentSeason;
  measureFiveYear(finalSeasonYear);
  const finalRostered = league.players.filter((p) => p.teamId !== null && !p.retired);
  const finalOvrs = finalRostered.map((p) => p.overall);
  const finalDist = {
    season: finalSeasonYear, n: finalOvrs.length, mean: mean1(finalOvrs), median: medianOf(finalOvrs),
    p25: pct(finalOvrs, 0.25), p75: pct(finalOvrs, 0.75),
    n85Plus: finalOvrs.filter((o) => o >= 85).length, n90Plus: finalOvrs.filter((o) => o >= 90).length,
  };
  const finalSaveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;

  // 彙總
  const perClass5y = new Map<number, { n85: number; n90: number; n: number }>();
  for (const r of rookieFiveYear) {
    const row = perClass5y.get(r.draftYear) ?? { n85: 0, n90: 0, n: 0 };
    row.n += 1;
    if (r.overall5y >= 85) row.n85 += 1;
    if (r.overall5y >= 90) row.n90 += 1;
    perClass5y.set(r.draftYear, row);
  }
  const top5 = rookieFiveYear.filter((r) => (r.pick ?? 99) <= 5);
  const late15 = rookieFiveYear.filter((r) => (r.pick ?? 99) >= 15);
  const undrafted5y = rookieFiveYear.filter((r) => r.pick === null);
  const meanOpen = mean1(rows.map((r) => r.opening.mean));
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    seasons,
    seeds: runSeeds,
    openingMean2026: rows[0]?.opening.mean ?? 0,
    finalDistribution: finalDist,
    finalSaveMB,
    rows,
    rookieFiveYear,
    aggregate: {
      meanOvrPerSeason: rows.map((r) => r.opening.mean),
      n85PlusPerSeason: rows.map((r) => r.opening.n85Plus),
      n90PlusPerSeason: rows.map((r) => r.opening.n90Plus),
      overTaxPerSeason: rows.map((r) => r.overTaxTeams.length),
      avgOverTaxTeams: Math.round((rows.reduce((a, r) => a + r.overTaxTeams.length, 0) / rows.length) * 10) / 10,
      shortfallTeamsTotal: rows.reduce((a, r) => a + r.shortfall.teams, 0),
      shortfallTotalUsd: rows.reduce((a, r) => a + r.shortfall.totalUsd, 0),
      shortfallPerSeason: rows.map((r) => ({ season: r.season, teams: r.shortfall.teams, totalUsd: r.shortfall.totalUsd })),
      saveMBPerSeason: rows.map((r) => ({ season: r.season, saveMB: r.saveMB })),
      populationPerSeason: rows.map((r) => ({ season: r.season, ...r.population })),
      perClass5y: [...perClass5y.entries()].map(([draftYear, v]) => ({ draftYear, ...v })),
      perClass5yAvg85: Math.round(([...perClass5y.values()].reduce((a, v) => a + v.n85, 0) / Math.max(1, perClass5y.size)) * 100) / 100,
      perClass5yAvg90: Math.round(([...perClass5y.values()].reduce((a, v) => a + v.n90, 0) / Math.max(1, perClass5y.size)) * 100) / 100,
      bustTop5: { n: top5.length, bust: top5.filter((r) => r.bust).length, rate: top5.length ? Math.round((top5.filter((r) => r.bust).length / top5.length) * 1000) / 10 : 0 },
      steal15Plus: { n: late15.length, steal: late15.filter((r) => r.steal).length, rate: late15.length ? Math.round((late15.filter((r) => r.steal).length / late15.length) * 1000) / 10 : 0 },
      undrafted5y: { n: undrafted5y.length, reached75Plus: undrafted5y.filter((r) => r.overall5y >= 75).length, rate: undrafted5y.length ? Math.round((undrafted5y.filter((r) => r.overall5y >= 75).length / undrafted5y.length) * 1000) / 10 : 0 },
      totalViolations,
    },
    targets: {
      meanOvrWithin1OfOpening: rows.every((r) => Math.abs(r.opening.mean - (rows[0]?.opening.mean ?? 0)) <= 1),
      meanOvrMin: Math.min(...rows.map((r) => r.opening.mean)),
      meanOvrMax: Math.max(...rows.map((r) => r.opening.mean)),
      meanOvrOverall: meanOpen,
      n85PlusAllWithin40_65: rows.every((r) => r.opening.n85Plus >= 40 && r.opening.n85Plus <= 65),
      n85PlusMin: Math.min(...rows.map((r) => r.opening.n85Plus)),
      n85PlusMax: Math.max(...rows.map((r) => r.opening.n85Plus)),
      n90PlusAllAtLeast10: rows.every((r) => r.opening.n90Plus >= 10),
      n90PlusMin: Math.min(...rows.map((r) => r.opening.n90Plus)),
      overTaxAvg4_8: (() => { const a = rows.reduce((x, r) => x + r.overTaxTeams.length, 0) / rows.length; return a >= 4 && a <= 8; })(),
      overTaxAvg: Math.round((rows.reduce((x, r) => x + r.overTaxTeams.length, 0) / rows.length) * 10) / 10,
      shortfallTotalUnder500M: rows.reduce((a, r) => a + r.shortfall.totalUsd, 0) < 500_000_000,
      shortfallTotalUsd: rows.reduce((a, r) => a + r.shortfall.totalUsd, 0),
      bustWithin15_30: (() => { const rate = top5.length ? (top5.filter((r) => r.bust).length / top5.length) * 100 : 0; return rate >= 15 && rate <= 30; })(),
      bustRate: top5.length ? Math.round((top5.filter((r) => r.bust).length / top5.length) * 1000) / 10 : 0,
    },
  };
  writeFileSync(`scripts/${prefix}-results.json`, JSON.stringify(out, null, 2));
  console.log(`\n完成：${rows.length} 季，總違規 ${totalViolations} 項，結果已寫入 scripts/${prefix}-results.json`);
  console.log(`目標：均值 ${out.targets.meanOvrMin}–${out.targets.meanOvrMax}（開局 ${rows[0]?.opening.mean}，±1 內 ${out.targets.meanOvrWithin1OfOpening}）｜85+ ${out.targets.n85PlusMin}–${out.targets.n85PlusMax}（40–65 ${out.targets.n85PlusAllWithin40_65}）｜90+ 最低 ${out.targets.n90PlusMin}（≥10 ${out.targets.n90PlusAllAtLeast10}）｜超稅均 ${out.targets.overTaxAvg} 隊（4–8 ${out.targets.overTaxAvg4_8}）｜補發 $${(out.targets.shortfallTotalUsd / 1e6).toFixed(1)}M（<500M ${out.targets.shortfallTotalUnder500M}）｜bust ${out.targets.bustRate}%（15–30 ${out.targets.bustWithin15_30}）`);
}

main();
