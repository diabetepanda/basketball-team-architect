/** 階段 3 單元測試：賽季流程狀態機＋日期推進＋自動暫停點＋休賽期步驟＋季後賽接線。跑法：node --test tests/seasonFlow.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { addDays, applySimulatedGames, simulateDay, simulateUntil } from '../src/lib/season.ts';
import {
  FLOW_STAGES,
  actionsForStage,
  advanceDay,
  advanceToDate,
  advanceToNextEvent,
  advanceToSeasonEnd,
  advanceWeek,
  currentStageId,
  derivePhase,
  enterOffseason,
  getFlowStages,
  getNextEvent,
  getPhaseInfo,
  offseasonSteps,
  roundLabelZh,
  runPostseasonStage,
} from '../src/lib/seasonFlow.ts';
import type { PlayoffRunner } from '../src/lib/seasonFlow.ts';
import type { Game, League, Player, PlayerBoxScore, Position, Ratings, Team } from '../src/types.ts';

// ------------------------------------------------------------------ 共用 helper（沿用 standings.test.ts 的 mini-league 做法）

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
    rotation: testRotation(players),
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: 0, losses: 0,
  };
}

function mkGame(
  id: string, date: string, home: string, away: string,
  homeScore: number | null, awayScore: number | null,
  status: 'scheduled' | 'final' = 'final',
  over: Partial<Game> = {},
): Game {
  return {
    id, season: 2026, date, homeTeamId: home, awayTeamId: away,
    homeScore, awayScore, status,
    isPlayoff: false, playoffRound: null, playoffGame: null, isPlayIn: false, isAllStar: false,
    boxScore: [], events: [], quarterScores: null, possessions: null,
    ...over,
  };
}

/** 3 隊小聯盟（每隊 10 人），例行賽只有 10/21–10/24 四場 */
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

function actionIds(actions: Array<{ id: string }>): string[] {
  return actions.map((a) => a.id);
}

// ------------------------------------------------------------------ 流程順序

test('交易截止日寫進 BALANCE：2027-02-08＝開幕日後第 110 天、明星賽週前', () => {
  assert.equal(BALANCE.schedule.tradeDeadline, '2027-02-08');
  assert.equal(addDays(BALANCE.schedule.seasonStart, 110), '2027-02-08');
  assert.ok(BALANCE.schedule.tradeDeadline < BALANCE.schedule.allStarBreakStart);
});

test('流程階段順序：季前賽→例行賽→交易截止日→明星賽週末→例行賽後段→附加賽→季後賽→總冠軍賽→頒獎→休賽期→下一季', () => {
  assert.deepEqual(
    FLOW_STAGES.map((s) => s.id),
    ['preseason', 'regular', 'tradeDeadline', 'allStar', 'regularLate', 'playIn', 'playoffs', 'finals', 'awards', 'offseason', 'nextSeason'],
  );
  assert.deepEqual(
    FLOW_STAGES.map((s) => s.labelZh),
    ['季前賽', '例行賽', '交易截止日', '明星賽週末', '例行賽後段', '附加賽', '季後賽', '總冠軍賽', '頒獎典禮', '休賽期', '下一季'],
  );
});

test('derivePhase：日期決定例行賽期間的階段', () => {
  const cases: Array<[string, string, string]> = [
    ['2026-10-20', 'preseason', 'preseason'],
    ['2026-10-21', 'regular', 'regular'],
    ['2027-02-07', 'regular', 'regular'],
    ['2027-02-08', 'tradeDeadline', 'tradeDeadline'],
    ['2027-02-09', 'regular', 'regular'],
    ['2027-02-12', 'allStar', 'allStar'],
    ['2027-02-17', 'allStar', 'allStar'],
    ['2027-02-18', 'regular', 'regularLate'],
    ['2027-04-11', 'regular', 'regularLate'],
  ];
  for (const [date, phase, stage] of cases) {
    const league = buildMiniLeague(date);
    assert.equal(derivePhase(league), phase, `${date} phase`);
    assert.equal(currentStageId(league), stage, `${date} stage`);
  }
});

test('derivePhase：例行賽結束後依附加賽／季後賽比賽狀態判斷', () => {
  // 無季後賽程 → 下一站是附加賽
  assert.equal(derivePhase(buildMiniLeague('2027-04-12')), 'playIn');

  // 有未打的附加賽 → 附加賽
  const l1 = buildMiniLeague('2027-04-12');
  l1.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', null, null, 'scheduled', { isPlayIn: true }));
  assert.equal(derivePhase(l1), 'playIn');

  // 附加賽打完、季後賽未產生 → 季後賽（等模組）
  const l2 = buildMiniLeague('2027-04-16');
  l2.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', 100, 90, 'final', { isPlayIn: true }));
  assert.equal(derivePhase(l2), 'playoffs');

  // 有未打的第一輪 → 季後賽
  const l3 = buildMiniLeague('2027-04-16');
  l3.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', 100, 90, 'final', { isPlayIn: true }));
  l3.games.push(mkGame('po1', '2027-04-17', 'T1', 'T3', null, null, 'scheduled', { isPlayoff: true, playoffRound: 'firstRound', playoffGame: 1 }));
  assert.equal(derivePhase(l3), 'playoffs');

  // 未打的全是總冠軍賽 → 總冠軍賽
  const l4 = buildMiniLeague('2027-06-01');
  l4.games.push(mkGame('po1', '2027-06-03', 'T1', 'T2', null, null, 'scheduled', { isPlayoff: true, playoffRound: 'finals', playoffGame: 1 }));
  assert.equal(derivePhase(l4), 'finals');

  // 季後賽全打完＋總冠軍 → 頒獎
  const l5 = buildMiniLeague('2027-06-15');
  l5.season.championTeamId = 'T1';
  l5.games.push(mkGame('po1', '2027-06-10', 'T1', 'T2', 100, 90, 'final', { isPlayoff: true, playoffRound: 'finals', playoffGame: 1 }));
  assert.equal(derivePhase(l5), 'awards');

  // 已存 offseason → 休賽期
  const l6 = buildMiniLeague('2027-06-15');
  l6.season.phase = 'offseason';
  l6.season.championTeamId = 'T1';
  l6.games.push(mkGame('po1', '2027-06-10', 'T1', 'T2', 100, 90, 'final', { isPlayoff: true, playoffRound: 'finals', playoffGame: 1 }));
  assert.equal(derivePhase(l6), 'offseason');
});

