/**
 * 階段 7 第二輪修正（7c）季後賽 100 個不同例行賽季模擬：種子勝率、奪冠分布、
 * 實力排名勝率表（有傷病／無傷病各一份）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7c-playoff-100-run.ts [--frozen-seeds 1,2,...] [--start-seed 1001] [--out scripts/phase7c-playoff-100-results.json]
 * 預設：凍結例行賽種子 1–100（100 個不同例行賽季）、每凍結每組各 1 次、
 * 季後賽種子 1001、輸出 scripts/phase7c-playoff-100-results.json
 * （100 凍結 × 2 組 × 1 次 ＝ 200 次季後賽）。
 *
 * 做法（不改 src/lib 任何邏輯；兩組對照只在腳本內以執行期設定開關傷病）：
 * 1. 凍結例行賽：與 7b 腳本同一條路（開季裁員 → 產生賽程 → 明星賽週前 →
 *    明星賽 → 打到 seasonEnd），每日鉤子只做傷病（applyGameInjuries＋
 *    advanceInjuries），不做交易；凍結結束時帶傷球員會帶著傷進季後賽。
 *    凍結聯盟的 userTeamId 設為 ''（中性），避免 LAL 隊球員因「玩家隊
 *    預設不帶傷上陣」而在重複模擬中系統性吃虧。
 *    與 7b 的差別：7b 只凍結 2 個例行賽季、每組每凍結 100 次——種子與實力
 *    倒掛佔一半（16 組首輪對戰中 8 組負差距），數字不能用；7c 改為 100 個
 *    不同的例行賽季、每季各跑一次，每個例行賽季的種子－強度關係皆不同，
 *    合併後倒掛被平均掉。
 * 2. 單次季後賽：每凍結一次以輕量複本跑完整季後賽流程（simulatePlayIn →
 *    套用傷病 → 逐日推進 → createBracket → runBracketRound 逐輪 → 每輪套用
 *    傷病＋逐日推進＋輪間空檔推進，與 runFullSeason 的季後賽段同一條路、
 *    同一 RNG 消耗順序）。複本只深拷貝 players（＋獨立 season／history／
 *    injuryNotices／DPE），teams／games 共用唯讀；跑完以指紋比對確認凍結
 *    聯盟未被改動。
 * 3. 兩組對照（同一批凍結例行賽季，配對比較）：
 *    - withInjuries：現行引擎原樣（傷病全開、帶傷上陣扣減 −6／20 分鐘上限／惡化 20%）。
 *    - noInjuries：複本球員傷病全清＋執行期把 BALANCE.injury.basePerGame 設 0
 *      （比賽中不再產生新傷；帶傷上陣／惡化亦無從發生）。跑完還原。
 *    7b 的 halfPenalty／carryoverOnly 診斷組 7c 不跑（結論已定：扣減 −6→−3
 *    幾乎無效、季後賽中新傷只吃掉高種子約 2 個百分點；見 phase7-design.md §11.10）。
 * 4. 實力排名勝率表：每凍結季以輪替前 8 人平均 Overall 為強度，東／西區各種子
 *    1–10 名球隊按強度排實力名次（1 最強）；系列賽勝率另按實力名次對戰彙總
 *    （鍵如 S1vS8，S＝實力名次），與種子對戰表並列——種子與實力倒掛時，
 *    實力表才是「強隊應贏幾成」的正確對照。
 * 5. 統計：各種子對戰系列賽勝率（Wilson 95% 區間）、各種子奪冠分布、實力
 *    排名對戰勝率、季後賽 vs 例行賽平均、傷病統計。
 *
 * 決定性：凍結種子、季後賽種子固定 → 結果完全相同（generatedAt 與 timing
 * 欄位除外）；可用同一指令跑兩次、比對 JSON 驗證。
 * 速度：凍結一季例行賽約 8 秒（100 季約 13 分鐘）；每次季後賽約 0.5 秒
 * （200 次約 2 分鐘）；合計約 15 分鐘。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { BALANCE } from '../src/config.ts';
import { createRng, type Rng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { generateSchedule, scheduleDatesForYear } from '../src/lib/schedule.ts';
import { addDays, applySimulatedGames, simulateUntil } from '../src/lib/season.ts';
import { simulateAllStarGame } from '../src/lib/allstar.ts';
import {
  createBracket,
  runBracketRound,
  simulatePlayIn,
  type PlayoffBracket,
  type PlayoffRound,
} from '../src/lib/playoffs.ts';
import { leagueAverages } from '../src/lib/seasonStats.ts';
import { computeStandings, rankConference } from '../src/lib/standings.ts';
import { enforceOpeningDayRosters } from '../src/lib/offseason.ts';
import {
  advanceInjuries,
  applyGameInjuries,
  teamsPlayedOn,
  type GameInjury,
} from '../src/lib/injuries.ts';
import type { Game, League, Player } from '../src/types.ts';

// ------------------------------------------------------------------ 型別

type Avg = { pts: number; poss: number; fgPct: number; threeAtt: number; threePct: number };

type GroupName = 'withInjuries' | 'noInjuries';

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
  /** 7c：實力名次對戰（東／西區種子 1–10 名按輪替前 8 人均值排出的強度名次，1 最強） */
  highStrength: number;
  lowStrength: number;
  winnerStrength: number;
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
  injuryEvents: number;
  injuryMinor: number;
  injuryModerate: number;
  injuryMajor: number;
  injuryWorsened: number;
  injuryStarEvents: number;
}

interface MatchupStat {
  series: number;
  highSeedWins: number;
  highSeedWinPct: number;
  wilson95: [number, number];
}

