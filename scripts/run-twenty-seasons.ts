/**
 * 20 季連跑（2026-12-08 季後賽強度修正驗收腳本）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/run-twenty-seasons.ts [種子...]
 * 預設種子 1–20（第 1 季種子 1、第 2 季種子 2……）；只給種子時只跑那些季。
 * 每季為完整賽季（runFullSeason）：例行賽 → 明星賽 → 附加賽 → 季後賽（逐輪）
 * → 頒獎 → 換季；同一條聯盟連續跑（年齡、合約、歷史逐季累積）。
 * 結果寫入 scripts/twenty-season-results.json（設計文件取數以此檔為準）：
 * 每季總冠軍／亞軍／FMVP／MVP／冠軍種子、第 1 種子例行賽勝場與淨勝分、
 * 例行賽與季後賽聯盟平均（得分、回合、FG%、三分出手／命中率），以及彙總：
 * 各種子奪冠次數、依種子對戰的系列賽勝率表（首輪 1v8／2v7／3v6／4v5、
 * 後續輪次依輪次＋種子對、以及全部輪次按種子對彙總）、季後賽 vs 例行賽
 * 20 季平均對比。
 * 注意：第 2 季起沒有新秀加入（選秀是階段 6，名單不再補人），故 ROY 票選
 * 自第 2 季起候選為空、得主為 null。
 * 每季約 5 秒，20 季約 2 分鐘。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import { computeStandings, rankConference } from '../src/lib/standings.ts';
import type { PlayoffRound } from '../src/lib/playoffs.ts';
import type { Player } from '../src/types.ts';
import type { PlayoffSeries as FlowPlayoffSeries } from '../src/lib/seasonFlow.ts';

interface SeriesRow {
  season: number;
  round: PlayoffRound;
  /** 較高種子（主場優勢方）；總冠軍賽為例行賽勝率較佳者 */
  highSeed: number;
  lowSeed: number;
  highTeamId: string;
  lowTeamId: string;
  winnerSeed: number;
  winnerTeamId: string;
  games: string;
}

interface SeasonRow {
  season: number;
  seed: number;
  champion: string | null;
  championSeed: number | null;
  runnerUp: string | null;
  fmvp: string | null;
  mvp: string | null;
  /** 第 1 種子例行賽勝場（東／西區各 1 隊）與淨勝分／場 */
  seed1Wins: number[];
  seed1NetRating: number[];
  gamesPlayed: number;
  regularAvg: { pts: number; poss: number; fgPct: number; threeAtt: number; threePct: number };
  playoffAvg: { pts: number; poss: number; fgPct: number; threeAtt: number; threePct: number };
  seconds: number;
}

function avgOf(rows: SeasonRow[], key: 'regularAvg' | 'playoffAvg'): { pts: number; poss: number; fgPct: number; threeAtt: number; threePct: number } {
  const n = rows.length;
  const mean = (f: (r: SeasonRow) => number): number => Math.round((rows.reduce((s, r) => s + f(r), 0) / n) * 10) / 10;
  const meanPct = (f: (r: SeasonRow) => number): number => Math.round((rows.reduce((s, r) => s + f(r), 0) / n) * 1000) / 10;
  return {
    pts: mean((r) => r[key].pts),
    poss: mean((r) => r[key].poss),
    fgPct: meanPct((r) => r[key].fgPct),
    threeAtt: mean((r) => r[key].threeAtt),
    threePct: meanPct((r) => r[key].threePct),
  };
}