test('getFlowStages：目前階段前 done、當下 current、之後 upcoming', () => {
  const league = buildMiniLeague('2027-02-08'); // 交易截止日當天
  const stages = getFlowStages(league);
  assert.deepEqual(stages.map((s) => s.status), [
    'done', 'done', 'current', 'upcoming', 'upcoming', 'upcoming',
    'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming',
  ]);
  assert.equal(stages[2].id, 'tradeDeadline');
});

// ------------------------------------------------------------------ 狀態查詢

test('getPhaseInfo：中文標籤、下一個事件、可做／不可做', () => {
  const league = buildMiniLeague('2026-10-21');
  const info = getPhaseInfo(league);
  assert.equal(info.date, '2026-10-21');
  assert.equal(info.phase, 'regular');
  assert.equal(info.stageId, 'regular');
  assert.equal(info.labelZh, '例行賽');
  // 開幕日當天，下一個事件就是今天的開幕戰（非嚴格模式：今天的事件也算）
  assert.deepEqual(info.nextEvent, { date: '2026-10-21', name: '例行賽開幕' });
  const nextDay = getPhaseInfo(buildMiniLeague('2026-10-22'));
  assert.deepEqual(nextDay.nextEvent, { date: '2027-02-08', name: '交易截止日' });
  assert.ok(actionIds(info.allowedActions).includes('editRegularRotation'));
  assert.ok(actionIds(info.blockedActions).includes('editPlayoffRotation'));
  // 階段 5：例行賽期間交易開放
  assert.ok(actionIds(info.allowedActions).includes('trade'));
  assert.ok(!actionIds(info.blockedActions).includes('trade'));
});

test('getNextEvent：各日期的下一個事件', () => {
  assert.deepEqual(getNextEvent(buildMiniLeague('2026-10-20')), { date: '2026-10-21', name: '例行賽開幕' });
  assert.deepEqual(getNextEvent(buildMiniLeague('2027-02-07')), { date: '2027-02-08', name: '交易截止日' });
  assert.deepEqual(getNextEvent(buildMiniLeague('2027-02-08')), { date: '2027-02-08', name: '交易截止日' });
  assert.deepEqual(getNextEvent(buildMiniLeague('2027-02-09')), { date: '2027-02-12', name: '明星賽週末' });
  assert.deepEqual(getNextEvent(buildMiniLeague('2027-04-10')), { date: '2027-04-11', name: '例行賽最後一天' });

  // 附加賽開打日由賽程決定
  const l = buildMiniLeague('2027-04-12');
  l.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', null, null, 'scheduled', { isPlayIn: true }));
  assert.deepEqual(getNextEvent(l), { date: '2027-04-13', name: '附加賽開打' });

  // 季後賽輪次開打日由賽程＋輪次決定
  const l2 = buildMiniLeague('2027-04-16');
  l2.games.push(mkGame('po1', '2027-04-17', 'T1', 'T3', null, null, 'scheduled', { isPlayoff: true, playoffRound: 'firstRound', playoffGame: 1 }));
  assert.deepEqual(getNextEvent(l2), { date: '2027-04-17', name: '季後賽第一輪開打' });

  // 頒獎／休賽期沒有固定日期事件
  const l3 = buildMiniLeague('2027-06-15');
  l3.season.championTeamId = 'T1';
  l3.games.push(mkGame('po1', '2027-06-10', 'T1', 'T2', 100, 90, 'final', { isPlayoff: true, playoffRound: 'finals', playoffGame: 1 }));
  assert.equal(getNextEvent(l3), null);
});

