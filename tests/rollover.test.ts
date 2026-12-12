/** 階段 3 單元測試：換季＋歸檔＋序列化。跑法：node --test tests/rollover.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import { scheduleDatesForYear } from '../src/lib/schedule.ts';
import {
  archiveSeasonGames,
  contractsFromRoster,
  deserializeLeague,
  rolloverSeason,
  serializeLeague,
} from '../src/lib/rollover.ts';
import type { Contract, Game, League, Player, PlayerBoxScore, Position, Ratings, Team } from '../src/types.ts';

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

function mkPlayer(id: string, teamId: string | null, age: number, yearsInTeam: number): Player {
  return {
    id, teamId, name: id, nameZh: null, position: 'SG', secondaryPositions: [],
    jersey: 1, age, heightCm: 198, weightKg: 95, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam,
    ratings: baseRatings(75), overall: 75, potential: 75, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 25, isUntouchable: false,
    dataSource: 'estimated', dataNotes: null, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  };
}

function mkTeam(id: string, players: Player[]): Team {
  return {
    id, name: id, nameZh: id, abbreviation: id, conference: 'East', division: 'Atlantic', city: id,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.map((p) => p.id), gLeagueIds: [],
    tactics: {
      pace: 50, threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true },
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: 40, losses: 42,
    deadMoney: [], exceptionsUsed: {}, repeaterTaxYears: 0,
    tradeExceptions: [],
  };
}

function mkBox(playerId: string): PlayerBoxScore {
  return {
    playerId, minutes: 30, points: 12, rebounds: 4, assists: 3, steals: 1, blocks: 0,
    turnovers: 1, fouls: 2, fgMade: 5, fgAtt: 11, threeMade: 1, threeAtt: 3,
    ftMade: 1, ftAtt: 2, offReb: 1, defReb: 3, plusMinus: 5,
  };
}

function mkGame(
  id: string, date: string, home: string, away: string,
  status: 'scheduled' | 'final' = 'final',
  over: Partial<Game> = {},
): Game {
  return {
    id, season: 2026, date, homeTeamId: home, awayTeamId: away,
    homeScore: status === 'final' ? 110 : null,
    awayScore: status === 'final' ? 100 : null,
    status,
    isPlayoff: false, playoffRound: null, playoffGame: null, isPlayIn: false, isAllStar: false,
    boxScore: status === 'final' ? [mkBox(`${home}-p0`), mkBox(`${away}-p0`)] : [],
    events: [],
    quarterScores: status === 'final' ? { home: [28, 27, 30, 25], away: [25, 25, 25, 25] } : null,
    possessions: status === 'final' ? { home: 100, away: 100 } : null,
    ...over,
  };
}

function mkContract(playerId: string, teamId: string, yearsRemaining: number): Contract {
  return {
    id: `contract-${playerId}`, playerId, teamId, type: 'standard',
    annualSalaries: [10_000_000],
    // salaryByYear 為正規欄位：0 年缺口保留 1 筆當季薪資，其餘補到 yearsRemaining 長度。
    salaryByYear: yearsRemaining === 0
      ? [10_000_000]
      : Array.from({ length: yearsRemaining }, () => 10_000_000),
    yearsRemaining,
    // guaranteed 長度 = yearsRemaining（0 年者為空陣列，與 normalizeContract 一致）。
    guaranteed: Array.from({ length: yearsRemaining }, () => true),
    guaranteeDate: null,
    playerOption: false, teamOption: false, optionYear: null, optionExercised: false, noTradeClause: false,
    signedOn: null, acquiredOn: null, deadMoney: 0,
    // 階段 5 交易限制日期（新形狀須帶齊，見 serialize／deserialize round-trip 測試）
    signedDate: null, acquiredViaTradeDate: null, extensionDate: null, extensionRaisePct: null,
    signingException: null, birdRights: 'none', birdYears: 0, contractSource: 'estimated',
  };
}

/** 2 隊小聯盟（每隊 2 人），2 場已打完的例行賽＋1 場季後賽，另附 3 張合約（剩 1 年／剩 2 年／0 年缺口） */
function buildLeague(): League {
  const p1 = mkPlayer('T1-p0', 'T1', 28, 3);
  const p2 = mkPlayer('T1-p1', 'T1', 24, 1);
  const p3 = mkPlayer('T2-p0', 'T2', 30, 5);
  const p4 = mkPlayer('T2-p1', 'T2', 22, 0);
  const players = [p1, p2, p3, p4];
  return {
    id: 'test-league', name: 'Test', currentSeason: 2026,
    season: {
      id: '2026-27', year: 2026, currentDate: '2027-06-15', phase: 'offseason',
      standings: { T1: { wins: 40, losses: 42 }, T2: { wins: 42, losses: 40 } },
      championTeamId: 'T2', awards: [],
    },
    teams: [mkTeam('T1', [p1, p2]), mkTeam('T2', [p3, p4])],
    players,
    prospects: [], picks: [], draftPicks: [], staff: [],
    staffMarket: [], playerMorale: {}, teamChemistry: {}, tradeDemands: [],
    games: [
      mkGame('g1', '2026-10-21', 'T1', 'T2'),
      mkGame('g2', '2026-10-22', 'T2', 'T1'),
      mkGame('po1', '2027-05-01', 'T1', 'T2', 'final', { isPlayoff: true, playoffRound: 'finals', playoffGame: 1 }),
    ],
    transactions: [], history: [],
    seasonHistory: [{ season: 2026, championTeamId: 'T2', runnerUpTeamId: 'T1', fmvpPlayerId: 'T2-p0', awards: [], leaders: { scoring: 'T1-p0', rebounding: null, assists: null }, teamRecords: [], playerSeasons: [] }],
    contracts: [
      mkContract('T1-p0', 'T1', 1),
      mkContract('T1-p1', 'T1', 2),
      mkContract('T2-p0', 'T2', 0), // 資料缺口：不遞減、不列入到期
    ],
    expiredContracts: [],
    archivedGames: [],
    userTeamId: 'T1', seed: 42,
    createdAt: '2026-01-01', updatedAt: '2026-01-01', version: 1,
  };
}

