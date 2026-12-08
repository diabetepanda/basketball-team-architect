/** 階段 3 單元測試：獎項評選。跑法：node --test tests/awards.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { selectAwards, ballotsToAwards } from '../src/lib/awards.ts';
import type { AwardsInput } from '../src/lib/awards.ts';
import type { PlayerSeasonLine } from '../src/lib/seasonStats.ts';
import type { StandingRow } from '../src/lib/standings.ts';
import type { League, Player, Position, Ratings, Staff, Team } from '../src/types.ts';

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

function mkPlayer(id: string, teamId: string | null, overall: number, position: Position, over: Partial<Player> = {}): Player {
  return {
    id, teamId, name: id, nameZh: null, position, secondaryPositions: [],
    jersey: 1, age: 25, heightCm: 198, weightKg: 95, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam: 3,
    ratings: baseRatings(), overall, potential: overall, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 25, isUntouchable: false,
    stats2025_26: { gp: 78, ppg: 10 },
    dataSource: 'estimated', dataNotes: null, createdAt: '2026-01-01', updatedAt: '2026-01-01',
    ...over,
  };
}

function mkTeam(id: string, players: Player[], conference: 'East' | 'West' = 'East'): Team {
  const starters: string[] = [];
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as const) {
    const best = [...players].filter((p) => p.position === pos).sort((a, b) => b.overall - a.overall)[0];
    if (best) starters.push(best.id);
  }
  return {
    id, name: id, nameZh: id, abbreviation: id, conference, division: 'Atlantic', city: id,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.map((p) => p.id), twoWayIds: [], gLeagueIds: [],
    tactics: {
      pace: 50, threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: { starters, benchOrder: [], targetMinutes: {}, auto: false },
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: 0, losses: 0,
  };
}

function mkLine(playerId: string, teamId: string, over: Partial<PlayerSeasonLine> = {}): PlayerSeasonLine {
  const gp = over.gp ?? 78;
  const ppg = over.ppg ?? 12;
  const rpg = over.rpg ?? 4;
  const apg = over.apg ?? 3;
  const spg = over.spg ?? 1;
  const bpg = over.bpg ?? 0.5;
  return {
    playerId, teamId, gp,
    minutes: gp * 28, points: ppg * gp, rebounds: rpg * gp, assists: apg * gp,
    steals: spg * gp, blocks: bpg * gp, turnovers: 2 * gp, fouls: 2 * gp,
    fgMade: 5 * gp, fgAtt: 11 * gp, threeMade: 1.5 * gp, threeAtt: 4 * gp,
    ftMade: 2 * gp, ftAtt: 2.5 * gp, offReb: rpg * gp * 0.25, defReb: rpg * gp * 0.75,
    plusMinus: 0,
    ppg, rpg, apg, spg, bpg, fgPct: 0.45, threePct: 0.37, ftPct: 0.8,
    ...over,
  };
}

function mkRow(teamId: string, wins: number): StandingRow {
  const losses = 82 - wins;
  return {
    teamId, wins, losses, winPct: wins / 82, gamesBehind: 0,
    homeWins: 0, homeLosses: 0, awayWins: 0, awayLosses: 0,
    last10Wins: 0, last10Losses: 0, streak: 0,
    conferenceRank: 0, divisionRank: 0, seed: 0,
  };
}

interface Base {
  players: Player[];
  teams: Team[];
  standings: StandingRow[];
  lines: PlayerSeasonLine[];
  staff: Staff[];
}

/** 12 隊小聯盟：東區 8 隊（60／55／50／45／40／35／25／15 勝）、西區 4 隊；每隊 10 人 */
function buildBase(): Base {
  const eastWins: Array<[string, number]> = [
    ['E1', 60], ['E2', 55], ['E3', 50], ['E4', 45], ['E5', 40], ['E6', 35], ['E7', 25], ['E8', 15],
  ];
  const westWins: Array<[string, number]> = [['W1', 58], ['W2', 48], ['W3', 38], ['W4', 20]];
  const players: Player[] = [];
  const teams: Team[] = [];
  const standings: StandingRow[] = [];
  const lines: PlayerSeasonLine[] = [];
  const staff: Staff[] = [];
  const specs: Array<[Position, number]> = [
    ['PG', 88], ['PG', 75], ['SG', 86], ['SG', 74], ['SF', 84],
    ['SF', 73], ['PF', 82], ['PF', 72], ['C', 80], ['C', 71],
  ];
  for (const [tid, wins] of [...eastWins, ...westWins]) {
    const conf = eastWins.some(([id]) => id === tid) ? 'East' : 'West';
    const squad = specs.map(([pos, ov], i) => mkPlayer(`${tid}-p${i}`, tid, ov, pos));
    players.push(...squad);
    teams.push(mkTeam(tid, squad, conf));
    standings.push(mkRow(tid, wins));
    for (const p of squad) lines.push(mkLine(p.id, tid));
    staff.push({
      id: `${tid}-coach`, teamId: tid, name: `${tid} Coach`, role: 'headCoach',
      salary: 5_000_000, skills: {}, potential: 'B',
    });
  }
  return { players, teams, standings, lines, staff };
}

