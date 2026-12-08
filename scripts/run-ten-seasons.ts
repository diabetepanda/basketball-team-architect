/**
 * 10 季連跑（階段 3 驗收腳本）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/run-ten-seasons.ts [種子...]
 * 預設種子 1–10（第 1 季種子 1、第 2 季種子 2……）；只給種子時只跑那些季。
 * 每季為完整賽季（runFullSeason）：例行賽 → 明星賽 → 附加賽 → 季後賽（逐輪）
 * → 頒獎 → 換季；同一條聯盟連續跑（年齡、合約、歷史逐季累積）。
 * 結果寫入 scripts/ten-season-results.json（設計文件取數以此檔為準）：
 * 每季總冠軍／亞軍／FMVP／MVP／最佳新秀／冠軍種子、例行賽與季後賽聯盟平均
 * （得分、回合、FG%、三分出手），以及彙總：各種子奪冠次數、季後賽 vs 例行賽
 * 10 季平均對比。
 * 注意：第 2 季起沒有新秀加入（選秀是階段 6，名單不再補人），故 ROY 票選
 * 自第 2 季起候選為空、得主為 null；MIP 的上季比較改以 SeasonHistory 為準。
 * 每季約 5 秒，10 季約 1 分鐘。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import type { Player } from '../src/types.ts';

interface SeasonRow {
  season: number;
  seed: number;
  champion: string | null;
  championSeed: number | null;
  runnerUp: string | null;
  fmvp: string | null;
  mvp: string | null;
  roy: string | null;
  allStarMvp: string | null;
  gamesPlayed: number;
  regularAvg: { pts: number; poss: number; fgPct: number; threeAtt: number };
  playoffAvg: { pts: number; poss: number; fgPct: number; threeAtt: number };
  archivedGames: number;
  expiredContracts: number;
  seconds: number;
}

function avgOf(rows: SeasonRow[], key: 'regularAvg' | 'playoffAvg'): { pts: number; poss: number; fgPct: number; threeAtt: number } {
  const n = rows.length;
  const mean = (f: (r: SeasonRow) => number): number => Math.round((rows.reduce((s, r) => s + f(r), 0) / n) * 10) / 10;
  const meanPct = (f: (r: SeasonRow) => number): number => Math.round((rows.reduce((s, r) => s + f(r), 0) / n) * 1000) / 10;
  return {
    pts: mean((r) => r[key].pts),
    poss: mean((r) => r[key].poss),
    fgPct: meanPct((r) => r[key].fgPct),
    threeAtt: mean((r) => r[key].threeAtt),
  };
}

function main(): void {
  const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const runSeeds = seeds.length > 0 ? seeds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${runSeeds.join(', ')}`);

  const league = buildLeagueFromRoster(players, { seed: runSeeds[0] });
  const rows: SeasonRow[] = [];
  for (const seed of runSeeds) {
    const t0 = performance.now();
    const s: SeasonSummary = runFullSeason(league, createRng(seed));
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    const round1 = (v: number): number => Math.round(v * 10) / 10;
    const row: SeasonRow = {
      season: s.season,
      seed,
      champion: s.champion,
      championSeed: s.championSeed,
      runnerUp: s.runnerUp,
      fmvp: s.fmvp,
      mvp: s.mvp,
      roy: s.roy,
      allStarMvp: s.allStar?.mvpPlayerId ?? null,
      gamesPlayed: s.gamesPlayed,
      regularAvg: { pts: round1(s.regularAvg.pts), poss: round1(s.regularAvg.poss), fgPct: s.regularAvg.fgPct, threeAtt: round1(s.regularAvg.threeAtt) },
      playoffAvg: { pts: round1(s.playoffAvg.pts), poss: round1(s.playoffAvg.poss), fgPct: s.playoffAvg.fgPct, threeAtt: round1(s.playoffAvg.threeAtt) },
      archivedGames: s.rollover.archivedGames,
      expiredContracts: s.rollover.expiredContracts.length,
      seconds,
    };
    rows.push(row);
    console.log(
      `季 ${s.season}-${String(s.season + 1).slice(2)}（種子 ${seed}，${seconds} 秒）：` +
      `總冠軍 ${s.champion}（第 ${s.championSeed} 種子）｜亞軍 ${s.runnerUp}｜FMVP ${s.fmvp}｜` +
      `MVP ${s.mvp}｜ROY ${s.roy ?? '無'}｜例行賽 ${row.regularAvg.pts} 分／季後賽 ${row.playoffAvg.pts} 分`,
    );
  }

  const seedCounts: Record<string, number> = {};
  for (const r of rows) {
    const k = r.championSeed === null ? 'null' : String(r.championSeed);
    seedCounts[k] = (seedCounts[k] ?? 0) + 1;
  }
  const out = {
    generatedAt: new Date().toISOString(),
    seeds: runSeeds,
    seasons: rows,
    seedChampionships: seedCounts,
    tenSeasonAvg: {
      regular: avgOf(rows, 'regularAvg'),
      playoff: avgOf(rows, 'playoffAvg'),
    },
    notes: [
      '第 2 季起 ROY 為 null：選秀是階段 6，名單不再補新秀，ROY 候選池為空。',
      '季後賽平均得分高於例行賽是機制效應（季後賽球隊本來就是強隊、輪替縮短先發打更久），見 phase3-design.md §8 未達標項目。',
    ],
  };
  writeFileSync('scripts/ten-season-results.json', JSON.stringify(out, null, 2));
  console.log(`\n各種子奪冠次數：${JSON.stringify(seedCounts)}`);
  console.log(`10 季平均：例行賽 ${out.tenSeasonAvg.regular.pts} 分／${out.tenSeasonAvg.regular.poss} 回合／FG% ${out.tenSeasonAvg.regular.fgPct}%／三分 ${out.tenSeasonAvg.regular.threeAtt} 次；` +
    `季後賽 ${out.tenSeasonAvg.playoff.pts} 分／${out.tenSeasonAvg.playoff.poss} 回合／FG% ${out.tenSeasonAvg.playoff.fgPct}%／三分 ${out.tenSeasonAvg.playoff.threeAtt} 次`);
  console.log('結果已寫入 scripts/ten-season-results.json');
}

main();
