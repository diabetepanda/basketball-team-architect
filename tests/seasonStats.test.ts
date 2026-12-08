/** 階段 3 步驟 0 測試：排行榜門檻（設定檔＋季中縮放）、三分出手排序、
 * 全部球員賽季數據（含 0 出賽者）與依球隊篩選。
 * 跑法：node --test tests/seasonStats.test.ts
 * 背景：2026-12-08 步驟 0——三分命中率門檻改為整季至少 200 次出手
 * （舊 50 次太低），投籃／罰球命中率門檻寫進 BALANCE.leaderThresholds
 * （整季 100／50 次，皆另要求 gp ≥ 20）；門檻依已賽場數等比縮放；
 * 排行榜新增三分出手數排序；球員詳細頁／數據頁改用 allSeasonLines
 * （含 0 出賽者）＋filterSeasonLinesByTeam。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import {
  aggregateSeasonStats, allSeasonLines, filterSeasonLinesByTeam, sortLeaders,
} from '../src/lib/seasonStats.ts';
import type { PlayerSeasonLine } from '../src/lib/seasonStats.ts';
import type { Game, Player, PlayerBoxScore } from '../src/types.ts';

function mkPlayer(id: string, teamId: string | null): Player {
  return {
    id, teamId, name: id, nameZh: null, position: 'PG', secondaryPositions: [],
    jersey: null, age: 25, heightCm: 190, weightKg: 85, wingspanCm: null, hand: null,
    nationality: 'unknown', draftYear: null, draftPick: null, yearsInTeam: 0,
    stats2025_26: null, contract: null, salary2026_27: null, contractYearsRemaining: null,
    playerOption: false, teamOption: false, noTradeClause: false, guaranteed: false,
    contractType: 'standard', ratings: null as never, overall: 70, overallSource: 'estimated',
    potential: 75, dataSource: 'estimated', dataNotes: null,
  };
}

function mkBox(playerId: string, over: Partial<PlayerBoxScore> = {}): PlayerBoxScore {
  return {
    playerId, minutes: 30, points: 0, rebounds: 0, assists: 0, steals: 0, blocks: 0,
    turnovers: 0, fouls: 0, fgMade: 0, fgAtt: 0, threeMade: 0, threeAtt: 0,
    ftMade: 0, ftAtt: 0, offReb: 0, defReb: 0, plusMinus: 0, ...over,
  };
}

function mkGame(id: string, boxScore: PlayerBoxScore[]): Game {
  return {
    id, season: 2026, date: '2026-10-21', homeTeamId: 'T1', awayTeamId: 'T2',
    homeScore: 100, awayScore: 90, status: 'final',
    isPlayoff: false, playoffRound: null, playoffGame: null, isPlayIn: false, isAllStar: false,
    boxScore, events: [], quarterScores: null, possessions: null,
  };
}

function mkLine(playerId: string, over: Partial<PlayerSeasonLine> = {}): PlayerSeasonLine {
  return {
    playerId, teamId: 'T1', gp: 0, minutes: 0, points: 0, rebounds: 0, assists: 0,
    steals: 0, blocks: 0, turnovers: 0, fouls: 0, fgMade: 0, fgAtt: 0,
    threeMade: 0, threeAtt: 0, ftMade: 0, ftAtt: 0, offReb: 0, defReb: 0, plusMinus: 0,
    ppg: 0, rpg: 0, apg: 0, spg: 0, bpg: 0, fgPct: 0, threePct: 0, ftPct: 0, ...over,
  };
}

test('門檻數值在設定檔：三分整季 200 次、投籃 100 次、罰球 50 次，皆 gp ≥ 20', () => {
  assert.deepEqual(BALANCE.leaderThresholds, {
    fgPct: { minGp: 20, minAttFullSeason: 100, attKey: 'fgAtt' },
    threePct: { minGp: 20, minAttFullSeason: 200, attKey: 'threeAtt' },
    ftPct: { minGp: 20, minAttFullSeason: 50, attKey: 'ftAtt' },
  });
});

test('三分命中率門檻 200 次：199 次排除、200 次入榜、gp 不足排除', () => {
  const lines = [
    mkLine('A', { gp: 82, threeMade: 80, threeAtt: 200, threePct: 0.4 }),
    mkLine('B', { gp: 82, threeMade: 100, threeAtt: 199, threePct: 100 / 199 }), // 命中率更高但出手不足
    mkLine('C', { gp: 19, threeMade: 120, threeAtt: 300, threePct: 0.4 }), // 出賽不足
    mkLine('D', { gp: 60, threeMade: 70, threeAtt: 210, threePct: 70 / 210 }),
  ];
  // 舊門檻 50 次時 B（199 次、50.3%）會霸榜；新門檻 200 次排除 B 與 C
  assert.deepEqual(sortLeaders(lines, 'threePct').map((l) => l.playerId), ['A', 'D']);
  // 投籃／罰球門檻不變其精神：fg 100 次、ft 50 次、gp ≥ 20
  const fg = [
    mkLine('A', { gp: 30, fgMade: 60, fgAtt: 100, fgPct: 0.6 }),
    mkLine('B', { gp: 30, fgMade: 69, fgAtt: 99, fgPct: 69 / 99 }),
    mkLine('C', { gp: 19, fgMade: 90, fgAtt: 150, fgPct: 0.6 }),
  ];
  assert.deepEqual(sortLeaders(fg, 'fgPct').map((l) => l.playerId), ['A']);
  const ft = [
    mkLine('A', { gp: 30, ftMade: 40, ftAtt: 50, ftPct: 0.8 }),
    mkLine('B', { gp: 30, ftMade: 49, ftAtt: 49, ftPct: 1 }),
    mkLine('C', { gp: 19, ftMade: 45, ftAtt: 50, ftPct: 0.9 }),
  ];
  assert.deepEqual(sortLeaders(ft, 'ftPct').map((l) => l.playerId), ['A']);
});

test('門檻依已賽場數等比縮放：半季時三分門檻 100 次、投籃 50 次、罰球 25 次', () => {
  const lines = [
    mkLine('A', { gp: 41, threeMade: 40, threeAtt: 100, threePct: 0.4, fgMade: 60, fgAtt: 100, fgPct: 0.6, ftMade: 20, ftAtt: 25, ftPct: 0.8 }),
    mkLine('B', { gp: 41, threeMade: 50, threeAtt: 99, threePct: 50 / 99, fgMade: 30, fgAtt: 49, fgPct: 30 / 49, ftMade: 24, ftAtt: 24, ftPct: 1 }),
  ];
  // 打完 41 場：三分門檻 100（A 達標、B 99 次排除）、投籃門檻 50（B 49 次排除）、罰球門檻 25（B 24 次排除）
  assert.deepEqual(sortLeaders(lines, 'threePct', undefined, 41).map((l) => l.playerId), ['A']);
  assert.deepEqual(sortLeaders(lines, 'fgPct', undefined, 41).map((l) => l.playerId), ['A']);
  assert.deepEqual(sortLeaders(lines, 'ftPct', undefined, 41).map((l) => l.playerId), ['A']);
  // 整季門檻下兩人皆不達標（三分 100／99 次皆 <200）
  assert.deepEqual(sortLeaders(lines, 'threePct').map((l) => l.playerId), []);
  // minGp 20 不縮放：季中 gp 10 者即使出手達標也不入榜
  const early = [mkLine('A', { gp: 10, threeMade: 30, threeAtt: 60, threePct: 0.5 })];
  assert.deepEqual(sortLeaders(early, 'threePct', undefined, 10).map((l) => l.playerId), []);
});

test('三分出手排行榜：依總數排序、無門檻、limit 生效', () => {
  const lines = [
    mkLine('A', { gp: 82, threeMade: 300, threeAtt: 800, threePct: 0.375 }),
    mkLine('B', { gp: 20, threeMade: 90, threeAtt: 200, threePct: 0.45 }), // 出手少但命中率高，不影響總數榜
    mkLine('C', { gp: 82, threeMade: 250, threeAtt: 700, threePct: 250 / 700 }),
    mkLine('D', { gp: 5, threeMade: 20, threeAtt: 40, threePct: 0.5 }),
  ];
  assert.deepEqual(sortLeaders(lines, 'threeAtt').map((l) => l.playerId), ['A', 'C', 'B', 'D']);
  assert.deepEqual(sortLeaders(lines, 'threeAtt', 2).map((l) => l.playerId), ['A', 'C']);
  // 場均可由 threeAtt／gp 現算，不另開一榜（總數與場均排序不同：B 場均 10.0 高於 A 的 9.8，
  // 但總數榜 A 居首；82 場整季且全勤時兩者排序相同）
  const perGame = [...lines].sort((a, b) => b.threeAtt / b.gp - a.threeAtt / a.gp);
  assert.deepEqual(perGame.map((l) => l.playerId), ['B', 'A', 'C', 'D']);
});

test('allSeasonLines：含 0 出賽者（總計與場均皆為 0）、順序與 players 陣列一致；aggregateSeasonStats 不變', () => {
  const players = [mkPlayer('p1', 'T1'), mkPlayer('p2', 'T1'), mkPlayer('p3', 'T2')];
  const games = [
    mkGame('g1', [
      mkBox('p1', { minutes: 36, points: 30, fgMade: 12, fgAtt: 20, threeMade: 4, threeAtt: 8, ftMade: 2, ftAtt: 2 }),
      mkBox('p3', { minutes: 38, points: 25, fgMade: 10, fgAtt: 22, threeMade: 3, threeAtt: 9 }),
      mkBox('ghost', { points: 99 }), // 不在名單，跳過
    ]),
    mkGame('g2', [
      mkBox('p1', { minutes: 34, points: 20, fgMade: 8, fgAtt: 18, threeMade: 2, threeAtt: 6, ftMade: 2, ftAtt: 2 }),
    ]),
  ];
  // aggregateSeasonStats 只回傳有出賽者（行為不變）
  const agg = aggregateSeasonStats(games, players);
  assert.equal(agg.length, 2);
  assert.deepEqual(agg.map((l) => l.playerId).sort(), ['p1', 'p3']);
  // allSeasonLines 含 0 出賽者 p2，順序與 players 陣列一致
  const all = allSeasonLines(games, players);
  assert.equal(all.length, 3);
  assert.deepEqual(all.map((l) => l.playerId), ['p1', 'p2', 'p3']);
  const p2 = all[1];
  assert.equal(p2.gp, 0);
  assert.equal(p2.teamId, 'T1');
  assert.equal(p2.points, 0);
  assert.equal(p2.ppg, 0);
  assert.equal(p2.threeAtt, 0);
  assert.equal(p2.threePct, 0);
  assert.equal(p2.fgPct, 0);
  assert.equal(p2.ftPct, 0);
  // 有出賽者數據與 aggregate 一致
  const p1 = all[0];
  assert.equal(p1.gp, 2);
  assert.equal(p1.points, 50);
  assert.equal(p1.ppg, 25);
  assert.equal(p1.threeAtt, 14);
  assert.equal(p1.fgAtt, 38);
  // 空比賽：全部球員皆為 0 出賽列
  const empty = allSeasonLines([], players);
  assert.equal(empty.length, 3);
  assert.ok(empty.every((l) => l.gp === 0 && l.ppg === 0));
});

test('filterSeasonLinesByTeam：依球隊篩選、不改動原陣列、無此隊回傳空陣列', () => {
  const lines = [
    mkLine('p1', { teamId: 'T1', gp: 10, points: 100 }),
    mkLine('p2', { teamId: 'T1', gp: 5, points: 50 }),
    mkLine('p3', { teamId: 'T2', gp: 8, points: 80 }),
    mkLine('p4', { teamId: 'T2', gp: 0, points: 0 }),
  ];
  assert.deepEqual(filterSeasonLinesByTeam(lines, 'T1').map((l) => l.playerId), ['p1', 'p2']);
  assert.deepEqual(filterSeasonLinesByTeam(lines, 'T2').map((l) => l.playerId), ['p3', 'p4']);
  assert.deepEqual(filterSeasonLinesByTeam(lines, 'T3'), []);
  assert.equal(lines.length, 4, '原陣列不應被改動');
  // 與 allSeasonLines 串接：先取全部、再篩球隊，0 出賽者仍在
  const players = [mkPlayer('p1', 'T1'), mkPlayer('p2', 'T1'), mkPlayer('p3', 'T2')];
  const all = allSeasonLines([], players);
  assert.deepEqual(filterSeasonLinesByTeam(all, 'T1').map((l) => l.playerId), ['p1', 'p2']);
});
