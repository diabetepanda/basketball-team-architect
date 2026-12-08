/** 階段 2 單元測試：排名＋Tiebreaker、球員賽季數據、聯盟平均、賽季推進。跑法：node --test tests/standings.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { computeStandings, rankConference, playoffSeeds } from '../src/lib/standings.ts';
import type { StandingRow } from '../src/lib/standings.ts';
import { aggregateSeasonStats, sortLeaders, leagueAverages } from '../src/lib/seasonStats.ts';
import type { PlayerSeasonLine } from '../src/lib/seasonStats.ts';
import { gamesOnDate, simulateDay, simulateUntil } from '../src/lib/season.ts';
import { createRng } from '../src/lib/rng.ts';
import type { Game, League, Player, PlayerBoxScore, Position, Ratings, Team } from '../src/types.ts';

// ------------------------------------------------------------------ 共用 helper

const req = createRequire(import.meta.url);

/** 模擬模組是否已落地（平行實作中）；缺了就跳過模擬測試，不擋其他測試 */
function simulateReady(): boolean {
  try {
    req('../src/lib/sim.ts');
    req('../src/lib/rotation.ts');
    return true;
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    const msg = String(err.message);
    if (err?.code === 'MODULE_NOT_FOUND' && (msg.includes('lib/sim.ts') || msg.includes('lib/rotation.ts'))) return false;
    throw e;
  }
}

function skipIfNoSim(t: { skip: (msg: string) => void }): boolean {
  if (!simulateReady()) {
    t.skip('模擬模組 src/lib/sim.ts／rotation.ts 尚未落地（平行實作中），待其完成後再跑此測試');
    return true;
  }
  return false;
}

function mkGame(
  id: string, date: string, home: string, away: string,
  homeScore: number | null, awayScore: number | null,
  status: 'scheduled' | 'final' = 'final', boxScore: PlayerBoxScore[] = [],
): Game {
  return {
    id, season: 2026, date, homeTeamId: home, awayTeamId: away,
    homeScore, awayScore, status,
    isPlayoff: false, playoffRound: null, playoffGame: null, isPlayIn: false, isAllStar: false,
    boxScore, events: [], quarterScores: null, possessions: null,
  };
}

function mkBox(playerId: string, over: Partial<PlayerBoxScore> = {}): PlayerBoxScore {
  return {
    playerId, minutes: 30, points: 0, rebounds: 0, assists: 0, steals: 0, blocks: 0,
    turnovers: 0, fouls: 0, fgMade: 0, fgAtt: 0, threeMade: 0, threeAtt: 0,
    ftMade: 0, ftAtt: 0, offReb: 0, defReb: 0, plusMinus: 0, ...over,
  };
}

const RATING_KEYS = [
  'closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk',
  'postControl', 'hands', 'ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision',
  'passingIQ', 'interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ',
  'lateralQuickness', 'offensiveRebound', 'defensiveRebound', 'speed', 'acceleration',
  'strength', 'vertical', 'stamina', 'hustle', 'durability', 'offensiveConsistency',
  'defensiveConsistency', 'intangibles',
] as const;

function baseRatings(): Ratings {
  return Object.fromEntries(RATING_KEYS.map((k) => [k, 70])) as Ratings;
}

function mkPlayer(id: string, teamId: string | null, overall: number, position: Position = 'SG'): Player {
  return {
    id, teamId, name: id, nameZh: null, position, secondaryPositions: [],
    jersey: 1, age: 25, heightCm: 198, weightKg: 95, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam: 1,
    ratings: baseRatings(), overall, potential: overall, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 25, isUntouchable: false,
    dataSource: 'estimated', dataNotes: null, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  };
}