function toInput(base: Base, over: Partial<AwardsInput> = {}): AwardsInput {
  return {
    season: 2026, lines: base.lines, standings: base.standings,
    players: base.players, teams: base.teams, staff: base.staff, ...over,
  };
}

function lineOf(base: Base, playerId: string): PlayerSeasonLine {
  return base.lines.find((l) => l.playerId === playerId)!;
}

function playerOf(base: Base, playerId: string): Player {
  return base.players.find((p) => p.id === playerId)!;
}

/** 分區排名（依勝率；與 awards.ts 內部邏輯相同的獨立重算，供合理性檢查用） */
function conferenceRank(base: Base, teamId: string): number {
  const team = base.teams.find((t) => t.id === teamId)!;
  const inConf = base.teams.filter((t) => t.conference === team.conference).map((t) => t.id);
  const winPct = (id: string): number => {
    const r = base.standings.find((s) => s.teamId === id)!;
    return r.wins / (r.wins + r.losses);
  };
  inConf.sort((a, b) => winPct(b) - winPct(a) || (a < b ? -1 : 1));
  return inConf.indexOf(teamId) + 1;
}

// ------------------------------------------------------------------ MVP

test('MVP：強隊 27 分球星擊敗爛隊 32／34 分球星，得主球隊為分區前 6', () => {
  const base = buildBase();
  // E1 球星（60 勝）：27+6+8
  Object.assign(lineOf(base, 'E1-p0'), mkLine('E1-p0', 'E1', { ppg: 27, rpg: 6, apg: 8, spg: 1.5, bpg: 0.5 }));
  // E7 球星（25 勝）：32+7+7
  Object.assign(lineOf(base, 'E7-p0'), mkLine('E7-p0', 'E7', { ppg: 32, rpg: 7, apg: 7, spg: 1, bpg: 0.5 }));
  // E8 球星（15 勝）：34+8+6
  Object.assign(lineOf(base, 'E8-p0'), mkLine('E8-p0', 'E8', { ppg: 34, rpg: 8, apg: 6, spg: 2, bpg: 1 }));
  const ballots = selectAwards(toInput(base));
  const mvp = ballots.find((b) => b.type === 'MVP')!;
  assert.equal(mvp.winnerPlayerId, 'E1-p0');
  assert.ok(conferenceRank(base, 'E1') <= 6, `MVP 得主球隊分區排名須為前 6，實際 ${conferenceRank(base, 'E1')}`);
  // 爛隊球星連前 5 都進不了前段：E8 球星排名應在 E1 球星之後
  const ids = mvp.candidates.map((c) => c.playerId);
  assert.ok(ids.indexOf('E1-p0') < ids.indexOf('E8-p0'));
});

