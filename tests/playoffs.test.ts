/** 階段 3 單元測試：附加賽＋季後賽。跑法：node --test tests/playoffs.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { defaultRotation, type RotationPlan } from '../src/lib/rotation.ts';
import { canSimulate } from '../src/lib/sim.ts';
import { BALANCE, TEAMS_META } from '../src/config.ts';
import {
  simulatePlayIn,
  simulateSeries,
  simulatePlayoffs,
  createBracket,
  runBracketRound,
  flattenBracketGames,
  playoffRotation,
  aggregatePlayoffStats,
  selectFinalsMvp,
  bracketSummary,
  type PlayoffSeries,
} from '../src/lib/playoffs.ts';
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

function mkPlayer(id: string, teamId: string | null, level: number, position: Position): Player {
  return {
    id, teamId, name: id, nameZh: null, position, secondaryPositions: [],
    jersey: 1, age: 25, heightCm: 198, weightKg: 95, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam: 1,
    ratings: baseRatings(level), overall: level, potential: level, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 25, isUntouchable: false,
    dataSource: 'estimated', dataNotes: null, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  };
}

function mkSquad(teamId: string, level: number): Player[] {
  const specs: Position[] = ['PG', 'PG', 'SG', 'SG', 'SF', 'SF', 'PF', 'PF', 'C', 'C'];
  return specs.map((pos, i) => mkPlayer(`${teamId}-p${i}`, teamId, level, pos));
}

function defaultTactics(): Team['tactics'] {
  return {
    pace: 50, threePointTendency: 50,
    playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
    defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
    roles: {},
  };
}

function mkTeam(id: string, players: Player[], conference: 'East' | 'West', division: string): Team {
  return {
    id, name: id, nameZh: id, abbreviation: id, conference, division, city: id,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.map((p) => p.id), twoWayIds: [], gLeagueIds: [],
    tactics: defaultTactics(),
    rotation: defaultRotation(players),
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: 0, losses: 0,
  };
}

function mkGame(
  id: string, date: string, home: string, away: string,
  homeScore: number, awayScore: number, boxScore: PlayerBoxScore[] = [],
): Game {
  return {
    id, season: 2026, date, homeTeamId: home, awayTeamId: away,
    homeScore, awayScore, status: 'final',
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

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * 模擬小聯盟：每區 perConf 隊（E01..／W01..），例行賽為區內單循環、
 * 排名高者（數字小者）全勝（E01 9 勝 0 敗、E02 8 勝 1 敗……），
 * 故種子順序即隊名順序；flips 可翻轉指定對戰（[勝隊, 敗隊]），用於 tiebreaker 測試。
 * levels 可指定各隊能力值（強隊 95、弱隊 50，預設 75）。
 */
function buildMockLeague(opts: {
  perConf?: number;
  levels?: Record<string, number>;
  flips?: Array<[string, string]>;
} = {}): League {
  const perConf = opts.perConf ?? 10;
  const levels = opts.levels ?? {};
  const flips = new Set((opts.flips ?? []).map(([w, l]) => `${w}>${l}`));
  const teams: Team[] = [];
  const players: Player[] = [];
  const games: Game[] = [];
  let day = 0;
  for (const conf of ['East', 'West'] as const) {
    const prefix = conf === 'East' ? 'E' : 'W';
    const ids = Array.from({ length: perConf }, (_, i) => `${prefix}${String(i + 1).padStart(2, '0')}`);
    const divs = ['Atlantic', 'Central', 'Southeast'];
    for (let i = 0; i < ids.length; i++) {
      const squad = mkSquad(ids[i], levels[ids[i]] ?? 75);
      players.push(...squad);
      teams.push(mkTeam(ids[i], squad, conf, divs[Math.floor(i / 4)]));
    }
    // 區內單循環：i<j 時 i 勝，除非 flips 指定 j 勝 i
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const flipped = flips.has(`${ids[j]}>${ids[i]}`);
        const home = flipped ? ids[j] : ids[i];
        const away = flipped ? ids[i] : ids[j];
        games.push(mkGame(
          `REG-${conf}-${ids[i]}-${ids[j]}`, addDays('2026-10-21', day++),
          home, away, 100, 90,
        ));
      }
    }
  }
  return {
    id: 'test-league', name: 'Test', currentSeason: 2026,
    season: {
      id: '2026-27', year: 2026, currentDate: '2027-04-11', phase: 'playIn',
      standings: {}, championTeamId: null, awards: [],
    },
    teams, players, prospects: [], picks: [], staff: [], games,
    transactions: [], history: [], userTeamId: 'E01', seed: 42,
    createdAt: '2026-01-01', updatedAt: '2026-01-01', version: 1,
  };
}