// ------------------------------------------------------------------ 測試

test('scheduleDatesForYear：2026 回傳 BALANCE 原值，2027 整體平移一年', () => {
  const d26 = scheduleDatesForYear(2026);
  assert.equal(d26.seasonStart, '2026-10-21');
  assert.equal(d26.seasonEnd, '2027-04-11');
  assert.equal(d26.tradeDeadline, '2027-02-08');
  assert.equal(d26.allStarBreakStart, '2027-02-12');
  assert.equal(d26.allStarBreakEnd, '2027-02-17');
  const d27 = scheduleDatesForYear(2027);
  assert.equal(d27.seasonStart, '2027-10-21');
  assert.equal(d27.seasonEnd, '2028-04-11');
  assert.equal(d27.tradeDeadline, '2028-02-08');
  assert.equal(d27.allStarBreakStart, '2028-02-12');
  assert.equal(d27.allStarBreakEnd, '2028-02-17');
});

test('archiveSeasonGames：只留比分與各節比分，不留 box score；舊比賽移出 league.games', () => {
  const league = buildLeague();
  const archived = archiveSeasonGames(league, 2026);
  assert.equal(archived.length, 3);
  assert.deepEqual(archived.map((g) => g.id), ['g1', 'g2', 'po1']);
  for (const g of archived) {
    assert.equal(typeof g.homeScore, 'number');
    assert.equal(typeof g.awayScore, 'number');
    assert.ok(!('boxScore' in g));
    assert.ok(!('events' in g));
    assert.deepEqual(g.quarterScores, { home: [28, 27, 30, 25], away: [25, 25, 25, 25] });
  }
  assert.equal(league.games.length, 0);
  assert.equal(league.archivedGames?.length, 3);
  // 再次歸檔同一季：無比賽可歸，空陣列、不拋錯
  assert.deepEqual(archiveSeasonGames(league, 2026), []);
});

test('archiveSeasonGames：該季有未打完的比賽時拋錯、不靜默丟棄', () => {
  const league = buildLeague();
  league.games.push(mkGame('g3', '2027-04-10', 'T1', 'T2', 'scheduled'));
  assert.throws(() => archiveSeasonGames(league, 2026), /未打完/);
  assert.equal(league.games.length, 4); // 拋錯後原比賽全數保留
});

test('rolloverSeason：年份＋1、年齡＋1、新賽程 1230 場、戰績歸零、phase 回 preseason', () => {
  const league = buildLeague();
  const r = rolloverSeason(league, createRng(5));
  assert.equal(r.fromSeason, 2026);
  assert.equal(r.toSeason, 2027);
  assert.equal(r.archivedGames, 3);
  assert.equal(r.newSeasonStart, '2027-10-21');
  assert.equal(league.currentSeason, 2027);
  assert.equal(league.season.year, 2027);
  assert.equal(league.season.id, '2027-28');
  assert.equal(league.season.currentDate, '2027-10-20');
  assert.equal(league.season.phase, 'preseason');
  assert.deepEqual(league.season.standings, {});
  assert.equal(league.season.championTeamId, null);
  assert.equal(league.games.length, 1230);
  assert.ok(league.games.every((g) => g.season === 2027 && g.status === 'scheduled'));
  assert.equal(league.archivedGames?.length, 3);
  // 年齡＋1、名單內球員 yearsInTeam＋1
  assert.equal(league.players.find((p) => p.id === 'T1-p0')!.age, 29);
  assert.equal(league.players.find((p) => p.id === 'T1-p0')!.yearsInTeam, 4);
  assert.equal(league.players.find((p) => p.id === 'T2-p1')!.yearsInTeam, 1);
  // 戰績歸零
  assert.ok(league.teams.every((t) => t.wins === 0 && t.losses === 0));
  // 歷史保留累積
  assert.equal(league.seasonHistory?.length, 1);
  assert.equal(league.seasonHistory?.[0].championTeamId, 'T2');
});