test('MVP：出賽未滿 65 場者排除（40 分也拿不到）', () => {
  const base = buildBase();
  Object.assign(lineOf(base, 'E1-p0'), mkLine('E1-p0', 'E1', { gp: 60, ppg: 40, rpg: 10, apg: 10 }));
  const ballots = selectAwards(toInput(base));
  const mvp = ballots.find((b) => b.type === 'MVP')!;
  assert.ok(!mvp.candidates.some((c) => c.playerId === 'E1-p0'), '出賽 60 場不應進入 MVP 候選');
});

// ------------------------------------------------------------------ ROY

test('ROY：只取當年新秀；二年級生（draftYear 上一年）即使數據更好也不算', () => {
  const base = buildBase();
  const rookie = mkPlayer('E3-rook', 'E3', 80, 'SG', { draftYear: 2026, draftPick: 5, yearsInTeam: 0, age: 19, stats2025_26: null });
  const soph = mkPlayer('E5-soph', 'E5', 84, 'SF', { draftYear: 2025, draftPick: 3, yearsInTeam: 1, age: 20 });
  base.players.push(rookie, soph);
  base.teams.find((t) => t.id === 'E3')!.rosterIds.push(rookie.id);
  base.teams.find((t) => t.id === 'E5')!.rosterIds.push(soph.id);
  base.lines.push(
    mkLine('E3-rook', 'E3', { ppg: 20, rpg: 4, apg: 4 }),
    mkLine('E5-soph', 'E5', { ppg: 26, rpg: 7, apg: 5 }),
  );
  const ballots = selectAwards(toInput(base));
  const roy = ballots.find((b) => b.type === 'ROY')!;
  assert.equal(roy.winnerPlayerId, 'E3-rook');
  assert.ok(!roy.candidates.some((c) => c.playerId === 'E5-soph'), '二年級生不應進入 ROY 候選');
  // 老將（draftYear null）也不應進入
  assert.ok(!roy.candidates.some((c) => c.playerId === 'E1-p0'));
});

test('ROY：無符合資格新秀時票選單帶狀態字串（不只寫「從缺」），新秀隊亦同', () => {
  const base = buildBase(); // 預設無新秀（draftYear 皆 null）
  const ballots = selectAwards(toInput(base));
  const roy = ballots.find((b) => b.type === 'ROY')!;
  assert.equal(roy.winnerPlayerId, null);
  assert.equal(roy.candidates.length, 0);
  assert.equal(roy.note, '無符合資格新秀（選秀於階段 6 開放）');
  for (const type of ['AllRookie1', 'AllRookie2'] as const) {
    const b = ballots.find((x) => x.type === type)!;
    assert.equal(b.candidates.length, 0);
    assert.equal(b.note, '無符合資格新秀（選秀於階段 6 開放）');
  }
  // 有新秀時不應有 note
  const base2 = buildBase();
  const rookie = mkPlayer('E3-rook', 'E3', 80, 'SG', { draftYear: 2026, draftPick: 5, yearsInTeam: 0, age: 19, stats2025_26: null });
  base2.players.push(rookie);
  base2.lines.push(mkLine('E3-rook', 'E3', { ppg: 20, rpg: 4, apg: 4 }));
  const ballots2 = selectAwards(toInput(base2));
  assert.equal(ballots2.find((b) => b.type === 'ROY')!.note, undefined);
});

// ------------------------------------------------------------------ DPOY

test('DPOY：抄截＋阻攻＋防守能力值勝出', () => {
  const base = buildBase();
  const d1 = playerOf(base, 'E1-p8'); // C
  d1.ratings = baseRatings(95);
  Object.assign(lineOf(base, 'E1-p8'), mkLine('E1-p8', 'E1', { ppg: 12, spg: 1.2, bpg: 3.2 }));
  const d2 = playerOf(base, 'E2-p6'); // PF
  d2.ratings = baseRatings(88);
  Object.assign(lineOf(base, 'E2-p6'), mkLine('E2-p6', 'E2', { ppg: 14, spg: 2.8, bpg: 1.0 }));
  const ballots = selectAwards(toInput(base));
  const dpoy = ballots.find((b) => b.type === 'DPOY')!;
  assert.equal(dpoy.winnerPlayerId, 'E1-p8');
});