/** 真實名單聯盟（30 隊，rotation 以 defaultRotation 產生），供系列賽測試用 */
function buildRealLeague(): League {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = data.players as Player[];
  const byTeam = new Map<string, Player[]>();
  for (const p of players) {
    if (!p.teamId) continue;
    if (!byTeam.has(p.teamId)) byTeam.set(p.teamId, []);
    byTeam.get(p.teamId)!.push(p);
  }
  const teams: Team[] = TEAMS_META.map((m) => mkTeam(m.id, byTeam.get(m.id)!, m.conference, m.division));
  return {
    id: 'real-league', name: 'Real', currentSeason: 2026,
    season: {
      id: '2026-27', year: 2026, currentDate: '2027-04-11', phase: 'playoffs',
      standings: {}, championTeamId: null, awards: [],
    },
    teams, players, prospects: [], picks: [], staff: [], games: [],
    transactions: [], history: [], userTeamId: 'LAL', seed: 42,
    createdAt: '2026-01-01', updatedAt: '2026-01-01', version: 1,
  };
}

// ------------------------------------------------------------------ 附加賽

test('附加賽四種結果組合：7-8 勝者為第 7 種子、9-10 敗者淘汰、決定戰勝者為第 8 種子', () => {
  // 強隊 95、弱隊 50：強隊幾乎必勝；四種組合由 7-8 與 9-10 的強弱配置決定。
  // 決定戰主場為 7-8 戰敗者（主場優勢擋不住 45 分的能力差距）。
  const combos: Array<{
    label: string;
    levels: Record<string, number>;
    seeds7: string; seeds8: string; eliminated: string[];
  }> = [
    {
      label: '7 勝 8、9 勝 10、9 勝決定戰',
      levels: { E07: 95, E08: 50, E09: 95, E10: 50, W07: 95, W08: 50, W09: 95, W10: 50 },
      seeds7: '07', seeds8: '09', eliminated: ['08', '10'],
    },
    {
      label: '7 勝 8、10 勝 9、10 勝決定戰',
      levels: { E07: 95, E08: 50, E09: 50, E10: 95, W07: 95, W08: 50, W09: 50, W10: 95 },
      seeds7: '07', seeds8: '10', eliminated: ['08', '09'],
    },
    {
      label: '8 勝 7、9 勝 10、9 勝決定戰',
      levels: { E07: 50, E08: 95, E09: 95, E10: 50, W07: 50, W08: 95, W09: 95, W10: 50 },
      seeds7: '08', seeds8: '09', eliminated: ['07', '10'],
    },
    {
      label: '8 勝 7、10 勝 9、10 勝決定戰',
      levels: { E07: 50, E08: 95, E09: 50, E10: 95, W07: 50, W08: 95, W09: 50, W10: 95 },
      seeds7: '08', seeds8: '10', eliminated: ['07', '09'],
    },
  ];
  for (const combo of combos) {
    const league = buildMockLeague({ levels: combo.levels });
    let found: ReturnType<typeof simulatePlayIn> | null = null;
    for (let seed = 0; seed < 30; seed++) {
      const result = simulatePlayIn(league, createRng(seed));
      if (result.seeds.east[7] === `E${combo.seeds7}` && result.seeds.east[8] === `E${combo.seeds8}`) {
        found = result;
        break;
      }
    }
    assert.ok(found, `${combo.label}：30 個種子內應出現此組合`);
    const r = found!;
    // 兩區結果一致（同樣強弱配置）
    assert.equal(r.seeds.west[7], `W${combo.seeds7}`, `${combo.label} 西區第 7 種子`);
    assert.equal(r.seeds.west[8], `W${combo.seeds8}`, `${combo.label} 西區第 8 種子`);
    // 淘汰者：每區 2 隊（9-10 敗者＋決定戰敗者），共 4 隊
    assert.equal(r.eliminated.length, 4, `${combo.label} 應淘汰 4 隊`);
    for (const conf of ['E', 'W'] as const) {
      for (const num of combo.eliminated) {
        assert.ok(r.eliminated.includes(`${conf}${num}`), `${combo.label} ${conf}${num} 應被淘汰`);
      }
    }
    // 每區 3 場、共 6 場；旗標與日期
    assert.equal(r.games.length, 6, `${combo.label} 附加賽共 6 場`);
    for (const g of r.games) {
      assert.equal(g.isPlayIn, true, `${g.id} 應為附加賽`);
      assert.equal(g.isPlayoff, false, `${g.id} 不應算季後賽`);
      assert.equal(g.playoffRound, 'playIn', `${g.id} playoffRound 應為 playIn`);
      assert.equal(g.status, 'final');
    }
    const firstDate = r.games[0].date;
    const deciderDate = r.games[2].date;
    assert.ok(deciderDate > firstDate, `${combo.label} 決定戰應晚於首日（${firstDate} → ${deciderDate}）`);
    // 7-8 戰主場為第 7 名、9-10 戰主場為第 9 名、決定戰主場為 7-8 戰敗者
    const g78 = r.games.find((g) => g.id.includes('E78'))!;
    assert.equal(g78.homeTeamId, 'E07');
    assert.equal(g78.awayTeamId, 'E08');
    const g910 = r.games.find((g) => g.id.includes('E910'))!;
    assert.equal(g910.homeTeamId, 'E09');
    assert.equal(g910.awayTeamId, 'E10');
  }
});

