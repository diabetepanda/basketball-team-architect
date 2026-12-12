/** 階段 7 單元測試：訓練設定。跑法：node --test tests/training.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { computeOverall } from '../src/lib/ratings.ts';
import {
  autoSetTraining,
  autoTrainingFocusFor,
  autoTrainingIntensityFor,
  isTrainingFocus,
  isTrainingIntensity,
  setTrainingFocus,
  setTrainingIntensity,
  staffBonusOf,
  TRAINING_FOCUS_RATINGS,
  trainingFatigueCoefficient,
  trainingGrowthMultiplier,
  trainingInjuryCoefficient,
} from '../src/lib/training.ts';
import { computeGrowthDelta } from '../src/lib/growth.ts';
import { mkLeague, mkPlayer, mkTeam, baseRatings } from './phase4-helpers.ts';
import type { Player, Staff } from '../src/types.ts';

function mkTrainingPlayer(id: string, teamId: string | null, opts: Partial<Player> & { level?: number } = {}): Player {
  const p = mkPlayer(id, teamId, { age: opts.age ?? 22, position: opts.position ?? 'SG' });
  const level = opts.level ?? 70;
  p.ratings = baseRatings(level);
  p.overall = computeOverall(p.position, p.ratings);
  p.potential = opts.potential ?? p.overall + 10;
  if (opts.hiddenTraits) p.hiddenTraits = [...opts.hiddenTraits];
  if (opts.injuryHistoryCount !== undefined) p.injuryHistoryCount = opts.injuryHistoryCount;
  return p;
}

test('setTrainingFocus：合法值寫入、非法值拒絕且不改球員', () => {
  const p = mkTrainingPlayer('t1', 'T1');
  assert.equal(setTrainingFocus(p, 'shooting').ok, true);
  assert.equal(p.trainingFocus, 'shooting');
  assert.equal(setTrainingFocus(p, 'balanced').ok, true);
  const bad = setTrainingFocus(p, 'threePoint');
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.length > 0);
  assert.equal(p.trainingFocus, 'balanced', '非法值不得改動原設定');
  assert.equal(setTrainingFocus(p, null).ok, false);
  assert.equal(setTrainingFocus(p, 123).ok, false);
});

test('setTrainingIntensity：合法值寫入、非法值拒絕且不改球員', () => {
  const p = mkTrainingPlayer('t2', 'T1');
  assert.equal(setTrainingIntensity(p, 'high').ok, true);
  assert.equal(p.trainingIntensity, 'high');
  const bad = setTrainingIntensity(p, 'extreme');
  assert.equal(bad.ok, false);
  assert.equal(p.trainingIntensity, 'high', '非法值不得改動原設定');
});

test('isTrainingFocus／isTrainingIntensity：型別守衛', () => {
  assert.equal(isTrainingFocus('defense'), true);
  assert.equal(isTrainingFocus('midRange'), false);
  assert.equal(isTrainingIntensity('light'), true);
  assert.equal(isTrainingIntensity('heavy'), false);
});

test('訓練重點覆蓋全部細項能力（balanced 除外不重複遺漏）', () => {
  const all = new Set<string>();
  for (const focus of ['shooting', 'playmaking', 'defense', 'rebounding', 'conditioning', 'inside'] as const) {
    assert.ok(TRAINING_FOCUS_RATINGS[focus].length >= 2, `${focus} 至少含 2 項能力`);
    for (const k of TRAINING_FOCUS_RATINGS[focus]) all.add(k);
  }
  assert.equal(TRAINING_FOCUS_RATINGS.balanced.length, 0);
  assert.ok(all.size >= 25, `六類重點合計應覆蓋 ≥25 項細項，實為 ${all.size}`);
});

test('高強度訓練成長較多但受傷係數較高', () => {
  const mk = (intensity: Player['trainingIntensity']) => {
    const p = mkTrainingPlayer('h', 'T1', { age: 21, potential: 90 });
    p.trainingIntensity = intensity;
    return p;
  };
  const high = mk('high');
  const normal = mk('normal');
  const light = mk('light');
  assert.ok(trainingGrowthMultiplier(high) > trainingGrowthMultiplier(normal), '高強度成長乘數應大於正常');
  assert.ok(trainingGrowthMultiplier(normal) > trainingGrowthMultiplier(light), '正常成長乘數應大於輕強度');
  assert.ok(trainingInjuryCoefficient(high) > trainingInjuryCoefficient(normal), '高強度受傷係數應大於正常');
  assert.ok(trainingInjuryCoefficient(normal) > trainingInjuryCoefficient(light), '正常受傷係數應大於輕強度');
  assert.ok(trainingFatigueCoefficient(high) > trainingFatigueCoefficient(normal), '高強度疲勞係數應大於正常');
  // 以 40 組種子平均驗證：高強度實際成長較多。
  const league = mkLeague([], []);
  const avg = (intensity: Player['trainingIntensity']) => {
    let sum = 0;
    for (let s = 0; s < 40; s++) {
      sum += computeGrowthDelta(mk(intensity), league, createRng(2000 + s)).overallDelta;
    }
    return sum / 40;
  };
  assert.ok(avg('high') > avg('normal'), '高強度平均成長應多於正常強度');
  assert.ok(avg('normal') > avg('light'), '正常強度平均成長應多於輕強度');
});

test('AI 自動選重點：老將練投籃／內線、年輕者補最弱一類', () => {
  const vetGuard = mkTrainingPlayer('vet-g', 'T1', { age: 34, position: 'PG' });
  assert.equal(autoTrainingFocusFor(vetGuard), 'shooting', '老後衛應練投籃');
  const vetBig = mkTrainingPlayer('vet-c', 'T1', { age: 35, position: 'C' });
  assert.equal(autoTrainingFocusFor(vetBig), 'inside', '老長人應練內線');
  // 年輕球員：把投籃類壓低，最弱類即得分 → 練投籃。
  const young = mkTrainingPlayer('young', 'T1', { age: 20, position: 'SG' });
  for (const k of ['closeShot', 'midRange', 'threePoint', 'freeThrow'] as const) young.ratings[k] = 50;
  assert.equal(autoTrainingFocusFor(young), 'shooting', '得分最弱者應練投籃');
  // 後衛不練籃板：籃板最弱時改選次弱類。
  const pg = mkTrainingPlayer('pg', 'T1', { age: 20, position: 'PG' });
  pg.ratings.offensiveRebound = 30;
  pg.ratings.defensiveRebound = 30;
  assert.notEqual(autoTrainingFocusFor(pg), 'rebounding', '後衛不應選籃板為重點');
});

test('AI 自動選強度：老將／傷病史多者輕強度、其餘正常', () => {
  const vet = mkTrainingPlayer('vet', 'T1', { age: 33 });
  assert.equal(autoTrainingIntensityFor(vet, createRng(1)), 'light');
  const hurt = mkTrainingPlayer('hurt', 'T1', { age: 24, injuryHistoryCount: 3 });
  assert.equal(autoTrainingIntensityFor(hurt, createRng(1)), 'light');
  const mid = mkTrainingPlayer('mid', 'T1', { age: 27, potential: 80 });
  assert.equal(autoTrainingIntensityFor(mid, createRng(1)), 'normal');
});

test('AI 自動選強度：年輕高潛力偶爾高強度（統計分布）', () => {
  let highs = 0;
  const n = 200;
  for (let s = 0; s < n; s++) {
    const p = mkTrainingPlayer('yh', 'T1', { age: 21, potential: 92 });
    if (autoTrainingIntensityFor(p, createRng(3000 + s)) === 'high') highs += 1;
  }
  const rate = highs / n;
  assert.ok(rate > 0.1 && rate < 0.35, `年輕高潛力高強度率應接近設定 ${BALANCE.training.aiHighIntensityChanceYoung}，實為 ${rate.toFixed(2)}`);
});

test('autoSetTraining：只設 AI 球隊、跳過退休者與自由球員', () => {
  const ai1 = mkTrainingPlayer('ai1', 'T1', { age: 21 });
  const user1 = mkTrainingPlayer('u1', 'LAL', { age: 21 });
  const fa = mkTrainingPlayer('fa1', null, { age: 21 });
  const retired = mkTrainingPlayer('ret', 'T1', { age: 38 });
  retired.retired = true;
  const t1 = mkTeam('T1', [ai1, retired]);
  const lal = mkTeam('LAL', [user1]);
  const league = mkLeague([t1, lal], [ai1, user1, fa, retired], { userTeamId: 'LAL' });
  const out = autoSetTraining(league, createRng(9), { onlyAiTeams: true });
  assert.equal(out.length, 1, '只應設定 1 名 AI 球隊球員');
  assert.equal(out[0]?.playerId, 'ai1');
  assert.ok(ai1.trainingFocus !== null && ai1.trainingFocus !== undefined, 'AI 球員應有訓練重點');
  assert.ok(ai1.trainingIntensity !== undefined, 'AI 球員應有訓練強度');
  assert.equal(user1.trainingFocus, null, '玩家球隊不應被 AI 設定');
  assert.equal(fa.trainingFocus, null, '自由球員不應被設定');
  assert.equal(retired.trainingFocus, null, '退休者不應被設定');
});

test('職員加成（階段 8）：無職員為 1.0；助理教練／訓練員等級決定加成，須在職滿 30 天才生效', () => {
  const p = mkTrainingPlayer('s1', 'T1');
  const league = mkLeague([mkTeam('T1', [p])], [p]);
  assert.deepEqual(staffBonusOf(league, 'T1'), { coachGrowthBonus: 1.0, trainerInjuryBonus: 1.0 });
  // A+ 助理教練（在職已久）：成長 ×1.06；A+ 訓練員：受傷 ×0.88（1 − 3×0.04）。
  const assistant: Staff = {
    id: 'asst-1', teamId: 'T1', name: 'Assistant', role: 'assistantCoach', salary: 1,
    age: 40, contractYearsRemaining: 2, hiredOn: '2026-10-01',
    skills: { offense: 'A+', defense: 'A+' }, potential: 'A+',
  };
  const trainer: Staff = {
    id: 'trainer-1', teamId: 'T1', name: 'Trainer', role: 'trainer', salary: 1,
    age: 40, contractYearsRemaining: 2, hiredOn: '2026-10-01',
    skills: { medical: 'A+', conditioning: 'A+' }, potential: 'A+',
  };
  league.staff.push(assistant, trainer);
  assert.deepEqual(staffBonusOf(league, 'T1'), { coachGrowthBonus: 1.06, trainerInjuryBonus: 0.835 });
  assert.deepEqual(staffBonusOf(league, null), { coachGrowthBonus: 1.0, trainerInjuryBonus: 1.0 });
  // 剛聘用（在職未滿 30 天）：加成不生效，回中性 1.0。
  assistant.hiredOn = '2027-06-01';
  trainer.hiredOn = '2027-06-01';
  assert.deepEqual(staffBonusOf(league, 'T1'), { coachGrowthBonus: 1.0, trainerInjuryBonus: 1.0 });
});

test('原始碼檢查：training.ts 不使用 Math.random（決定性要求）', () => {
  const src = readFileSync(new URL('../src/lib/training.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('Math.random('), 'training.ts 不可呼叫 Math.random');
});