test('各階段操作清單：例行賽結束後不能改例行賽輪替，季後賽期間只能改季後賽輪替', () => {
  // 例行賽：可改例行賽輪替、不可改季後賽輪替
  const reg = actionsForStage('regular');
  assert.ok(actionIds(reg.allowed).includes('editRegularRotation'));
  assert.ok(actionIds(reg.blocked).includes('editPlayoffRotation'));

  // 附加賽／季後賽／總冠軍賽：只能改季後賽輪替
  for (const stage of ['playIn', 'playoffs', 'finals'] as const) {
    const a = actionsForStage(stage);
    assert.ok(actionIds(a.allowed).includes('editPlayoffRotation'), stage);
    assert.ok(actionIds(a.blocked).includes('editRegularRotation'), stage);
    const blocked = a.blocked.find((x) => x.id === 'editRegularRotation')!;
    assert.match(blocked.reason ?? '', /例行賽已結束/);
  }

  // 交易（階段 5）：季前／例行賽／截止日／明星賽／休賽期開放；
  // 附加賽／季後賽／總冠軍賽／頒獎／下一季鎖定（截止日後到總冠軍賽結束前禁交易）
  for (const s of ['preseason', 'regular', 'tradeDeadline', 'allStar', 'regularLate', 'offseason'] as const) {
    const a = actionsForStage(s);
    assert.ok(actionIds(a.allowed).includes('trade'), s);
  }
  for (const s of ['playIn', 'playoffs', 'finals', 'awards', 'nextSeason'] as const) {
    const a = actionsForStage(s);
    assert.ok(actionIds(a.blocked).includes('trade'), s);
  }

  // 頒獎階段：可看頒獎、不可改任何輪替
  const aw = actionsForStage('awards');
  assert.ok(actionIds(aw.allowed).includes('viewAwards'));
  assert.ok(actionIds(aw.blocked).includes('editRegularRotation'));
  assert.ok(actionIds(aw.blocked).includes('editPlayoffRotation'));
});

test('roundLabelZh：輪次字串轉繁中標籤', () => {
  assert.equal(roundLabelZh('firstRound'), '季後賽第一輪');
  assert.equal(roundLabelZh('conferenceSemis'), '分區準決賽'); // playoffs.ts 的 PlayoffRound 命名
  assert.equal(roundLabelZh('conferenceFinals'), '分區決賽');
  assert.equal(roundLabelZh('finals'), '總冠軍賽');
  assert.equal(roundLabelZh(null), '季後賽');
});

// ------------------------------------------------------------------ 日期推進

test('applySimulatedGames（season.ts 擴充）：寫回比賽、推日期、重算排名', () => {
  const league = buildMiniLeague('2026-10-20');
  const played = simulateDay(league, '2026-10-21', createRng(7));
  assert.equal(played.length, 1);
  applySimulatedGames(league, played, '2026-10-21');
  assert.equal(league.season.currentDate, '2026-10-21');
  assert.equal(league.games.find((g) => g.id === 'g1')!.status, 'final');
  const totalWins = Object.values(league.season.standings).reduce((s, r) => s + r.wins, 0);
  assert.equal(totalWins, 1);
  assert.equal(league.teams.reduce((s, t) => s + t.wins, 0), 1);
  // 日期不往後推
  applySimulatedGames(league, [], '2026-10-20');
  assert.equal(league.season.currentDate, '2026-10-21');
});

test('advanceDay：推進一天、打比賽、寫回、更新排名與階段', () => {
  const league = buildMiniLeague('2026-10-20');
  // 階段 7：小聯盟 g1 會讓 T1 球員受傷、觸發 injury 暫停；本測試測的是
  // 推進／寫回／排名本身，故關掉受傷暫停（受傷暫停另見 injuries.test.ts）。
  const r = advanceDay(league, createRng(7), { pauseOnInjury: false });
  assert.equal(r.played.length, 1);
  assert.equal(r.played[0].id, 'g1');
  assert.equal(r.stoppedEarly, false);
  assert.equal(r.pauseReason, null);
  assert.equal(r.pausedAt, '2026-10-21');
  assert.equal(r.phase, 'regular');
  assert.equal(league.season.currentDate, '2026-10-21');
  assert.equal(league.season.phase, 'regular');
  assert.equal(league.games.find((g) => g.id === 'g1')!.status, 'final');
  assert.deepEqual(r.reachedEvent, { date: '2026-10-21', name: '例行賽開幕' });
});

test('階段 7：玩家球隊有人受傷時 advanceDay 自動暫停（pauseReason=injury），通知含傷病名稱與預計復出日', () => {
  const league = buildMiniLeague('2026-10-20');
  const r = advanceDay(league, createRng(7));
  assert.equal(r.played.length, 1);
  assert.equal(r.pauseReason, 'injury');
  assert.match(r.pauseDetail ?? '', /你的球隊有人受傷/);
  assert.match(r.pauseDetail ?? '', /預計 .* 復出/);
  // 受傷者已掛上 injury、下一場輪替排除他
  const injured = league.players.filter((p) => p.injury);
  assert.ok(injured.length >= 1);
  assert.ok(injured.every((p) => p.teamId === 'T1'));
  // pauseOnInjury=false 時只寫入不暫停
  const league2 = buildMiniLeague('2026-10-20');
  const r2 = advanceDay(league2, createRng(7), { pauseOnInjury: false });
  assert.equal(r2.pauseReason, null);
  assert.ok(league2.players.some((p) => p.injury));
});

test('advanceWeek：推進一週（7 天），打完當週比賽', () => {
  const league = buildMiniLeague('2026-10-20');
  // 階段 7：同上，關掉受傷暫停（受傷暫停另見 injuries.test.ts）。
  const r = advanceWeek(league, createRng(7), { pauseOnInjury: false });
  assert.equal(r.played.length, 4); // g1–g4 在 10/21–10/24
  assert.equal(r.pausedAt, '2026-10-27');
  assert.equal(r.pauseReason, null);
  assert.equal(league.season.currentDate, '2026-10-27');
});

