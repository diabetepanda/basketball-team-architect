/** 階段 3 單元測試：明星賽週末。跑法：node --test tests/allstar.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { computeStandings } from '../src/lib/standings.ts';
import { aggregateSeasonStats, type PlayerSeasonLine } from '../src/lib/seasonStats.ts';
import {
  allStarGameDate,
  allStarRotation,
  selectAllStars,
  simulateAllStarGame,
} from '../src/lib/allstar.ts';
import type { Game, League, Player, PlayerBoxScore, Position, Ratings, Team } from '../src/types.ts';

// ------------------------------------------------------------------ 共用 helper

const RATING_KEYS = [
  'closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk',
  'postControl', 'hands', 'ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision',
  'passingIQ', 'interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ',
  'lateralQuickness', 'offensiveRebound', 'defensiveRebound', 'speed', 'acceleration',
  'strength', 'vertical', 'stamina', 'hustle', 'durability', 'offensiveConsistency',
  'defensiveConsistency', 'intangibles',
] as const;

function baseRatings(level: number): Ratings {
  return Object.fromEntries(RATING_KEYS.map((k) => [k, level])) as Ratings;
}

function mkPlayer(id: string, teamId: string, overall: number, position: Position, over: Partial<Player> = {}): Player {
  return {
    id, teamId, name: id, nameZh: null, position, secondaryPositions: [],
    jersey: 1, age: 25, heightCm: 198, weightKg: 95, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam: 1,
    ratings: baseRatings(overall), overall, potential: overall, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 25, isUntouchable: false,
    dataSource: 'estimated', dataNotes: null, createdAt: '2026-01-01', updatedAt: '2026-01-01',
    ...over,
  };
}

function mkLine(playerId: string, teamId: string, over: Partial<PlayerSeasonLine> = {}): PlayerSeasonLine {
  const gp = over.gp ?? 70;
  const points = (over.ppg ?? 10) * gp;
  return {
    playerId, teamId, gp,
    minutes: 0, points, rebounds: (over.rpg ?? 4) * gp, assists: (over.apg ?? 3) * gp,
    steals: (over.spg ?? 1) * gp, blocks: (over.bpg ?? 0.5) * gp,
    turnovers: 0, fouls: 0, fgMade: 0, fgAtt: gp * 10, threeMade: 0, threeAtt: over.threeAtt ?? gp * 3,
    ftMade: 0, ftAtt: 0, offReb: 0, defReb: 0, plusMinus: 0,
    ppg: over.ppg ?? 10, rpg: over.rpg ?? 4, apg: over.apg ?? 3,
    spg: over.spg ?? 1, bpg: over.bpg ?? 0.5,
    fgPct: 0.47, threePct: over.threePct ?? 0.36, ftPct: 0.78,
    ...over,
  };
}

/** 每區 2 隊、每隊 12 人（2 PG／2 SG／2 SF／2 PF／2 C＋2 替補），先發級與替補級 Overall 拉開 */
function mkSquad(teamId: string): Player[] {
  const specs: Array<[Position, number]> = [
    ['PG', 92], ['PG', 78], ['SG', 90], ['SG', 76], ['SF', 88], ['SF', 74],
    ['PF', 86], ['PF', 72], ['C', 84], ['C', 70], ['PG', 68], ['SF', 66],
  ];
  return specs.map(([pos, ov], i) => mkPlayer(`${teamId}-p${i}`, teamId, ov, pos));
}

function defaultTactics(): Team['tactics'] {
  return {
    pace: 50, threePointTendency: 50,
    playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
    defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
    roles: {},
  };
}

function mkTeam(id: string, players: Player[], conference: 'East' | 'West'): Team {
  return {
    id, name: id, nameZh: id, abbreviation: id, conference, division: 'Atlantic', city: id,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.map((p) => p.id), twoWayIds: [], gLeagueIds: [],
    tactics: defaultTactics(),
    rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true },
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: 0, losses: 0,
  };
}

function mkBox(playerId: string, over: Partial<PlayerBoxScore> = {}): PlayerBoxScore {
  return {
    playerId, minutes: 30, points: 12, rebounds: 4, assists: 3, steals: 1, blocks: 0,
    turnovers: 1, fouls: 2, fgMade: 5, fgAtt: 11, threeMade: 1, threeAtt: 3,
    ftMade: 1, ftAtt: 2, offReb: 1, defReb: 3, plusMinus: 0, ...over,
  };
}

