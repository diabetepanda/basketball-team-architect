/** 階段 7 單元測試：成長／老化。跑法：node --test tests/growth.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { computeOverall } from '../src/lib/ratings.ts';
import { RATING_KEYS } from '../src/lib/scouting.ts';
import {
  applyInSeasonGrowthMicro,
  applyOffseasonGrowth,
  applyPlayerGrowth,
  computeGrowthDelta,
  distributeInteger,
  distributeRatingDeltas,
  potentialCeilingOf,
} from '../src/lib/growth.ts';
import { serializeLeague, deserializeLeague } from '../src/lib/rollover.ts';
import { mkLeague, mkPlayer, mkTeam, baseRatings } from './phase4-helpers.ts';
import type { Player, ProspectTrait } from '../src/types.ts';

/** 建一名能力值一致的測試球員（ratings 全為 level，overall 由公式重算）。 */
function mkGrowthPlayer(
  id: string,
  teamId: string | null,
  opts: {
    age?: number;
    level?: number;
    potential?: number;
    truePotentialCeiling?: number;
    traits?: ProspectTrait[];
    draftPick?: number | null;
    targetMinutes?: number;
    trainingFocus?: Player['trainingFocus'];
    trainingIntensity?: Player['trainingIntensity'];
    injuryHistoryCount?: number;
    position?: Player['position'];
  } = {},
): Player {
  const level = opts.level ?? 65;
  const p = mkPlayer(id, teamId, {
    age: opts.age ?? 20,
    position: opts.position ?? 'SG',
    targetMinutes: opts.targetMinutes ?? 25,
  });
  p.ratings = baseRatings(level);
  p.overall = computeOverall(p.position, p.ratings);
  p.potential = opts.potential ?? p.overall;
  if (opts.truePotentialCeiling !== undefined) p.truePotentialCeiling = opts.truePotentialCeiling;
  if (opts.traits) p.hiddenTraits = [...opts.traits];
  if (opts.draftPick !== undefined) p.draftPick = opts.draftPick;
  if (opts.trainingFocus !== undefined) p.trainingFocus = opts.trainingFocus;
  if (opts.trainingIntensity !== undefined) p.trainingIntensity = opts.trainingIntensity;
  if (opts.injuryHistoryCount !== undefined) p.injuryHistoryCount = opts.injuryHistoryCount;
  return p;
}

function avgDelta(makePlayer: () => Player, seeds: number[]): number {
  const league = mkLeague([], []);
  let sum = 0;
  for (const s of seeds) {
    const p = makePlayer();
    sum += computeGrowthDelta(p, league, createRng(s)).overallDelta;
  }
  return sum / seeds.length;
}

const SEEDS = Array.from({ length: 40 }, (_, i) => 1000 + i);

test('成長不超過潛力上限：連續 5 季結算，Overall 永遠 ≤ 上限', () => {
  const p = mkGrowthPlayer('young-1', 'T1', { age: 19, level: 65, truePotentialCeiling: 78 });
  const team = mkTeam('T1', [p]);
  const league = mkLeague([team], [p], { seasonYear: 2026 });
  for (let s = 0; s < 5; s++) {
    league.currentSeason = 2026 + s;
    applyOffseasonGrowth(league, createRng(42 + s));
    assert.ok(p.overall <= 78, `第 ${s + 1} 季 Overall ${p.overall} 超過上限 78`);
    assert.equal(p.overall, computeOverall(p.position, p.ratings), 'Overall 須等於公式重算值');
    p.age += 1;
  }
});

test('成長不超過潛力上限：已到上限者不再成長（只剩衰退或持平）', () => {
  const p = mkGrowthPlayer('capped', 'T1', { age: 21, level: 70, potential: 0 });
  p.potential = p.overall; // 上限＝現值
  const league = mkLeague([], []);
  const { overallDelta } = computeGrowthDelta(p, league, createRng(7));
  assert.ok(overallDelta <= 0.5, `已到上限者成長應 ≤0.5，實為 ${overallDelta}`);
});