test('advanceToDate：推進到指定日期（含當天），目標已過則不推進', () => {
  const league = buildMiniLeague('2026-10-20');
  // 階段 7：同上，關掉受傷暫停（受傷暫停另見 injuries.test.ts）。
  const r = advanceToDate(league, '2026-10-23', createRng(7), { pauseOnInjury: false });
  assert.equal(r.played.length, 3);
  assert.deepEqual(r.played.map((g) => g.id), ['g1', 'g2', 'g3']);
  assert.equal(league.season.currentDate, '2026-10-23');

  const r2 = advanceToDate(league, '2026-10-21', createRng(7));
  assert.equal(r2.played.length, 0);
  assert.equal(league.season.currentDate, '2026-10-23');
});

test('advanceToNextEvent：依序停在開幕→交易截止日→明星賽週末→例行賽最後一天→等待季後賽模組', () => {
  const league = buildMiniLeague('2026-10-20');
  const rng = createRng(7);
  // 階段 7：同上，關掉受傷暫停（受傷暫停另見 injuries.test.ts）。
  const opts = { pauseOnInjury: false } as const;

  const r1 = advanceToNextEvent(league, rng, opts);
  assert.deepEqual(r1.reachedEvent, { date: '2026-10-21', name: '例行賽開幕' });
  assert.equal(league.season.currentDate, '2026-10-21');
  assert.equal(r1.pauseReason, null);

  // 交易截止日：先在前一天（02-07）自動暫停，再呼叫一次才到截止日當天
  const r2 = advanceToNextEvent(league, rng, opts);
  assert.deepEqual(r2.reachedEvent, { date: '2027-02-08', name: '交易截止日' });
  assert.equal(r2.reminder, 'tradeDeadlineTomorrow'); // 02-07 推進時提醒過
  assert.equal(r2.pauseReason, 'tradeDeadlineReminder');
  assert.equal(r2.pausedAt, '2027-02-07');
  assert.equal(league.season.currentDate, '2027-02-07');

  const r2b = advanceToNextEvent(league, rng, opts);
  assert.deepEqual(r2b.reachedEvent, { date: '2027-02-08', name: '交易截止日' });
  assert.equal(league.season.currentDate, '2027-02-08');
  assert.equal(league.season.phase, 'tradeDeadline');
  assert.equal(r2b.pauseReason, null);

  const r3 = advanceToNextEvent(league, rng, opts);
  assert.deepEqual(r3.reachedEvent, { date: '2027-02-12', name: '明星賽週末' });
  assert.equal(league.season.currentDate, '2027-02-12');
  assert.equal(league.season.phase, 'allStar');

  const r4 = advanceToNextEvent(league, rng, opts);
  assert.deepEqual(r4.reachedEvent, { date: '2027-04-11', name: '例行賽最後一天' });
  assert.equal(r4.pauseReason, 'seasonEnd');
  assert.equal(league.season.currentDate, '2027-04-11');

  // 沒有季後賽程：不再推進空日子，直接回報等待接線
  const r5 = advanceToNextEvent(league, rng, opts);
  assert.equal(r5.pauseReason, 'waitingForPlayoffs');
  assert.equal(r5.played.length, 0);
  assert.equal(league.season.currentDate, '2027-04-11');
});

test('advanceToSeasonEnd：推進到例行賽最後一天並停下（中途先在交易截止日前一天自動暫停，再呼叫繼續）', () => {
  const league = buildMiniLeague('2026-10-20');
  const r1 = advanceToSeasonEnd(league, createRng(7), { pauseOnInjury: false });
  assert.equal(r1.pauseReason, 'tradeDeadlineReminder');
  assert.equal(r1.pausedAt, '2027-02-07');
  assert.equal(league.season.currentDate, '2027-02-07');
  assert.equal(r1.played.length, 4); // 小聯盟 4 場都在第一段推進內打完

  const r = advanceToSeasonEnd(league, createRng(7), { pauseOnInjury: false });
  assert.equal(r.pauseReason, 'seasonEnd');
  assert.equal(r.pausedAt, '2027-04-11');
  assert.deepEqual(r.reachedEvent, { date: '2027-04-11', name: '例行賽最後一天' });
  assert.equal(r.played.length, 0); // 第二段已無比賽，只走日期
  assert.equal(league.season.currentDate, '2027-04-11');

  // 不想中途停時傳 stopOnTradeDeadlineReminder:false，可一次推到底
  const league2 = buildMiniLeague('2026-10-20');
  const r2 = advanceToSeasonEnd(league2, createRng(7), { stopOnTradeDeadlineReminder: false, pauseOnInjury: false });
  assert.equal(r2.pauseReason, 'seasonEnd');
  assert.equal(r2.pausedAt, '2027-04-11');
  assert.equal(r2.reminder, 'tradeDeadlineTomorrow');
});

