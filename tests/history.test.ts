/** 階段 3 單元測試：歷史紀錄。跑法：node --test tests/history.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { selectAwards } from '../src/lib/awards.ts';
import type { AwardBallot } from '../src/types.ts';
import { recordSeason, appendSeasonHistory, getPlayerCareer, awardsByPlayer } from '../src/lib/history.ts';
import type { PlayerSeasonLine } from '../src/lib/seasonStats.ts';
import type { League, Player, Position, Ratings, Team } from '../src/types.ts';

const RATING_KEYS = [
  'closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk',
  'postControl', 'hands', 'ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision',
  'passingIQ', 'interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ',
  'lateralQuickness', 'offensiveRebound', 'defensiveRebound', 'speed', 'acceleration',
  'strength', 'vertical', 'stamina', 'hustle', 'durability', 'offensiveConsistency',
  'defensiveConsistency', 'intangibles',
] as const;

function baseRatings(value = 70): Ratings {
  return Object.fromEntries(RATING_KEYS.map((k) => [k, value])) as unknown as Ratings;
}

function mkPlayer(id: string, teamId: string | null, overall: number, position: Position): Player {
  return {
    id, teamId, name: id, nameZh: null, position, secondaryPositions: [],
    jersey: 1, age: 25, heightCm: 198, weightKg: 95, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam: 3,
    ratings: baseRatings(), overall, potential: overall, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 25, isUntouchable: false,
    stats2025_26: { gp: 78, ppg: 10 },
    dataSource: 'estimated', dataNotes: null, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  };
}

function mkTeam(id: string, players: Player[]): Team {
  return {
    id, name: id, nameZh: id, abbreviation: id, conference: 'East', division: 'Atlantic', city: id,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.map((p) => p.id), twoWayIds: [], gLeagueIds: [],
    tactics: {
      pace: 50, threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true },
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: 0, losses: 0,
  };
}

function mkLine(playerId: string, teamId: string, over: Partial<PlayerSeasonLine> = {}): PlayerSeasonLine {
  const gp = over.gp ?? 78;
  const ppg = over.ppg ?? 12;
  const rpg = over.rpg ?? 4;
  const apg = over.apg ?? 3;
  return {
    playerId, teamId, gp,
    minutes: gp * 28, points: ppg * gp, rebounds: rpg * gp, assists: apg * gp,
    steals: 1 * gp, blocks: 0.5 * gp, turnovers: 2 * gp, fouls: 2 * gp,
    fgMade: 5 * gp, fgAtt: 11 * gp, threeMade: 1.5 * gp, threeAtt: 4 * gp,
    ftMade: 2 * gp, ftAtt: 2.5 * gp, offReb: rpg * gp * 0.25, defReb: rpg * gp * 0.75,
    plusMinus: 0,
    ppg, rpg, apg, spg: 1, bpg: 0.5, fgPct: 0.45, threePct: 0.37, ftPct: 0.8,
    ...over,
  };
}

function mkLeague(season: number, currentDate: string): League {
  const mkSquad = (tid: string): Player[] => {
    const specs: Array<[Position, number]> = [
      ['PG', 88], ['SG', 86], ['SF', 84], ['PF', 82], ['C', 80],
    ];
    return specs.map(([pos, ov], i) => mkPlayer(`${tid}-p${i}`, tid, ov, pos));
  };
  const t1 = mkSquad('T1');
  const t2 = mkSquad('T2');
  const t3 = mkSquad('T3');
  const t4 = mkSquad('T4');
  return {
    id: 'test-league', name: 'Test', currentSeason: season,
    season: {
      id: `${season}-${String(season + 1).slice(2)}`, year: season, currentDate, phase: 'awards',
      standings: {
        T1: { wins: 60, losses: 22 }, T2: { wins: 55, losses: 27 },
        T3: { wins: 40, losses: 42 }, T4: { wins: 25, losses: 57 },
      },
      championTeamId: null, awards: [],
    },
    teams: [mkTeam('T1', t1), mkTeam('T2', t2), mkTeam('T3', t3), mkTeam('T4', t4)],
    players: [...t1, ...t2, ...t3, ...t4],
    prospects: [], picks: [], staff: [], games: [],
    transactions: [], history: [], userTeamId: 'T1', seed: 42,
    createdAt: '2026-01-01', updatedAt: '2026-01-01', version: 1,
  };
}

/** 手工票選單：MVP 得主 T1-p0、AllNBA1 五人 */
function mkBallots(): AwardBallot[] {
  const cand = (playerId: string, score: number, votes: number, teamId = 'T1') => (
    { playerId, coachId: null, teamId, score, votes }
  );
  return [
    {
      type: 'MVP', winnerPlayerId: 'T1-p0', winnerCoachId: null, winnerTeamId: 'T1',
      candidates: [
        cand('T1-p0', 60, 60), cand('T2-p0', 50, 25), cand('T3-p0', 30, 10),
        cand('T4-p0', 10, 3), cand('T1-p1', 5, 2),
      ],
    },
    {
      type: 'AllNBA1', winnerPlayerId: 'T1-p0', winnerCoachId: null, winnerTeamId: 'T1',
      candidates: [
        cand('T1-p0', 60, 30), cand('T1-p1', 50, 25), cand('T2-p2', 45, 20),
        cand('T2-p3', 40, 15), cand('T1-p4', 35, 10),
      ],
    },
  ];
}

