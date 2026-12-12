/**
 * 階段 8 單元測試：職員系統。
 * 跑法：node --test tests/phase8-staff.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE, TEAMS_META } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import {
  aiStaffDecisions,
  fireStaff,
  generateLeagueStaff,
  generateStaff,
  gradeScore,
  hireStaff,
  lockScoutSnapshot,
  refreshStaffMarket,
  salaryForGrade,
  scoutGradeForDraft,
  staffBonusBreakdown,
  staffByRole,
  staffCapRemaining,
  teamStaffPayroll,
  teamStaffView,
} from '../src/lib/staff.ts';
import { estimateHalfWidth, publicProspectViewForLeague, teamProspectViewForLeague } from '../src/lib/scouting.ts';
import { mkLeague, mkPlayer, mkTeam, baseRatings } from './phase4-helpers.ts';
import { buildThirtyTeamLeague } from './phase6-helpers.ts';
import type { DraftProspect, League, Staff, StaffGrade, StaffRole } from '../src/types.ts';

/** 以真實 30 隊 id 建聯盟（總教練真實姓名測試用）。 */
function buildRealTeamsLeague(): League {
  const teams = TEAMS_META.map((t) => mkTeam(t.id, [1, 2, 3, 4, 5].map((j) => mkPlayer(`${t.id}-P${j}`, t.id, { overall: 75 }))));
  const players = teams.flatMap((t) => t.rosterIds.map((id) => mkPlayer(id, t.id, { overall: 75 })));
  return mkLeague(teams, players, { userTeamId: 'LAL' });
}

let staffTestSeq = 0;

function mkStaff(role: StaffRole, grade: StaffGrade, hiredOn = '2026-10-01'): Staff {
  const skills: Record<string, StaffGrade> = {};
  const keys: Record<string, string[]> = {
    headCoach: ['offense', 'defense'], assistantCoach: ['offense', 'defense'],
    scout: ['evaluation'], cfo: ['finance'], generalManager: ['trading'],
    trainer: ['medical', 'conditioning'],
  };
  for (const k of keys[role]!) skills[k] = grade;
  return {
    id: `s-${role}-${grade}-${++staffTestSeq}`,
    teamId: 'T1', name: `${role}-${grade}`, role,
    salary: salaryForGrade(role, grade),
    age: 45, contractYearsRemaining: 2, hiredOn,
    style: role === 'headCoach' ? 'balanced' : undefined,
    skills, potential: grade,
  };
}

test('職員薪資行情：等級越高越貴，A+ 總教練為 F 的 6 倍', () => {
  assert.equal(salaryForGrade('headCoach', 'A+'), salaryForGrade('headCoach', 'F') * 6);
  assert.ok(salaryForGrade('headCoach', 'C') > salaryForGrade('scout', 'C'), '總教練應比球探貴');
  assert.ok(salaryForGrade('headCoach', 'A+') <= 12_000_000, 'A+ 總教練封頂 $12M');
});

test('開局 30 隊各有六職、總教練用真實姓名（LAL 為 JJ Redick）', () => {
  const league = buildRealTeamsLeague();
  generateLeagueStaff(league, createRng(7));
  assert.equal(league.staff.length, 180, '30 隊 × 6 職');
  for (const team of league.teams) {
    const roles = new Set(league.staff.filter((s) => s.teamId === team.id).map((s) => s.role));
    assert.equal(roles.size, 6, `${team.id} 應有六種職位`);
    assert.ok(teamStaffPayroll(league, team.id) <= BALANCE.staff.teamSalaryCap, `${team.id} 開局職員薪資不得超上限`);
  }
  const lalCoach = staffByRole(league, 'LAL', 'headCoach');
  assert.equal(lalCoach?.name, 'JJ Redick');
  const bosCoach = staffByRole(league, 'BOS', 'headCoach');
  assert.equal(bosCoach?.name, 'Joe Mazzulla');
  const gswCoach = staffByRole(league, 'GSW', 'headCoach');
  assert.equal(gswCoach?.name, 'Steve Kerr');
});