test('shouldStop 回呼：推進中可停止，回傳 stoppedEarly', () => {
  const league = buildMiniLeague('2026-10-20');
  let checks = 0;
  const r = advanceWeek(league, createRng(7), { shouldStop: () => ++checks >= 3, pauseOnInjury: false });
  assert.equal(r.stoppedEarly, true);
  assert.equal(r.played.length, 2); // 只推進 2 天（10/21、10/22）
  assert.equal(r.pausedAt, '2026-10-22');
  assert.equal(league.season.currentDate, '2026-10-22');
  assert.equal(r.pauseReason, null);

  // advanceToDate 也吃 shouldStop
  const league2 = buildMiniLeague('2026-10-20');
  let c2 = 0;
  const r2 = advanceToDate(league2, '2026-10-24', createRng(7), { shouldStop: () => ++c2 >= 2, pauseOnInjury: false });
  assert.equal(r2.stoppedEarly, true);
  assert.equal(r2.played.length, 1);
  assert.equal(league2.season.currentDate, '2026-10-21');
});

test('停止推進：simulateUntil 中途停止，停在當天結束、比賽完整、可繼續推進', () => {
  const league = buildMiniLeague('2026-10-20');
  let checks = 0;
  const { played, stoppedEarly, lastDate } = simulateUntil(league, '2026-10-24', createRng(7), () => ++checks >= 3);
  assert.equal(stoppedEarly, true);
  assert.equal(lastDate, '2026-10-22'); // 第 1、2 天推進，第 3 天開始前喊停
  assert.equal(played.length, 2);

  // 寫回後狀態一致：currentDate 停在當天，當天以前的比賽皆 final、有比分
  applySimulatedGames(league, played, lastDate);
  assert.equal(league.season.currentDate, '2026-10-22');
  for (const g of league.games.filter((x) => x.date <= '2026-10-22')) {
    assert.equal(g.status, 'final');
    assert.notEqual(g.homeScore, null);
    assert.notEqual(g.awayScore, null);
  }
  assert.equal(league.games.filter((g) => g.status === 'scheduled').length, 2); // 10/23、10/24 未打
  // standings 快取與已打比賽一致（勝場總和＝已打場數）
  const wins = Object.values(league.season.standings).reduce((a, s) => a + s.wins, 0);
  assert.equal(wins, 2);

  // 可繼續推進：從停下的日期接著打完
  const rest = simulateUntil(league, '2026-10-24', createRng(7));
  assert.equal(rest.stoppedEarly, false);
  assert.equal(rest.played.length, 2);
  assert.equal(rest.lastDate, '2026-10-24');
  applySimulatedGames(league, rest.played, rest.lastDate);
  assert.equal(league.season.currentDate, '2026-10-24');
  assert.ok(league.games.every((g) => g.status === 'final'));
});

test('停止推進：advanceToDate 中途停止，停在當天結束、狀態可存檔、可繼續推進', () => {
  const league = buildMiniLeague('2026-10-20');
  let checks = 0;
  const r = advanceToDate(league, '2026-10-24', createRng(7), { shouldStop: () => ++checks >= 3, pauseOnInjury: false });
  assert.equal(r.stoppedEarly, true);
  assert.equal(r.pauseReason, null);
  assert.equal(r.pausedAt, '2026-10-22');
  assert.equal(r.played.length, 2);
  assert.equal(league.season.currentDate, '2026-10-22');

  // 當天結束狀態：已打比賽皆 final、有比分；standings 快取與比賽一致
  const finals = league.games.filter((g) => g.status === 'final');
  assert.equal(finals.length, 2);
  assert.ok(finals.every((g) => g.homeScore !== null && g.awayScore !== null));
  const wins = Object.values(league.season.standings).reduce((a, s) => a + s.wins, 0);
  assert.equal(wins, finals.length, 'standings 快取勝場總和應等於已打場數');

  // 可繼續推進到原目標
  const r2 = advanceToDate(league, '2026-10-24', createRng(7), { pauseOnInjury: false });
  assert.equal(r2.stoppedEarly, false);
  assert.equal(league.season.currentDate, '2026-10-24');
  assert.ok(league.games.every((g) => g.status === 'final'));
});

test('流程頁第 9 步說明：頒獎階段說明寫獎項已實作（不再寫「尚未實作」）', () => {
  const awards = FLOW_STAGES.find((s) => s.id === 'awards')!;
  // 最後小修：說明是玩家可見文字，不得露出程式檔名／函式名
  assert.doesNotMatch(awards.description, /awards\.ts|enterOffseason/);
  assert.match(awards.description, /13 個獎項/);
  assert.doesNotMatch(awards.description, /尚未實作/);
});

// ------------------------------------------------------------------ 自動暫停點

test('交易截止日自動暫停（預設）：前一天停下、比賽已打完；stopOnTradeDeadlineReminder=false 時只提醒不暫停', () => {
  const league = buildMiniLeague('2027-02-06');
  const r = advanceToDate(league, '2027-02-07', createRng(7));
  assert.equal(r.reminder, 'tradeDeadlineTomorrow');
  assert.equal(r.pauseReason, 'tradeDeadlineReminder');
  assert.equal(r.pausedAt, '2027-02-07');
  assert.equal(r.pauseDetail, '明天（2027-02-08）是交易截止日');
  assert.equal(league.season.currentDate, '2027-02-07');

  // 停下後繼續推進可到截止日當天（phase 進 tradeDeadline）
  const rNext = advanceDay(league, createRng(7));
  assert.equal(rNext.pauseReason, null);
  assert.equal(league.season.currentDate, '2027-02-08');
  assert.equal(league.season.phase, 'tradeDeadline');

  // 明確關掉自動暫停：只提醒、不暫停
  const league2 = buildMiniLeague('2027-02-06');
  const r2 = advanceToDate(league2, '2027-02-07', createRng(7), { stopOnTradeDeadlineReminder: false });
  assert.equal(r2.reminder, 'tradeDeadlineTomorrow');
  assert.equal(r2.pauseReason, null);
  assert.equal(r2.stoppedEarly, false);
  assert.equal(league2.season.currentDate, '2027-02-07');
});