test('附加賽種子決定：參賽者為例行賽第 7–10 名；同勝率時對戰成績決定 7／8 名', () => {
  // 基本情況：單循環全勝排序，7-8 戰為 E07（主）打 E08、9-10 戰為 E09（主）打 E10
  const league = buildMockLeague();
  const r = simulatePlayIn(league, createRng(1));
  const g78 = r.games.find((g) => g.id.includes('E78'))!;
  assert.equal(g78.homeTeamId, 'E07', '第 7 名應主場打第 8 名');
  assert.equal(g78.awayTeamId, 'E08');
  const g910 = r.games.find((g) => g.id.includes('E910'))!;
  assert.equal(g910.homeTeamId, 'E09');
  assert.equal(g910.awayTeamId, 'E10');

  // Tiebreaker：翻轉 E08 勝 E05，使 E07／E08 同為 3 勝 6 敗；
  // 對戰 E07 勝 E08，故 E07 仍為第 7 名、E08 第 8 名（E05／E06 同為 4 勝，
  // 對戰 E05 勝 E06，E05 第 5、E06 第 6，不影響 7／8 名）。
  const tied = buildMockLeague({ flips: [['E08', 'E05']] });
  const r2 = simulatePlayIn(tied, createRng(1));
  const g78b = r2.games.find((g) => g.id.includes('E78'))!;
  assert.equal(g78b.homeTeamId, 'E07', '同勝率且對戰佔優者應為第 7 名');
  assert.equal(g78b.awayTeamId, 'E08');
});

// ------------------------------------------------------------------ 季後賽輪替

test('季後賽輪替：先發每人 ＋3 分鐘、輪替縮到 8 人、總和 240、boost 可調', () => {
  const league = buildMockLeague();
  const team = league.teams.find((t) => t.id === 'E01')!;
  const players = league.players.filter((p) => p.teamId === 'E01');
  const base = defaultRotation(players);
  const plan = playoffRotation(team, players);

  assert.deepEqual(plan.starters, base.starters, '先發不變');
  assert.equal(plan.starters.length + plan.benchOrder.length, BALANCE.playoffs.rotation.rotationSize, '輪替共 8 人');
  assert.equal(plan.benchOrder.length, 3, '替補 3 人');
  assert.deepEqual(canSimulate(plan), { ok: true, issues: [] }, '季後賽輪替須能直接模擬');
  const sum = Object.values(plan.targetMinutes).reduce((a, b) => a + b, 0);
  assert.equal(sum, 240, '目標分鐘總和為 240');
  for (const id of plan.starters) {
    assert.equal(
      plan.targetMinutes[id],
      Math.min(BALANCE.playoffs.rotation.starterMaxMinutes, base.targetMinutes[id] + BALANCE.playoffs.rotation.starterBoostMinutes),
      `先發 ${id} 應為原目標＋${BALANCE.playoffs.rotation.starterBoostMinutes}`,
    );
    assert.ok(plan.targetMinutes[id] > base.targetMinutes[id], `先發 ${id} 分鐘應高於例行賽`);
  }
  // boost 參數：＋5 分鐘
  const boosted = playoffRotation(team, players, 5);
  for (const id of boosted.starters) {
    assert.equal(boosted.targetMinutes[id], Math.min(42, base.targetMinutes[id] + 5));
  }
  assert.deepEqual(canSimulate(boosted), { ok: true, issues: [] });

  // Team.rotation 無效時退回 defaultRotation
  const broken = { ...team, rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true } };
  const fallback = playoffRotation(broken, players);
  assert.equal(fallback.starters.length, 5);
  assert.deepEqual(canSimulate(fallback), { ok: true, issues: [] });
});

