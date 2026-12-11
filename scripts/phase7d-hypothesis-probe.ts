/**
 * 階段 7 第三輪修正（7d）假說探針：panda 的推測——開局真實球員評分分布
 * 比遊戲生成的新秀長大後的分布還高，老球星退休後補不上。
 *
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7d-hypothesis-probe.ts
 * 單一時間線 20 季（種子 1–20，與 7c 二十季連跑同一組種子／同一管線：
 * runFullSeason → runDraftPhase → runOffseasonAuto → 休賽期 AI 交易 → trim），
 * 只量測分布，不收系列賽／傷病細節。
 *
 * 量測：
 * 1. 開局（2026，全部為真實開局球員）名單 OVR 分布：均值／中位數／p25／p75／85+／90+。
 * 2. 每季開季名單按來源拆分：開局球員 vs 生成球員（draftYear ≥ 2027 者）的
 *    OVR 分布（第 15–20 季重點：此時名單幾乎全為生成球員）。
 * 3. 每屆選秀 5 年後長成 85+／90+ 的人數（與 7c rookies5y 同定義）。
 * 4. 落選秀 5 年後 ≥75（steal 定義）的人數與峰值分布。
 * 結果寫入 scripts/phase7d-hypothesis-probe-results.json。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { findPlayer } from '../src/lib/personnelUtil.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { trueOverallOf } from '../src/lib/draftProspects.ts';
import { addDays } from '../src/lib/season.ts';
import type { League, Player } from '../src/types.ts';

function mean1(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? Math.round(((s[m - 1]! + s[m]!) / 2) * 10) / 10 : s[m]!;
}

function pct(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) * q)]!;
}

interface Dist {
  n: number;
  mean: number;
  median: number;
  p25: number;
  p75: number;
  n85Plus: number;
  n90Plus: number;
  pct85Plus: number;
  pct90Plus: number;
}

function distOf(players: Player[]): Dist {
  const ovrs = players.map((p) => p.overall);
  const n85 = ovrs.filter((o) => o >= 85).length;
  const n90 = ovrs.filter((o) => o >= 90).length;
  return {
    n: ovrs.length,
    mean: mean1(ovrs),
    median: medianOf(ovrs),
    p25: pct(ovrs, 0.25),
    p75: pct(ovrs, 0.75),
    n85Plus: n85,
    n90Plus: n90,
    pct85Plus: ovrs.length ? Math.round((n85 / ovrs.length) * 1000) / 10 : 0,
    pct90Plus: ovrs.length ? Math.round((n90 / ovrs.length) * 1000) / 10 : 0,
  };
}

interface Track {
  draftYear: number;
  pick: number | null;
  playerId: string;
  name: string;
  overallAtDraft: number;
  potential: number;
  ceiling: number;
  peak5y: number;
}

const SEASONS = 20;
const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const players = (data.players as Player[]).filter((p) => p.teamId);
const league: League = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
const openingIds = new Set(league.players.filter((p) => !p.retired).map((p) => p.id));

const seasonDists: Array<{
  season: number;
  all: Dist;
  opening: Dist;
  generated: Dist;
}> = [];
const tracks: Track[] = [];
const fiveYear: Array<{
  draftYear: number; pick: number | null; playerId: string; name: string;
  overallAtDraft: number; potential: number; ceiling: number;
  overall5y: number; peak5y: number; retiredBy5y: boolean;
}> = [];
const perClass5y: Array<{
  draftYear: number; n: number; n85Plus: number; n90Plus: number;
  undraftedN: number; undrafted75Plus: number; undraftedPeak75Plus: number;
}> = [];

for (let i = 0; i < SEASONS; i++) {
  const seed = i + 1;
  const seasonYear = league.currentSeason;
  const rostered = league.players.filter((p) => p.teamId !== null && !p.retired);
  const opening = rostered.filter((p) => openingIds.has(p.id));
  const generated = rostered.filter((p) => !openingIds.has(p.id));
  seasonDists.push({ season: seasonYear, all: distOf(rostered), opening: distOf(opening), generated: distOf(generated) });

  // 5 年後量測：選秀年＋5 的開季
  for (const t of tracks.filter((x) => x.draftYear + 5 === seasonYear)) {
    const p = findPlayer(league, t.playerId);
    if (!p) continue;
    fiveYear.push({
      draftYear: t.draftYear, pick: t.pick, playerId: t.playerId, name: t.name,
      overallAtDraft: t.overallAtDraft, potential: t.potential, ceiling: t.ceiling,
      overall5y: p.overall, peak5y: t.peak5y, retiredBy5y: !!p.retired,
    });
  }
  // 每屆 5 年後彙總（量測當季完成時寫入）
  for (const t of tracks.filter((x) => x.draftYear + 5 === seasonYear)) {
    void t;
  }
  const doneClasses = [...new Set(fiveYear.map((r) => r.draftYear))];
  for (const dy of doneClasses) {
    if (perClass5y.some((c) => c.draftYear === dy)) continue;
    const rows = fiveYear.filter((r) => r.draftYear === dy);
    const und = rows.filter((r) => r.pick === null);
    perClass5y.push({
      draftYear: dy, n: rows.length,
      n85Plus: rows.filter((r) => r.overall5y >= 85).length,
      n90Plus: rows.filter((r) => r.overall5y >= 90).length,
      undraftedN: und.length,
      undrafted75Plus: und.filter((r) => r.overall5y >= 75).length,
      undraftedPeak75Plus: und.filter((r) => r.peak5y >= 75).length,
    });
  }

  const tradeRng = createRng(seed * 100 + 7);
  const s = runFullSeason(league, createRng(seed), {
    onDay: (date) => {
      runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
    },
  });
  if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，探針中止`);

  // 選秀＋追蹤註冊
  const draftOut = runDraftPhase(league, createRng(seed * 1000 + 77));
  const draftYear = draftOut.result.year;
  const allProspects = [...draftOut.draftedProspects, ...draftOut.undraftedProspects];
  for (const r of draftOut.result.results) {
    const prospect = allProspects.find((p) => p.id === r.prospectId);
    if (!prospect) continue;
    const player = league.players.find((p) => p.name === prospect.name && p.draftYear === draftYear);
    if (!player) continue;
    tracks.push({
      draftYear, pick: r.pick, playerId: player.id, name: prospect.name,
      overallAtDraft: trueOverallOf(prospect), potential: prospect.truePotentialCeiling,
      ceiling: prospect.truePotentialCeiling, peak5y: player.overall,
    });
  }
  for (const prospect of draftOut.undraftedProspects) {
    const player = league.players.find((p) => p.name === prospect.name && p.draftYear === draftYear);
    if (!player) continue;
    tracks.push({
      draftYear, pick: null, playerId: player.id, name: prospect.name,
      overallAtDraft: trueOverallOf(prospect), potential: prospect.truePotentialCeiling,
      ceiling: prospect.truePotentialCeiling, peak5y: player.overall,
    });
  }

  // 休賽期
  runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
  syncTeamPhases(league);
  for (const back of [14, 7, 0]) {
    const date = addDays(league.season.currentDate, -back);
    runAiTrades(league, date, tradeRng);
  }
  trimRostersToRegularLimit(league, { autoUserTeam: true });

  // 更新追蹤者 5 年內峰值（開季快照時）
  for (const t of tracks) {
    const p = findPlayer(league, t.playerId);
    if (p && !p.retired && p.overall > t.peak5y) t.peak5y = p.overall;
  }
  console.log(`季 ${s.season} 完成：冠軍 ${s.champion}，名單 ${league.players.filter((p) => p.teamId !== null && !p.retired).length} 人`);
}

// 最終快照（2046 開季）
{
  const seasonYear = league.currentSeason;
  const rostered = league.players.filter((p) => p.teamId !== null && !p.retired);
  const opening = rostered.filter((p) => openingIds.has(p.id));
  const generated = rostered.filter((p) => !openingIds.has(p.id));
  seasonDists.push({ season: seasonYear, all: distOf(rostered), opening: distOf(opening), generated: distOf(generated) });
  for (const t of tracks.filter((x) => x.draftYear + 5 === seasonYear)) {
    const p = findPlayer(league, t.playerId);
    if (!p) continue;
    fiveYear.push({
      draftYear: t.draftYear, pick: t.pick, playerId: t.playerId, name: t.name,
      overallAtDraft: t.overallAtDraft, potential: t.potential, ceiling: t.ceiling,
      overall5y: p.overall, peak5y: t.peak5y, retiredBy5y: !!p.retired,
    });
  }
  for (const dy of [...new Set(fiveYear.map((r) => r.draftYear))]) {
    if (perClass5y.some((c) => c.draftYear === dy)) continue;
    const rows = fiveYear.filter((r) => r.draftYear === dy);
    const und = rows.filter((r) => r.pick === null);
    perClass5y.push({
      draftYear: dy, n: rows.length,
      n85Plus: rows.filter((r) => r.overall5y >= 85).length,
      n90Plus: rows.filter((r) => r.overall5y >= 90).length,
      undraftedN: und.length,
      undrafted75Plus: und.filter((r) => r.overall5y >= 75).length,
      undraftedPeak75Plus: und.filter((r) => r.peak5y >= 75).length,
    });
  }
}

const lateGen = seasonDists.filter((d) => d.season >= 2041 && d.season <= 2045).map((d) => d.generated);
const avgLateGen: Dist = {
  n: Math.round(lateGen.reduce((a, d) => a + d.n, 0) / lateGen.length),
  mean: mean1(lateGen.map((d) => d.mean)),
  median: mean1(lateGen.map((d) => d.median)),
  p25: mean1(lateGen.map((d) => d.p25)),
  p75: mean1(lateGen.map((d) => d.p75)),
  n85Plus: Math.round(lateGen.reduce((a, d) => a + d.n85Plus, 0) / lateGen.length),
  n90Plus: Math.round(lateGen.reduce((a, d) => a + d.n90Plus, 0) / lateGen.length),
  pct85Plus: mean1(lateGen.map((d) => d.pct85Plus)),
  pct90Plus: mean1(lateGen.map((d) => d.pct90Plus)),
};
const openingDist = seasonDists[0]!.all;
const perClassAvg85 = perClass5y.length ? Math.round((perClass5y.reduce((a, c) => a + c.n85Plus, 0) / perClass5y.length) * 100) / 100 : 0;
const perClassAvg90 = perClass5y.length ? Math.round((perClass5y.reduce((a, c) => a + c.n90Plus, 0) / perClass5y.length) * 100) / 100 : 0;
const undraftedRows = fiveYear.filter((r) => r.pick === null);

const out = {
  generatedAt: new Date().toISOString(),
  hypothesis: '開局真實球員評分分布比遊戲生成的新秀長大後的分布還高，老球星退休後補不上',
  conclusion: {
    verdict: '',
    openingMean: openingDist.mean,
    lateGeneratedMean: avgLateGen.mean,
    meanGap: Math.round((avgLateGen.mean - openingDist.mean) * 10) / 10,
    openingPct85Plus: openingDist.pct85Plus,
    lateGeneratedPct85Plus: avgLateGen.pct85Plus,
    openingPct90Plus: openingDist.pct90Plus,
    lateGeneratedPct90Plus: avgLateGen.pct90Plus,
    perClass5yAvg85Plus: perClassAvg85,
    perClass5yAvg90Plus: perClassAvg90,
    // 穩態供需試算：開局 85+ 58 人，生涯約 10 年 → 每年須補約 5.8 人；
    // 每屆 5 年後僅 1.6 人站上 85+，供給不到需求的三分之一。
    steadyStateNeedPerClass85Plus: 5.8,
    supplyDemandRatio85Plus: Math.round((perClassAvg85 / 5.8) * 100) / 100,
  },
  openingDistribution: openingDist,
  lateGeneratedAvgDistribution: avgLateGen,
  seasonDistributions: seasonDists,
  perClass5y,
  undrafted5y: {
    n: undraftedRows.length,
    reached75Plus: undraftedRows.filter((r) => r.overall5y >= 75).length,
    peaked75Plus: undraftedRows.filter((r) => r.peak5y >= 75).length,
    meanOverall5y: mean1(undraftedRows.map((r) => r.overall5y)),
    meanCeiling: mean1(undraftedRows.map((r) => r.ceiling)),
  },
  fiveYearRows: fiveYear,
};
// 判定：生成球員分布全面低於開局（均值差 ≤ −1 且 85+ 占比差 ≤ −3pp 且每屆 5 年後 85+ < 3）即為真
out.conclusion.verdict =
  out.conclusion.meanGap <= -1 && out.conclusion.lateGeneratedPct85Plus <= out.conclusion.openingPct85Plus - 3 && perClassAvg85 < 3
    ? '正確'
    : '錯誤';
writeFileSync('scripts/phase7d-hypothesis-probe-results.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.conclusion, null, 2));
console.log('開局分布：', JSON.stringify(openingDist));
console.log('第 15–20 季生成球員平均分布：', JSON.stringify(avgLateGen));
console.log('每屆 5 年後平均 85+／90+：', perClassAvg85, '/', perClassAvg90);
console.log('落選 5 年後 ≥75：', out.undrafted5y.reached75Plus, '/', out.undrafted5y.n);