test('年齡曲線：19–24 成長、25–29 持平、30+ 衰退（40 組種子平均）', () => {
  const mk = (age: number) => () => mkGrowthPlayer(`a${age}`, 'T1', { age, level: 65, potential: 90 });
  const avg20 = avgDelta(mk(20), SEEDS);
  const avg27 = avgDelta(mk(27), SEEDS);
  const avg33 = avgDelta(mk(33), SEEDS);
  const avg36 = avgDelta(mk(36), SEEDS);
  assert.ok(avg20 > 1.5, `20 歲平均成長應 >1.5，實為 ${avg20.toFixed(2)}`);
  assert.ok(avg27 > -0.5 && avg27 < 1.0, `27 歲平均應在 [-0.5, 1.0]，實為 ${avg27.toFixed(2)}`);
  assert.ok(avg33 < -0.5, `33 歲平均應 < -0.5，實為 ${avg33.toFixed(2)}`);
  assert.ok(avg36 < avg33, `36 歲衰退應比 33 歲更深（${avg36.toFixed(2)} vs ${avg33.toFixed(2)}）`);
});

test('不同能力衰退速度不同：速度／彈跳衰退快於投籃／罰球／球商', () => {
  const p = mkGrowthPlayer('vet', 'T1', { age: 36, level: 70, potential: 88 });
  const deltas = distributeRatingDeltas(p, -3);
  assert.ok((deltas.speed ?? 0) < (deltas.threePoint ?? 0), `速度變化 ${deltas.speed} 應比三分 ${deltas.threePoint} 更負`);
  assert.ok((deltas.vertical ?? 0) < (deltas.freeThrow ?? 0), `彈跳變化 ${deltas.vertical} 應比罰球 ${deltas.freeThrow} 更負`);
  assert.ok((deltas.threePoint ?? 0) >= 0, `老將三分應小幅進步或持平，實為 ${deltas.threePoint}`);
  assert.ok((deltas.acceleration ?? 0) < 0, '加速應衰退');
});

test('早熟／晚熟／穩定曲線差異：20 歲早熟最快、25 歲晚熟反超', () => {
  const mk = (age: number, traits: ProspectTrait[]) => () =>
    mkGrowthPlayer(`c${age}-${traits[0] ?? 'steady'}`, 'T1', { age, level: 65, potential: 90, traits });
  const early20 = avgDelta(mk(20, ['earlyBloomer']), SEEDS);
  const steady20 = avgDelta(mk(20, ['steady']), SEEDS);
  const late20 = avgDelta(mk(20, ['lateBloomer']), SEEDS);
  assert.ok(early20 > steady20 + 0.5, `20 歲早熟 ${early20.toFixed(2)} 應明顯快於穩定 ${steady20.toFixed(2)}`);
  assert.ok(steady20 > late20 + 0.5, `20 歲穩定 ${steady20.toFixed(2)} 應明顯快於晚熟 ${late20.toFixed(2)}`);
  const early25 = avgDelta(mk(25, ['earlyBloomer']), SEEDS);
  const late25 = avgDelta(mk(25, ['lateBloomer']), SEEDS);
  assert.ok(late25 > early25, `25 歲晚熟 ${late25.toFixed(2)} 應快於早熟 ${early25.toFixed(2)}`);
});

test('工作態度影響：高工作態度成長快於低工作態度', () => {
  const mk = (traits: ProspectTrait[]) => () =>
    mkGrowthPlayer(`w-${traits[0] ?? 'steady'}`, 'T1', { age: 21, level: 65, potential: 90, traits });
  const high = avgDelta(mk(['highWorkEthic']), SEEDS);
  const steady = avgDelta(mk(['steady']), SEEDS);
  const low = avgDelta(mk(['lowWorkEthic']), SEEDS);
  assert.ok(high > steady + 0.3, `高工作態度 ${high.toFixed(2)} 應快於穩定 ${steady.toFixed(2)}`);
  assert.ok(steady > low + 0.3, `穩定 ${steady.toFixed(2)} 應快於低工作態度 ${low.toFixed(2)}`);
});

