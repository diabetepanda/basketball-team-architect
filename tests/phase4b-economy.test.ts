/**
 * 階段 4b 測試：薪資通縮修復（NaN 滿意度、AI 續約／搶人、要價底線、
 * 最低薪資線補發、生成球員分布）。
 * 跑法：node --test tests/phase4b-economy.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import {
  createFreeAgencyState,
  expectedSalary,
  scoreOffer,
  acceptanceThreshold,
  advanceFreeAgencyDay,
  generateReplacementFreeAgents,
  listUnsignedFreeAgents,
  signPlayerFromOffer,
  submitOffer,
  teamCapHoldsTotal,
} from '../src/lib/freeAgency.ts';
import { negotiateExtension, extensionDemand } from '../src/lib/negotiation.ts';
import {
  aiTeamsMakeOffers,
  aiFillRosters,
  classifyTeam,
  distributeShortfall,
  processExpiringContracts,
} from '../src/lib/offseason.ts';
import { teamPayroll as teamPayrollSalary, minSalaryLineForSeason, minimumSalary, minimumSalaryForSeason, salaryCapForSeason, validateOffer } from '../src/lib/salary.ts';
import { markExceptionUsed } from '../src/lib/personnelUtil.ts';
import type { SeasonHistory } from '../src/types.ts';
import { mkPlayer, mkTeam, mkLeague, mkContract, fillRoster } from './phase4-helpers.ts';
import type { Player } from '../src/types.ts';

function stripMinutesAndSatisfaction(p: Player): void {
  delete (p as unknown as Record<string, unknown>).targetMinutes;
  delete (p as unknown as Record<string, unknown>).satisfaction;
}

describe('階段 4b：scoreOffer 不再算出 NaN', () => {
  it('真實球員缺 targetMinutes／satisfaction 時，滿意度為有限值（不再是 NaN）', () => {
    const star = mkPlayer('star', null, { overall: 90, age: 28, pool: 'freeAgent' });
    stripMinutesAndSatisfaction(star);
    const team = mkTeam('T2', [], { wins: 55, losses: 27 });
    const league = mkLeague([mkTeam('T1', []), team], [star], { userTeamId: 'T1' });
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    const asking = expectedSalary(star, 2026);
    const score = scoreOffer(fa, league, star, {
      playerId: star.id, teamId: 'T2', years: 4,
      annualSalaries: [asking, asking, asking, asking], exception: 'capSpace',
    });
    assert.equal(Number.isFinite(score.total), true, `total 不應為 NaN，實際為 ${score.total}`);
    assert.equal(Number.isFinite(score.parts.minutes), true);
    assert.equal(score.parts.minutes, 100, 'OVR 90 預設目標 32 分鐘、先發預計 32 分鐘，上場時間項應為 100');
    assert.ok(score.total >= acceptanceThreshold(star), `按要價開價應達接受門檻，total=${score.total}`);
  });

  it('extensionDemand 缺欄位時不報錯、要價有限', () => {
    const p = mkPlayer('p1', 'T2', { overall: 85, age: 30 });
    stripMinutesAndSatisfaction(p);
    const team = mkTeam('T2', [p], { wins: 30, losses: 52 });
    const league = mkLeague([mkTeam('T1', []), team], [p], { userTeamId: 'T1' });
    const demand = extensionDemand(league, p);
    assert.equal(Number.isFinite(demand.askingAvg), true);
    assert.ok(demand.askingAvg > 0);
  });
});

describe('階段 4b：AI 續約真正到期的核心球員', () => {
  it('yearsRemaining=0 且有 expired 標記者可續約；無標記的 0 年缺口仍拒絕', () => {
    const star = mkPlayer('star', 'T2', { overall: 90, age: 34, yearsInTeam: 5, draftYear: 2008 });
    const team = mkTeam('T2', [star], { wins: 55, losses: 27 });
    const league = mkLeague([mkTeam('T1', []), team], [star], { userTeamId: 'T1' });
    const c = mkContract(league, star, 'T2', [50_000_000], { yearsRemaining: 0 });
    (star as unknown as Record<string, unknown>).contract = {
      ...(star as unknown as Record<string, unknown>).contract as object,
      expired: true, lastSalary: 50_000_000,
    };
    const ask = extensionDemand(league, star).askingAvg;
    const ok = negotiateExtension(league, star.id, {
      years: 4,
      annualSalaries: [ask, Math.round(ask * 1.05), Math.round(ask * 1.1), Math.round(ask * 1.15)],
      exception: 'bird',
    });
    assert.equal(ok.accepted, true, `到期核心應可續約：${JSON.stringify(ok.violations)}`);

    const gap = mkPlayer('gap', 'T2', { overall: 88, age: 30, yearsInTeam: 4, draftYear: 2012 });
    team.rosterIds.push(gap.id);
    league.players.push(gap);
    mkContract(league, gap, 'T2', [40_000_000], { yearsRemaining: 0 });
    const no = negotiateExtension(league, gap.id, {
      years: 4, annualSalaries: [30_000_000, 30_000_000, 30_000_000, 30_000_000], exception: 'bird',
    });
    assert.equal(no.accepted, false, '匯入缺口的 0 年合約（無 expired 標記）仍不得續約');
  });

  it('processExpiringContracts：爭冠隊 34 歲明星到期後留隊（Bird 續約），不是流進市場', () => {
    const star = mkPlayer('star', 'T2', { overall: 90, age: 34, yearsInTeam: 5, draftYear: 2008 });
    const team = mkTeam('T2', [star], { wins: 55, losses: 27 });
    const league = mkLeague([mkTeam('T1', []), team], [star], { userTeamId: 'T1' });
    const c = mkContract(league, star, 'T2', [50_000_000], { yearsRemaining: 0 });
    (star as unknown as Record<string, unknown>).contract = {
      ...(star as unknown as Record<string, unknown>).contract as object,
      expired: true, lastSalary: 50_000_000,
    };
    league.expiredContracts = [{ playerId: star.id, teamId: 'T2', contractId: c.id }];
    const result = processExpiringContracts(league, createRng(1), { autoUserTeam: true });
    const decision = result.decisions.find((d) => d.playerId === star.id);
    assert.equal(decision?.action, 'reSign', `爭冠隊老將明星應續約，實際決定：${JSON.stringify(decision)}`);
    assert.equal(star.teamId, 'T2');
    assert.equal(result.newFreeAgents.some((f) => f.playerId === star.id), false);
  });
});

describe('階段 4b：AI 搶自由球員用真正的錢', () => {
  function leagueWithStarAndTeams(): { league: ReturnType<typeof mkLeague>; star: Player } {
    const star = mkPlayer('star', null, { overall: 88, age: 33, pool: 'freeAgent' });
    // T2：空間約 $16M（3 張 $45M＋11 張底薪），低於要價但高於全額中產 → 應開 capSpace 全部空間。
    const t2players = [
      mkPlayer('t2-a', 'T2', { overall: 80, age: 28 }),
      mkPlayer('t2-b', 'T2', { overall: 80, age: 28 }),
      mkPlayer('t2-c', 'T2', { overall: 80, age: 28 }),
    ];
    const t2 = mkTeam('T2', t2players, { wins: 41, losses: 41 });
    // T3：空間約 $1M，稅線下 → 應開全額中產，不是底薪。
    const t3players = [
      mkPlayer('t3-a', 'T3', { overall: 80, age: 28 }),
      mkPlayer('t3-b', 'T3', { overall: 80, age: 28 }),
      mkPlayer('t3-c', 'T3', { overall: 80, age: 28 }),
    ];
    const t3 = mkTeam('T3', t3players, { wins: 41, losses: 41 });
    // T4：重建隊（20 勝），有空間 → 應對 33 歲球星出價（不再因年齡跳過）。
    const t4players = [
      mkPlayer('t4-a', 'T4', { overall: 80, age: 28 }),
      mkPlayer('t4-b', 'T4', { overall: 80, age: 28 }),
    ];
    const t4 = mkTeam('T4', t4players, { wins: 20, losses: 62 });
    const league = mkLeague([mkTeam('T1', []), t2, t3, t4], [star, ...t2players, ...t3players, ...t4players], { userTeamId: 'T1' });
    for (const p of t2players) mkContract(league, p, 'T2', [45_000_000], { yearsRemaining: 3 });
    fillRoster(league, t2, 14, 70);
    for (const p of t3players) mkContract(league, p, 'T3', [50_000_000], { yearsRemaining: 3 });
    fillRoster(league, t3, 14, 70);
    for (const p of t4players) mkContract(league, p, 'T4', [50_000_000], { yearsRemaining: 3 });
    fillRoster(league, t4, 14, 70);
    return { league, star };
  }

  it('有空間但不夠要價時開 capSpace 全部空間；空間極小時改開全額中產；重建隊不因年齡跳過老將', () => {
    const { league, star } = leagueWithStarAndTeams();
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    const results = aiTeamsMakeOffers(fa, league, createRng(2), { autoUserTeam: true });
    const okResults = results.filter((r) => r.ok && r.playerId === star.id);
    assert.ok(okResults.length > 0, '至少應有球隊對球星出價成功');
    const byTeam = new Map(okResults.map((r) => [r.teamId, fa.offers[star.id]?.find((o) => o.teamId === r.teamId)]));
    const t2offer = byTeam.get('T2');
    assert.equal(t2offer?.exception, 'capSpace', `T2 空間 $16M 應開 capSpace，實際 ${t2offer?.exception}`);
    const t2space = teamPayrollSalary(league.teams.find((t) => t.id === 'T2')!, league.players.filter((p) => p.teamId === 'T2'), 2026).capSpace;
    assert.ok(
      Math.abs((t2offer?.annualSalaries[0] ?? 0) - t2space) < 1_000_000,
      `T2 首年應約等於全部空間 $${t2space.toLocaleString('en-US')}，實際 $${(t2offer?.annualSalaries[0] ?? 0).toLocaleString('en-US')}`,
    );
    const t3offer = byTeam.get('T3');
    assert.equal(t3offer?.exception, 'fullMLE', `T3 空間僅約 $1M、稅線下應開全額中產，實際 ${t3offer?.exception}`);
    assert.ok(byTeam.has('T4'), '重建隊 T4 應對 33 歲球星出價（不再因年齡跳過）');
    assert.equal(
      okResults.some((r) => fa.offers[star.id]?.find((o) => o.teamId === r.teamId)?.exception === 'minimum'),
      false,
      '沒有任何球隊應對球星開底薪',
    );
  });
});

describe('階段 4b：要價下降有底線', () => {
  it('零報價者要價每天下降，但 30 天後不低於原要價 60%（且不低於底薪）', () => {
    const p = mkPlayer('fa1', null, { overall: 75, age: 30, pool: 'freeAgent' });
    const team = mkTeam('T2', [], { wins: 41, losses: 41 });
    const league = mkLeague([mkTeam('T1', []), team], [p], { userTeamId: 'T1' });
    fillRoster(league, team, 14, 70);
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    const original = fa.players[p.id]!.originalAsking;
    const floor = Math.max(minimumSalary(0), Math.round(original * BALANCE.salary.askingFloorPct));
    for (let d = 0; d < 30; d++) advanceFreeAgencyDay(fa, league, createRng(10 + d));
    const entry = fa.players[p.id]!;
    assert.equal(entry.decided, false, '零報價者 30 天內不應簽約');
    assert.ok(entry.askingSalary < original, `要價應下降（原 $${original.toLocaleString('en-US')}，現 $${entry.askingSalary.toLocaleString('en-US')}）`);
    assert.equal(entry.askingSalary, floor, `要價應停在底線 60%（$${floor.toLocaleString('en-US')}），實際 $${entry.askingSalary.toLocaleString('en-US')}`);
  });

  it('收到低報價者要價亦下降（舊版只有零報價者才降，要價卡死）', () => {
    const p = mkPlayer('fa2', null, { overall: 75, age: 30, pool: 'freeAgent' });
    const team = mkTeam('T2', [], { wins: 41, losses: 41 });
    const league = mkLeague([mkTeam('T1', []), team], [p], { userTeamId: 'T1' });
    fillRoster(league, team, 14, 70);
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    const original = fa.players[p.id]!.originalAsking;
    const sub = submitOffer(fa, league, {
      playerId: p.id, teamId: 'T2', years: 1,
      annualSalaries: [minimumSalary(5)], exception: 'minimum',
    });
    assert.equal(sub.ok, true, `底薪報價應可提交：${JSON.stringify(sub.violations)}`);
    for (let d = 0; d < 10; d++) advanceFreeAgencyDay(fa, league, createRng(20 + d));
    assert.ok(
      fa.players[p.id]!.askingSalary < original,
      `有低報價者要價亦應下降（原 $${original.toLocaleString('en-US')}，現 $${fa.players[p.id]!.askingSalary.toLocaleString('en-US')}）`,
    );
  });
});

describe('階段 4b：最低薪資線差額補發', () => {
  it('補滿後仍低於底線的球隊，差額按年薪比例補發給自家球員，補發後總薪資達底線', () => {
    const team = mkTeam('T2', [], { wins: 41, losses: 41 });
    const t1 = mkTeam('T1', [], { wins: 41, losses: 41 });
    const league = mkLeague([t1, team], [], { userTeamId: 'T1' });
    fillRoster(league, t1, 14, 70); // 對照隊也有名單（否則空名單隊伍無人可分，會列入 stillBelow）
    fillRoster(league, team, 14, 70); // 14 人 × $1.27M ≈ $17.8M，遠低於底線 $148.5M
    const fa = createFreeAgencyState(league, { rng: createRng(1) }); // 池子是空的，補滿簽不到人
    assert.equal(listUnsignedFreeAgents(fa, league).length, 0);
    aiFillRosters(league, createRng(2), { autoUserTeam: true });
    const floor = minSalaryLineForSeason(2026);
    const before = teamPayrollSalary(team, league.players.filter((p) => p.teamId === 'T2'), 2026).payroll;
    assert.ok(before < floor, `補滿後仍應低於底線（實際 $${before.toLocaleString('en-US')}）`);
    const result = distributeShortfall(league);
    assert.equal(result.stillBelow.length, 0, '不應有球隊補發後仍低於底線');
    const dist = result.distributed.find((d) => d.teamId === 'T2')!;
    assert.ok(dist, 'T2 應獲得補發');
    assert.equal(dist.total, floor - before, '補發總額應等於缺口');
    assert.equal(
      dist.entries.reduce((s, e) => s + e.amount, 0),
      dist.total,
      '分項加總應等於補發總額',
    );
    const after = teamPayrollSalary(team, league.players.filter((p) => p.teamId === 'T2'), 2026).payroll;
    assert.ok(after >= floor, `補發後總薪資應達底線（實際 $${after.toLocaleString('en-US')}，底線 $${floor.toLocaleString('en-US')}）`);
    assert.equal(team.shortfallDistribution?.seasonYear, 2026);
    assert.equal(team.shortfallDistribution?.total, dist.total);
  });
});

describe('階段 4b：生成補位球員分布', () => {
  it('每年約 60 人：大部分偏低、少數年輕有潛力，姓名唯一、標示生成', () => {
    const league = mkLeague([mkTeam('T1', [])], [], { userTeamId: 'T1' });
    const gen = generateReplacementFreeAgents(league, createRng(42));
    assert.equal(gen.length, BALANCE.salary.replacementFreeAgentsPerSeason, '預設生成人數應約一屆選秀（60 人）');
    const low = gen.filter((p) => p.overall <= 64).length;
    assert.ok(low / gen.length >= 0.5, `大部分應偏低（OVR≤64 者 ${low}/${gen.length}）`);
    const highYoung = gen.filter((p) => p.overall >= 72 && p.age <= 23 && p.potential > p.overall);
    assert.ok(highYoung.length >= 1, `應有少數年輕高潛力者（OVR≥72 且年齡≤23 且潛力＞Overall），實際 ${highYoung.length} 人`);
    assert.ok(gen.every((p) => p.overall <= 78), '生成球員 Overall 上限 78');
    assert.equal(new Set(gen.map((p) => p.name)).size, gen.length, '同批姓名不重複');
    assert.ok(gen.every((p) => p.generated === true), '皆標示 generated');
    assert.ok(gen.every((p) => typeof p.nameZh === 'string' && p.nameZh.length > 0), '皆有中文名欄位（與真實球員同一顯示方式）');
    assert.ok(gen.every((p) => (p.dataNotes ?? '').includes('生成')), 'dataNotes 皆註明生成');
    assert.ok(gen.every((p) => p.pool === 'freeAgent' && p.teamId === null), '皆在自由球員池');
  });
});

describe('階段 4b 第二輪：期望薪資隨薪資帽成長', () => {
  it('期望薪資按薪資帽成長等比調整（固定名目數字會讓頂薪帶每年相對縮水 7%）', () => {
    const p = mkPlayer('idx', null, { overall: 80, age: 28 });
    const s2026 = expectedSalary(p, 2026);
    const s2030 = expectedSalary(p, 2030);
    const ratio = salaryCapForSeason(2030) / salaryCapForSeason(2026);
    assert.ok(Math.abs(s2030 / s2026 - ratio) < 0.02, `2030／2026 期望薪資比應約等於薪資帽比 ${ratio.toFixed(3)}，實際 ${(s2030 / s2026).toFixed(3)}`);
    assert.ok(s2030 > s2026 * 1.25, '四年後期望薪資應明顯高於 2026 年');
  });

  it('賽季底薪亦隨薪資帽成長：2030 年賽季底薪報價應通過 validateOffer', () => {
    const team = mkTeam('T2', [], { wins: 55, losses: 27 });
    const league = mkLeague([mkTeam('T1', []), team], [], { userTeamId: 'T1', seasonYear: 2030 });
    const min2030 = minimumSalaryForSeason(0, 2030);
    assert.ok(min2030 > minimumSalary(0), '2030 年底薪應高於 2026 年表值');
    const v = validateOffer(
      { team, players: [], seasonYear: 2030, targetPlayer: undefined },
      { playerId: 'nobody', teamId: 'T2', years: 1, annualSalaries: [min2030], exception: 'minimum' },
    );
    assert.deepEqual(v.violations, [], `賽季底薪報價應通過，收到 ${JSON.stringify(v.violations)}`);
  });
});

describe('階段 4b 第二輪：放棄 Bird 權利釋放 cap hold', () => {
  it('放棄者市場登記 prevTeamId 為 null、cap hold 為 0；未放棄者 hold 仍在', () => {
    const team = mkTeam('T2', [], { wins: 55, losses: 27 });
    const released = mkPlayer('rel', null, { overall: 75, age: 29, yearsInTeam: 4, pool: 'freeAgent' });
    const kept = mkPlayer('kept', null, { overall: 75, age: 29, yearsInTeam: 4, pool: 'freeAgent' });
    const league = mkLeague([mkTeam('T1', []), team], [released, kept], { userTeamId: 'T1' });
    const fa = createFreeAgencyState(league, {
      rng: createRng(1),
      extraFreeAgents: [
        { playerId: released.id, prevTeamId: 'T2', prevSalary: 10_000_000, renounced: true },
        { playerId: kept.id, prevTeamId: 'T2', prevSalary: 10_000_000 },
      ],
    });
    assert.equal(fa.players[released.id]?.prevTeamId, null, '放棄者不應再有前東家連結');
    assert.equal(fa.players[kept.id]?.prevTeamId, 'T2');
    assert.equal(teamCapHoldsTotal(fa, league, 'T2'), 0 + 15_000_000, '放棄者的 hold 應歸零，只剩未放棄者的 150%');
  });
});

describe('階段 4b 第二輪：出價前檢查例外是否已用', () => {
  it('全額中產用完後，AI 不再出全額中產報價（改走空間／空間中產／底薪），報價須通過驗證', () => {
    const fa1 = mkPlayer('fa1', null, { overall: 78, age: 28, pool: 'freeAgent' });
    const fa2 = mkPlayer('fa2', null, { overall: 76, age: 28, pool: 'freeAgent' });
    const team = mkTeam('T2', [], { wins: 40, losses: 42 });
    const league = mkLeague([mkTeam('T1', []), team], [fa1, fa2], { userTeamId: 'T1' });
    // 把球隊薪資灌到超帽（4 名 $45M 球星＋底薪補滿 13 人），讓空間為負、
    // 全額中產成為唯一高價例外；簽下一人即用掉該例外。
    for (let i = 0; i < 4; i++) {
      const s = mkPlayer(`star${i}`, 'T2', { overall: 85, age: 28, yearsInTeam: 4 });
      league.players.push(s);
      team.rosterIds.push(s.id);
      mkContract(league, s, 'T2', [45_000_000, 45_000_000, 45_000_000], { yearsRemaining: 3 });
    }
    fillRoster(league, team, 13, 74);
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    // 先用全額中產簽下一人（成交即把例外標記為已用）
    const mle = 15_044_000;
    const offer1 = { playerId: fa1.id, teamId: 'T2', years: 2, annualSalaries: [mle, mle], exception: 'fullMLE' as const };
    const submitted = submitOffer(fa, league, offer1);
    assert.ok(submitted.ok, `第一張中產報價應通過，收到 ${JSON.stringify(submitted.violations)}`);
    const signed = signPlayerFromOffer(fa, league, fa1.id, offer1);
    assert.ok(signed.ok, `第一人應成交，收到 ${JSON.stringify(signed.violations)}`);
    // 再跑 AI 出價：給第二人的報價不得是全額中產，且須通過驗證
    const offers = aiTeamsMakeOffers(fa, league, createRng(2), { autoUserTeam: true });
    const forFa2 = offers.filter((o) => o.playerId === fa2.id && o.teamId === 'T2');
    assert.ok(forFa2.length > 0, 'AI 應給第二人出價');
    assert.ok(forFa2.every((o) => o.ok), `出價應全部通過驗證，收到 ${JSON.stringify(forFa2)}`);
    const recorded = fa.offers[fa2.id] ?? [];
    assert.ok(recorded.every((o) => o.exception !== 'fullMLE'), '已用完的全額中產不應再出現在報價中');
  });

  it('多年非 Bird 報價的加薪不得因四捨五入超過 5% 上限', () => {
    const team = mkTeam('T2', [], { wins: 55, losses: 27 });
    const fa = mkPlayer('fa', null, { overall: 78, age: 28, pool: 'freeAgent' });
    const league = mkLeague([mkTeam('T1', []), team], [fa], { userTeamId: 'T1' });
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    // 0.05 × 9,446,090 = 472,304.5：舊版 round(首年×1.05) 會多出 $1 而被擋
    const firstYear = 9_446_090;
    const bad = submitOffer(state, league, {
      playerId: fa.id, teamId: 'T2', years: 2,
      annualSalaries: [firstYear, Math.round(firstYear * 1.05)], exception: 'capSpace',
    });
    assert.ok(!bad.ok, '舊版四捨五入寫法應被擋（紀錄此 bug）');
    const step = Math.floor(firstYear * BALANCE.salary.maxRaiseNonBird);
    const good = submitOffer(state, league, {
      playerId: fa.id, teamId: 'T2', years: 2,
      annualSalaries: [firstYear, firstYear + step], exception: 'capSpace',
    });
    assert.ok(good.ok, `固定加薪寫法應通過，收到 ${JSON.stringify(good.violations)}`);
  });
});

describe('階段 4b 第二輪：換季後戰績歸零時讀 SeasonHistory', () => {
  it('wins／losses 已歸零但上季戰績在 SeasonHistory 時，定位依上季戰績', () => {
    const team = mkTeam('T2', [], { wins: 0, losses: 0 });
    const league = mkLeague([mkTeam('T1', []), team], [], { userTeamId: 'T1' });
    fillRoster(league, team, 8, 80); // 前 8 人平均 80：舊版退回 Overall 推算會判爭冠
    league.seasonHistory = [{
      season: 2026, championTeamId: null, runnerUpTeamId: null, fmvpPlayerId: null,
      awards: [], leaders: { scoring: null, rebounding: null, assists: null },
      teamRecords: [
        { teamId: 'T1', wins: 55, losses: 27, playoffResult: 'champion' },
        { teamId: 'T2', wins: 20, losses: 62, playoffResult: 'missedPlayoffs' },
      ],
      playerSeasons: [],
    } as unknown as SeasonHistory];
    assert.equal(classifyTeam(league, team), 'rebuilding', '上季 20 勝應定位重建隊，不應退回 Overall 推算');
  });
});

describe('階段 4b 第三輪：未成交報價佔用球隊額度', () => {
  it('同一筆空間不能同時開給兩人：第二張報價須看到第一張佔用的額度', () => {
    const faA = mkPlayer('faA', null, { overall: 85, age: 28, pool: 'freeAgent' });
    const faB = mkPlayer('faB', null, { overall: 82, age: 28, pool: 'freeAgent' });
    const team = mkTeam('T2', [], { wins: 40, losses: 42 });
    const league = mkLeague([mkTeam('T1', []), team], [faA, faB], { userTeamId: 'T1' });
    // 3 名 $40M 球星＋底薪補滿 13 人：薪資約 $132.7M，空間約 $32.3M。
    // A 要價約 $30.7M（空間夠，按要價開——階段 4c：T2 低於最低薪資線，適用
    // 底線溢價，但溢價價 $39.9M 超過可用空間，故首年為全部空間 $32.3M）；
    // B 要價約 $20.1M，但第一張報價佔掉全部空間後剩約 $0，不足以再開空間價，
    // 應改走全額中產。
    for (let i = 0; i < 3; i++) {
      const s = mkPlayer(`star${i}`, 'T2', { overall: 85, age: 28, yearsInTeam: 4 });
      league.players.push(s);
      team.rosterIds.push(s.id);
      mkContract(league, s, 'T2', [40_000_000, 40_000_000, 40_000_000], { yearsRemaining: 3 });
    }
    fillRoster(league, team, 13, 74);
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    const askA = expectedSalary(faA, 2026);
    const askB = expectedSalary(faB, 2026);
    assert.ok(askA > 20_000_000 && askB > 15_000_000, `兩人要價應夠高（A $${askA}、B $${askB}）`);
    aiTeamsMakeOffers(fa, league, createRng(2));
    const offerA = (fa.offers[faA.id] ?? []).find((o) => o.teamId === 'T2');
    const offerB = (fa.offers[faB.id] ?? []).find((o) => o.teamId === 'T2');
    assert.ok(offerA, '應給 A 出價');
    assert.equal(offerA.exception, 'capSpace', '第一張應為空間報價');
    assert.ok(offerB, '應給 B 出價');
    assert.notEqual(offerB.exception, 'capSpace', `第二張不應再開空間價（空間已被第一張佔用），實際 ${offerB.exception} $${offerB.annualSalaries[0]}`);
  });

  it('最佳報價成交失敗時，依滿意度逐一試所有達標報價（不只一張）', () => {
    const p = mkPlayer('p', null, { overall: 76, age: 28, pool: 'freeAgent' });
    const team2 = mkTeam('T2', [], { wins: 40, losses: 42 });
    const team3 = mkTeam('T3', [], { wins: 40, losses: 42 });
    const league = mkLeague([mkTeam('T1', []), team2, team3], [p], { userTeamId: 'T1' });
    // T2 超帽（中產隊）：4 名 $45M 球星＋底薪補滿 13 人
    for (let i = 0; i < 4; i++) {
      const s = mkPlayer(`s2-${i}`, 'T2', { overall: 85, age: 28, yearsInTeam: 4 });
      league.players.push(s);
      team2.rosterIds.push(s.id);
      mkContract(league, s, 'T2', [45_000_000, 45_000_000, 45_000_000], { yearsRemaining: 3 });
    }
    fillRoster(league, team2, 13, 74);
    // T3 空隊：空間充足
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    aiTeamsMakeOffers(fa, league, createRng(2));
    const o2 = (fa.offers[p.id] ?? []).find((o) => o.teamId === 'T2');
    const o3 = (fa.offers[p.id] ?? []).find((o) => o.teamId === 'T3');
    assert.ok(o2 && o3, 'T2 與 T3 皆應出價');
    assert.equal(o2.exception, 'fullMLE', 'T2 應出全額中產');
    assert.equal(o3.exception, 'capSpace', 'T3 應出空間報價');
    // 決定日前把 T2 的中產標記為已用（被別人先簽走了）：最佳報價失效，
    // 決策應改試 T3 的空間報價並成交，而不是無限重試。
    markExceptionUsed(team2, 'fullMLE');
    let decided = false;
    for (let d = 0; d < 30 && !decided; d++) {
      advanceFreeAgencyDay(fa, league, createRng(100 + d));
      decided = fa.players[p.id]?.decided === true;
    }
    assert.equal(decided, true, '球員應在 30 天內決定');
    assert.equal(fa.players[p.id]?.signedTeamId, 'T3', '最佳報價失效後應改簽 T3');
  });
});

describe('階段 4b 第三輪：報價可升級（舊低價不佔位）', () => {
  it('空間釋放後，同一隊可對同一球員加價取代舊報價', () => {
    const q = mkPlayer('q', null, { overall: 90, age: 28, pool: 'freeAgent' });
    const p = mkPlayer('p', null, { overall: 85, age: 28, pool: 'freeAgent' });
    const team2 = mkTeam('T2', [], { wins: 40, losses: 42 });
    const team3 = mkTeam('T3', [], { wins: 40, losses: 42 });
    const league = mkLeague([mkTeam('T1', []), team2, team3], [q, p], { userTeamId: 'T1' });
    // T2：3 名 $40M 球星＋底薪補滿 13 人，空間約 $32.3M；T3 空隊。
    for (let i = 0; i < 3; i++) {
      const s = mkPlayer(`s2-${i}`, 'T2', { overall: 85, age: 28, yearsInTeam: 4 });
      league.players.push(s);
      team2.rosterIds.push(s.id);
      mkContract(league, s, 'T2', [40_000_000, 40_000_000, 40_000_000], { yearsRemaining: 3 });
    }
    fillRoster(league, team2, 13, 74);
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    // 階段 4c 校準後：Q（OVR 90、28 歲）要價 $49,488,300（佔帽 30%、年資 9 年頂薪 30%）；
    // P（OVR 85、28 歲）要價 $30,682,746（佔帽 18.6%）。
    assert.equal(expectedSalary(q, 2026), 47_838_690, 'Q 要價 $47,838,690（階段10 佔帽 30%→29%）');
    assert.equal(expectedSalary(p, 2026), 29_363_058, 'P 要價 $29,363,058（階段10 佔帽 18.6%→17.8%）');
    // 第 1 天：T2 把 $32,261,000 空間全開給 Q（佔用），P 只拿到全額中產 $15M。
    aiTeamsMakeOffers(fa, league, createRng(2));
    const t2q = (fa.offers[q.id] ?? []).find((o) => o.teamId === 'T2');
    const t2pDay1 = (fa.offers[p.id] ?? []).find((o) => o.teamId === 'T2');
    assert.ok(t2q && t2q.exception === 'capSpace', '第 1 天 T2 應以空間報價 Q');
    assert.ok(t2pDay1 && t2pDay1.exception === 'fullMLE' && t2pDay1.annualSalaries[0] === 15_044_000, '第 1 天 P 只拿到全額中產');
    // Q 被 T3 以空間價簽走，T2 的 $32,261,000 佔用釋放。
    const t3q = (fa.offers[q.id] ?? []).find((o) => o.teamId === 'T3');
    assert.ok(t3q, 'T3 應給 Q 出價');
    const signedQ = signPlayerFromOffer(fa, league, q.id, t3q);
    assert.ok(signedQ.ok, `Q 應被 T3 簽走，收到 ${JSON.stringify(signedQ.violations)}`);
    // 第 2 天：T2 應以空間價加價取代 P 的舊中產報價，且只有一張 T2 報價。
    // 階段 4c：T2 薪資低於最低薪資線，適用底線溢價（要價 ×1.3＝$39,887,570），
    // 但可用空間只有 $32,261,000，溢價價以空間為上限，故加價後首年為全部空間。
    aiTeamsMakeOffers(fa, league, createRng(3));
    const t2pDay2 = (fa.offers[p.id] ?? []).filter((o) => o.teamId === 'T2');
    assert.equal(t2pDay2.length, 1, '同一隊對同一球員應只有一張在外報價');
    assert.equal(t2pDay2[0].exception, 'capSpace', '加價後應為空間報價');
    assert.equal(t2pDay2[0].annualSalaries[0], 32_261_000, '加價後首年應為全部空間 $32,261,000（溢價價 $39,887,570 受空間限制）');
  });
});

describe('階段 4b 第三輪：市場節奏（重試間隔與出價排序）', () => {
  it('未簽球員按 Overall 排序（降價的優質球員不沉底）', () => {
    const cheap = mkPlayer('cheap', null, { overall: 79, age: 30, pool: 'freeAgent' });
    const pricey = mkPlayer('pricey', null, { overall: 72, age: 30, pool: 'freeAgent' });
    const league = mkLeague([mkTeam('T1', [])], [cheap, pricey], { userTeamId: 'T1' });
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    // 72 分球員要價約 $7M，79 分約 $14M；降價後 79 分者要價可能低於 72 分者，
    // 排序仍應以 Overall 為先。
    fa.players[cheap.id]!.askingSalary = 5_000_000;
    const list = listUnsignedFreeAgents(fa, league);
    assert.equal(list[0].player.id, 'cheap', 'OVR 79 應排在 OVR 72 之前，不論要價');
  });

  it('無報價者重試間隔為 2 天（非 4 天），30 天市場內有足夠決定機會', () => {
    const p = mkPlayer('p', null, { overall: 75, age: 28, pool: 'freeAgent' });
    const league = mkLeague([mkTeam('T1', []), mkTeam('T2', [])], [p], { userTeamId: 'T1' });
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    fa.players[p.id]!.decisionDay = 1;
    advanceFreeAgencyDay(fa, league, createRng(2));
    const after = fa.players[p.id]!;
    assert.equal(after.decisionDay, 3, `無報價重試應為決定日 +2（1 → 3），實際 ${after.decisionDay}`);
    assert.equal(after.retries, 1);
  });

  it('重試決定日不得超過市場總天數（市場最後一天仍有決定機會）', () => {
    const p = mkPlayer('p', null, { overall: 75, age: 28, pool: 'freeAgent' });
    const league = mkLeague([mkTeam('T1', []), mkTeam('T2', [])], [p], { userTeamId: 'T1' });
    const fa = createFreeAgencyState(league, { rng: createRng(1) });
    assert.equal(fa.maxDays, 30, '市場預設 30 天');
    // 把時間推到第 28 天，決定日設為 29：推進到 29 時重試應停在 30，而非 31。
    fa.dayIndex = 28;
    fa.players[p.id]!.decisionDay = 29;
    advanceFreeAgencyDay(fa, league, createRng(2));
    assert.equal(fa.players[p.id]!.decisionDay, 30, `重試日應封頂於市場最後一天 30，實際 ${fa.players[p.id]!.decisionDay}`);
  });
});