// ------------------------------------------------------------------ 系列賽

test('主場順序 2-2-1-1-1：打滿 7 場時第 1／2／5／7 場為高種子主場、第 3／4／6 場為低種子主場', () => {
  const league = buildRealLeague();
  let series: PlayoffSeries | null = null;
  for (let seed = 0; seed < 60; seed++) {
    const s = simulateSeries(league, 'LAL', 'BOS', 'firstRound', createRng(seed));
    if (s.games.length === 7) {
      series = s;
      break;
    }
  }
  assert.ok(series, '60 個種子內應出現一組打滿 7 場的系列賽');
  const s = series!;
  assert.equal(s.homeWins + s.awayWins, 7);
  assert.ok((s.homeWins === 4 && s.awayWins === 3) || (s.homeWins === 3 && s.awayWins === 4), '打滿 7 場應為 4-3');
  assert.equal(s.status, 'complete');
  const expectedHome = ['LAL', 'LAL', 'BOS', 'BOS', 'LAL', 'BOS', 'LAL'];
  s.games.forEach((g, i) => {
    assert.equal(g.homeTeamId, expectedHome[i], `第 ${i + 1} 場主場應為 ${expectedHome[i]}`);
    assert.equal(g.playoffGame, i + 1, `第 ${i + 1} 場 playoffGame 應為 ${i + 1}`);
    assert.equal(g.playoffRound, 'firstRound');
    assert.equal(g.isPlayoff, true);
    assert.equal(g.isPlayIn, false);
    assert.equal(g.status, 'final');
  });
  // 日期每兩天一場
  assert.equal(s.games[1].date, addDays(s.games[0].date, BALANCE.playoffs.series.gameGapDays));
});

test('七戰四勝結束條件：4-0 提前結束只打 4 場、4-3 打滿 7 場', () => {
  // 橫掃：95 對 50 的懸殊對戰，掃種子找 4-0
  const league = buildMockLeague({ levels: { E01: 95, E08: 50 } });
  let sweep: PlayoffSeries | null = null;
  for (let seed = 0; seed < 20; seed++) {
    const s = simulateSeries(league, 'E01', 'E08', 'firstRound', createRng(seed));
    if (s.games.length === 4 && s.homeWins === 4) {
      sweep = s;
      break;
    }
  }
  assert.ok(sweep, '20 個種子內應出現 4-0 橫掃');
  assert.equal(sweep!.awayWins, 0);
  assert.equal(sweep!.winnerTeamId, 'E01');
  assert.deepEqual(sweep!.games.map((g) => g.playoffGame), [1, 2, 3, 4], '橫掃只打 4 場，不多打');
  assert.deepEqual(
    sweep!.games.map((g) => g.homeTeamId),
    ['E01', 'E01', 'E08', 'E08'],
    '橫掃的 4 場主場順序仍為 2-2',
  );

  // 打滿：沿用主場測試的 7 場系列賽邏輯，LAL–BOS 掃種子找 4-3
  const real = buildRealLeague();
  let full: PlayoffSeries | null = null;
  for (let seed = 0; seed < 60; seed++) {
    const s = simulateSeries(real, 'LAL', 'BOS', 'conferenceSemis', createRng(seed));
    if (s.games.length === 7) {
      full = s;
      break;
    }
  }
  assert.ok(full, '60 個種子內應出現打滿 7 場的系列賽');
  assert.equal(full!.games.length, 7);
  assert.ok(full!.homeWins === 4 || full!.awayWins === 4, '打滿 7 場應有一方 4 勝');
});

test('決定性：同種子打同一系列賽兩次結果相同、不同種子結果不同', () => {
  const league = buildRealLeague();
  const a = simulateSeries(league, 'LAL', 'BOS', 'firstRound', createRng(42));
  const b = simulateSeries(league, 'LAL', 'BOS', 'firstRound', createRng(42));
  assert.equal(JSON.stringify(a), JSON.stringify(b), '同種子兩次結果應完全相同');
  const c = simulateSeries(league, 'LAL', 'BOS', 'firstRound', createRng(43));
  assert.notEqual(JSON.stringify(a), JSON.stringify(c), '不同種子結果應不同');
});