interface InjuryStats {
  totalEvents: number;
  games: number;
  eventsPerGame: number;
  eventsPer100PlayerGames: number;
  minor: number;
  moderate: number;
  major: number;
  worsened: number;
  starEvents: number;
  /** 各種子每出賽一輪系列賽平均受傷人次（附加賽除外） */
  eventsPerSeriesPlayedBySeed: Record<string, number>;
  seriesPlayedBySeed: Record<string, number>;
}

interface GroupFrozenStats {
  regularSeed: number;
  repeats: number;
  firstRound: Record<string, MatchupStat>;
  laterRounds: Record<string, Record<string, MatchupStat>>;
  allRounds: Record<string, MatchupStat>;
  /** 7c：首輪按實力名次對戰的勝率表（鍵 S1vS8，S＝實力名次） */
  firstRoundByStrength: Record<string, MatchupStat>;
  /** 7c：全部輪次按實力名次對戰的勝率表 */
  allRoundsByStrength: Record<string, MatchupStat>;
  seedChampionships: Record<string, number>;
  playoffAvgMean: Avg;
  playoffGamesPerRepeatMean: number;
  gamesPerSeriesMean: number;
  seriesLength: Record<string, number>;
  injuries: InjuryStats;
  championSeedMean: number;
}

interface FrozenSeasonInfo {
  regularSeed: number;
  season: number;
  standings: Array<{
    teamId: string;
    conference: string;
    seed: number;
    wins: number;
    losses: number;
    winPct: number;
    netRating: number;
    top8AvgOverall: number;
  }>;
  seed1: Array<{ teamId: string; wins: number; netRating: number; top8AvgOverall: number }>;
  avg: Avg;
  /** 首輪四組對戰的輪替前 8 人平均 Overall 差距（高種子 − 低種子，東／西區各一） */
  matchupStrengthGap: Record<string, { east: number; west: number }>;
  /** 7c：每隊實力名次（東／西區種子 1–10 名按輪替前 8 人均值排序，1 最強） */
  strengthRanks: Array<{ teamId: string; conference: string; seed: number; top8AvgOverall: number; strengthRank: number }>;
  regularSeasonInjuries: {
    incidents: number;
    perGame: number;
    per100PlayerGames: number;
    bySeverity: { minor: number; moderate: number; major: number };
    injuredAtFreeze: {
      count: number;
      top8Count: number;
      players: Array<{
        playerId: string;
        teamId: string;
        overall: number;
        severity: string;
        expectedReturnOn: string | null;
        isSeasonEnding: boolean;
      }>;
    };
  };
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

/** Wilson 95% 信賴區間（百分比，1 位小數） */
function wilson95(wins: number, n: number): [number, number] {
  if (n === 0) return [0, 0];
  const z = 1.96;
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [
    round1(Math.max(0, (centre - half) / denom) * 100),
    round1(Math.min(1, (centre + half) / denom) * 100),
  ];
}

const pct = (w: number, n: number): number => (n === 0 ? 0 : round1((w / n) * 100));

function matchupTable(list: SeriesRow[], byStrength = false): Record<string, MatchupStat> {
  const agg = new Map<string, { n: number; w: number }>();
  for (const s of list) {
    const k = byStrength ? `S${s.highStrength}vS${s.lowStrength}` : `${s.highSeed}v${s.lowSeed}`;
    const a = agg.get(k) ?? { n: 0, w: 0 };
    a.n += 1;
    if (byStrength ? s.winnerStrength === s.highStrength : s.winnerSeed === s.highSeed) a.w += 1;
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

/** 聯盟指紋（防呆）：季後賽函式只讀凍結聯盟、不寫回；跑完後指紋須與跑前一致 */
function leagueFingerprint(league: League): string {
  const regular = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
  let scoreSum = 0;
  for (const g of regular) scoreSum += (g.homeScore ?? 0) + (g.awayScore ?? 0);
  return JSON.stringify({
    games: league.games.length,
    finalRegular: regular.filter((g) => g.status === 'final').length,
    scoreSum,
    currentDate: league.season.currentDate,
    injured: league.players.filter((p) => p.injury != null).length,
  });
}

function parseArgs(): { repeats: number; frozenSeeds: number[]; startSeed: number; out: string; groups: GroupName[] } {
  const args = process.argv.slice(2);
  const get = (name: string, fallback: string): string => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
  };
  const repeats = Number(get('--repeats', '1'));
  const frozenSeeds = get('--frozen-seeds', Array.from({ length: 100 }, (_, i) => i + 1).join(','))
    .split(',')
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const startSeed = Number(get('--start-seed', '1001'));
  const out = get('--out', 'scripts/phase7c-playoff-100-results.json');
  const groups = get('--groups', 'withInjuries,noInjuries')
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is GroupName => (['withInjuries', 'noInjuries'] as const).includes(s as GroupName));
  if (!Number.isInteger(repeats) || repeats < 1) throw new Error(`--repeats 須為 ≥1 的整數`);
  if (frozenSeeds.length === 0) throw new Error('--frozen-seeds 須至少給一個正整數種子');
  if (!Number.isInteger(startSeed) || startSeed < 1) throw new Error('--start-seed 須為 ≥1 的整數');
  if (groups.length === 0) throw new Error('--groups 須至少給一個有效組別');
  return { repeats, frozenSeeds, startSeed, out, groups };
}

// ------------------------------------------------------------------ 凍結例行賽

function freezeRegularSeason(regularSeed: number): { league: League; info: FrozenSeasonInfo } {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(players, { seed: regularSeed });
  // 中性設定：userTeamId 設空字串，不讓任何一隊被視為玩家隊
  // （decidePlayThroughInjury：玩家隊預設不帶傷上陣；重複模擬須中性）。
  league.userTeamId = '';
  league.season.phase = 'regular';
  enforceOpeningDayRosters(league);

  const rngReg = createRng(regularSeed);
  const season = league.currentSeason;
  const dates = scheduleDatesForYear(season);
  league.games = generateSchedule(season, rngReg);

  // 例行賽傷病統計（onDay 收集到的比賽中受傷判定命中次數）
  const regInjuries: GameInjury[] = [];
  const onDay = (date: string, dayPlayed?: Game[], dayInjuries?: GameInjury[]): void => {
    if (dayInjuries && dayInjuries.length > 0) {
      applyGameInjuries(league, dayInjuries, date);
      regInjuries.push(...dayInjuries);
    }
    advanceInjuries(league, date, rngReg, { gamesToday: teamsPlayedOn(dayPlayed ?? [], date) });
  };
  let step = simulateUntil(league, addDays(dates.allStarBreakStart, -1), rngReg, undefined, onDay);
  applySimulatedGames(league, step.played, step.lastDate);
  const allStar = simulateAllStarGame(league, rngReg);
  applySimulatedGames(league, [allStar.game], allStar.date);
  step = simulateUntil(league, dates.seasonEnd, rngReg, undefined, onDay);
  applySimulatedGames(league, step.played, step.lastDate);

  const regularGames: Game[] = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
  const finalRegular = regularGames.filter((g) => g.status === 'final');
  if (finalRegular.length !== 1230) {
    throw new Error(`例行賽只打了 ${finalRegular.length} 場，應為 1230 場`);
  }
  const teamIds = league.teams.map((t) => t.id);
  const meta = league.teams.map((t) => ({ id: t.id, conference: t.conference, division: t.division }));
  const standings = rankConference(computeStandings(regularGames, teamIds), regularGames, meta);
  const regularAvg = toAvg(leagueAverages(regularGames));

  const pf = new Map<string, number>();
  const pa = new Map<string, number>();
  for (const g of finalRegular) {
    pf.set(g.homeTeamId, (pf.get(g.homeTeamId) ?? 0) + (g.homeScore ?? 0));
    pa.set(g.homeTeamId, (pa.get(g.homeTeamId) ?? 0) + (g.awayScore ?? 0));
    pf.set(g.awayTeamId, (pf.get(g.awayTeamId) ?? 0) + (g.awayScore ?? 0));
    pa.set(g.awayTeamId, (pa.get(g.awayTeamId) ?? 0) + (g.homeScore ?? 0));
  }
  // 輪替前 8 人平均 Overall（依 Overall 取前 8 名，強度代理指標，供種子－強度倒掛檢查）
  const top8Of = (teamId: string): number => {
    const top = league.players
      .filter((p) => p.teamId === teamId)
      .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1))
      .slice(0, 8);
    return round2(top.reduce((s, p) => s + p.overall, 0) / top.length);
  };
  const standingsSnapshot = standings.map((r) => ({
    teamId: r.teamId,
    conference: meta.find((m) => m.id === r.teamId)!.conference,
    seed: r.seed,
    wins: r.wins,
    losses: r.losses,
    winPct: round2(r.winPct),
    netRating: round2(((pf.get(r.teamId) ?? 0) - (pa.get(r.teamId) ?? 0)) / 82),
    top8AvgOverall: top8Of(r.teamId),
  }));
  const seedOfTeam = new Map(standingsSnapshot.map((r) => [r.teamId, r.seed]));
  const gapFor = (high: number, low: number, conf: string): number => {
    const h = standingsSnapshot.find((r) => r.conference === conf && r.seed === high)!;
    const l = standingsSnapshot.find((r) => r.conference === conf && r.seed === low)!;
    return round2(h.top8AvgOverall - l.top8AvgOverall);
  };
  const matchupStrengthGap: FrozenSeasonInfo['matchupStrengthGap'] = {
    '1v8': { east: gapFor(1, 8, 'East'), west: gapFor(1, 8, 'West') },
    '2v7': { east: gapFor(2, 7, 'East'), west: gapFor(2, 7, 'West') },
    '3v6': { east: gapFor(3, 6, 'East'), west: gapFor(3, 6, 'West') },
    '4v5': { east: gapFor(4, 5, 'East'), west: gapFor(4, 5, 'West') },
  };

  // 7c：實力名次——東／西區各種子 1–10 名球隊按輪替前 8 人均值排序（1 最強）。
  // 附加賽後才知哪 8 隊進季後賽，故名次以 10 隊為範圍（9–10 名也可能進季後賽）。
  const strengthRanks: FrozenSeasonInfo['strengthRanks'] = [];
  for (const conf of ['East', 'West'] as const) {
    const ranked = standingsSnapshot
      .filter((r) => r.conference === conf && r.seed <= 10)
      .sort((a, b) => b.top8AvgOverall - a.top8AvgOverall || a.seed - b.seed);
    ranked.forEach((r, i) => strengthRanks.push({
      teamId: r.teamId, conference: conf, seed: r.seed,
      top8AvgOverall: r.top8AvgOverall, strengthRank: i + 1,
    }));
  }

  const bySeverity = { minor: 0, moderate: 0, major: 0 };
  for (const gi of regInjuries) bySeverity[gi.injury.severity] += 1;
  // 凍結結束時仍帶傷者（帶進季後賽的傷病）
  const top8Ids = new Set<string>();
  for (const t of league.teams) {
    for (const p of league.players
      .filter((x) => x.teamId === t.id)
      .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1))
      .slice(0, 8)) {
      top8Ids.add(p.id);
    }
  }
  const injuredAtFreeze = league.players
    .filter((p) => p.injury != null)
    .map((p) => ({
      playerId: p.id,
      teamId: p.teamId ?? '',
      overall: p.overall,
      severity: p.injury!.severity,
      expectedReturnOn: p.injury!.expectedReturnOn,
      isSeasonEnding: p.injury!.isSeasonEnding,
    }))
    .sort((a, b) => b.overall - a.overall || (a.playerId < b.playerId ? -1 : 1));

  const info: FrozenSeasonInfo = {
    regularSeed,
    season,
    standings: standingsSnapshot,
    seed1: standingsSnapshot
      .filter((r) => r.seed === 1)
      .map((r) => ({ teamId: r.teamId, wins: r.wins, netRating: r.netRating, top8AvgOverall: r.top8AvgOverall })),
    avg: regularAvg,
    matchupStrengthGap,
    strengthRanks,
    regularSeasonInjuries: {
      incidents: regInjuries.length,
      perGame: round2(regInjuries.length / 1230),
      // 例行賽輪替 10 人／隊、每場 20 人次抽傷
      per100PlayerGames: round2((regInjuries.length / (1230 * 20)) * 100),
      bySeverity,
      injuredAtFreeze: {
        count: injuredAtFreeze.length,
        top8Count: injuredAtFreeze.filter((x) => top8Ids.has(x.playerId)).length,
        players: injuredAtFreeze,
      },
    },
  };
  void seedOfTeam;
  return { league, info };
}

