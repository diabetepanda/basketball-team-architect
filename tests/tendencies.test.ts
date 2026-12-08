/** 階段 2 修正測試：出手傾向（usage＋五種出手比例）與舊資料相容。
 * 跑法：node --test tests/tendencies.test.ts
 * 背景：舊版 sim.ts 直接拿 threePct 換算的 threePoint 能力值當出手權重，
 * Kessler（三分命中率 75%，5 場小樣本）整季投 420 顆三分；新版以傾向為主抽，
 * 命中率絕不能當出手量（見 src/lib/ratings.ts computeTendencies）。
 * 2026-12-08 改以 BRef 2025-26 真實出手數據為主：有 FGA／3PA／USG% 者標 measured
 * （三分佔比與 usage 以實測為主、小樣本向先驗縮估）；無數據者與 G League 來源者
 * 標 estimated，維持舊推算（見 shooting-attempts-2025-26.json）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { computeTendencies, enrichPlayer, peerThreeShare, ratingsFromStats } from '../src/lib/ratings.ts';
import { simulateGame, type RotationPlan, type SimGameInput } from '../src/lib/sim.ts';
import type { Player, PlayerTendencies } from '../src/types.ts';

const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const players = data.players as Player[];
const byName = new Map(players.map((p) => [p.name, p]));

function assertTendencySums(t: PlayerTendencies, who: string): void {
  const sum = t.three + t.midRange + t.drive + t.post + t.pickAndRoll;
  assert.ok(Math.abs(sum - 1) < 0.002, `${who} 五項出手比例加總應為 1，實際 ${sum}`);
  for (const k of ['three', 'midRange', 'drive', 'post', 'pickAndRoll'] as const) {
    assert.ok(t[k] >= 0 && t[k] <= 1, `${who} ${k} 應在 0–1，實際 ${t[k]}`);
  }
  assert.ok(t.usage >= 8 && t.usage <= 40, `${who} usage 應在 8–40，實際 ${t.usage}`);
}

test('名單傾向：585 人皆有 tendencies、五項加總為 1、usage 在 8–40、measured 483／estimated 102', () => {
  assert.equal(players.length, 585);
  const measured = players.filter((p) => p.tendencySource === 'measured');
  const estimated = players.filter((p) => p.tendencySource === 'estimated');
  // 493 人有 BRef 真實出手數據，減去 G League 來源 29 人（傾向維持估算）= 464 人該季實測；
  // 2026-12-08 修正第 5 步：無 2025-26 數據且生涯總出手 ≥150 者 19 人轉用生涯三分佔比，
  // tendencySource 改為 measured → measured 483 人；
  // 其餘 102 人（無數據維持估算 65 人＋G League 來源 37 人）為 estimated
  assert.equal(measured.length, 483, `measured 應為 483 人，實際 ${measured.length}`);
  assert.equal(estimated.length, 102, `estimated 應為 102 人，實際 ${estimated.length}`);
  // 生涯數據套用人數：小樣本取代 121 人、無數據轉生涯 19 人（見 dataNotes 註明）
  const careerSmall = players.filter((p) => (p.dataNotes ?? '').includes('取代該季小樣本測得值'));
  const careerNoData = players.filter((p) => (p.dataNotes ?? '').includes('三分佔比以生涯數據（BRef，2026-12-08）計算'));
  assert.equal(careerSmall.length, 121, `生涯取代小樣本應為 121 人，實際 ${careerSmall.length}`);
  assert.equal(careerNoData.length, 19, `無數據轉生涯應為 19 人，實際 ${careerNoData.length}`);
  for (const p of players) {
    assert.ok(p.tendencies, `${p.name} 應有 tendencies`);
    assertTendencySums(p.tendencies!, p.name);
    assert.ok((p.dataNotes ?? '').includes('出手傾向'), `${p.name} dataNotes 應註明傾向推算方式`);
    if (p.tendencySource === 'measured') {
      // 該季實測者註明「真實出手數據」；無數據轉生涯者註明「生涯數據」
      assert.ok(
        (p.dataNotes ?? '').includes('真實出手數據') || (p.dataNotes ?? '').includes('生涯數據'),
        `${p.name}（measured）dataNotes 應註明真實出手數據或生涯數據`,
      );
    }
  }
  // G League 池與依 2K 名單移入球隊的 16 人，傾向一律維持估算
  for (const p of players) {
    if (p.pool === 'gLeague' || (p.dataNotes ?? '').includes('已移入該隊名單')) {
      assert.equal(p.tendencySource, 'estimated', `${p.name}（G League 來源）傾向應維持 estimated`);
    }
  }
});

test('FGA 佔比 fgaRate：實測路徑有值（與 usage 同尺度）、估算路徑無值、五項傾向加總仍為 1', () => {
  // 2026-12-08 模擬端修正第 4 步：出手挑選權重改以 FGA 佔比（fgaRate）計，不用 USG% usage。
  // fgaRate = (FGA／MP)／0.37 × 20，平均 20，與 usage 同尺度；Doncic 34.4（usage 37）、
  // Curry 32.5（usage 30.8，高於 usage——低罰球／低失誤射手的 FGA 佔比高於 USG% 佔比，
  // 這正是舊版以 USG% 加權會壓低聯盟三分佔比的原因）。
  const doncic = byName.get('Luka Doncic')!;
  assert.equal(doncic.tendencies!.fgaRate, 34.4, `Doncic fgaRate 應為 34.4，實際 ${doncic.tendencies!.fgaRate}`);
  const curry = byName.get('Stephen Curry')!;
  assert.equal(curry.tendencies!.fgaRate, 32.5, `Curry fgaRate 應為 32.5，實際 ${curry.tendencies!.fgaRate}`);
  const sga = byName.get('Shai Gilgeous-Alexander')!;
  assert.equal(sga.tendencies!.fgaRate, 31.6, `SGA fgaRate 應為 31.6，實際 ${sga.tendencies!.fgaRate}`);
  // 估算路徑（無 BRef 數據者）無 fgaRate，模擬端 fallback 用 usage
  for (const p of players) {
    if (p.tendencySource === 'estimated') {
      assert.equal(p.tendencies!.fgaRate, undefined, `${p.name}（estimated）不應有 fgaRate`);
    } else if (p.tendencies!.fgaRate != null) {
      assert.ok(p.tendencies!.fgaRate >= 0 && p.tendencies!.fgaRate <= 40, `${p.name} fgaRate 應在合理範圍，實際 ${p.tendencies!.fgaRate}`);
    }
    // fgaRate 是獨立欄位，不進五項加總（五項仍精確為 1）
    assertTendencySums(p.tendencies!, p.name);
  }
  // computeTendencies 直接算：有 mpg 才有 fgaRate；無 mpg 則無
  const t = computeTendencies('PG', { ppg: 33.5, mpg: 35.8, gp: 64 }, ratingsFromStats('PG', { ppg: 33.5, mpg: 35.8, gp: 64, rpg: 7.7, apg: 8.3, spg: 1.6, bpg: 0.5, fgPct: 0.476, threePct: 0.366, ftPct: 0.78, tsPct: 0.616 }, 27), undefined, { fga: 22.8, fg3a: 10.8, fta: 10.1, usgPct: 38.1, gp: 64 });
  assert.equal(t.fgaRate, 34.4, `computeTendencies 應算出 fgaRate 34.4，實際 ${t.fgaRate}`);
});

test('長人三分：Gobert／Allen 維持低量；Kessler 生涯修正後約 0.046（原 0.068）', () => {
  // Gobert（實測 3PA 0.1／FGA 6.5）與 Allen 維持低量；Duren 實測 0 顆三分 → 接近零。
  const gobert = byName.get('Rudy Gobert')!;
  assert.ok(gobert.tendencies!.three <= 0.03, `Gobert 三分佔比應 ≤ 0.03，實際 ${gobert.tendencies!.three}`);
  const allen = byName.get('Jarrett Allen')!;
  assert.ok(allen.tendencies!.three <= 0.03, `Allen 三分佔比應 ≤ 0.03，實際 ${allen.tendencies!.three}`);
  const duren = byName.get('Jalen Duren')!;
  assert.ok(duren.tendencies!.three <= 0.02, `Duren 三分佔比應 ≤ 0.02（實測 0 顆三分），實際 ${duren.tendencies!.three}`);
  // Kessler（2026-12-08 修正第 5 步）：僅 5 場樣本，單季實測 1.6 顆／場（3PA／FGA 0.216）
  // 向先驗縮估後為 0.068；改以生涯三分佔比 0.0470 為主（生涯 1404 次出手，wCareer 0.875）
  // → 0.875×0.0470＋0.125×先驗 0.04 ＝ 0.046。整季模擬約 26 顆，仍高於 ≤20 的驗收目標，
  // 但這是誠實數據的結果：生涯僅 0.296 顆／場，82 場按生涯速率也有約 24 顆，≤20 在數據上不可達，
  // 絕不壓傾向去湊。usage 不動（仍 15.9，以該季 USG% 計）。
  const kessler = byName.get('Walker Kessler')!;
  assert.equal(kessler.stats2025_26?.ppg, 14.4);
  assert.ok((kessler.stats2025_26?.threePct ?? 0) > 0.4, 'Kessler 三分命中率應很高（小樣本）');
  assert.equal(kessler.ratings.threePoint, 99);
  assert.equal(kessler.tendencySource, 'measured');
  assert.equal(kessler.tendencies!.three, 0.046, `Kessler 三分佔比應為 0.046（生涯修正後），實際 ${kessler.tendencies!.three}`);
  assert.equal(kessler.tendencies!.usage, 15.9, `Kessler usage 應維持 15.9，實際 ${kessler.tendencies!.usage}`);
  assert.ok((kessler.dataNotes ?? '').includes('取代該季小樣本測得值'), 'Kessler dataNotes 應註明生涯數據取代小樣本');
});

test('射手三分佔比明顯高：Curry／Thompson ≥ 0.40，遠高於長人', () => {
  const curry = byName.get('Stephen Curry')!;
  const klay = byName.get('Klay Thompson')!;
  assert.ok(curry.tendencies!.three >= 0.4, `Curry 三分佔比應 ≥ 0.40，實際 ${curry.tendencies!.three}`);
  assert.ok(klay.tendencies!.three >= 0.4, `Thompson 三分佔比應 ≥ 0.40，實際 ${klay.tendencies!.three}`);
  assert.ok(
    curry.tendencies!.three > byName.get('Walker Kessler')!.tendencies!.three * 8,
    'Curry 三分佔比應為 Kessler 的 8 倍以上',
  );
});

test('實測路徑關鍵球員：Doncic／SGA／Curry／Lopez 三分回到真實水準', () => {
  // Doncic：實測 3PA 10.8／FGA 22.8（佔比 0.474），舊推算 12.2 顆／場 → 新傾向約 0.48，
  // 模擬每場約 10–11 顆；usage 以真實 USG% 38.1 為主、縮估後約 37。
  const doncic = byName.get('Luka Doncic')!;
  assert.equal(doncic.tendencySource, 'measured');
  assert.ok(doncic.tendencies!.three >= 0.44 && doncic.tendencies!.three <= 0.51, `Doncic 三分佔比應在 0.44–0.51，實際 ${doncic.tendencies!.three}`);
  assert.ok(doncic.tendencies!.usage >= 35 && doncic.tendencies!.usage <= 38.1, `Doncic usage 應在 35–38.1，實際 ${doncic.tendencies!.usage}`);
  // SGA：實測 3PA 4.4／FGA 19.4（佔比 0.227），舊推算 11.6 顆／場 → 新傾向約 0.26
  const sga = byName.get('Shai Gilgeous-Alexander')!;
  assert.ok(sga.tendencies!.three >= 0.22 && sga.tendencies!.three <= 0.3, `SGA 三分佔比應在 0.22–0.30，實際 ${sga.tendencies!.three}`);
  // Curry：實測 11.3／18.6（佔比 0.608），usage 以 USG% 32.5 為主、縮估後約 30.8
  const curry = byName.get('Stephen Curry')!;
  assert.ok(curry.tendencies!.three >= 0.55 && curry.tendencies!.three <= 0.62, `Curry 三分佔比應在 0.55–0.62，實際 ${curry.tendencies!.three}`);
  assert.ok(curry.tendencies!.usage >= 28 && curry.tendencies!.usage <= 32.5, `Curry usage 應在 28–32.5，實際 ${curry.tendencies!.usage}`);
  // Lopez：實測 4.2／7.2（佔比 0.583），舊版 ppg 硬上限壓到 0.011 → 新傾向約 0.43（整季約 250 顆）
  const lopez = byName.get('Brook Lopez')!;
  assert.ok(lopez.tendencies!.three >= 0.35 && lopez.tendencies!.three <= 0.5, `Lopez 三分佔比應在 0.35–0.50，實際 ${lopez.tendencies!.three}`);
});

test('computeTendencies 實測路徑：大樣本取實測、小樣本縮估、useMeasured=false 走估算', () => {
  // 大樣本 PG：FGA 20×70 場 → w 0.875，實測三分佔比 0.5 為主 → 約 0.49；usage 向 USG% 33 縮估 → 約 32.5
  const starRatings = ratingsFromStats('PG', { gp: 70, mpg: 35, ppg: 30, rpg: 5, apg: 8, spg: 1.5, bpg: 0.4, fgPct: 0.48, threePct: 0.38, ftPct: 0.88 }, 26);
  const tBig = computeTendencies('PG', { gp: 70, mpg: 35, ppg: 30, rpg: 5, apg: 8, spg: 1.5, bpg: 0.4, fgPct: 0.48, threePct: 0.38, ftPct: 0.88 }, starRatings, { teamPpg: 112 }, { fga: 20, fg3a: 10, fta: 8, usgPct: 33, gp: 70 });
  assertTendencySums(tBig, '大樣本實測');
  assert.ok(tBig.three >= 0.46 && tBig.three <= 0.52, `大樣本三分佔比應約 0.49，實際 ${tBig.three}`);
  assert.ok(tBig.usage >= 31 && tBig.usage <= 34, `大樣本 usage 應約 32.5，實際 ${tBig.usage}`);
  // 小樣本 C（Kessler 案例）：FGA 7.4×5 場 → w 0.16，先驗主導 → 約 0.068
  const bigRatings = ratingsFromStats('C', { gp: 5, mpg: 30, ppg: 14.4, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.75, ftPct: 0.7 }, 24);
  const tSmall = computeTendencies('C', { gp: 5, mpg: 30, ppg: 14.4, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.75, ftPct: 0.7 }, bigRatings, { teamPpg: 112 }, { fga: 7.4, fg3a: 1.6, fta: 4, usgPct: 16.5, gp: 5 });
  assertTendencySums(tSmall, '小樣本實測');
  assert.ok(tSmall.three >= 0.05 && tSmall.three <= 0.09, `小樣本三分佔比應在 0.05–0.09，實際 ${tSmall.three}`);
  // 同一球員 useMeasured=false：走估算路徑。舊版長人 ppg 硬上限（ppg<15→0.01）已刪除
  // （2026-12-08 步驟 0）：無同類型數據時退回位置先驗 C 0.04 × skillAdj(75)＝1.0 → 0.04；
  // 有同類型數據時以同類型實測平均計（見下一個斷言與 peerThreeShare 測試）。
  const tEst = computeTendencies('C', { gp: 5, mpg: 30, ppg: 14.4, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.75, ftPct: 0.7 }, bigRatings, { teamPpg: 112 }, { fga: 7.4, fg3a: 1.6, fta: 4, usgPct: 16.5, gp: 5 }, false);
  assert.equal(tEst.three, 0.04, `估算路徑長人三分佔比應為位置先驗 0.04，實際 ${tEst.three}`);
  // 帶同類型平均（assemble.ts 兩遍計算時傳入）：三分佔比直接取同類型平均，usage 不動
  const tPeer = computeTendencies('C', { gp: 5, mpg: 30, ppg: 14.4, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.75, ftPct: 0.7 }, bigRatings, { teamPpg: 112 }, { fga: 7.4, fg3a: 1.6, fta: 4, usgPct: 16.5, gp: 5 }, false, null, 0.02);
  assert.equal(tPeer.three, 0.02, `帶同類型平均時三分佔比應為 0.02，實際 ${tPeer.three}`);
  assert.equal(tPeer.usage, tEst.usage, '同類型平均只動三分佔比，usage 應不動');
  assertTendencySums(tPeer, '估算路徑同類型平均');
});

test('生涯三分佔比取代小樣本（2026-12-08 修正第 5 步）：Kessler 案例、無數據轉生涯、門檻與 G League 排除', () => {
  // Kessler 案例：同一組數據，不帶生涯 → 0.068；帶生涯（1404 次、佔比 0.047）→ 0.046；usage 不動
  const bigRatings = ratingsFromStats('C', { gp: 5, mpg: 30, ppg: 14.4, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.75, ftPct: 0.7 }, 24);
  const season = { gp: 5, mpg: 30, ppg: 14.4, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.75, ftPct: 0.7 };
  const attempts = { fga: 7.4, fg3a: 1.6, fta: 4, usgPct: 16.5, gp: 5 };
  const tSeason = computeTendencies('C', season, bigRatings, { teamPpg: 112 }, attempts);
  assert.equal(tSeason.three, 0.068, `不帶生涯的小樣本三分佔比應為 0.068，實際 ${tSeason.three}`);
  const tCareer = computeTendencies('C', season, bigRatings, { teamPpg: 112 }, attempts, true, { careerFgaTot: 1404, careerThreeShare: 0.047 });
  assert.equal(tCareer.three, 0.046, `帶生涯的小樣本三分佔比應為 0.046，實際 ${tCareer.three}`);
  assert.equal(tCareer.usage, tSeason.usage, '生涯取代只動三分佔比，usage 應不動');
  assertTendencySums(tCareer, 'Kessler 生涯修正');
  // 大樣本不受生涯影響：Doncic 式大樣本（70 場）帶生涯也應與不帶完全相同
  const starStats = { gp: 70, mpg: 35, ppg: 30, rpg: 5, apg: 8, spg: 1.5, bpg: 0.4, fgPct: 0.48, threePct: 0.38, ftPct: 0.88 };
  const starRatings = ratingsFromStats('PG', starStats, 26);
  const starAttempts = { fga: 20, fg3a: 10, fta: 8, usgPct: 33, gp: 70 };
  const tBigNo = computeTendencies('PG', starStats, starRatings, { teamPpg: 112 }, starAttempts);
  const tBigCa = computeTendencies('PG', starStats, starRatings, { teamPpg: 112 }, starAttempts, true, { careerFgaTot: 8000, careerThreeShare: 0.4 });
  assert.deepEqual(tBigCa, tBigNo, '大樣本帶生涯數據應與不帶完全相同');
  // 無數據＋生涯 ≥150：enrichPlayer tendencySource 變 measured，三分以生涯為主、usage 為公式估算
  const e = enrichPlayer({ position: 'PG', age: 30, stats2025_26: null, career: { careerFgaTot: 5000, careerThreeShare: 0.4 } });
  assert.equal(e.tendencySource, 'measured', '無數據＋生涯 ≥150 應為 measured');
  assert.ok(e.tendencies.three >= 0.39 && e.tendencies.three <= 0.41, `無數據轉生涯三分佔比應約 0.40，實際 ${e.tendencies.three}`);
  // 無數據＋生涯 <150：維持估算，與不帶生涯相同
  const eSmall = enrichPlayer({ position: 'PG', age: 20, stats2025_26: null, career: { careerFgaTot: 100, careerThreeShare: 0.4 } });
  const eNone = enrichPlayer({ position: 'PG', age: 20, stats2025_26: null });
  assert.equal(eSmall.tendencySource, 'estimated', '無數據＋生涯 <150 應維持 estimated');
  assert.deepEqual(eSmall.tendencies, eNone.tendencies, '生涯 <150 不應改變傾向');
  // 生涯 0 出手（share null）：不套用
  const eNull = enrichPlayer({ position: 'PG', age: 20, stats2025_26: null, career: { careerFgaTot: 0, careerThreeShare: null } });
  assert.equal(eNull.tendencySource, 'estimated');
  assert.deepEqual(eNull.tendencies, eNone.tendencies, '生涯 share null 不應改變傾向');
  // G League（useMeasured=false）：即使有生涯數據也不套用
  const tGl = computeTendencies('C', season, bigRatings, { teamPpg: 112 }, attempts, false, { careerFgaTot: 1404, careerThreeShare: 0.047 });
  assert.deepEqual(tGl, computeTendencies('C', season, bigRatings, { teamPpg: 112 }, attempts, false), 'G League 不應採用生涯數據');
});

test('名單關鍵球員生涯修正前後對照：Tatum／Garland／Trae／JJJ／Harper Jr.／Nance Jr.／Bamba；樣本充足者零更動', () => {
  const expected: Array<[string, number]> = [
    ['Jayson Tatum', 0.404],
    ['Darius Garland', 0.408],
    ['Trae Young', 0.412],
    ['Jaren Jackson Jr.', 0.348],
    ['Ron Harper Jr.', 0.548],
    ['Larry Nance Jr.', 0.236],
    ['Mo Bamba', 0.366],
  ];
  for (const [name, three] of expected) {
    const p = byName.get(name)!;
    assert.equal(p.tendencies!.three, three, `${name} 三分佔比應為 ${three}，實際 ${p.tendencies!.three}`);
    assert.equal(p.tendencySource, 'measured', `${name} 應為 measured`);
  }
  // Harper Jr.／Nance Jr. 舊生涯值誤用父輩數據（0.1516／0.0047），已更正為本人（0.7024／0.2326）：
  // Harper Jr. 生涯佔比高故上升、Nance Jr. 下降，方向須與生涯值一致
  assert.ok(byName.get('Ron Harper Jr.')!.tendencies!.three > 0.531, 'Harper Jr. 三分佔比應高於舊值 0.531');
  assert.ok(byName.get('Larry Nance Jr.')!.tendencies!.three < 0.376, 'Nance Jr. 三分佔比應低於舊值 0.376');
  assert.ok(byName.get('Mo Bamba')!.tendencies!.three > 0.3, 'Bamba 實測 2 場 0 顆三分被生涯值拉回，佔比應 > 0.3');
  // 樣本充足者零更動（傾向＋usage＋fgaRate＋foulDraw 皆與上一輪相同）
  const unchanged: Array<[string, number, number, number, number]> = [
    ['Luka Doncic', 0.477, 37, 34.4, 1.67],
    ['Stephen Curry', 0.586, 30.8, 32.5, 1.03],
    ['Shai Gilgeous-Alexander', 0.263, 32.8, 31.6, 1.74],
    ['Brook Lopez', 0.434, 16.2, 17.9, 0.52],
    ['Jalen Duren', 0.006, 22.8, 22, 1.99],
  ];
  for (const [name, three, usage, fgaRate, foulDraw] of unchanged) {
    const p = byName.get(name)!;
    assert.equal(p.tendencies!.three, three, `${name} 三分佔比應維持 ${three}`);
    assert.equal(p.tendencies!.usage, usage, `${name} usage 應維持 ${usage}`);
    assert.equal(p.tendencies!.fgaRate, fgaRate, `${name} fgaRate 應維持 ${fgaRate}`);
    assert.equal(p.foulDraw, foulDraw, `${name} foulDraw 應維持 ${foulDraw}`);
  }
  // 無數據轉生涯者：Haliburton／Lillard／Irving 為 measured、有生涯註明、無 fgaRate（無該季 FGA／MP）
  for (const name of ['Tyrese Haliburton', 'Damian Lillard', 'Kyrie Irving']) {
    const p = byName.get(name)!;
    assert.equal(p.tendencySource, 'measured', `${name} 應轉為 measured`);
    assert.ok((p.dataNotes ?? '').includes('三分佔比以生涯數據（BRef，2026-12-08）計算'), `${name} dataNotes 應註明生涯數據`);
    assert.equal(p.tendencies!.fgaRate, undefined, `${name} 無該季數據，不應有 fgaRate`);
  }
});

test('peerThreeShare：同位置＋能力值帶寬平均、逐級放寬、只計實測者、無實測回傳 null', () => {
  // 2026-12-08 步驟 0：估算路徑 C 球員的三分佔比改以同類型實測球員平均推算。
  const mk = (position: 'C' | 'PF', threePoint: number, three: number, tendencySource: 'measured' | 'estimated') => ({
    position, ratings: { threePoint }, tendencies: { three }, tendencySource,
  });
  const pool = [
    mk('C', 50, 0.02, 'measured'),
    mk('C', 55, 0.04, 'measured'),
    mk('C', 58, 0.06, 'measured'),
    mk('C', 70, 0.30, 'measured'),
    mk('C', 52, 0.90, 'estimated'), // estimated 不進池（否則平均被拉爆）
    mk('PF', 50, 0.50, 'measured'), // 不同位置不進池
  ];
  // tp 55、±10 帶內 3 人（50／55／58）→ 平均 (0.02+0.04+0.06)/3 = 0.04
  assert.deepEqual(peerThreeShare(pool, 'C', 55), { share: 0.04, peers: 3, band: 10 });
  // tp 70、±10 帶內只有 1 人（70 自己）→ 放寬到 ±15（55／58／70）→ 平均 (0.04+0.06+0.30)/3 = 0.133
  assert.deepEqual(peerThreeShare(pool, 'C', 70), { share: 0.133, peers: 3, band: 15 });
  // tp 90：±10／±15／±20／±30 帶內至多 1 人（70）→ 放寬到全位置 4 人 → 平均 (0.02+0.04+0.06+0.30)/4 = 0.105
  assert.deepEqual(peerThreeShare(pool, 'C', 90), { share: 0.105, peers: 4, band: Number.POSITIVE_INFINITY });
  // 該位置只有 1 名實測者：帶寬放到底仍不足 3 人，用該位置全部實測者平均（1 人，band 記為 ∞）
  assert.deepEqual(peerThreeShare(pool, 'PF', 50), { share: 0.5, peers: 1, band: Number.POSITIVE_INFINITY });
  // 該位置完全無實測者 → null（呼叫端退回位置先驗）
  assert.equal(peerThreeShare(pool, 'SG', 50), null);
  // 空池 → null
  assert.equal(peerThreeShare([], 'C', 50), null);
  // tendencies 為 null 的實測者不進池
  const withNull = [...pool, { position: 'C' as const, ratings: { threePoint: 56 }, tendencies: null, tendencySource: 'measured' as const }];
  assert.deepEqual(peerThreeShare(withNull, 'C', 55), { share: 0.04, peers: 3, band: 10 });
});

test('名單估算路徑 C 球員：16 人三分佔比為同類型實測平均；ppg 硬上限鍵已刪除', () => {
  // 2026-12-08 步驟 0：assemble.ts 兩遍計算，第二遍以 peerThreeShare 重算估算路徑 C 球員。
  const estC = players.filter((p) => p.position === 'C' && p.tendencySource === 'estimated');
  assert.equal(estC.length, 16, `估算路徑 C 球員應為 16 人，實際 ${estC.length}`);
  // 同類型平均值：tp 50／51 者 ±10 帶內 60／61 人平均 0.142；Skal（tp 63）±10 帶內 31 人平均 0.234；
  // Castleton（tp 66）±10 帶內 21 人平均 0.269。舊版硬上限值 0.01 已不存在。
  const expected: Record<string, number> = {
    'Henri Veesaar': 0.142, 'Rafael Castro': 0.142, 'Khalifa Diop': 0.142, 'Aday Mara': 0.142,
    'Thomas Sorber': 0.142, 'Tarris Reed Jr.': 0.142, 'Kylor Kelley': 0.142, 'Graham Ike': 0.142,
    'Tacko Fall': 0.142, 'Ugonna Onyenso': 0.142, 'Felix Okpara': 0.142, 'Ernest Udeh Jr.': 0.142,
    'Nate Bittle': 0.142, 'Jonas Aidoo': 0.142,
    'Skal Labissiere': 0.234, 'Colin Castleton': 0.269,
  };
  for (const p of estC) {
    assert.equal(p.tendencies!.three, expected[p.name], `${p.name} 三分佔比應為同類型平均 ${expected[p.name]}，實際 ${p.tendencies!.three}`);
    assert.ok((p.dataNotes ?? '').includes('同類型實測中鋒平均推算'), `${p.name} dataNotes 應註明同類型平均推算`);
    assert.ok(p.tendencies!.three > 0.01, `${p.name} 三分佔比不應再是舊硬上限 0.01`);
  }
  // 獨立驗算：從名單實測 C 球員重算 ±10 帶內平均，應與名單值一致（防 assemble 與 helper 公式分叉）
  const measuredC = players.filter((p) => p.position === 'C' && p.tendencySource === 'measured');
  for (const p of estC) {
    const inBand = measuredC.filter((q) => Math.abs(q.ratings.threePoint - p.ratings.threePoint) <= 10);
    assert.ok(inBand.length >= 3, `${p.name} ±10 帶內實測者應 ≥3 人，實際 ${inBand.length}`);
    const mean = Math.round((inBand.reduce((s, q) => s + q.tendencies!.three, 0) / inBand.length) * 1000) / 1000;
    assert.equal(p.tendencies!.three, mean, `${p.name} 三分佔比應等於帶內實測平均 ${mean}`);
  }
  // BALANCE.tendencies 不再有硬上限與舊公式鍵
  const t = BALANCE.tendencies as unknown as Record<string, unknown>;
  for (const k of ['threeBase', 'threePerRating', 'threeRatingFloor', 'bigThreeCapLowPpg', 'bigThreeCapLow', 'bigThreeCapMidPpg', 'bigThreeCapMid', 'bigThreeCapHigh']) {
    assert.equal(t[k], undefined, `BALANCE.tendencies 不應再有 ${k}`);
  }
});

test('高得分長人放寬：Towns／Jokic 三分佔比約 0.15–0.30', () => {
  // Towns 類型：ppg 高（20.1）且 threePoint 能力值高（62），才放寬到約 0.25–0.30
  // （正規化後略低，落在 0.15–0.30 即合理）。
  for (const name of ['Karl-Anthony Towns', 'Nikola Jokic']) {
    const p = byName.get(name)!;
    assert.ok(
      p.tendencies!.three >= 0.15 && p.tendencies!.three <= 0.3,
      `${name} 三分佔比應在 0.15–0.30，實際 ${p.tendencies!.three}`,
    );
  }
});

test('computeTendencies：估算路徑長人三分改以同類型平均（ppg 硬上限已刪除）；usage 公式正確', () => {
  // 2026-12-08 步驟 0：舊版 ppg 硬上限（ppg<15→0.01、15–18→0.10、≥18→0.30）已刪除，
  // 連同 threeBase／threePerRating／threeRatingFloor／bigThreeCap* 六鍵移出 BALANCE.tendencies。
  // 無同類型數據時退回位置先驗（C 0.04 × 能力微調）；有同類型數據時直接取同類型平均。
  // 合成案例 A：低得分長人、三分命中率 48%（任務背景的 Kessler 案例）→
  // 無同類型數據時為位置先驗 0.04（threePoint 99 以 75 計，skillAdj＝1.0），
  // 不再是舊版硬上限的 0.01；「壓住」改由同類型平均負責（見 assemble 兩遍計算與下一測試）。
  const lowScoringBig = ratingsFromStats('C', { gp: 70, mpg: 30, ppg: 10, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.48, ftPct: 0.7 }, 27);
  assert.ok(lowScoringBig.threePoint >= 80, `合成低得分長人 threePoint 應很高（命中率驅動），實際 ${lowScoringBig.threePoint}`);
  const tA = computeTendencies('C', { gp: 70, mpg: 30, ppg: 10, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.48, ftPct: 0.7 }, lowScoringBig, { teamPpg: 112 });
  assertTendencySums(tA, '合成低得分長人');
  assert.equal(tA.three, 0.04, `低得分長人無同類型數據時三分佔比應為位置先驗 0.04，實際 ${tA.three}`);
  const tAPeer = computeTendencies('C', { gp: 70, mpg: 30, ppg: 10, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.48, ftPct: 0.7 }, lowScoringBig, { teamPpg: 112 }, null, true, null, 0.02);
  assert.equal(tAPeer.three, 0.02, `低得分長人帶同類型平均 0.02 時三分佔比應為 0.02，實際 ${tAPeer.three}`);
  // 合成案例 B：高得分長人、ppg 22、三分命中率 38% → 無同類型數據時為位置先驗
  // 0.04 × skillAdj(64.5) ≈ 0.035（先驗本身低估空間型長人，這正是 assemble 一定要傳同類型平均的原因）；
  // 帶同類型平均 0.28（Towns／Jokic／Lopez 類型）時三分佔比直接取 0.28。
  const stretchBig = ratingsFromStats('C', { gp: 70, mpg: 32, ppg: 22, rpg: 11, apg: 3, spg: 0.9, bpg: 0.6, fgPct: 0.5, threePct: 0.38, ftPct: 0.85 }, 28);
  const tB = computeTendencies('C', { gp: 70, mpg: 32, ppg: 22, rpg: 11, apg: 3, spg: 0.9, bpg: 0.6, fgPct: 0.5, threePct: 0.38, ftPct: 0.85 }, stretchBig, { teamPpg: 112 });
  assertTendencySums(tB, '合成高得分長人');
  assert.equal(tB.three, 0.035, `高得分長人無同類型數據時三分佔比應為先驗 0.035，實際 ${tB.three}`);
  const tBPeer = computeTendencies('C', { gp: 70, mpg: 32, ppg: 22, rpg: 11, apg: 3, spg: 0.9, bpg: 0.6, fgPct: 0.5, threePct: 0.38, ftPct: 0.85 }, stretchBig, { teamPpg: 112 }, null, true, null, 0.28);
  assert.equal(tBPeer.three, 0.28, `高得分長人帶同類型平均 0.28 時三分佔比應為 0.28，實際 ${tBPeer.three}`);
  // usage 公式：usage = 6 + 85 × (ppg / teamPpg)；30 分得分手約 29
  const starRatings = ratingsFromStats('PG', { gp: 70, mpg: 35, ppg: 30, rpg: 5, apg: 8, spg: 1.5, bpg: 0.4, fgPct: 0.48, threePct: 0.38, ftPct: 0.88 }, 26);
  const tStar = computeTendencies('PG', { gp: 70, mpg: 35, ppg: 30, rpg: 5, apg: 8, spg: 1.5, bpg: 0.4, fgPct: 0.48, threePct: 0.38, ftPct: 0.88 }, starRatings, { teamPpg: 112 });
  assert.ok(Math.abs(tStar.usage - 28.8) < 0.5, `30 分得分手 usage 應約 28.8，實際 ${tStar.usage}`);
  // usage 隨 teamPpg 改變：同隊得分越高，個人 usage 越低（分母效應）
  const tStarHigh = computeTendencies('PG', { gp: 70, mpg: 35, ppg: 30, rpg: 5, apg: 8, spg: 1.5, bpg: 0.4, fgPct: 0.48, threePct: 0.38, ftPct: 0.88 }, starRatings, { teamPpg: 140 });
  assert.ok(tStarHigh.usage < tStar.usage, 'teamPpg 越高 usage 應越低');
});

test('無數據球員有推估值：59 名補入球員與無出賽數據者皆有傾向、usage 在合理範圍', () => {
  const noStats = players.filter((p) => !p.stats2025_26 || (p.stats2025_26.ppg ?? 0) === 0);
  assert.ok(noStats.length > 0, '應有無出賽數據的球員');
  for (const p of noStats) {
    assert.ok(p.tendencies, `${p.name}（無數據）應有推估傾向`);
    assertTendencySums(p.tendencies!, `${p.name}（無數據）`);
  }
  // 純函式：完全無 stats 也能算（位置＋能力值推估）
  const priorRatings = ratingsFromStats('SG', {}, 22);
  const t = computeTendencies('SG', {}, priorRatings);
  assertTendencySums(t, '無數據 SG');
  assert.ok(t.usage >= 8 && t.usage <= 28, `無數據球員 usage 應 ≤ 28，實際 ${t.usage}`);
});

test('舊資料相容：enrichPlayer 幫無 tendencies 的舊資料補算；模擬端無 tendencies 也能跑', () => {
  // enrichPlayer：舊匯入格式（無 tendencies 欄位）應直接補算出傾向
  const e = enrichPlayer({ position: 'C', age: 25, stats2025_26: { gp: 70, mpg: 30, ppg: 20, rpg: 10, apg: 3, spg: 0.8, bpg: 2, fgPct: 0.55, threePct: 0.3, ftPct: 0.7 }, ratings: { threePoint: 88 } });
  assert.ok(e.tendencies, 'enrichPlayer 應補算 tendencies');
  assert.equal(e.tendencySource, 'estimated');
  assertTendencySums(e.tendencies, 'enrichPlayer 補算');
  // 模擬端：整隊球員都拔掉 tendencies（模擬舊存檔），比賽仍能跑完、box score 加總正確
  const teamOf = new Map<string, Player[]>();
  for (const p of players) {
    if (!p.teamId) continue;
    if (!teamOf.has(p.teamId)) teamOf.set(p.teamId, []);
    teamOf.get(p.teamId)!.push({ ...p, tendencies: undefined, tendencySource: undefined });
  }
  const mkRotation = (teamPlayers: Player[]): RotationPlan => {
    const sorted = [...teamPlayers].sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
    const starters = sorted.slice(0, 5).map((p) => p.id);
    const benchOrder = sorted.slice(5, 10).map((p) => p.id);
    const targetMinutes: Record<string, number> = {};
    for (const id of starters) targetMinutes[id] = 32;
    for (const id of benchOrder) targetMinutes[id] = 16;
    return { starters, benchOrder, targetMinutes };
  };
  const input: SimGameInput = {
    gameId: 'TEST-TENDENCY-COMPAT', date: '2026-10-21', season: 2026,
    home: { teamId: 'LAL', players: teamOf.get('LAL')!, rotation: mkRotation(teamOf.get('LAL')!), isBackToBack: false },
    away: { teamId: 'BOS', players: teamOf.get('BOS')!, rotation: mkRotation(teamOf.get('BOS')!), isBackToBack: false },
  };
  const { game } = simulateGame(input, createRng(42));
  assert.equal(game.status, 'final');
  // 上場時間加總 = 240＋25×延長賽節數（2026-12-08：平衡調整後此場改判打進延長賽，
  // 舊版寫死 240 是錯的；sim.test.ts 的 assertBoxScoreSums 早就是此寫法）
  const otCount = Math.max(0, (game.quarterScores?.home.length ?? 4) - 4);
  const expectedMinutes = 240 + 25 * otCount;
  for (const side of ['home', 'away'] as const) {
    const teamId = side === 'home' ? 'LAL' : 'BOS';
    const rows = game.boxScore.filter((r) => teamOf.get(teamId)!.some((p) => p.id === r.playerId));
    const score = side === 'home' ? game.homeScore! : game.awayScore!;
    assert.equal(rows.reduce((s, r) => s + r.points, 0), score, `${teamId} 得分加總應等於球隊得分`);
    assert.equal(rows.reduce((s, r) => s + r.minutes, 0), expectedMinutes, `${teamId} 時間加總應為 ${expectedMinutes}（${otCount} 節延長賽）`);
  }
});
