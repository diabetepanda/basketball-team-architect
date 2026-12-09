/**
 * 階段 7：奢侈稅成因探針（3 季，種子 1–3，與 phase6-ten-season-run 同鏈）。
 * 量測：每季開季前超稅隊數／薪資中位數；每個休賽期新簽合約的首年／要價比
 * （分 Bird 續約 vs 市場簽約、OVERALL 分層），以及超稅隊的 Bird 續約金額。
 * 跑法：node scripts/phase7-tax-probe.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { runOffseasonAuto } from '../src/lib/offseason.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { teamPayroll, salaryCapForSeason, taxLineForSeason, minSalaryLineForSeason } from '../src/lib/salary.ts';
import { expectedSalary } from '../src/lib/freeAgency.ts';
import { findContract, findPlayer, teamPlayers } from '../src/lib/personnelUtil.ts';
import { addDays } from '../src/lib/season.ts';
import type { League, Player } from '../src/types.ts';

const M = 1e6;
function med(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function main(): void {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
  const out: unknown[] = [];
  for (const seed of [1, 2, 3]) {
    const seasonYear = league.currentSeason;
    const tax = taxLineForSeason(seasonYear);
    const startPayrolls = league.teams.map((t) => ({
      teamId: t.id, payroll: teamPayroll(t, teamPlayers(league, t.id), seasonYear).payroll,
    }));
    const overStart = startPayrolls.filter((p) => p.payroll > tax).map((p) => p.teamId);
    const medianStart = med(startPayrolls.map((p) => p.payroll));
    const tradeRng = createRng(seed * 100 + 7);
    runFullSeason(league, createRng(seed), {
      onDay: (date) => { runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true }); },
    });
    runDraftPhase(league, createRng(seed * 1000 + 77));
    // 休賽期前快照：各隊薪資＋是否超稅（休賽期開始時的稅線＝新賽季稅線）
    const offYear = league.currentSeason;
    const offTax = taxLineForSeason(offYear);
    const prePay = new Map(league.teams.map((t) => [t.id, teamPayroll(t, teamPlayers(league, t.id), offYear).payroll]));
    const preOver = new Set([...prePay.entries()].filter(([, p]) => p > offTax).map(([id]) => id));
    const beforeIds = new Set((league.contracts ?? []).map((c) => c.id));
    const beforeTeamOf = new Map<string, string>();
    for (const p of league.players) if (p.teamId) beforeTeamOf.set(p.id, p.teamId);
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    syncTeamPhases(league);
    let offTrades = 0;
    for (const back of [14, 7, 0]) {
      const r = runAiTrades(league, addDays(league.season.currentDate, -back), tradeRng);
      offTrades += r.executed.length;
    }
    trimRostersToRegularLimit(league, { autoUserTeam: true });
    // 新合約分析
    const news = (league.contracts ?? []).filter((c) => !beforeIds.has(c.id));
    const rows = news.map((c) => {
      const p = findPlayer(league, c.playerId)!;
      const asking = expectedSalary(p, offYear);
      const first = c.salaryByYear[0] ?? 0;
      return {
        player: p.name, team: c.teamId, overall: p.overall, age: p.age,
        exception: c.signingException, years: c.yearsRemaining,
        firstM: Math.round(first / M * 10) / 10, askingM: Math.round(asking / M * 10) / 10,
        ratio: Math.round(first / Math.max(1, asking) * 100) / 100,
        wasSameTeam: beforeTeamOf.get(p.id) === c.teamId,
        teamWasOverTax: preOver.has(c.teamId),
      };
    });
    const bird = rows.filter((r) => r.exception === 'bird' || r.exception === 'earlyBird' || r.exception === 'nonBird');
    const market = rows.filter((r) => !bird.includes(r));
    const ratioGt = (arr: typeof rows, t: number) => arr.filter((r) => r.ratio > t);
    const postPayrolls = league.teams.map((t) => ({
      teamId: t.id, payroll: teamPayroll(t, teamPlayers(league, t.id), offYear).payroll,
    }));
    const overPost = postPayrolls.filter((p) => p.payroll > offTax).map((p) => p.teamId);
    const rec = {
      season: seasonYear, offseasonYear: offYear,
      startOverTax: overStart.length, startOverTaxTeams: overStart,
      medianStartM: Math.round(medianStart / M * 10) / 10,
      preOffseasonOverTax: [...preOver],
      postOffseasonOverTax: overPost.length, postOffseasonOverTaxTeams: overPost,
      medianPostM: Math.round(med(postPayrolls.map((p) => p.payroll)) / M * 10) / 10,
      shortfallTeams: off.shortfall.distributed.length,
      shortfallTotalM: Math.round(off.shortfall.distributed.reduce((s, d) => s + d.total, 0) / M * 10) / 10,
      newContracts: rows.length,
      birdRenewals: {
        n: bird.length,
        ratioGt13: ratioGt(bird, 1.3).length, ratioGt15: ratioGt(bird, 1.5).length,
        overTaxTeamN: bird.filter((r) => r.teamWasOverTax).length,
        overTaxTeamOv78to84: bird.filter((r) => r.teamWasOverTax && r.overall >= 78 && r.overall < 85),
        overTaxTeamFirstYearTotalM: Math.round(bird.filter((r) => r.teamWasOverTax).reduce((s, r) => s + r.firstM, 0) * 10) / 10,
      },
      marketSignings: {
        n: market.length,
        ratioGt13: ratioGt(market, 1.3).length, ratioGt15: ratioGt(market, 1.5).length, ratioGt2: ratioGt(market, 2).length,
        excessOverAskingM: Math.round(market.reduce((s, r) => s + Math.max(0, r.firstM - r.askingM), 0) * 10) / 10,
        topPremiums: [...market].sort((a, b) => b.ratio - a.ratio).slice(0, 10),
      },
      allTopPremiums: [...rows].sort((a, b) => b.ratio - a.ratio).slice(0, 10),
      offseasonTrades: offTrades,
    };
    out.push(rec);
    console.log(JSON.stringify(rec, null, 1));
  }
  writeFileSync('scripts/phase7-tax-probe-results.json', JSON.stringify(out, null, 2));
  console.log('寫入 scripts/phase7-tax-probe-results.json');
}
main();