// ------------------------------------------------------------------ 單次季後賽（輕量複本＋完整季後賽流程）

function cloneLeagueForRepeat(frozen: League, clearInjuries: boolean): League {
  const players = structuredClone(frozen.players);
  if (clearInjuries) {
    for (const p of players) {
      p.injury = null;
      p.health = 'healthy';
    }
  }
  return {
    ...frozen,
    players,
    season: { ...frozen.season },
    history: [],
    injuryNotices: [],
    disabledPlayerExceptions: [],
  };
}

/** 逐日推進傷病（from–to 含兩端；from > to 時不做事） */
function advanceDays(league: League, from: string, to: string, rng: Rng): void {
  let d = from;
  while (d <= to) {
    advanceInjuries(league, d, rng);
    d = addDays(d, 1);
  }
}

function runOnePostseason(
  frozen: League,
  rng: Rng,
  repeat: number,
  seed: number,
  offsetDays: number,
  clearInjuries: boolean,
  /** 7c：teamId → 實力名次（本凍結季，見 freezeRegularSeason） */
  strengthRankOf: Map<string, number>,
): { repeatRow: RepeatRow; seriesRows: SeriesRow[] } {
  const league = cloneLeagueForRepeat(frozen, clearInjuries);
  const overallOf = new Map(frozen.players.map((p) => [p.id, p.overall]));
  const baseStart = addDays(frozen.season.currentDate, 1); // 例行賽結束日＋1
  const playInStart = addDays(baseStart, offsetDays);
  // 平移空檔日的傷病推進（凍結帶傷者在此窗口內復出）
  advanceDays(league, baseStart, addDays(playInStart, -1), rng);

  const playIn = simulatePlayIn(league, rng, { startDate: playInStart });
  const allInjuries: GameInjury[] = [...playIn.injuries];
  const playInLast = playIn.games.map((g) => g.date).sort().at(-1)!;
  if (playIn.injuries.length > 0) applyGameInjuries(league, playIn.injuries, playInLast);
  for (const d of [...new Set(playIn.games.map((g) => g.date))].sort()) {
    advanceInjuries(league, d, rng, { gamesToday: teamsPlayedOn(playIn.games, d) });
  }
  // currentDate 推到附加賽最後一日（與 runFullSeason 的 applySimulatedGames 同義），
  // createBracket 的下一輪開打日＝附加賽最後一日＋1。
  league.season.currentDate = playInLast;
  const bracket = createBracket(league, playIn, rng);
  advanceDays(league, addDays(playInLast, 1), addDays(bracket.nextStartDate, -1), rng);

  const seedOf = new Map<string, number>();
  for (const conf of ['east', 'west'] as const) {
    for (const [s, tid] of Object.entries(bracket.seeds[conf])) seedOf.set(tid, Number(s));
  }
  const seriesRows: SeriesRow[] = [];
  const playoffGames: Game[] = [];
  // 各種子出賽系列賽次數與受傷人次（附加賽除外）
  const seriesPlayedBySeed = new Map<number, number>();
  const eventsBySeed = new Map<number, number>();
  const pushSeries = (
    s: { round: PlayoffRound; homeTeamId: string; awayTeamId: string; homeWins: number; awayWins: number; winnerTeamId: string; games: Game[]; injuries: GameInjury[] },
    conference: 'East' | 'West' | 'Finals',
  ): void => {
    const hs = seedOf.get(s.homeTeamId)!;
    const ls = seedOf.get(s.awayTeamId)!;
    const highSeed = Math.min(hs, ls);
    const lowSeed = Math.max(hs, ls);
    const hStr = strengthRankOf.get(s.homeTeamId)!;
    const lStr = strengthRankOf.get(s.awayTeamId)!;
    const highStrength = Math.min(hStr, lStr);
    const lowStrength = Math.max(hStr, lStr);
    seriesRows.push({
      repeat,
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
      highStrength,
      lowStrength,
      winnerStrength: strengthRankOf.get(s.winnerTeamId)!,
    });
    seriesPlayedBySeed.set(hs, (seriesPlayedBySeed.get(hs) ?? 0) + 1);
    seriesPlayedBySeed.set(ls, (seriesPlayedBySeed.get(ls) ?? 0) + 1);
    for (const gi of s.injuries) {
      const sd = seedOf.get(gi.teamId);
      if (sd !== undefined) eventsBySeed.set(sd, (eventsBySeed.get(sd) ?? 0) + 1);
    }
    allInjuries.push(...s.injuries);
  };

  const rounds: PlayoffRound[] = ['firstRound', 'conferenceSemis', 'conferenceFinals', 'finals'];
  let finalsBracket: PlayoffBracket | null = null;
  for (const round of rounds) {
    const series = runBracketRound(league, bracket, round, rng);
    const games = series.flatMap((s) => s.games);
    playoffGames.push(...games);
    const roundLast = games.map((g) => g.date).sort().at(-1)!;
    const roundInjuries = series.flatMap((s) => s.injuries);
    if (roundInjuries.length > 0) applyGameInjuries(league, roundInjuries, roundLast);
    for (const d of [...new Set(games.map((g) => g.date))].sort()) {
      advanceInjuries(league, d, rng, { gamesToday: teamsPlayedOn(games, d) });
    }
    if (round === 'finals') {
      finalsBracket = {
        season: bracket.season,
        east: bracket.east,
        west: bracket.west,
        finals: bracket.finals,
        championTeamId: bracket.championTeamId ?? '',
        runnerUpTeamId: bracket.runnerUpTeamId ?? '',
        fmvpPlayerId: bracket.fmvpPlayerId ?? '',
        seeds: bracket.seeds,
      };
    } else {
      // 輪間空檔日推進（與 runFullSeason 同一條路）
      advanceDays(league, addDays(roundLast, 1), addDays(bracket.nextStartDate, -1), rng);
    }
    for (const s of series) {
      const conf: 'East' | 'West' | 'Finals' =
        round === 'finals' ? 'Finals' : bracket.east.includes(s) ? 'East' : 'West';
      pushSeries(s, conf);
    }
  }
  if (!finalsBracket) throw new Error('季後賽失敗：總冠軍賽未完成');
  const fb = finalsBracket as PlayoffBracket;

  const bySeverity = { minor: 0, moderate: 0, major: 0 };
  let worsened = 0;
  let starEvents = 0;
  for (const gi of allInjuries) {
    bySeverity[gi.injury.severity] += 1;
    if (gi.worsened) worsened += 1;
    if ((overallOf.get(gi.playerId) ?? 0) >= 85) starEvents += 1;
  }
  const totalGames = playIn.games.length + playoffGames.length;
  const repeatRow: RepeatRow = {
    repeat,
    seed,
    champion: fb.championTeamId,
    championSeed: seedOf.get(fb.championTeamId)!,
    runnerUp: fb.runnerUpTeamId,
    fmvp: fb.fmvpPlayerId,
    playoffGames: playoffGames.length,
    playoffAvg: toAvg(leagueAverages(playoffGames)),
    playInSeeds: playIn.seeds,
    injuryEvents: allInjuries.length,
    injuryMinor: bySeverity.minor,
    injuryModerate: bySeverity.moderate,
    injuryMajor: bySeverity.major,
    injuryWorsened: worsened,
    injuryStarEvents: starEvents,
  };
  // 供分組彙總用的附帶統計（掛在 repeatRow 之外、由呼叫端讀取）
  (repeatRow as unknown as Record<string, unknown>).__seriesPlayedBySeed = Object.fromEntries(seriesPlayedBySeed);
  (repeatRow as unknown as Record<string, unknown>).__eventsBySeed = Object.fromEntries(eventsBySeed);
  (repeatRow as unknown as Record<string, unknown>).__totalGamesInclPlayIn = totalGames;
  return { repeatRow, seriesRows };
}