test('交易截止日自動暫停：之後賽季隨年份平移（2027-28 賽季截止日 2028-02-08，前一天 2028-02-07 停下）', () => {
  const league = buildMiniLeague('2028-02-06');
  league.currentSeason = 2027; // 2027-28 賽季：scheduleDatesForYear(2027) 平移一年
  const r = advanceToDate(league, '2028-02-07', createRng(7));
  assert.equal(r.reminder, 'tradeDeadlineTomorrow');
  assert.equal(r.pauseReason, 'tradeDeadlineReminder');
  assert.equal(r.pausedAt, '2028-02-07');
  assert.equal(r.pauseDetail, '明天（2028-02-08）是交易截止日');
});

test('自動暫停點：附加賽開打前停下', () => {
  const league = buildMiniLeague('2027-04-11');
  league.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', null, null, 'scheduled', { isPlayIn: true }));
  league.games.push(mkGame('pi2', '2027-04-13', 'T2', 'T3', null, null, 'scheduled', { isPlayIn: true }));

  // 04-12 是空檔日，正常推進；04-13 附加賽開打，推進前停下
  const r1 = advanceDay(league, createRng(7));
  assert.equal(r1.pauseReason, null);
  assert.equal(league.season.currentDate, '2027-04-12');

  const r2 = advanceDay(league, createRng(7));
  assert.equal(r2.pauseReason, 'playIn');
  assert.equal(r2.pausedAt, '2027-04-12');
  assert.equal(r2.played.length, 0);
  assert.match(r2.pauseDetail ?? '', /附加賽將於 2027-04-13 開打/);
  assert.equal(league.season.currentDate, '2027-04-12'); // 沒推進、不打比賽

  // advanceToNextEvent 也停在附加賽開打前，並回報該事件
  const league2 = buildMiniLeague('2027-04-11');
  league2.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', null, null, 'scheduled', { isPlayIn: true }));
  const r3 = advanceToNextEvent(league2, createRng(7));
  assert.equal(r3.pauseReason, 'playIn');
  assert.deepEqual(r3.reachedEvent, { date: '2027-04-13', name: '附加賽開打' });
  assert.equal(league2.season.currentDate, '2027-04-12');
});

test('自動暫停點：季後賽每輪開打前停下（讓玩家調輪替）', () => {
  const league = buildMiniLeague('2027-04-16');
  league.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', 100, 90, 'final', { isPlayIn: true }));
  league.games.push(mkGame('po1', '2027-04-17', 'T1', 'T3', null, null, 'scheduled', { isPlayoff: true, playoffRound: 'firstRound', playoffGame: 1 }));
  league.games.push(mkGame('po2', '2027-04-17', 'T2', 'T3', null, null, 'scheduled', { isPlayoff: true, playoffRound: 'firstRound', playoffGame: 1 }));

  const r = advanceToDate(league, '2027-04-17', createRng(7));
  assert.equal(r.pauseReason, 'playoffRound');
  assert.equal(r.pausedAt, '2027-04-16');
  assert.match(r.pauseDetail ?? '', /季後賽第一輪將於 2027-04-17 開打/);
  assert.equal(league.season.currentDate, '2027-04-16');

  // 該輪已有比賽打完（系列進行中），下一場不再暫停
  const league2 = buildMiniLeague('2027-04-18');
  league2.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', 100, 90, 'final', { isPlayIn: true }));
  league2.games.push(mkGame('po1', '2027-04-17', 'T1', 'T3', 100, 90, 'final', { isPlayoff: true, playoffRound: 'firstRound', playoffGame: 1 }));
  league2.games.push(mkGame('po2', '2027-04-19', 'T1', 'T3', null, null, 'scheduled', { isPlayoff: true, playoffRound: 'firstRound', playoffGame: 2 }));
  const r2 = advanceDay(league2, createRng(7));
  assert.equal(r2.pauseReason, null);
  assert.equal(league2.season.currentDate, '2027-04-19');
});

test('自動暫停點：季後賽程未產生時等接線，不推進空日子', () => {
  const league = buildMiniLeague('2027-04-11');
  const r1 = advanceDay(league, createRng(7));
  assert.equal(r1.pauseReason, null); // 04-12 空檔日，先推進一天
  assert.equal(league.season.currentDate, '2027-04-12');
  const r2 = advanceDay(league, createRng(7));
  assert.equal(r2.pauseReason, 'waitingForPlayoffs');
  assert.equal(r2.pausedAt, '2027-04-12');
  assert.equal(league.season.currentDate, '2027-04-12');
});

// ------------------------------------------------------------------ 季後賽執行介面（PlayoffRunner 注入）

