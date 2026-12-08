/**
 * 明星賽週末（階段 3）
 * ============================================================
 * - selectAllStars(lines, players, teams)：依本季表現（PlayerSeasonLine）
 *   與 Overall 選出東西區各 12 人（先發 5＋替補 7）。先發為各區評分最高的
 *   2 後衛（PG／SG）＋2 前鋒（SF／PF）＋1 中鋒（C）；替補為其餘評分最高的
 *   7 人（位置不限）。評分見 BALANCE.allStar.selection。
 *   位置人數不足時（小聯盟／測試）由剩餘球員按評分補滿，不拋錯。
 * - simulateAllStarGame(league, rng, opts?)：在明星賽週空檔內打一場正賽
 *   （日期預設 allStarGameDate(league.currentSeason)，即明星賽週開始日＋2 天；
 *   2026-27 賽季為 2027-02-14）。正賽走 simulateGame（isAllStar=true），
 *   比賽不計入例行賽：standings.ts 的 finalGames 排除 isAllStar 比賽，
 *   例行賽彙總（aggregateSeasonStats）也只餵例行賽比賽；明星賽比賽
 *   不由 season.ts 的 simulateDay 排程，呼叫端直接把回傳的 game 寫回
 *   league.games（見 runSeason.ts）。
 *   正賽輪替：先發每人 32 分鐘、替補 7 人共 80 分鐘（12／12／12／11／11／11／11），
 *   總和 240。MVP 為正賽 box score 評分最高者（見 BALANCE.allStar.mvp）。
 * - 三分大賽：三分命中率前 8 名（整季三分出手 ≥ BALANCE.allStar.threePointMinAtt），
 *   冠軍＝threePoint 能力值＋常態雜訊最高者；灌籃大賽：灌籃能力
 *   ((drivingDunk＋standingDunk)／2＋vertical×0.25) 前 8 名，同樣以能力值＋
 *   雜訊決定冠軍；新秀挑戰賽：新秀（draftYear＝開季年且 yearsInTeam ≤ 1）
 *   前 10 名依排名蛇形分兩隊，隊伍得分＝全隊 ppg 總和＋常態雜訊，較高者勝。
 *   三項皆為簡化模擬（不逐球打），只回傳參賽者與冠軍。
 * - 決定性：亂數只用傳入的 Rng，絕不用 Math.random。
 */
import { BALANCE } from '../config.ts';
import type { Game, League, Player, Position, Team } from '../types.ts';
import { simulateGame, type RotationPlan } from './sim.ts';
import { aggregateSeasonStats, type PlayerSeasonLine } from './seasonStats.ts';
import { scheduleDatesForYear } from './schedule.ts';
import { addDays } from './season.ts';
import type { Rng } from './rng.ts';

// ------------------------------------------------------------------ 型別

/** 明星賽一區的入選名單（先發 5＋替補 7，皆為 playerId；score 為選拔評分） */
export interface AllStarTeamSelection {
  starters: Array<{ playerId: string; score: number }>;
  bench: Array<{ playerId: string; score: number }>;
}

export interface AllStarSelections {
  east: AllStarTeamSelection;
  west: AllStarTeamSelection;
}

/** 簡化競賽結果（三分大賽／灌籃大賽）：參賽者、冠軍、每人模擬分數 */
export interface AllStarContestResult {
  participants: string[];
  winnerPlayerId: string | null;
  scores: Record<string, number>;
}

/** 新秀挑戰賽結果：參賽者蛇形分兩隊，隊伍得分較高者勝 */
export interface RookieChallengeResult {
  participants: string[];
  teamA: string[];
  teamB: string[];
  winnerTeam: 'A' | 'B' | null;
  scoreA: number;
  scoreB: number;
}

export interface AllStarResult {
  season: number;
  date: string;
  east: AllStarTeamSelection;
  west: AllStarTeamSelection;
  /** 明星賽正賽（isAllStar=true、status='final'；呼叫端寫回 league.games） */
  game: Game;
  mvpPlayerId: string;
  mvpScore: number;
  threePointContest: AllStarContestResult;
  dunkContest: AllStarContestResult;
  rookieChallenge: RookieChallengeResult;
}

export interface AllStarGameOptions {
  /** 正賽日期（預設 allStarGameDate(league.currentSeason)） */
  date?: string;
  /** 每輪前手動改輪替：key = 'EAST'／'WEST' */
  rotationOverrides?: Record<string, RotationPlan>;
}

// ------------------------------------------------------------------ 日期

/** 明星賽正賽日：明星賽週開始日＋BALANCE.allStar.gameDayOffsetFromBreakStart 天。
 * 2026-27 賽季為 2027-02-14（週日，落在 02-12～02-17 明星賽週內）；之後賽季隨年份平移。 */
export function allStarGameDate(year: number): string {
  const s = scheduleDatesForYear(year);
  return addDays(s.allStarBreakStart, BALANCE.allStar.gameDayOffsetFromBreakStart);
}

// ------------------------------------------------------------------ 選拔