// ------------------------------------------------------------------ SixthMan

test('SixthMan：替補得分手勝出，先發主力（78 場先發）排除', () => {
  const base = buildBase();
  Object.assign(lineOf(base, 'E2-p3'), mkLine('E2-p3', 'E2', { ppg: 18, rpg: 3, apg: 3 })); // 替補 SG
  Object.assign(lineOf(base, 'E1-p0'), mkLine('E1-p0', 'E1', { ppg: 22, rpg: 5, apg: 6 })); // 先發 PG
  const ballots = selectAwards(toInput(base, {
    gamesStarted: { 'E2-p3': 5, 'E1-p0': 78 },
  }));
  const sixth = ballots.find((b) => b.type === 'SixthMan')!;
  assert.equal(sixth.winnerPlayerId, 'E2-p3');
  assert.ok(!sixth.candidates.some((c) => c.playerId === 'E1-p0'), '先發 78 場者不應進入第六人候選');
});

test('SixthMan：未提供先發場次時以 rotation.starters 判定（先發排除、替補入選）', () => {
  const base = buildBase();
  Object.assign(lineOf(base, 'E2-p3'), mkLine('E2-p3', 'E2', { ppg: 18 }));
  Object.assign(lineOf(base, 'E1-p0'), mkLine('E1-p0', 'E1', { ppg: 22 }));
  // E1-p0 為 E1 先發 PG（rotation.starters 內），E2-p3 為替補 SG（不在 starters 內）
  assert.ok(base.teams.find((t) => t.id === 'E1')!.rotation.starters.includes('E1-p0'));
  assert.ok(!base.teams.find((t) => t.id === 'E2')!.rotation.starters.includes('E2-p3'));
  const ballots = selectAwards(toInput(base));
  const sixth = ballots.find((b) => b.type === 'SixthMan')!;
  assert.ok(sixth.candidates.some((c) => c.playerId === 'E2-p3'));
  assert.ok(!sixth.candidates.some((c) => c.playerId === 'E1-p0'));
});

// ------------------------------------------------------------------ MIP

test('MIP：進步幅度最大者勝出；無上季數據的新秀與未出賽者排除', () => {
  const base = buildBase();
  const a = playerOf(base, 'E2-p4'); // SF：上季 8 → 本季 20（+12）
  a.stats2025_26 = { gp: 70, ppg: 8 };
  Object.assign(lineOf(base, 'E2-p4'), mkLine('E2-p4', 'E2', { ppg: 20 }));
  const b = playerOf(base, 'E1-p6'); // PF：上季 20 → 本季 26（+6）
  b.stats2025_26 = { gp: 75, ppg: 20 };
  Object.assign(lineOf(base, 'E1-p6'), mkLine('E1-p6', 'E1', { ppg: 26 }));
  const rook = mkPlayer('E3-rook', 'E3', 80, 'SG', { draftYear: 2026, yearsInTeam: 0, stats2025_26: null });
  base.players.push(rook);
  base.lines.push(mkLine('E3-rook', 'E3', { ppg: 22 }));
  const ballots = selectAwards(toInput(base));
  const mip = ballots.find((b) => b.type === 'MIP')!;
  assert.equal(mip.winnerPlayerId, 'E2-p4');
  assert.ok(!mip.candidates.some((c) => c.playerId === 'E3-rook'), '無上季數據者不應進入 MIP 候選');
});

// ------------------------------------------------------------------ CoachOfYear

