/**
 * 階段 4c 測試：薪資經濟第二輪修正（頂薪跟薪資帽成長、中段降價、
 * 最低薪資線補發驗證、底線溢價）。
 * 跑法：node --test tests/phase4c-economy.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import {
  advanceFreeAgencyDay,
  createFreeAgencyState,
  expectedSalary,
  scoreOffer,
} from '../src/lib/freeAgency.ts';
import { extensionDemand } from '../src/lib/negotiation.ts';
import {
  aiTeamsMakeOffers,
  distributeShortfall,
} from '../src/lib/offseason.ts';
import {
  maxSalary,
  minSalaryLineForSeason,
  salaryCapForSeason,
  teamPayroll as teamPayrollSalary,
} from '../src/lib/salary.ts';
import { mkPlayer, mkTeam, mkLeague, mkContract, fillRoster } from './phase4-helpers.ts';

const CAP_2026 = 164_961_000;

describe('階段 4c：期望薪資以佔薪資帽比例校準到真實中位', () => {
  it('各級期望薪資＝真實中位佔帽比例 × 當季薪資帽（30 歲、無年齡加成）', () => {
    // 93+ 30.4%、87–89 25.1%、75–77 3.3%、72–74 1.9%（見 config 註解的真實中位）。
    // draftYear 須配合年資：93+ 須年資 ≥10 才不受 25%／30% 頂薪夾取；
    // 72–74 帶須年資 ≤6，否則老將底薪（$3.88M）高於帶值、會被底薪夾取。
    assert.equal(expectedSalary(mkPlayer('a', null, { overall: 93, age: 30, draftYear: 2016 }), 2026), Math.round(0.304 * CAP_2026));
    assert.equal(expectedSalary(mkPlayer('b', null, { overall: 88, age: 30, draftYear: 2018 }), 2026), Math.round(0.24 * CAP_2026) /* 階段10 0.251→0.24 */);
    assert.equal(expectedSalary(mkPlayer('c', null, { overall: 77, age: 30, draftYear: 2020 }), 2026), Math.round(0.041 * CAP_2026) /* 階段10 0.033→0.041 */);
    assert.equal(expectedSalary(mkPlayer('d', null, { overall: 73, age: 30, draftYear: 2024 }), 2026), Math.round(0.025 * CAP_2026) /* 階段10 0.019→0.025 */);
    // 任務目標帶：76–79 真實中位 $6.82M、72–75 真實中位 $3.69M——
    // 75–77 帶 $5.44M、78–80 帶 $9.57M、72–74 帶 $3.13M，帶內中位應落在真實附近
    const mid79 = expectedSalary(mkPlayer('e', null, { overall: 79, age: 30, draftYear: 2020 }), 2026);
    assert.ok(mid79 > 6_822_000 && mid79 < 12_000_000, `OVR 79 要價應在 $6.8M–$12M 間，實際 $${mid79}`);
  });

  it('頂薪帶期望薪資跟著薪資帽成長（2035／2026 比 ≈ 薪資帽比）', () => {
    const p = mkPlayer('idx', null, { overall: 93, age: 30, draftYear: 2016 });
    const s2026 = expectedSalary(p, 2026);
    const s2035 = expectedSalary(p, 2035);
    const ratio = salaryCapForSeason(2035) / salaryCapForSeason(2026);
    assert.ok(Math.abs(s2035 / s2026 - ratio) < 0.02, `2035／2026 期望薪資比應約等於薪資帽比 ${ratio.toFixed(3)}，實際 ${(s2035 / s2026).toFixed(3)}`);
    assert.ok(s2035 > s2026 * 1.7, `九年後頂薪期望應成長七成以上（實際 ${(s2035 / s2026).toFixed(2)}×）`);
  });

  it('老將球星幾乎不降薪（35+ 僅 0.95），角色球員老將才明顯縮水（0.65）', () => {
    const starPrime = expectedSalary(mkPlayer('sp', null, { overall: 95, age: 28 }), 2026);
    const starOld = expectedSalary(mkPlayer('so', null, { overall: 95, age: 38 }), 2026);
    assert.ok(starOld >= starPrime * 0.9, `38 歲球星要價應 ≥28 歲的 90%（${starOld} vs ${starPrime}）；舊版 0.65 僅 $31.2M`);
    assert.ok(starOld > 45_000_000, `38 歲球星要價應 >$45M（真實老將中位 $56.4M），實際 $${starOld}`);
    // 角色球員老將用低年資（draftYear 2020，年資 6）測年齡係數本身，
    // 否則 15 年老將底薪（$3.88M）會把 $3.54M 的帶值夾上去、比值失真。
    const rolePrime = expectedSalary(mkPlayer('rp', null, { overall: 75, age: 28, draftYear: 2020 }), 2026);
    const roleOld = expectedSalary(mkPlayer('ro', null, { overall: 75, age: 36, draftYear: 2020 }), 2026);
    assert.ok(Math.abs(roleOld / rolePrime - 0.65) < 0.01, `36 歲角色球員要價應約為 28 歲的 65%，實際 ${(roleOld / rolePrime).toFixed(2)}`);
  });
});