test('輪替覆寫：simulateSeries 接受 rotationOverrides，覆寫隊的上場時間跟著覆寫走', () => {
  const league = buildMockLeague();
  const team = league.teams.find((t) => t.id === 'E01')!;
  const players = league.players.filter((p) => p.teamId === 'E01');
  const base = playoffRotation(team, players);
  const override: RotationPlan = {
    starters: base.starters,
    benchOrder: base.benchOrder,
    targetMinutes: {},
  };
  const starterTargets = [40, 38, 36, 34, 32];
  base.starters.forEach((id, i) => {
    override.targetMinutes[id] = starterTargets[i];
  });
  base.benchOrder.forEach((id) => {
    override.targetMinutes[id] = 20;
  });
  assert.deepEqual(canSimulate(override), { ok: true, issues: [] }, '覆寫輪替須合法');
  const series = simulateSeries(league, 'E01', 'E08', 'firstRound', createRng(5), {
    rotationOverrides: { E01: override },
  });
  assert.ok(series.games.length >= 4);
  // 第一場無人六犯離場時，先發實際分鐘應貼近覆寫目標（容忍 ±3，與 sim.test 同標準）
  const g1 = series.games[0];
  const rows = g1.boxScore.filter((r) => r.playerId.startsWith('E01-'));
  if (!rows.some((r) => r.fouls >= 6)) {
    for (const r of rows) {
      const target = override.targetMinutes[r.playerId];
      assert.ok(
        Math.abs(r.minutes - target) <= BALANCE.sim.rotationMinutesTolerance,
        `${r.playerId} 分鐘 ${r.minutes} 與覆寫目標 ${target} 差超過容忍`,
      );
    }
  }
});

// ------------------------------------------------------------------ FMVP

test('FMVP：只從冠軍隊選、得分＋效率＋勝場貢獻計分、出賽不足者排除', () => {
  // 手造總冠軍賽：5 場，E01 勝 E02。E01-p0 場均 35 分、E01-p1 場均 20 分、
  // E02-p0 場均 40 分（敗隊不能拿）、E01-p9 只打 1 場得 50 分（出賽不足排除）。
  const mkFinalsGame = (id: string, date: string, home: string, away: string, hs: number, as: number, box: PlayerBoxScore[]): Game => ({
    ...mkGame(id, date, home, away, hs, as, box),
    isPlayoff: true, playoffRound: 'finals', playoffGame: Number(id.slice(-1)),
  });
  const star = (n: number): Partial<PlayerBoxScore> => ({
    points: n, rebounds: 5, assists: 5, steals: 1, blocks: 1,
    fgMade: 12, fgAtt: 22, threeMade: 3, threeAtt: 7, ftMade: 8, ftAtt: 9, plusMinus: 8,
  });
  const games: Game[] = [];
  for (let i = 1; i <= 5; i++) {
    games.push(mkFinalsGame(`F${i}`, `2027-06-0${i}`, 'E01', 'E02', 110, 100, [
      mkBox('E01-p0', { ...star(30 + i), minutes: 38 }), // 31..35 分，場均 33
      mkBox('E01-p1', { ...star(20), points: 20, fgMade: 8, fgAtt: 18, ftMade: 4, ftAtt: 5, plusMinus: 8 }),
      mkBox('E02-p0', { ...star(40), points: 40, fgMade: 15, fgAtt: 25, ftMade: 10, ftAtt: 11, plusMinus: -8 }),
      ...(i === 1 ? [mkBox('E01-p9', { points: 50, rebounds: 10, assists: 10, steals: 3, blocks: 3, fgMade: 20, fgAtt: 22, ftMade: 10, ftAtt: 10, plusMinus: 20 })] : []),
    ]));
  }
  const finals: PlayoffSeries = {
    id: 'PO-2026-finals-E01-vs-E02', season: 2026, round: 'finals',
    homeTeamId: 'E01', awayTeamId: 'E02', homeWins: 4, awayWins: 1,
    games, winnerTeamId: 'E01', status: 'complete',
  };
  const players = [
    mkPlayer('E01-p0', 'E01', 90, 'SG'),
    mkPlayer('E01-p1', 'E01', 85, 'PG'),
    mkPlayer('E01-p9', 'E01', 80, 'SF'),
    mkPlayer('E02-p0', 'E02', 95, 'SG'),
  ];
  const mvp = selectFinalsMvp(finals, players);
  assert.equal(mvp.playerId, 'E01-p0', 'FMVP 應為冠軍隊場均 33 分的主將，而非敗隊 40 分者或只打 1 場者');
  assert.ok(mvp.score > 0);
  // 非總冠軍賽拒絕
  assert.throws(
    () => selectFinalsMvp({ ...finals, round: 'conferenceFinals' }, players),
    /只能從總冠軍賽選/,
  );
});

