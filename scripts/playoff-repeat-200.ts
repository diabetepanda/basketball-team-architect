/**
 * 季後賽重複模擬 200 次（階段 4 前診斷基準）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/playoff-repeat-200.ts [--repeats 200] [--start-seed 1001] [--regular-seed 1] [--out scripts/playoff-repeat-200.json]
 * 預設：重複 200 次，季後賽種子 1001–1200，例行賽種子 1，輸出 scripts/playoff-repeat-200.json。
 *
 * 做法（不改任何模擬機制）：
 * 1. 固定例行賽：用例行賽種子跑完一整季例行賽（與 runFullSeason 的
 *    例行賽段同一條路：generateSchedule → 明星賽週前 → 明星賽 →
 *    打到 seasonEnd，同一 RNG 串），產生 standings＋種子排序後凍結。
 *    選例行賽種子 1 的原因：scripts/twenty-season-results.json 的 20 季
 *    是同一條聯盟連續跑的，第 2 季起依賴前季換季狀態，無法從名單重建；
 *    只有第 1 季（2026，種子 1）能從 data/roster-2026-27.json 精確重建。
 *    該季第 1 種子 54／53 勝、淨勝分 +6.35／+4.84，接近 20 季平均
 *    （56.3 勝／+6.12），具代表性；例行賽 112.7 分亦與 20 季平均 112.6 分一致。
 * 2. 固定同一個例行賽結果，用不同亂數種子重複模擬「附加賽＋四輪季後賽」
 *    200 次（simulatePlayIn → simulatePlayoffs，與 runFullSeason 的
 *    季後賽段同一條路、同一 RNG 消耗順序；主場順序 2-2-1-1-1 由
 *    playoffs.ts 的 BALANCE.playoffs.series.homePattern 決定，腳本逐場驗證）。
 *    每輪的第 7／8 種子由當次附加賽結果決定（會隨種子變動），
 *    因此首輪 1v8／2v7／3v6／4v5 每組樣本數為 200 次 × 東西區各 1 組 ＝ 400。
 * 3. 統計各種子對戰的系列賽勝率、各種子奪冠次數、季後賽 vs 例行賽平均數據。
 *
 * 決定性：例行賽種子與季後賽種子列表固定 → 結果完全相同
 * （generatedAt 與 timing 欄位除外）；可用同一指令跑兩次、比對 JSON 驗證。
 * 速度：每輪季後賽約 0.5 秒，200 次約 2 分鐘（含例行賽約 8 秒）。
 * 基準版本：commit 40c0e5e（階段 4 前修正，測試 181/181）。
 * 理論系列賽勝率另見 src/lib/seriesWinProbability.ts（供診斷對照用，本腳本不混用）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { generateSchedule, scheduleDatesForYear } from '../src/lib/schedule.ts';
import { addDays, applySimulatedGames, simulateUntil } from '../src/lib/season.ts';
import { simulateAllStarGame } from '../src/lib/allstar.ts';
import {
  simulatePlayIn,
  simulatePlayoffs,
  flattenBracketGames,
  type PlayoffBracket,
  type PlayoffRound,
} from '../src/lib/playoffs.ts';
import { leagueAverages } from '../src/lib/seasonStats.ts';
import { computeStandings, rankConference } from '../src/lib/standings.ts';
import type { Game, League, Player } from '../src/types.ts';

// ------------------------------------------------------------------ 型別

type Avg = { pts: number; poss: number; fgPct: number; threeAtt: number; threePct: number };

interface SeriesRow {
  repeat: number;
  seed: number;
  round: PlayoffRound;
  conference: 'East' | 'West' | 'Finals';
  highSeed: number;
  lowSeed: number;
  highTeamId: string;
  lowTeamId: string;
  winnerSeed: number;
  winnerTeamId: string;
  games: string;
}

interface RepeatRow {
  repeat: number;
  seed: number;
  champion: string;
  championSeed: number;
  runnerUp: string;
  fmvp: string;
  playoffGames: number;
  playoffAvg: Avg;
  playInSeeds: { east: { 7: string; 8: string }; west: { 7: string; 8: string } };
}

interface MatchupStat {
  series: number;
  highSeedWins: number;
  highSeedWinPct: number;
  wilson95: [number, number];
}

// ------------------------------------------------------------------ 小工具

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** 以 leagueAverages 輸出轉為腳本統一口徑：fgPct／threePct 為百分比（%），其餘取 1 位小數 */
function toAvg(a: ReturnType<typeof leagueAverages>): Avg {
  return {
    pts: round1(a.pts),
    poss: round1(a.poss),
    fgPct: round1(a.fgPct * 100),
    threeAtt: round1(a.threeAtt),
    threePct: round1(a.threePct * 100),
  };
}

