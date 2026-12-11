/**
 * 階段 8 修正回合單元測試：影響幅度上限、士氣不漂移、玩家預設戰術、
 * 要求交易撤回、職員薪資上限取捨。
 * 跑法：node --test tests/phase8b-balance.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/config.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import {
  chemistryOf, moraleOf, recordTradeDemand, simEffectBreakdown, simEffectForTeam,
  updateChemistryMonthly, updateMoraleMonthly,
} from '../src/lib/morale.ts';
import { tacticsFit, tacticsGameModifier } from '../src/lib/tactics.ts';
import { defaultRotation } from '../src/lib/rotation.ts';
import { salaryForGrade, staffByRole } from '../src/lib/staff.ts';
import { teamPlayers as teamPlayersOf } from '../src/lib/personnelUtil.ts';
import { mkLeague, mkPlayer, mkTeam, baseRatings } from './phase4-helpers.ts';
import type { Player, Tactics } from '../src/types.ts';

function loadRosterPlayers(): Player[] {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  return (data.players as Player[]).filter((p) => p.teamId);
}

test('士氣＋化學合計影響不超過上限（±0.7pp），中性點影響為 0', () => {
  assert.ok(BALANCE.chemistry.simEffectCap <= 0.007, 'simEffectCap 應 ≤0.007（修正回合）');
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 3 });
  const teamId = league.userTeamId;
  // 極端最好／最壞
  for (const p of league.players.filter((x) => x.teamId === teamId)) moraleOf(league, p.id).morale = 100;
  chemistryOf(league, teamId).score = 100;
  assert.equal(simEffectForTeam(league, teamId), BALANCE.chemistry.simEffectCap);
  for (const p of league.players.filter((x) => x.teamId === teamId)) moraleOf(league, p.id).morale = 0;
  chemistryOf(league, teamId).score = 0;
  assert.equal(simEffectForTeam(league, teamId), -BALANCE.chemistry.simEffectCap);
  // 合計範圍（最好 vs 最壞命中率差）≤1.4pp
  assert.ok(2 * BALANCE.chemistry.simEffectCap <= 0.014);
  // 中性點：正常球隊影響接近 0
  for (const p of league.players.filter((x) => x.teamId === teamId)) {
    moraleOf(league, p.id).morale = BALANCE.morale.moraleNeutral;
  }
  chemistryOf(league, teamId).score = BALANCE.chemistry.chemistryNeutral;
  const bd = simEffectBreakdown(league, teamId);
  assert.equal(bd.total, 0);
  assert.equal(bd.moraleNeutral, BALANCE.morale.moraleNeutral);
  assert.equal(bd.chemistryNeutral, BALANCE.chemistry.chemistryNeutral);
});

test('聯盟平均士氣／化學不長期漂移（連續 24 次月更新，平均在中性 ±5 內）', () => {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 1 });
  // 月更新不打比賽：戰績為 0 勝 0 敗（勝率 0.5 中性），其餘因素照常。
  // 24 個月 ≈ 2 季的月更新量，驗證結構性負漂移已修（舊版平均漂到 48.9）。
  for (let i = 0; i < 24; i++) {
    updateMoraleMonthly(league);
    updateChemistryMonthly(league);
  }
  const morales = league.players.filter((p) => p.teamId).map((p) => moraleOf(league, p.id).morale);
  const meanMorale = morales.reduce((a, b) => a + b, 0) / morales.length;
  assert.ok(
    Math.abs(meanMorale - BALANCE.morale.moraleNeutral) <= 5,
    `聯盟平均士氣 ${meanMorale.toFixed(1)} 應在中性 ${BALANCE.morale.moraleNeutral} ±5 內`,
  );
  const chems = league.teams.map((t) => chemistryOf(league, t.id).score);
  const meanChem = chems.reduce((a, b) => a + b, 0) / chems.length;
  assert.ok(
    Math.abs(meanChem - BALANCE.chemistry.chemistryNeutral) <= 5,
    `聯盟平均化學 ${meanChem.toFixed(1)} 應在中性 ${BALANCE.chemistry.chemistryNeutral} ±5 內`,
  );
});

test('戰術影響不超過上限：配合懲罰／教練執行／總影響皆在設定上限內', () => {
  assert.ok(BALANCE.tactics.fitPenaltyMax <= 0.01);
  assert.ok(BALANCE.tactics.coachExecutionMax <= 0.012);
  assert.ok(BALANCE.tactics.totalFgDeltaMax <= 0.02);
  assert.ok(BALANCE.tactics.styleMismatchPenalty <= 0.005);
  // 極端不配合陣容：fitPenalty 不低於 −fitPenaltyMax，fgDelta 不低於 −totalFgDeltaMax
  const players: Player[] = [];
  for (let i = 0; i < 10; i++) {
    const p = mkPlayer(`x${i}`, 'T1', { overall: 78 });
    p.ratings = baseRatings(78);
    p.ratings.threePoint = 30;
    p.ratings.postControl = 30;
    p.ratings.closeShot = 30;
    p.ratings.speed = 40;
    players.push(p);
  }
  const mins = Object.fromEntries(players.map((p) => [p.id, 24]));
  const badTactics: Tactics = {
    pace: 100, threePointTendency: 100,
    playMix: { pickAndRoll: 0, post: 100, drive: 0, motion: 0 },
    defense: { scheme: 'man', switchRate: 50, doubleTeam: 0, protectPaint: 50, contestThree: 50 },
    roles: {},
  };
  const coach = {
    id: 'c1', teamId: 'T1', name: 'Coach', role: 'headCoach' as const, salary: 1,
    age: 50, contractYearsRemaining: 2, hiredOn: '2026-10-01', style: 'post' as const,
    skills: { offense: 'F' as const, defense: 'F' as const }, potential: 'F' as const,
  };
  const mod = tacticsGameModifier(players, mins, badTactics, coach);
  assert.ok(mod.detail.fitPenalty >= -BALANCE.tactics.fitPenaltyMax - 1e-9,
    `fitPenalty ${mod.detail.fitPenalty} 不得低於 −${BALANCE.tactics.fitPenaltyMax}`);
  assert.ok(mod.fgDelta >= -BALANCE.tactics.totalFgDeltaMax - 1e-9);
  assert.ok(mod.detail.coachExecution >= -BALANCE.tactics.coachExecutionMax - 1e-9);
  // 明細欄位齊全供介面顯示
  assert.ok(typeof mod.detail.fit === 'number' && typeof mod.detail.threeGap === 'number');
});

test('玩家預設戰術不被扣分：開局玩家隊 fitPenalty ≥ −0.002、配合度 ≥0.9', () => {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 1, userTeamId: 'LAL' });
  const team = league.teams.find((t) => t.id === 'LAL')!;
  const players = teamPlayersOf(league, 'LAL');
  const rot = defaultRotation(players);
  const fit = tacticsFit(players, rot.targetMinutes, team.tactics);
  const mod = tacticsGameModifier(
    players, rot.targetMinutes, team.tactics,
    staffByRole(league, 'LAL', 'headCoach'), league.season.currentDate, league,
  );
  assert.ok(fit.fit >= 0.9, `玩家預設戰術配合度 ${fit.fit.toFixed(3)} 應 ≥0.9`);
  assert.ok(mod.detail.fitPenalty >= -0.002,
    `玩家預設戰術 fitPenalty ${mod.detail.fitPenalty} 應 ≥−0.002（不開局被扣分）`);
  // 全聯盟（含 AI）同級：每隊配合度皆 ≥0.9
  for (const t of league.teams) {
    const ps = teamPlayersOf(league, t.id);
    const r = defaultRotation(ps);
    const f = tacticsFit(ps, r.targetMinutes, t.tactics);
    assert.ok(f.fit >= 0.9, `${t.id} 開局配合度 ${f.fit.toFixed(3)} 應 ≥0.9`);
  }
});

test('要求交易撤回：狀況改善（時間滿足、不合下降、士氣回升）自動撤回＋history', () => {
  const star = mkPlayer('star', 'T1', { overall: 88, targetMinutes: 34 });
  const players = [star];
  const t1 = mkTeam('T1', players, { wins: 50, losses: 32 });
  t1.rotation.auto = false;
  t1.rotation.starters = ['star'];
  t1.rotation.benchOrder = [];
  t1.rotation.targetMinutes = { star: 34 };
  const league = mkLeague([t1], players, { currentDate: '2027-02-01' });
  const st = moraleOf(league, 'star');
  st.tradeRequested = true;
  st.coachConflict = BALANCE.morale.withdrawConflictMax; // 已降至撤回門檻
  st.morale = BALANCE.morale.withdrawMinMorale + 5;
  recordTradeDemand(league, star, t1, '與教練長期不合');
  st.tradeRequested = true;
  updateMoraleMonthly(league);
  assert.equal(moraleOf(league, 'star').tradeRequested, false, '狀況改善應自動撤回要求交易');
  assert.equal(league.tradeDemands![0]?.resolved, true);
  assert.ok(league.history.some((h) => h.title.includes('撤回要求交易')), '撤回應寫入 history');
  // 狀況未改善（不合仍高）不撤回
  const league2 = mkLeague([t1], players, { currentDate: '2027-02-01' });
  const st2 = moraleOf(league2, 'star');
  st2.tradeRequested = true;
  st2.coachConflict = 95;
  st2.morale = 40;
  updateMoraleMonthly(league2);
  assert.equal(moraleOf(league2, 'star').tradeRequested, true, '不合仍高不應撤回');
});

test('職員薪資上限 $17M 逼取捨：全 A+／五 A+＋教練 C／教練 A+＋其餘 B 皆超限', () => {
  const roles = ['headCoach', 'assistantCoach', 'scout', 'cfo', 'generalManager', 'trainer'] as const;
  const total = (gradeOf: (r: (typeof roles)[number]) => 'A+' | 'B' | 'C') =>
    roles.reduce((s, r) => s + salaryForGrade(r, gradeOf(r)), 0);
  assert.equal(BALANCE.staff.teamSalaryCap, 17_000_000);
  assert.ok(total(() => 'A+') > BALANCE.staff.teamSalaryCap, '全 A+ 應超限');
  assert.ok(total((r) => (r === 'headCoach' ? 'C' : 'A+')) > BALANCE.staff.teamSalaryCap,
    '五職 A+＋總教練 C（$17.8M）應超限');
  assert.ok(total((r) => (r === 'headCoach' ? 'A+' : 'B')) > BALANCE.staff.teamSalaryCap,
    '總教練 A+＋其餘 B（$18.44M）應超限');
  // 開局 30 隊皆不超限（AI 生成邏輯不破）
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 1 });
  for (const t of league.teams) {
    const payroll = (league.staff ?? []).filter((s) => s.teamId === t.id)
      .reduce((s, m) => s + m.salary, 0);
    assert.ok(payroll <= BALANCE.staff.teamSalaryCap, `${t.id} 開局職員薪資 $${payroll} 不得超上限`);
  }
});

test('職員升級加薪不超上限：ageStaff 升級使薪資超 $17M 時還原', async () => {
  const { ageStaff, generateStaff } = await import('../src/lib/staff.ts');
  const { createRng } = await import('../src/lib/rng.ts');
  const p = mkPlayer('p1', 'T1', { overall: 80 });
  const t1 = mkTeam('T1', [p]);
  const league = mkLeague([t1], [p]);
  // 總教練 A（$8M）＋經理 A+（$4.8M）＋財務長 A+（$3.6M）＝$16.4M；
  // 總教練潛力 A+、年輕，升級後薪資 $12M 將使總額 $20.4M 超上限，應還原。
  const coach = generateStaff(createRng(1), 'headCoach', { teamId: 'T1', grade: 'A', potential: 'A+', age: 40 });
  const gm = generateStaff(createRng(2), 'generalManager', { teamId: 'T1', grade: 'A+' });
  const cfo = generateStaff(createRng(3), 'cfo', { teamId: 'T1', grade: 'A+' });
  league.staff.push(coach, gm, cfo);
  t1.staffIds = [coach.id, gm.id, cfo.id];
  // 多跑幾次確保升級擲骰有機會觸發（每次都不得超上限）。
  for (let seed = 1; seed <= 20; seed++) {
    ageStaff(league, createRng(seed));
    const payroll = league.staff.filter((s) => s.teamId === 'T1').reduce((a, m) => a + m.salary, 0);
    assert.ok(payroll <= BALANCE.staff.teamSalaryCap, `職員薪資 $${payroll} 不得超上限`);
  }
});
