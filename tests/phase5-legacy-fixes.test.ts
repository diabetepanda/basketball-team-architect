/**
 * 階段 5 遺留修復測試（任務一～三）。跑法：node --test tests/phase5-legacy-fixes.test.ts
 * - 任務一：合約年份標籤收斂為 contractYearLabels 唯一權威；2027-28 與 2028-29
 *   兩季的球員視窗、談判視窗、薪資表頁標籤皆從當季開始且與薪資陣列對齊。
 * - 任務二：Grimes 死錢三邊一致（異動紀錄、薪資表、規則模組）；選項年排除；
 *   Stretch 與非 Stretch 互斥、只寫一筆 entry。
 * - 任務三：listWaiverClaims（AI 認領統計的資料來源）與兩張表產生腳本。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { contractYearLabels } from '../src/lib/salary.ts';
import { teamPayroll } from '../src/lib/salary.ts';
import {
  contractSalaryRows,
  contractTotalSalary,
  negotiationOfferYearRows,
  optionYearIndex,
  playerContractView,
  teamSalaryTable,
} from '../src/lib/personnelUtil.ts';
import {
  buyoutPlayer,
  guaranteedYearsRemaining,
  listWaiverClaims,
  remainingGuaranteedSalary,
  resolveWaivers,
  waivePlayer,
  __clearWaiverStateForTests,
} from '../src/lib/waivers.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { rolloverSeason } from '../src/lib/rollover.ts';
import { findContract } from '../src/lib/personnelUtil.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';
import { renderTenSeasonTables } from '../scripts/phase5-ten-season-tables.ts';

// ------------------------------------------------------------------ 任務一

test('任務一：contractYearLabels 從指定季起算；count ≤ 0 回傳空陣列', () => {
  assert.deepEqual(contractYearLabels(2027, 2), ['2027-28', '2028-29']);
  assert.deepEqual(contractYearLabels(2028, 3), ['2028-29', '2029-30', '2030-31']);
  assert.deepEqual(contractYearLabels(2026, 1), ['2026-27']);
  assert.deepEqual(contractYearLabels(2027, 0), []);
  assert.deepEqual(contractYearLabels(2027, -2), []);
});

function curryLeague(seasonYear: number, salaries: number[]) {
  const t1 = mkTeam('GSW', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], {
    userTeamId: 'GSW',
    seasonYear,
    currentDate: `${seasonYear + 1}-06-15`,
  });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  const curry = mkPlayer('GSW-stephen-curry', 'GSW', { overall: 95, age: 39, yearsInTeam: 17 });
  league.players.push(curry);
  t1.rosterIds.push(curry.id);
  // Curry 真實合約（rollover 後的剩餘年薪）：2027-28 $55,700,000、
  // 2028-29 $60,156,000（球員選項年）。
  mkContract(league, curry, 'GSW', salaries, {
    yearsRemaining: salaries.length,
    playerOption: true,
    optionYear: '2028-29',
  });
  return { league, curry };
}

test('任務一：2027-28 球員視窗從 2027-28 開始、與薪資陣列對齊（Curry 案）', () => {
  const { league, curry } = curryLeague(2027, [55_700_000, 60_156_000]);
  const view = playerContractView(league, curry.id)!;
  assert.deepEqual(view.rows.map((r) => r.seasonLabel), ['2027-28', '2028-29']);
  assert.deepEqual(view.rows.map((r) => r.salary), [55_700_000, 60_156_000]);
  assert.deepEqual(view.rows.map((r) => r.seasonYear), [2027, 2028]);
  assert.equal(view.totalSalary, 115_856_000);
  // 薪資表頁同一球員亦從當季開始。
  const table = teamSalaryTable(league, 'GSW')!;
  const entry = table.players.find((p) => p.playerId === curry.id)!;
  assert.deepEqual(entry.rows.map((r) => r.seasonLabel), ['2027-28', '2028-29']);
  assert.deepEqual(entry.rows.map((r) => r.salary), [55_700_000, 60_156_000]);
  assert.equal(table.seasonLabel, '2027-28');
});

test('任務一：2028-29 球員視窗只剩選項年一列、標籤 2028-29（已過去的年度不顯示）', () => {
  const { league, curry } = curryLeague(2028, [60_156_000]);
  const view = playerContractView(league, curry.id)!;
  assert.deepEqual(view.rows.map((r) => r.seasonLabel), ['2028-29']);
  assert.deepEqual(view.rows.map((r) => r.salary), [60_156_000]);
  const table = teamSalaryTable(league, 'GSW')!;
  assert.deepEqual(
    table.players.find((p) => p.playerId === curry.id)!.rows.map((r) => r.seasonLabel),
    ['2028-29'],
  );
});

test('任務一：談判視窗報價預覽——自由球員報價從當季開始；續約延長報價從下季開始', () => {
  assert.deepEqual(
    negotiationOfferYearRows(2027, [50_000_000, 52_000_000]).map((r) => r.seasonLabel),
    ['2027-28', '2028-29'],
  );
  assert.deepEqual(
    negotiationOfferYearRows(2027, [50_000_000, 52_000_000]).map((r) => r.salary),
    [50_000_000, 52_000_000],
  );
  assert.deepEqual(
    negotiationOfferYearRows(2027, [50_000_000, 52_000_000], { startsNextSeason: true })
      .map((r) => r.seasonLabel),
    ['2028-29', '2029-30'],
  );
  assert.deepEqual(
    negotiationOfferYearRows(2028, [60_000_000], { startsNextSeason: true })
      .map((r) => r.seasonLabel),
    ['2029-30'],
  );
});

test('任務一：真實名單換季後 Curry 列從 2027-28 開始（rollover 實跑驗證）', () => {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as unknown[]).filter(
    (p) => (p as { teamId: string | null }).teamId,
  );
  const league = buildLeagueFromRoster(
    structuredClone(players) as never,
    { seed: 1, deadMoney: data.deadMoney },
  );
  const before = contractSalaryRows(league, findContract(league, 'GSW-stephen-curry')!);
  assert.deepEqual(before.map((r) => r.seasonLabel), ['2026-27', '2027-28', '2028-29']);
  assert.deepEqual(before.map((r) => r.salary), [62_587_158, 55_700_000, 60_156_000]);
  for (const g of league.games) {
    g.status = 'final';
    g.homeScore = 100;
    g.awayScore = 99;
  }
  rolloverSeason(league, createRng(7));
  assert.equal(league.currentSeason, 2027);
  const after = contractSalaryRows(league, findContract(league, 'GSW-stephen-curry')!);
  assert.deepEqual(after.map((r) => r.seasonLabel), ['2027-28', '2028-29']);
  assert.deepEqual(after.map((r) => r.salary), [55_700_000, 60_156_000]);
  const view = playerContractView(league, 'GSW-stephen-curry')!;
  assert.deepEqual(view.rows.map((r) => r.seasonLabel), ['2027-28', '2028-29']);
});

// ------------------------------------------------------------------ 任務二

const GRIMES_SALARIES = [13_953_489, 14_651_163, 15_348_837, 16_046_511];
const GRIMES_GUARANTEED_TOTAL = 43_953_489; // 前三年加總（研究檔 guaranteedTotal）

function grimesLeague(opts: { optionExercised?: boolean; teamOption?: boolean } = {}) {
  const t1 = mkTeam('LAL', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'LAL', seasonYear: 2026 });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  const grimes = mkPlayer('LAL-quentin-grimes', 'LAL', { overall: 78, age: 26, yearsInTeam: 0 });
  league.players.push(grimes);
  t1.rosterIds.push(grimes.id);
  const contract = mkContract(league, grimes, 'LAL', GRIMES_SALARIES, {
    yearsRemaining: 4,
    guaranteed: [true, true, true, true],
    playerOption: opts.teamOption !== true,
    teamOption: opts.teamOption === true,
    optionYear: '2029-30',
    optionExercised: opts.optionExercised ?? false,
  });
  return { league, t1, grimes, contract };
}

test('任務二：Grimes 合約總額為 $60M（salaryByYear 加總），不是首年 × 4 年的 $55,813,956', () => {
  const { contract } = grimesLeague();
  assert.equal(contractTotalSalary(contract), 60_000_000);
  assert.equal(GRIMES_SALARIES[0] * 4, 55_813_956, '首年 × 4 年正是使用者回報的 $55.8M 附近，屬錯誤算法');
});

test('任務二：Grimes 案三邊一致——死錢基礎 $43,953,489、每年 $14,651,163、共 3 年', () => {
  const { league, t1, grimes } = grimesLeague();
  // 規則模組：剩餘保障薪資排除未執行的球員選項年。
  assert.equal(
    remainingGuaranteedSalary(findContract(league, grimes.id)!, '2027-06-15', 2026),
    GRIMES_GUARANTEED_TOTAL,
  );
  assert.equal(
    guaranteedYearsRemaining(findContract(league, grimes.id)!, '2027-06-15', 2026),
    3,
  );
  assert.equal(optionYearIndex(findContract(league, grimes.id)!, 2026), 3);
  const r = waivePlayer(league, grimes.id, { viaWaivers: true, rng: createRng(1) });
  assert.equal(r.ok, true, r.violations.join('；'));
  assert.equal(r.deadMoneyTotal, GRIMES_GUARANTEED_TOTAL);
  assert.equal(r.deadMoneyPerYear, 14_651_163);
  assert.equal(r.deadMoneySeasons, 3);
  // 薪資表頁：死錢清單只有一筆、當年認列 $14,651,163；teamPayroll 口徑一致。
  const list = t1.deadMoney ?? [];
  assert.equal(list.length, 1, '裁員只寫一筆死錢 entry');
  assert.equal(list[0].amount, 14_651_163);
  assert.equal(list[0].seasonsRemaining, 3);
  const payroll = teamPayroll(t1, league.players.filter((p) => p.teamId === 'LAL'), 2026);
  assert.equal(payroll.deadMoney, 14_651_163);
  // 薪資表頁資料：死錢列標籤從當季開始、共 3 年。
  const table = teamSalaryTable(league, 'LAL')!;
  assert.equal(table.deadMoney.length, 1);
  assert.deepEqual(table.deadMoney[0].seasonLabels, ['2026-27', '2027-28', '2028-29']);
  // 異動紀錄：描述同時寫明當年金額與剩餘總額；欄位保留兩數。
  const txn = league.transactions.find(
    (t) => t.type === 'waive' && t.playerIds.includes(grimes.id),
  )!;
  assert.ok(txn, '應有裁員異動紀錄');
  assert.ok(txn.description.includes('死錢 $14,651,163／年'), txn.description);
  assert.ok(txn.description.includes('剩餘總額 $43,953,489'), txn.description);
  assert.ok(txn.description.includes('共 3 年'), txn.description);
  assert.equal(txn.annualDeadMoney, 14_651_163);
  assert.equal(txn.totalDeadMoney, GRIMES_GUARANTEED_TOTAL);
  __clearWaiverStateForTests(league);
});

test('任務二：選項已執行時選項年計入死錢（Grimes 總額回升為 $60M、每年 $15M、共 4 年）', () => {
  const { league, grimes } = grimesLeague({ optionExercised: true });
  assert.equal(
    remainingGuaranteedSalary(findContract(league, grimes.id)!, '2027-06-15', 2026),
    60_000_000,
  );
  const r = waivePlayer(league, grimes.id, { viaWaivers: true, rng: createRng(1) });
  assert.equal(r.deadMoneyTotal, 60_000_000);
  assert.equal(r.deadMoneyPerYear, 15_000_000);
  assert.equal(r.deadMoneySeasons, 4);
  __clearWaiverStateForTests(league);
});

test('任務二：球隊選項年同理——未執行不計入死錢；已執行才計', () => {
  const { league, grimes } = grimesLeague({ teamOption: true });
  assert.equal(optionYearIndex(findContract(league, grimes.id)!, 2026), 3);
  assert.equal(
    remainingGuaranteedSalary(findContract(league, grimes.id)!, '2027-06-15', 2026),
    GRIMES_GUARANTEED_TOTAL,
  );
  const r = waivePlayer(league, grimes.id, { viaWaivers: true, rng: createRng(1) });
  assert.equal(r.deadMoneyTotal, GRIMES_GUARANTEED_TOTAL);
  assert.equal(r.deadMoneySeasons, 3);
  __clearWaiverStateForTests(league);

  const exercised = grimesLeague({ teamOption: true, optionExercised: true });
  assert.equal(
    remainingGuaranteedSalary(
      findContract(exercised.league, exercised.grimes.id)!,
      '2027-06-15',
      2026,
    ),
    60_000_000,
  );
  __clearWaiverStateForTests(exercised.league);
});

test('任務二：選項年已過去／無選項時不排除任何年份', () => {
  const { league, grimes } = grimesLeague();
  // 2030 季看 2029-30 的選項年：已過去（索引 −1），不在剩餘年薪內，索引為 null。
  // （2027 季時選項年仍在剩餘年薪內——索引 2，仍須排除，不是「已過去」。）
  assert.equal(optionYearIndex(findContract(league, grimes.id)!, 2030), null);
  assert.equal(optionYearIndex(findContract(league, grimes.id)!, 2027), 2);
  const plain = mkLeague([mkTeam('T1', [])], [], { seasonYear: 2026 });
  const p = mkPlayer('plain', 'T1', { overall: 75, age: 27 });
  plain.players.push(p);
  plain.teams[0].rosterIds.push(p.id);
  const c = mkContract(plain, p, 'T1', [10_000_000, 11_000_000], { yearsRemaining: 2 });
  assert.equal(optionYearIndex(c, 2026), null);
  assert.equal(remainingGuaranteedSalary(c, '2027-06-15', 2026), 21_000_000);
  __clearWaiverStateForTests(league);
});

test('任務二：Stretch 與非 Stretch 互斥、只寫一筆 entry（Grimes 案）', () => {
  // 非 Stretch：一筆，每年 $14,651,163、共 3 年。
  const plain = grimesLeague();
  const r = waivePlayer(plain.league, plain.grimes.id, { viaWaivers: true, rng: createRng(1) });
  assert.equal(r.deadMoneySeasons, 3);
  assert.equal((plain.t1.deadMoney ?? []).length, 1);
  __clearWaiverStateForTests(plain.league);

  // Stretch：一筆，攤成 2×3+1＝7 年，每年 floor(43,953,489/7)＝$6,279,069。
  const stretched = grimesLeague();
  const rs = waivePlayer(stretched.league, stretched.grimes.id, {
    stretch: true,
    viaWaivers: true,
    rng: createRng(1),
  });
  assert.equal(rs.deadMoneyTotal, GRIMES_GUARANTEED_TOTAL);
  assert.equal(rs.deadMoneyPerYear, Math.floor(GRIMES_GUARANTEED_TOTAL / 7));
  assert.equal(rs.deadMoneyPerYear, 6_279_069);
  assert.equal(rs.deadMoneySeasons, 7);
  assert.equal((stretched.t1.deadMoney ?? []).length, 1, 'Stretch 只寫一筆 entry');
  assert.equal((stretched.t1.deadMoney ?? [])[0].amount, 6_279_069);
  assert.equal((stretched.t1.deadMoney ?? [])[0].seasonsRemaining, 7);
  const txn = stretched.league.transactions.find(
    (t) => t.type === 'waive' && t.playerIds.includes(stretched.grimes.id),
  )!;
  assert.ok(txn.description.includes('Stretch 攤提'), txn.description);
  assert.equal(txn.annualDeadMoney, 6_279_069);
  assert.equal(txn.totalDeadMoney, GRIMES_GUARANTEED_TOTAL);
  __clearWaiverStateForTests(stretched.league);
});

test('任務二：買斷亦排除未執行的選項年、只寫一筆死錢 entry', () => {
  const { league, t1, grimes } = grimesLeague();
  const r = buyoutPlayer(league, grimes.id, 0, {});
  assert.equal(r.ok, true, r.violations.join('；'));
  assert.equal(r.accepted, true, r.reason);
  assert.equal(r.buyoutAmount, GRIMES_GUARANTEED_TOTAL);
  assert.equal((t1.deadMoney ?? []).length, 1);
  assert.equal((t1.deadMoney ?? [])[0].amount, 14_651_163);
  assert.equal((t1.deadMoney ?? [])[0].seasonsRemaining, 3);
  const txn = league.transactions.find(
    (t) => t.type === 'buyout' && t.playerIds.includes(grimes.id),
  )!;
  assert.ok(txn.description.includes('死錢 $14,651,163／年'), txn.description);
  assert.equal(txn.annualDeadMoney, 14_651_163);
  assert.equal(txn.totalDeadMoney, GRIMES_GUARANTEED_TOTAL);
});

// ------------------------------------------------------------------ 任務三

test('任務三：listWaiverClaims 回傳 AI 認領的球員、原隊、認領隊與承接合約', () => {
  const t1 = mkTeam('T1', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  const p = mkPlayer('T1-star-claim', 'T1', { overall: 84, age: 28, yearsInTeam: 4 });
  league.players.push(p);
  t1.rosterIds.push(p.id);
  mkContract(league, p, 'T1', [5_000_000, 5_250_000], { yearsRemaining: 2 });
  const w = waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  assert.equal(w.ok, true, w.violations.join('；'));
  assert.deepEqual(listWaiverClaims(league), [], '認領前尚無紀錄');
  const cleared = resolveWaivers(league, { date: '2027-06-16', rng: createRng(1) });
  assert.deepEqual(cleared, [], '被認領者不進期滿結算');
  const claims = listWaiverClaims(league);
  assert.equal(claims.length, 1);
  assert.equal(claims[0].playerId, p.id);
  assert.equal(claims[0].waivedByTeamId, 'T1');
  assert.equal(claims[0].claimedByTeamId, 'T2');
  assert.equal(claims[0].firstYearSalary, 5_000_000);
  assert.equal(claims[0].yearsRemaining, 2);
  __clearWaiverStateForTests(league);
});

test('任務三：兩張表產生腳本——表一含薪資帽與佔比、表二含去向／年薪／年限／回原隊；真實對照行正確', () => {
  const fixture = {
    generatedAt: '2026-12-09T00:00:00.000Z',
    seeds: [1, 2],
    seasons: [
      {
        season: 2026,
        cap: 164_961_000,
        overTaxTeams: ['A', 'B'],
        belowFloorTeams: [],
        realBandComparison: [
          { band: '93+', n: 10, median: 50_105_628, medianCapPct: 30.4, realMedian2026_27: 50_105_628, realMedianCapPct: 30.4 },
          { band: '85-89', n: 20, median: 39_500_000, medianCapPct: 23.9, realMedian2026_27: 40_160_643, realMedianCapPct: 24.3 },
          { band: '80-84', n: 30, median: 19_500_000, medianCapPct: 11.8, realMedian2026_27: 19_506_097, realMedianCapPct: 11.8 },
          { band: '76-79', n: 40, median: 6_800_000, medianCapPct: 4.1, realMedian2026_27: 6_822_000, realMedianCapPct: 4.1 },
          { band: '72-75', n: 50, median: 3_600_000, medianCapPct: 2.2, realMedian2026_27: 3_688_320, realMedianCapPct: 2.2 },
          { band: '68-71', n: 60, median: 2_500_000, medianCapPct: 1.5, realMedian2026_27: 2_743_309, realMedianCapPct: 1.7 },
        ],
        offseason: {
          shortfallDistributed: [{ teamId: 'C', total: 10_000_000 }],
          topFreeAgents: [
            { playerId: 'giannis antetokounmpo', overall: 97, age: 31, fromTeamId: 'MIL', expectedSalary: 52_000_000, signedTeamId: 'MIA', firstYearSalary: 52_600_000, years: 4, firstWave: true, renewed: false, returnedToOriginal: false, destination: 'contender' },
            { playerId: 'unsigned-star', overall: 90, age: 30, fromTeamId: 'XXX', expectedSalary: 50_000_000, signedTeamId: null, firstYearSalary: null, years: null, firstWave: false, renewed: false, returnedToOriginal: false, destination: 'unsigned' },
          ],
          starRetention: { expiring: 5, retained: 4, left: 1 },
        },
        waiverClaims: { count: 0, claims: [] },
      },
    ],
    aggregate: {
      totalViolations: 0,
      topFreeAgentDestinations10Seasons: { contender: 1, other: 0, capSpace: 0, unsigned: 1 },
      topFreeAgentsSigned: 1,
      topFreeAgentsTotal: 2,
      topFreeAgentsFirstWaveSigned: 1,
      topFreeAgentsAvgActualVsExpectedPct: 101,
      shortfallDistributedTeams10Seasons: 1,
      shortfallDistributedTotalUsd: 10_000_000,
      shortfallStillBelowTeams10Seasons: 0,
      starRetention10Seasons: { expiring: 5, retained: 4, rate: 80 },
      saveSizeMB: { afterSeason1: 2.14, afterSeason10: 2.14, growthPerSeasonMB: 0 },
      waiverClaims10Seasons: { total: 0, perSeason: [0] },
    },
  };
  const md = renderTenSeasonTables(fixture as never);
  assert.ok(md.includes('| 2026 | $165.0M | $50.1M（30.4%） | $39.5M（23.9%） |'), md);
  assert.ok(md.includes('2026 年真實中位數對照（BRef）：93+ $50.1M（30.4%）'), md);
  assert.ok(!md.includes('93+ 0.1M'), '手寫版被截斷的對照行不得再出現');
  assert.ok(md.includes('### 2026（超稅 2 隊，低於底線 0 隊，補發 1 隊共 $10.0M）'), md);
  assert.ok(md.includes('| giannis antetokounmpo | 97 | MIA | $52.6M | 4 年 | contender | 否 |'), md);
  assert.ok(md.includes('| unsigned-star | 90 | 未簽 | — | — | unsigned | 否 |'), md);
  assert.ok(md.includes('讓渡認領：0 人'), md);
});

test('任務三：兩張表產生腳本可讀既有 phase4c 結果檔、格式與手寫版一致', () => {
  const results = JSON.parse(readFileSync('scripts/phase4c-ten-season-results.json', 'utf8'));
  const md = renderTenSeasonTables(results);
  assert.equal(results.seasons.length, 10);
  assert.ok(md.includes('| 2026 | $165.0M | $50.1M（30.4%） |'), md);
  assert.ok(md.includes('| 2035 | $303.3M | $85.9M（28.3%） |'), md);
  assert.ok(md.includes('### 2026（超稅 12 隊，低於底線 1 隊，補發 3 隊共 $68.6M）'), md);
  // 腳本以結果檔的 playerId 為球員欄（手寫版用顯示名，同一列、標示不同）。
  assert.ok(md.includes('| MIA-giannis-antetokounmpo | 97 | MIA | $52.6M | 4 年 | contender | 是 |'), md);
  assert.ok(md.includes('明星留人：156/185（84.3%）'), md);
  assert.ok(md.includes('讓渡認領：—（結果檔無 waiverClaims 欄位，舊版連跑未統計）'), md);
});
