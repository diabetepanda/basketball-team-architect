/**
 * 階段 7 驗收探針（輕量版，不經賽季模擬）：
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7-growth-probe-lite.ts [種子]
 * 預設種子 1。
 * 用途：當賽季模擬路徑被其他工作員的進行中改動打斷時（例：2026-12-09
 * rotation.ts 受傷篩選 `p.injury === null` 誤殺全部 undefined 球員，導致
 * defaultRotation 回空、sim.ts 拋錯），仍可獨立驗證成長／退休模組本身：
 * 每季直接跑 autoSetTraining → applyOffseasonGrowth → processRetirements，
 * 再手動年齡 +1、補 60 名新秀（generateDraftClass → prospectToPlayer，
 * 輪流分進 30 隊，僅進 league.players、不跑簽約／薪資流程）。
 * 印出與完整探針相同的驗收數字：各年齡層平均 Overall 變化、前 10 名變化、
 * 退休人數、聯盟 Overall 均值／前 10 名球員、存檔大小。
 * 結果寫入 scripts/phase7-growth-probe-lite-results.json。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import { autoSetTraining } from '../src/lib/training.ts';
import { applyOffseasonGrowth } from '../src/lib/growth.ts';
import { processRetirements } from '../src/lib/retirement.ts';
import { generateDraftClass, prospectToPlayer } from '../src/lib/draftProspects.ts';
import type { League, Player } from '../src/types.ts';

function mean1(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

const AGE_BANDS = [
  { label: '19-24', test: (age: number) => age >= 19 && age <= 24 },
  { label: '25-29', test: (age: number) => age >= 25 && age <= 29 },
  { label: '30-34', test: (age: number) => age >= 30 && age <= 34 },
  { label: '35+', test: (age: number) => age >= 35 },
] as const;

interface SeasonProbe {
  season: number;
  ageBandAvgDelta: Record<string, { n: number; avgDelta: number }>;
  topGainers: Array<{ playerId: string; name: string; age: number; overallDelta: number; reason: string }>;
  topDecliners: Array<{ playerId: string; name: string; age: number; overallDelta: number; reason: string }>;
  retirements: Array<{ playerId: string; name: string; age: number; overall: number }>;
  leagueOverallMean: number;
  leagueOverallMedian: number;
  /** 初始世代均值（只計探針開局 528 人，排除每年 60 名低分新秀的組成效應——
   * 這才是通膨／通縮檢驗；全聯盟均值會因新秀流入而自然下滑）。 */
  cohortOverallMean: number;
  top10Overall: Array<{ playerId: string; name: string; age: number; overall: number }>;
  saveSizeBytes: number;
}