describe('階段 4c：續約要價不得超過頂薪', () => {
  it('戰績差加成把要價推過頂薪時，askingAvg 夾取到頂薪、不讓續約非法失敗', () => {
    const star = mkPlayer('star', 'T2', { overall: 95, age: 28, yearsInTeam: 5 });
    const team = mkTeam('T2', [star], { wins: 20, losses: 62 }); // 戰績差，要價 ＋10%
    const league = mkLeague([mkTeam('T1', []), team], [star], { userTeamId: 'T1' });
    const demand = extensionDemand(league, star);
    const max = maxSalary(9, CAP_2026); // 年資 9 年 → 頂薪 30%
    assert.equal(demand.askingAvg, max, `要價應夾取到頂薪 $${max}，實際 $${demand.askingAvg}`);
    assert.ok(demand.factors.some((f) => f.includes('頂薪上限')), `應列出頂薪上限因素：${demand.factors.join('；')}`);
  });
});

describe('階段 4c：薪水項解封頂，溢價報價才有意義', () => {
  it('1.3 倍要價報價的薪水項為 130（舊版封頂 100，與要價報價同分）', () => {
    const fa = mkPlayer('fa', null, { overall: 85, age: 28, pool: 'freeAgent' });
    const team = mkTeam('T2', [], { wins: 41, losses: 41 });
    const league = mkLeague([mkTeam('T1', []), team], [fa], { userTeamId: 'T1' });
    fillRoster(league, team, 14, 70);
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    const asking = expectedSalary(fa, 2026);
    const atAsking = scoreOffer(state, league, fa, {
      playerId: fa.id, teamId: 'T2', years: 1, annualSalaries: [asking], exception: 'capSpace',
    });
    const premium = scoreOffer(state, league, fa, {
      playerId: fa.id, teamId: 'T2', years: 1, annualSalaries: [Math.round(asking * 1.3)], exception: 'capSpace',
    });
    assert.equal(atAsking.parts.salary, 100, '要價報價薪水項應為 100');
    assert.ok(Math.abs(premium.parts.salary - 130) < 0.01, `1.3 倍報價薪水項應為 130，實際 ${premium.parts.salary}`);
    assert.ok(premium.total > atAsking.total, `溢價總分應高於要價總分（${premium.total} vs ${atAsking.total}）`);
    assert.ok(Number.isFinite(premium.total) && premium.total < 123, `總分應有界（理論上限 122.5），實際 ${premium.total}`);
  });
});