test('FMVP 來自冠軍隊：真實名單總冠軍賽的 FMVP 必為冠軍隊球員', () => {
  const league = buildRealLeague();
  const finals = simulateSeries(league, 'LAL', 'BOS', 'finals', createRng(11));
  const mvp = selectFinalsMvp(finals, league.players);
  const player = league.players.find((p) => p.id === mvp.playerId)!;
  assert.equal(player.teamId, finals.winnerTeamId, `FMVP ${mvp.playerId} 應屬於冠軍隊 ${finals.winnerTeamId}`);
});

// ------------------------------------------------------------------ 季後賽數據

test('季後賽數據與例行賽分開：aggregatePlayoffStats 只彙總 isPlayoff 的比賽', () => {
  const players = [mkPlayer('p1', 'T1', 85, 'PG'), mkPlayer('p2', 'T1', 80, 'SG')];
  const reg1 = mkGame('r1', '2026-10-21', 'T1', 'T2', 100, 90, [mkBox('p1', { points: 30 }), mkBox('p2', { points: 20 })]);
  const reg2 = mkGame('r2', '2026-10-22', 'T1', 'T2', 100, 90, [mkBox('p1', { points: 30 }), mkBox('p2', { points: 20 })]);
  const po1: Game = { ...mkGame('p1', '2027-04-20', 'T1', 'T2', 110, 100, [mkBox('p1', { points: 40 }), mkBox('p2', { points: 10 })]), isPlayoff: true, playoffRound: 'firstRound', playoffGame: 1 };
  const po2: Game = { ...mkGame('p2', '2027-04-22', 'T2', 'T1', 100, 110, [mkBox('p1', { points: 36 }), mkBox('p2', { points: 12 })]), isPlayoff: true, playoffRound: 'firstRound', playoffGame: 2 };
  const lines = aggregatePlayoffStats([reg1, reg2, po1, po2], players);
  const l1 = lines.find((l) => l.playerId === 'p1')!;
  assert.equal(l1.gp, 2, '只計 2 場季後賽');
  assert.equal(l1.points, 76, '只加總季後賽得分 40＋36，例行賽 30＋30 不計');
  assert.equal(l1.ppg, 38);
  const l2 = lines.find((l) => l.playerId === 'p2')!;
  assert.equal(l2.points, 22);
});

// ------------------------------------------------------------------ 完整季後賽

