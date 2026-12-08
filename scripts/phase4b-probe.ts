/**
 * 階段 4b 探針：跑 3 季，定位薪資流失點（不寫結果檔，只印統計）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase4b-probe.ts
 */
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, classifyTeam } from '../src/lib/offseason.ts';
import { getFreeAgencyState, listUnsignedFreeAgents } from '../src/lib/freeAgency.ts';
import { findContract, contractCurrentSalary, teamPlayers } from '../src/lib/personnelUtil.ts';
import { teamPayroll, salaryCapForSeason, minSalaryLineForSeason } from '../src/lib/salary.ts';
import type { Player } from '../src/types.ts';

const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const players = (data.players as Player[]).filter((p) => p.teamId);
const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });

for (const seed of [1, 2, 3]) {
  const s = runFullSeason(league, createRng(seed));
  const year = league.currentSeason;
  const cap = salaryCapForSeason(year);
  const floor = minSalaryLineForSeason(year);
  // 休賽期前：到期合約總額（將進入市場的薪資）與各隊定位
  const expiredIds = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
  let expiringSalary = 0;
  let expiringCount = 0;
  for (const p of league.players) {
    const c = findContract(league, p.id);
    if (p.teamId && (expiredIds.has(p.id) || (c && c.yearsRemaining <= 1))) {
      expiringSalary += c ? contractCurrentSalary(c) : 0;
      expiringCount += 1;
    }
  }
  const positions: Record<string, number> = {};
  for (const t of league.teams) positions[classifyTeam(league, t)] = (positions[classifyTeam(league, t)] ?? 0) + 1;
  const poolBefore = league.players.filter((p) => p.teamId === null).length;
  const off = runOffseasonAuto(league, createRng(seed * 1000 + 11));
  const fa = getFreeAgencyState(league)!;
  const poolAfter = league.players.filter((p) => p.teamId === null).length;
  const unsigned = listUnsignedFreeAgents(fa, league).length;
  // 簽約例外分布（市場成交的報價）
  const excCount: Record<string, number> = {};
  let marketSalaryTotal = 0;
  for (const pid of Object.keys(fa.players)) {
    const e = fa.players[pid];
    if (!e.decided || !e.signedTeamId) continue;
    const offers = fa.offers[pid] ?? [];
    const signed = offers.find((o) => o.teamId === e.signedTeamId);
    if (signed) {
      excCount[signed.exception] = (excCount[signed.exception] ?? 0) + 1;
      marketSalaryTotal += signed.annualSalaries[0] ?? 0;
    }
  }
  // 全聯盟合約薪資分布（不含補發）：底薪合約數、均薪
  let minCount = 0;
  let totalSalary = 0;
  let nContracts = 0;
  for (const p of league.players) {
    if (!p.teamId) continue;
    const c = findContract(league, p.id);
    if (!c) continue;
    const sal = contractCurrentSalary(c);
    totalSalary += sal;
    nContracts += 1;
    if (c.signingException === 'minimum') minCount += 1;
  }
  const payrolls = league.teams.map((t) => teamPayroll(t, teamPlayers(league, t.id), year).payroll);
  const realPayrolls = league.teams.map((t) => {
    const info = teamPayroll(t, teamPlayers(league, t.id), year);
    const dist = t.shortfallDistribution?.seasonYear === year ? t.shortfallDistribution.total : 0;
    return info.payroll - dist;
  });
  const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  console.log(`\n=== ${year} 休賽期（cap $${(cap / 1e6).toFixed(0)}M／底線 $${(floor / 1e6).toFixed(0)}M）===`);
  console.log(`到期 ${expiringCount} 人、到期年薪總額 $${(expiringSalary / 1e6).toFixed(0)}M；定位 ${JSON.stringify(positions)}；池子 休賽期前 ${poolBefore} → 後 ${poolAfter} 人（市場未簽 ${unsigned} 人）`);
  console.log(`市場成交 ${off.freeAgency.signed} 人，例外分布 ${JSON.stringify(excCount)}，市場首年薪資總額 $${(marketSalaryTotal / 1e6).toFixed(0)}M；補滿簽 ${off.fill.signed.length} 人`);
  console.log(`全聯盟標準合約 ${nContracts} 張、底薪例外 ${minCount} 張（${Math.round((minCount / Math.max(1, nContracts)) * 100)}%）、合約年薪總額 $${(totalSalary / 1e6).toFixed(0)}M`);
  console.log(`開季薪資中位（含補發）$${(med(payrolls) / 1e6).toFixed(1)}M／不含補發 $${(med(realPayrolls) / 1e6).toFixed(1)}M；補發 ${off.shortfall.distributed.length} 隊、總額 $${(off.shortfall.distributed.reduce((a, d) => a + d.total, 0) / 1e6).toFixed(0)}M`);
}