function mkGame(id: string, date: string, home: string, away: string, homeBox: PlayerBoxScore[], awayBox: PlayerBoxScore[]): Game {
  const homeScore = homeBox.reduce((s, b) => s + b.points, 0);
  const awayScore = awayBox.reduce((s, b) => s + b.points, 0);
  return {
    id, season: 2026, date, homeTeamId: home, awayTeamId: away,
    homeScore, awayScore, status: 'final',
    isPlayoff: false, playoffRound: null, playoffGame: null, isPlayIn: false, isAllStar: false,
    boxScore: [...homeBox, ...awayBox], events: [],
    quarterScores: { home: [30, 30, 30, 30], away: [28, 28, 28, 28] },
    possessions: { home: 100, away: 100 },
  };
}

/** 4 隊小聯盟：每隊打 1 場例行賽（E1-E2、W1-W2），box score 決定各人本季數據 */
function buildLeague(): League {
  const teams: Team[] = [];
  const players: Player[] = [];
  const games: Game[] = [];
  for (const [tid, conf] of [['E1', 'East'], ['E2', 'East'], ['W1', 'West'], ['W2', 'West']] as const) {
    const squad = mkSquad(tid);
    players.push(...squad);
    teams.push(mkTeam(tid, squad, conf));
  }
  const byTeam = (tid: string): Player[] => players.filter((p) => p.teamId === tid);
  // 得分拉開：各隊 p0（PG 92）為頭號球星，p2（SG 90）為二當家
  const box = (tid: string): PlayerBoxScore[] =>
    byTeam(tid).map((p, i) => mkBox(p.id, {
      points: i === 0 ? 30 : i === 2 ? 24 : i === 4 ? 18 : 8,
      rebounds: p.position === 'C' ? 10 : 4,
      assists: p.position === 'PG' ? 8 : 3,
      threeAtt: 5, threeMade: 2,
    }));
  games.push(mkGame('g1', '2027-02-11', 'E1', 'E2', box('E1'), box('E2')));
  games.push(mkGame('g2', '2027-02-11', 'W1', 'W2', box('W1'), box('W2')));
  return {
    id: 'test-league', name: 'Test', currentSeason: 2026,
    season: {
      id: '2026-27', year: 2026, currentDate: '2027-02-11', phase: 'allStar',
      standings: {}, championTeamId: null, awards: [],
    },
    teams, players, prospects: [], picks: [], staff: [], games,
    transactions: [], history: [], userTeamId: 'E1', seed: 42,
    createdAt: '2026-01-01', updatedAt: '2026-01-01', version: 1,
  };
}

// ------------------------------------------------------------------ 測試

test('明星賽日期：2026-27 為 2027-02-14（明星賽週 02-12～02-17 內），之後賽季隨年份平移', () => {
  assert.equal(allStarGameDate(2026), '2027-02-14');
  assert.equal(BALANCE.allStar.gameDate, '2027-02-14');
  assert.equal(allStarGameDate(2027), '2028-02-14');
  const s = BALANCE.schedule;
  assert.ok(allStarGameDate(2026) >= s.allStarBreakStart && allStarGameDate(2026) <= s.allStarBreakEnd);
});

test('selectAllStars：每區 12 人，先發 2 後衛＋2 前鋒＋1 中鋒，替補 7 人，頭號球星入選先發', () => {
  const league = buildLeague();
  const lines = aggregateSeasonStats(league.games, league.players);
  const sel = selectAllStars(lines, league.players, league.teams);
  for (const conf of ['east', 'west'] as const) {
    const team = sel[conf];
    assert.equal(team.starters.length, 5);
    assert.equal(team.bench.length, 7);
    const byId = new Map(league.players.map((p) => [p.id, p]));
    const pos = (id: string): Position => byId.get(id)!.position;
    const starters = team.starters.map((x) => x.playerId);
    assert.equal(starters.filter((id) => pos(id) === 'PG' || pos(id) === 'SG').length, 2);
    assert.equal(starters.filter((id) => pos(id) === 'SF' || pos(id) === 'PF').length, 2);
    assert.equal(starters.filter((id) => pos(id) === 'C').length, 1);
    // 頭號球星（各隊 p0，30 分）皆入選先發
    assert.ok(starters.includes(`${conf === 'east' ? 'E1' : 'W1'}-p0`));
    assert.ok(starters.includes(`${conf === 'east' ? 'E2' : 'W2'}-p0`));
    // 先發與替補不重複
    const all = [...team.starters.map((x) => x.playerId), ...team.bench.map((x) => x.playerId)];
    assert.equal(new Set(all).size, 12);
  }
});

test('selectAllStars：手寫數據——得分王入選，位置分組正確', () => {
  const league = buildLeague();
  const lines: PlayerSeasonLine[] = [];
  for (const p of league.players) {
    // 東區 E1-p0 得 35 分，其餘 10 分；西區同理
    const ppg = p.id === 'E1-p0' || p.id === 'W1-p0' ? 35 : 10;
    lines.push(mkLine(p.id, p.teamId!, { ppg }));
  }
  const sel = selectAllStars(lines, league.players, league.teams);
  assert.equal(sel.east.starters[0].playerId === 'E1-p0' || sel.east.starters.some((x) => x.playerId === 'E1-p0'), true);
  assert.ok(sel.west.starters.some((x) => x.playerId === 'W1-p0'));
});