test('訓練重點只改方向不改總量：同一球員、同一種子，細項總和相同、重點類長更多', () => {
  const build = (focus: Player['trainingFocus']) => {
    const p = mkGrowthPlayer('focus-1', 'T1', {
      age: 20, level: 65, potential: 90, trainingFocus: focus, targetMinutes: 30,
    });
    return p;
  };
  const league = mkLeague([], []);
  const pShoot = build('shooting');
  const pBal = build('balanced');
  const beforeShoot = { ...pShoot.ratings };
  const beforeBal = { ...pBal.ratings };
  applyPlayerGrowth(pShoot, league, createRng(99));
  applyPlayerGrowth(pBal, league, createRng(99));
  const sumDelta = (p: Player, before: Player['ratings']) =>
    RATING_KEYS.reduce((s, k) => s + (p.ratings[k] - before[k]), 0);
  const sumShoot = sumDelta(pShoot, beforeShoot);
  const sumBal = sumDelta(pBal, beforeBal);
  assert.ok(Math.abs(sumShoot - sumBal) <= 2, `細項總變化應相同（投籃重點 ${sumShoot} vs 全面 ${sumBal}）`);
  const shootGain = (p: Player, before: Player['ratings']) =>
    ['threePoint', 'midRange', 'closeShot', 'freeThrow'].reduce((s, k) => s + (p.ratings[k as keyof Player['ratings']] - before[k as keyof Player['ratings']]), 0);
  assert.ok(shootGain(pShoot, beforeShoot) > shootGain(pBal, beforeBal), '投籃重點者的投籃類成長應多於全面訓練者');
  assert.ok(Math.abs(pShoot.overall - pBal.overall) <= 1, '同一種子下 Overall 變化應相同（總量不變，位置加權四捨五入誤差 ≤1）');
});

test('bust 機率：高順位年輕高潛力者有一定比例單季幾乎不成長', () => {
  const league = mkLeague([], []);
  let busts = 0;
  const n = 200;
  for (let s = 0; s < n; s++) {
    const p = mkGrowthPlayer(`bust-${s}`, 'T1', { age: 20, level: 65, potential: 90, draftPick: 3 });
    const r = computeGrowthDelta(p, league, createRng(5000 + s));
    if (r.bust) busts += 1;
  }
  const rate = busts / n;
  assert.ok(rate > 0.05 && rate < 0.25, `bust 率應在 5%–25%（設定 8%；7c 第一版 15% 時 10 季連跑 bust 37.5%、第二版回調至 8% 且下修只對前 5 順位生效），實為 ${(rate * 100).toFixed(1)}%`);
});

test('上場時間影響：打不上球長得慢', () => {
  const mk = (minutes: number) => () =>
    mkGrowthPlayer(`m${minutes}`, 'T1', { age: 20, level: 65, potential: 90, targetMinutes: minutes });
  const starter = avgDelta(mk(32), SEEDS);
  const bench = avgDelta(mk(8), SEEDS);
  assert.ok(starter > bench + 0.5, `先發 ${starter.toFixed(2)} 應快於板凳末端 ${bench.toFixed(2)}`);
});

test('傷病史扣減成長：傷病史多者成長較慢', () => {
  const mk = (count: number) => () =>
    mkGrowthPlayer(`i${count}`, 'T1', { age: 21, level: 65, potential: 90, injuryHistoryCount: count });
  const healthy = avgDelta(mk(0), SEEDS);
  const hurt = avgDelta(mk(4), SEEDS);
  assert.ok(healthy > hurt, `無傷病史 ${healthy.toFixed(2)} 應快於 4 次傷病史 ${hurt.toFixed(2)}`);
});

test('賽季中微幅變動：12 個月微幅成長後 Overall 變化 ≤2', () => {
  const p = mkGrowthPlayer('micro', 'T1', { age: 20, level: 65, potential: 90 });
  const team = mkTeam('T1', [p]);
  const league = mkLeague([team], [p], { seasonYear: 2026 });
  const before = p.overall;
  const rng = createRng(11);
  for (let m = 0; m < 12; m++) applyInSeasonGrowthMicro(league, rng, 1);
  assert.ok(Math.abs(p.overall - before) <= 2, `12 個月微幅變動後 Overall 變化應 ≤2，實為 ${p.overall - before}`);
  assert.ok(p.overall <= potentialCeilingOf(p), '微幅變動亦不超過潛力上限');
});

test('生成自由球員不跳號：存值與公式值有落差者，成長只加公式變化量', () => {
  // 生成自由球員形狀（freeAgency.ts）：Overall 60、細項為 60 ±8 隨機、
  // overallSource 未設；此形狀的公式值約 68，比存值高約 8 分。
  const p = mkGrowthPlayer('gen-fa', null, { age: 22, level: 60, potential: 66 });
  p.overall = 60; // 存值 60（生成器寫入的目標值）；細項公式值約 69
  p.overallSource = undefined;
  const formulaBefore = computeOverall(p.position, p.ratings);
  assert.ok(formulaBefore - p.overall >= 5, `測試前提：公式值 ${formulaBefore} 應比存值 ${p.overall} 高 ≥5 分`);
  const league = mkLeague([], []);
  const before = p.overall;
  applyPlayerGrowth(p, league, createRng(42));
  const change = p.overall - before;
  assert.ok(change <= 5, `生成球員單季成長應 ≤5，實為 +${change}（不得一次跳到公式值 ${formulaBefore}）`);
});