function mkLines(league: League): PlayerSeasonLine[] {
  // T1-p0 得分王（30 分）、T2-p4 籃板王（12 板）、T1-p0 助攻王（9 助）
  return league.players.map((p) => {
    if (p.id === 'T1-p0') return mkLine(p.id, 'T1', { ppg: 30, rpg: 6, apg: 9 });
    if (p.id === 'T2-p4') return mkLine(p.id, 'T2', { ppg: 14, rpg: 12, apg: 2 });
    return mkLine(p.id, p.teamId!);
  });
}

// ------------------------------------------------------------------ recordSeason

test('recordSeason：冠軍／亞軍／FMVP／數據王／球隊戰績／球員季後賽數據', () => {
  const league = mkLeague(2026, '2027-06-20');
  const lines = mkLines(league);
  const playoffLines = [
    mkLine('T1-p0', 'T1', { gp: 20, ppg: 32, rpg: 7, apg: 8 }),
    mkLine('T2-p0', 'T2', { gp: 18, ppg: 25, rpg: 5, apg: 6 }),
  ];
  const bracket = {
    championTeamId: 'T1', runnerUpTeamId: 'T2', fmvpPlayerId: 'T1-p0',
    results: { T1: 'champion', T2: 'runnerUp', T3: 'conferenceFinals', T4: 'firstRound' } as Record<string, 'champion' | 'runnerUp' | 'conferenceFinals' | 'firstRound'>,
  };
  const h = recordSeason(league, bracket, mkBallots(), lines, playoffLines);
  assert.equal(h.season, 2026);
  assert.equal(h.championTeamId, 'T1');
  assert.equal(h.runnerUpTeamId, 'T2');
  assert.equal(h.fmvpPlayerId, 'T1-p0');
  assert.equal(h.leaders.scoring, 'T1-p0');
  assert.equal(h.leaders.rebounding, 'T2-p4');
  assert.equal(h.leaders.assists, 'T1-p0');
  assert.deepEqual(
    h.teamRecords.find((r) => r.teamId === 'T1'),
    { teamId: 'T1', wins: 60, losses: 22, playoffResult: 'champion' },
  );
  assert.equal(h.teamRecords.find((r) => r.teamId === 'T3')!.playoffResult, 'conferenceFinals');
  const star = h.playerSeasons.find((p) => p.playerId === 'T1-p0')!;
  assert.equal(star.regular.ppg, 30);
  assert.equal(star.playoff?.ppg, 32);
  assert.deepEqual([...star.awards].sort(), ['AllNBA1', 'MVP']);
  const bench = h.playerSeasons.find((p) => p.playerId === 'T3-p1')!;
  assert.equal(bench.playoff, null);
  assert.deepEqual(bench.awards, []);
  // 純資料：可 JSON 往返
  assert.deepEqual(JSON.parse(JSON.stringify(h)), h);
});