test('allStarRotation：先發 32 分鐘、替補共 80 分鐘，總和 240', () => {
  const league = buildLeague();
  const lines = aggregateSeasonStats(league.games, league.players);
  const sel = selectAllStars(lines, league.players, league.teams);
  for (const conf of ['east', 'west'] as const) {
    const plan = allStarRotation(sel[conf]);
    assert.equal(plan.starters.length, 5);
    assert.equal(plan.benchOrder.length, 7);
    const total = Object.values(plan.targetMinutes).reduce((a, b) => a + b, 0);
    assert.equal(total, 240);
    assert.ok(plan.starters.every((id) => plan.targetMinutes[id] === 32));
  }
});

test('simulateAllStarGame：正賽 isAllStar、有 box score 與 MVP，三項簡化競賽有參賽者與冠軍', () => {
  const league = buildLeague();
  const result = simulateAllStarGame(league, createRng(7));
  assert.equal(result.season, 2026);
  assert.equal(result.date, '2027-02-14');
  assert.equal(result.game.isAllStar, true);
  assert.equal(result.game.status, 'final');
  assert.equal(result.game.homeTeamId, 'EAST');
  assert.equal(result.game.awayTeamId, 'WEST');
  assert.ok(result.game.homeScore !== null && result.game.awayScore !== null);
  assert.ok(result.game.boxScore.length > 0);
  // MVP 是正賽 box score 的一員
  assert.ok(result.game.boxScore.some((b) => b.playerId === result.mvpPlayerId));
  assert.ok(result.mvpScore > 0);
  // 三分大賽：參賽者 8 人（box score 每人三分出手 5 次 ×1 場＝5 次，未達門檻 82 次 → 參賽者為 0？）
  // 注意：小聯盟只有 1 場例行賽，三分出手門檻 82 次達不到，參賽者為空、冠軍為 null——這是門檻設計的正確行為
  assert.equal(result.threePointContest.participants.length, 0);
  assert.equal(result.threePointContest.winnerPlayerId, null);
  // 灌籃大賽：依能力值取前 8 名，不受出賽門檻影響
  assert.equal(result.dunkContest.participants.length, 8);
  assert.ok(result.dunkContest.winnerPlayerId !== null);
  assert.ok(result.dunkContest.participants.includes(result.dunkContest.winnerPlayerId!));
  // 新秀挑戰賽：小聯盟無新秀（draftYear 皆 null），參賽者為空
  assert.equal(result.rookieChallenge.participants.length, 0);
  assert.equal(result.rookieChallenge.winnerTeam, null);
});

test('simulateAllStarGame：同種子結果完全相同（決定性）', () => {
  const a = simulateAllStarGame(buildLeague(), createRng(11));
  const b = simulateAllStarGame(buildLeague(), createRng(11));
  assert.equal(a.game.homeScore, b.game.homeScore);
  assert.equal(a.game.awayScore, b.game.awayScore);
  assert.equal(a.mvpPlayerId, b.mvpPlayerId);
  assert.equal(a.dunkContest.winnerPlayerId, b.dunkContest.winnerPlayerId);
});

test('明星賽不計入例行賽：computeStandings 排除 isAllStar 比賽', () => {
  const league = buildLeague();
  const result = simulateAllStarGame(league, createRng(7));
  const withAllStar = computeStandings([...league.games, result.game], league.teams.map((t) => t.id));
  const withoutAllStar = computeStandings(league.games, league.teams.map((t) => t.id));
  assert.deepEqual(
    withAllStar.map((r) => [r.teamId, r.wins, r.losses]),
    withoutAllStar.map((r) => [r.teamId, r.wins, r.losses]),
  );
});

test('三分大賽門檻：三分出手達 82 次者才有資格參賽', () => {
  const league = buildLeague();
  // 小聯盟只有 1 場例行賽（每人三分出手 5 次），未達門檻 82 次，參賽者為空
  const empty = simulateAllStarGame(league, createRng(7));
  assert.equal(empty.threePointContest.participants.length, 0);
  // 把每人三分出手堆到 100 次（不寫實但可驗門檻），參賽者應為 8 人
  const richLeague = buildLeague();
  for (const g of richLeague.games) {
    for (const b of g.boxScore) {
      b.threeAtt = 100;
      b.threeMade = 40;
    }
  }
  const result = simulateAllStarGame(richLeague, createRng(7));
  assert.equal(result.threePointContest.participants.length, 8);
  assert.ok(result.threePointContest.winnerPlayerId !== null);
});
