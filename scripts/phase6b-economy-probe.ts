/**
 * 階段 6 修正回合：最低薪資線缺口成因探針。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase6b-economy-probe.ts
 * 連跑 6 季（種子 1–6，同一條聯盟），每季休賽期結束後記錄：
 * - 每隊薪資（不含補發 top-up）、佔薪資帽比、與最低薪資線差距；
 * - 薪資 ≥$8M 離隊球員的去向（交易／自由市場簽走／無人簽）；
 * - 自由市場成交數、平均首年年薪佔薪資帽比、季末未簽自由球員（OVR≥70／≥60）；
 * - 最低薪資 5 隊的名單結構（≥$10M 人數、最高 OVR、前 3 高薪）。
 * 並把第 6 季結束後的聯盟寫入 scripts/phase6b-probe-league.json 供存檔量測用。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import {
  teamPayroll, salaryCapForSeason, minSalaryLineForSeason,
} from '../src/lib/salary.ts';
import {
  findContract, findPlayer, teamPlayers, contractCurrentSalary, standardCountOf,
} from '../src/lib/personnelUtil.ts';
import { listWaiverClaims } from '../src/lib/waivers.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { addDays } from '../src/lib/season.ts';
import type { League, Player } from '../src/types.ts';

const M = 1_000_000;

function salaryOf(league: League, p: Player): number {
  const c = findContract(league, p.id);
  return c ? contractCurrentSalary(c) : 0;
}

/** 不含補發 top-up 的真實薪資（合約＋死錢）。 */
function payrollExShortfall(league: League, teamId: string, seasonYear: number): number {
  const team = league.teams.find((t) => t.id === teamId)!;
  const players = teamPlayers(league, teamId);
  const salaries = players.reduce((s, p) => s + salaryOf(league, p), 0);
  const dead = (team.deadMoney ?? []).reduce((s, d) => s + (d.amount ?? 0), 0);
  void seasonYear;
  return salaries + dead;
}

function main(): void {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
  const out: unknown[] = [];

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const seasonYear = league.currentSeason;
    const cap = salaryCapForSeason(seasonYear);
    const floor = minSalaryLineForSeason(seasonYear);
    // 開季快照：每隊高薪球員
    const startTop = new Map<string, Array<{ id: string; sal: number; ovr: number }>>();
    for (const team of league.teams) {
      startTop.set(team.id, teamPlayers(league, team.id)
        .map((p) => ({ id: p.id, sal: salaryOf(league, p), ovr: p.overall }))
        .filter((x) => x.sal >= 8 * M)
        .sort((a, b) => b.sal - a.sal));
    }
    const txBefore = league.transactions.length;
    const tradeRng = createRng(seed * 100 + 7);
    runFullSeason(league, createRng(seed), {
      onDay: (date) => { runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true }); },
    });
    const draftOut = runDraftPhase(league, createRng(seed * 1000 + 77));
    void draftOut;
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    syncTeamPhases(league);
    for (const back of [14, 7, 0]) {
      runAiTrades(league, addDays(league.season.currentDate, -back), createRng(seed * 100 + 7));
    }
    trimRostersToRegularLimit(league, { autoUserTeam: true });

    // 休賽期結束後：每隊薪資結構（不含補發）
    const rows = league.teams.map((team) => {
      const roster = teamPlayers(league, team.id);
      const pay = payrollExShortfall(league, team.id, league.currentSeason);
      const big = roster.filter((p) => salaryOf(league, p) >= 10 * M).length;
      const top3 = roster.map((p) => ({ name: p.nameZh ?? p.name, sal: Math.round(salaryOf(league, p) / M * 10) / 10, ovr: p.overall }))
        .sort((a, b) => b.sal - a.sal).slice(0, 3);
      return {
        teamId: team.id, n: standardCountOf(team), payrollM: Math.round(pay / M * 10) / 10,
        pctCap: Math.round((pay / cap) * 1000) / 10, gapM: Math.round((floor - pay) / M * 10) / 10,
        big10: big, maxOvr: Math.max(...roster.map((p) => p.overall)), top3,
      };
    }).sort((a, b) => a.payrollM - b.payrollM);
    // 高薪離隊者去向
    const leavers: Array<Record<string, unknown>> = [];
    for (const [teamId, list] of startTop) {
      for (const x of list) {
        const p = findPlayer(league, x.id)!;
        if (p.teamId === teamId) continue;
        leavers.push({
          player: p.nameZh ?? p.name, ovr: x.ovr, salM: Math.round(x.sal / M * 10) / 10,
          from: teamId, to: p.teamId ?? p.pool ?? 'none',
        });
      }
    }
    // 自由市場成交（休賽期內的新 signing 異動）
    const newTx = league.transactions.slice(txBefore);
    const signings = newTx.filter((t) => t.type === 'signing');
    const faPool = league.players.filter((p) => p.pool === 'freeAgent');
    const row = {
      season: seasonYear, capM: Math.round(cap / M), floorM: Math.round(floor / M),
      avgPayrollPctCap: Math.round((rows.reduce((s, r) => s + r.pctCap, 0) / rows.length) * 10) / 10,
      minPayrollPctCap: rows[0]!.pctCap,
      teamsBelowFloorExShortfall: rows.filter((r) => r.gapM > 0).length,
      shortfallDistributed: off.shortfall.distributed.map((d) => ({ teamId: d.teamId, totalM: Math.round(d.total / M * 10) / 10 })),
      bottom5: rows.slice(0, 5),
      leaversHighSalary: leavers,
      signingsInOffseason: signings.length,
      unsignedFA: { ovr70plus: faPool.filter((p) => p.overall >= 70).length, ovr60plus: faPool.filter((p) => p.overall >= 60).length, total: faPool.length },
      waiverClaims: listWaiverClaims(league).length,
    };
    out.push(row);
    console.log(JSON.stringify(row, null, 1).slice(0, 6000));
  }
  writeFileSync('scripts/phase6b-probe-results.json', JSON.stringify(out, null, 2));
  writeFileSync('scripts/phase6b-probe-league.json', serializeLeague(league));
  const json = serializeLeague(league);
  console.log(`探針聯盟存檔：${(json.length / 1024 / 1024).toFixed(2)} MB（6 季後）`);
}

main();