/** Wilson 95% 信賴區間（百分比，1 位小數）：n 小時區間寬，誠實呈現不確定性 */
function wilson95(wins: number, n: number): [number, number] {
  if (n === 0) return [0, 0];
  const z = 1.96;
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [
    round1((Math.max(0, (centre - half) / denom)) * 100),
    round1((Math.min(1, (centre + half) / denom)) * 100),
  ];
}

const pct = (w: number, n: number): number => (n === 0 ? 0 : round1((w / n) * 100));

function matchupTable(list: SeriesRow[]): Record<string, MatchupStat> {
  const agg = new Map<string, { n: number; w: number }>();
  for (const s of list) {
    const k = `${s.highSeed}v${s.lowSeed}`;
    const a = agg.get(k) ?? { n: 0, w: 0 };
    a.n += 1;
    if (s.winnerSeed === s.highSeed) a.w += 1;
    agg.set(k, a);
  }
  const out: Record<string, MatchupStat> = {};
  for (const k of [...agg.keys()].sort(
    (a, b) =>
      Number(a.split('v')[0]) - Number(b.split('v')[0]) ||
      Number(a.split('v')[1]) - Number(b.split('v')[1]),
  )) {
    const a = agg.get(k)!;
    out[k] = { series: a.n, highSeedWins: a.w, highSeedWinPct: pct(a.w, a.n), wilson95: wilson95(a.w, a.n) };
  }
  return out;
}

/** 聯盟指紋（防呆）：季後賽函式只讀 league、不寫回；跑完 200 次後指紋須與跑前一致 */
function leagueFingerprint(league: League): string {
  const regular = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
  let scoreSum = 0;
  for (const g of regular) scoreSum += (g.homeScore ?? 0) + (g.awayScore ?? 0);
  return JSON.stringify({
    games: league.games.length,
    finalRegular: regular.filter((g) => g.status === 'final').length,
    scoreSum,
    currentDate: league.season.currentDate,
  });
}

function parseArgs(): { repeats: number; startSeed: number; regularSeed: number; out: string } {
  const args = process.argv.slice(2);
  const get = (name: string, fallback: string): string => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
  };
  const repeats = Number(get('--repeats', '200'));
  const startSeed = Number(get('--start-seed', '1001'));
  const regularSeed = Number(get('--regular-seed', '1'));
  const out = get('--out', 'scripts/playoff-repeat-200.json');
  if (!Number.isInteger(repeats) || repeats < 1) throw new Error(`--repeats 須為 ≥1 的整數，實際為 ${get('--repeats', '200')}`);
  if (!Number.isInteger(startSeed) || startSeed < 1) throw new Error(`--start-seed 須為 ≥1 的整數，實際為 ${get('--start-seed', '1001')}`);
  if (!Number.isInteger(regularSeed) || regularSeed < 1) throw new Error(`--regular-seed 須為 ≥1 的整數，實際為 ${get('--regular-seed', '1')}`);
  return { repeats, startSeed, regularSeed, out };
}

// ------------------------------------------------------------------ 主流程

