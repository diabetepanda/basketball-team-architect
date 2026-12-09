/**
 * 階段 6 修正回合：最低薪資線缺口成因探針 3——2030 休賽期逐日追蹤。
 * 與 probe1 同一條鏈（種子 1–6、同一 RNG 用法），只把 2030 休賽期（種子 6）
 * 的市場改為手動逐日跑（與 runFreeAgency 同一步驟、同一個 rng 物件），
 * 每天記錄 PHX：薪資、空間、cap hold、已佔用額度、底線缺口（扣／不扣佔用）、
 * 當日出價（球員／首年／例外／是否含底線溢價）、當日簽約。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase6b-economy-probe3.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import {
  startOffseason, endFreeAgencyMarket, runOffseasonAuto, trimRostersToRegularLimit,
  getOffseasonState, aiTeamsMakeOffers,
} from '../src/lib/offseason.ts';
import {
  createFreeAgencyState, advanceFreeAgencyDay, getFreeAgencyState,
  pendingRfaMatches, resolveRfaMatch, listUnsignedFreeAgents, teamCapHoldsTotal,
  expectedSalary, freeAgencyPhase, issueQualifyingOffer,
} from '../src/lib/freeAgency.ts';
import { teamPayroll, salaryCapForSeason, minSalaryLineForSeason } from '../src/lib/salary.ts';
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
    if (seasonYear !== 2030) {
      runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    } else {
      // ---- 2030 休賽期：手動重播 runOffseasonAuto 的步驟，市場逐日記錄 ----
      const rng = createRng(seed * 1000 + 11);
      const started = startOffseason(league, rng, { generateCount: 0, autoUserTeam: true });
      if (started.waitingForUser) throw new Error('probe3：2030 休賽期第一段不應停等');
      const ostate = getOffseasonState(league)!;
      const fa = createFreeAgencyState(league, {
        rng,
        difficulty: 'normal',
        extraFreeAgents: ostate.released.map((f) => ({
          playerId: f.playerId, prevTeamId: f.prevTeamId, prevSalary: f.prevSalary,
          isRfa: f.isRfa, qualifyingOffer: f.qualifyingOffer, renounced: f.renounced,
        })),
      });
      for (const f of ostate.released) {
        if (f.isRfa && f.qualifyingOffer !== null && fa.players[f.playerId] && !fa.rfa[f.playerId]) {
          issueQualifyingOffer(fa, league, f.playerId);
        }
      }
      const cap = salaryCapForSeason(league.currentSeason);
      const floor = minSalaryLineForSeason(league.currentSeason);
      const log: unknown[] = [];
      const trackNames = new Set(['Darius Garland', 'Stephen Curry', 'Cedric Coward', 'Ivica Zubac', 'Tyrese Haliburton', 'Zach LaVine']);
      const decidedBefore = new Set(Object.values(fa.players).filter((e) => e.decided).map((e) => e.playerId));
      const offersBefore = new Map<string, number>();
      for (let d = 0; d < 30; d++) {
        if (freeAgencyPhase(fa) === 'closed') break;
        if (fa.dayIndex >= 30) break;
        // 日初 PHX 狀態
        const phx = league.teams.find((t) => t.id === 'PHX')!;
        const pay = teamPayroll(phx, teamPlayers(league, 'PHX'), league.currentSeason);
        const holds = teamCapHoldsTotal(fa, league, 'PHX');
        let reserved = 0;
        for (const [pid, offers] of Object.entries(fa.offers)) {
          const entry = fa.players[pid];
          if (!entry || entry.decided) continue;
          for (const o of offers) if (o.teamId === 'PHX' && o.exception === 'capSpace') reserved += o.annualSalaries[0] ?? 0;
        }
        const effSpace = pay.capSpace - holds - reserved;
        // 當日 PHX 出價（與昨日快照比對新增者）
        const dayOffers: Array<Record<string, unknown>> = [];
        const beforeCount = new Map(offersBefore);
        const res = aiTeamsMakeOffers(fa, league, rng, { autoUserTeam: true });
        void res;
        for (const [pid, offers] of Object.entries(fa.offers)) {
          const n = offers.filter((o) => o.teamId === 'PHX').length;
          const prev = beforeCount.get(pid) ?? 0;
          if (n > prev) {
            const p = findPlayer(league, pid)!;
            const o = offers.filter((x) => x.teamId === 'PHX').at(-1)!;
            const asking = fa.players[pid]?.askingSalary ?? expectedSalary(p, league.currentSeason);
            dayOffers.push({
              player: p.nameZh ?? p.name, ovr: p.overall,
              firstYearM: Math.round((o.annualSalaries[0] ?? 0) / M * 10) / 10,
              askingM: Math.round(asking / M * 10) / 10,
              premium: (o.annualSalaries[0] ?? 0) > asking ? 'YES' : 'no',
              exception: o.exception,
            });
          }
          offersBefore.set(pid, n);
        }
        const adv = advanceFreeAgencyDay(fa, league, rng);
        const signedToday = adv.decisions.filter((x) => x.signed).map((x) => {
          const p = findPlayer(league, x.playerId)!;
          return { player: p.nameZh ?? p.name, team: x.teamId, ovr: p.overall };
        });
        const tracked = [...trackNames].map((name) => {
          const p = league.players.find((x) => x.name === name);
          if (!p) return null;
          const e = fa.players[p.id];
          return { name, to: p.teamId ?? p.pool ?? null, decided: e?.decided ?? null, askingM: e ? Math.round(e.askingSalary / M * 10) / 10 : null };
        }).filter(Boolean);
        log.push({
          day: d + 1, phxPayrollM: Math.round(pay.payroll / M * 10) / 10,
          capSpaceM: Math.round(pay.capSpace / M * 10) / 10, holdsM: Math.round(holds / M * 10) / 10,
          reservedM: Math.round(reserved / M * 10) / 10, effSpaceM: Math.round(effSpace / M * 10) / 10,
          floorGapM: Math.round((floor - pay.payroll) / M * 10) / 10,
          floorGapExReservedM: Math.round((floor - pay.payroll - reserved) / M * 10) / 10,
          unsigned: listUnsignedFreeAgents(fa, league).length,
          phxOffersToday: dayOffers.length, dayOffers: dayOffers.slice(0, 12),
          signedToday: signedToday.slice(0, 12), tracked,
        });
        // 玩家隊 RFA 停等（與 runFreeAgency 同一步驟；自動流程以 1.1× 規則決定）
        const pendingUser = pendingRfaMatches(fa).filter((r) => r.originalTeamId === league.userTeamId);
        if (pendingUser.length > 0) {
          for (const rfa of pendingUser) {
            const player = league.players.find((p) => p.id === rfa.playerId);
            const avg = rfa.offerSheet ? Math.round(rfa.offerSheet.annualSalaries.reduce((s, v) => s + v, 0) / rfa.offerSheet.annualSalaries.length) : Number.POSITIVE_INFINITY;
            const expected = player ? expectedSalary(player, league.currentSeason) : 0;
            const wantMatch = player !== undefined && avg <= Math.round(expected * 1.1);
            let decided = resolveRfaMatch(fa, league, rfa.playerId, wantMatch);
            if (!decided.ok && wantMatch) decided = resolveRfaMatch(fa, league, rfa.playerId, false);
            void decided;
          }
        }
        void decidedBefore;
      }
      // 收尾：與 runFreeAgency 的 RFA 逾期推進相同（非玩家隊未決報價單推進到逾期）
      const pendingUserRfa = (): boolean =>
        pendingRfaMatches(fa).some((r) => r.originalTeamId === league.userTeamId);
      let guard = 0;
      while (!pendingUserRfa() && pendingRfaMatches(fa).length > 0 && guard < 5) {
        advanceFreeAgencyDay(fa, league, rng);
        guard += 1;
      }
      // 直接走 endFreeAgencyMarket 關閉市場＋補滿＋裁員＋補發
      const tail = endFreeAgencyMarket(league, rng, { generateCount: 0, autoUserTeam: true });
      const phx = league.teams.find((t) => t.id === 'PHX')!;
      const pay = teamPayroll(phx, teamPlayers(league, 'PHX'), league.currentSeason);
      const out = {
        season: seasonYear, capM: Math.round(cap / M), floorM: Math.round(floor / M),
        phxFinalPayrollM: Math.round(pay.payroll / M * 10) / 10,
        phxRoster: teamPlayers(league, 'PHX').map((p) => ({ name: p.nameZh ?? p.name, ovr: p.overall, salM: Math.round(salaryOf(league, p) / M * 10) / 10 })).sort((a, b) => b.salM - a.salM).slice(0, 8),
        shortfall: tail.shortfall.distributed.filter((x) => x.teamId === 'PHX'),
        fillSignedByPhx: tail.fill.signed.filter((s) => s.teamId === 'PHX').length,
        days: log,
      };
      writeFileSync('scripts/phase6b-probe3-results.json', JSON.stringify(out, null, 2));
      console.log('probe3 market days logged:', log.length, 'phxFinalPayrollM:', out.phxFinalPayrollM);
    }
    syncTeamPhases(league);
    for (const back of [14, 7, 0]) {
      runAiTrades(league, addDays(league.season.currentDate, -back), createRng(seed * 100 + 7));
    }
    trimRostersToRegularLimit(league, { autoUserTeam: true });
  }
  console.log('probe3 done');
}

main();