type PositionGroup = 'guard' | 'forward' | 'center';

function positionGroup(p: Player): PositionGroup {
  if (p.position === 'PG' || p.position === 'SG') return 'guard';
  if (p.position === 'SF' || p.position === 'PF') return 'forward';
  return 'center';
}

/** 選拔評分（見 BALANCE.allStar.selection）；無出賽紀錄者只有 Overall 項 */
export function allStarScore(line: PlayerSeasonLine | undefined, player: Player): number {
  const w = BALANCE.allStar.selection;
  if (!line || line.gp === 0) return player.overall * w.overall;
  return (
    line.ppg * w.ppg +
    line.rpg * w.rpg +
    line.apg * w.apg +
    line.spg * w.spg +
    line.bpg * w.bpg +
    player.overall * w.overall
  );
}

export function selectAllStars(
  lines: PlayerSeasonLine[],
  players: Player[],
  teams: Team[],
): AllStarSelections {
  const lineById = new Map(lines.map((l) => [l.playerId, l]));
  const confByTeam = new Map(teams.map((t) => [t.id, t.conference]));
  const out: AllStarSelections = {
    east: { starters: [], bench: [] },
    west: { starters: [], bench: [] },
  };
  for (const conf of ['East', 'West'] as const) {
    const key = conf === 'East' ? 'east' : 'west';
    const pool = players
      .filter((p) => p.teamId && confByTeam.get(p.teamId) === conf)
      .map((p) => ({ player: p, score: allStarScore(lineById.get(p.id), p) }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          (a.player.position < b.player.position ? -1 : 1) ||
          (a.player.id < b.player.id ? -1 : 1),
      );
    const picked = new Set<string>();
    const take = (group: PositionGroup | null, n: number): Array<{ playerId: string; score: number }> => {
      const cands = pool.filter(
        (c) => !picked.has(c.player.id) && (group === null || positionGroup(c.player) === group),
      );
      const got = cands.slice(0, n);
      for (const g of got) picked.add(g.player.id);
      return got.map((c) => ({ playerId: c.player.id, score: Math.round(c.score * 100) / 100 }));
    };
    const starters = [
      ...take('guard', 2),
      ...take('forward', 2),
      ...take('center', 1),
    ];
    // 位置人數不足時由剩餘球員按評分補滿先發（小聯盟／測試才會觸發）
    if (starters.length < 5) starters.push(...take(null, 5 - starters.length));
    const bench = take(null, 7);
    out[key] = { starters, bench };
  }
  return out;
}

// ------------------------------------------------------------------ 正賽輪替與 MVP

/** 明星賽輪替：先發 5 人各 32 分鐘，替補共 80 分鐘均分（餘數分給前幾名），總和恆為 240 */
export function allStarRotation(selection: AllStarTeamSelection): RotationPlan {
  const starters = selection.starters.map((s) => s.playerId);
  const benchOrder = selection.bench.map((s) => s.playerId);
  const targetMinutes: Record<string, number> = {};
  for (const id of starters) targetMinutes[id] = 32;
  const n = benchOrder.length;
  if (n > 0) {
    const base = Math.floor(80 / n);
    let rest = 80 - base * n;
    benchOrder.forEach((id, i) => {
      targetMinutes[id] = base + (i < rest ? 1 : 0);
    });
  }
  return { starters, benchOrder, targetMinutes };
}

/** 明星賽 MVP 評分（見 BALANCE.allStar.mvp）：得分＋全能＋正負值 */
export function allStarMvpScore(row: {
  points: number; rebounds: number; assists: number; steals: number; blocks: number; plusMinus: number;
}): number {
  const w = BALANCE.allStar.mvp;
  return (
    row.points * w.ppg +
    row.rebounds * w.rpg +
    row.assists * w.apg +
    (row.steals + row.blocks) * w.stocks +
    row.plusMinus * w.plusMinus
  );
}

// ------------------------------------------------------------------ 簡化競賽

function contestBySkill(
  candidates: Array<{ playerId: string; skill: number }>,
  rng: Rng,
): AllStarContestResult {
  const scores: Record<string, number> = {};
  for (const c of candidates) {
    scores[c.playerId] = Math.round((c.skill + rng.normal(0, 6)) * 100) / 100;
  }
  const ranked = [...candidates].sort(
    (a, b) => scores[b.playerId] - scores[a.playerId] || (a.playerId < b.playerId ? -1 : 1),
  );
  return {
    participants: candidates.map((c) => c.playerId),
    winnerPlayerId: ranked[0]?.playerId ?? null,
    scores,
  };
}

function threePointContest(lines: PlayerSeasonLine[], players: Player[], rng: Rng): AllStarContestResult {
  const playerById = new Map(players.map((p) => [p.id, p]));
  const cands = lines
    .filter((l) => l.threeAtt >= BALANCE.allStar.threePointMinAtt)
    .sort((a, b) => b.threePct - a.threePct || b.threeAtt - a.threeAtt || (a.playerId < b.playerId ? -1 : 1))
    .slice(0, BALANCE.allStar.contestSize)
    .map((l) => ({ playerId: l.playerId, skill: playerById.get(l.playerId)?.ratings.threePoint ?? 50 }));
  return contestBySkill(cands, rng);
}

function dunkContest(players: Player[], rng: Rng): AllStarContestResult {
  const dunkSkill = (p: Player): number =>
    (p.ratings.drivingDunk + p.ratings.standingDunk) / 2 + p.ratings.vertical * 0.25;
  const cands = [...players]
    .sort((a, b) => dunkSkill(b) - dunkSkill(a) || (a.id < b.id ? -1 : 1))
    .slice(0, BALANCE.allStar.contestSize)
    .map((p) => ({ playerId: p.id, skill: dunkSkill(p) }));
  return contestBySkill(cands, rng);
}

function rookieChallenge(lines: PlayerSeasonLine[], players: Player[], season: number, rng: Rng): RookieChallengeResult {
  const lineById = new Map(lines.map((l) => [l.playerId, l]));
  const rookies = players
    .filter((p) => p.draftYear === season && (p.yearsInTeam === 0 || p.yearsInTeam === 1))
    .map((p) => {
      const l = lineById.get(p.id);
      return { playerId: p.id, total: (l?.ppg ?? 0) + (l?.rpg ?? 0) + (l?.apg ?? 0), ppg: l?.ppg ?? 0 };
    })
    .sort((a, b) => b.total - a.total || (a.playerId < b.playerId ? -1 : 1))
    .slice(0, BALANCE.allStar.rookieChallengeSize);
  const teamA = rookies.filter((_, i) => i % 2 === 0).map((r) => r.playerId);
  const teamB = rookies.filter((_, i) => i % 2 === 1).map((r) => r.playerId);
  const sumPpg = (ids: string[]): number =>
    ids.reduce((s, id) => s + (rookies.find((r) => r.playerId === id)?.ppg ?? 0), 0);
  const scoreA = Math.round((sumPpg(teamA) + rng.normal(0, 5)) * 10) / 10;
  const scoreB = Math.round((sumPpg(teamB) + rng.normal(0, 5)) * 10) / 10;
  return {
    participants: rookies.map((r) => r.playerId),
    teamA,
    teamB,
    winnerTeam: teamA.length === 0 || teamB.length === 0 ? null : scoreA === scoreB ? 'A' : scoreA > scoreB ? 'A' : 'B',
    scoreA,
    scoreB,
  };
}

// ------------------------------------------------------------------ 正賽

/**
 * 打一場明星賽（含三分大賽、灌籃大賽、新秀挑戰賽的簡化模擬）。
 * 本季數據只取例行賽比賽（!isPlayoff && !isPlayIn && !isAllStar）；
 * 回傳的 game 須由呼叫端寫回 league.games（isAllStar=true、status='final'，
 * 不進例行賽彙總與排名；見檔案開頭說明）。
 */
export function simulateAllStarGame(league: League, rng: Rng, opts: AllStarGameOptions = {}): AllStarResult {
  const season = league.currentSeason;
  const date = opts.date ?? allStarGameDate(season);
  const regularGames = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
  const lines = aggregateSeasonStats(regularGames, league.players);
  const selections = selectAllStars(lines, league.players, league.teams);

  const side = (selection: AllStarTeamSelection, teamId: string): { teamId: string; players: Player[]; rotation: RotationPlan } => {
    const ids = [...selection.starters.map((s) => s.playerId), ...selection.bench.map((s) => s.playerId)];
    const players = ids.map((id) => {
      const p = league.players.find((x) => x.id === id);
      if (!p) throw new Error(`明星賽失敗：找不到球員 ${id}`);
      return structuredClone(p);
    });
    const rotation = opts.rotationOverrides?.[teamId] ?? allStarRotation(selection);
    return { teamId, players, rotation };
  };

  const result = simulateGame(
    {
      gameId: `AS-${season}`,
      date,
      season,
      home: { ...side(selections.east, 'EAST'), isBackToBack: false },
      away: { ...side(selections.west, 'WEST'), isBackToBack: false },
    },
    rng,
    { includePlayByPlay: false },
  );
  const game = result.game;
  game.isAllStar = true;
  game.events = [];

  const mvpRows = game.boxScore.map((row) => ({ playerId: row.playerId, score: allStarMvpScore(row), points: row.points }));
  mvpRows.sort((a, b) => b.score - a.score || b.points - a.points || (a.playerId < b.playerId ? -1 : 1));
  const mvp = mvpRows[0];
  if (!mvp) throw new Error('明星賽失敗：正賽沒有 box score，無法選 MVP');

  return {
    season,
    date,
    east: selections.east,
    west: selections.west,
    game,
    mvpPlayerId: mvp.playerId,
    mvpScore: Math.round(mvp.score * 100) / 100,
    threePointContest: threePointContest(lines, league.players, rng),
    dunkContest: dunkContest(league.players, rng),
    rookieChallenge: rookieChallenge(lines, league.players, season, rng),
  };
}