function main(): void {
  const seed = Number(process.argv[2] ?? 1);
  const t0 = performance.now();
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${seed}（輕量探針：不跑賽季模擬）`);
  const league: League = buildLeagueFromRoster(structuredClone(players), { seed, deadMoney: data.deadMoney });
  const teamIds = league.teams.map((t) => t.id);
  const initialIds = new Set(league.players.map((p) => p.id));
  const rows: SeasonProbe[] = [];

  for (let s = 0; s < 3; s++) {
    const seasonYear = league.currentSeason;
    const rng = createRng(seed * 1000 + 77 + s);
    const before = new Map(league.players.map((p) => [p.id, { age: p.age, overall: p.overall, name: p.nameZh ?? p.name }]));
    const retiredBefore = new Set(league.players.filter((p) => p.retired).map((p) => p.id));
    autoSetTraining(league, rng, { onlyAiTeams: true });
    const report = applyOffseasonGrowth(league, rng);
    const retireOut = processRetirements(league, rng);
    const entries = report.entries;
    const ageBandAvgDelta: SeasonProbe['ageBandAvgDelta'] = {};
    for (const band of AGE_BANDS) {
      const deltas = entries
        .filter((e) => { const b = before.get(e.playerId); return b !== undefined && band.test(b.age); })
        .map((e) => e.overallDelta);
      ageBandAvgDelta[band.label] = { n: deltas.length, avgDelta: mean1(deltas) };
    }
    const sorted = [...entries].sort((a, b) => b.overallDelta - a.overallDelta);
    const toRow = (e: (typeof entries)[number]) => {
      const b = before.get(e.playerId);
      return { playerId: e.playerId, name: b?.name ?? e.playerId, age: b?.age ?? 0, overallDelta: e.overallDelta, reason: e.reason };
    };
    const retirements = league.players
      .filter((p) => p.retired && !retiredBefore.has(p.id))
      .map((p) => ({ playerId: p.id, name: p.nameZh ?? p.name, age: p.age, overall: p.overall }));
    const overalls = league.players.filter((p) => !p.retired && p.teamId).map((p) => p.overall).sort((a, b) => a - b);
    const cohortOveralls = league.players.filter((p) => !p.retired && p.teamId && initialIds.has(p.id)).map((p) => p.overall);
    const top10Overall = [...league.players]
      .filter((p) => !p.retired && p.teamId)
      .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1))
      .slice(0, 10)
      .map((p) => ({ playerId: p.id, name: p.nameZh ?? p.name, age: p.age, overall: p.overall }));
    const row: SeasonProbe = {
      season: seasonYear,
      ageBandAvgDelta,
      topGainers: sorted.slice(0, 10).map(toRow),
      topDecliners: sorted.slice(-10).reverse().map(toRow),
      retirements,
      leagueOverallMean: mean1(overalls),
      leagueOverallMedian: overalls.length ? overalls[Math.floor(overalls.length / 2)]! : 0,
      cohortOverallMean: mean1(cohortOveralls),
      top10Overall,
      saveSizeBytes: Buffer.byteLength(serializeLeague(league), 'utf8'),
    };
    rows.push(row);
    console.log(`第 ${seasonYear} 季：成長報告 ${entries.length} 筆；年齡層平均變化：${AGE_BANDS.map((b) => `${b.label} ${ageBandAvgDelta[b.label]?.avgDelta}（n=${ageBandAvgDelta[b.label]?.n}）`).join('、')}`);
    console.log(`  退休 ${retirements.length} 人（判定回傳 ${retireOut.retired.length} 人）；聯盟 Overall 均值 ${row.leagueOverallMean}、中位 ${row.leagueOverallMedian}；初始世代均值 ${row.cohortOverallMean}；存檔 ${(row.saveSizeBytes / 1024 / 1024).toFixed(2)} MB`);
    console.log(`  前 10 名成長：${row.topGainers.map((g) => `${g.name}(${g.age}) +${g.overallDelta}`).join('、')}`);
    console.log(`  前 10 名衰退：${row.topDecliners.map((g) => `${g.name}(${g.age}) ${g.overallDelta}`).join('、')}`);
    // 換季（輕量版手動版）：年齡 +1、補 60 名新秀、賽季 +1。
    for (const p of league.players) if (!p.retired) p.age += 1;
    const draftYear = seasonYear + 1;
    const klass = generateDraftClass(draftYear, createRng(seed * 1000 + 555 + s), { classSize: 70, useReal2027: draftYear === 2027 });
    const picks = klass.prospects.slice(0, 60);
    picks.forEach((prospect, i) => {
      const teamId = teamIds[i % teamIds.length]!;
      const rookie = prospectToPlayer(prospect, { teamId, pick: i + 1 });
      league.players.push(rookie);
    });
    console.log(`  換季：年齡 +1，補新秀 ${picks.length} 人（${draftYear} 屆，real ${klass.realCount}／estimated ${klass.estimatedCount}）`);
    league.currentSeason += 1;
  }

  const out = { seed, seconds: Math.round((performance.now() - t0) / 100) / 10, seasons: rows };
  writeFileSync('scripts/phase7-growth-probe-lite-results.json', JSON.stringify(out, null, 2));
  console.log(`\n完成（${out.seconds} 秒），結果寫入 scripts/phase7-growth-probe-lite-results.json`);
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  console.log('\n驗收：');
  console.log(`- 年輕層（19-24）第 1 季平均變化 ${first.ageBandAvgDelta['19-24']?.avgDelta}（應 > 0）`);
  console.log(`- 30+ 層第 1 季平均變化 ${first.ageBandAvgDelta['30-34']?.avgDelta}（應 < 0）`);
  console.log(`- 聯盟 Overall 均值 ${rows.map((r) => r.leagueOverallMean).join(' → ')}（含新秀流入組成效應）`);
  console.log(`- 初始世代均值 ${rows.map((r) => r.cohortOverallMean).join(' → ')}（應持平，不通膨／通縮）`);
  console.log(`- 第 1 季前 10 強：${rows[0]?.top10Overall.map((p) => p.name).join('、')}`);
  console.log(`- 第 3 季前 10 強：${last.top10Overall.map((p) => p.name).join('、')}`);
  console.log(`- 3 季總退休 ${rows.reduce((s, r) => s + r.retirements.length, 0)} 人；最終存檔 ${(last.saveSizeBytes / 1024 / 1024).toFixed(2)} MB`);
}

main();