test('職員薪資上限：超上限聘用被擋、剩餘額度算得出來', () => {
  const p = mkPlayer('p1', 'T1', { overall: 80 });
  const t1 = mkTeam('T1', [p]);
  const league = mkLeague([t1], [p]);
  // 先聘滿：A+ 總教練 $12M＋A+ 經理 $4.8M＝$16.8M，上限 $17M（修正回合）剩 $0.2M。
  const coach = generateStaff(createRng(1), 'headCoach', { teamId: null, grade: 'A+' });
  const gm = generateStaff(createRng(2), 'generalManager', { teamId: null, grade: 'A+' });
  league.staff.push(coach, gm);
  assert.equal(hireStaff(league, 'T1', coach.id, '2027-06-15').ok, true);
  assert.equal(hireStaff(league, 'T1', gm.id, '2027-06-15').ok, true);
  assert.equal(staffCapRemaining(league, 'T1'), BALANCE.staff.teamSalaryCap - 12_000_000 - 4_800_000);
  // 再聘 F CFO（$0.6M）已超剩餘 $0.2M，應被擋；A+ 訓練員（$1.8M）同樣被擋。
  const cfo = generateStaff(createRng(3), 'cfo', { teamId: null, grade: 'F' });
  league.staff.push(cfo);
  assert.equal(hireStaff(league, 'T1', cfo.id, '2027-06-15').ok, false);
  const trainer = generateStaff(createRng(4), 'trainer', { teamId: null, grade: 'A+' });
  league.staff.push(trainer);
  const blocked = hireStaff(league, 'T1', trainer.id, '2027-06-15');
  assert.equal(blocked.ok, false);
  assert.match(blocked.violations.join(''), /薪資上限/);
});

test('解雇付剩餘合約：死錢＝年薪 × 剩餘年數、職位空缺', () => {
  const p = mkPlayer('p1', 'T1', { overall: 80 });
  const t1 = mkTeam('T1', [p]);
  const league = mkLeague([t1], [p]);
  const coach = mkStaff('headCoach', 'B');
  coach.contractYearsRemaining = 3;
  league.staff.push(coach);
  t1.staffIds = [coach.id];
  const res = fireStaff(league, 'T1', coach.id, '2027-06-15');
  assert.equal(res.ok, true);
  assert.equal(res.buyoutPaid, coach.salary * 3);
  const dead = t1.deadMoney ?? [];
  assert.equal(dead.length, 1);
  assert.equal(dead[0]?.amount, coach.salary);
  assert.equal(dead[0]?.seasonsRemaining, 3);
  assert.equal(staffByRole(league, 'T1', 'headCoach'), undefined);
  assert.equal(coach.teamId, null);
});

