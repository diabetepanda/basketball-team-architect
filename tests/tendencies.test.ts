/** 階段 2 修正測試：出手傾向（usage＋五種出手比例）與舊資料相容。
 * 跑法：node --test tests/tendencies.test.ts
 * 背景：舊版 sim.ts 直接拿 threePct 換算的 threePoint 能力值當出手權重，
 * Kessler（三分命中率 75%，5 場小樣本）整季投 420 顆三分；新版以傾向為主抽，
 * 命中率絕不能當出手量（見 src/lib/ratings.ts computeTendencies）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { computeTendencies, enrichPlayer, ratingsFromStats } from '../src/lib/ratings.ts';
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
  assert.ok(t.usage >= 8 && t.usage <= 35, `${who} usage 應在 8–35，實際 ${t.usage}`);
}

test('名單傾向：585 人皆有 tendencies、五項加總為 1、usage 在 8–35、全部標 estimated', () => {
  assert.equal(players.length, 585);
  for (const p of players) {
    assert.ok(p.tendencies, `${p.name} 應有 tendencies`);
    assertTendencySums(p.tendencies!, p.name);
    assert.equal(p.tendencySource, 'estimated', `${p.name} tendencySource 應為 estimated`);
    assert.ok((p.dataNotes ?? '').includes('出手傾向'), `${p.name} dataNotes 應註明傾向推算方式`);
  }
});

test('長人三分硬上限：Kessler／Gobert／Allen 三分佔比 ≤ 0.03，不管 threePct 多高', () => {
  // Kessler：ppg 14.4、threePct 0.75（5 場小樣本）、threePoint 能力值 99——
  // 命中率是準不準，不是投多少；低得分長人三分佔比必須接近零。
  const kessler = byName.get('Walker Kessler')!;
  assert.equal(kessler.stats2025_26?.ppg, 14.4);
  assert.ok((kessler.stats2025_26?.threePct ?? 0) > 0.4, 'Kessler 三分命中率應很高（小樣本）');
  assert.equal(kessler.ratings.threePoint, 99);
  assert.ok(kessler.tendencies!.three <= 0.03, `Kessler 三分佔比應 ≤ 0.03，實際 ${kessler.tendencies!.three}`);
  const gobert = byName.get('Rudy Gobert')!;
  assert.ok(gobert.tendencies!.three <= 0.03, `Gobert 三分佔比應 ≤ 0.03，實際 ${gobert.tendencies!.three}`);
  const allen = byName.get('Jarrett Allen')!;
  assert.ok(allen.tendencies!.three <= 0.03, `Allen 三分佔比應 ≤ 0.03，實際 ${allen.tendencies!.three}`);
});

test('射手三分佔比明顯高：Curry／Thompson ≥ 0.40，遠高於長人', () => {
  const curry = byName.get('Stephen Curry')!;
  const klay = byName.get('Klay Thompson')!;
  assert.ok(curry.tendencies!.three >= 0.4, `Curry 三分佔比應 ≥ 0.40，實際 ${curry.tendencies!.three}`);
  assert.ok(klay.tendencies!.three >= 0.4, `Thompson 三分佔比應 ≥ 0.40，實際 ${klay.tendencies!.three}`);
  assert.ok(
    curry.tendencies!.three > byName.get('Walker Kessler')!.tendencies!.three * 10,
    'Curry 三分佔比應為 Kessler 的 10 倍以上',
  );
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

test('computeTendencies：低得分長人高命中率仍被壓住；高得分長人才放寬；usage 公式正確', () => {
  // 合成案例 A：低得分長人、三分命中率 48%（任務背景的 Kessler 案例）→ 三分仍 ≤ 0.03
  const lowScoringBig = ratingsFromStats('C', { gp: 70, mpg: 30, ppg: 10, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.48, ftPct: 0.7 }, 27);
  assert.ok(lowScoringBig.threePoint >= 80, `合成低得分長人 threePoint 應很高（命中率驅動），實際 ${lowScoringBig.threePoint}`);
  const tA = computeTendencies('C', { gp: 70, mpg: 30, ppg: 10, rpg: 10, apg: 2, spg: 0.8, bpg: 2, fgPct: 0.65, threePct: 0.48, ftPct: 0.7 }, lowScoringBig, { teamPpg: 112 });
  assertTendencySums(tA, '合成低得分長人');
  assert.ok(tA.three <= 0.03, `低得分長人三分佔比應 ≤ 0.03，實際 ${tA.three}`);
  // 合成案例 B：高得分長人、ppg 22、三分命中率 38% → 三分放寬到 0.15–0.30
  const stretchBig = ratingsFromStats('C', { gp: 70, mpg: 32, ppg: 22, rpg: 11, apg: 3, spg: 0.9, bpg: 0.6, fgPct: 0.5, threePct: 0.38, ftPct: 0.85 }, 28);
  const tB = computeTendencies('C', { gp: 70, mpg: 32, ppg: 22, rpg: 11, apg: 3, spg: 0.9, bpg: 0.6, fgPct: 0.5, threePct: 0.38, ftPct: 0.85 }, stretchBig, { teamPpg: 112 });
  assertTendencySums(tB, '合成高得分長人');
  assert.ok(tB.three >= 0.15 && tB.three <= 0.3, `高得分長人三分佔比應在 0.15–0.30，實際 ${tB.three}`);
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