function main(): void {
  const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const runSeeds = seeds.length > 0 ? seeds : Array.from({ length: 20 }, (_, i) => i + 1);
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${runSeeds.join(', ')}`);

  const league = buildLeagueFromRoster(players, { seed: runSeeds[0] });
  const rows: SeasonRow[] = [];
  const allSeries: SeriesRow[] = [];
  for (const seed of runSeeds) {
    const t0 = performance.now();
    // 首輪打完時 league.games 仍含完整例行賽（換季尚未歸檔），在此快照第 1 種子淨勝分
    // 與季後賽對戰表種子（第 7／8 種子為附加賽結果，非例行賽第 7／8 名）。
    let seed1Net: number[] = [];
    let bracketSeedOf = new Map<string, number>();
    const seriesBuffer: Array<{ round: PlayoffRound; series: FlowPlayoffSeries[] }> = [];
    const s: SeasonSummary = runFullSeason(league, createRng(seed), {
      onRound: (round, series) => {
        if (round === 'firstRound') {
          const pf = new Map<string, number>();
          const pa = new Map<string, number>();
          for (const g of league.games) {
            if (g.isPlayoff || g.isPlayIn || g.isAllStar || g.status !== 'final') continue;
            pf.set(g.homeTeamId, (pf.get(g.homeTeamId) ?? 0) + (g.homeScore ?? 0));
            pa.set(g.homeTeamId, (pa.get(g.homeTeamId) ?? 0) + (g.awayScore ?? 0));
            pf.set(g.awayTeamId, (pf.get(g.awayTeamId) ?? 0) + (g.awayScore ?? 0));
            pa.set(g.awayTeamId, (pa.get(g.awayTeamId) ?? 0) + (g.homeScore ?? 0));
          }
          // 例行賽第 1 種子（東／西區各 1 隊）的淨勝分
          const seed1Teams = bracketSeeds(league).seed1;
          seed1Net = seed1Teams.map((tid) =>
            Math.round(((pf.get(tid)! - pa.get(tid)!) / 82) * 100) / 100,
          );
          bracketSeedOf = bracketSeeds(league).seedOf;
        }
        seriesBuffer.push({ round, series: series.map((x) => ({ ...x })) });
      },
    });
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    if (s.stoppedEarly) throw new Error(`季 ${s.season} 提早停止（不應發生：未傳 shouldStop）`);
    const seedOf = bracketSeedOf.size > 0 ? bracketSeedOf : new Map(s.standings.map((r) => [r.teamId, r.seed]));
    for (const { round, series } of seriesBuffer) {
      for (const sr of series) {
        const hs = seedOf.get(sr.homeTeamId);
        const ls = seedOf.get(sr.awayTeamId);
        if (hs === undefined || ls === undefined) throw new Error(`系列賽種子查無：${sr.homeTeamId}／${sr.awayTeamId}`);
        const highSeed = Math.min(hs, ls);
        const lowSeed = Math.max(hs, ls);
        const highTeamId = highSeed === hs ? sr.homeTeamId : sr.awayTeamId;
        const lowTeamId = highSeed === hs ? sr.awayTeamId : sr.homeTeamId;
        allSeries.push({
          season: s.season,
          round,
          highSeed,
          lowSeed,
          highTeamId,
          lowTeamId,
          winnerSeed: seedOf.get(sr.winnerTeamId)!,
          winnerTeamId: sr.winnerTeamId,
          games: `${sr.homeWins}-${sr.awayWins}`,
        });
      }
    }
    const round1 = (v: number): number => Math.round(v * 10) / 10;
    const row: SeasonRow = {
      season: s.season,
      seed,
      champion: s.champion,
      // 冠軍種子以對戰表種子為準（附加賽勝出者為第 7／8 種子，非例行賽第 9／10 名）
      championSeed: s.champion ? (seedOf.get(s.champion) ?? s.championSeed) : null,
      runnerUp: s.runnerUp,
      fmvp: s.fmvp,
      mvp: s.mvp,
      seed1Wins: s.standings.filter((r) => r.seed === 1).map((r) => r.wins),
      seed1NetRating: seed1Net,
      gamesPlayed: s.gamesPlayed,
      regularAvg: { pts: round1(s.regularAvg.pts), poss: round1(s.regularAvg.poss), fgPct: s.regularAvg.fgPct, threeAtt: round1(s.regularAvg.threeAtt), threePct: s.regularAvg.threePct },
      playoffAvg: { pts: round1(s.playoffAvg.pts), poss: round1(s.playoffAvg.poss), fgPct: s.playoffAvg.fgPct, threeAtt: round1(s.playoffAvg.threeAtt), threePct: s.playoffAvg.threePct },
      seconds,
    };
    rows.push(row);
    console.log(
      `季 ${s.season}-${String(s.season + 1).slice(2)}（種子 ${seed}，${seconds} 秒）：` +
      `總冠軍 ${s.champion}（第 ${s.championSeed} 種子）｜亞軍 ${s.runnerUp}｜FMVP ${s.fmvp}｜` +
      `MVP ${s.mvp}｜第 1 種子 ${row.seed1Wins.join('／')} 勝（淨勝分 ${row.seed1NetRating.join('／')}）｜` +
      `例行賽 ${row.regularAvg.pts} 分／季後賽 ${row.playoffAvg.pts} 分`,
    );
  }

  // ---- 彙總：各種子奪冠次數 ----
  const seedCounts: Record<string, number> = {};
  for (const r of rows) {
    const k = r.championSeed === null ? 'null' : String(r.championSeed);
    seedCounts[k] = (seedCounts[k] ?? 0) + 1;
  }

  // ---- 彙總：依種子對戰的系列賽勝率 ----
  const pct = (w: number, n: number): number => (n === 0 ? 0 : Math.round((w / n) * 1000) / 10);
  const matchupTable = (list: SeriesRow[]): Record<string, { series: number; highSeedWins: number; highSeedWinPct: number }> => {
    const agg = new Map<string, { n: number; w: number }>();
    for (const s of list) {
      const k = `${s.highSeed}v${s.lowSeed}`;
      const a = agg.get(k) ?? { n: 0, w: 0 };
      a.n += 1;
      if (s.winnerSeed === s.highSeed) a.w += 1;
      agg.set(k, a);
    }
    const out: Record<string, { series: number; highSeedWins: number; highSeedWinPct: number }> = {};
    for (const k of [...agg.keys()].sort((a, b) => Number(a.split('v')[0]) - Number(b.split('v')[0]) || Number(a.split('v')[1]) - Number(b.split('v')[1]))) {
      const a = agg.get(k)!;
      out[k] = { series: a.n, highSeedWins: a.w, highSeedWinPct: pct(a.w, a.n) };
    }
    return out;
  };
  const firstRound = allSeries.filter((s) => s.round === 'firstRound');
  const laterByRound: Record<string, Record<string, { series: number; highSeedWins: number; highSeedWinPct: number }>> = {};
  for (const round of ['conferenceSemis', 'conferenceFinals', 'finals'] as const) {
    laterByRound[round] = matchupTable(allSeries.filter((s) => s.round === round));
  }

  const seed1WinsAll = rows.flatMap((r) => r.seed1Wins);
  const seed1NetAll = rows.flatMap((r) => r.seed1NetRating);
  const mean1 = (a: number[]): number => Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 100) / 100;

  const out = {
    generatedAt: new Date().toISOString(),
    seeds: runSeeds,
    seasons: rows,
    series: allSeries,
    seedChampionships: seedCounts,
    seed1RegularSeason: {
      avgWins: mean1(seed1WinsAll),
      wins: seed1WinsAll,
      avgNetRating: mean1(seed1NetAll),
      netRating: seed1NetAll,
    },
    seriesWinRates: {
      firstRound: matchupTable(firstRound),
      laterRounds: laterByRound,
      allRounds: matchupTable(allSeries),
    },
    twentySeasonAvg: {
      regular: avgOf(rows, 'regularAvg'),
      playoff: avgOf(rows, 'playoffAvg'),
    },
    notes: [
      '第 2 季起 ROY 為 null：選秀是階段 6，名單不再補新秀，ROY 候選池為空。',
      '系列賽勝率以高種子（種子數字較小者）勝場計；總冠軍賽的高種子為雙方例行賽種子較佳者。',
      '第 1 種子淨勝分於首輪打完時快照（例行賽比賽尚未被換季歸檔），由逐場比分重算。',
    ],
  };
  writeFileSync('scripts/twenty-season-results.json', JSON.stringify(out, null, 2));
  console.log(`\n各種子奪冠次數：${JSON.stringify(seedCounts)}`);
  console.log(`第 1 種子例行賽：平均 ${out.seed1RegularSeason.avgWins} 勝／淨勝分 +${out.seed1RegularSeason.avgNetRating}`);
  console.log(`首輪系列賽勝率：${JSON.stringify(out.seriesWinRates.firstRound)}`);
  console.log(`20 季平均：例行賽 ${out.twentySeasonAvg.regular.pts} 分／${out.twentySeasonAvg.regular.poss} 回合／FG% ${out.twentySeasonAvg.regular.fgPct}%／三分 ${out.twentySeasonAvg.regular.threeAtt} 次；` +
    `季後賽 ${out.twentySeasonAvg.playoff.pts} 分／${out.twentySeasonAvg.playoff.poss} 回合／FG% ${out.twentySeasonAvg.playoff.fgPct}%／三分 ${out.twentySeasonAvg.playoff.threeAtt} 次`);
  console.log('結果已寫入 scripts/twenty-season-results.json');
}

/**
 * 季後賽對戰表種子（東／西區第 1–8 種子）：第 1–6 種子為例行賽排名
 * （與摘要同一套 computeStandings＋rankConference，含 tiebreaker，結果一致）；
 * 第 7 種子為附加賽 7–8 戰勝者、第 8 種子為附加賽決定戰勝者——由附加賽比賽
 * （gameId PI-<賽季>-<E|W>78／<E|W>8）的勝隊還原，與 playoffs.ts 的
 * simulatePlayIn／createBracket 同一邏輯。回傳第 1 種子隊伍與全隊種子對照。
 */
function bracketSeeds(league: ReturnType<typeof buildLeagueFromRoster>): { seed1: string[]; seedOf: Map<string, number> } {
  const regularGames = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
  const teamIds = league.teams.map((t) => t.id);
  const meta = league.teams.map((t) => ({ id: t.id, conference: t.conference, division: t.division }));
  const rows = rankConference(computeStandings(regularGames, teamIds), regularGames, meta);
  const seedOf = new Map<string, number>();
  for (const r of rows) if (r.seed <= 6) seedOf.set(r.teamId, r.seed);
  const winnerOf = (gameId: string): string => {
    const g = league.games.find((x) => x.id === gameId);
    if (!g || g.homeScore === null || g.awayScore === null) throw new Error(`附加賽比賽 ${gameId} 找不到或未打完`);
    return g.homeScore > g.awayScore ? g.homeTeamId : g.awayTeamId;
  };
  for (const prefix of ['E', 'W']) {
    seedOf.set(winnerOf(`PI-${league.currentSeason}-${prefix}78`), 7);
    seedOf.set(winnerOf(`PI-${league.currentSeason}-${prefix}8`), 8);
  }
  return { seed1: rows.filter((r) => r.seed === 1).map((r) => r.teamId), seedOf };
}

main();
