/**
 * 階段 6 前置修復（任務 1）測試：休賽期賽季標籤差一格。
 * 跑法：node --test tests/phase6-offseason-labels.test.ts
 * - 談判視窗標題（negotiationSeasonLabel）：2028 年休賽期（換季前，
 *   currentSeason=2027）必須是「2028-29」；2027 年休賽期為「2027-28」；
 *   例行賽期間與換季後（preseason）不受影響。
 * - 報價列（negotiationOfferYearRowsForLeague）：自由球員報價首年為
 *   即將開始的賽季；續約延長報價首年為 currentSeason＋1。
 * - 合約薪資列（contractSalaryRows）：休賽期新簽合約首年為下季，
 *   既有合約維持當季；換季後兩者一致。
 * - 真實流程：打完一季停在休賽期（不換季）→ 跑休賽期自動流程 →
 *   換季，標籤全程正確。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { upcomingSeasonLabel, upcomingSeasonYear } from '../src/lib/schedule.ts';
import { negotiationSeasonLabel } from '../src/lib/negotiation.ts';
import {
  contractFirstSeasonYear,
  contractSalaryRows,
  findContract,
  negotiationOfferYearRowsForLeague,
  teamSalaryTable,
} from '../src/lib/personnelUtil.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { completeOffseasonAndRollover, runOffseasonAuto } from '../src/lib/offseason.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

/** 2028 年休賽期：剛打完 2027-28 賽季、尚未換季（currentSeason=2027）。 */
function league2028Offseason() {
  return mkLeague([], [], { seasonYear: 2027, phase: 'offseason', currentDate: '2028-06-15' });
}

/** 2027 年休賽期：剛打完 2026-27 賽季、尚未換季（currentSeason=2026）。 */
function league2027Offseason() {
  return mkLeague([], [], { seasonYear: 2026, phase: 'offseason', currentDate: '2027-06-15' });
}

test('任務 1：2028 年休賽期談判標題與報價列第一年必須是 2028-29', () => {
  const league = league2028Offseason();
  assert.equal(league.currentSeason, 2027);
  assert.equal(upcomingSeasonYear(league), 2028);
  assert.equal(upcomingSeasonLabel(league), '2028-29');
  assert.equal(negotiationSeasonLabel(league), '2028-29');
  // 自由球員報價：首年 2028-29
  assert.deepEqual(
    negotiationOfferYearRowsForLeague(league, [50_000_000, 52_000_000], { kind: 'freeAgent' })
      .map((r) => r.seasonLabel),
    ['2028-29', '2029-30'],
  );
  // 續約延長報價：首年亦為 2028-29（舊合約最後一季的下季）
  assert.deepEqual(
    negotiationOfferYearRowsForLeague(league, [50_000_000, 52_000_000], { kind: 'extension' })
      .map((r) => r.seasonLabel),
    ['2028-29', '2029-30'],
  );
});

test('任務 1：2027 年休賽期談判標題與報價列第一年必須是 2027-28', () => {
  const league = league2027Offseason();
  assert.equal(league.currentSeason, 2026);
  assert.equal(upcomingSeasonYear(league), 2027);
  assert.equal(negotiationSeasonLabel(league), '2027-28');
  assert.deepEqual(
    negotiationOfferYearRowsForLeague(league, [50_000_000], { kind: 'freeAgent' })
      .map((r) => r.seasonLabel),
    ['2027-28'],
  );
  assert.deepEqual(
    negotiationOfferYearRowsForLeague(league, [50_000_000], { kind: 'extension' })
      .map((r) => r.seasonLabel),
    ['2027-28'],
  );
});

test('任務 1：例行賽期間的標籤不受影響（自由球員報價首年為當季、續約為下季）', () => {
  const league = mkLeague([], [], { seasonYear: 2027, phase: 'regular', currentDate: '2028-01-15' });
  assert.equal(upcomingSeasonYear(league), 2027);
  assert.equal(negotiationSeasonLabel(league), '2027-28');
  assert.deepEqual(
    negotiationOfferYearRowsForLeague(league, [50_000_000, 52_000_000], { kind: 'freeAgent' })
      .map((r) => r.seasonLabel),
    ['2027-28', '2028-29'],
  );
  assert.deepEqual(
    negotiationOfferYearRowsForLeague(league, [50_000_000, 52_000_000], { kind: 'extension' })
      .map((r) => r.seasonLabel),
    ['2028-29', '2029-30'],
  );
});

test('任務 1：換季後（preseason）談判標題為當季；休賽期子階段皆視為換季前', () => {
  const preseason = mkLeague([], [], { seasonYear: 2027, phase: 'preseason', currentDate: '2027-10-01' });
  assert.equal(negotiationSeasonLabel(preseason), '2027-28');
  for (const phase of ['offseason', 'draft', 'freeAgency', 'summerLeague'] as const) {
    const league = mkLeague([], [], { seasonYear: 2027, phase, currentDate: '2028-06-15' });
    assert.equal(negotiationSeasonLabel(league), '2028-29', `phase=${phase} 應為 2028-29`);
  }
});