test('職員加成明細（階段 10 係數）：A+ 助理教練成長 1.06／執行 +0.30pp、A+ 訓練員受傷 0.835、A+ 財務長便宜 1.5%、A+ 經理談判力 3pp／守門 1.5pp、A+ 總教練執行 +0.42pp', () => {
  const p = mkPlayer('p1', 'T1', { overall: 80 });
  const t1 = mkTeam('T1', [p]);
  const league = mkLeague([t1], [p]);
  for (const [role, grade] of [
    ['assistantCoach', 'A+'], ['trainer', 'A+'], ['cfo', 'A+'],
    ['generalManager', 'A+'], ['headCoach', 'A+'], ['scout', 'A+'],
  ] as const) {
    const s = mkStaff(role, grade);
    league.staff.push(s);
    t1.staffIds.push(s.id);
  }
  const b = staffBonusBreakdown(league, 'T1');
  assert.equal(b.assistantGrowthMultiplier, 1.06);
  assert.equal(b.trainerInjuryFactor, 0.835);
  assert.equal(b.trainerRecoveryFactor, 0.88);
  assert.equal(b.trainerDeclineFactor, 0.85);
  assert.equal(b.cfoSalaryDiscount, -0.015);
  assert.ok(Math.abs(b.gmThresholdSlack - 0.03) < 1e-9, `GM 談判力應為 0.03，實際 ${b.gmThresholdSlack}`);
  assert.ok(Math.abs(b.gmProtectiveness - 0.015) < 1e-9, `GM 守門應為 0.015，實際 ${b.gmProtectiveness}`);
  assert.ok(Math.abs(b.assistantExecutionFgDelta - 0.006) < 1e-9, `A+ 助理執行應為 +0.60pp，實際 ${b.assistantExecutionFgDelta}`);
  assert.ok(Math.abs(b.coachExecutionFgDelta - 0.0078) < 1e-9, `A+ 教練執行應為 +0.78pp（階段 10），實際 ${b.coachExecutionFgDelta}`);
  assert.equal(b.scoutGrade, 'A+');
  // F 級對照：成長 0.96（1 − 2×0.02）、受傷 1.11（階段 10）、財務長貴 1%。
  const league2 = mkLeague([mkTeam('T1', [p])], [p]);
  for (const [role, grade] of [['assistantCoach', 'F'], ['trainer', 'F'], ['cfo', 'F']] as const) {
    const s = mkStaff(role, grade);
    s.teamId = 'T1';
    league2.staff.push(s);
  }
  const b2 = staffBonusBreakdown(league2, 'T1');
  assert.equal(b2.assistantGrowthMultiplier, 0.96);
  assert.equal(b2.trainerInjuryFactor, 1.11);
  assert.equal(b2.cfoSalaryDiscount, 0.01);
});

test('球探等級影響誤差範圍：A+ 比 F 窄得多，但 A+ 也看不到真實值', () => {
  const hwA = estimateHalfWidth('A+', 0.5, 0, false);
  const hwF = estimateHalfWidth('F', 0.5, 0, false);
  assert.ok(hwA < hwF, `A+ 半寬 ${hwA} 應小於 F 半寬 ${hwF}`);
  assert.ok(hwA >= 2.0, 'A+ 半寬仍有 2.0 點以上，不可能看到真實值');
  // 視圖不含任何真實值欄位。
  const prospect = {
    id: 'pr-1', name: 'Test Prospect', nameZh: null, position: 'SG', secondaryPositions: [],
    age: 19, heightCm: 198, weightKg: 90, wingspanCm: null, standingReachCm: null,
    nationality: 'USA', source: 'college', sourceTeam: 'Test U', archetype: 'shooter',
    dataSource: 'estimated', trueRatings: baseRatings(74), truePotentialCeiling: 88,
    scoutedRatings: baseRatings(74), scoutError: 5, scoutedPotential: 86, scoutBias: 0,
    exposure: 0.5, combine: { verticalCm: null, sprintSec: null, agilitySec: null, benchReps: null, bodyFatPct: null },
    collegeStats: null, hiddenTraits: [], scoutReport: { strengths: [], weaknesses: [], riskTags: [] },
    draftYear: 2027, projectedPick: 10, draftedByTeamId: null, draftedPick: null,
  } as unknown as DraftProspect;
  const p = mkPlayer('p1', 'T1', { overall: 80 });
  const t1 = mkTeam('T1', [p]);
  const league = mkLeague([t1], [p]);
  const scout = mkStaff('scout', 'A+');
  league.staff.push(scout);
  t1.staffIds.push(scout.id);
  const view = publicProspectViewForLeague(league, prospect, { grade: 'C', focusedProspectIds: [], daysToDraft: 0 });
  assert.ok(!('trueRatings' in view) && !('truePotentialCeiling' in view) && !('scoutBias' in view));
  assert.ok(view.overallRange[1] - view.overallRange[0] >= 4, 'A+ 區間寬度仍 ≥4 點');
  // F 級球探視圖比 A+ 寬。
  scout.skills.evaluation = 'F';
  const viewF = publicProspectViewForLeague(league, prospect, { grade: 'C', focusedProspectIds: [], daysToDraft: 0 });
  assert.ok(viewF.overallRange[1] - viewF.overallRange[0] > view.overallRange[1] - view.overallRange[0]);
  // AI 各隊用自家球探等級。
  const teamView = teamProspectViewForLeague(league, prospect, 'T1', { grade: 'C', focusedProspectIds: [], daysToDraft: 0 });
  assert.equal(teamView.teamId, 'T1');
});