const fakeRunner: PlayoffRunner = {
  runPlayIn: (_league, _rng) => ({
    qualifiedTeamIds: ['T1', 'T2'],
    eliminatedTeamIds: ['T3'],
    games: [
      mkGame('pi1', '2027-04-13', 'T1', 'T2', 100, 90, 'final', { isPlayIn: true }),
      mkGame('pi2', '2027-04-14', 'T2', 'T3', 98, 95, 'final', { isPlayIn: true }),
    ],
  }),
  runSeries: (_league, homeTeamId, awayTeamId, round, _rng) => ({
    round, homeTeamId, awayTeamId, winnerTeamId: homeTeamId, homeWins: 4, awayWins: 2, games: [],
  }),
  runPlayoffs: (_league, _rng) => ({
    championTeamId: 'T1',
    games: [
      mkGame('po1', '2027-06-10', 'T1', 'T2', 100, 90, 'final', { isPlayoff: true, playoffRound: 'finals', playoffGame: 1 }),
    ],
  }),
};

test('runPostseasonStage：runner 為 null 時暫停回報等待接線，不執行比賽', () => {
  const league = buildMiniLeague('2027-04-12');
  league.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', null, null, 'scheduled', { isPlayIn: true }));
  const r = runPostseasonStage(league, createRng(7), null);
  assert.equal(r.executed, false);
  assert.equal(r.waitingForRunner, true);
  assert.equal(r.stage, 'playIn');
  assert.match(r.detail, /等待季後賽模組接線/);
  assert.equal(league.games.find((g) => g.id === 'pi1')!.status, 'scheduled');
});

test('runPostseasonStage：注入 runner 後執行附加賽，寫回比賽、推進日期與階段', () => {
  const league = buildMiniLeague('2027-04-12');
  league.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', null, null, 'scheduled', { isPlayIn: true }));
  league.games.push(mkGame('pi2', '2027-04-14', 'T2', 'T3', null, null, 'scheduled', { isPlayIn: true }));
  const r = runPostseasonStage(league, createRng(7), fakeRunner);
  assert.equal(r.executed, true);
  assert.equal(r.waitingForRunner, false);
  assert.equal(r.games.length, 2);
  assert.equal(league.games.find((g) => g.id === 'pi1')!.status, 'final');
  assert.equal(league.games.find((g) => g.id === 'pi2')!.status, 'final');
  assert.equal(league.season.currentDate, '2027-04-14');
  assert.equal(r.phase, 'playoffs'); // 附加賽打完，等季後賽
  assert.equal(league.season.phase, 'playoffs');
});

test('runPostseasonStage：季後賽階段執行 bracket、寫入總冠軍、進到頒獎，再進休賽期', () => {
  const league = buildMiniLeague('2027-04-16');
  league.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', 100, 90, 'final', { isPlayIn: true }));
  assert.equal(derivePhase(league), 'playoffs');

  const r = runPostseasonStage(league, createRng(7), fakeRunner);
  assert.equal(r.executed, true);
  assert.equal(league.season.championTeamId, 'T1');
  assert.equal(r.phase, 'awards');
  assert.equal(league.season.phase, 'awards');
  assert.equal(league.season.currentDate, '2027-06-10');

  // 頒獎階段：推進即暫停，等玩家確認後進休賽期
  const r2 = advanceDay(league, createRng(7));
  assert.equal(r2.pauseReason, 'awards');

  // 非頒獎階段不能進休賽期
  assert.throws(() => enterOffseason(buildMiniLeague('2026-10-21')), /只能在頒獎階段進入休賽期/);

  enterOffseason(league);
  assert.equal(league.season.phase, 'offseason');
  assert.equal(derivePhase(league), 'offseason');

  // 休賽期：推進即暫停（尚未開始休賽期流程，請由休賽期流程繼續）
  const r3 = advanceDay(league, createRng(7));
  assert.equal(r3.pauseReason, 'offseasonLocked');
  assert.equal(league.season.currentDate, '2027-06-10');
});

test('runPostseasonStage：例行賽期間不需要執行季後賽步驟', () => {
  const league = buildMiniLeague('2026-10-21');
  const r = runPostseasonStage(league, createRng(7), fakeRunner);
  assert.equal(r.executed, false);
  assert.equal(r.waitingForRunner, false);
  assert.match(r.detail, /不需要執行季後賽步驟/);
});

// ------------------------------------------------------------------ 休賽期步驟

test('offseasonSteps：六步依序、階段正確、全部鎖定（尚未開始）', () => {
  const steps = offseasonSteps(buildMiniLeague('2027-06-15'));
  assert.deepEqual(steps.map((s) => s.id), [
    'contractsExpire', 'preDraft', 'draft', 'summerLeague', 'freeAgency', 'growthAging',
  ]);
  assert.deepEqual(steps.map((s) => s.name), [
    '合約到期', '選秀前', '選秀大會', '夏季聯賽', '自由球員', '成長老化結算',
  ]);
  assert.deepEqual(steps.map((s) => s.stage), [4, 6, 6, 6, 4, 7]);
  assert.ok(steps.every((s) => s.status === 'locked'));
  // 階段 4 步驟已開放、只是尚未開始；階段 6 選秀步驟已開放、待例行賽結束；
  // 階段 7 仍未開放
  assert.equal(steps[0].note, '尚未開始（階段 4 已開放）');
  assert.equal(steps[4].note, '尚未開始（階段 4 已開放）');
  assert.equal(steps[1].note, '尚未開始（階段 6 已開放；例行賽結束後生成選秀班）');
  assert.equal(steps[2].note, '尚未開始（階段 6 已開放；例行賽結束後生成選秀班）');
  assert.equal(steps[3].note, '待選秀大會完成後開始');
  assert.equal(steps[5].note, '尚未開放（階段 7）');
});