test('2K 球員保留錨點：成長只加公式變化量，不直接跳到公式值', () => {
  // 真實球員：2K Overall 75，但細項公式值為 80（兩者本來就差 5 分）。
  const p = mkGrowthPlayer('2k-1', 'T1', { age: 21, level: 70, potential: 85 });
  p.overall = 75;
  p.overallSource = '2K';
  const league = mkLeague([], []);
  const before = p.overall;
  const formulaBefore = computeOverall(p.position, p.ratings);
  assert.ok(formulaBefore > before, `測試前提：公式值 ${formulaBefore} 應高於 2K 值 ${before}`);
  applyPlayerGrowth(p, league, createRng(42));
  const change = p.overall - before;
  assert.ok(change <= 5, `2K 球員單季成長應 ≤5，實為 +${change}（不得跳到公式值 ${formulaBefore}）`);
  assert.ok(p.overall < formulaBefore, `2K 球員 Overall ${p.overall} 不得一次跳到公式值 ${formulaBefore}`);
});

test('幅度控制：單季實際 Overall 變化貼近目標值（誤差 ≤2）', () => {
  const league = mkLeague([], []);
  for (const seed of [11, 42, 77]) {
    const p = mkGrowthPlayer(`amp-${seed}`, 'T1', { age: 20, level: 65, potential: 90 });
    const target = computeGrowthDelta(p, league, createRng(seed)).overallDelta;
    const before = p.overall;
    applyPlayerGrowth(p, league, createRng(seed));
    const actual = p.overall - before;
    assert.ok(
      Math.abs(actual - target) <= 2,
      `種子 ${seed}：目標 ${target.toFixed(2)}、實際 ${actual}，誤差應 ≤2`,
    );
  }
});

test('受傷判定：injury/health 為 undefined 的真實名單球員不視為受傷', () => {
  const league = mkLeague([], []);
  const mk = () => mkGrowthPlayer('u', 'T1', { age: 21, level: 70, potential: 88 });
  const a = mk();
  a.injury = null;
  const b = mk();
  (b as unknown as { injury: undefined }).injury = undefined;
  (b as unknown as { health: undefined }).health = undefined;
  const da = computeGrowthDelta(a, league, createRng(42)).overallDelta;
  const db = computeGrowthDelta(b, league, createRng(42)).overallDelta;
  assert.equal(db, da, 'undefined 傷病欄位應與 null 同等對待，不應全體扣成長');
  const c = mk();
  c.health = 'injured';
  const dc = computeGrowthDelta(c, league, createRng(42)).overallDelta;
  assert.ok(dc < da, `受傷者成長 ${dc.toFixed(2)} 應低於健康者 ${da.toFixed(2)}`);
});

test('舊存檔 RatingKey 訓練重點不拋錯、視為 balanced', () => {
  const p = mkGrowthPlayer('stale', 'T1', { age: 21, level: 70, potential: 88 });
  (p as unknown as { trainingFocus: string }).trainingFocus = 'threePoint';
  const league = mkLeague([], []);
  assert.doesNotThrow(() => applyPlayerGrowth(p, league, createRng(42)));
  // 衰退期同理不拋錯。
  const old = mkGrowthPlayer('stale-old', 'T1', { age: 36, level: 72, potential: 72 });
  (old as unknown as { trainingFocus: string }).trainingFocus = 'threePoint';
  assert.doesNotThrow(() => applyPlayerGrowth(old, league, createRng(42)));
});

