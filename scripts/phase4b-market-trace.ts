/**
 * 階段 4b 市場追蹤探針：跑 2 季，第 3 季休賽期逐日追蹤出價／決定。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase4b-market-trace.ts
 */
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import {
  startOffseason, runOffseasonAuto, aiTeamsMakeOffers, getOffseasonState,
} from '../src/lib/offseason.ts';
import {
  createFreeAgencyState, advanceFreeAgencyDay,
  listUnsignedFreeAgents, getFreeAgencyState,
} from '../src/lib/freeAgency.ts';
import { standardCountOf } from '../src/lib/personnelUtil.ts';
import type { Player } from '../src/types.ts';

const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const players = (data.players as Player[]).filter((p) => p.teamId);
const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
runFullSeason(league, createRng(1));
runOffseasonAuto(league, createRng(1011));
runFullSeason(league, createRng(2));
runOffseasonAuto(league, createRng(2011));
// 第 3 季
runFullSeason(league, createRng(3));
const started = startOffseason(league, createRng(3011), { autoUserTeam: true });
console.log(`到期處理：${started.expiring.decisions.length} 項決定，${started.expiring.newFreeAgents.length} 人進自由球員，生成 ${started.generatedCount} 人`);
const offState = getOffseasonState(league)!;
const fa = createFreeAgencyState(league, {
  rng: createRng(3012),
  extraFreeAgents: offState.released.map((f) => ({
    playerId: f.playerId,
    prevTeamId: f.prevTeamId,
    prevSalary: f.prevSalary,
    isRfa: f.isRfa,
    qualifyingOffer: f.qualifyingOffer,
    renounced: f.renounced,
  })),
});
console.log(`市場建立：池內 ${Object.keys(fa.players).length} 人；各隊標準名單：${league.teams.map((t) => `${t.id}:${standardCountOf(t)}`).join(' ')}`);
const failReasons: Record<string, number> = {};
for (let d = 0; d < 30; d++) {
  const offers = aiTeamsMakeOffers(fa, league, createRng(4000 + d), { autoUserTeam: true });
  const ok = offers.filter((o) => o.ok).length;
  for (const o of offers.filter((x) => !x.ok)) {
    const key = (o.violations[0] ?? '?').slice(0, 40);
    failReasons[key] = (failReasons[key] ?? 0) + 1;
  }
  const res = advanceFreeAgencyDay(fa, league, createRng(5000 + d));
  const signed = res.decisions.filter((x) => x.signed).length;
  if (d < 8 || d % 5 === 0 || d === 29) {
    console.log(`第 ${res.dayIndex} 天：出價 ${ok}/${offers.length} 成功，決定 ${res.decisions.length} 筆、簽約 ${signed} 人，未簽 ${listUnsignedFreeAgents(fa, league).length} 人`);
  }
}
console.log('出價失敗原因 Top：', Object.entries(failReasons).sort((a, b) => b[1] - a[1]).slice(0, 8));
const fa2 = getFreeAgencyState(league)!;
const unsigned = listUnsignedFreeAgents(fa2, league);
console.log(`市場結束未簽 ${unsigned.length} 人，Overall 分布：90+ ${unsigned.filter((x) => x.player.overall >= 90).length}、85-89 ${unsigned.filter((x) => x.player.overall >= 85 && x.player.overall < 90).length}、78-84 ${unsigned.filter((x) => x.player.overall >= 78 && x.player.overall < 85).length}、70-77 ${unsigned.filter((x) => x.player.overall >= 70 && x.player.overall < 78).length}、<70 ${unsigned.filter((x) => x.player.overall < 70).length}`);
console.log('未簽者前 10 名要價：\n  ' + unsigned.slice(0, 10).map((x) => `${x.player.name} OVR${x.player.overall} age${x.player.age} 要價$${(x.entry.askingSalary / 1e6).toFixed(1)}M 原$${(x.entry.originalAsking / 1e6).toFixed(1)}M 報價${(fa2.offers[x.player.id] ?? []).length}張`).join('\n  '));
