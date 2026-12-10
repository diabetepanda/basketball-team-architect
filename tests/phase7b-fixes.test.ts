/** 階段 7 修正回合（7b）測試：年輕高能力不退休、單一能力單季上限、
 * 訓練重點不造成淨退步、到頂不下漂、新秀上場時間同步、永久下降錨定、
 * 退休原因寫入異動紀錄。跑法：node --test tests/phase7b-fixes.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { computeOverall } from '../src/lib/ratings.ts';
import { RATING_KEYS } from '../src/lib/scouting.ts';
import {
  applyOffseasonGrowth,
  applyPlayerGrowth,
  computeGrowthDelta,
} from '../src/lib/growth.ts';
import {
  majorInjuryCount,
  processRetirements,
  retirementProbability,
  retirementReasonOf,
  retirePlayer,
  __clearRetirementStateForTests,
} from '../src/lib/retirement.ts';
import { applyPermanentDecline } from '../src/lib/injuries.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { mkLeague, mkPlayer, mkTeam, baseRatings } from './phase4-helpers.ts';
import type { Injury, InjuryHistoryEntry, Player, TrainingFocus } from '../src/types.ts';

function mkRetirePlayer(
  id: string,
  teamId: string | null,
  opts: { age?: number; level?: number; majors?: number } = {},
): Player {
  const p = mkPlayer(id, teamId, { age: opts.age ?? 30, position: 'SG' });
  p.ratings = baseRatings(opts.level ?? 65);
  p.overall = computeOverall(p.position, p.ratings);
  p.potential = p.overall;
  if (opts.majors) {
    p.injuryHistory = Array.from({ length: opts.majors }, (_, i) => ({
      bodyPart: '膝蓋',
      injuryName: '膝蓋十字韌帶撕裂',
      severity: 'major',
      gamesMissed: 200,
      permanentDecline: { speed: -4 },
      seasonYear: 2024 + i,
      date: '2025-01-01',
    }) as InjuryHistoryEntry);
    p.injuryHistoryCount = opts.majors;
  }
  return p;
}

function mkGrowthPlayer(
  id: string,
  opts: {
    age?: number;
    level?: number;
    potential?: number;
    targetMinutes?: number;
    trainingFocus?: TrainingFocus;
  } = {},
): Player {
  const p = mkPlayer(id, 'T1', { age: opts.age ?? 24, position: 'SG', targetMinutes: opts.targetMinutes ?? 26 });
  p.ratings = baseRatings(opts.level ?? 65);
  p.overall = computeOverall(p.position, p.ratings);
  p.potential = opts.potential ?? p.overall + 14;
  p.trainingFocus = opts.trainingFocus ?? 'balanced';
  p.trainingIntensity = 'normal';
  p.injury = null;
  p.health = 'healthy';
  p.injuryHistoryCount = 0;
  return p;
}

// ------------------------------------------------------------------ 任務三：退休

test('年輕高能力球員不會退休：30 歲以下 OVR ≥70、無重傷史者機率為 0', () => {
  for (const [age, level] of [[19, 65], [24, 70], [25, 75], [29, 70], [29, 85]] as const) {
    const p = mkRetirePlayer(`young-${age}-${level}`, 'T1', { age, level });
    assert.ok(p.overall >= 70, `測試前提：${age} 歲 level ${level} 的 Overall 應 ≥70，實為 ${p.overall}`);
    assert.equal(retirementProbability(p), 0, `${age} 歲 OVR ${p.overall} 不應退休`);
  }
  // 無合約者亦同（舊版自由球員加成會讓年輕球員退休）。
  const fa = mkRetirePlayer('young-fa', null, { age: 27, level: 75 });
  assert.equal(retirementProbability(fa), 0, '27 歲自由球員 OVR ≥70 亦不應退休');
});

test('年輕退休唯一例外：生涯重傷 ≥2 次者有機率退休、1 次者不退休', () => {
  const one = mkRetirePlayer('young-1major', 'T1', { age: 28, level: 75, majors: 1 });
  assert.equal(majorInjuryCount(one), 1);
  assert.equal(retirementProbability(one), 0, '1 次重傷仍不退休（須 2 次以上才是生涯毀滅性傷病）');
  const two = mkRetirePlayer('young-2major', 'T1', { age: 28, level: 75, majors: 2 });
  assert.equal(majorInjuryCount(two), 2);
  const p = retirementProbability(two);
  assert.ok(p > 0 && p <= BALANCE.retirement.severeInjuryYoungProbability, `2 次重傷者機率應為 (0, 0.2]，實為 ${p}`);
  assert.equal(retirementReasonOf(two), '重傷後退化（生涯 2 次以上重傷）');
  const star = mkRetirePlayer('young-star-2major', 'T1', { age: 28, level: 80, majors: 2 });
  assert.ok(star.overall >= 85, `測試前提：球星應 ≥85，實際 ${star.overall}`);
  const role = mkRetirePlayer('young-role-2major', 'T1', { age: 28, level: 68, majors: 2 });
  assert.ok(role.overall >= 70 && role.overall < 85, `測試前提：角色球員應在 70–84，實際 ${role.overall}`);
  assert.ok(
    retirementProbability(star) < retirementProbability(role),
    `重傷例外亦受球星保護：球星 ${retirementProbability(star)} 應低於同條件角色球員 ${retirementProbability(role)}`,
  );
});

test('退休原因寫入異動紀錄與歷史紀錄：描述含原因', () => {
  const p = mkRetirePlayer('ret-reason', 'T1', { age: 41, level: 60 });
  const team = mkTeam('T1', [p]);
  const league = mkLeague([team], [p], { seasonYear: 2026 });
  retirePlayer(league, p);
  const txn = league.transactions.find((t) => t.type === 'retirement' && t.playerIds.includes(p.id));
  assert.ok(txn, '應有退休異動紀錄');
  assert.ok(txn!.description.includes('原因：'), `異動描述應寫明原因，實際：${txn!.description}`);
  assert.ok(txn!.description.includes('年滿 40 歲'), `41 歲低能力者原因應為年滿 40 歲，實際：${txn!.description}`);
  const hist = league.history.find((h) => h.kind === 'retirement' && h.playerId === p.id);
  assert.ok(hist && hist.title.includes('原因：'), '歷史紀錄標題亦應寫明原因');
});

test('processRetirements：年輕高能力者全數留下、退休名單帶原因', () => {
  const young = mkRetirePlayer('stay', 'T1', { age: 26, level: 80 });
  const old = mkRetirePlayer('go', 'T1', { age: 42, level: 60 });
  const team = mkTeam('T1', [young, old]);
  const league = mkLeague([team], [young, old], { seasonYear: 2026 });
  const r = processRetirements(league, createRng(1));
  assert.equal(r.retired.length, 1, '只應有 1 人退休');
  assert.equal(r.retired[0]?.playerId, 'go');
  assert.ok(r.retired[0]?.reason.length > 0, '退休名單應帶原因');
  assert.equal(young.retired, undefined, '26 歲 80 分球員不應退休');
  __clearRetirementStateForTests(league);
});

// ------------------------------------------------------------------ 任務四：成長細節

test('單一能力單季成長上限：全名單 × 多種子結算，任一能力變化皆 ≤ 上限', () => {
  const cap = BALANCE.growth.maxSingleRatingDeltaPerSeason;
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1 });
  let worst = { name: '', key: '', delta: 0 };
  for (let s = 0; s < 5; s++) {
    for (const orig of league.players.slice(0, 200)) {
      const p = structuredClone(orig);
      const before = { ...p.ratings };
      applyPlayerGrowth(p, league, createRng(7000 + s * 1000 + league.players.indexOf(orig)));
      for (const k of RATING_KEYS) {
        const d = p.ratings[k] - before[k];
        if (Math.abs(d) > Math.abs(worst.delta)) worst = { name: p.name, key: k, delta: d };
        assert.ok(Math.abs(d) <= cap, `${p.name} 的 ${k} 單季變化 ${d} 超過上限 ±${cap}`);
      }
    }
  }
  assert.ok(Math.abs(worst.delta) <= cap, `最大單一能力變化應 ≤ ${cap}，實際 ${worst.delta}（${worst.name}／${worst.key}）`);
});

test('到頂者不下漂：已到潛力上限者單季成長目標恆為 0（200 種子）', () => {
  const league = mkLeague([], []);
  let sum = 0;
  for (let s = 0; s < 200; s++) {
    const p = mkGrowthPlayer(`ceil-${s}`, { age: 25, level: 65 });
    p.potential = p.overall; // 上限＝現值
    const d = computeGrowthDelta(p, league, createRng(3000 + s)).overallDelta;
    assert.equal(d, 0, `到頂者成長目標應為 0，種子 ${s} 實為 ${d}`);
    sum += d;
  }
  assert.equal(sum, 0);
});

test('訓練重點不會讓球員淨退步：只換重點，總成長與全面訓練差 ≤1', () => {
  const league = mkLeague([], []);
  const focuses: TrainingFocus[] = ['shooting', 'playmaking', 'defense', 'rebounding', 'conditioning', 'inside'];
  for (const age of [24, 27, 33]) {
    for (const seed of [11, 22, 33, 44, 55]) {
      const base = mkGrowthPlayer(`base-${age}-${seed}`, { age });
      const dBal = computeGrowthDelta(structuredClone(base), league, createRng(seed)).overallDelta;
      for (const f of focuses) {
        const p = mkGrowthPlayer(`f-${age}-${seed}-${f}`, { age, trainingFocus: f });
        const d = computeGrowthDelta(structuredClone(p), league, createRng(seed)).overallDelta;
        assert.ok(
          Math.abs(d - dBal) <= 1e-9,
          `${age} 歲 ${f} 重點成長目標 ${d} 應與全面訓練 ${dBal} 相同（重點只改方向，目標總量不變）`,
        );
      }
      // 實套用（含二分搜尋與單一能力上限）後亦然：差 ≤1，且不為負得離譜。
      const appliedBal = (() => {
        const p = mkGrowthPlayer(`ab-${age}-${seed}`, { age });
        const before = p.overall;
        applyPlayerGrowth(p, league, createRng(seed));
        return p.overall - before;
      })();
      for (const f of focuses) {
        const p = mkGrowthPlayer(`af-${age}-${seed}-${f}`, { age, trainingFocus: f });
        const before = p.overall;
        applyPlayerGrowth(p, league, createRng(seed));
        const applied = p.overall - before;
        assert.ok(
          Math.abs(applied - appliedBal) <= 1,
          `${age} 歲 ${f} 重點實套用成長 ${applied} 與全面訓練 ${appliedBal} 差應 ≤1`,
        );
        assert.ok(applied >= -2, `${age} 歲 ${f} 重點實套用成長 ${applied} 不應低於成長側下限 -2`);
      }
    }
  }
});

test('新秀上場時間同步：結算前 targetMinutes 為 0 者按輪替恢復真實分鐘', () => {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1 });
  // 模擬新秀：取一名年輕中段球員，把 targetMinutes 歸零（prospectToPlayer 的寫法）。
  const youngs = league.players.filter((p) => p.age <= 22 && p.teamId).sort((a, b) => a.overall - b.overall);
  const young = youngs[Math.floor(youngs.length / 2)]!;
  young.targetMinutes = 0;
  const star = league.players.filter((p) => p.overall >= 95 && p.teamId)[0]!;
  star.targetMinutes = 0;
  applyOffseasonGrowth(league, createRng(9));
  assert.ok((young.targetMinutes ?? 0) >= 8, `年輕球員結算後應有輪替分鐘，實際 ${young.targetMinutes}`);
  assert.ok((star.targetMinutes ?? 0) >= 30, `95 分球星結算後應為先發分鐘（30+），實際 ${star.targetMinutes}`);
});

// ------------------------------------------------------------------ 永久下降錨定（Fox 案）

test('永久下降錨定：存值與公式值有落差者，復出只掉公式變化量、不憑空跳號', () => {
  const p = mkPlayer('gap-player', 'T1', { overall: 80, age: 28 });
  p.ratings = baseRatings(65);
  const formula = computeOverall(p.position, p.ratings);
  p.overall = formula + 8; // 存值比公式值高 8（Fox 式落差，方向相反：存值 80、公式 90 時為 −10）
  const before = p.overall;
  const fake: Injury = {
    id: 'x', playerId: p.id, description: 'x', severity: 'major',
    startedOn: '2027-01-01', expectedReturnOn: '2027-06-01', gamesMissed: 0,
    permanentEffect: { speed: -4, vertical: -4 }, bodyPart: '膝蓋',
    injuryName: '膝蓋十字韌帶撕裂', recurrenceRate: 0, isSeasonEnding: true,
  };
  applyPermanentDecline(p, fake);
  const change = p.overall - before;
  assert.ok(change >= -4 && change <= 0, `錨定後 Overall 變化應為公式變化量（約 −1～−3），實際 ${change}（舊版直接重算會掉約 8 分）`);
  assert.ok(Math.abs(change) < 8, '不得因存值／公式值落差憑空跳號');
});