test('成長報告：applyOffseasonGrowth 產出摘要、同一賽季重複呼叫不重算', () => {
  const p = mkGrowthPlayer('rep', 'T1', { age: 20, level: 65, potential: 90 });
  const team = mkTeam('T1', [p]);
  const league = mkLeague([team], [p], { seasonYear: 2026 });
  const before = p.overall;
  const report = applyOffseasonGrowth(league, createRng(42));
  assert.equal(report.season, 2026);
  assert.equal(league.growthReports?.length, 1);
  const entry = report.entries.find((e) => e.playerId === p.id);
  assert.ok(entry, '報告應含該球員');
  assert.equal(entry!.overallDelta, p.overall - before);
  assert.ok(entry!.topChanges.length <= 3 && entry!.topChanges.length >= 1, '前 3 項能力變化');
  assert.ok(['age', 'training', 'minutes', 'injury', 'bust', 'breakout', 'decline'].includes(entry!.reason));
  assert.ok(p.growthHistory?.length === 1, '球員 growthHistory 應記一筆');
  const again = applyOffseasonGrowth(league, createRng(999));
  assert.equal(again, report, '同一賽季重複呼叫應回傳同一報告');
  assert.equal(league.growthReports?.length, 1, '報告不應重複寫入');
});

test('讀檔重抽決定性：同一種子同一聯盟，成長結果相同', () => {
  const build = () => {
    const players = [20, 21, 27, 33, 36].map((age, i) =>
      mkGrowthPlayer(`d${i}`, 'T1', { age, level: 65, potential: 90 }),
    );
    const team = mkTeam('T1', players);
    return mkLeague([team], players, { seasonYear: 2026 });
  };
  const l1 = build();
  const l2 = build();
  const r1 = applyOffseasonGrowth(l1, createRng(42));
  const r2 = applyOffseasonGrowth(l2, createRng(42));
  assert.equal(JSON.stringify(r1), JSON.stringify(r2), '同一種子成長報告應逐字相同');
  assert.equal(
    JSON.stringify(l1.players.map((p) => [p.id, p.overall, p.ratings])),
    JSON.stringify(l2.players.map((p) => [p.id, p.overall, p.ratings])),
    '同一種子球員能力值應逐字相同',
  );
});

test('存檔 round-trip：成長報告與成長紀錄序列化後逐字相同', () => {
  const p = mkGrowthPlayer('save', 'T1', { age: 20, level: 65, potential: 90 });
  const team = mkTeam('T1', [p]);
  const league = mkLeague([team], [p], { seasonYear: 2026 });
  applyOffseasonGrowth(league, createRng(5));
  const s1 = serializeLeague(league);
  const restored = deserializeLeague(s1);
  assert.equal(restored.growthReports?.[0]?.entries[0]?.playerId, p.id);
  assert.equal(restored.players[0]?.growthHistory?.[0]?.season, 2026);
  assert.equal(restored.players[0]?.overall, p.overall);
  // 新形狀 round-trip：第一次讀入時 normalizeTeam 會補齊 mkLeague 未寫的欄位，
  // 差在這些補齊欄位；補齊後再次 round-trip 應逐字穩定（冪等，見 phase4-integration）。
  const once = serializeLeague(restored);
  assert.equal(serializeLeague(deserializeLeague(once)), once, '補齊後再次 round-trip 應逐字一致');
});

test('distributeInteger：分配總和等於 round(total)', () => {
  for (const total of [10.4, -7.6, 0.4, 33.7]) {
    const out = distributeInteger(total, [1, 2, 3, 4]);
    assert.equal(out.reduce((a, b) => a + b, 0), Math.round(total), `總量 ${total}`);
  }
});

test('原始碼檢查：growth.ts 不使用 Math.random（決定性要求）', () => {
  const src = readFileSync(new URL('../src/lib/growth.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('Math.random('), 'growth.ts 不可呼叫 Math.random');
  assert.ok(!src.includes('Date.now('), 'growth.ts 不可用 Date.now（決定性）');
});

test('設定檢查：BALANCE.growth 含完整年齡曲線與衰退速度表', () => {
  assert.ok(BALANCE.growth.ageBaseDelta.length >= 10, '年齡基準表須覆蓋各年齡層');
  assert.ok(BALANCE.growth.declineSpeed.speed > BALANCE.growth.declineSpeed.threePoint, '速度衰退應快於三分');
  assert.ok(BALANCE.growth.declineSpeed.vertical > BALANCE.growth.declineSpeed.freeThrow, '彈跳衰退應快於罰球');
  assert.ok(BALANCE.training.intensityGrowthFactor.high > BALANCE.training.intensityGrowthFactor.normal, '高強度成長較多');
  assert.ok(BALANCE.training.intensityInjuryFactor.high > BALANCE.training.intensityInjuryFactor.normal, '高強度受傷係數較高');
});