function main(): void {
  const { repeats, startSeed, regularSeed, out } = parseArgs();
  const playoffSeeds = Array.from({ length: repeats }, (_, i) => startSeed + i);
  const tAll = performance.now();

  let gitCommit = 'unknown';
  try {
    gitCommit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    gitCommit = 'unknown';
  }

  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；例行賽種子 ${regularSeed}；季後賽重複 ${repeats} 次（種子 ${playoffSeeds[0]}–${playoffSeeds[playoffSeeds.length - 1]}）`);

  // ---- 1. 固定例行賽（與 runFullSeason 的例行賽段同一條路、同一 RNG 串）----
  const tReg = performance.now();
  const league = buildLeagueFromRoster(players, { seed: regularSeed });
  const rngReg = createRng(regularSeed);
  const season = league.currentSeason;
  const dates = scheduleDatesForYear(season);
  league.games = generateSchedule(season, rngReg);
  let step = simulateUntil(league, addDays(dates.allStarBreakStart, -1), rngReg);
  applySimulatedGames(league, step.played, step.lastDate);
  const allStar = simulateAllStarGame(league, rngReg);
  applySimulatedGames(league, [allStar.game], allStar.date);
  step = simulateUntil(league, dates.seasonEnd, rngReg);
  applySimulatedGames(league, step.played, step.lastDate);
  const regularSeconds = round1((performance.now() - tReg) / 1000);

  const regularGames: Game[] = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
  const finalRegular = regularGames.filter((g) => g.status === 'final');
  if (finalRegular.length !== 1230) {
    throw new Error(`例行賽只打了 ${finalRegular.length} 場，應為 1230 場`);
  }
  const teamIds = league.teams.map((t) => t.id);
  const meta = league.teams.map((t) => ({ id: t.id, conference: t.conference, division: t.division }));
  const standings = rankConference(computeStandings(regularGames, teamIds), regularGames, meta);
  const regularAvg = toAvg(leagueAverages(regularGames));

  // 每隊淨勝分／場（與 run-twenty-seasons.ts 同一算法：逐場比分重算）
  const pf = new Map<string, number>();
  const pa = new Map<string, number>();
  for (const g of finalRegular) {
    pf.set(g.homeTeamId, (pf.get(g.homeTeamId) ?? 0) + (g.homeScore ?? 0));
    pa.set(g.homeTeamId, (pa.get(g.homeTeamId) ?? 0) + (g.awayScore ?? 0));
    pf.set(g.awayTeamId, (pf.get(g.awayTeamId) ?? 0) + (g.awayScore ?? 0));
    pa.set(g.awayTeamId, (pa.get(g.awayTeamId) ?? 0) + (g.homeScore ?? 0));
  }
  const standingsSnapshot = standings.map((r) => ({
    teamId: r.teamId,
    conference: meta.find((m) => m.id === r.teamId)!.conference,
    seed: r.seed,
    wins: r.wins,
    losses: r.losses,
    winPct: round2(r.winPct),
    netRating: round2(((pf.get(r.teamId) ?? 0) - (pa.get(r.teamId) ?? 0)) / 82),
  }));
  const seed1 = standingsSnapshot.filter((r) => r.seed === 1);
  console.log(
    `例行賽 ${season}-${String(season + 1).slice(2)}（${regularSeconds} 秒）：1230 場；` +
    `第 1 種子 ${seed1.map((r) => `${r.teamId} ${r.wins} 勝（淨勝分 +${r.netRating}）`).join('／')}；` +
    `聯盟平均 ${regularAvg.pts} 分／${regularAvg.poss} 回合／FG% ${regularAvg.fgPct}%`,
  );

  // 附加賽參賽隊（例行賽第 7–10 名，東西區各 4 隊）
  const playInParticipants: Record<string, string[]> = {};
  for (const conf of ['East', 'West'] as const) {
    playInParticipants[conf] = standingsSnapshot
      .filter((r) => r.conference === conf && r.seed >= 7 && r.seed <= 10)
      .sort((a, b) => a.seed - b.seed)
      .map((r) => r.teamId);
  }

  // ---- 2. 重複模擬附加賽＋季後賽 ----
  const homePattern = BALANCE.playoffs.series.homePattern as readonly boolean[];
  const expectedPattern = [true, true, false, false, true, false, true];
  if (JSON.stringify(homePattern) !== JSON.stringify(expectedPattern)) {
    throw new Error(`主場順序不是 2-2-1-1-1：${JSON.stringify(homePattern)}（BALANCE.playoffs.series.homePattern 已變，腳本須同步更新）`);
  }
  const fingerprintBefore = leagueFingerprint(league);
  const tPlayoffs = performance.now();
  const allSeries: SeriesRow[] = [];
  const repeatRows: RepeatRow[] = [];
  let homePatternViolations = 0;
  let totalPlayoffGames = 0;

  for (let i = 0; i < repeats; i++) {
    const seed = playoffSeeds[i];
    const rng = createRng(seed);
    // 注意：simulatePlayIn／simulatePlayoffs 只讀 league、不寫回
    // （試跑驗證：5 次後 league JSON 完全不變），故 200 次共用同一份凍結的例行賽聯盟，
    // 不需每輪複製；跑完後再以指紋比對確認。
    const playIn = simulatePlayIn(league, rng);
    const bracket: PlayoffBracket = simulatePlayoffs(league, rng, { playInResult: playIn });
    const seedOf = new Map<string, number>();
    for (const conf of ['east', 'west'] as const) {
      for (const [s, tid] of Object.entries(bracket.seeds[conf])) seedOf.set(tid, Number(s));
    }
    const pushSeries = (s: { round: PlayoffRound; homeTeamId: string; awayTeamId: string; homeWins: number; awayWins: number; winnerTeamId: string; games: Game[] }, conference: 'East' | 'West' | 'Finals'): void => {
      const hs = seedOf.get(s.homeTeamId)!;
      const ls = seedOf.get(s.awayTeamId)!;
      const highSeed = Math.min(hs, ls);
      const lowSeed = Math.max(hs, ls);
      // 逐場驗證主場順序 2-2-1-1-1：homeTeamId 為高種子，第 n 場主隊應為
      // pattern[n-1] 為 true 時的高種子、false 時的低種子
      for (const g of s.games) {
        const n = g.playoffGame ?? 0;
        if (n < 1 || n > 7) {
          homePatternViolations += 1;
          continue;
        }
        const expectedHome = homePattern[n - 1] ? s.homeTeamId : s.awayTeamId;
        if (g.homeTeamId !== expectedHome) homePatternViolations += 1;
      }
      allSeries.push({
        repeat: i + 1,
        seed,
        round: s.round,
        conference,
        highSeed,
        lowSeed,
        highTeamId: highSeed === hs ? s.homeTeamId : s.awayTeamId,
        lowTeamId: highSeed === hs ? s.awayTeamId : s.homeTeamId,
        winnerSeed: seedOf.get(s.winnerTeamId)!,
        winnerTeamId: s.winnerTeamId,
        games: `${s.homeWins}-${s.awayWins}`,
      });
    };
    for (const s of bracket.east) pushSeries(s, 'East');
    for (const s of bracket.west) pushSeries(s, 'West');
    if (bracket.finals) pushSeries(bracket.finals, 'Finals');

    const playoffGames = flattenBracketGames(bracket);
    totalPlayoffGames += playoffGames.length;
    const championSeed = seedOf.get(bracket.championTeamId)!;
    repeatRows.push({
      repeat: i + 1,
      seed,
      champion: bracket.championTeamId,
      championSeed,
      runnerUp: bracket.runnerUpTeamId,
      fmvp: bracket.fmvpPlayerId,
      playoffGames: playoffGames.length,
      playoffAvg: toAvg(leagueAverages(playoffGames)),
      playInSeeds: playIn.seeds,
    });
    if ((i + 1) % 50 === 0) {
      console.log(`  已跑 ${i + 1}/${repeats} 次（種子 ${seed}）：總冠軍 ${bracket.championTeamId}（第 ${championSeed} 種子）`);
    }
  }
  const playoffSeconds = round1((performance.now() - tPlayoffs) / 1000);
  const fingerprintAfter = leagueFingerprint(league);
  if (fingerprintBefore !== fingerprintAfter) {
    throw new Error('例行賽聯盟在重複模擬中被改動（指紋不一致），基準無效');
  }
  if (homePatternViolations !== 0) {
    throw new Error(`主場順序驗證失敗：${homePatternViolations} 場不符 2-2-1-1-1`);
  }

  // ---- 3. 彙總 ----
  const seedChampionships: Record<string, number> = {};
  for (const r of repeatRows) {
    const k = String(r.championSeed);
    seedChampionships[k] = (seedChampionships[k] ?? 0) + 1;
  }
  const firstRound = allSeries.filter((s) => s.round === 'firstRound');
  const laterByRound: Record<string, Record<string, MatchupStat>> = {};
  for (const round of ['conferenceSemis', 'conferenceFinals', 'finals'] as const) {
    laterByRound[round] = matchupTable(allSeries.filter((s) => s.round === round));
  }
  const firstRoundTable = matchupTable(firstRound);
  // 首輪四組驗收目標（階段 4 前修正的驗收標準，見 MEMORY／phase3-design §12）
  const firstRoundTargets: Record<string, [number, number]> = {
    '1v8': [90, 95],
    '2v7': [85, 90],
    '3v6': [70, 80],
    '4v5': [50, 60],
  };
  const firstRoundSummary: Record<string, MatchupStat & { target: [number, number]; targetMet: boolean }> = {};
  for (const [k, target] of Object.entries(firstRoundTargets)) {
    const stat = firstRoundTable[k];
    firstRoundSummary[k] = {
      ...stat,
      target,
      targetMet: stat.highSeedWinPct >= target[0] && stat.highSeedWinPct <= target[1],
    };
  }
  const meanAvg = (key: keyof Avg): number => round1(repeatRows.reduce((s, r) => s + r.playoffAvg[key], 0) / repeatRows.length);
  const playoffAvgMean: Avg = {
    pts: meanAvg('pts'),
    poss: meanAvg('poss'),
    fgPct: meanAvg('fgPct'),
    threeAtt: meanAvg('threeAtt'),
    threePct: meanAvg('threePct'),
  };
  const gamesPerSeries = allSeries.map((s) => {
    const [a, b] = s.games.split('-').map(Number);
    return a + b;
  });
  const seriesLength: Record<string, number> = {};
  for (const n of gamesPerSeries) seriesLength[String(n)] = (seriesLength[String(n)] ?? 0) + 1;
  const totalSeconds = round1((performance.now() - tAll) / 1000);

  const outJson = {
    generatedAt: new Date().toISOString(),
    gitCommit,
    config: {
      repeats,
      regularSeed,
      regularSeason: season,
      playoffSeeds,
      homePattern: [...homePattern],
      gamesToWin: BALANCE.playoffs.series.gamesToWin,
      maxGames: BALANCE.playoffs.series.maxGames,
    },
    regularSeason: {
      season,
      seasonId: `${season}-${String(season + 1).slice(2)}`,
      games: 1230,
      standings: standingsSnapshot,
      seed1: seed1.map((r) => ({ teamId: r.teamId, wins: r.wins, netRating: r.netRating })),
      playInParticipants,
      avg: regularAvg,
    },
    repeats: repeatRows,
    series: allSeries,
    aggregates: {
      firstRoundSummary,
      seriesWinRates: {
        firstRound: firstRoundTable,
        laterRounds: laterByRound,
        allRounds: matchupTable(allSeries),
      },
      seedChampionships,
      playoffAvgMean,
      regularVsPlayoff: {
        regular: regularAvg,
        playoffMean: playoffAvgMean,
        ptsDiff: round1(playoffAvgMean.pts - regularAvg.pts),
        possDiff: round1(playoffAvgMean.poss - regularAvg.poss),
        fgPctDiff: round1(playoffAvgMean.fgPct - regularAvg.fgPct),
        threeAttDiff: round1(playoffAvgMean.threeAtt - regularAvg.threeAtt),
      },
      playoffGamesPerRepeatMean: round1(totalPlayoffGames / repeats),
      gamesPerSeriesMean: round1(gamesPerSeries.reduce((a, b) => a + b, 0) / gamesPerSeries.length),
      seriesLength,
      homePatternViolations,
      leagueUnchanged: fingerprintBefore === fingerprintAfter,
    },
    timing: {
      totalSeconds,
      regularSeasonSeconds: regularSeconds,
      playoffsSeconds: playoffSeconds,
      secondsPerRepeat: round2(playoffSeconds / repeats),
    },
    notes: [
      '固定例行賽為 2026 季、例行賽種子 1（twenty-season-results.json 第 1 季可重建的唯一一季）；200 次季後賽共用同一份例行賽結果，只換季後賽亂數種子。',
      '首輪每組樣本數為 200 次 × 東西區各 1 組 ＝ 400；後續輪次對戰組合依晉級結果而定，有多少算多少。',
      '系列賽勝率以高種子（種子數字較小者）勝場計；總冠軍賽的高種子為雙方例行賽種子較佳者。',
      'fgPct／threePct 為百分比（%）；wilson95 為高種子勝率的 Wilson 95% 信賴區間（%）。',
      '季後賽平均為 200 次重複的每輪平均再平均（非加總全部比賽後再平均，兩者差異 <0.1 分）。',
      '理論系列賽勝率函式見 src/lib/seriesWinProbability.ts，供診斷對照用；本基準只含實測值。',
    ],
  };
  writeFileSync(out, JSON.stringify(outJson, null, 2));

  console.log(`\n首輪系列賽勝率（n=400／組）：`);
  for (const [k, v] of Object.entries(firstRoundSummary)) {
    console.log(`  ${k}：${v.highSeedWinPct}%（${v.highSeedWins}/${v.series}，Wilson 95% ${v.wilson95[0]}–${v.wilson95[1]}%）目標 ${v.target[0]}–${v.target[1]}% → ${v.targetMet ? '達標' : '未達標'}`);
  }
  console.log(`各種子奪冠次數（n=${repeats}）：${JSON.stringify(seedChampionships)}`);
  console.log(`季後賽 vs 例行賽：${playoffAvgMean.pts} 分 vs ${regularAvg.pts} 分（差 ${outJson.aggregates.regularVsPlayoff.ptsDiff} 分）／${playoffAvgMean.poss} 回合 vs ${regularAvg.poss} 回合／FG% ${playoffAvgMean.fgPct}% vs ${regularAvg.fgPct}%／三分 ${playoffAvgMean.threeAtt} 次 vs ${regularAvg.threeAtt} 次`);
  console.log(`主場順序驗證：0 違規；例行賽聯盟指紋：跑前＝跑後（未被改動）`);
  console.log(`耗時：共 ${totalSeconds} 秒（例行賽 ${regularSeconds} 秒＋季後賽 ${playoffSeconds} 秒，平均 ${outJson.timing.secondsPerRepeat} 秒／次）`);
  console.log(`結果已寫入 ${out}`);
}

main();