describe('階段 4c：底線溢價——低於底線的球隊能以真實薪資搶人', () => {
  function leagueWithFloorTeam(): { league: ReturnType<typeof mkLeague>; fa: ReturnType<typeof mkPlayer> } {
    const fa = mkPlayer('fa', null, { overall: 82, age: 28, pool: 'freeAgent' });
    // T2：2 名 $40M 球星＋底薪補滿 13 人，薪資約 $94M、空間約 $71M，遠低於底線 $148.5M
    const t2stars = [
      mkPlayer('t2-a', 'T2', { overall: 85, age: 28 }),
      mkPlayer('t2-b', 'T2', { overall: 85, age: 28 }),
    ];
    const t2 = mkTeam('T2', t2stars, { wins: 20, losses: 62 });
    const league = mkLeague([mkTeam('T1', []), t2], [fa, ...t2stars], { userTeamId: 'T1' });
    for (const s of t2stars) mkContract(league, s, 'T2', [40_000_000, 40_000_000, 40_000_000], { yearsRemaining: 3 });
    fillRoster(league, t2, 13, 74);
    return { league, fa };
  }

  it('低於底線且有空間的球隊，對中段自由球員開要價 ×1.3＋底線缺口分攤（以空間與頂薪為上限）', () => {
    const { league, fa } = leagueWithFloorTeam();
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    const asking = expectedSalary(fa, 2026);
    assert.equal(asking, Math.round(0.122 * CAP_2026), 'OVR 82 要價應為佔帽 12.2%');
    aiTeamsMakeOffers(state, league, createRng(2));
    const offer = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T2');
    assert.ok(offer, 'T2 應對自由球員出價');
    assert.equal(offer.exception, 'capSpace', '應以空間報價');
    // 階段 6b：溢價＝要價 ×1.3＋底線缺口分攤（缺口 ÷ 待補名額）。T2 薪資約 $94M、
    // 底線 $148.5M、缺口約 $54.5M，名單 13 人、待補 2 人，分攤約 $27.25M；
    // 溢價約 $53.4M 超過該球員頂薪（年資 9 年、30% 帽＝$49,488,300），故以頂薪為上限。
    const t2 = league.teams.find((t) => t.id === 'T2')!;
    const payroll = teamPayrollSalary(t2, league.players.filter((p) => p.teamId === 'T2'), 2026).payroll;
    const floorGap = Math.max(0, minSalaryLineForSeason(2026) - payroll);
    const holes = Math.max(1, BALANCE.salary.rosterMaxRegular - t2.rosterIds.length);
    const expected = Math.min(
      Math.round(asking * BALANCE.salary.floorPremiumPct) + Math.round(floorGap / holes),
      maxSalary(9, CAP_2026),
    );
    assert.equal(offer.annualSalaries[0], expected, `首年應為 min(要價 ×1.3＋缺口分攤，頂薪)＝$${expected}，實際 $${offer.annualSalaries[0]}`);
  });

  it('已達底線的球隊不溢價，按要價開價', () => {
    const fa = mkPlayer('fa', null, { overall: 76, age: 28, pool: 'freeAgent' });
    // T3：3 名 $45M 球星＋底薪補滿 14 人，薪資約 $149M（剛過底線 $148.5M）、空間約 $16M
    const t3stars = [
      mkPlayer('t3-a', 'T3', { overall: 85, age: 28 }),
      mkPlayer('t3-b', 'T3', { overall: 85, age: 28 }),
      mkPlayer('t3-c', 'T3', { overall: 85, age: 28 }),
    ];
    const t3 = mkTeam('T3', t3stars, { wins: 41, losses: 41 });
    const league = mkLeague([mkTeam('T1', []), t3], [fa, ...t3stars], { userTeamId: 'T1' });
    for (const s of t3stars) mkContract(league, s, 'T3', [45_000_000, 45_000_000, 45_000_000], { yearsRemaining: 3 });
    fillRoster(league, t3, 14, 74);
    const payroll = teamPayrollSalary(t3, league.players.filter((p) => p.teamId === 'T3'), 2026).payroll;
    assert.ok(payroll > minSalaryLineForSeason(2026), `T3 薪資應已達底線（實際 $${payroll}）`);
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    const asking = expectedSalary(fa, 2026);
    aiTeamsMakeOffers(state, league, createRng(2));
    const offer = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T3');
    assert.ok(offer, 'T3 應對自由球員出價');
    assert.equal(offer.exception, 'capSpace', '應以空間報價');
    // 階段 9 修正回合：競爭隊出價積極度 ×1.02（定位行為差別），
    // 已達底線者不走底線溢價、首年＝要價×競爭隊積極度。
    const expected = Math.round(asking * BALANCE.ai.behavior.offerAskingMultByPhase.competitive!);
    assert.equal(offer.annualSalaries[0], expected, `已達底線者首年應為要價×1.02＝$${expected}（不走底線溢價），實際 $${offer.annualSalaries[0]}`);
  });

  it('溢價能讓重建隊在競價中贏過爭冠隊（薪水項拉開爭冠權重差距）', () => {
    const fa = mkPlayer('fa', null, { overall: 78, age: 28, pool: 'freeAgent' });
    // T2 爭冠隊：3 名 $45M 球星＋底薪補滿 14 人，薪資約 $149M（已達底線）、空間約 $16M
    const t2stars = [
      mkPlayer('t2-a', 'T2', { overall: 85, age: 28 }),
      mkPlayer('t2-b', 'T2', { overall: 85, age: 28 }),
      mkPlayer('t2-c', 'T2', { overall: 85, age: 28 }),
    ];
    const t2 = mkTeam('T2', t2stars, { wins: 60, losses: 22 });
    // T3 重建隊：2 名 $40M 球星＋底薪補滿 13 人，薪資約 $94M（低於底線）、空間約 $71M
    const t3stars = [
      mkPlayer('t3-a', 'T3', { overall: 85, age: 28 }),
      mkPlayer('t3-b', 'T3', { overall: 85, age: 28 }),
    ];
    const t3 = mkTeam('T3', t3stars, { wins: 20, losses: 62 });
    const league = mkLeague([mkTeam('T1', []), t2, t3], [fa, ...t2stars, ...t3stars], { userTeamId: 'T1' });
    for (const s of t2stars) mkContract(league, s, 'T2', [45_000_000, 45_000_000, 45_000_000], { yearsRemaining: 3 });
    for (const s of t3stars) mkContract(league, s, 'T3', [40_000_000, 40_000_000, 40_000_000], { yearsRemaining: 3 });
    fillRoster(league, t2, 14, 74);
    fillRoster(league, t3, 13, 74);
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    aiTeamsMakeOffers(state, league, createRng(2));
    const o2 = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T2');
    const o3 = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T3');
    assert.ok(o2 && o3, '兩隊皆應出價');
    assert.ok((o3.annualSalaries[0] ?? 0) > (o2.annualSalaries[0] ?? 0), `重建隊溢價應高於爭冠隊要價（T3 $${o3.annualSalaries[0]} vs T2 $${o2.annualSalaries[0]}）`);
    // 決定日設為第 1 天，當天即決定：重建隊應以溢價贏下球員
    state.players[fa.id]!.decisionDay = 1;
    advanceFreeAgencyDay(state, league, createRng(3));
    assert.equal(state.players[fa.id]?.decided, true, '球員應在第 1 天決定');
    assert.equal(state.players[fa.id]?.signedTeamId, 'T3', '重建隊應以溢價贏下中段自由球員（舊版爭冠權重決勝、重建隊永遠搶不到）');
  });
});