test('rolloverSeason：合約 yearsRemaining−1，只有 1→0 者列為到期；0 年缺口不動', () => {
  const league = buildLeague();
  const r = rolloverSeason(league, createRng(5));
  const byId = new Map(league.contracts!.map((c) => [c.playerId, c]));
  assert.equal(byId.get('T1-p0')!.yearsRemaining, 0);
  assert.equal(byId.get('T1-p1')!.yearsRemaining, 1);
  assert.equal(byId.get('T2-p0')!.yearsRemaining, 0); // 缺口：本來就是 0，不動
  assert.equal(r.expiredContracts.length, 1);
  assert.deepEqual(r.expiredContracts[0], {
    playerId: 'T1-p0', teamId: 'T1', contractId: 'contract-T1-p0',
  });
  assert.deepEqual(league.expiredContracts, r.expiredContracts);
  // 到期者仍留在隊上（階段 4 才處理離隊）
  assert.equal(league.players.find((p) => p.id === 'T1-p0')!.teamId, 'T1');
  assert.ok(league.teams.find((t) => t.id === 'T1')!.rosterIds.includes('T1-p0'));
});

test('rolloverSeason：連續換季兩次，合約逐年遞減、第二年到期者才列入', () => {
  const league = buildLeague();
  rolloverSeason(league, createRng(5));
  // 第二季須先打完才能再換季（未打完就換季應拋錯，見上一測試的精神）：
  // 此處把 2027-28 賽程全標為打完（比分隨意，只驗換季邏輯）
  for (const g of league.games) {
    g.status = 'final';
    g.homeScore = 110;
    g.awayScore = 100;
  }
  const r2 = rolloverSeason(league, createRng(6));
  assert.equal(league.currentSeason, 2028);
  assert.equal(league.season.currentDate, '2028-10-20');
  assert.equal(r2.archivedGames, 1230);
  assert.equal(r2.expiredContracts.length, 1);
  assert.equal(r2.expiredContracts[0].playerId, 'T1-p1');
  assert.equal(league.players.find((p) => p.id === 'T1-p0')!.age, 30);
});

test('contractsFromRoster：只有 teamId 非 null 且年數已知者建合約', () => {
  const contracts = contractsFromRoster([
    { id: 'A-p1', teamId: 'A', contractYearsRemaining: 2, salary2026_27: 5_000_000, contractType: 'standard' },
    { id: 'A-p2', teamId: 'A', contractYearsRemaining: null, salary2026_27: 1_000_000 },
    { id: 'FA-p1', teamId: null, contractYearsRemaining: 1, salary2026_27: 1_000_000 },
    { id: 'A-p3', teamId: 'A', contract: { yearsRemaining: 1, salary2026_27: 2_000_000 } },
  ]);
  assert.equal(contracts.length, 2);
  assert.equal(contracts[0].id, 'contract-A-p1');
  assert.deepEqual(contracts[0].annualSalaries, [5_000_000]);
  assert.equal(contracts[1].playerId, 'A-p3');
});

test('serializeLeague／deserializeLeague：JSON round-trip 內容一致，壞檔拋錯', () => {
  const league = buildLeague();
  rolloverSeason(league, createRng(5));
  const json = serializeLeague(league);
  assert.ok(json.length > 1000);
  const back = deserializeLeague(json);
  assert.equal(back.currentSeason, 2027);
  assert.equal(back.teams.length, 2);
  assert.equal(back.players.length, 4);
  assert.equal(back.games.length, 1230);
  assert.equal(back.archivedGames?.length, 3);
  assert.equal(back.seasonHistory?.length, 1);
  // 階段 10：讀檔補 saveVersion=2，其餘內容與原聯盟一致。
  assert.equal(back.saveVersion, 2);
  league.saveVersion = 2;
  assert.deepEqual(back, league);
  assert.throws(() => deserializeLeague('not json'), /不是有效的 JSON/);
  assert.throws(() => deserializeLeague('{"id": 1}'), /缺少 id／teams／players/);
  assert.throws(() => deserializeLeague('{"id":"x","teams":[],"players":[],"season":{}}'), /缺少 season／version/);
});