// ------------------------------------------------------------------ 逐輪執行（階段 3 整合）

/** 逐輪 runner：每輪回傳 1 個系列賽、1 場比賽（日期遞增），供狀態機測試用 */
const roundRunner: PlayoffRunner = {
  ...fakeRunner,
  createBracket: (_league, _playInResult, _rng) => ({ token: 'bracket-1' }),
  runBracketRound: (_league, _bracketState, round, _rng) => {
    const dates: Record<string, string> = {
      firstRound: '2027-04-20',
      conferenceSemis: '2027-04-27',
      conferenceFinals: '2027-05-04',
      finals: '2027-06-10',
    };
    const date = dates[round] ?? '2027-04-20';
    return [{
      round,
      homeTeamId: 'T1',
      awayTeamId: 'T2',
      winnerTeamId: 'T1',
      homeWins: 4,
      awayWins: 2,
      games: [mkGame(`po-${round}`, date, 'T1', 'T2', 100, 90, 'final', { isPlayoff: true, playoffRound: round, playoffGame: 1 })],
    }];
  },
};

function buildPlayoffLeague(): League {
  const league = buildMiniLeague('2027-04-16');
  league.games.push(mkGame('pi1', '2027-04-13', 'T1', 'T2', 100, 90, 'final', { isPlayIn: true }));
  assert.equal(derivePhase(league), 'playoffs');
  return league;
}

test('runPostseasonStage 逐輪：每呼叫一次打一輪，輪間暫停、最後一輪進頒獎', () => {
  const league = buildPlayoffLeague();
  const rng = createRng(7);

  const r1 = runPostseasonStage(league, rng, roundRunner);
  assert.equal(r1.executed, true);
  assert.equal(r1.round, 'firstRound');
  assert.equal(r1.pauseReason, 'playoffRound');
  assert.equal(r1.bracketComplete, false);
  assert.equal(r1.games.length, 1);
  assert.equal(league.season.currentDate, '2027-04-20');
  assert.equal(r1.phase, 'playoffs');
  assert.equal(league.season.phase, 'playoffs');

  const r2 = runPostseasonStage(league, rng, roundRunner);
  assert.equal(r2.round, 'conferenceSemis');
  assert.equal(r2.pauseReason, 'playoffRound');
  assert.equal(league.season.currentDate, '2027-04-27');

  const r3 = runPostseasonStage(league, rng, roundRunner);
  assert.equal(r3.round, 'conferenceFinals');
  assert.equal(r3.pauseReason, 'playoffRound');
  assert.equal(r3.phase, 'finals', '分區決賽打完、總冠軍賽尚未打，階段應為 finals 而非 awards');
  assert.equal(league.season.phase, 'finals');

  const r4 = runPostseasonStage(league, rng, roundRunner);
  assert.equal(r4.round, 'finals');
  assert.equal(r4.pauseReason, null);
  assert.equal(r4.bracketComplete, true);
  assert.equal(league.season.championTeamId, 'T1');
  assert.equal(r4.phase, 'awards');
  assert.equal(league.season.phase, 'awards');
  assert.equal(league.season.currentDate, '2027-06-10');

  // 打完後再呼叫：不執行
  const r5 = runPostseasonStage(league, rng, roundRunner);
  assert.equal(r5.executed, false);
  assert.match(r5.detail, /不需要執行季後賽步驟/);
});

test('runPostseasonStage 逐輪：輪間 advanceDay 暫停在 playoffRound（不是 waitingForPlayoffs）', () => {
  const league = buildPlayoffLeague();
  const rng = createRng(7);
  runPostseasonStage(league, rng, roundRunner); // 打完首輪
  const r = advanceDay(league, rng);
  assert.equal(r.pauseReason, 'playoffRound');
  assert.match(r.pauseDetail ?? '', /分區準決賽尚未開打/);
});

test('runPostseasonStage 逐輪：rotationOverrides 傳給 runner', () => {
  const seen: Array<Record<string, unknown> | undefined> = [];
  const spyRunner: PlayoffRunner = {
    ...roundRunner,
    runBracketRound: (league, state, round, rng, opts) => {
      seen.push(opts);
      return roundRunner.runBracketRound!(league, state, round, rng, opts);
    },
  };
  const league = buildPlayoffLeague();
  const overrides = { T1: { starters: [], benchOrder: [], targetMinutes: {} } };
  runPostseasonStage(league, createRng(7), spyRunner, { rotationOverrides: overrides });
  assert.equal(seen.length, 1);
  assert.equal((seen[0] as Record<string, unknown>).rotationOverrides, overrides);
});

test('runPostseasonStage：無逐輪介面的 runner 退回整包執行（舊行為不變）', () => {
  const league = buildPlayoffLeague();
  const r = runPostseasonStage(league, createRng(7), fakeRunner);
  assert.equal(r.executed, true);
  assert.equal(r.pauseReason, undefined);
  assert.equal(league.season.championTeamId, 'T1');
  assert.equal(r.phase, 'awards');
});
