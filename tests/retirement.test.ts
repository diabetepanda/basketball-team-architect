/** 階段 7 單元測試：退休判定。跑法：node --test tests/retirement.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { computeOverall } from '../src/lib/ratings.ts';
import {
  __clearRetirementStateForTests,
  processRetirements,
  retirementProbability,
  retirePlayer,
} from '../src/lib/retirement.ts';
import { mkContract, mkLeague, mkPlayer, mkTeam, baseRatings } from './phase4-helpers.ts';
import type { Player } from '../src/types.ts';

function mkRetirePlayer(id: string, teamId: string | null, opts: { age?: number; level?: number; injuryHistoryCount?: number } = {}): Player {
  const p = mkPlayer(id, teamId, { age: opts.age ?? 30, position: 'SG' });
  p.ratings = baseRatings(opts.level ?? 65);
  p.overall = computeOverall(p.position, p.ratings);
  p.potential = p.overall;
  if (opts.injuryHistoryCount !== undefined) p.injuryHistoryCount = opts.injuryHistoryCount;
  return p;
}

test('退休：40+ 低能力強制高機率退休（機率為 1）', () => {
  const p = mkRetirePlayer('old-low', 'T1', { age: 41, level: 60 });
  assert.ok(p.overall < 75, `測試前提：41 歲低能力者 Overall 應 <75，實為 ${p.overall}`);
  assert.equal(retirementProbability(p), 1, '40+ 且 overall < 75 應強制退休');
  const p2 = mkRetirePlayer('old-40', 'T1', { age: 40, level: 62 });
  assert.equal(retirementProbability(p2), 1);
});

test('退休：40+ 球星有年齡下限（不因球星保護近乎不朽）', () => {
  const star42 = mkRetirePlayer('old-star', 'T1', { age: 42, level: 88 });
  const p42 = retirementProbability(star42);
  assert.ok(p42 >= 0.45 - 1e-9, `42 歲 88 分球星退休機率應 ≥0.45，實為 ${p42}`);
  const star40 = mkRetirePlayer('forty-star', 'T1', { age: 40, level: 88 });
  assert.ok(retirementProbability(star40) >= 0.15, '40 歲球星下限 0.15');
});

test('退休：年輕球星不退休', () => {
  const star = mkRetirePlayer('young-star', 'T1', { age: 25, level: 85 });
  assert.ok(star.overall >= 80, `測試前提：年輕球星 Overall 應 ≥80，實為 ${star.overall}`);
  assert.equal(retirementProbability(star), 0);
  const prime = mkRetirePlayer('prime', 'T1', { age: 29, level: 80 });
  assert.equal(retirementProbability(prime), 0);
});

test('退休：無合約且低於輪替水準者機率高於同條件有合約者', () => {
  const fa = mkRetirePlayer('fa-low', null, { age: 34, level: 60 });
  const rostered = mkRetirePlayer('ros-low', 'T1', { age: 34, level: 60 });
  assert.ok(fa.overall < BALANCE.retirement.rotationLevel, '測試前提：低能力者應低於輪替水準');
  assert.ok(
    retirementProbability(fa) > retirementProbability(rostered),
    `自由球員 ${retirementProbability(fa)} 應高於有合約者 ${retirementProbability(rostered)}`,
  );
});

test('退休：傷病史越多機率越高、球星受保護', () => {
  const healthy = mkRetirePlayer('h0', 'T1', { age: 36, level: 62, injuryHistoryCount: 0 });
  const hurt = mkRetirePlayer('h4', 'T1', { age: 36, level: 62, injuryHistoryCount: 4 });
  assert.ok(retirementProbability(hurt) > retirementProbability(healthy), '傷病史多者機率應較高');
  // 同年齡同低能力：球星（85+）機率應低於角色球員（以 38 歲 80 分 vs 98 分比較，
  // 80 分者落在兜底列 0.1，98 分者為 0.1 × 球星保護 0.3 ＝ 0.03）。
  const role = mkRetirePlayer('role38', 'T1', { age: 38, level: 70 });
  const star36 = mkRetirePlayer('star38', 'T1', { age: 38, level: 88 });
  assert.ok(star36.overall >= 85, `測試前提：球星 Overall 應 ≥85，實為 ${star36.overall}`);
  assert.ok(
    retirementProbability(star36) < retirementProbability(role),
    `38 歲球星 ${retirementProbability(star36)} 應低於角色球員 ${retirementProbability(role)}`,
  );
});

test('retirePlayer：離隊、合約移除、寫入歷史與異動紀錄', () => {
  const p = mkRetirePlayer('ret1', 'T1', { age: 41, level: 60 });
  const team = mkTeam('T1', [p]);
  team.rotation.starters = [p.id];
  team.rotation.targetMinutes = { [p.id]: 25 };
  const league = mkLeague([team], [p], { seasonYear: 2026 });
  mkContract(league, p, 'T1', [5_000_000, 5_000_000]);
  retirePlayer(league, p);
  assert.equal(p.retired, true);
  assert.equal(p.retiredSeason, 2026);
  assert.equal(p.teamId, null);
  assert.ok(!team.rosterIds.includes(p.id), '名單應移除退休者');
  assert.ok(!team.rotation.starters.includes(p.id), '輪替應移除退休者');
  assert.ok(!(p.id in team.rotation.targetMinutes), '目標分鐘應移除退休者');
  assert.equal(league.contracts?.some((c) => c.playerId === p.id), false, '合約應移除');
  const hist = league.history.find((h) => h.kind === 'retirement' && h.playerId === p.id);
  assert.ok(hist, 'League.history 應有 kind retirement 紀錄');
  const txn = league.transactions.find((t) => t.type === 'retirement' && t.playerIds.includes(p.id));
  assert.ok(txn, '異動紀錄應有 type retirement');
});

test('processRetirements：強制退休者退休、年輕球星留下、同一賽季不重複判定', () => {
  const old = mkRetirePlayer('old', 'T1', { age: 42, level: 60 });
  const star = mkRetirePlayer('star', 'T1', { age: 26, level: 85 });
  const team = mkTeam('T1', [old, star]);
  const league = mkLeague([team], [old, star], { seasonYear: 2026 });
  const r1 = processRetirements(league, createRng(1));
  assert.equal(r1.retired.length, 1, '只應有 1 人退休');
  assert.equal(r1.retired[0]?.playerId, 'old');
  assert.equal(r1.retired[0]?.probability, 1);
  assert.equal(old.retired, true);
  assert.equal(star.retired, undefined);
  const r2 = processRetirements(league, createRng(1));
  assert.equal(r2.retired.length, 0, '同一賽季重複呼叫不應重複判定');
  __clearRetirementStateForTests(league);
  const r3 = processRetirements(league, createRng(1));
  assert.equal(r3.retired.length, 0, '狀態清除後重跑：已退休者不再重複判定');
});

test('processRetirements：機率判定具決定性（同一種子結果相同）', () => {
  const build = () => {
    const players = Array.from({ length: 10 }, (_, i) =>
      mkRetirePlayer(`p${i}`, 'T1', { age: 35 + (i % 4), level: 60 + (i % 5) }),
    );
    const team = mkTeam('T1', players);
    return mkLeague([team], players, { seasonYear: 2026 });
  };
  const l1 = build();
  const l2 = build();
  const r1 = processRetirements(l1, createRng(77));
  __clearRetirementStateForTests(l1);
  const r2 = processRetirements(l2, createRng(77));
  assert.equal(JSON.stringify(r1.retired), JSON.stringify(r2.retired), '同一種子退休名單應相同');
});

test('原始碼檢查：retirement.ts 不使用 Math.random（決定性要求）', () => {
  const src = readFileSync(new URL('../src/lib/retirement.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('Math.random('), 'retirement.ts 不可呼叫 Math.random');
});