test('完整季後賽：對戰表結構、首輪對戰、勝者晉級、冠軍／亞軍／FMVP 一致', () => {
  const league = buildMockLeague({ perConf: 8 });
  const bracket = simulatePlayoffs(league, createRng(7));

  assert.equal(bracket.season, 2026);
  assert.equal(bracket.east.length, 7, '東區 7 個系列賽（首輪 4＋準決賽 2＋決賽 1）');
  assert.equal(bracket.west.length, 7);
  assert.ok(bracket.finals, '總冠軍賽存在');
  assert.equal(bracket.finals!.round, 'finals');
  assert.equal(bracket.championTeamId, bracket.finals!.winnerTeamId, '冠軍為總冠軍賽勝者');
  assert.ok(
    [bracket.finals!.homeTeamId, bracket.finals!.awayTeamId].includes(bracket.runnerUpTeamId),
    '亞軍為總冠軍賽敗者',
  );
  assert.notEqual(bracket.championTeamId, bracket.runnerUpTeamId);
  const fmvp = league.players.find((p) => p.id === bracket.fmvpPlayerId)!;
  assert.equal(fmvp.teamId, bracket.championTeamId, 'FMVP 來自冠軍隊');

  // 首輪對戰：1-8、4-5、3-6、2-7（homeTeamId 為高種子）
  const r1e = bracket.east.slice(0, 4);
  assert.deepEqual(
    r1e.map((s) => [s.homeTeamId, s.awayTeamId]),
    [['E01', 'E08'], ['E04', 'E05'], ['E03', 'E06'], ['E02', 'E07']],
    '東區首輪對戰應為 1-8／4-5／3-6／2-7',
  );
  // 勝者晉級：準決賽參賽者為首輪勝者
  const semi1 = bracket.east[4];
  assert.deepEqual(
    [semi1.homeTeamId, semi1.awayTeamId].sort(),
    [r1e[0].winnerTeamId, r1e[1].winnerTeamId].sort(),
    '準決賽一為 (1-8 勝者)打(4-5 勝者)',
  );
  const semi2 = bracket.east[5];
  assert.deepEqual(
    [semi2.homeTeamId, semi2.awayTeamId].sort(),
    [r1e[2].winnerTeamId, r1e[3].winnerTeamId].sort(),
    '準決賽二為 (3-6 勝者)打(2-7 勝者)',
  );
  const confFinal = bracket.east[6];
  assert.deepEqual(
    [confFinal.homeTeamId, confFinal.awayTeamId].sort(),
    [semi1.winnerTeamId, semi2.winnerTeamId].sort(),
    '分區決賽為兩準決賽勝者對打',
  );
  // 總冠軍賽為東西區冠軍對打
  assert.deepEqual(
    [bracket.finals!.homeTeamId, bracket.finals!.awayTeamId].sort(),
    [bracket.east[6].winnerTeamId, bracket.west[6].winnerTeamId].sort(),
  );

  // 所有系列賽打到 4 勝即停、所有比賽皆為季後賽
  const allSeries = [...bracket.east, ...bracket.west, bracket.finals!];
  let totalGames = 0;
  for (const s of allSeries) {
    assert.ok(s.homeWins === 4 || s.awayWins === 4, `${s.id} 應有一方 4 勝`);
    assert.ok(s.games.length >= 4 && s.games.length <= 7, `${s.id} 應打 4–7 場`);
    assert.equal(s.winnerTeamId, s.homeWins === 4 ? s.homeTeamId : s.awayTeamId);
    for (const g of s.games) {
      assert.equal(g.isPlayoff, true, `${g.id} 應為季後賽`);
      assert.equal(g.isPlayIn, false);
      assert.equal(g.playoffRound, s.round);
      totalGames += 1;
    }
  }
  assert.ok(totalGames >= 60 && totalGames <= 105, `季後賽總場次應在 60–105 場，實際 ${totalGames}`);

  // 不傳 playInResult 時，第 7／8 種子取例行賽名次
  assert.equal(bracket.seeds.east[7], 'E07');
  assert.equal(bracket.seeds.east[8], 'E08');

  // 對戰表摘要：每輪對戰＋比數＋每場比分＋冠軍／FMVP 行
  const summary = bracketSummary(bracket);
  assert.equal(summary.series.length, 15, '摘要含 15 個系列賽');
  assert.equal(summary.lines.length, 17, '摘要文字行：15 場系列賽＋冠軍＋FMVP');
  assert.ok(summary.lines[0].startsWith('東區首輪：E01'), `首行應為東區首輪，實際 ${summary.lines[0]}`);
  assert.ok(summary.lines.some((l) => l.startsWith('總冠軍：')), '摘要應有總冠軍行');
  assert.ok(summary.lines.some((l) => l.startsWith('FMVP：')), '摘要應有 FMVP 行');
  const firstSummary = summary.series[0];
  assert.equal(firstSummary.games.length, r1e[0].games.length);
  assert.equal(firstSummary.games[0].homeScore, r1e[0].games[0].homeScore, '摘要每場比分應與系列賽一致');
});

test('完整季後賽接附加賽：傳入 playInResult 時第 7／8 種子用附加賽結果', () => {
  const league = buildMockLeague({ perConf: 10 });
  const playIn = simulatePlayIn(league, createRng(3));
  const bracket = simulatePlayoffs(league, createRng(3), { playInResult: playIn });
  assert.equal(bracket.seeds.east[7], playIn.seeds.east[7]);
  assert.equal(bracket.seeds.east[8], playIn.seeds.east[8]);
  assert.equal(bracket.seeds.west[7], playIn.seeds.west[7]);
  assert.equal(bracket.seeds.west[8], playIn.seeds.west[8]);
  assert.equal(bracket.east.length, 7);
  assert.ok(bracket.finals);
});