test('職員市場：每職位 2 人、皆為自由身', () => {
  const { league } = buildThirtyTeamLeague({ seed: 2 });
  const market = refreshStaffMarket(league, createRng(11), '2027-06-15');
  assert.equal(market.length, 12);
  for (const role of ['headCoach', 'assistantCoach', 'scout', 'cfo', 'generalManager', 'trainer'] as const) {
    assert.equal(market.filter((s) => s.role === role).length, 2, `${role} 應有 2 人`);
  }
  assert.ok(market.every((s) => s.teamId === null));
  assert.deepEqual(league.staffMarket, market);
});

test('AI 職員決策：戰績差的 AI 球隊會換總教練、空缺會補人', () => {
  const { league } = buildThirtyTeamLeague({ seed: 3 });
  generateLeagueStaff(league, createRng(13));
  refreshStaffMarket(league, createRng(14), '2027-06-15');
  // 把一支 AI 球隊戰績設為極差、總教練解雇後空缺補人。
  const bad = league.teams.find((t) => t.id !== league.userTeamId)!;
  bad.wins = 10;
  bad.losses = 72;
  const before = staffByRole(league, bad.id, 'headCoach')!;
  // 強制機率：直接以高機率跑多次，至少一次應開除（0.7 機率 × 20 次幾乎必中）。
  let fired = false;
  for (let i = 0; i < 20 && !fired; i++) {
    const r = aiStaffDecisions(league, createRng(100 + i), '2027-06-15');
    if (r.fired > 0) fired = true;
    // 若被開除，下一輪應補上新教練（空缺補人）。
    if (fired) assert.ok(staffByRole(league, bad.id, 'headCoach'), '開除後應補上新總教練');
  }
  assert.ok(fired, '戰績 10 勝的 AI 球隊 20 次決策內應至少開除一次總教練');
  void before;
});

test('teamStaffView：薪資、上限、剩餘、加成一次給齊', () => {
  const p = mkPlayer('p1', 'T1', { overall: 80 });
  const t1 = mkTeam('T1', [p]);
  const league = mkLeague([t1], [p]);
  const coach = mkStaff('headCoach', 'B');
  league.staff.push(coach);
  t1.staffIds.push(coach.id);
  const view = teamStaffView(league, 'T1');
  assert.equal(view.payroll, coach.salary);
  assert.equal(view.cap, BALANCE.staff.teamSalaryCap);
  assert.equal(view.remaining, BALANCE.staff.teamSalaryCap - coach.salary);
  assert.equal(view.staff.length, 1);
  assert.ok(view.bonuses.coachExecutionFgDelta > 0, 'B 級總教練執行應為正');
});

test('球探快照鎖定：鎖定後換球探不改變當屆評估等級', () => {
  const p = mkPlayer('p1', 'T1', { overall: 80 });
  const t1 = mkTeam('T1', [p]);
  const league = mkLeague([t1], [p]);
  const scout = mkStaff('scout', 'A+');
  league.staff.push(scout);
  t1.staffIds.push(scout.id);
  lockScoutSnapshot(league, '2027-05-15');
  assert.equal(scoutGradeForDraft(league, 'T1'), 'A+');
  // 臨時換成 F 球探：當屆評估仍用快照 A+。
  fireStaff(league, 'T1', scout.id, '2027-05-20');
  const bad = mkStaff('scout', 'F');
  bad.id = 'scout-f-1';
  league.staff.push(bad);
  t1.staffIds.push(bad.id);
  assert.equal(scoutGradeForDraft(league, 'T1'), 'A+', '快照鎖定後臨時換球探不得改變當屆評估');
  assert.equal(gradeScore(scoutGradeForDraft(league, 'T1')), 5);
});