test('CoachOfYear：弱隊超標（實際勝場 − 預期勝場）勝過強隊達標', () => {
  const base = buildBase();
  // E5 全隊 Overall 壓到 72，戰績拉到 50 勝：預期約 36 勝，超標約 +14
  for (const p of base.players.filter((p) => p.teamId === 'E5')) p.overall = 72;
  Object.assign(base.standings.find((s) => s.teamId === 'E5')!, mkRow('E5', 50));
  // E1 全隊 Overall 拉到 88，戰績 55 勝：預期約 62 勝，未達標
  for (const p of base.players.filter((p) => p.teamId === 'E1')) p.overall = 88;
  Object.assign(base.standings.find((s) => s.teamId === 'E1')!, mkRow('E1', 55));
  const ballots = selectAwards(toInput(base));
  const coty = ballots.find((b) => b.type === 'CoachOfYear')!;
  assert.equal(coty.winnerTeamId, 'E5');
  assert.equal(coty.winnerCoachId, 'E5-coach');
});

// ------------------------------------------------------------------ 陣容獎

test('All-NBA：每隊 2 後衛＋2 前鋒＋1 中鋒，三隊共 15 人不重複', () => {
  const base = buildBase();
  const ballots = selectAwards(toInput(base));
  const seen = new Set<string>();
  for (const type of ['AllNBA1', 'AllNBA2', 'AllNBA3'] as const) {
    const ballot = ballots.find((b) => b.type === type)!;
    assert.equal(ballot.candidates.length, 5, `${type} 應有 5 人`);
    const groups = ballot.candidates.map((c) => {
      const p = playerOf(base, c.playerId!);
      return p.position === 'PG' || p.position === 'SG' ? 'G' : p.position === 'C' ? 'C' : 'F';
    });
    assert.deepEqual([...groups].sort(), ['C', 'F', 'F', 'G', 'G'], `${type} 位置應為 2G+2F+1C`);
    for (const c of ballot.candidates) {
      assert.ok(!seen.has(c.playerId!), `${c.playerId} 不應重複入選 All-NBA`);
      seen.add(c.playerId!);
    }
  }
  assert.equal(seen.size, 15);
});

test('All-Defense：每隊 2 後衛＋2 前鋒＋1 中鋒，兩隊 10 人不重複', () => {
  const base = buildBase();
  const ballots = selectAwards(toInput(base));
  const seen = new Set<string>();
  for (const type of ['AllDefense1', 'AllDefense2'] as const) {
    const ballot = ballots.find((b) => b.type === type)!;
    assert.equal(ballot.candidates.length, 5);
    const groups = ballot.candidates.map((c) => {
      const p = playerOf(base, c.playerId!);
      return p.position === 'PG' || p.position === 'SG' ? 'G' : p.position === 'C' ? 'C' : 'F';
    });
    assert.deepEqual([...groups].sort(), ['C', 'F', 'F', 'G', 'G']);
    for (const c of ballot.candidates) seen.add(c.playerId!);
  }
  assert.equal(seen.size, 10);
});

test('All-Rookie：只取新秀，每隊 2 後衛＋2 前鋒＋1 中鋒', () => {
  const base = buildBase();
  const rookieSpecs: Array<[string, string, Position, number]> = [
    ['R-g1', 'E1', 'PG', 18], ['R-g2', 'E2', 'SG', 16], ['R-g3', 'E3', 'PG', 14], ['R-g4', 'E4', 'SG', 12],
    ['R-f1', 'E1', 'SF', 17], ['R-f2', 'E2', 'PF', 15], ['R-f3', 'E3', 'SF', 13], ['R-f4', 'E4', 'PF', 11],
    ['R-c1', 'E1', 'C', 15], ['R-c2', 'E2', 'C', 12],
  ];
  for (const [id, tid, pos, ppg] of rookieSpecs) {
    base.players.push(mkPlayer(id, tid, 78, pos, { draftYear: 2026, yearsInTeam: 0, age: 19, stats2025_26: null }));
    base.lines.push(mkLine(id, tid, { ppg, gp: 70 }));
  }
  const ballots = selectAwards(toInput(base));
  const seen = new Set<string>();
  for (const type of ['AllRookie1', 'AllRookie2'] as const) {
    const ballot = ballots.find((b) => b.type === type)!;
    assert.equal(ballot.candidates.length, 5, `${type} 應有 5 人`);
    for (const c of ballot.candidates) {
      const p = playerOf(base, c.playerId!);
      assert.equal(p.draftYear, 2026, `${c.playerId} 應為新秀`);
      assert.ok(!seen.has(c.playerId!));
      seen.add(c.playerId!);
    }
    const groups = ballot.candidates.map((c) => {
      const p = playerOf(base, c.playerId!);
      return p.position === 'PG' || p.position === 'SG' ? 'G' : p.position === 'C' ? 'C' : 'F';
    });
    assert.deepEqual([...groups].sort(), ['C', 'F', 'F', 'G', 'G']);
  }
  assert.equal(seen.size, 10);
});