test('任務 1：合約薪資列——2028 年休賽期新簽者首年 2028-29，既有合約維持 2027-28', () => {
  const t1 = mkTeam('GSW', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'GSW', seasonYear: 2027, phase: 'offseason', currentDate: '2028-06-15' });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  // 既有合約（季中簽、salaryByYear[0] 為 2027-28 年薪）：首年維持 2027-28
  const vet = mkPlayer('GSW-vet', 'GSW', { overall: 85, age: 30, yearsInTeam: 4 });
  league.players.push(vet);
  t1.rosterIds.push(vet.id);
  const vetContract = mkContract(league, vet, 'GSW', [30_000_000, 31_500_000], { yearsRemaining: 2 });
  (vetContract as unknown as Record<string, unknown>).signedOn = '2027-08-01';
  assert.equal(contractFirstSeasonYear(league, vetContract), 2027);
  assert.deepEqual(
    contractSalaryRows(league, vetContract).map((r) => r.seasonLabel),
    ['2027-28', '2028-29'],
  );
  // 休賽期新簽（signedOn 在 2027 季例行賽結束日之後，salaryByYear[0] 為 2028-29 年薪）
  const fa = mkPlayer('GSW-fa', 'GSW', { overall: 80, age: 27, yearsInTeam: 0 });
  league.players.push(fa);
  t1.rosterIds.push(fa.id);
  const faContract = mkContract(league, fa, 'GSW', [15_000_000, 15_750_000, 16_500_000], { yearsRemaining: 3 });
  (faContract as unknown as Record<string, unknown>).signedOn = '2028-06-08';
  assert.equal(contractFirstSeasonYear(league, faContract), 2028);
  assert.deepEqual(
    contractSalaryRows(league, faContract).map((r) => r.seasonLabel),
    ['2028-29', '2029-30', '2030-31'],
  );
  assert.deepEqual(
    contractSalaryRows(league, faContract).map((r) => r.seasonYear),
    [2028, 2029, 2030],
  );
  // 薪資表頁：表頭仍為帳本賽季 2027-28；新簽者列從 2028-29 開始，既有者從 2027-28 開始
  const table = teamSalaryTable(league, 'GSW')!;
  assert.equal(table.seasonLabel, '2027-28');
  assert.deepEqual(
    table.players.find((p) => p.playerId === fa.id)!.rows.map((r) => r.seasonLabel),
    ['2028-29', '2029-30', '2030-31'],
  );
  assert.deepEqual(
    table.players.find((p) => p.playerId === vet.id)!.rows.map((r) => r.seasonLabel),
    ['2027-28', '2028-29'],
  );
  // 換季後（currentSeason=2028、phase='preseason'）：同一張新簽合約首年仍為 2028-29，
  // salaryByYear 未被移出（rollover 不遞減休賽期新簽），標籤與換季前一致
  const after = mkLeague([t1, t2], [], { userTeamId: 'GSW', seasonYear: 2028, phase: 'preseason', currentDate: '2028-10-01' });
  assert.equal(contractFirstSeasonYear(after, faContract), 2028);
  assert.deepEqual(
    contractSalaryRows(after, faContract).map((r) => r.seasonLabel),
    ['2028-29', '2029-30', '2030-31'],
  );
});

test('任務 1：真實流程——打完 2026-27 停在休賽期，談判標題 2027-28；新簽者列從 2027-28 開始；換季後不變', () => {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as unknown[]).filter(
    (p) => (p as { teamId: string | null }).teamId,
  );
  const league = buildLeagueFromRoster(
    structuredClone(players) as never,
    { seed: 1, deadMoney: data.deadMoney },
  );
  runFullSeason(league, createRng(7), { skipRollover: true });
  assert.equal(league.currentSeason, 2026);
  assert.equal(league.season.phase, 'offseason');
  assert.equal(negotiationSeasonLabel(league), '2027-28');
  // 既有合約（Curry）列仍從 2026-27 開始
  assert.deepEqual(
    contractSalaryRows(league, findContract(league, 'GSW-stephen-curry')!).map((r) => r.seasonLabel),
    ['2026-27', '2027-28', '2028-29'],
  );
  // 跑休賽期自動流程：新簽合約的列必須從 2027-28 開始
  const off = runOffseasonAuto(league, createRng(8));
  assert.equal(off.waitingForUser, false);
  assert.ok(off.freeAgency.signed > 0);
  const newSigned = league.contracts.filter(
    (c) => typeof c.signedOn === 'string' && c.signedOn >= '2027-04-01',
  );
  assert.ok(newSigned.length > 0, '休賽期應有新簽合約');
  for (const c of newSigned.slice(0, 5)) {
    assert.deepEqual(
      contractSalaryRows(league, c).map((r) => r.seasonLabel)[0],
      '2027-28',
      `${c.playerId} 新簽合約首年標籤應為 2027-28`,
    );
  }
  assert.equal(negotiationSeasonLabel(league), '2027-28');
  // 換季：談判標題與新簽者列維持 2027-28（salaryByYear 未被移出）
  completeOffseasonAndRollover(league, createRng(9));
  assert.equal(league.currentSeason, 2027);
  assert.equal(league.season.phase, 'preseason');
  assert.equal(negotiationSeasonLabel(league), '2027-28');
  for (const c of newSigned.slice(0, 5)) {
    assert.deepEqual(
      contractSalaryRows(league, c).map((r) => r.seasonLabel)[0],
      '2027-28',
      `${c.playerId} 換季後首年標籤仍為 2027-28`,
    );
  }
});