describe('階段 4c：最低薪資線補發——驗算無重複計算', () => {
  it('補發總額恰為缺口、重跑不重複累加、計入總薪資後恰達底線', () => {
    const team = mkTeam('T2', [], { wins: 41, losses: 41 });
    const t1 = mkTeam('T1', [], { wins: 41, losses: 41 });
    const league = mkLeague([t1, team], [], { userTeamId: 'T1' });
    fillRoster(league, t1, 14, 70);
    fillRoster(league, team, 14, 70); // 14 人 × $1.27M ≈ $17.8M，遠低於底線 $148.5M
    const floor = minSalaryLineForSeason(2026);
    const before = teamPayrollSalary(team, league.players.filter((p) => p.teamId === 'T2'), 2026).payroll;
    const first = distributeShortfall(league);
    const dist = first.distributed.find((d) => d.teamId === 'T2')!;
    assert.ok(dist, 'T2 應獲得補發');
    assert.equal(dist.total, floor - before, '補發總額應恰為缺口（不是全額薪資、不是重複累加）');
    // 重跑一次：不得再補（否則就是每季重算舊帳／重複累加）
    const second = distributeShortfall(league);
    assert.equal(second.distributed.length, 0, '重跑補發應無新增（冪等）');
    assert.equal(team.shortfallDistribution?.total, dist.total, '重跑後補發總額不應變動');
    const after = teamPayrollSalary(team, league.players.filter((p) => p.teamId === 'T2'), 2026).payroll;
    assert.equal(after, floor, `補發後總薪資應恰為底線（實際 $${after}，底線 $${floor}）`);
  });
});
