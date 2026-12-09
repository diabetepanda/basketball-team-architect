/**
 * 階段 6 修正回合：最低薪資線缺口成因探針 2——休賽期事後鑑識。
 * 與 phase6b-economy-probe.ts 同一條鏈（種子 1–6、同一 RNG 用法），
 * 只在 2030 賽季（種子 6）的休賽期結束後讀取自由市場狀態：
 * - PHX（崩盤隊）的出價數、薪資空間、cap hold；
 * - 離隊球星（Trae Young、Ayo Dosunmu）收到的報價與去向；
 * - 季末未簽 OVR≥70 球員：收到報價數、最佳報價 vs 要價、決定日／重試次數。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase6b-economy-probe2.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { getFreeAgencyState, scoreOffer, teamCapHoldsTotal } from '../src/lib/freeAgency.ts';
import { teamPayroll, salaryCapForSeason, minSalaryLineForSeason, capHoldAmount } from '../src/lib/salary.ts';
import { findContract, findPlayer, teamPlayers, contractCurrentSalary, standardCountOf } from '../src/lib/personnelUtil.ts';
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

function main(): void {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const seasonYear = league.currentSeason;
    const tradeRng = createRng(seed * 100 + 7);
    runFullSeason(league, createRng(seed), {
      onDay: (date) => { runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true }); },
    });
    runDraftPhase(league, createRng(seed * 1000 + 77));
    // 2030 休賽期前：PHX 快照（開季名單＋高薪到期者）
    let pre: unknown = null;
    if (seasonYear === 2030) {
      const phx = league.teams.find((t) => t.id === 'PHX')!;
      pre = {
        payrollM: Math.round(teamPayroll(phx, teamPlayers(league, 'PHX'), seasonYear).payroll / M * 10) / 10,
        roster: teamPlayers(league, 'PHX').map((p) => ({
          name: p.nameZh ?? p.name, ovr: p.overall, salM: Math.round(salaryOf(league, p) / M * 10) / 10,
          yearsLeft: findContract(league, p.id)?.yearsRemaining ?? null,
        })).sort((a, b) => b.salM - a.salM),
      };
    }
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    syncTeamPhases(league);
    for (const back of [14, 7, 0]) {
      runAiTrades(league, addDays(league.season.currentDate, -back), createRng(seed * 100 + 7));
    }
    trimRostersToRegularLimit(league, { autoUserTeam: true });

    if (seasonYear === 2030) {
      const fa = getFreeAgencyState(league)!;
      const cap = salaryCapForSeason(league.currentSeason);
      const phx = league.teams.find((t) => t.id === 'PHX')!;
      const phxPay = teamPayroll(phx, teamPlayers(league, 'PHX'), league.currentSeason);
      const offersMadeByPhx: Array<Record<string, unknown>> = [];
      for (const [pid, offers] of Object.entries(fa.offers)) {
        for (const o of offers) {
          if (o.teamId !== 'PHX') continue;
          const p = findPlayer(league, pid);
          offersMadeByPhx.push({ player: p?.nameZh ?? p?.name ?? pid, ovr: p?.overall, firstYearM: Math.round((o.annualSalaries[0] ?? 0) / M * 10) / 10, exception: o.exception });
        }
      }
      const unsigned70 = Object.values(fa.players)
        .filter((e) => !e.decided)
        .map((e) => ({ entry: e, player: findPlayer(league, e.playerId)! }))
        .filter((x) => x.player && x.player.overall >= 70)
        .map(({ entry, player }) => {
          const offers = fa.offers[player.id] ?? [];
          const best = offers.length ? Math.max(...offers.map((o) => o.annualSalaries[0] ?? 0)) : 0;
          return {
            name: player.nameZh ?? player.name, ovr: player.overall, age: player.age,
            askingM: Math.round(entry.askingSalary / M * 10) / 10,
            origAskingM: Math.round(entry.originalAsking / M * 10) / 10,
            offers: offers.length,
            bestOfferM: Math.round(best / M * 10) / 10,
            bestOfferTeams: offers.map((o) => `${o.teamId}:${Math.round((o.annualSalaries[0] ?? 0) / M)}${o.exception === 'minimum' ? '(min)' : o.exception === 'taxpayerMLE' ? '(tmle)' : o.exception === 'fullMLE' ? '(mle)' : ''}`).join(','),
            decisionDay: entry.decisionDay, retries: entry.retries, prevTeam: entry.prevTeamId,
          };
        })
        .sort((a, b) => b.ovr - a.ovr);
      const starCases = ['Trae Young', 'Ayo Dosunmu'].map((name) => {
        const p = league.players.find((x) => x.name === name)!;
        const e = fa.players[p.id];
        const offers = fa.offers[p.id] ?? [];
        return {
          name, ovr: p.overall, to: p.teamId ?? p.pool ?? null,
          askingM: e ? Math.round(e.askingSalary / M * 10) / 10 : null,
          offers: offers.map((o) => ({ team: o.teamId, firstYearM: Math.round((o.annualSalaries[0] ?? 0) / M * 10) / 10, exception: o.exception })),
          decided: e?.decided ?? null,
        };
      });
      const holds = Object.values(fa.players)
        .filter((e) => !e.decided && e.prevTeamId === 'PHX')
        .map((e) => ({ name: findPlayer(league, e.playerId)?.nameZh ?? e.playerId, holdM: Math.round(capHoldAmount(findPlayer(league, e.playerId)!) / M * 10) / 10 }));
      const result = {
        season: seasonYear, preOffseasonPhx: pre,
        postOffseason: {
          phxPayrollM: Math.round(phxPay.payroll / M * 10) / 10,
          phxCapSpaceM: Math.round(phxPay.capSpace / M * 10) / 10,
          phxHoldsM: Math.round(teamCapHoldsTotal(fa, league, 'PHX') / M * 10) / 10,
          phxRosterCount: standardCountOf(phx),
          phxOffersMade: offersMadeByPhx.length,
          phxOffers: offersMadeByPhx,
          holdsDetail: holds,
          shortfall: off.shortfall.distributed,
          capM: Math.round(cap / M), floorM: Math.round(minSalaryLineForSeason(league.currentSeason) / M),
        },
        starCases,
        unsigned70Count: unsigned70.length,
        unsigned70: unsigned70.slice(0, 40),
        unsigned70NoOffers: unsigned70.filter((u) => u.offers === 0).length,
        unsigned70BestBelowAsking: unsigned70.filter((u) => u.offers > 0 && u.bestOfferM < u.askingM).length,
      };
      writeFileSync('scripts/phase6b-probe2-results.json', JSON.stringify(result, null, 2));
      console.log(JSON.stringify(result, null, 1).slice(0, 9000));
    }
  }
  console.log('probe2 done');
}

main();
