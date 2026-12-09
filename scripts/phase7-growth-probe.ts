/**
 * 階段 7 驗收探針：3 季迷你模擬
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7-growth-probe.ts [種子]
 * 預設種子 1。
 * 每季：runFullSeason → runDraftPhase（樂透＋選秀＋簽約）→ runOffseasonAuto
 * （成長結算＋退休判定在 startOffseason 內自動執行）。
 * 印出：各年齡層平均 Overall 變化、前 10 名變化、退休人數、聯盟 Overall
 * 均值／前 10 名球員、存檔大小。驗收：年輕球星成長、30+ 球星衰退、
 * 無通膨／通縮失控、3 季後最強名單開始換血。
 * 結果寫入 scripts/phase7-growth-probe-results.json。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runOffseasonAuto } from '../src/lib/offseason.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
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
  champion: string | null;
  ageBandAvgDelta: Record<string, { n: number; avgDelta: number }>;
  topGainers: Array<{ playerId: string; name: string; age: number; overallDelta: number; reason: string }>;
  topDecliners: Array<{ playerId: string; name: string; age: number; overallDelta: number; reason: string }>;
  retirements: Array<{ playerId: string; name: string; age: number; overall: number }>;
  leagueOverallMean: number;
  leagueOverallMedian: number;
  top10Overall: Array<{ playerId: string; name: string; age: number; overall: number }>;
  saveSizeBytes: number;
}

function main(): void {
  const seed = Number(process.argv[2] ?? 1);
  const t0 = performance.now();
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${seed}`);
  const league: League = buildLeagueFromRoster(structuredClone(players), { seed, deadMoney: data.deadMoney });
  const rows: SeasonProbe[] = [];

  for (let s = 0; s < 3; s++) {
    const seasonYear = league.currentSeason;
    const summary = runFullSeason(league, createRng(seed + s * 10));
    if (summary.stoppedEarly) throw new Error(`第 ${seasonYear} 季提早停止，探針中止`);
    // 選秀（2027 年起每季一屆；第一季 2026-27 結束後選 2027 屆）。
    const draftOut = runDraftPhase(league, createRng(seed * 1000 + 77 + s));
    console.log(`第 ${seasonYear} 季：冠軍 ${summary.champion}，選秀 ${draftOut.result.results.length} 人`);
    // 休賽期前快照（年齡／Overall，供成長報告對照）。
    const before = new Map(league.players.map((p) => [p.id, { age: p.age, overall: p.overall, name: p.nameZh ?? p.name }]));
    const retiredBefore = new Set(league.players.filter((p) => p.retired).map((p) => p.id));
    runOffseasonAuto(league, createRng(seed * 100 + 7 + s));
    const report = (league.growthReports ?? []).find((r) => r.season === league.currentSeason);
    const entries = report?.entries ?? [];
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
    const top10Overall = [...league.players]
      .filter((p) => !p.retired && p.teamId)
      .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1))
      .slice(0, 10)
      .map((p) => ({ playerId: p.id, name: p.nameZh ?? p.name, age: p.age, overall: p.overall }));
    const row: SeasonProbe = {
      season: seasonYear,
      champion: summary.champion,
      ageBandAvgDelta,
      topGainers: sorted.slice(0, 10).map(toRow),
      topDecliners: sorted.slice(-10).reverse().map(toRow),
      retirements,
      leagueOverallMean: mean1(overalls),
      leagueOverallMedian: overalls.length ? overalls[Math.floor(overalls.length / 2)]! : 0,
      top10Overall,
      saveSizeBytes: Buffer.byteLength(serializeLeague(league), 'utf8'),
    };
    rows.push(row);
    console.log(`  成長報告 ${entries.length} 筆；年齡層平均變化：${AGE_BANDS.map((b) => `${b.label} ${ageBandAvgDelta[b.label]?.avgDelta}（n=${ageBandAvgDelta[b.label]?.n}）`).join('、')}`);
    console.log(`  退休 ${retirements.length} 人；聯盟 Overall 均值 ${row.leagueOverallMean}、中位 ${row.leagueOverallMedian}；存檔 ${(row.saveSizeBytes / 1024 / 1024).toFixed(2)} MB`);
    console.log(`  前 10 名成長：${row.topGainers.map((g) => `${g.name}(${g.age}) +${g.overallDelta}`).join('、')}`);
  }

  const out = { seed, seconds: Math.round((performance.now() - t0) / 100) / 10, seasons: rows };
  writeFileSync('scripts/phase7-growth-probe-results.json', JSON.stringify(out, null, 2));
  console.log(`\n完成（${out.seconds} 秒），結果寫入 scripts/phase7-growth-probe-results.json`);
  // 驗收摘要
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  console.log('\n驗收：');
  console.log(`- 年輕層（19-24）第 1 季平均變化 ${first.ageBandAvgDelta['19-24']?.avgDelta}（應 > 0）`);
  console.log(`- 30+ 層第 1 季平均變化 ${first.ageBandAvgDelta['30-34']?.avgDelta}（應 < 0）`);
  console.log(`- 聯盟 Overall 均值 ${rows.map((r) => r.leagueOverallMean).join(' → ')}（應持平，不通膨／通縮）`);
  console.log(`- 第 1 季前 10 強：${rows[0]?.top10Overall.map((p) => p.name).join('、')}`);
  console.log(`- 第 3 季前 10 強：${last.top10Overall.map((p) => p.name).join('、')}`);
  console.log(`- 3 季總退休 ${rows.reduce((s, r) => s + r.retirements.length, 0)} 人；最終存檔 ${(last.saveSizeBytes / 1024 / 1024).toFixed(2)} MB`);
}

main();
