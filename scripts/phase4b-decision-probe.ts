/**
 * 階段 4b 決策診斷探針：跑 2 季，第 3 季市場結束後，印出未簽中段球員的
 * 報價／滿意度／門檻／驗證結果，找出簽不下來的原因。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase4b-decision-probe.ts
 */
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { startOffseason, runOffseasonAuto, aiTeamsMakeOffers, getOffseasonState } from '../src/lib/offseason.ts';
import {
  createFreeAgencyState, advanceFreeAgencyDay, scoreOffer, acceptanceThreshold,
  listUnsignedFreeAgents, getFreeAgencyState,
} from '../src/lib/freeAgency.ts';
import { validateOffer } from '../src/lib/salary.ts';
import { teamPlayers } from '../src/lib/personnelUtil.ts';
import type { Player } from '../src/types.ts';

const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const players = (data.players as Player[]).filter((p) => p.teamId);
const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
runFullSeason(league, createRng(1));
runOffseasonAuto(league, createRng(1011));
runFullSeason(league, createRng(2));
runOffseasonAuto(league, createRng(2011));
runFullSeason(league, createRng(3));
startOffseason(league, createRng(3011), { autoUserTeam: true });
const offState = getOffseasonState(league)!;
const fa = createFreeAgencyState(league, {
  rng: createRng(3012),
  extraFreeAgents: offState.released.map((f) => ({
    playerId: f.playerId, prevTeamId: f.prevTeamId, prevSalary: f.prevSalary,
    isRfa: f.isRfa, qualifyingOffer: f.qualifyingOffer, renounced: f.renounced,
  })),
});
for (let d = 0; d < 30; d++) {
  aiTeamsMakeOffers(fa, league, createRng(4000 + d), { autoUserTeam: true });
  advanceFreeAgencyDay(fa, league, createRng(5000 + d));
}
const fa2 = getFreeAgencyState(league)!;
const unsigned = listUnsignedFreeAgents(fa2, league)
  .filter((x) => x.player.overall >= 75 && x.player.overall < 80)
  .slice(0, 3);
for (const { player, entry } of unsigned) {
  const offers = fa2.offers[player.id] ?? [];
  const threshold = Math.max(50, acceptanceThreshold(player) - entry.retries * 5);
  console.log(`\n=== ${player.name} OVR${player.overall} age${player.age} 要價$${(entry.askingSalary / 1e6).toFixed(1)}M 原$${(entry.originalAsking / 1e6).toFixed(1)}M 門檻${threshold} 重試${entry.retries} 決定日${entry.decisionDay} 報價${offers.length}張 ===`);
  const scored = offers
    .map((o) => ({ o, s: scoreOffer(fa2, league, player, o) }))
    .sort((a, b) => b.s.total - a.s.total)
    .slice(0, 5);
  for (const { o, s } of scored) {
    const team = league.teams.find((t) => t.id === o.teamId)!;
    const v = validateOffer(
      { team, players: teamPlayers(league, team.id), seasonYear: fa2.seasonYear, targetPlayer: player },
      o,
    );
    console.log(`  ${o.teamId} ${o.exception} 首年$${((o.annualSalaries[0] ?? 0) / 1e6).toFixed(1)}M 均$${((o as unknown as { avgAnnual: number }).avgAnnual / 1e6).toFixed(1)}M ${o.years}年 | 滿意度${s.total}（薪${s.parts.salary} 爭${s.parts.contention} 時${s.parts.minutes} 忠${s.parts.loyalty}）| 驗證：${v.ok ? '通過' : v.violations.join('；')}`);
  }
  if (scored.length === 0) console.log('  （無任何報價）');
}
