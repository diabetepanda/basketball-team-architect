import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { createFreeAgencyState, expectedSalary } from '../src/lib/freeAgency.ts';
import { aiFillRosters, processExpiringContracts } from '../src/lib/offseason.ts';
import { negotiateExtension, extensionDemand } from '../src/lib/negotiation.ts';
import { findContract, contractCurrentSalary, teamPlayers, standardCountOf } from '../src/lib/personnelUtil.ts';
import { teamPayroll, minSalaryLineForSeason, minimumSalary } from '../src/lib/salary.ts';
import { submitOffer, signPlayerFromOffer } from '../src/lib/freeAgency.ts';
import type { Player } from '../src/types.ts';

const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const players = (data.players as Player[]).filter((p) => p.teamId);

// --- D4b: 同一名核心球員，years=1 可續約、years=0 必失敗 ---
const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
const star = [...league.players].filter((p) => p.teamId && p.overall >= 90 && p.age < 32)
  .sort((a, b) => b.overall - a.overall)[0];
const c = findContract(league, star.id)!;
const ask = extensionDemand(league, star).askingAvg;
const salaries = [ask, Math.round(ask * 1.05), Math.round(ask * 1.1), Math.round(ask * 1.15)];
console.log(`D4b ${star.name} OVR${star.overall} age${star.age} 要價均薪 $${(ask / 1e6).toFixed(1)}M`);
c.yearsRemaining = 1;
const r1 = negotiateExtension(league, star.id, { years: 4, annualSalaries: salaries, exception: 'bird' });
console.log(`  years=1：accepted=${r1.accepted} violations=${JSON.stringify(r1.violations)}`);
const leagueB = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
const starB = findContract(leagueB, star.id)!;
const cB = findContract(leagueB, star.id)!;
cB.yearsRemaining = 0;
leagueB.expiredContracts = [{ playerId: star.id, teamId: starB.teamId, contractId: cB.id }];
const res = processExpiringContracts(leagueB, createRng(1), { autoUserTeam: true });
const dec = res.decisions.find((d) => d.playerId === star.id);
console.log(`  years=0＋expired：processExpiringContracts 決定=${JSON.stringify(dec)}；進自由球員 ${res.newFreeAgents.some((f) => f.playerId === star.id)}`);

// --- D8b: MEM 補滿失敗的直接原因 ---
const league4 = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
const mem = league4.teams.find((t) => t.id === 'MEM')!;
console.log(`\nD8b MEM 原標準名單 ${standardCountOf(mem)} 人，薪資 $${(teamPayroll(mem, teamPlayers(league4, 'MEM'), 2026).payroll / 1e6).toFixed(1)}M`);
const memPlayers = teamPlayers(league4, 'MEM').sort((a, b) => b.overall - a.overall).slice(0, 5);
for (const p of memPlayers) {
  mem.rosterIds = mem.rosterIds.filter((id) => id !== p.id);
  league4.contracts = league4.contracts.filter((cc) => cc.playerId !== p.id);
  p.teamId = null; p.pool = 'freeAgent';
}
console.log(`釋出 5 人後 MEM 標準名單 ${standardCountOf(mem)} 人，薪資 $${(teamPayroll(mem, teamPlayers(league4, 'MEM'), 2026).payroll / 1e6).toFixed(1)}M，底線 $${(minSalaryLineForSeason(2026) / 1e6).toFixed(1)}M`);
const fa4 = createFreeAgencyState(league4, { rng: createRng(8) });
const target = memPlayers.sort((a, b) => a.age - b.age)[0];
const offer = { playerId: target.id, teamId: 'MEM', years: 1, annualSalaries: [minimumSalary(5)], exception: 'minimum' as const };
const sub = submitOffer(fa4, league4, offer);
console.log(`直接對 ${target.name}（age ${target.age}）提底薪報價：ok=${sub.ok} violations=${JSON.stringify(sub.violations)}`);
const fill = aiFillRosters(league4, createRng(9), { autoUserTeam: true });
console.log(`aiFillRosters 後 MEM 標準名單 ${standardCountOf(mem)} 人，簽下 ${fill.signed.filter((s) => s.teamId === 'MEM').length} 人，stillShort=${JSON.stringify(fill.stillShort.filter((s) => s.teamId === 'MEM'))}，floorFixed MEM=${fill.floorFixed.some((f) => f.teamId === 'MEM')}`);
