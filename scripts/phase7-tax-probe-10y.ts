/**
 * 階段 7：奢侈稅 10 季對照探針（與 phase6-ten-season-run 同鏈，種子 1–10）。
 * 用途：判定 10 季末段補發爆發（2032–2035 共 51 隊次、$899M）是稅務門檻
 * 造成，還是階段 7 成長／退休系統造成。
 * 跑法：
 *   node scripts/phase7-tax-probe-10y.ts              # 門檻開啟（對照組）
 *   NO_TAX_GATES=1 node scripts/phase7-tax-probe-10y.ts  # 門檻關閉（反事實組）
 * 門檻關閉方式：執行期改寫 BALANCE（taxAwareRenewalMinOverall=0 使續約門檻
 * 永不觸發；floorPremiumDealYears=99 使溢價年限夾取失效），不動設定檔。
 * 每季量測：開季超稅隊數／薪資中位數／全聯盟薪資總額、休賽期後超稅隊數／
 * 中位數／總額、補發隊數與金額、休賽期離隊球員數與其末季薪資總額（退休＋
 * 未再簽約者，量測薪資質量流失）、新簽合約首年總額。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { runOffseasonAuto, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { teamPayroll, taxLineForSeason } from '../src/lib/salary.ts';
import { teamPlayers } from '../src/lib/personnelUtil.ts';
import { addDays } from '../src/lib/season.ts';
import type { League, Player } from '../src/types.ts';

const M = 1e6;
const NO_GATES = process.env.NO_TAX_GATES === '1';
if (NO_GATES) {
  (BALANCE.salary as Record<string, unknown>).taxAwareRenewalMinOverall = 0;
  (BALANCE.salary as Record<string, unknown>).floorPremiumDealYears = 99;
  console.log('對照組：稅務門檻已關閉（taxAwareRenewalMinOverall=0、floorPremiumDealYears=99）');
} else {
  console.log('對照組：稅務門檻開啟（現行修法）');
}

function med(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function payrolls(league: League, year: number): number[] {
  return league.teams.map((t) => teamPayroll(t, teamPlayers(league, t.id), year).payroll);
}

function main(): void {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
  const out: unknown[] = [];
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const seasonYear = league.currentSeason;
    const tax = taxLineForSeason(seasonYear);
    const start = payrolls(league, seasonYear);
    const startOver = start.filter((p) => p > tax).length;
    const startTotalM = Math.round(start.reduce((a, b) => a + b, 0) / M);
    const startMedianM = Math.round(med(start) / M * 10) / 10;
    const tradeRng = createRng(seed * 100 + 7);
    runFullSeason(league, createRng(seed), {
      onDay: (date) => { runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true }); },
    });
    runDraftPhase(league, createRng(seed * 1000 + 77));
    // 休賽期前快照：球員 id → 末季年薪（離隊者薪資質量用）
    const offYear = league.currentSeason;
    const offTax = taxLineForSeason(offYear);
    const salaryOf = new Map<string, number>();
    for (const c of league.contracts ?? []) {
      salaryOf.set(c.playerId, c.salaryByYear[0] ?? 0);
    }
    const beforeIds = new Set(league.players.map((p) => p.id));
    const beforeContracts = new Set((league.contracts ?? []).map((c) => c.id));
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    syncTeamPhases(league);
    for (const back of [14, 7, 0]) {
      runAiTrades(league, addDays(league.season.currentDate, -back), tradeRng);
    }
    trimRostersToRegularLimit(league, { autoUserTeam: true });
    const post = payrolls(league, offYear);
    const postOver = post.filter((p) => p > offTax).length;
    const postTotalM = Math.round(post.reduce((a, b) => a + b, 0) / M);
    const postMedianM = Math.round(med(post) / M * 10) / 10;
    // 休賽期離隊者：休賽期前在聯盟、休賽期後不在（退休／未再簽約被移出名單）
    const afterIds = new Set(league.players.map((p) => p.id));
    const departed = [...beforeIds].filter((id) => !afterIds.has(id));
    const departedSalaryM = Math.round(departed.reduce((s, id) => s + (salaryOf.get(id) ?? 0), 0) / M);
    const newContracts = (league.contracts ?? []).filter((c) => !beforeContracts.has(c.id));
    const newFirstYearM = Math.round(newContracts.reduce((s, c) => s + (c.salaryByYear[0] ?? 0), 0) / M);
    const rec = {
      season: seasonYear, offseasonYear: offYear, gatesOff: NO_GATES,
      startOverTax: startOver, startMedianM, startTotalM,
      postOverTax: postOver, postMedianM, postTotalM,
      shortfallTeams: off.shortfall.distributed.length,
      shortfallTotalM: Math.round(off.shortfall.distributed.reduce((s, d) => s + d.total, 0) / M * 10) / 10,
      departedPlayers: departed.length, departedSalaryM,
      newContracts: newContracts.length, newFirstYearTotalM: newFirstYearM,
      leaguePlayers: league.players.length,
    };
    out.push(rec);
    console.log(JSON.stringify(rec));
  }
  const file = NO_GATES
    ? 'scripts/phase7-tax-probe-10y-nogates.json'
    : 'scripts/phase7-tax-probe-10y-gates.json';
  writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`寫入 ${file}`);
}
main();
