/** 階段 7 遺留修復測試：新遊戲重置、夏季聯賽資格、選秀結果潛力區間、
 * 奢侈稅門檻（超稅續約＋底線溢價年限）、保護條款校準資料。
 * 跑法：node --test tests/phase7-fixes.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { isSummerLeagueEligible, runSummerLeague } from '../src/lib/rookieContracts.ts';
import { runDraftPhase, summerLeagueLineForPlayer } from '../src/lib/draft.ts';
import {
  aiTeamsMakeOffers,
  aiFillRosters,
  processExpiringContracts,
  __clearOffseasonStateForTests,
} from '../src/lib/offseason.ts';
import { createFreeAgencyState, expectedSalary, generateReplacementFreeAgents, __clearFreeAgencyStateForTests } from '../src/lib/freeAgency.ts';
import { generateDraftClass } from '../src/lib/draftProspects.ts';
import { findContract } from '../src/lib/personnelUtil.ts';
import { midLevelAmount, minSalaryLineForSeason, teamPayroll } from '../src/lib/salary.ts';
import { fillRoster } from './phase4-helpers.ts';
import { buildThirtyTeamLeague } from './phase6-helpers.ts';
import { mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';
import type { League, Player } from '../src/types.ts';

function loadRosterPlayers(): Player[] {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  return (data.players as Player[]).filter((p) => p.teamId);
}

// ------------------------------------------------------------------ 任務 5：新遊戲重置

test('新遊戲：LAL／BOS／OKC 各開一次，皆為全新 2026-27 季前', () => {
  for (const teamId of ['LAL', 'BOS', 'OKC']) {
    const league = buildLeagueFromRoster(structuredClone(loadRosterPlayers()), { seed: 1, userTeamId: teamId });
    assert.equal(league.currentSeason, 2026);
    assert.equal(league.season.year, 2026);
    assert.equal(league.season.id, '2026-27');
    assert.equal(league.season.phase, 'preseason', `${teamId} 新遊戲階段應為季前`);
    assert.equal(league.season.currentDate, '2026-10-20', '開季日前一天');
    assert.deepEqual(league.season.standings, {});
    assert.equal(league.season.championTeamId, null);
    assert.deepEqual(league.prospects, [], '當年選秀池未生成');
    assert.deepEqual(league.seasonHistory, []);
    assert.deepEqual(league.games, []);
    assert.deepEqual(league.transactions, []);
    assert.equal(league.draftHistory, undefined, '上一季歷史不殘留');
    assert.equal(league.draftLottery, undefined);
    assert.equal(league.draftState, undefined);
    assert.equal(league.userTeamId, teamId);
  }
});

test('新遊戲：同一隊 LAL 連開兩次，第二次仍為全新 2026-27 季前', () => {
  const players = loadRosterPlayers();
  const first = buildLeagueFromRoster(structuredClone(players), { seed: 1, userTeamId: 'LAL' });
  // 模擬第一次遊戲打到 2027-28 的殘留狀態（panda 回報：LAL 重開有一次沒重置）。
  first.currentSeason = 2027;
  first.season.year = 2027;
  first.season.id = '2027-28';
  first.season.currentDate = '2027-10-20';
  first.season.phase = 'regular';
  first.season.standings = { LAL: { wins: 50, losses: 32 } };
  first.season.championTeamId = 'LAL';
  first.prospects = [{ id: 'old-prospect' } as never];
  first.seasonHistory = [{ season: 2026, championTeamId: 'LAL' } as never];
  first.games = [{ id: 'old-game' } as never];
  first.transactions = [{ id: 'old-txn' } as never];
  first.growthReports = [{ season: 2026, entries: [] } as never];
  // 同一隊、同一份名單陣列再開一次：不得殘留第一次的任何賽季狀態。
  const second = buildLeagueFromRoster(players, { seed: 1, userTeamId: 'LAL' });
  assert.equal(second.currentSeason, 2026);
  assert.equal(second.season.year, 2026);
  assert.equal(second.season.id, '2026-27');
  assert.equal(second.season.phase, 'preseason', '同一隊重開仍須為季前');
  assert.equal(second.season.currentDate, '2026-10-20');
  assert.deepEqual(second.season.standings, {});
  assert.equal(second.season.championTeamId, null);
  assert.deepEqual(second.prospects, []);
  assert.deepEqual(second.seasonHistory, []);
  assert.deepEqual(second.games, []);
  assert.deepEqual(second.transactions, []);
  assert.deepEqual(second.growthReports ?? [], [], '成長報告不得殘留');
  // 球員能力值與名單檔一致（第一次遊戲的成長／傷病不得滲入新遊戲）。
  const rosterById = new Map(loadRosterPlayers().map((p) => [p.id, p.overall]));
  for (const p of second.players) {
    assert.equal(p.overall, rosterById.get(p.id), `${p.name} 新遊戲 Overall 應與名單檔一致`);
  }
  assert.equal(first.currentSeason, 2027, '舊聯盟物件本身不被新遊戲改動');
});

test('新遊戲：舊聯盟打到 2027-28 後再開新遊戲，舊狀態不殘留', () => {
  const players = loadRosterPlayers();
  const old = buildLeagueFromRoster(structuredClone(players), { seed: 1, userTeamId: 'LAL' });
  // 模擬舊遊戲打到 2027-28 的殘留狀態（不跑完整季，改以狀態變造驗證隔離性）。
  old.currentSeason = 2027;
  old.season.year = 2027;
  old.season.id = '2027-28';
  old.season.currentDate = '2027-10-20';
  old.season.phase = 'regular';
  old.season.standings = { LAL: { wins: 50, losses: 32 } };
  old.season.championTeamId = 'LAL';
  old.prospects = [{ id: 'old-prospect' } as never];
  old.seasonHistory = [{ season: 2026, championTeamId: 'LAL' } as never];
  old.games = [{ id: 'old-game' } as never];
  // 同一份名單陣列（不重新 clone）再開新遊戲：輸入變造也不得污染新聯盟。
  const fresh = buildLeagueFromRoster(players, { seed: 1, userTeamId: 'LAL' });
  assert.equal(fresh.currentSeason, 2026);
  assert.equal(fresh.season.phase, 'preseason');
  assert.equal(fresh.season.currentDate, '2026-10-20');
  assert.deepEqual(fresh.season.standings, {});
  assert.equal(fresh.season.championTeamId, null);
  assert.deepEqual(fresh.prospects, []);
  assert.deepEqual(fresh.seasonHistory, []);
  assert.deepEqual(fresh.games, []);
  assert.equal(old.currentSeason, 2027, '舊聯盟物件本身不被新遊戲改動');
});

test('新遊戲：開局球隊定位真的按輪替前 8 人 Overall 推算（非全 competitive）', () => {
  const league = buildLeagueFromRoster(structuredClone(loadRosterPlayers()), { seed: 1 });
  const phases = new Map<string, number>();
  for (const t of league.teams) phases.set(t.phase, (phases.get(t.phase) ?? 0) + 1);
  // 死碼 bug 的症狀是 30 隊全 competitive；修後應有分布。注意：真實名單
  // 最弱隊輪替前 8 人平均 Overall 仍有 78.9（≥76 門檻），故開局無重建隊——
  // rebuilding 桶在開局本來就不可達，不強求。
  assert.ok(phases.size >= 2, `開局定位應有多種，實際 ${JSON.stringify([...phases])}`);
  assert.ok((phases.get('contender') ?? 0) > 0, `應有爭冠隊，實際 ${JSON.stringify([...phases])}`);
  assert.ok((phases.get('competitive') ?? 0) < 30, '不應 30 隊全是中段（舊死碼 bug）');
});

// ------------------------------------------------------------------ 任務 3：夏季聯賽資格

function slLeague(): { league: League; teamId: string } {
  const team = mkTeam('T1', []);
  const league = mkLeague([team], [], { seasonYear: 2027, currentDate: '2027-08-10', phase: 'summerLeague', userTeamId: 'T1' });
  return { league, teamId: 'T1' };
}

test('夏季聯賽資格：本屆新秀可、第二年首輪可、主力與老將不可', () => {
  const { league } = slLeague();
  const team = league.teams[0]!;
  const mk = (id: string, opts: { overall: number; age: number; draftYear: number | null; yearsInTeam?: number }): Player => {
    const p = mkPlayer(id, 'T1', { overall: opts.overall, age: opts.age, draftYear: opts.draftYear, yearsInTeam: opts.yearsInTeam ?? 0 });
    league.players.push(p);
    team.rosterIds.push(p.id);
    return p;
  };
  // 本屆新秀（級距 4 年約）：可
  const rookie = mk('sl-rookie', { overall: 70, age: 19, draftYear: 2027 });
  mkContract(league, rookie, 'T1', [5_000_000, 5_000_000, 5_000_000, 5_000_000], { yearsRemaining: 4, type: 'rookieScale' });
  // 第二年首輪（級距剩 3 年）：可（合約第 2 年內）
  const soph = mk('sl-soph', { overall: 72, age: 20, draftYear: 2026 });
  mkContract(league, soph, 'T1', [5_000_000, 5_000_000, 5_000_000], { yearsRemaining: 3, type: 'rookieScale' });
  // 主力（Wembanyama 式：22 歲 96 分）：不可
  const star = mk('sl-star', { overall: 96, age: 22, draftYear: 2023 });
  mkContract(league, star, 'T1', [40_000_000, 40_000_000, 40_000_000], { yearsRemaining: 3 });
  // 邊緣年輕球員（年資 3 年、79 分、剩 2 年約）：可
  const edge = mk('sl-edge', { overall: 79, age: 24, draftYear: 2024, yearsInTeam: 3 });
  mkContract(league, edge, 'T1', [5_000_000, 5_000_000], { yearsRemaining: 2 });
  // 80 分先發水準：不可
  const starter = mk('sl-starter', { overall: 80, age: 24, draftYear: 2024, yearsInTeam: 3 });
  mkContract(league, starter, 'T1', [5_000_000, 5_000_000], { yearsRemaining: 2 });
  // 老將（年資 7 年）：不可
  const vet = mk('sl-vet', { overall: 75, age: 30, draftYear: 2020, yearsInTeam: 7 });
  mkContract(league, vet, 'T1', [5_000_000, 5_000_000], { yearsRemaining: 2 });
  // 非級距、剩 3 年約的第三年球員：不可（年資 3 年且剩 3 年）
  const longDeal = mk('sl-long', { overall: 74, age: 23, draftYear: 2024, yearsInTeam: 3 });
  mkContract(league, longDeal, 'T1', [8_000_000, 8_000_000, 8_000_000], { yearsRemaining: 3 });
  // 第二年球員拿 4 年標準約（真實名單寫法，非 rookieScale）：可
  const stdRookie = mk('sl-std', { overall: 73, age: 20, draftYear: 2026, yearsInTeam: 1 });
  mkContract(league, stdRookie, 'T1', [5_000_000, 5_000_000, 5_000_000, 5_000_000], { yearsRemaining: 4 });
  // 未選秀年輕球員（無選秀年、在隊 0 年、21 歲）：可
  const undrafted = mk('sl-und', { overall: 70, age: 21, draftYear: null, yearsInTeam: 0 });
  mkContract(league, undrafted, 'T1', [2_000_000], { yearsRemaining: 1 });

  assert.equal(isSummerLeagueEligible(league, rookie, 2027), true, '本屆新秀應可參加');
  assert.equal(isSummerLeagueEligible(league, soph, 2027), true, '第二年首輪應可參加');
  assert.equal(isSummerLeagueEligible(league, star, 2027), false, '96 分主力絕不能出現');
  assert.equal(isSummerLeagueEligible(league, edge, 2027), true, '79 分邊緣年輕球員可參加');
  assert.equal(isSummerLeagueEligible(league, starter, 2027), false, '80 分先發水準不可參加');
  assert.equal(isSummerLeagueEligible(league, vet, 2027), false, '年資 7 年老將不可參加');
  assert.equal(isSummerLeagueEligible(league, longDeal, 2027), false, '第三年且剩 3 年約者不可參加');
  assert.equal(isSummerLeagueEligible(league, stdRookie, 2027), true, '第二年球員拿 4 年標準約仍可參加');
  assert.equal(isSummerLeagueEligible(league, undrafted, 2027), true, '未選秀年輕球員可參加');
});

test('夏季聯賽實跑：數據行只含符合資格者，主力不在內', () => {
  const { league } = buildThirtyTeamLeague();
  // 每隊 5 名合成球員改標為本屆新秀（可參加），另加一名 96 分主力（不可參加）。
  for (const p of league.players) p.draftYear = 2027;
  const star = mkPlayer('T01-STAR', 'T01', { overall: 96, age: 22, draftYear: 2023 });
  league.players.push(star);
  league.teams[0]!.rosterIds.push(star.id);
  mkContract(league, star, 'T01', [40_000_000, 40_000_000], { yearsRemaining: 2 });
  const result = runSummerLeague(league, 2027, createRng(78), { date: '2027-08-10' });
  assert.ok(result.lines.length > 0);
  assert.ok(!result.lines.some((l) => l.playerId === 'T01-STAR'), '96 分主力不得出現在夏季聯賽數據');
  assert.ok(result.lines.every((l) => {
    const p = league.players.find((x) => x.id === l.playerId)!;
    return isSummerLeagueEligible(league, p, 2027);
  }), '所有數據行球員皆須符合資格');
});

// ------------------------------------------------------------------ 任務 4：選秀結果潛力區間＋夏季聯賽數據查詢

test('選秀結果：每順位皆有 potentialRange（估計值＋整數區間，與其他頁面一致）', () => {
  const { league } = buildThirtyTeamLeague();
  const out = runDraftPhase(league, createRng(2027));
  assert.equal(out.result.results.length, 60);
  for (const r of out.result.results) {
    assert.ok(Array.isArray(r.potentialRange), `第 ${r.pick} 順位缺 potentialRange`);
    assert.equal(r.potentialRange.length, 2);
    assert.ok(Number.isInteger(r.potentialRange[0]) && Number.isInteger(r.potentialRange[1]), '區間須為整數');
    assert.equal(r.potentialRange[0] <= r.estimatedPotential, true, '區間下端 ≤ 估計值');
    assert.equal(r.estimatedPotential <= r.potentialRange[1], true, '估計值 ≤ 區間上端');
  }
});

test('球員視窗夏季聯賽查詢：最近一屆有數據、沒打過回傳 null', () => {
  const league = mkLeague([], [], { seasonYear: 2029 });
  league.draftHistory = [
    {
      year: 2027, date: '2027-06-26',
      lottery: {} as never, results: [],
      summerLeague: [{ playerId: 'p-rook', teamId: 'T1', games: 5, ppg: 20.1, rpg: 5, apg: 4 }],
    },
    {
      year: 2028, date: '2028-06-26',
      lottery: {} as never, results: [],
      summerLeague: [{ playerId: 'p-rook', teamId: 'T1', games: 4, ppg: 18.2, rpg: 6, apg: 5 }],
    },
  ];
  const line = summerLeagueLineForPlayer(league, 'p-rook');
  assert.ok(line, '應查到數據');
  assert.equal(line!.ppg, 18.2, '應取最近一屆（2028）');
  assert.equal(summerLeagueLineForPlayer(league, 'p-nobody'), null, '沒打過夏季聯賽者回傳 null');
});

// ------------------------------------------------------------------ 任務 2：奢侈稅門檻

test('超稅隊續約：Overall 80 中段放走、Overall 88 球星續留', () => {
  const t1 = mkTeam('T1', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { seasonYear: 2026, currentDate: '2027-06-20', phase: 'offseason', userTeamId: 'T1' });
  // T2 灌薪資到超稅線以上（14 人 × $16M＝$224M＞$200.4M）
  for (let i = 0; i < 14; i++) {
    const p = mkPlayer(`t2-filler-${i}`, 'T2', { overall: 74, age: 28, yearsInTeam: 4 });
    league.players.push(p);
    t2.rosterIds.push(p.id);
    mkContract(league, p, 'T2', [16_000_000, 16_000_000], { yearsRemaining: 2 });
  }
  const mid = mkPlayer('t2-mid', 'T2', { overall: 80, age: 27, yearsInTeam: 4, draftYear: 2022 });
  league.players.push(mid);
  t2.rosterIds.push(mid.id);
  const midContract = mkContract(league, mid, 'T2', [12_000_000], { yearsRemaining: 1 });
  const star = mkPlayer('t2-star', 'T2', { overall: 88, age: 27, yearsInTeam: 4, draftYear: 2018 });
  // draftYear 2018（8 年資歷、頂薪上限 30% 帽）而非 2022：4 年資歷者頂薪
  // 上限僅 25% 帽，88 分要價會頂到上限被 negotiateExtension 擋下，與門檻無關。
  league.players.push(star);
  t2.rosterIds.push(star.id);
  const starContract = mkContract(league, star, 'T2', [30_000_000], { yearsRemaining: 1 });
  // 兩人皆為完整 Bird 權利（4 年在隊）：mkContract 產生的合成合約會把
  // birdRights 蓋成 'none'（birdYears 預設 0），須手動還原，否則續約會
  // 走 capSpace、超帽球隊本來就續不成，測不到門檻本身。
  (midContract as unknown as Record<string, unknown>).birdRights = 'full';
  (starContract as unknown as Record<string, unknown>).birdRights = 'full';

  const r = processExpiringContracts(league, createRng(11));
  assert.ok(!r.decisions.some((d) => d.playerId === 't2-mid' && d.action === 'reSign'), '超稅隊 80 分中段不應 Bird 續約');
  assert.ok(r.newFreeAgents.some((f) => f.playerId === 't2-mid'), '80 分中段應放走進自由市場');
  assert.equal(mid.teamId, null);
  assert.ok(r.decisions.some((d) => d.playerId === 't2-star' && d.action === 'reSign'), '超稅隊 88 分球星仍應續留');
  assert.equal(star.teamId, 'T2');
  __clearOffseasonStateForTests(league);
});

test('底線溢價：首年高於要價 1.3 倍者只簽 1 年', () => {
  const t1 = mkTeam('T1', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { seasonYear: 2026, currentDate: '2027-07-01', phase: 'offseason', userTeamId: 'T1' });
  // T1 滿薪（玩家隊，AI 不出價）；T2 薪資 $130M，低於最低薪資線 $148.5M
  for (let i = 0; i < 14; i++) {
    const p = mkPlayer(`t1-filler-${i}`, 'T1', { overall: 74, age: 28, yearsInTeam: 4 });
    league.players.push(p);
    t1.rosterIds.push(p.id);
    mkContract(league, p, 'T1', [14_000_000, 14_000_000], { yearsRemaining: 2 });
  }
  for (let i = 0; i < 13; i++) {
    const p = mkPlayer(`t2-filler-${i}`, 'T2', { overall: 70, age: 26, yearsInTeam: 3 });
    league.players.push(p);
    t2.rosterIds.push(p.id);
    mkContract(league, p, 'T2', [10_000_000, 10_000_000], { yearsRemaining: 2 });
  }
  const fa = mkPlayer('fa-mid', null, { overall: 77, age: 28, draftYear: 2020, pool: 'freeAgent' });
  league.players.push(fa);
  const state = createFreeAgencyState(league, { rng: createRng(12) });
  const results = aiTeamsMakeOffers(state, league, createRng(12));
  const offer = (state.offers['fa-mid'] ?? []).find((o) => o.teamId === 'T2');
  assert.ok(offer, '低於底線的 T2 應對中段自由球員出價');
  assert.ok(results.some((x) => x.teamId === 'T2' && x.playerId === 'fa-mid' && x.ok), '報價應成功登記');
  const asking = state.players['fa-mid']!.askingSalary;
  assert.ok((offer!.annualSalaries[0] ?? 0) > Math.round(asking * BALANCE.salary.floorPremiumPct), '本例應為底線溢價報價');
  assert.equal(offer!.years, 1, `底線溢價報價只簽 1 年，實際 ${offer!.years} 年`);
  assert.equal(offer!.annualSalaries.length, 1);
  __clearFreeAgencyStateForTests(league);
  __clearOffseasonStateForTests(league);
});

// ------------------------------------------------------------------ 階段 7 收尾：補滿溢價單張上限

test('補滿溢價單張有上限：缺口大、名額少時底薪球員不再拿到 $42.5M 大約', () => {
  const t1 = mkTeam('T1', [], { wins: 41, losses: 41 });
  const t2 = mkTeam('T2', [], { wins: 41, losses: 41 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 70);
  fillRoster(league, t2, 14, 70); // T2：14 人 × $1.27M ≈ $17.8M，距底線缺口約 $130M，只剩 1 個名額
  const fa = mkPlayer('fa-cheap', null, { overall: 60, age: 25, pool: 'freeAgent' });
  league.players.push(fa);
  const faState = createFreeAgencyState(league, { rng: createRng(1) });
  const asking = faState.players['fa-cheap']!.askingSalary;
  const floor = minSalaryLineForSeason(2026);
  const before = teamPayroll(t2, league.players.filter((p) => p.teamId === 'T2'), 2026).payroll;
  assert.ok(floor - before > 100_000_000, `缺口應超過 $100M，實際 $${(floor - before).toLocaleString('en-US')}`);
  const fill = aiFillRosters(league, createRng(2), { autoUserTeam: true });
  assert.ok(fill.signed.some((s) => s.playerId === 'fa-cheap'), '補滿應簽下池中唯一的自由球員');
  const contract = findContract(league, 'fa-cheap');
  assert.ok(contract, '應有合約');
  const firstYear = contract!.annualSalaries[0]!;
  const cap = Math.max(
    Math.round(expectedSalary(fa, 2026) * BALANCE.salary.fillPremiumCapExpectedMultiplier),
    midLevelAmount('fullMLE', 2026),
  );
  assert.ok(firstYear <= cap, `補滿首年應 ≤ 上限 $${cap.toLocaleString('en-US')}（max(期望薪資 ×1.5，全額中產）），實際 $${firstYear.toLocaleString('en-US')}`);
  assert.equal(firstYear, midLevelAmount('fullMLE', 2026), '本例期望薪資 ×1.5 低於全額中產，上限應為全額中產 $15,044,000');
  assert.ok(firstYear >= asking, `上限不應低於要價（要價 $${asking.toLocaleString('en-US')}，首年 $${firstYear.toLocaleString('en-US')}），否則球員不會接受`);
  const after = teamPayroll(t2, league.players.filter((p) => p.teamId === 'T2'), 2026).payroll;
  assert.ok(after < floor, '超過上限的部分不硬簽：簽完仍低於底線，剩餘缺口留給補發');
  __clearFreeAgencyStateForTests(league);
  __clearOffseasonStateForTests(league);
});

// ------------------------------------------------------------------ 階段 7 收尾：生成球員耐久下限

test('生成球員耐久有下限：補位自由球員與選秀新秀的 durability 不低於設定值', () => {
  const league = mkLeague([mkTeam('T1', [])], [], { userTeamId: 'T1' });
  const gen = generateReplacementFreeAgents(league, createRng(42));
  const floor = BALANCE.injury.generatedDurabilityFloor;
  assert.ok(gen.every((p) => p.ratings.durability >= floor), `補位自由球員 durability 皆應 ≥ ${floor}`);
  assert.equal(Math.min(...gen.map((p) => p.ratings.durability)), floor, '下限應確實發生作用（有人正好落在下限值）');
  const { prospects } = generateDraftClass(2027, createRng(1));
  assert.ok(prospects.length >= 60, '選秀班應有 60 人以上');
  assert.ok(prospects.every((p) => p.trueRatings.durability >= floor), `選秀新秀 durability 皆應 ≥ ${floor}`);
  assert.equal(Math.min(...prospects.map((p) => p.trueRatings.durability)), floor, '選秀班下限應確實發生作用');
});

// ------------------------------------------------------------------ 任務 1：保護條款校準資料

test('校準資料：保護條款測試結果已寫入 calibration-results.json', () => {
  const cal = JSON.parse(readFileSync('scripts/calibration-results.json', 'utf8'));
  const entry = cal.phase7Protection;
  assert.ok(entry, 'calibration-results.json 應有 phase7Protection');
  assert.equal(entry.source, 'tests/draft-protection.test.ts');
  assert.equal(entry.passed, '17/17');
  assert.ok(Array.isArray(entry.items) && entry.items.length >= 4);
  const ids = new Set(entry.items.map((i: { id: string }) => i.id));
  for (const id of ['rollover', 'convey', 'convertToSecondRound', 'boundary']) {
    assert.ok(ids.has(id), `校準資料應含 ${id} 覆蓋項`);
  }
});