/** 測試用簡易輪替（不 import 別人的模組）：先發取各位置 Overall 最高者、替補取其餘最高 5 人、目標分鐘先發 32、替補 16，總和 240 */
function testRotation(players: Player[]): Team['rotation'] {
  const starters: string[] = [];
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
    const best = [...players].filter((p) => p.position === pos).sort((a, b) => b.overall - a.overall)[0];
    if (best) starters.push(best.id);
  }
  const benchOrder = [...players]
    .filter((p) => !starters.includes(p.id))
    .sort((a, b) => b.overall - a.overall)
    .slice(0, 5)
    .map((p) => p.id);
  const targetMinutes: Record<string, number> = {};
  for (const id of starters) targetMinutes[id] = 32;
  for (const id of benchOrder) targetMinutes[id] = 16;
  return { starters, benchOrder, targetMinutes, auto: false };
}

function mkTeam(id: string, players: Player[], conference: 'East' | 'West' = 'East', division = 'Atlantic'): Team {
  return {
    id, name: id, nameZh: id, abbreviation: id, conference, division, city: id,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.map((p) => p.id), twoWayIds: [], gLeagueIds: [],
    tactics: {
      pace: 50, threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: testRotation(players),
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: 0, losses: 0,
  };
}

function mkRow(teamId: string, wins: number, losses: number): StandingRow {
  const played = wins + losses;
  return {
    teamId, wins, losses, winPct: played === 0 ? 0 : wins / played, gamesBehind: 0,
    homeWins: 0, homeLosses: 0, awayWins: 0, awayLosses: 0,
    last10Wins: 0, last10Losses: 0, streak: 0, conferenceRank: 0, divisionRank: 0, seed: 0,
  };
}

function mkLine(playerId: string, over: Partial<PlayerSeasonLine> = {}): PlayerSeasonLine {
  return {
    playerId, teamId: 'T1', gp: 0, minutes: 0, points: 0, rebounds: 0, assists: 0,
    steals: 0, blocks: 0, turnovers: 0, fouls: 0, fgMade: 0, fgAtt: 0, threeMade: 0,
    threeAtt: 0, ftMade: 0, ftAtt: 0, offReb: 0, defReb: 0, plusMinus: 0,
    ppg: 0, rpg: 0, apg: 0, spg: 0, bpg: 0, fgPct: 0, threePct: 0, ftPct: 0, ...over,
  };
}

function approx(actual: number, expected: number, msg: string): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${msg}：實際 ${actual}，預期 ${expected}`);
}

/** 3 隊小聯盟（每隊 10 人），供 simulateUntil 測試用 */
function buildMiniLeague(currentDate: string): League {
  const mkSquad = (tid: string): Player[] => {
    const specs: Array<[Position, number]> = [
      ['PG', 88], ['PG', 75], ['SG', 86], ['SG', 74], ['SF', 84],
      ['SF', 73], ['PF', 82], ['PF', 72], ['C', 80], ['C', 71],
    ];
    return specs.map(([pos, ov], i) => mkPlayer(`${tid}-p${i}`, tid, ov, pos));
  };
  const p1 = mkSquad('T1');
  const p2 = mkSquad('T2');
  const p3 = mkSquad('T3');
  const players = [...p1, ...p2, ...p3];
  const teams = [mkTeam('T1', p1), mkTeam('T2', p2), mkTeam('T3', p3)];
  const games = [
    mkGame('g1', '2026-10-21', 'T1', 'T2', null, null, 'scheduled'),
    mkGame('g2', '2026-10-22', 'T2', 'T3', null, null, 'scheduled'),
    mkGame('g3', '2026-10-23', 'T3', 'T1', null, null, 'scheduled'),
    mkGame('g4', '2026-10-24', 'T1', 'T3', null, null, 'scheduled'),
  ];
  return {
    id: 'test-league', name: 'Test', currentSeason: 2026,
    season: {
      id: '2026-27', year: 2026, currentDate, phase: 'regular',
      standings: {}, championTeamId: null, awards: [],
    },
    teams, players, prospects: [], picks: [], staff: [], games,
    transactions: [], history: [], userTeamId: 'T1', seed: 42,
    createdAt: '2026-01-01', updatedAt: '2026-01-01', version: 1,
  };
}

// ------------------------------------------------------------------ 排名

test('排名：6 場循環驗證勝負、勝率、勝差、主客場、近 10 場、連勝／連敗', () => {
  const games = [
    mkGame('g1', '2026-10-21', 'A', 'B', 100, 90),
    mkGame('g2', '2026-10-22', 'A', 'C', 105, 95),
    mkGame('g3', '2026-10-23', 'B', 'C', 98, 90),
    mkGame('g4', '2026-10-24', 'B', 'A', 100, 110),
    mkGame('g5', '2026-10-25', 'C', 'A', 97, 99),
    mkGame('g6', '2026-10-26', 'C', 'B', 96, 101),
    mkGame('g7', '2026-10-27', 'A', 'B', null, null, 'scheduled'), // 未打不計
  ];
  const rows = computeStandings(games, ['A', 'B', 'C']);
  assert.deepEqual(rows.map((r) => r.teamId), ['A', 'B', 'C']);

  const a = rows[0];
  assert.equal(a.wins, 4);
  assert.equal(a.losses, 0);
  assert.equal(a.winPct, 1);
  assert.equal(a.gamesBehind, 0);
  assert.equal(a.homeWins, 2);
  assert.equal(a.homeLosses, 0);
  assert.equal(a.awayWins, 2);
  assert.equal(a.awayLosses, 0);
  assert.equal(a.last10Wins, 4);
  assert.equal(a.last10Losses, 0);
  assert.equal(a.streak, 4); // 四連勝

  const b = rows[1];
  assert.equal(b.wins, 2);
  assert.equal(b.losses, 2);
  assert.equal(b.winPct, 0.5);
  assert.equal(b.gamesBehind, 2); // (4-2 + 2-0) / 2
  assert.equal(b.homeWins, 1);
  assert.equal(b.homeLosses, 1);
  assert.equal(b.awayWins, 1);
  assert.equal(b.awayLosses, 1);
  assert.equal(b.last10Wins, 2);
  assert.equal(b.last10Losses, 2);
  assert.equal(b.streak, 1); // 上一場勝、再前一場敗

  const c = rows[2];
  assert.equal(c.wins, 0);
  assert.equal(c.losses, 4);
  assert.equal(c.winPct, 0);
  assert.equal(c.gamesBehind, 4); // (4-0 + 4-0) / 2
  assert.equal(c.homeWins, 0);
  assert.equal(c.homeLosses, 2);
  assert.equal(c.awayWins, 0);
  assert.equal(c.awayLosses, 2);
  assert.equal(c.streak, -4); // 四連敗
});

// ------------------------------------------------------------------ Tiebreaker

test('Tiebreaker (a)：兩隊同勝率，對戰成績佳者排前面', () => {
  const games = [
    mkGame('g1', '2026-10-21', 'X', 'Y', 100, 90), // X 勝
    mkGame('g2', '2026-10-22', 'Y', 'X', 90, 100), // X 勝（客場）
    mkGame('g3', '2026-10-23', 'X', 'Z', 90, 100), // Z 勝
    mkGame('g4', '2026-10-24', 'Y', 'Z', 100, 90), // Y 勝
    mkGame('g5', '2026-10-25', 'Z', 'Y', 90, 100), // Y 勝（客場）
  ];
  const rows = computeStandings(games, ['X', 'Y', 'Z']);
  assert.deepEqual(rows.map((r) => r.teamId), ['X', 'Y', 'Z']);
  assert.equal(rows[0].wins, 2);
  assert.equal(rows[1].wins, 2);
  assert.equal(rows[2].wins, 1);
});

test('Tiebreaker (b)：三隊同勝率，小組對戰成績分出第一名', () => {
  // P/Q/R 同為 2-2；小組對戰 P 2-0、Q 1-1、R 0-2；S 放西區，不影響東區排名
  const games = [
    mkGame('g1', '2026-10-21', 'P', 'Q', 100, 90),
    mkGame('g2', '2026-10-22', 'P', 'R', 100, 90),
    mkGame('g3', '2026-10-23', 'Q', 'R', 100, 90),
    mkGame('g4', '2026-10-24', 'P', 'S', 90, 100),
    mkGame('g5', '2026-10-25', 'S', 'P', 100, 90),
    mkGame('g6', '2026-10-26', 'Q', 'S', 100, 90),
    mkGame('g7', '2026-10-27', 'S', 'Q', 100, 90),
    mkGame('g8', '2026-10-28', 'R', 'S', 100, 90),
    mkGame('g9', '2026-10-29', 'S', 'R', 90, 100),
  ];
  const rows = computeStandings(games, ['P', 'Q', 'R', 'S']);
  const meta = [
    { id: 'P', conference: 'East' as const, division: 'Atlantic' },
    { id: 'Q', conference: 'East' as const, division: 'Atlantic' },
    { id: 'R', conference: 'East' as const, division: 'Atlantic' },
    { id: 'S', conference: 'West' as const, division: 'Pacific' },
  ];
  const ranked = rankConference(rows, games, meta);
  assert.deepEqual(
    ranked.filter((r) => meta.find((m) => m.id === r.teamId)?.conference === 'East').map((r) => r.teamId),
    ['P', 'Q', 'R'],
  );
  assert.equal(ranked.find((r) => r.teamId === 'P')!.conferenceRank, 1);
  assert.equal(ranked.find((r) => r.teamId === 'Q')!.conferenceRank, 2);
  assert.equal(ranked.find((r) => r.teamId === 'R')!.conferenceRank, 3);
});

test('Tiebreaker (c)：同勝率且對戰相同時，比同聯盟勝率', () => {
  // E1/E2 同為 2-2、對戰 1-1、不同分區（跳過分區勝率規則）；
  // E1 同聯盟勝率 2-1、E2 只有 1-2，E1 排前面。E3 戰績不同，不進平手小組。
  const games = [
    mkGame('g1', '2026-10-21', 'E1', 'E2', 100, 90),
    mkGame('g2', '2026-10-22', 'E2', 'E1', 100, 90),
    mkGame('g3', '2026-10-23', 'E1', 'E3', 100, 90),
    mkGame('g4', '2026-10-24', 'E2', 'E3', 90, 100),
    mkGame('g5', '2026-10-25', 'E1', 'W1', 90, 100),
    mkGame('g6', '2026-10-26', 'E2', 'W1', 100, 90),
    mkGame('g7', '2026-10-27', 'E3', 'W1', 100, 90),
    mkGame('g8', '2026-10-28', 'W1', 'E3', 90, 100),
  ];
  const rows = computeStandings(games, ['E1', 'E2', 'E3', 'W1']);
  const meta = [
    { id: 'E1', conference: 'East' as const, division: 'Atlantic' },
    { id: 'E2', conference: 'East' as const, division: 'Central' },
    { id: 'E3', conference: 'East' as const, division: 'Southeast' },
    { id: 'W1', conference: 'West' as const, division: 'Pacific' },
  ];
  const ranked = rankConference(rows, games, meta);
  assert.deepEqual(
    ranked.filter((r) => r.teamId !== 'W1').map((r) => r.teamId),
    ['E3', 'E1', 'E2'],
  );
  assert.equal(ranked.find((r) => r.teamId === 'E1')!.seed, 2);
  assert.equal(ranked.find((r) => r.teamId === 'E2')!.seed, 3);
});

test('Tiebreaker (d)：全部相同時比淨勝分', () => {
  // M/N 同為 2-1、對戰 1-1、同聯盟與跨聯盟季後賽勝率皆相同；
  // 淨勝分 M +30、N +5，M 排前面
  const games = [
    mkGame('g1', '2026-10-21', 'M', 'N', 100, 90), // M +10
    mkGame('g2', '2026-10-22', 'N', 'M', 110, 100), // N +10
    mkGame('g3', '2026-10-23', 'M', 'W', 120, 90), // M +30
    mkGame('g4', '2026-10-24', 'N', 'W', 105, 100), // N +5
  ];
  const rows = computeStandings(games, ['M', 'N', 'W']);
  const meta = [
    { id: 'M', conference: 'East' as const, division: 'Atlantic' },
    { id: 'N', conference: 'East' as const, division: 'Central' },
    { id: 'W', conference: 'West' as const, division: 'Pacific' },
  ];
  const ranked = rankConference(rows, games, meta);
  assert.deepEqual(
    ranked.filter((r) => r.teamId !== 'W').map((r) => r.teamId),
    ['M', 'N'],
  );
  assert.equal(ranked.find((r) => r.teamId === 'M')!.seed, 1);
  assert.equal(ranked.find((r) => r.teamId === 'N')!.seed, 2);
});

// ------------------------------------------------------------------ 種子

test('種子：15 隊戰績，direct 為 1–6 名、playIn 為 7–10 名', () => {
  const rows: StandingRow[] = [];
  const meta: Array<{ id: string; conference: 'East' | 'West'; division: string }> = [];
  const divs = ['Atlantic', 'Central', 'Southeast'];
  for (let i = 0; i < 15; i++) {
    const id = `T${String(i + 1).padStart(2, '0')}`;
    rows.push(mkRow(id, 14 - i, i)); // 勝場 14 → 0，勝率皆不同
    meta.push({ id, conference: 'East', division: divs[Math.floor(i / 5)] });
  }
  const ranked = rankConference(rows, [], meta);
  assert.deepEqual(ranked.map((r) => r.teamId), rows.map((r) => r.teamId));
  assert.deepEqual(ranked.map((r) => r.conferenceRank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepEqual(ranked.map((r) => r.seed), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  // 分區龍頭（T01／T06／T11）勝差為 0；T02 對 T01 的勝差為 (14-13+1-0)/2 = 1
  assert.equal(ranked.find((r) => r.teamId === 'T01')!.gamesBehind, 0);
  assert.equal(ranked.find((r) => r.teamId === 'T02')!.gamesBehind, 1);
  const seeds = playoffSeeds(ranked);
  assert.deepEqual(seeds.direct, ['T01', 'T02', 'T03', 'T04', 'T05', 'T06']);
  assert.deepEqual(seeds.playIn, ['T07', 'T08', 'T09', 'T10']);
});

// ------------------------------------------------------------------ 球員賽季數據

test('排行榜：aggregateSeasonStats 加總正確、sortLeaders 依得分排序', () => {
  const players = [
    mkPlayer('p1', 'T1', 85, 'PG'),
    mkPlayer('p2', 'T1', 80, 'SG'),
    mkPlayer('p3', 'T2', 88, 'SF'),
  ];
  const games = [
    mkGame('g1', '2026-10-21', 'T1', 'T2', 100, 90, 'final', [
      mkBox('p1', { minutes: 36, points: 30, rebounds: 10, offReb: 3, defReb: 7, assists: 5, steals: 2, blocks: 1, turnovers: 3, fouls: 2, fgMade: 12, fgAtt: 20, threeMade: 4, threeAtt: 8, ftMade: 2, ftAtt: 2, plusMinus: 10 }),
      mkBox('p2', { minutes: 28, points: 20, rebounds: 5, offReb: 1, defReb: 4, assists: 7, steals: 1, blocks: 0, turnovers: 2, fouls: 3, fgMade: 8, fgAtt: 15, threeMade: 2, threeAtt: 5, ftMade: 2, ftAtt: 4, plusMinus: 10 }),
      mkBox('p3', { minutes: 38, points: 25, rebounds: 8, offReb: 2, defReb: 6, assists: 4, steals: 1, blocks: 2, turnovers: 4, fouls: 2, fgMade: 10, fgAtt: 22, threeMade: 3, threeAtt: 9, ftMade: 2, ftAtt: 3, plusMinus: -10 }),
      mkBox('ghost-1', { points: 99 }), // 不在 players 陣列，跳過
    ]),
    mkGame('g2', '2026-10-22', 'T2', 'T1', 95, 85, 'final', [
      mkBox('p1', { minutes: 34, points: 20, rebounds: 6, offReb: 2, defReb: 4, assists: 8, steals: 1, blocks: 0, turnovers: 2, fouls: 1, fgMade: 8, fgAtt: 18, threeMade: 2, threeAtt: 6, ftMade: 2, ftAtt: 2, plusMinus: -10 }),
      mkBox('p2', { minutes: 30, points: 15, rebounds: 7, offReb: 2, defReb: 5, assists: 3, steals: 0, blocks: 1, turnovers: 1, fouls: 4, fgMade: 6, fgAtt: 12, threeMade: 1, threeAtt: 3, ftMade: 2, ftAtt: 2, plusMinus: -10 }),
      mkBox('p3', { minutes: 36, points: 30, rebounds: 9, offReb: 3, defReb: 6, assists: 6, steals: 3, blocks: 1, turnovers: 3, fouls: 3, fgMade: 12, fgAtt: 20, threeMade: 5, threeAtt: 10, ftMade: 1, ftAtt: 2, plusMinus: 10 }),
    ]),
    mkGame('g3', '2026-10-23', 'T1', 'T2', null, null, 'scheduled', [
      mkBox('p1', { points: 99 }), // 未打的比賽不計
    ]),
  ];
  const lines = aggregateSeasonStats(games, players);
  assert.equal(lines.length, 3); // ghost-1 被跳過

  const p1 = lines.find((l) => l.playerId === 'p1')!;
  assert.equal(p1.gp, 2);
  assert.equal(p1.teamId, 'T1');
  assert.equal(p1.minutes, 70);
  assert.equal(p1.points, 50);
  assert.equal(p1.ppg, 25);
  assert.equal(p1.rebounds, 16);
  assert.equal(p1.rpg, 8);
  assert.equal(p1.assists, 13);
  assert.equal(p1.apg, 6.5);
  assert.equal(p1.fgMade, 20);
  assert.equal(p1.fgAtt, 38);
  approx(p1.fgPct, 20 / 38, 'p1 fgPct');
  assert.equal(p1.threeMade, 6);
  assert.equal(p1.threeAtt, 14);
  assert.equal(p1.ftMade, 4);
  assert.equal(p1.ftAtt, 4);
  assert.equal(p1.ftPct, 1);
  assert.equal(p1.plusMinus, 0);

  const p3 = lines.find((l) => l.playerId === 'p3')!;
  assert.equal(p3.points, 55);
  assert.equal(p3.ppg, 27.5);
  assert.equal(p3.teamId, 'T2');

  const byPpg = sortLeaders(lines, 'ppg');
  assert.deepEqual(byPpg.map((l) => l.playerId), ['p3', 'p1', 'p2']);
  assert.deepEqual(sortLeaders(lines, 'ppg', 2).map((l) => l.playerId), ['p3', 'p1']);
  // 兩場比賽 gp 不足 20，命中率排行榜為空
  assert.deepEqual(sortLeaders(lines, 'fgPct'), []);
});

test('排行榜：命中率排行榜排除低出手／低出賽者', () => {
  const lines = [
    mkLine('A', { gp: 25, fgMade: 72, fgAtt: 120, fgPct: 0.6, threeMade: 96, threeAtt: 240, threePct: 0.4, ftMade: 64, ftAtt: 80, ftPct: 0.8 }),
    mkLine('B', { gp: 25, fgMade: 63, fgAtt: 90, fgPct: 0.7, threeMade: 20, threeAtt: 40, threePct: 0.5, ftMade: 54, ftAtt: 60, ftPct: 0.9 }),
    mkLine('C', { gp: 10, fgMade: 130, fgAtt: 200, fgPct: 0.65, threeMade: 40, threeAtt: 100, threePct: 0.4, ftMade: 80, ftAtt: 100, ftPct: 0.8 }),
    mkLine('D', { gp: 30, fgMade: 75, fgAtt: 150, fgPct: 0.5, threeMade: 76, threeAtt: 210, threePct: 76 / 210, ftMade: 20, ftAtt: 45, ftPct: 20 / 45 }),
  ];
  // 門檻見 BALANCE.leaderThresholds（2026-12-08 步驟 0）：整季投籃 100 次／三分 200 次／罰球 50 次，皆另要求 gp ≥ 20。
  // fg：B 出手 90 < 100、C 出賽 10 < 20，皆排除
  assert.deepEqual(sortLeaders(lines, 'fgPct').map((l) => l.playerId), ['A', 'D']);
  // 三分：B 出手 40 < 200、C 出賽不足，排除；A 240 次、D 210 次達標
  assert.deepEqual(sortLeaders(lines, 'threePct').map((l) => l.playerId), ['A', 'D']);
  // 罰球：D 出手 45 < 50 排除；B 0.9 高於 A 0.8
  assert.deepEqual(sortLeaders(lines, 'ftPct').map((l) => l.playerId), ['B', 'A']);
  // 門檻依已賽場數等比縮放（gamesPlayed 參數）：打完 20 場時三分門檻 round(200×20/82)=49，
  // B 40 次仍排除；打完 10 場時門檻 24 次，B 達標且 0.5 居首
  assert.deepEqual(sortLeaders(lines, 'threePct', undefined, 20).map((l) => l.playerId), ['A', 'D']);
  assert.deepEqual(sortLeaders(lines, 'threePct', undefined, 10).map((l) => l.playerId), ['B', 'A', 'D']);
  // 投籃門檻同理：打完 41 場時門檻 50 次，B 90 次達標且 0.7 居首
  assert.deepEqual(sortLeaders(lines, 'fgPct', undefined, 41).map((l) => l.playerId), ['B', 'A', 'D']);
  // gamesPlayed 超出 0–82 夾取為 82（季後賽場數不應把門檻放大）
  assert.deepEqual(sortLeaders(lines, 'threePct', undefined, 120).map((l) => l.playerId), ['A', 'D']);
});

// ------------------------------------------------------------------ 聯盟平均

test('leagueAverages：手造 2 場比賽驗證平均數計算正確', () => {
  const box1 = [
    mkBox('p1', { points: 25, rebounds: 8, offReb: 3, defReb: 5, assists: 6, steals: 2, blocks: 1, turnovers: 3, fgMade: 10, fgAtt: 20, threeMade: 3, threeAtt: 8, ftMade: 2, ftAtt: 2 }),
    mkBox('p2', { points: 15, rebounds: 5, offReb: 1, defReb: 4, assists: 4, steals: 1, blocks: 0, turnovers: 2, fgMade: 6, fgAtt: 12, threeMade: 1, threeAtt: 4, ftMade: 2, ftAtt: 4 }),
    mkBox('p3', { points: 30, rebounds: 7, offReb: 2, defReb: 5, assists: 5, steals: 1, blocks: 2, turnovers: 4, fgMade: 11, fgAtt: 22, threeMade: 4, threeAtt: 9, ftMade: 4, ftAtt: 5 }),
    mkBox('p4', { points: 12, rebounds: 6, offReb: 2, defReb: 4, assists: 3, steals: 0, blocks: 1, turnovers: 1, fgMade: 5, fgAtt: 10, threeMade: 0, threeAtt: 2, ftMade: 2, ftAtt: 2 }),
  ];
  const games = [
    mkGame('g1', '2026-10-21', 'T1', 'T2', 100, 90, 'final', box1),
    mkGame('g2', '2026-10-22', 'T2', 'T1', 95, 85, 'final', box1.map((b) => ({ ...b }))),
    mkGame('g3', '2026-10-23', 'T1', 'T2', null, null, 'scheduled', box1),
  ];
  const avg = leagueAverages(games);
  // 單場總計：得分 82、FG 32/64、三分 8/23、罰球 10/13、進攻籃板 8、籃板 26、助攻 18、失誤 10、抄截 4、阻攻 4
  // 回合總計：64 − 8 + 10 + 0.44×13 = 71.72；皆除以 games×2 = 4
  assert.equal(avg.games, 2);
  approx(avg.pts, 41, 'pts');
  approx(avg.poss, 35.86, 'poss');
  approx(avg.fgPct, 0.5, 'fgPct');
  approx(avg.threeAtt, 11.5, 'threeAtt');
  approx(avg.threePct, 8 / 23, 'threePct');
  approx(avg.ftPct, 10 / 13, 'ftPct');
  approx(avg.reb, 13, 'reb');
  approx(avg.ast, 9, 'ast');
  approx(avg.tov, 5, 'tov');
  approx(avg.stl, 2, 'stl');
  approx(avg.blk, 2, 'blk');

  const empty = leagueAverages([]);
  assert.equal(empty.games, 0);
  assert.equal(empty.pts, 0);
  assert.equal(empty.fgPct, 0);
});

// ------------------------------------------------------------------ 賽季推進

test('gamesOnDate：只回傳指定日期的比賽', () => {
  const league = buildMiniLeague('2026-10-20');
  assert.deepEqual(gamesOnDate(league.games, '2026-10-21').map((g) => g.id), ['g1']);
  assert.deepEqual(gamesOnDate(league.games, '2026-10-25'), []);
});

test('simulateUntil：小聯盟逐日推進、shouldStop 可中途停止', (t) => {
  if (skipIfNoSim(t)) return;
  const rng = createRng(42);

  // 逐日推進到 10/23（含當日）：打完 3 場
  const league = buildMiniLeague('2026-10-20');
  const r1 = simulateUntil(league, '2026-10-23', rng);
  assert.equal(r1.stoppedEarly, false);
  assert.equal(r1.played.length, 3);
  assert.deepEqual(r1.played.map((g) => g.id), ['g1', 'g2', 'g3']);
  assert.deepEqual(r1.played.map((g) => g.date), ['2026-10-21', '2026-10-22', '2026-10-23']);
  for (const g of r1.played) {
    assert.equal(g.status, 'final');
    assert.notEqual(g.homeScore, null);
    assert.notEqual(g.awayScore, null);
    assert.ok(g.boxScore.length > 0);
    assert.notEqual(g.quarterScores, null);
    assert.notEqual(g.possessions, null);
    assert.deepEqual(g.events, []); // 快速模擬不存逐回合文字
  }
  // 呼叫端寫回前，league.games 保持未打（本函式不直接改 league）
  assert.ok(league.games.every((g) => g.status === 'scheduled'));

  // 單日模擬
  const league2 = buildMiniLeague('2026-10-20');
  const day = simulateDay(league2, '2026-10-21', createRng(7));
  assert.equal(day.length, 1);
  assert.equal(day[0].id, 'g1');
  assert.equal(day[0].status, 'final');
  // 沒有比賽的日期回傳空陣列
  assert.deepEqual(simulateDay(league2, '2026-10-25', createRng(7)), []);

  // shouldStop：第二天開始前喊停，只打 1 場、標示提早停止
  const league3 = buildMiniLeague('2026-10-20');
  let checks = 0;
  const r3 = simulateUntil(league3, '2026-10-24', createRng(9), () => ++checks >= 2);
  assert.equal(r3.played.length, 1);
  assert.equal(r3.played[0].id, 'g1');
  assert.equal(r3.stoppedEarly, true);

  // endDate 在 currentDate 之前：什麼都不打、也不算提早停止
  const league4 = buildMiniLeague('2026-10-20');
  const r4 = simulateUntil(league4, '2026-10-19', createRng(9));
  assert.deepEqual(r4.played, []);
  assert.equal(r4.stoppedEarly, false);
});