// ------------------------------------------------------------------ 票選單結構

test('票選單結構：13 張、每張至多 5 名、票數總和 100、得主票數最高、依分數遞減', () => {
  const base = buildBase();
  const ballots = selectAwards(toInput(base));
  assert.equal(ballots.length, 13);
  const types = ballots.map((b) => b.type);
  assert.deepEqual(types, [
    'MVP', 'ROY', 'DPOY', 'SixthMan', 'MIP', 'CoachOfYear',
    'AllNBA1', 'AllNBA2', 'AllNBA3', 'AllDefense1', 'AllDefense2', 'AllRookie1', 'AllRookie2',
  ]);
  for (const b of ballots) {
    assert.ok(b.candidates.length <= 5, `${b.type} 候選不應超過 5 名`);
    if (b.candidates.length === 0) continue; // 本測試資料下 ROY／All-Rookie 可能無新秀而為空
    const votes = b.candidates.reduce((a, c) => a + c.votes, 0);
    assert.equal(votes, 100, `${b.type} 票數總和應為 100，實際 ${votes}`);
    assert.ok(b.candidates[0].votes >= Math.max(...b.candidates.slice(1).map((c) => c.votes)),
      `${b.type} 得主票數應為最高`);
    for (let i = 1; i < b.candidates.length; i++) {
      assert.ok(b.candidates[i - 1].score >= b.candidates[i].score, `${b.type} 候選應依分數遞減`);
    }
    assert.equal(b.winnerPlayerId, b.candidates[0].playerId, `${b.type} 得主應為第一名候選`);
  }
});

test('ballotsToAwards：個人獎各 1 筆、陣容獎每位入選者各 1 筆', () => {
  const base = buildBase();
  const ballots = selectAwards(toInput(base));
  const awards = ballotsToAwards(ballots, 2026);
  const mvp = awards.filter((a) => a.type === 'MVP');
  assert.equal(mvp.length, 1);
  assert.equal(mvp[0].playerId, ballots.find((b) => b.type === 'MVP')!.winnerPlayerId);
  assert.equal(awards.filter((a) => a.type === 'AllNBA1').length, 5);
  assert.equal(awards.filter((a) => a.type === 'AllRookie1').length, 0); // 無新秀
  const coty = awards.filter((a) => a.type === 'CoachOfYear');
  assert.equal(coty.length, 1);
  assert.equal(coty[0].coachId, ballots.find((b) => b.type === 'CoachOfYear')!.winnerCoachId);
});

// ------------------------------------------------------------------ 極端輸入

test('空數據不拋錯：13 張空票選單', () => {
  const ballots = selectAwards({ season: 2026, lines: [], standings: [], players: [], teams: [] });
  assert.equal(ballots.length, 13);
  for (const b of ballots) {
    assert.equal(b.candidates.length, 0);
    assert.equal(b.winnerPlayerId, null);
  }
  assert.deepEqual(ballotsToAwards(ballots, 2026), []);
});

// 供 history 測試共用的型別（避免重複定義 League）
export type { League };