// ------------------------------------------------------------------ 分組彙總

function summarizeGroup(
  regularSeed: number,
  repeats: RepeatRow[],
  series: SeriesRow[],
): GroupFrozenStats {
  const firstRound = matchupTable(series.filter((s) => s.round === 'firstRound'));
  const laterRounds: Record<string, Record<string, MatchupStat>> = {};
  for (const round of ['conferenceSemis', 'conferenceFinals', 'finals'] as const) {
    laterRounds[round] = matchupTable(series.filter((s) => s.round === round));
  }
  const seedChampionships: Record<string, number> = {};
  for (const r of repeats) {
    const k = String(r.championSeed);
    seedChampionships[k] = (seedChampionships[k] ?? 0) + 1;
  }
  const meanAvg = (key: keyof Avg): number =>
    round1(repeats.reduce((s, r) => s + r.playoffAvg[key], 0) / repeats.length);
  const playoffAvgMean: Avg = {
    pts: meanAvg('pts'),
    poss: meanAvg('poss'),
    fgPct: meanAvg('fgPct'),
    threeAtt: meanAvg('threeAtt'),
    threePct: meanAvg('threePct'),
  };
  const gamesPerSeries = series.map((s) => {
    const [a, b] = s.games.split('-').map(Number);
    return a + b;
  });
  const seriesLength: Record<string, number> = {};
  for (const n of gamesPerSeries) seriesLength[String(n)] = (seriesLength[String(n)] ?? 0) + 1;

  // 傷病彙總（附加賽＋季後賽；每場 16 人次抽傷：輪替 8 人／隊）
  const totalEvents = repeats.reduce((s, r) => s + r.injuryEvents, 0);
  const totalGames = repeats.reduce(
    (s, r) => s + ((r as unknown as Record<string, unknown>).__totalGamesInclPlayIn as number),
    0,
  );
  const seriesPlayedBySeed: Record<string, number> = {};
  const eventsBySeed: Record<string, number> = {};
  for (const r of repeats) {
    const sp = (r as unknown as Record<string, unknown>).__seriesPlayedBySeed as Record<string, number>;
    const ev = (r as unknown as Record<string, unknown>).__eventsBySeed as Record<string, number>;
    for (const [k, v] of Object.entries(sp)) seriesPlayedBySeed[k] = (seriesPlayedBySeed[k] ?? 0) + v;
    for (const [k, v] of Object.entries(ev)) eventsBySeed[k] = (eventsBySeed[k] ?? 0) + v;
  }
  const eventsPerSeriesPlayedBySeed: Record<string, number> = {};
  for (const k of Object.keys(seriesPlayedBySeed).sort((a, b) => Number(a) - Number(b))) {
    eventsPerSeriesPlayedBySeed[k] = round2((eventsBySeed[k] ?? 0) / seriesPlayedBySeed[k]);
  }
  const injuries: InjuryStats = {
    totalEvents,
    games: totalGames,
    eventsPerGame: round2(totalEvents / totalGames),
    eventsPer100PlayerGames: round2((totalEvents / (totalGames * 16)) * 100),
    minor: repeats.reduce((s, r) => s + r.injuryMinor, 0),
    moderate: repeats.reduce((s, r) => s + r.injuryModerate, 0),
    major: repeats.reduce((s, r) => s + r.injuryMajor, 0),
    worsened: repeats.reduce((s, r) => s + r.injuryWorsened, 0),
    starEvents: repeats.reduce((s, r) => s + r.injuryStarEvents, 0),
    eventsPerSeriesPlayedBySeed,
    seriesPlayedBySeed,
  };
  return {
    regularSeed,
    repeats: repeats.length,
    firstRound,
    laterRounds,
    allRounds: matchupTable(series),
    firstRoundByStrength: matchupTable(series.filter((s) => s.round === 'firstRound'), true),
    allRoundsByStrength: matchupTable(series, true),
    seedChampionships,
    playoffAvgMean,
    playoffGamesPerRepeatMean: round1(repeats.reduce((s, r) => s + r.playoffGames, 0) / repeats.length),
    gamesPerSeriesMean: round1(gamesPerSeries.reduce((a, b) => a + b, 0) / gamesPerSeries.length),
    seriesLength,
    injuries,
    championSeedMean: round2(repeats.reduce((s, r) => s + r.championSeed, 0) / repeats.length),
  };
}