test('recordSeason：bracket 為 null 時冠軍為 null、季後賽結果皆為 notPlayed', () => {
  const league = mkLeague(2026, '2027-04-15');
  const h = recordSeason(league, null, mkBallots(), mkLines(league), []);
  assert.equal(h.championTeamId, null);
  assert.equal(h.runnerUpTeamId, null);
  assert.equal(h.fmvpPlayerId, null);
  assert.ok(h.teamRecords.every((r) => r.playoffResult === 'notPlayed'));
  assert.ok(h.playerSeasons.every((p) => p.playoff === null));
});

test('recordSeason：數據王排除小樣本（出賽 < 20 場）', () => {
  const league = mkLeague(2026, '2027-06-20');
  const lines = mkLines(league);
  // T4-p0 只打 5 場、場均 40 分，不應成為得分王
  lines.find((l) => l.playerId === 'T4-p0')!.gp = 5;
  lines.find((l) => l.playerId === 'T4-p0')!.ppg = 40;
  const h = recordSeason(league, null, [], lines, []);
  assert.equal(h.leaders.scoring, 'T1-p0');
});

test('awardsByPlayer：個人獎只算得主、陣容獎算全體入選者、教練獎不算球員', () => {
  const map = awardsByPlayer([
    ...mkBallots(),
    {
      type: 'CoachOfYear', winnerPlayerId: null, winnerCoachId: 'T1-coach', winnerTeamId: 'T1',
      candidates: [{ playerId: null, coachId: 'T1-coach', teamId: 'T1', score: 10, votes: 100 }],
    },
  ]);
  assert.deepEqual([...(map.get('T1-p0') ?? [])].sort(), ['AllNBA1', 'MVP']);
  assert.deepEqual(map.get('T2-p2'), ['AllNBA1']);
  // MVP 第二名不是得主，不算入選
  assert.equal(map.get('T2-p0'), undefined);
  assert.equal(map.size, 5); // T1-p0、T1-p1、T2-p2、T2-p3、T1-p4
});

// ------------------------------------------------------------------ appendSeasonHistory + getPlayerCareer

test('appendSeasonHistory：寫入 seasonHistory 與 history 事件；兩季累積；生涯查詢', () => {
  const league = mkLeague(2026, '2027-06-20');
  const lines2026 = mkLines(league);
  const h2026 = recordSeason(league, {
    championTeamId: 'T1', runnerUpTeamId: 'T2', fmvpPlayerId: 'T1-p0',
    results: { T1: 'champion', T2: 'runnerUp', T3: 'conferenceFinals', T4: 'firstRound' },
  }, mkBallots(), lines2026, [mkLine('T1-p0', 'T1', { gp: 20, ppg: 32 })]);
  appendSeasonHistory(league, h2026);
  assert.equal(league.seasonHistory?.length, 1);
  assert.equal(league.seasonHistory![0].season, 2026);
  // history 事件：冠軍 1 筆＋MVP 1 筆＋AllNBA1 1 筆
  assert.equal(league.history.length, 3);
  assert.equal(league.history[0].kind, 'championship');
  assert.equal(league.history[0].teamId, 'T1');
  assert.ok(league.history.every((r) => r.date === '2027-06-20'));

  // 第二季：換隊＋換人奪冠，T1-p0 轉隊到 T2、得分下滑、無獎項
  league.currentSeason = 2027;
  league.season.currentDate = '2028-06-18';
  league.season.standings = {
    T1: { wins: 45, losses: 37 }, T2: { wins: 62, losses: 20 },
    T3: { wins: 38, losses: 44 }, T4: { wins: 30, losses: 52 },
  };
  const lines2027 = league.players.map((p) => {
    if (p.id === 'T1-p0') return mkLine('T1-p0', 'T2', { ppg: 18, rpg: 5, apg: 6 });
    if (p.id === 'T2-p0') return mkLine('T2-p0', 'T2', { ppg: 31, rpg: 6, apg: 8 });
    return mkLine(p.id, p.teamId!);
  });
  const ballots2027: AwardBallot[] = [{
    type: 'MVP', winnerPlayerId: 'T2-p0', winnerCoachId: null, winnerTeamId: 'T2',
    candidates: [{ playerId: 'T2-p0', coachId: null, teamId: 'T2', score: 60, votes: 100 }],
  }];
  const h2027 = recordSeason(league, {
    championTeamId: 'T2', runnerUpTeamId: 'T1', fmvpPlayerId: 'T2-p0',
    results: { T2: 'champion', T1: 'runnerUp', T3: 'firstRound', T4: 'missedPlayoffs' },
  }, ballots2027, lines2027, []);
  appendSeasonHistory(league, h2027);
  assert.equal(league.seasonHistory?.length, 2);
  assert.deepEqual(league.seasonHistory!.map((s) => s.season), [2026, 2027]);
  assert.equal(league.history.length, 3 + 2); // 第二季：冠軍＋MVP

  // 生涯查詢：T1-p0 兩季、第一季有 MVP＋AllNBA1、第二季轉隊且無獎項
  const career = getPlayerCareer(league, 'T1-p0');
  assert.equal(career.length, 2);
  assert.equal(career[0].season, 2026);
  assert.equal(career[0].teamId, 'T1');
  assert.equal(career[0].regular.ppg, 30);
  assert.equal(career[0].playoff?.ppg, 32);
  assert.deepEqual([...career[0].awards].sort(), ['AllNBA1', 'MVP']);
  assert.equal(career[1].season, 2027);
  assert.equal(career[1].teamId, 'T2');
  assert.equal(career[1].regular.ppg, 18);
  assert.equal(career[1].playoff, null);
  assert.deepEqual(career[1].awards, []);

  // 查無此人回傳空陣列
  assert.deepEqual(getPlayerCareer(league, 'nobody'), []);
  // 兩季皆可 JSON 往返（純資料）
  assert.deepEqual(JSON.parse(JSON.stringify(league.seasonHistory)), league.seasonHistory);
});

