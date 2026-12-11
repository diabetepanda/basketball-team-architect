/**
 * 階段 8 校準：N 季連跑（職員／士氣／化學反應＋7d 穩定性複核）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase8-season-run.ts <季數> <輸出前綴>
 * 例：node scripts/phase8-season-run.ts 10 phase8-ten-season
 * → scripts/phase8-ten-season-results.json。
 * 鏈路與 7d 腳本相同（runFullSeason → runDraftPhase → runOffseasonAuto
 * → 休賽期 AI 交易 3 輪 → trim → 開季檢查），種子 1–N。
 * 收集（階段 8 專用）：職員等級分布、每隊職員薪資、每季換總教練隊數、
 * 每季要求交易球員數、士氣分布、化學反應分布；另複核 7d 指標（開局均值／
 * 85+／90+／超稅隊數／補發／存檔大小），確認階段 8 未破壞 7d 穩定性。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, canAdvanceToNextSeason, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import { teamPayroll, salaryCapForSeason, taxLineForSeason, minSalaryLineForSeason, checkRosterLimits } from '../src/lib/salary.ts';
import { teamPlayers, standardCountOf } from '../src/lib/personnelUtil.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { addDays } from '../src/lib/season.ts';
import { staffByRole, teamStaffPayroll } from '../src/lib/staff.ts';
import { chemistryOf, moraleOf } from '../src/lib/morale.ts';
import { BALANCE } from '../src/config.ts';
import type { League, Player, StaffGrade } from '../src/types.ts';

// 階段 8 修正回合 A/B：PHASE8B_DISABLE_EFFECTS=1 時關閉士氣／化學／戰術的
// 比賽影響（simEffectCap=0、教練執行=0、配合懲罰=0、風格不符=0、三分佔比
// 跟隨關閉、節奏回合與包夾係數=0），其餘機制（職員長期加成、士氣更新、
// 續約要價等）照常。BALANCE 物件 runtime 覆寫，模組讀同一物件欄位。
const EFFECTS_DISABLED = process.env.PHASE8B_DISABLE_EFFECTS === '1';
if (EFFECTS_DISABLED) {
  const b = BALANCE as unknown as {
    chemistry: Record<string, number>; tactics: Record<string, number>;
  };
  b.chemistry.simEffectCap = 0;
  b.tactics.coachExecutionPerScore = 0;
  b.tactics.coachExecutionMax = 0;
  b.tactics.fitPenaltyPerGap = 0;
  b.tactics.fitPenaltyMax = 0;
  b.tactics.styleMismatchPenalty = 0;
  b.tactics.threeShareTendencyScale = 0;
  b.tactics.threeShareMax = 0;
  b.tactics.pacePossessionPer10 = 0;
  b.tactics.doubleTeamTurnoverPer10 = 0;
  b.tactics.doubleTeamFoulPer10 = 0;
}

function mean1(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

interface SeasonRow {
  season: number; seed: number; champion: string; seconds: number;
  opening: { n: number; mean: number; n85Plus: number; n90Plus: number };
  overTaxTeams: number; belowFloorTeams: number; shortfallUsd: number;
  population: number; saveMB: number;
  staff: {
    gradeCounts: Record<StaffGrade, number>;
    payrollMeanM: number; payrollMinM: number; payrollMaxM: number; overCapTeams: number;
    coachChanges: number; changedTeams: string[];
  };
  morale: { mean: number; p25: number; p75: number; below50: number; atLeast80: number; demandsThisSeason: number; demandMeanOverall: number | null; withdrawalsThisSeason: number };
  chemistry: { mean: number; p25: number; p75: number; min: number; max: number };
  violations: string[];
}

function pctile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

function gradeCounts(league: League): Record<StaffGrade, number> {
  const out: Record<StaffGrade, number> = { F: 0, D: 0, C: 0, B: 0, A: 0, 'A+': 0 };
  for (const s of league.staff ?? []) {
    const g = (Object.values(s.skills)[0] ?? s.potential) as StaffGrade;
    out[g] = (out[g] ?? 0) + 1;
  }
  return out;
}

function main(): void {
  const seasons = Number(process.argv[2] ?? 10);
  const prefix = process.argv[3] ?? `phase8-${seasons}-season`;
  const runSeeds = Array.from({ length: seasons }, (_, i) => i + 1);
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名在隊球員（30 隊）；種子：1–${seasons}；連跑 ${seasons} 季（階段 8）`);

  const league = buildLeagueFromRoster(structuredClone(players), { seed: runSeeds[0], deadMoney: data.deadMoney });
  const rows: SeasonRow[] = [];
  let totalViolations = 0;

  for (const seed of runSeeds) {
    const t0 = performance.now();
    const seasonYear = league.currentSeason;
    const taxLine = taxLineForSeason(seasonYear);
    const minLine = minSalaryLineForSeason(seasonYear);

    // 開季快照：能力分布、薪資線、總教練名單、交易要求數
    const rosteredAtStart = league.players.filter((p) => p.teamId !== null && !p.retired);
    const rosteredOvrs = rosteredAtStart.map((p) => p.overall);
    const opening = {
      n: rosteredOvrs.length,
      mean: mean1(rosteredOvrs),
      n85Plus: rosteredOvrs.filter((o) => o >= 85).length,
      n90Plus: rosteredOvrs.filter((o) => o >= 90).length,
    };
    const payrolls = league.teams.map((team) => teamPayroll(team, teamPlayers(league, team.id), seasonYear).payroll);
    const overTaxTeams = payrolls.filter((p) => p > taxLine).length;
    const belowFloorTeams = payrolls.filter((p) => p < minLine).length;
    const coachBefore = new Map(league.teams.map((t) => [t.id, staffByRole(league, t.id, 'headCoach')?.id ?? null]));
    const demandsBefore = (league.tradeDemands ?? []).length;
    const withdrawalsBefore = league.history.filter((h) => h.title.includes('撤回要求交易')).length;

    // 打完整季
    const tradeRng = createRng(seed * 100 + 7);
    let validationsFailed = 0;
    const s: SeasonSummary = runFullSeason(league, createRng(seed), {
      onDay: (date) => {
        const d = runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        if (d.trades) validationsFailed += d.trades.validations.filter((v) => !v.ok).length;
      },
    });
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，連跑中止`);

    // 選秀（沿用 7d 鏈路）
    runDraftPhase(league, createRng(seed * 1000 + 77));

    // 休賽期
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    syncTeamPhases(league);
    for (const back of [14, 7, 0]) {
      const date = addDays(league.season.currentDate, -back);
      const r = runAiTrades(league, date, tradeRng);
      validationsFailed += r.validations.filter((v) => !v.ok).length;
    }
    trimRostersToRegularLimit(league, { autoUserTeam: true });

    // 違規檢查
    const violations: string[] = [];
    const gate = canAdvanceToNextSeason(league);
    if (!gate.ok) violations.push(...gate.issues);
    for (const team of league.teams) {
      const check = checkRosterLimits(standardCountOf(team), 'regular');
      for (const issue of check.issues) violations.push(`${team.id}：${issue}`);
    }
    totalViolations += violations.length;

    // 階段 8 量測（休賽期後、下一季開季狀態）
    const staffPayrolls = league.teams.map((t) => teamStaffPayroll(league, t.id));
    const changedTeams = league.teams
      .filter((t) => (staffByRole(league, t.id, 'headCoach')?.id ?? null) !== coachBefore.get(t.id))
      .map((t) => t.id);
    const morales = league.players.filter((p) => p.teamId).map((p) => moraleOf(league, p.id).morale);
    const chems = league.teams.map((t) => chemistryOf(league, t.id).score);
    const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    const shortfallTotal = off.shortfall.distributed.reduce((a, d) => a + d.total, 0);

    rows.push({
      season: s.season, seed, champion: s.champion, seconds,
      opening, overTaxTeams, belowFloorTeams, shortfallUsd: shortfallTotal,
      population: league.players.filter((p) => !p.retired).length, saveMB,
      staff: {
        gradeCounts: gradeCounts(league),
        payrollMeanM: Math.round((staffPayrolls.reduce((a, b) => a + b, 0) / staffPayrolls.length / 1e6) * 100) / 100,
        payrollMinM: Math.round((Math.min(...staffPayrolls) / 1e6) * 100) / 100,
        payrollMaxM: Math.round((Math.max(...staffPayrolls) / 1e6) * 100) / 100,
        overCapTeams: staffPayrolls.filter((p) => p > BALANCE.staff.teamSalaryCap).length,
        coachChanges: changedTeams.length, changedTeams,
      },
      morale: {
        mean: mean1(morales),
        p25: pctile(morales, 0.25), p75: pctile(morales, 0.75),
        below50: morales.filter((m) => m < 50).length,
        atLeast80: morales.filter((m) => m >= 80).length,
        demandsThisSeason: (league.tradeDemands ?? []).length - demandsBefore,
        demandMeanOverall: (() => {
          const news = (league.tradeDemands ?? []).slice(demandsBefore);
          if (news.length === 0) return null;
          const ovrs = news.map((d) => league.players.find((p) => p.id === d.playerId)?.overall ?? 0);
          return mean1(ovrs);
        })(),
        withdrawalsThisSeason: league.history.filter((h) => h.title.includes('撤回要求交易')).length - withdrawalsBefore,
      },
      chemistry: { mean: mean1(chems), p25: pctile(chems, 0.25), p75: pctile(chems, 0.75), min: Math.min(...chems), max: Math.max(...chems) },
      violations,
    });
    const r = rows[rows.length - 1]!;
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：冠軍 ${s.champion}｜均值 ${opening.mean}、85+ ${opening.n85Plus}、90+ ${opening.n90Plus}｜` +
      `超稅 ${overTaxTeams} 隊、補發 $${(shortfallTotal / 1e6).toFixed(1)}M｜` +
      `職員 ${JSON.stringify(r.staff.gradeCounts)}｜職員薪資均 $${r.staff.payrollMeanM}M（${r.staff.payrollMinM}–${r.staff.payrollMaxM}M，超上限 ${r.staff.overCapTeams} 隊）｜` +
      `換帥 ${r.staff.coachChanges} 隊（${changedTeams.join(',') || '無'}）｜要求交易 ${r.morale.demandsThisSeason} 人｜` +
      `士氣均 ${r.morale.mean}（<50：${r.morale.below50} 人、≥80：${r.morale.atLeast80} 人）｜化學均 ${r.chemistry.mean}（${r.chemistry.min}–${r.chemistry.max}）｜` +
      `人口 ${r.population}｜違規 ${validationsFailed} 項／${violations.length} 項｜存檔 ${saveMB} MB`,
    );
    if (violations.length > 0) for (const v of violations) console.log(`  違規：${v}`);
  }

  const finalRostered = league.players.filter((p) => p.teamId !== null && !p.retired);
  const finalOvrs = finalRostered.map((p) => p.overall);
  const finalDist = {
    season: league.currentSeason, n: finalOvrs.length, mean: mean1(finalOvrs),
    n85Plus: finalOvrs.filter((o) => o >= 85).length, n90Plus: finalOvrs.filter((o) => o >= 90).length,
  };
  const finalSaveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
  const meanOpen = mean1(rows.map((r) => r.opening.mean));
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    effectsDisabled: EFFECTS_DISABLED,
    seasons,
    seeds: runSeeds,
    openingMean2026: rows[0]?.opening.mean ?? 0,
    finalDistribution: finalDist,
    finalSaveMB,
    rows,
    aggregate: {
      meanOvrPerSeason: rows.map((r) => r.opening.mean),
      n85PlusPerSeason: rows.map((r) => r.opening.n85Plus),
      n90PlusPerSeason: rows.map((r) => r.opening.n90Plus),
      overTaxPerSeason: rows.map((r) => r.overTaxTeams),
      avgOverTaxTeams: Math.round((rows.reduce((a, r) => a + r.overTaxTeams, 0) / rows.length) * 10) / 10,
      shortfallTotalUsd: rows.reduce((a, r) => a + r.shortfallUsd, 0),
      saveMBPerSeason: rows.map((r) => ({ season: r.season, saveMB: r.saveMB })),
      populationPerSeason: rows.map((r) => ({ season: r.season, population: r.population })),
      gradeCountsPerSeason: rows.map((r) => ({ season: r.season, ...r.staff.gradeCounts })),
      coachChangesPerSeason: rows.map((r) => ({ season: r.season, changes: r.staff.coachChanges, teams: r.staff.changedTeams })),
      totalCoachChanges: rows.reduce((a, r) => a + r.staff.coachChanges, 0),
      demandsPerSeason: rows.map((r) => ({ season: r.season, demands: r.morale.demandsThisSeason, demandMeanOverall: r.morale.demandMeanOverall, withdrawals: r.morale.withdrawalsThisSeason })),
      totalDemands: rows.reduce((a, r) => a + r.morale.demandsThisSeason, 0),
      moraleMeanPerSeason: rows.map((r) => ({ season: r.season, mean: r.morale.mean, p25: r.morale.p25, p75: r.morale.p75, below50: r.morale.below50, atLeast80: r.morale.atLeast80 })),
      chemistryMeanPerSeason: rows.map((r) => ({ season: r.season, mean: r.chemistry.mean, p25: r.chemistry.p25, p75: r.chemistry.p75, min: r.chemistry.min, max: r.chemistry.max })),
      staffPayrollPerSeason: rows.map((r) => ({ season: r.season, meanM: r.staff.payrollMeanM, minM: r.staff.payrollMinM, maxM: r.staff.payrollMaxM, overCap: r.staff.overCapTeams })),
      totalViolations,
    },
    targets: {
      meanOvrWithin1OfOpening: rows.every((r) => Math.abs(r.opening.mean - (rows[0]?.opening.mean ?? 0)) <= 1),
      meanOvrMin: Math.min(...rows.map((r) => r.opening.mean)),
      meanOvrMax: Math.max(...rows.map((r) => r.opening.mean)),
      meanOvrOverall: meanOpen,
      n85PlusMin: Math.min(...rows.map((r) => r.opening.n85Plus)),
      n85PlusMax: Math.max(...rows.map((r) => r.opening.n85Plus)),
      n90PlusMin: Math.min(...rows.map((r) => r.opening.n90Plus)),
      overTaxAvg: Math.round((rows.reduce((a, r) => a + r.overTaxTeams, 0) / rows.length) * 10) / 10,
      shortfallTotalUsd: rows.reduce((a, r) => a + r.shortfallUsd, 0),
      staffOverCapTeamsTotal: rows.reduce((a, r) => a + r.staff.overCapTeams, 0),
    },
  };
  writeFileSync(`scripts/${prefix}-results.json`, JSON.stringify(out, null, 2));
  console.log(`\n完成：${rows.length} 季，總違規 ${totalViolations} 項，結果已寫入 scripts/${prefix}-results.json`);
  console.log(`目標（7d 複核）：均值 ${out.targets.meanOvrMin}–${out.targets.meanOvrMax}（開局 ${rows[0]?.opening.mean}，±1 內 ${out.targets.meanOvrWithin1OfOpening}）｜85+ ${out.targets.n85PlusMin}–${out.targets.n85PlusMax}｜90+ 最低 ${out.targets.n90PlusMin}｜超稅均 ${out.targets.overTaxAvg} 隊｜補發 $${(out.targets.shortfallTotalUsd / 1e6).toFixed(1)}M｜職員超上限 ${out.targets.staffOverCapTeamsTotal} 隊季｜換帥共 ${out.aggregate.totalCoachChanges} 人次｜要求交易共 ${out.aggregate.totalDemands} 人次`);
}

main();
