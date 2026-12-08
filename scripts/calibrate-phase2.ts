/** 校準腳本（階段 2）：跑 N 季完整例行賽，輸出聯盟平均數據與目標範圍對照。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/calibrate-phase2.ts [種子...]
 * 預設種子 1–10 各跑一季；只給種子時只跑那些季（例：node scripts/calibrate-phase2.ts 1 2 3）。
 * 每季印一行進度（種子、模擬耗時、得分、FG%、三分出手），結束印對照表，
 * 並把完整結果寫入 scripts/calibration-results.json（設計文件取數以此檔為準）。
 *
 * 聯盟建法：載入 data/roster-2026-27.json 的 30 隊球員（teamId 非 null 者），
 * 輪替用 defaultRotation（Team.rotation.auto = true），球隊戰術 pace 預設 50
 * （sim 目前以輪替球員平均速度算節奏，tactics.pace 尚未接入，見設計文件）。
 * 賽程用 generateSchedule（種子＝季種子），比賽用 simulateUntil 打到季末。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { BALANCE, TEAMS_META } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { generateSchedule } from '../src/lib/schedule.ts';
import { simulateUntil } from '../src/lib/season.ts';
import { aggregateSeasonStats, leagueAverages, sortLeaders } from '../src/lib/seasonStats.ts';
import type { League, Player, Team } from '../src/types.ts';

const TARGETS = {
  pts: [110, 118], poss: [96, 102], fgPct: [0.45, 0.48], threeAtt: [33, 40],
  threePct: [0.34, 0.37], ftPct: [0.76, 0.80], reb: [42, 46], ast: [24, 29],
  tov: [12, 15], stl: [7, 9], blk: [4, 6],
  scoringLeader: [30, 35], count20: [25, 40], rebLeader: [11, 14], astLeader: [9, 11],
} as const;

interface SeasonResult {
  seed: number;
  games: number;
  simSeconds: number;
  scheduleSeconds: number;
  avg: ReturnType<typeof leagueAverages>;
  scoringLeaderPpg: number;
  count20: number;
  rebLeaderRpg: number;
  astLeaderApg: number;
  top10: {
    ppg: Array<{ name: string; teamId: string; value: number }>;
    rpg: Array<{ name: string; teamId: string; value: number }>;
    apg: Array<{ name: string; teamId: string; value: number }>;
  };
}

function buildLeague(players: Player[]): League {
  const teams: Team[] = TEAMS_META.map((t) => ({
    id: t.id,
    name: t.name,
    nameZh: t.nameZh,
    abbreviation: t.abbreviation,
    conference: t.conference,
    division: t.division,
    city: t.city,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.filter((p) => p.teamId === t.id).map((p) => p.id),
    twoWayIds: [],
    gLeagueIds: [],
    tactics: {
      pace: 50,
      threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 0, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true },
    staffIds: [],
    draftPickIds: [],
    phase: 'competitive',
    aiPersonality: 'balanced',
    wins: 0,
    losses: 0,
  }));
  return {
    id: 'calibration-league',
    name: 'Calibration League',
    currentSeason: 2026,
    season: {
      id: '2026-27',
      year: 2026,
      currentDate: '2026-10-20', // 開幕日前一天；simulateUntil 從隔天開始推進
      phase: 'regular',
      standings: {},
      championTeamId: null,
      awards: [],
    },
    teams,
    players,
    prospects: [],
    picks: [],
    staff: [],
    games: [],
    transactions: [],
    history: [],
    userTeamId: 'LAL',
    seed: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
  };
}

function runSeason(players: Player[], seed: number): SeasonResult {
  const league = buildLeague(players);
  const t0 = performance.now();
  league.games = generateSchedule(2026, createRng(seed));
  const t1 = performance.now();
  const { played } = simulateUntil(league, BALANCE.schedule.seasonEnd, createRng(seed * 7919 + 101));
  const t2 = performance.now();
  if (played.length !== 1230) throw new Error(`種子 ${seed}：只打了 ${played.length} 場，應為 1230 場`);

  const avg = leagueAverages(played);
  const lines = aggregateSeasonStats(played, players);
  const nameById = new Map(players.map((p) => [p.id, p.name]));
  const top = (key: 'ppg' | 'rpg' | 'apg') =>
    sortLeaders(lines, key, 10).map((l) => ({
      name: nameById.get(l.playerId) ?? l.playerId,
      teamId: l.teamId,
      value: Math.round(l[key] * 10) / 10,
    }));
  const ppgLeaders = sortLeaders(lines, 'ppg');
  return {
    seed,
    games: played.length,
    simSeconds: Math.round(((t2 - t1) / 1000) * 10) / 10,
    scheduleSeconds: Math.round(((t1 - t0) / 1000) * 10) / 10,
    avg,
    scoringLeaderPpg: Math.round((ppgLeaders[0]?.ppg ?? 0) * 10) / 10,
    count20: lines.filter((l) => l.ppg >= 20).length,
    rebLeaderRpg: Math.round((sortLeaders(lines, 'rpg')[0]?.rpg ?? 0) * 10) / 10,
    astLeaderApg: Math.round((sortLeaders(lines, 'apg')[0]?.apg ?? 0) * 10) / 10,
    top10: { ppg: top('ppg'), rpg: top('rpg'), apg: top('apg') },
  };
}

function fmt(n: number, digits = 1): string {
  return n.toFixed(digits);
}

function inRange(v: number, [lo, hi]: readonly [number, number]): boolean {
  return v >= lo && v <= hi;
}

function main(): void {
  const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const runSeeds = seeds.length > 0 ? seeds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${runSeeds.join(', ')}`);

  const results: SeasonResult[] = [];
  for (const seed of runSeeds) {
    const r = runSeason(players, seed);
    results.push(r);
    console.log(
      `季 seed=${seed}：模擬 ${fmt(r.simSeconds)} 秒（賽程 ${fmt(r.scheduleSeconds)} 秒）｜` +
      `得分 ${fmt(r.avg.pts)}｜FG% ${(r.avg.fgPct * 100).toFixed(1)}%｜三分出手 ${fmt(r.avg.threeAtt)}｜` +
      `罰球 ${(r.avg.ftPct * 100).toFixed(1)}%｜籃板 ${fmt(r.avg.reb)}｜得分王 ${fmt(r.scoringLeaderPpg)}`,
    );
  }

  // 10 季平均（各季先算平均再平均；指標皆為每隊每場，故等權平均即為聯盟平均）
  const n = results.length;
  const mean = (f: (r: SeasonResult) => number) =>
    Math.round((results.reduce((s, r) => s + f(r), 0) / n) * 10) / 10;
  const meanPct = (f: (r: SeasonResult) => number) =>
    Math.round((results.reduce((s, r) => s + f(r), 0) / n) * 1000) / 10;
  const rows: Array<[string, number, readonly [number, number], string]> = [
    ['得分', mean((r) => r.avg.pts), TARGETS.pts, '分'],
    ['回合', mean((r) => r.avg.poss), TARGETS.poss, ''],
    ['FG%', meanPct((r) => r.avg.fgPct), [45, 48], '%'],
    ['三分出手', mean((r) => r.avg.threeAtt), TARGETS.threeAtt, '次'],
    ['三分命中率', meanPct((r) => r.avg.threePct), [34, 37], '%'],
    ['罰球命中率', meanPct((r) => r.avg.ftPct), [76, 80], '%'],
    ['籃板', mean((r) => r.avg.reb), TARGETS.reb, '個'],
    ['助攻', mean((r) => r.avg.ast), TARGETS.ast, '次'],
    ['失誤', mean((r) => r.avg.tov), TARGETS.tov, '次'],
    ['抄截', mean((r) => r.avg.stl), TARGETS.stl, '次'],
    ['阻攻', mean((r) => r.avg.blk), TARGETS.blk, '次'],
    ['得分王', mean((r) => r.scoringLeaderPpg), TARGETS.scoringLeader, '分'],
    ['20+ 分球員', mean((r) => r.count20), TARGETS.count20, '人'],
    ['籃板王', mean((r) => r.rebLeaderRpg), TARGETS.rebLeader, '個'],
    ['助攻王', mean((r) => r.astLeaderApg), TARGETS.astLeader, '次'],
  ];
  console.log(`\n=== ${n} 季平均 vs 目標（聯盟平均每隊每場）===`);
  for (const [label, v, [lo, hi], unit] of rows) {
    const ok = inRange(v, [lo, hi]);
    console.log(`${label.padEnd(6, ' ')} ${fmt(v)}${unit}　目標 ${lo}–${hi}${unit}　${ok ? 'OK' : '超出'}`);
  }
  const avgSim = mean((r) => r.simSeconds);
  console.log(`\n整季模擬耗時平均 ${fmt(avgSim)} 秒（1230 場；不含賽程產生，賽程平均 ${fmt(mean((r) => r.scheduleSeconds))} 秒）`);

  // 中位數季：以聯盟平均得分排序取中間（偶數季取下中位數）
  const byPts = [...results].sort((a, b) => a.avg.pts - b.avg.pts);
  const median = byPts[Math.floor((byPts.length - 1) / 2)];
  console.log(`中位數季：seed=${median.seed}（得分 ${fmt(median.avg.pts)}）`);

  writeFileSync(
    'scripts/calibration-results.json',
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        seeds: runSeeds,
        balanceSim: BALANCE.sim,
        targets: TARGETS,
        meanSimSeconds: avgSim,
        medianSeed: median.seed,
        seasons: results,
        averages: Object.fromEntries(rows.map(([label, v]) => [label, v])),
      },
      null,
      2,
    ),
  );
  console.log('結果已寫入 scripts/calibration-results.json');
}

main();