// ------------------------------------------------------------------ 與 selectAwards 的整合

test('整合：selectAwards 輸出可直接餵給 recordSeason，MVP 得主進生涯獎項', () => {
  const league = mkLeague(2026, '2027-06-20');
  const lines = mkLines(league);
  // 讓 T1-p0 的數據明顯領先，確保他拿 MVP
  Object.assign(lines.find((l) => l.playerId === 'T1-p0')!, mkLine('T1-p0', 'T1', { ppg: 30, rpg: 6, apg: 9 }));
  const ballots = selectAwards({
    season: 2026, lines, standings: [
      { teamId: 'T1', wins: 60, losses: 22, winPct: 60 / 82, gamesBehind: 0, homeWins: 0, homeLosses: 0, awayWins: 0, awayLosses: 0, last10Wins: 0, last10Losses: 0, streak: 0, conferenceRank: 1, divisionRank: 1, seed: 1 },
      { teamId: 'T2', wins: 55, losses: 27, winPct: 55 / 82, gamesBehind: 0, homeWins: 0, homeLosses: 0, awayWins: 0, awayLosses: 0, last10Wins: 0, last10Losses: 0, streak: 0, conferenceRank: 2, divisionRank: 1, seed: 2 },
      { teamId: 'T3', wins: 40, losses: 42, winPct: 40 / 82, gamesBehind: 0, homeWins: 0, homeLosses: 0, awayWins: 0, awayLosses: 0, last10Wins: 0, last10Losses: 0, streak: 0, conferenceRank: 3, divisionRank: 1, seed: 3 },
      { teamId: 'T4', wins: 25, losses: 57, winPct: 25 / 82, gamesBehind: 0, homeWins: 0, homeLosses: 0, awayWins: 0, awayLosses: 0, last10Wins: 0, last10Losses: 0, streak: 0, conferenceRank: 4, divisionRank: 1, seed: 4 },
    ],
    players: league.players, teams: league.teams, staff: [],
  });
  assert.equal(ballots.length, 13);
  const h = recordSeason(league, {
    championTeamId: 'T1', runnerUpTeamId: 'T2', fmvpPlayerId: 'T1-p0',
    results: { T1: 'champion', T2: 'runnerUp', T3: 'firstRound', T4: 'missedPlayoffs' },
  }, ballots, lines, []);
  const mvpId = ballots.find((b) => b.type === 'MVP')!.winnerPlayerId!;
  const career = getPlayerCareer({ ...league, seasonHistory: [h] }, mvpId);
  assert.equal(career.length, 1);
  assert.ok(career[0].awards.includes('MVP'));
});
