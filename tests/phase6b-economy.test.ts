/**
 * 階段 6b 測試：最低薪資線缺口修正（見 scripts/phase6b-economy-probe3.ts 的
 * 2030 休賽期逐日追蹤——PHX 薪資 $123M、空間 $108M、缺口 $85M，卻在
 * 30 天市場只簽下 1 人、缺口 $50.7M 全靠補發）。
 * 機制原因（皆以探針實測確認）：
 *  1. 升級先於新報價：舊報價升級先吃光有效空間，新球員只拿到底薪；
 *  2. 溢價 1.3×要價對低要價中段球員仍低於全額中產（109 張溢價報價 108 張輸給別隊）；
 *  3. 薪水項 150 封頂讓中產報價與溢價報價同分、只能比爭冠；
 *  4. 空間被未成交球星報價佔住時，新球員拿到的是底薪羞辱價（永遠簽不下來）。
 * 跑法：node --test tests/phase6b-economy.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import {
  createFreeAgencyState,
  expectedSalary,
  scoreOffer,
  submitOffer,
} from '../src/lib/freeAgency.ts';
import { aiTeamsMakeOffers } from '../src/lib/offseason.ts';
import {
  maxSalary,
  minSalaryLineForSeason,
  salaryCapForSeason,
  teamPayroll as teamPayrollSalary,
} from '../src/lib/salary.ts';
import { mkPlayer, mkTeam, mkLeague, mkContract, fillRoster } from './phase4-helpers.ts';

const CAP_2026 = 164_961_000;

/** T2：2 名 $40M 球星＋底薪補滿 13 人，薪資約 $94M、空間約 $71M、遠低於底線 $148.5M。 */
function leagueWithFloorTeam(): { league: ReturnType<typeof mkLeague>; fa: ReturnType<typeof mkPlayer> } {
  const fa = mkPlayer('fa', null, { overall: 76, age: 28, pool: 'freeAgent' });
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

function floorGapOf(league: ReturnType<typeof mkLeague>, teamId: string): number {
  const t = league.teams.find((x) => x.id === teamId)!;
  const payroll = teamPayrollSalary(t, league.players.filter((p) => p.teamId === teamId), 2026).payroll;
  return Math.max(0, minSalaryLineForSeason(2026) - payroll);
}

describe('階段 6b：底線溢價加碼——缺口分攤', () => {
  it('低於底線的球隊開價＝要價 ×1.3＋底線缺口 ÷ 待補名額（以空間與頂薪為上限）', () => {
    const { league, fa } = leagueWithFloorTeam();
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    const asking = expectedSalary(fa, 2026);
    assert.equal(asking, Math.round(0.041 * CAP_2026), 'OVR 76 要價應為佔帽 4.1%（階段10 3.3%→4.1%）');
    aiTeamsMakeOffers(state, league, createRng(2));
    const offer = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T2');
    assert.ok(offer, 'T2 應對自由球員出價');
    assert.equal(offer.exception, 'capSpace', '應以空間報價');
    const gap = floorGapOf(league, 'T2');
    const holes = Math.max(1, BALANCE.salary.rosterMaxRegular - 13);
    const expected = Math.min(
      Math.round(asking * BALANCE.salary.floorPremiumPct) + Math.round(gap / holes),
      maxSalary(9, CAP_2026),
    );
    assert.equal(offer.annualSalaries[0], expected, `首年應為要價 ×1.3＋缺口分攤＝$${expected}，實際 $${offer.annualSalaries[0]}`);
    assert.ok(expected > asking * 2, `加碼後首年應超過要價 2 倍（實際 $${expected} vs 要價 $${asking}），否則仍輸全額中產`);
  });

  it('已達底線的球隊不加碼，按要價開價', () => {
    const fa = mkPlayer('fa', null, { overall: 76, age: 28, pool: 'freeAgent' });
    const t3stars = [
      mkPlayer('t3-a', 'T3', { overall: 85, age: 28 }),
      mkPlayer('t3-b', 'T3', { overall: 85, age: 28 }),
      mkPlayer('t3-c', 'T3', { overall: 85, age: 28 }),
    ];
    const t3 = mkTeam('T3', t3stars, { wins: 41, losses: 41 });
    const league = mkLeague([mkTeam('T1', []), t3], [fa, ...t3stars], { userTeamId: 'T1' });
    for (const s of t3stars) mkContract(league, s, 'T3', [45_000_000, 45_000_000, 45_000_000], { yearsRemaining: 3 });
    fillRoster(league, t3, 14, 74);
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    const asking = expectedSalary(fa, 2026);
    aiTeamsMakeOffers(state, league, createRng(2));
    const offer = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T3');
    assert.ok(offer, 'T3 應對自由球員出價');
    // 階段 9 修正回合：競爭隊出價積極度 ×1.02，已達底線者不加碼、
    // 首年＝要價×競爭隊積極度。
    const expected = Math.round(asking * BALANCE.ai.behavior.offerAskingMultByPhase.competitive!);
    assert.equal(offer.annualSalaries[0], expected, `已達底線應按要價×1.02 開價 $${expected}，實際 $${offer.annualSalaries[0]}`);
  });
});

describe('階段 6b：薪水項封頂放寬到 5 倍要價', () => {
  it('3 倍要價報價的薪水項為 300（舊版封頂 150，與中產報價同分）', () => {
    const fa = mkPlayer('fa', null, { overall: 77, age: 30, draftYear: 2020, pool: 'freeAgent' });
    const team = mkTeam('T2', [], { wins: 41, losses: 41 });
    const league = mkLeague([mkTeam('T1', []), team], [fa], { userTeamId: 'T1' });
    fillRoster(league, team, 14, 70);
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    const asking = expectedSalary(fa, 2026);
    const triple = scoreOffer(state, league, fa, {
      playerId: fa.id, teamId: 'T2', years: 1, annualSalaries: [asking * 3], exception: 'capSpace',
    });
    assert.ok(Math.abs(triple.parts.salary - 300) < 0.01, `3 倍報價薪水項應為 300，實際 ${triple.parts.salary}`);
    const sixfold = scoreOffer(state, league, fa, {
      playerId: fa.id, teamId: 'T2', years: 1, annualSalaries: [asking * 6], exception: 'capSpace',
    });
    assert.equal(sixfold.parts.salary, 500, `6 倍報價薪水項應封頂於 500，實際 ${sixfold.parts.salary}`);
  });
});

describe('階段 6b：新報價優先於舊報價升級', () => {
  it('空間被球星舊報價佔住時，新中段球員仍先拿到足額溢價、舊報價只用剩餘空間升級', () => {
    // 新球員改為 OVR 82（要價約 $20.1M），溢價約 $37.9M；球星舊報價 $31M，
    // 有效空間 $40M。舊順序（升級先）會讓球星先升到 $49.5M、吃掉 $18.5M，
    // 新球員只剩 $21.5M；新順序（新報價先）新球員應拿到足額溢價 $37.9M。
    const fa = mkPlayer('fa', null, { overall: 82, age: 28, pool: 'freeAgent' });
    const t2stars = [
      mkPlayer('t2-a', 'T2', { overall: 85, age: 28 }),
      mkPlayer('t2-b', 'T2', { overall: 85, age: 28 }),
    ];
    const t2 = mkTeam('T2', t2stars, { wins: 20, losses: 62 });
    const league = mkLeague([mkTeam('T1', []), t2], [fa, ...t2stars], { userTeamId: 'T1' });
    for (const s of t2stars) mkContract(league, s, 'T2', [40_000_000, 40_000_000, 40_000_000], { yearsRemaining: 3 });
    fillRoster(league, t2, 13, 74);
    const star = mkPlayer('star', null, { overall: 90, age: 28, pool: 'freeAgent' });
    league.players.push(star);
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    const seeded = submitOffer(state, league, {
      playerId: star.id, teamId: 'T2', years: 3,
      annualSalaries: [31_000_000, 32_550_000, 34_100_000], exception: 'capSpace',
    });
    assert.ok(seeded.ok, `預埋球星報價應成功，收到 ${JSON.stringify(seeded.violations)}`);
    const asking = expectedSalary(fa, 2026);
    const capSpace = teamPayrollSalary(t2, league.players.filter((p) => p.teamId === 'T2'), 2026).capSpace;
    const effSpace = capSpace - 31_000_000;
    const gap = floorGapOf(league, 'T2') - 31_000_000;
    const holes = Math.max(1, BALANCE.salary.rosterMaxRegular - 13);
    const expectedFa = Math.min(
      Math.round(asking * BALANCE.salary.floorPremiumPct) + Math.round(gap / holes),
      effSpace,
      maxSalary(9, CAP_2026),
    );
    aiTeamsMakeOffers(state, league, createRng(2));
    const offer = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T2');
    assert.ok(offer, 'T2 應對新球員出價');
    assert.equal(offer.exception, 'capSpace', '新球員應以空間報價');
    assert.equal(offer.annualSalaries[0], expectedFa, `新球員應先拿到足額溢價 $${expectedFa}（舊順序只剩約 $21.5M），實際 $${offer.annualSalaries[0]}`);
    // 舊球星報價：只用新報價剩下的空間升級（剩餘空間＋舊報價自身佔用仍低於要價，
    // 故升級為剩餘空間全開，而非要價）。
    const starOffers = (state.offers[star.id] ?? []).filter((o) => o.teamId === 'T2');
    assert.equal(starOffers.length, 1, '同一隊對同一球員應只有一張在外報價');
    const expectedStar = Math.min(effSpace - expectedFa + 31_000_000, expectedSalary(star, 2026));
    assert.equal(starOffers[0].annualSalaries[0], expectedStar, `球星舊報價應升級為剩餘空間 $${expectedStar}，實際 $${starOffers[0].annualSalaries[0]}`);
  });
});

describe('階段 6b：空間被佔住時不開底薪羞辱價', () => {
  it('有空間但全被未成交報價佔住的新球員，當天不拿到底薪（等空間釋放再出價）', () => {
    const { league, fa } = leagueWithFloorTeam();
    const starA = mkPlayer('starA', null, { overall: 90, age: 28, pool: 'freeAgent' });
    const starB = mkPlayer('starB', null, { overall: 88, age: 28, pool: 'freeAgent' });
    league.players.push(starA, starB);
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    // 預埋兩張球星報價各 $33M，共佔 $66M（T2 空間約 $71M，剩約 $5M < 新球員要價 $5.4M；
    // 單張報價不得超過頂薪 $49.5M，故分兩張預埋）。
    for (const s of [starA, starB]) {
      const seeded = submitOffer(state, league, {
        playerId: s.id, teamId: 'T2', years: 3,
        annualSalaries: [33_000_000, 34_650_000, 36_300_000], exception: 'capSpace',
      });
      assert.ok(seeded.ok, `預埋球星報價應成功，收到 ${JSON.stringify(seeded.violations)}`);
    }
    aiTeamsMakeOffers(state, league, createRng(2));
    const offer = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T2');
    // 底薪羞辱價應被跳過；全額中產是真實例外（$15M），可以開，不在此限。
    assert.ok(!offer || offer.exception !== 'minimum', `空間被佔住時不應給新球員開底薪，實際 ${offer ? `${offer.exception} $${offer.annualSalaries[0]}` : '無報價'}`);
  });

  it('真沒空間的球隊不受影響（空間 − hold < 要價時仍按階梯出價）', () => {
    const fa = mkPlayer('fa', null, { overall: 76, age: 28, pool: 'freeAgent' });
    const t2stars = [mkPlayer('t2-a', 'T2', { overall: 85, age: 28 })];
    const t2 = mkTeam('T2', t2stars, { wins: 40, losses: 42 });
    const league = mkLeague([mkTeam('T1', []), t2], [fa, ...t2stars], { userTeamId: 'T1' });
    // 1 名 $40M 球星＋底薪補滿 14 人：薪資約 $160M、已超薪資帽（空間為負），
    // 應走全額中產而非被跳過。
    mkContract(league, t2stars[0], 'T2', [40_000_000, 40_000_000, 40_000_000], { yearsRemaining: 3 });
    fillRoster(league, t2, 14, 74);
    const state = createFreeAgencyState(league, { rng: createRng(1) });
    aiTeamsMakeOffers(state, league, createRng(2));
    const offer = (state.offers[fa.id] ?? []).find((o) => o.teamId === 'T2');
    assert.ok(offer, '沒空間的球隊仍應出價（走中產階梯）');
    assert.notEqual(offer.exception, 'minimum', `沒空間的球隊應走中產、不是底薪，實際 ${offer.exception}`);
  });
});