// ------------------------------------------------------------------ 主流程

function main(): void {
  const { repeats, frozenSeeds, startSeed, out, groups: argGroups } = parseArgs();
  const playoffSeeds = Array.from({ length: repeats }, (_, i) => startSeed + i);
  const tAll = performance.now();
  let gitCommit = 'unknown';
  try {
    gitCommit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    gitCommit = 'unknown';
  }
  const groups: GroupName[] = argGroups;
  const originalBasePerGame = BALANCE.injury.basePerGame;
  const originalRatingPenalty = (BALANCE.injury as unknown as { playThrough: { ratingPenalty: number } }).playThrough.ratingPenalty;
  console.log(
    `7c 季後賽 100 個不同例行賽季模擬：凍結例行賽 ${frozenSeeds.length} 季（種子 ${frozenSeeds[0]}–${frozenSeeds[frozenSeeds.length - 1]}）；每組每凍結 ${repeats} 次` +
      `（季後賽種子 ${playoffSeeds[0]}–${playoffSeeds[playoffSeeds.length - 1]}）；` +
      `組別 ${groups.join('／')}，共 ${frozenSeeds.length * groups.length * repeats} 次季後賽`,
  );
  console.log(`現行設定：basePerGame=${originalBasePerGame}、playThrough.ratingPenalty=${originalRatingPenalty}／minutesCap=${BALANCE.injury.playThrough.minutesCap}／worsenProbPerGame=${BALANCE.injury.playThrough.worsenProbPerGame}`);

  const frozenInfos: FrozenSeasonInfo[] = [];
  const groupData: Record<GroupName, { perFrozen: GroupFrozenStats[]; repeats: RepeatRow[]; series: SeriesRow[] }> = {
    withInjuries: { perFrozen: [], repeats: [], series: [] },
    noInjuries: { perFrozen: [], repeats: [], series: [] },
  };

  try {
    for (const regularSeed of frozenSeeds) {
      const tReg = performance.now();
      const { league: frozen, info } = freezeRegularSeason(regularSeed);
      frozenInfos.push(info);
      const regSeconds = round1((performance.now() - tReg) / 1000);
      console.log(
        `凍結例行賽 ${info.season}-${String(info.season + 1).slice(2)}（種子 ${regularSeed}，${regSeconds} 秒）：1230 場；` +
          `第 1 種子 ${info.seed1.map((r) => `${r.teamId} ${r.wins} 勝（淨勝分 +${r.netRating}、前 8 人均值 ${r.top8AvgOverall}）`).join('／')}；` +
          `例行賽傷病 ${info.regularSeasonInjuries.incidents} 人次（${info.regularSeasonInjuries.perGame}／場）；` +
          `凍結帶傷 ${info.regularSeasonInjuries.injuredAtFreeze.count} 人（其中輪替前 8 人 ${info.regularSeasonInjuries.injuredAtFreeze.top8Count} 人）`,
      );
      console.log(
        `  首輪強度差距（前 8 人均值，高 − 低）：1v8 東 ${info.matchupStrengthGap['1v8'].east}／西 ${info.matchupStrengthGap['1v8'].west}；` +
          `2v7 東 ${info.matchupStrengthGap['2v7'].east}／西 ${info.matchupStrengthGap['2v7'].west}；` +
          `3v6 東 ${info.matchupStrengthGap['3v6'].east}／西 ${info.matchupStrengthGap['3v6'].west}；` +
          `4v5 東 ${info.matchupStrengthGap['4v5'].east}／西 ${info.matchupStrengthGap['4v5'].west}`,
      );
      const fingerprintBefore = leagueFingerprint(frozen);
      // 7c：本凍結季的實力名次表（teamId → 實力名次）
      const strengthRankOf = new Map(info.strengthRanks.map((r) => [r.teamId, r.strengthRank]));

      for (const group of groups) {
        const tGroup = performance.now();
        // 執行期開關（只在腳本行程內、跑完還原；不改 src/lib）：
        // noInjuries 組關掉比賽中受傷（basePerGame=0）並清複本球員的凍結帶傷。
        if (group === 'noInjuries') {
          (BALANCE.injury as unknown as Record<string, unknown>).basePerGame = 0;
        }
        const repeatRows: RepeatRow[] = [];
        const seriesRows: SeriesRow[] = [];
        try {
          for (let i = 0; i < repeats; i++) {
            const seed = playoffSeeds[i];
            const rng = createRng(seed);
            const { repeatRow, seriesRows: sRows } = runOnePostseason(
              frozen,
              rng,
              i + 1,
              seed,
              i % 7,
              group === 'noInjuries',
              strengthRankOf,
            );
            if (group === 'noInjuries' && repeatRow.injuryEvents !== 0) {
              throw new Error(`無傷病對照組第 ${i + 1} 次仍有 ${repeatRow.injuryEvents} 起傷病（開關失效）`);
            }
            repeatRows.push(repeatRow);
            seriesRows.push(...sRows);
            if ((i + 1) % 25 === 0) {
              console.log(`  [凍結 ${regularSeed}／${group}] 已跑 ${i + 1}/${repeats} 次（種子 ${seed}）：總冠軍 ${repeatRow.champion}（第 ${repeatRow.championSeed} 種子）`);
            }
          }
        } finally {
          // 還原執行期開關
          (BALANCE.injury as unknown as Record<string, unknown>).basePerGame = originalBasePerGame;
        }
        const groupSeconds = round1((performance.now() - tGroup) / 1000);
        const stats = summarizeGroup(regularSeed, repeatRows, seriesRows);
        groupData[group].perFrozen.push(stats);
        groupData[group].repeats.push(...repeatRows);
        groupData[group].series.push(...seriesRows);
        console.log(
          `  [凍結 ${regularSeed}／${group}] ${repeats} 次、${groupSeconds} 秒：首輪 ` +
            Object.entries(stats.firstRound)
              .map(([k, v]) => `${k} ${v.highSeedWinPct}%（${v.highSeedWins}/${v.series}）`)
              .join('、') +
            `；奪冠 ${JSON.stringify(stats.seedChampionships)}；傷病 ${stats.injuries.totalEvents} 人次（${stats.injuries.eventsPerGame}／場）`,
        );
      }

      const fingerprintAfter = leagueFingerprint(frozen);
      if (fingerprintBefore !== fingerprintAfter) {
        throw new Error(`凍結例行賽 ${regularSeed} 在重複模擬中被改動（指紋不一致），基準無效`);
      }
    }
  } finally {
    // 保底還原（中途出錯也不留改動）
    (BALANCE.injury as unknown as Record<string, unknown>).basePerGame = originalBasePerGame;
  }

  // ---- 彙總（兩凍結合併）----
  const pooled = {} as Record<GroupName, GroupFrozenStats>;
  for (const g of groups) {
    pooled[g] = summarizeGroup(0, groupData[g].repeats, groupData[g].series);
  }
  // 合併彙總的 regularSeed 以 0 標示「全部凍結合併」（perFrozen 另有分開數字）
  // 7c：實力表兩組的對戰鍵集合可能不同（某組沒出現過的實力對戰），故取聯集、
  // 缺失的一方記 null（7b 的種子表鍵固定 1v8／2v7／3v6／4v5，無此問題）。
  const deltaFirstRound = (
    a: Record<string, MatchupStat>,
    b: Record<string, MatchupStat>,
  ): Record<string, { aPct: number | null; bPct: number | null; deltaPp: number | null; n: number }> => {
    const out: Record<string, { aPct: number | null; bPct: number | null; deltaPp: number | null; n: number }> = {};
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort(
      (x, y) => Number(x.replace(/^S/, '').split('v')[0]) - Number(y.replace(/^S/, '').split('v')[0])
        || Number(x.replace(/^S/, '').split('v')[1]) - Number(y.replace(/^S/, '').split('v')[1]),
    );
    for (const k of keys) {
      const av = a[k];
      const bv = b[k];
      out[k] = {
        aPct: av?.highSeedWinPct ?? null,
        bPct: bv?.highSeedWinPct ?? null,
        deltaPp: av && bv ? round1(av.highSeedWinPct - bv.highSeedWinPct) : null,
        n: av?.series ?? bv?.series ?? 0,
      };
    }
    return out;
  };
  const totalSeconds = round1((performance.now() - tAll) / 1000);

  const outJson = {
    generatedAt: new Date().toISOString(),
    latest: true,
    gitCommit,
    config: {
      repeatsPerGroupPerFrozen: repeats,
      frozenSeeds,
      playoffSeeds,
      totalPlayoffRuns: frozenSeeds.length * groups.length * repeats,
      groups,
      dateOffsetDays: 'repeatIndex % 7（0–6 天）',
      neutralUserTeam: true,
      playInIncluded: true,
      basePerGame: originalBasePerGame,
      playThrough: {
        ratingPenalty: originalRatingPenalty,
        minutesCap: BALANCE.injury.playThrough.minutesCap,
        worsenProbPerGame: BALANCE.injury.playThrough.worsenProbPerGame,
      },
    },
    frozenSeasons: frozenInfos,
    groups: {
      withInjuries: { perFrozen: groupData.withInjuries.perFrozen, pooled: pooled.withInjuries },
      noInjuries: { perFrozen: groupData.noInjuries.perFrozen, pooled: pooled.noInjuries },
    },
    comparisons: {
      // 有傷病 − 無傷病：正值＝傷病讓高種子勝率上升、負值＝傷病吃掉高種子優勢
      withMinusNoFirstRound: deltaFirstRound(pooled.withInjuries.firstRound, pooled.noInjuries.firstRound),
      withMinusNoChampionSeed1: pooled.withInjuries.seedChampionships['1'] ?? 0,
      noChampionSeed1: pooled.noInjuries.seedChampionships['1'] ?? 0,
      withChampionSeedMean: pooled.withInjuries.championSeedMean,
      noChampionSeedMean: pooled.noInjuries.championSeedMean,
      // 實力排名對戰：有傷病 − 無傷病（首輪，百分點）
      withMinusNoFirstRoundByStrength: deltaFirstRound(
        pooled.withInjuries.firstRoundByStrength,
        pooled.noInjuries.firstRoundByStrength,
      ),
    },
    repeats: {
      withInjuries: groupData.withInjuries.repeats,
      noInjuries: groupData.noInjuries.repeats,
    },
    series: {
      withInjuries: groupData.withInjuries.series,
      noInjuries: groupData.noInjuries.series,
    },
    timing: { totalSeconds },
    notes: [
      '7c 方法：100 個不同的例行賽季（凍結種子 1–100）、每季每組各跑一次季後賽；7b 只凍結 2 季、每組每凍結 100 次，種子與實力倒掛佔一半（16 組首輪對戰中 8 組負差距），數字不能用。100 個不同例行賽季的種子－強度關係各不相同，合併後倒掛被平均掉。',
      '凍結例行賽與 runFullSeason 例行賽段同一條路（開季裁員→賽程→明星賽→打到 seasonEnd），每日鉤子只做傷病（不做交易）；與階段 3 playoff-repeat-200.ts 的差別在該腳本未套用例行賽傷病（凍結零傷病），本腳本完整套用，故凍結帶傷者會帶傷進季後賽。',
      '每重複以輕量複本跑完整季後賽流程（附加賽→每輪套用傷病＋逐日推進＋輪間空檔推進），與 runFullSeason 季後賽段同一條路；凍結聯盟跑完指紋一致（未被改動）。',
      'userTeamId 設為空字串（中性）：避免任一隊被視為玩家隊而預設不帶傷上陣。',
      '傷病亂數以 gameId＋日期派生（sim.ts），不吃主亂數流；同一對戰、同一場次在各重複中本來抽籤完全相同。7c 每凍結只跑 1 次、無重複間平移問題；不同凍結季的季後賽開打日隨例行賽結束日自然不同，傷病抽籤亦不同。後續輪次開打日另隨前輪系列賽長度自然漂移。',
      '兩組用同一批凍結例行賽季（配對比較）；noInjuries 組另以 basePerGame=0 關掉比賽中受傷、複本球員傷病全清，實測每重複皆 0 傷病事件（開關有效）。BALANCE 只在腳本行程內暫時覆寫、跑完還原；src/lib 零改動。',
      '實力排名表：每凍結季以輪替前 8 人平均 Overall 為強度，東／西區種子 1–10 名球隊按強度排實力名次（1 最強）；系列賽勝率另按實力名次對戰彙總（鍵 S1vS8）。實力名次以 10 隊為範圍（附加賽 9–10 名也可能進季後賽）。種子與實力倒掛時，實力表才是「強隊應贏幾成」的正確對照；階段 3 目標（1v8 90–95%／2v7 85–90%／3v6 70–80%／4v5 50–60%）應以實力表檢驗。',
      '凍結帶傷是固定衝擊、不是每重複獨立抽樣：同一凍結季的季後賽共用同一批開打時帶傷球員（僅復出時點隨逐日推進而異），故 with−no 的差值混雜了「凍結帶傷」與「季後賽中新傷」兩種效應；7b 的 carryoverOnly 拆解結論（季後賽中新傷只吃掉高種子約 2 個百分點、真正傷害來自開打時已帶著的傷）見 phase7-design.md §11.10，7c 不重跑診斷組。',
      '傷病率口徑：例行賽每場 20 人次抽傷（輪替 10 人／隊）、季後賽／附加賽每場 16 人次抽傷（輪替 8 人／隊）；eventsPer100PlayerGames 以該口徑的分母計算，兩者可比。injuryEvents 含帶傷上陣惡化（worsened 另計）；starEvents 為受傷者凍結時 Overall ≥85 的人次。',
      '系列賽勝率以高種子（種子數字較小者）勝場計；總冠軍賽的高種子為雙方例行賽種子較佳者。首輪每組樣本數為 100 凍結 × 東西區各 1 組 ＝ 200。',
      'Wilson 95% 區間只反映系列賽勝負的二項抽樣誤差，不反映「同一凍結季的季後賽共用同一批帶傷球員」的相關性，實際不確定性略大於區間所示。',
    ],
  };
  writeFileSync(out, JSON.stringify(outJson, null, 2));

  console.log(`\n合併（${frozenSeeds.length} 凍結、每組 ${repeats * frozenSeeds.length} 次）首輪高種子勝率：`);
  const groupLabels: Record<GroupName, string> = {
    withInjuries: '有傷病',
    noInjuries: '無傷病',
  };
  for (const group of groups) {
    const p = pooled[group];
    console.log(
      `  ${groupLabels[group]}：` +
        Object.entries(p.firstRound)
          .map(([k, v]) => `${k} ${v.highSeedWinPct}%（${v.highSeedWins}/${v.series}，Wilson ${v.wilson95[0]}–${v.wilson95[1]}%）`)
          .join('、') +
        `；奪冠 ${JSON.stringify(p.seedChampionships)}；平均冠軍種子 ${p.championSeedMean}；傷病 ${p.injuries.totalEvents} 人次（${p.injuries.eventsPerGame}／場、每 100 球員場 ${p.injuries.eventsPer100PlayerGames} 人次）`,
    );
    console.log(
      `  ${groupLabels[group]}（實力排名）：` +
        Object.entries(p.firstRoundByStrength)
          .map(([k, v]) => `${k} ${v.highSeedWinPct}%（${v.highSeedWins}/${v.series}）`)
          .join('、'),
    );
  }
  console.log(`有傷病 − 無傷病（首輪，百分點）：${JSON.stringify(outJson.comparisons.withMinusNoFirstRound)}`);
  console.log(`有傷病 − 無傷病（首輪實力排名，百分點）：${JSON.stringify(outJson.comparisons.withMinusNoFirstRoundByStrength)}`);
  console.log(`耗時：共 ${totalSeconds} 秒；結果已寫入 ${out}`);
}

main();
