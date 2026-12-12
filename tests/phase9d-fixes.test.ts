/**
 * 階段 9B 修正回合測試：退休球員清除、職員合約到期、中文對照、
 * 年度最佳教練名字、RFA 報價單配對／放走、季前賽對手分散。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  guidedStaffView, guidedResolveExpiredStaff, guidedStepView,
  guidedRunPreseason, guidedPreseasonView, startGuidedNegotiation,
} from '../src/lib/guided.ts';
import {
  createFreeAgencyState, listUnsignedFreeAgents, submitOffer,
  issueQualifyingOffer, pendingRfaMatches, resolveRfaMatch,
  advanceFreeAgencyDay, expectedSalary, purgeRetiredFromMarket,
} from '../src/lib/freeAgency.ts';
import { validateTrade } from '../src/lib/trade.ts';
import { playoffResultZh, PLAYOFF_RESULT_ZH } from '../src/lib/history.ts';
import { tacticsStyleZh, TACTICS_STYLE_ZH } from '../src/lib/tactics.ts';
import { selectAwards, ballotsToAwards } from '../src/lib/awards.ts';
import { expiredStaffOfTeam } from '../src/lib/staff.ts';
import { aiFillRosters } from '../src/lib/offseason.ts';
import { payrollBelowFloor, trimTeamToRegularLimits } from '../src/lib/waivers.ts';
import { playoffRotation } from '../src/lib/playoffs.ts';
import { createRng } from '../src/lib/rng.ts';
import { mkLeague, mkPlayer, mkTeam, mkContract } from './phase4-helpers.ts';
import type { League, Player, Position, Staff } from '../src/types.ts';

const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function guidedLeague(step: string, teamSizes: Record<string, number>): League {
  const teams = Object.keys(teamSizes).map((id) => mkTeam(id, []));
  const league = mkLeague(teams, [], {
    userTeamId: 'T1', seasonYear: 2027, currentDate: '2027-07-01', phase: 'freeAgency',
  });
  for (const team of teams) {
    const players: Player[] = [];
    for (let i = 0; i < teamSizes[team.id]!; i++) {
      const p = mkPlayer(`${team.id}-p${i}`, team.id, {
        overall: 72, age: 27, position: POSITIONS[i % 5],
      });
      league.players.push(p);
      players.push(p);
      mkContract(league, p, team.id, [8_000_000, 8_000_000], { yearsRemaining: 2 });
    }
    team.rosterIds = players.map((p) => p.id);
  }
  league.guidedOffseason = {
    version: 1, seasonYear: 2027, completedSeason: 2026, currentStep: step,
    completedSteps: [], stepSummaries: {}, pendingRequirements: [], notifications: [],
    history: [],
    timing: { startedAt: '2027-06-25', updatedAt: '2027-06-25', stepStartedAt: '2027-06-25' },
    rngCounter: 0, settled: {}, negotiationSessions: {},
    offseasonState: null, freeAgencyState: null, negotiationState: null,
    freeAgency: {
      startDate: '2027-07-01', moratoriumEndDate: '2027-07-05',
      signingOpensDate: '2027-07-06', dayIndex: 0, closed: false,
      signedCount: 0, userTargetPlayerIds: [],
    },
  } as never;
  return league;
}

test('9B 修正：退休球員不出現在自由市場、不可報價／交易／談判', () => {
  const league = guidedLeague('freeAgency', { T1: 14, T2: 14 });
  const retired = mkPlayer('fa-retired', null, { overall: 84, age: 42, pool: 'freeAgent' });
  retired.retired = true;
  const active = mkPlayer('fa-active', null, { overall: 76, age: 28, pool: 'freeAgent' });
  league.players.push(retired, active);
  const fa = createFreeAgencyState(league, {
    rng: createRng(3),
    extraFreeAgents: [{
      playerId: 'fa-retired', prevTeamId: 'T1', prevSalary: 30_000_000,
      isRfa: false, qualifyingOffer: null,
    }],
  });
  assert.equal(fa.players['fa-retired'], undefined, '退休者不得登記進市場');
  assert.ok(!listUnsignedFreeAgents(fa, league).some((r) => r.player.id === 'fa-retired'));
  assert.ok(listUnsignedFreeAgents(fa, league).some((r) => r.player.id === 'fa-active'));
  // 殘留登記（舊存檔）亦可清除
  fa.players['fa-retired'] = { ...fa.players['fa-active']!, playerId: 'fa-retired' };
  assert.equal(purgeRetiredFromMarket(fa, league), 1);
  assert.equal(fa.players['fa-retired'], undefined);
  // 報價與談判擋下
  fa.players['fa-retired'] = { ...fa.players['fa-active']!, playerId: 'fa-retired' };
  const offer = submitOffer(fa, league, {
    playerId: 'fa-retired', teamId: 'T1', years: 1,
    annualSalaries: [5_000_000], exception: 'capSpace',
  });
  assert.equal(offer.ok, false);
  assert.match(offer.violations.join(''), /已退休/);
  const neg = startGuidedNegotiation(league, { playerId: 'fa-retired', kind: 'freeAgency' });
  assert.equal(neg.ok, false);
  assert.match(neg.violations.join(''), /已退休/);
  // 交易擋下（退休者即使掛在名單上）
  const onRoster = league.players.find((p) => p.id === 'T2-p0')!;
  onRoster.retired = true;
  const trade = validateTrade(league, {
    fromTeamId: 'T2', toTeamId: 'T1',
    fromPlayers: ['T2-p0'], toPlayers: ['T1-p0'], fromPicks: [], toPicks: [],
  }, '2027-07-01');
  assert.equal(trade.ok, false);
  assert.match(trade.violations.join(''), /已退休/);
});

function mkStaff(id: string, teamId: string, role: Staff['role'], years: number): Staff {
  return {
    id, teamId, name: id, role, age: 50, salary: 2_000_000,
    contractYearsRemaining: years, hiredOn: '2026-10-01',
    skills: {}, potential: 'B',
  } as unknown as Staff;
}

test('9B 修正：職員合約到期擋關待決，續約／放走皆正確處理', () => {
  const league = guidedLeague('staff', { T1: 14, T2: 14 });
  const coach = mkStaff('coach-1', 'T1', 'headCoach', 0);
  const cfo = mkStaff('cfo-1', 'T1', 'cfo', 0);
  const gm = mkStaff('gm-1', 'T1', 'generalManager', 2);
  league.staff = [coach, cfo, gm];
  league.teams[0]!.staffIds = [coach.id, cfo.id, gm.id];
  league.staffMarket = [];
  const view = guidedStaffView(league);
  assert.deepEqual(view.expiringStaff.map((s) => s.id).sort(), ['cfo-1', 'coach-1']);
  assert.ok(view.expiringStaff.every((s) => s.expired && s.contractYearsRemaining === 0));
  const pending = guidedStepView(league).pendingRequirements;
  assert.ok(pending.some((s) => s.includes('職員合約到期待決定') && s.includes('coach-1')));
  // 續約總教練 2 年
  const renewed = guidedResolveExpiredStaff(league, 'coach-1', true, 2);
  assert.equal(renewed.ok, true, renewed.violations.join(';'));
  assert.equal(coach.contractYearsRemaining, 2);
  // 放走財務長：不付買斷、回市場、職位空缺
  const released = guidedResolveExpiredStaff(league, 'cfo-1', false);
  assert.equal(released.ok, true, released.violations.join(';'));
  assert.equal(cfo.teamId, null);
  assert.ok((league.staffMarket ?? []).some((s) => s.id === 'cfo-1'));
  assert.ok(!(league.teams[0]!.deadMoney ?? []).some((d) => d.playerId === 'cfo-1'));
  assert.deepEqual(expiredStaffOfTeam(league, 'T1'), []);
  // 未到期者不可走放走路徑
  const bad = guidedResolveExpiredStaff(league, 'gm-1', false);
  assert.equal(bad.ok, false);
});

test('9B 修正：季後賽結果與戰術風格中文對照完整', () => {
  assert.equal(playoffResultZh('firstRound'), '季後賽首輪');
  assert.equal(playoffResultZh('playIn'), '附加賽');
  assert.equal(playoffResultZh('conferenceFinals'), '分區決賽');
  for (const zh of Object.values(PLAYOFF_RESULT_ZH)) {
    assert.ok(!/[a-zA-Z]/.test(zh), zh);
  }
  assert.equal(tacticsStyleZh('fastThree'), '快節奏三分');
  for (const zh of Object.values(TACTICS_STYLE_ZH)) {
    assert.ok(!/[a-zA-Z]/.test(zh), zh);
  }
});

test('9B 修正：年度最佳教練獎項帶教練名字', () => {
  const teams = [mkTeam('T1', []), mkTeam('T2', [])];
  const players: Player[] = [];
  for (const team of teams) {
    for (let i = 0; i < 10; i++) {
      const p = mkPlayer(`${team.id}-p${i}`, team.id, {
        overall: 75, position: POSITIONS[i % 5],
      });
      players.push(p);
    }
    team.rosterIds = players.filter((p) => p.teamId === team.id).map((p) => p.id);
  }
  const coach = mkStaff('coach-t1', 'T1', 'headCoach', 2);
  coach.name = '測試教練甲';
  const coach2 = mkStaff('coach-t2', 'T2', 'headCoach', 2);
  coach2.name = '測試教練乙';
  const ballots = selectAwards({
    season: 2026,
    lines: players.map((p) => ({
      playerId: p.id, teamId: p.teamId!, gp: 78, minutes: 2000, points: 1000,
      rebounds: 400, assists: 300, steals: 80, blocks: 40, turnovers: 150,
      fouls: 150, fgMade: 400, fgAtt: 900, threeMade: 100, threeAtt: 300,
      ftMade: 150, ftAtt: 200, ppg: 12.8, rpg: 5.1, apg: 3.8, spg: 1, bpg: 0.5,
      fgPct: 0.44, threePct: 0.33, ftPct: 0.75,
    })) as never,
    standings: [
      { teamId: 'T1', wins: 60, losses: 22 },
      { teamId: 'T2', wins: 30, losses: 52 },
    ] as never,
    players, teams, staff: [coach, coach2],
  });
  const coy = ballots.find((b) => b.type === 'CoachOfYear')!;
  assert.equal(coy.winnerCoachName, '測試教練甲');
  assert.equal(coy.candidates[0]!.coachName, '測試教練甲');
  const award = ballotsToAwards(ballots, 2026).find((a) => a.type === 'CoachOfYear')!;
  assert.equal(award.coachName, '測試教練甲');
  assert.equal(award.teamId, 'T1');
});

test('9B 修正：RFA 收到報價單後玩家可配對或放走；AI 原球隊會配對合理價', () => {
  const build = () => {
    const league = guidedLeague('freeAgency', { T1: 14, T2: 14 });
    const rfa = mkPlayer('rfa-1', null, { overall: 78, age: 23, pool: 'freeAgent', yearsInTeam: 3 });
    league.players.push(rfa);
    const fa = createFreeAgencyState(league, {
      rng: createRng(5),
      extraFreeAgents: [{
        playerId: 'rfa-1', prevTeamId: 'T1', prevSalary: 6_000_000,
        isRfa: true, qualifyingOffer: 7_500_000,
      }],
    });
    issueQualifyingOffer(fa, league, 'rfa-1');
    const ask = expectedSalary(rfa, 2027);
    const sheet = submitOffer(fa, league, {
      playerId: 'rfa-1', teamId: 'T2', years: 3,
      annualSalaries: [ask, ask, ask], exception: 'capSpace',
    });
    assert.equal(sheet.ok, true, sheet.violations.join(';'));
    assert.equal(sheet.isOfferSheet, true);
    assert.equal(pendingRfaMatches(fa).length, 1);
    return { league, fa, rfa };
  };
  // 玩家配對留人
  {
    const { league, fa, rfa } = build();
    const r = resolveRfaMatch(fa, league, 'rfa-1', true);
    assert.equal(r.ok, true, r.violations.join(';'));
    assert.equal(rfa.teamId, 'T1');
  }
  // 玩家放走
  {
    const { league, fa, rfa } = build();
    const r = resolveRfaMatch(fa, league, 'rfa-1', false);
    assert.equal(r.ok, true, r.violations.join(';'));
    assert.equal(rfa.teamId, 'T2');
  }
  // AI 原球隊（T2 的 RFA 被 T1 報價）：推進一天自動配對合理價
  {
    const league = guidedLeague('freeAgency', { T1: 14, T2: 14 });
    const rfa = mkPlayer('rfa-2', null, { overall: 78, age: 23, pool: 'freeAgent', yearsInTeam: 3 });
    league.players.push(rfa);
    const fa = createFreeAgencyState(league, {
      rng: createRng(5),
      extraFreeAgents: [{
        playerId: 'rfa-2', prevTeamId: 'T2', prevSalary: 6_000_000,
        isRfa: true, qualifyingOffer: 7_500_000,
      }],
    });
    issueQualifyingOffer(fa, league, 'rfa-2');
    const ask = expectedSalary(rfa, 2027);
    const sheet = submitOffer(fa, league, {
      playerId: 'rfa-2', teamId: 'T1', years: 3,
      annualSalaries: [ask, ask, ask], exception: 'capSpace',
    });
    assert.equal(sheet.ok, true, sheet.violations.join(';'));
    advanceFreeAgencyDay(fa, league, createRng(9));
    assert.equal(fa.rfa['rfa-2']!.matched, true, 'AI 原球隊應配對合理價報價單');
    assert.equal(rfa.teamId, 'T2');
  }
});

test('9B 修正：季前賽每隊對手分散（4–5 場、對手不重複）', () => {
  const sizes: Record<string, number> = {};
  for (let i = 1; i <= 30; i++) sizes[`T${i}`] = 14;
  const league = guidedLeague('preseason', sizes);
  league.userTeamId = 'T1';
  const r = guidedRunPreseason(league, {});
  assert.equal(r.ok, true, r.violations.join(';'));
  const view = guidedPreseasonView(league);
  assert.equal(view.games.length, 70);
  const opponents = new Map<string, string[]>();
  for (const game of view.games) {
    opponents.set(game.homeTeamId, [...(opponents.get(game.homeTeamId) ?? []), game.awayTeamId]);
    opponents.set(game.awayTeamId, [...(opponents.get(game.awayTeamId) ?? []), game.homeTeamId]);
  }
  for (const [teamId, opps] of opponents) {
    assert.ok(opps.length >= 4 && opps.length <= 5, `${teamId} ${opps.length} 場`);
    assert.equal(new Set(opps).size, opps.length, `${teamId} 對手重複：${opps.join(',')}`);
  }
});

test('9B 修正第二輪：開季裁員不裁核心選項年球星、不跌破最低薪資線', () => {
  const league = guidedLeague('opening', { T1: 0, T2: 14 });
  const t1 = league.teams[0]!;
  // 87 分球星：選項年 $50M、未執行（剩餘保障 $0，舊版裁員排第一）
  const star = mkPlayer('star-option', 'T1', { overall: 87, age: 30, position: 'PG' });
  league.players.push(star);
  mkContract(league, star, 'T1', [50_000_000], {
    yearsRemaining: 1, playerOption: true, optionYear: '2027-28', optionExercised: false,
  });
  for (let i = 0; i < 16; i++) {
    const p = mkPlayer(`T1-fill${i}`, 'T1', { overall: 72, age: 27, position: POSITIONS[i % 5] });
    league.players.push(p);
    mkContract(league, p, 'T1', [8_000_000, 8_000_000], { yearsRemaining: 2 });
  }
  t1.rosterIds = league.players.filter((p) => p.teamId === 'T1').map((p) => p.id);
  assert.equal(t1.rosterIds.length, 17);
  const trim = trimTeamToRegularLimits(league, t1, '2027-10-20');
  assert.equal(trim.waived.length, 2);
  assert.ok(!trim.waived.some((w) => w.playerId === 'star-option'), '核心球星不得被裁');
  assert.equal(star.teamId, 'T1');
  assert.equal(payrollBelowFloor(league, 'T1').below, false, '裁員後不得跌破最低薪資線');
});

test('9B 修正第二輪：名單滿 15 人低於底線時裁非核心換溢價約', () => {
  const league = guidedLeague('opening', { T1: 14, T2: 0 });
  const t2 = league.teams[1]!;
  for (let i = 0; i < 14; i++) {
    const p = mkPlayer(`T2-p${i}`, 'T2', { overall: 76, age: 27, position: POSITIONS[i % 5] });
    league.players.push(p);
    mkContract(league, p, 'T2', [10_000_000, 10_000_000], { yearsRemaining: 2 });
  }
  const cheap = mkPlayer('T2-cheap', 'T2', { overall: 65, age: 24, position: 'SG' });
  league.players.push(cheap);
  mkContract(league, cheap, 'T2', [2_000_000], { yearsRemaining: 1 });
  t2.rosterIds = league.players.filter((p) => p.teamId === 'T2').map((p) => p.id);
  const faPlayer = mkPlayer('fa-premium', null, { overall: 76, age: 28, pool: 'freeAgent' });
  league.players.push(faPlayer);
  // 擴大池備援（第一張溢價約受單張上限封頂時，第二輪裁員換人簽他補滿缺口）
  league.players.push(mkPlayer('unsigned-backup', null, { overall: 70, age: 25 }));
  createFreeAgencyState(league, { rng: createRng(4) });
  assert.equal(payrollBelowFloor(league, 'T2').below, true);
  const fill = aiFillRosters(league, createRng(4));
  assert.ok(fill.waived.some((w) => w.teamId === 'T2' && w.playerId === 'T2-cheap'),
    '應裁掉最便宜的非核心球員騰名額');
  assert.equal(faPlayer.teamId, 'T2', '應簽下溢價約補底線');
  assert.equal(t2.rosterIds.length, 15);
  assert.equal(payrollBelowFloor(league, 'T2').below, false, '補完應達最低薪資線');
});

test('9B 修正第二輪：市場池見底時擴大無合約池溢價簽約守底線', () => {
  const league = guidedLeague('opening', { T1: 14, T2: 0 });
  const t2 = league.teams[1]!;
  for (let i = 0; i < 10; i++) {
    const p = mkPlayer(`T2-p${i}`, 'T2', { overall: 76, age: 27, position: POSITIONS[i % 5] });
    league.players.push(p);
    mkContract(league, p, 'T2', [12_000_000, 12_000_000], { yearsRemaining: 2 });
  }
  t2.rosterIds = league.players.filter((p) => p.teamId === 'T2').map((p) => p.id);
  // 無合約池球員（未登記進市場、pool 未標記）
  for (let i = 0; i < 6; i++) {
    league.players.push(mkPlayer(`unsigned-${i}`, null, {
      overall: 70, age: 25, position: POSITIONS[i % 5],
    }));
  }
  createFreeAgencyState(league, { rng: createRng(4) });
  assert.equal(payrollBelowFloor(league, 'T2').below, true);
  const fill = aiFillRosters(league, createRng(4));
  assert.ok(fill.signed.filter((s) => s.teamId === 'T2').length >= 4,
    '應從擴大池簽人守底線，而非底薪補滿後補發');
  assert.equal(payrollBelowFloor(league, 'T2').below, false, '補完應達最低薪資線');
});

test('9B 修正第二輪：季後賽輪替 benchOrder 過時時以名單球員補齊不拋錯', () => {
  const players: Player[] = [];
  for (let i = 0; i < 13; i++) {
    players.push(mkPlayer(`rot-p${i}`, 'T1', { overall: 85 - i, position: POSITIONS[i % 5] }));
  }
  const team = mkTeam('T1', players);
  // 先發有效、benchOrder 只剩 1 名在名單內（其餘已離隊）
  team.rotation = {
    starters: players.slice(0, 5).map((p) => p.id),
    benchOrder: ['rot-p5', 'gone-1', 'gone-2'],
    targetMinutes: Object.fromEntries(players.slice(0, 6).map((p) => [p.id, 30])),
    auto: true,
  } as never;
  const plan = playoffRotation(team, players);
  assert.equal(plan.starters.length + plan.benchOrder.length, 8);
  assert.equal(Object.values(plan.targetMinutes).reduce((a, b) => a + b, 0), 240);
});