test('完整季後賽決定性：同種子兩次結果相同', () => {
  const league = buildMockLeague({ perConf: 8 });
  const a = simulatePlayoffs(league, createRng(99));
  const b = simulatePlayoffs(league, createRng(99));
  assert.equal(JSON.stringify(a), JSON.stringify(b), '同種子兩次完整季後賽應完全相同');
});

// ------------------------------------------------------------------ 原始碼檢查

test('原始碼檢查：playoffs.ts 不使用 Math.random（決定性要求）', () => {
  const src = readFileSync('src/lib/playoffs.ts', 'utf8');
  assert.ok(!src.includes('Math.random('), 'playoffs.ts 不可呼叫 Math.random');
});

// ------------------------------------------------------------------ 逐輪執行（階段 3 整合）

test('createBracket：只排種子、不打比賽，currentRound 為首輪', () => {
  const league = buildMockLeague({ perConf: 10 });
  const gamesBefore = league.games.length;
  const bracket = createBracket(league);
  assert.equal(bracket.season, 2026);
  assert.equal(bracket.east.length, 0);
  assert.equal(bracket.west.length, 0);
  assert.equal(bracket.finals, null);
  assert.equal(bracket.championTeamId, null);
  assert.equal(bracket.complete, false);
  assert.equal(bracket.currentRound, 'firstRound');
  assert.equal(bracket.seeds.east[1], 'E01');
  assert.equal(bracket.seeds.east[8], 'E08');
  assert.equal(bracket.seeds.west[1], 'W01');
  assert.equal(league.games.length, gamesBefore, '建表不應產生比賽');
});

test('runBracketRound：逐輪打完與 simulatePlayoffs 整包結果完全相同', () => {
  const leagueA = buildMockLeague({ perConf: 8 });
  const leagueB = buildMockLeague({ perConf: 8 });
  const whole = simulatePlayoffs(leagueA, createRng(42));
  const state = createBracket(leagueB);
  const rounds = ['firstRound', 'conferenceSemis', 'conferenceFinals', 'finals'] as const;
  const rng = createRng(42); // 與整包同一顆種子、同一串亂數（每輪新建 RNG 會重播同一串數字，結果必然不同）
  const perRound: number[] = [];
  for (const round of rounds) {
    const series = runBracketRound(leagueB, state, round, rng);
    perRound.push(series.length);
    assert.equal(state.currentRound, round === 'finals' ? 'finals' : rounds[rounds.indexOf(round) + 1]);
  }
  assert.deepEqual(perRound, [8, 4, 2, 1], '每輪系列賽數：首輪 8、準決賽 4、分區決賽 2、總冠軍賽 1');
  assert.equal(state.complete, true);
  assert.equal(state.championTeamId, whole.championTeamId);
  assert.equal(state.runnerUpTeamId, whole.runnerUpTeamId);
  assert.equal(state.fmvpPlayerId, whole.fmvpPlayerId);
  assert.equal(JSON.stringify(state.east), JSON.stringify(whole.east));
  assert.equal(JSON.stringify(state.west), JSON.stringify(whole.west));
  assert.equal(JSON.stringify(state.finals), JSON.stringify(whole.finals));
});

test('runBracketRound：跳輪與打完後再打皆拋錯', () => {
  const league = buildMockLeague({ perConf: 8 });
  const state = createBracket(league);
  assert.throws(() => runBracketRound(league, state, 'conferenceSemis', createRng(1)), /下一輪應為 firstRound/);
  assert.throws(() => runBracketRound(league, state, 'unknown' as never, createRng(1)), /未知的輪次/);
  for (const round of ['firstRound', 'conferenceSemis', 'conferenceFinals', 'finals'] as const) {
    runBracketRound(league, state, round, createRng(1));
  }
  assert.equal(state.complete, true);
  assert.throws(() => runBracketRound(league, state, 'finals', createRng(1)), /已打完/);
});

test('flattenBracketGames：攤平後場數等於各系列賽場數總和', () => {
  const league = buildMockLeague({ perConf: 8 });
  const bracket = simulatePlayoffs(league, createRng(5));
  const flat = flattenBracketGames(bracket);
  const total = [...bracket.east, ...bracket.west, bracket.finals!].reduce((s, x) => s + x.games.length, 0);
  assert.equal(flat.length, total);
  assert.ok(flat.every((g) => g.isPlayoff));
  // 順序：東區系列賽 → 西區系列賽 → 總冠軍賽
  assert.equal(flat[0].playoffRound, 'firstRound');
  assert.equal(flat.at(-1)!.playoffRound, 'finals');
});
