/**
 * 階段 8 單元測試：士氣與化學反應。
 * 跑法：node --test tests/phase8-morale.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import {
  chemistryOf,
  fireCoachIfNeeded,
  moraleOf,
  moraleRenewalMultiplier,
  resolveTradeDemand,
  settleChemistryForRollover,
  simEffectForTeam,
  updateChemistryMonthly,
  updateMoraleMonthly,
} from '../src/lib/morale.ts';
import { expectedSalaryForTeam } from '../src/lib/freeAgency.ts';
import { extensionDemand } from '../src/lib/negotiation.ts';
import { mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';
import type { Staff } from '../src/types.ts';

function mkMoraleLeague(): ReturnType<typeof mkLeague> {
  const star = mkPlayer('star', 'T1', { overall: 92, targetMinutes: 34 });
  const role1 = mkPlayer('r1', 'T1', { overall: 78, targetMinutes: 30 });
  const bench = mkPlayer('b1', 'T1', { overall: 68, targetMinutes: 10 });
  const players = [star, role1, bench];
  const t1 = mkTeam('T1', players, { wins: 50, losses: 32 });
  // 手動輪替（auto: false），否則士氣更新會像比賽模擬一樣改用 defaultRotation
  // 現算輪替，測試設定的目標分鐘會被忽略（見 morale.ts 的輪替解析註解）。
  t1.rotation.auto = false;
  t1.rotation.starters = ['star', 'r1'];
  t1.rotation.benchOrder = ['b1'];
  t1.rotation.targetMinutes = { star: 34, r1: 30, b1: 10 };
  t1.tactics.roles = { star: 'firstOption', r1: 'threeAndD', b1: 'role' };
  const league = mkLeague([t1], players, { currentDate: '2027-01-01' });
  // 合約按期望薪資簽（公平合約），避免合約公平性因素污染士氣測試。
  for (const p of players) {
    const fair = Math.round(expectedSalaryForTeam(league, p, 2026));
    mkContract(league, p, 'T1', [fair, fair]);
  }
  return league;
}

test('士氣更新：上場時間不足＋戰績差會降士氣、給出原因', () => {
  const league = mkMoraleLeague();
  const team = league.teams[0]!;
  team.wins = 20;
  team.losses = 62;
  // 主力預期 30 分鐘、實際只給 12 分鐘。
  team.rotation.targetMinutes = { star: 34, r1: 12, b1: 10 };
  const before = moraleOf(league, 'r1').morale;
  const out = updateMoraleMonthly(league);
  const r1 = out.find((u) => u.playerId === 'r1')!;
  assert.ok(r1.morale < before, `上場時間不足應降士氣（${before} → ${r1.morale}）`);
  assert.ok(r1.reasons.some((r) => r.includes('上場時間不足')));
  assert.ok(r1.reasons.some((r) => r.includes('戰績不佳')));
  assert.ok(r1.coachConflict > 0, '時間不符應累積教練不合');
});

test('士氣更新：戰績好＋時間滿足時士氣上升', () => {
  const league = mkMoraleLeague();
  const before = moraleOf(league, 'star').morale;
  updateMoraleMonthly(league);
  assert.ok(moraleOf(league, 'star').morale >= before, '順境士氣不應下降');
});

test('球員與教練不合：長期不合達門檻 → 公開要求交易＋歷史紀錄', () => {
  const league = mkMoraleLeague();
  const team = league.teams[0]!;
  // 戰績差（20 勝）讓士氣同步低落；r1 提升為主力級（Overall ≥ demandMinOverall）。
  team.wins = 20;
  team.losses = 62;
  const r1 = league.players.find((p) => p.id === 'r1')!;
  r1.overall = 82;
  // r1 已與教練不合一段時間（不合 85）；坐板凳（目標 30、實際 5 分鐘）
  // 使不合升至 demandThreshold（90）以上，連續 demandMonths（4）個月且
  // 士氣跌破 demandMaxMorale（45）→ 公開要求交易（修正回合門檻）。
  team.rotation.targetMinutes = { star: 34, r1: 5, b1: 10 };
  team.rotation.starters = ['star', 'b1'];
  moraleOf(league, 'r1').coachConflict = 85;
  updateMoraleMonthly(league);
  assert.equal(moraleOf(league, 'r1').tradeRequested, false, '第一個月未滿連續月數，不應要求交易');
  for (let i = 1; i < BALANCE.morale.demandMonths; i++) updateMoraleMonthly(league);
  assert.equal(moraleOf(league, 'r1').tradeRequested, true, '長期不合＋士氣低落應要求交易');
  assert.equal((league.tradeDemands ?? []).length, 1);
  assert.equal(league.tradeDemands![0]?.playerId, 'r1');
  assert.ok(league.history.some((h) => h.title.includes('要求交易')), '要求交易應寫入歷史紀錄');
  // 解決後清除。
  resolveTradeDemand(league, 'r1');
  assert.equal(moraleOf(league, 'r1').tradeRequested, false);
  assert.equal(league.tradeDemands![0]?.resolved, true);
});

test('教練被開除：戰績差＋3 人以上嚴重不合 → 休賽期開除總教練', () => {
  const league = mkMoraleLeague();
  const team = league.teams[0]!;
  team.wins = 15;
  team.losses = 67;
  const coach: Staff = {
    id: 'coach-1', teamId: 'T1', name: 'Coach', role: 'headCoach', salary: 5_000_000,
    age: 50, contractYearsRemaining: 2, hiredOn: '2026-10-01', style: 'balanced',
    skills: { offense: 'C', defense: 'C' }, potential: 'C',
  };
  league.staff.push(coach);
  team.staffIds = [coach.id];
  for (const p of league.players) {
    const st = moraleOf(league, p.id);
    st.coachConflict = 80;
  }
  const fired = fireCoachIfNeeded(league, createRng(1));
  assert.equal(fired.length, 1);
  assert.equal(fired[0]?.coachName, 'Coach');
  assert.equal(coach.teamId, null, '開除後總教練應離隊');
  assert.ok((team.deadMoney ?? []).length >= 1, '開除應支付剩餘合約死錢');
  assert.ok(league.history.some((h) => h.title.includes('開除總教練')));
  // 戰績好時不開除。
  const league2 = mkMoraleLeague();
  const team2 = league2.teams[0]!;
  team2.wins = 55;
  team2.losses = 27;
  for (const p of league2.players) moraleOf(league2, p.id).coachConflict = 80;
  assert.equal(fireCoachIfNeeded(league2, createRng(1)).length, 0);
});

test('化學反應：陣容穩定高分、換血懲罰後慢慢回升', () => {
  const league = mkMoraleLeague();
  const st = chemistryOf(league, 'T1');
  st.continuity = 0.9;
  updateChemistryMonthly(league);
  assert.ok(st.score > BALANCE.chemistry.initial, `穩定陣容化學反應應上升（${st.score}）`);
  // 大幅換血：留隊比例低＋換血懲罰。
  st.continuity = 0.3;
  st.turnoverPenalty = BALANCE.chemistry.turnoverPenalty;
  const before = st.score;
  updateChemistryMonthly(league);
  assert.ok(st.score < before, '換血後化學反應應下降');
  assert.ok(st.turnoverPenalty < BALANCE.chemistry.turnoverPenalty, '換血懲罰應每月回升');
  assert.ok(st.reasons.length > 0, '應有化學反應原因');
});

test('換季結算：留隊比例與換血懲罰依舊名單計算', () => {
  const league = mkMoraleLeague();
  const prev = new Map<string, Set<string>>([['T1', new Set(['star', 'r1', 'b1'])]]);
  settleChemistryForRollover(league, prev);
  assert.equal(chemistryOf(league, 'T1').continuity, 1);
  // 換掉兩名先發級球員（r1 78 分、star 92 分皆 ≥78）：應設換血懲罰。
  const team = league.teams[0]!;
  const newcomers = [mkPlayer('n1', 'T1', { overall: 85 }), mkPlayer('n2', 'T1', { overall: 82 })];
  league.players.push(...newcomers);
  team.rosterIds.push('n1', 'n2');
  team.rosterIds = team.rosterIds.filter((id) => id !== 'r1' && id !== 'b1');
  settleChemistryForRollover(league, prev);
  assert.ok(chemistryOf(league, 'T1').continuity < 1, '換血後留隊比例應下降');
  assert.equal(chemistryOf(league, 'T1').turnoverPenalty, BALANCE.chemistry.turnoverPenalty);
});

test('士氣／化學反應比賽影響不超過上限（±0.7pp，修正回合）', () => {
  const league = mkMoraleLeague();
  for (const p of league.players) moraleOf(league, p.id).morale = 0;
  chemistryOf(league, 'T1').score = 0;
  assert.equal(simEffectForTeam(league, 'T1'), -BALANCE.chemistry.simEffectCap);
  for (const p of league.players) moraleOf(league, p.id).morale = 100;
  chemistryOf(league, 'T1').score = 100;
  assert.equal(simEffectForTeam(league, 'T1'), BALANCE.chemistry.simEffectCap);
  for (const p of league.players) moraleOf(league, p.id).morale = BALANCE.morale.moraleNeutral;
  chemistryOf(league, 'T1').score = BALANCE.chemistry.chemistryNeutral;
  assert.equal(simEffectForTeam(league, 'T1'), 0);
});

test('士氣影響續約意願：士氣低要價高、士氣高要價低', () => {
  const league = mkMoraleLeague();
  const player = league.players.find((p) => p.id === 'r1')!;
  player.morale = 30;
  const low = extensionDemand(league, player);
  player.morale = 90;
  const high = extensionDemand(league, player);
  assert.ok(low.askingAvg > high.askingAvg, `士氣 30 要價 $${low.askingAvg} 應高於士氣 90 $${high.askingAvg}`);
  assert.ok(low.factors.some((f) => f.includes('士氣低落')));
  assert.ok(high.factors.some((f) => f.includes('士氣高昂')));
  assert.equal(moraleRenewalMultiplier(70), 1);
  assert.ok(moraleRenewalMultiplier(30) > 1);
  assert.ok(moraleRenewalMultiplier(90) < 1);
});

test('財務長折扣：A+ 財務長期望薪資便宜約 1.5%、F 貴約 1%', () => {
  const league = mkMoraleLeague();
  const player = league.players.find((p) => p.id === 'r1')!;
  const base = expectedSalaryForTeam(league, player, 2026);
  const cfo: Staff = {
    id: 'cfo-1', teamId: 'T1', name: 'CFO', role: 'cfo', salary: 1,
    age: 45, contractYearsRemaining: 2, hiredOn: '2026-10-01',
    skills: { finance: 'A+' }, potential: 'A+',
  };
  league.staff.push(cfo);
  const cheap = expectedSalaryForTeam(league, player, 2026);
  assert.ok(cheap < base, `A+ 財務長應壓低期望薪資（${base} → ${cheap}）`);
  assert.ok(Math.abs(cheap / base - 0.985) < 0.01, `折扣應約 1.5%，實際 ${(1 - cheap / base).toFixed(3)}`);
  cfo.skills.finance = 'F';
  const pricey = expectedSalaryForTeam(league, player, 2026);
  assert.ok(pricey > base, 'F 財務長應墊高期望薪資');
});
