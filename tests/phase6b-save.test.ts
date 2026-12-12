/**
 * 階段 6b 測試：存檔壓縮（見 src/lib/rollover.ts 的說明）。
 * 10 季後存檔 10.25MB，目標 <6MB；壓縮在 serialize 時做、deserialize 時還原，
 * 記憶體內的聯盟不受影響，舊形狀讀入相容，壓縮冪等。
 * 跑法：node --test tests/phase6b-save.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { mkPlayer, mkTeam, mkLeague } from './phase4-helpers.ts';
import type { ArchivedGame, PlayerSeasonLine } from '../src/types.ts';

function line(over: Partial<PlayerSeasonLine>): PlayerSeasonLine {
  // 階段 7 存檔壓縮：場均／命中率 8 欄不寫出、讀入時由總數重算（見 rollover.ts），
  // 故 fixture 的場均／命中率必須與總數一致——本 helper 在套用 overrides 後
  // 一律由總數重算（與 aggregateSeasonStats 的 rate() 同一公式）；真實數據
  // 一律由 rate() 產生，永遠一致。
  const totals = {
    playerId: 'p1', teamId: 'T1', gp: 82, minutes: 2500, points: 1285, rebounds: 400,
    assists: 300, steals: 80, blocks: 40, turnovers: 150, fouls: 120, fgMade: 500,
    fgAtt: 1000, threeMade: 150, threeAtt: 400, ftMade: 135, ftAtt: 180, offReb: 100,
    defReb: 300, plusMinus: 120,
    ...over,
  };
  const rate = (n: number, d: number): number => (d === 0 ? 0 : n / d);
  return {
    ...totals,
    ppg: rate(totals.points, totals.gp), rpg: rate(totals.rebounds, totals.gp),
    apg: rate(totals.assists, totals.gp), spg: rate(totals.steals, totals.gp),
    bpg: rate(totals.blocks, totals.gp), fgPct: rate(totals.fgMade, totals.fgAtt),
    threePct: rate(totals.threeMade, totals.threeAtt), ftPct: rate(totals.ftMade, totals.ftAtt),
  };
}

function game(id: string, season: number): ArchivedGame {
  return {
    id, season, date: `${season}-11-01`, homeTeamId: 'T1', awayTeamId: 'T2',
    homeScore: 110, awayScore: 105,
    quarterScores: { home: [28, 27, 30, 25], away: [25, 26, 24, 30] },
  };
}

describe('階段 6b：存檔壓縮 round-trip', () => {
  function leagueWithOldData() {
    const p1 = mkPlayer('p1', 'T1', { overall: 80, age: 28 });
    const league = mkLeague([mkTeam('T1', [p1]), mkTeam('T2', [])], [p1], { userTeamId: 'T1', seasonYear: 2030 });
    league.archivedGames = [game('g-old', 2026), game('g-recent', 2029)];
    league.seasonHistory = [
      {
        season: 2026, championTeamId: 'T1', runnerUpTeamId: 'T2', fmvpPlayerId: 'p1',
        awards: [], leaders: { scoring: 'p1', rebounding: null, assists: null },
        teamRecords: [], playerSeasons: [{ playerId: 'p1', teamId: 'T1', regular: line({ fgMade: 456 }), playoff: line({ points: 91, gp: 5 }), awards: ['MVP'] }],
      },
      {
        season: 2029, championTeamId: 'T2', runnerUpTeamId: 'T1', fmvpPlayerId: null,
        awards: [], leaders: { scoring: null, rebounding: null, assists: null },
        teamRecords: [], playerSeasons: [{ playerId: 'p1', teamId: 'T1', regular: line({ points: 1171, gp: 100 }), playoff: null, awards: [] }],
      },
    ];
    league.history = [
      { id: 'h1', season: 2026, date: '2026-07-01', kind: 'signing', title: '舊簽約', detail: 'x', teamId: 'T1', playerId: 'p1' },
      { id: 'h2', season: 2026, date: '2026-06-20', kind: 'championship', title: '舊冠軍', detail: 'x', teamId: 'T1', playerId: null },
      { id: 'h3', season: 2029, date: '2029-07-01', kind: 'signing', title: '近簽約', detail: 'x', teamId: 'T1', playerId: 'p1' },
    ];
    league.transactions = [
      { id: 't1', date: '2026-07-01', season: 2026, type: 'signing', teamIds: ['T1'], playerIds: ['p1'], pickIds: [], cashUsd: 0, description: '舊簽約', aiEvaluation: null },
      { id: 't2', date: '2026-02-01', season: 2026, type: 'trade', teamIds: ['T1', 'T2'], playerIds: ['p1'], pickIds: [], cashUsd: 0, description: '舊交易', aiEvaluation: null },
      { id: 't3', date: '2026-06-26', season: 2026, type: 'draft', teamIds: ['T1'], playerIds: [], pickIds: [], cashUsd: 0, description: '舊選秀', aiEvaluation: null },
      { id: 't4', date: '2029-07-01', season: 2029, type: 'signing', teamIds: ['T1'], playerIds: ['p1'], pickIds: [], cashUsd: 0, description: '近簽約', aiEvaluation: null },
    ];
    league.draftHistory = [
      {
        year: 2026, date: '2026-06-26',
        lottery: { order: [], results: [] } as unknown as import('../src/types.ts').DraftLotteryResult,
        results: [{ pick: 1, round: 1, teamId: 'T1', prospectId: 'draft-2026-aaa', name: 'A', nameZh: '甲', position: 'PG', estimatedOverall: 70, overallRange: [65, 75], estimatedPotential: 80, potentialRange: [75, 85], source: 'real', dataSource: 'real' }],
        summerLeague: [
          { playerId: 'p-draft-2026-aaa', teamId: 'T1', games: 5, ppg: 20.1, rpg: 5, apg: 4 },
          { playerId: 'T2-old-guy', teamId: 'T2', games: 5, ppg: 8.2, rpg: 3, apg: 1 },
        ],
      },
      {
        year: 2029, date: '2029-06-26',
        lottery: { order: [], results: [] } as unknown as import('../src/types.ts').DraftLotteryResult,
        results: [{ pick: 1, round: 1, teamId: 'T1', prospectId: 'draft-2029-bbb', name: 'B', nameZh: '乙', position: 'SG', estimatedOverall: 71, overallRange: [66, 76], estimatedPotential: 81, potentialRange: [76, 86], source: 'real', dataSource: 'real' }],
        summerLeague: [
          { playerId: 'p-draft-2029-bbb', teamId: 'T1', games: 5, ppg: 22.3, rpg: 4, apg: 3 },
          { playerId: 'T2-old-guy', teamId: 'T2', games: 5, ppg: 7.1, rpg: 2, apg: 1 },
        ],
      },
    ];
    return league;
  }

  it('舊比賽只留比分摘要（各節比分清掉）、近季完整保留；球員數據逐項還原', () => {
    const league = leagueWithOldData();
    const back = deserializeLeague(serializeLeague(league));
    // 7d：2026 舊比賽已 pack 成摘要，讀入後 id 為內容衍生的合成 id——
    // 按季／隊伍找，不再按原 id 找；比分保留、各節比分與日期不保留。
    const oldGame = back.archivedGames!.find((g) => g.season === 2026 && g.homeTeamId === 'T1' && g.awayTeamId === 'T2')!;
    assert.equal(oldGame.quarterScores, null, '2026 舊比賽各節比分應清掉');
    assert.equal(oldGame.homeScore, 110, '舊比賽比分應保留');
    assert.equal(oldGame.awayScore, 105, '舊比賽客隊比分應保留');
    assert.equal(oldGame.date, '', '舊比賽日期不保留（摘要只留隊伍＋比分）');
    assert.ok(oldGame.id.startsWith('g-sum-2026-T1-T2-110-105-'), `舊比賽 id 應為內容衍生的合成 id，實際 ${oldGame.id}`);
    const recentGame = back.archivedGames!.find((g) => g.id === 'g-recent')!;
    assert.deepEqual(recentGame.quarterScores, { home: [28, 27, 30, 25], away: [25, 26, 24, 30] }, '2029 近季比賽各節比分應保留');
    const s2026 = back.seasonHistory!.find((s) => s.season === 2026)!;
    assert.equal(s2026.playerSeasons[0].regular.ppg, 1285 / 82, 'ppg 應由總數重算（1285／82）');
    assert.equal(s2026.playerSeasons[0].regular.fgPct, 0.456, 'fgPct 0.456（456／1000）應精確還原');
    assert.equal(s2026.playerSeasons[0].playoff!.ppg, 18.2, '季後賽 ppg 18.2（91／5）應還原');
    assert.deepEqual(s2026.playerSeasons[0].awards, ['MVP'], '獎項應還原');
    const s2029 = back.seasonHistory!.find((s) => s.season === 2029)!;
    assert.equal(s2029.playerSeasons[0].playoff, null, '季後賽 null 應還原為 null');
    assert.equal(s2029.playerSeasons[0].regular.ppg, 11.71, 'ppg 11.71 應精確還原');
  });

  it('舊 history／transactions 只留重點（近 3 季＋冠軍／交易），舊選秀班夏季聯賽只留被選中者', () => {
    const league = leagueWithOldData();
    const back = deserializeLeague(serializeLeague(league));
    assert.deepEqual(back.history!.map((h) => h.id), ['h2', 'h3'], '舊 signing 應刪、舊冠軍與近季應留');
    assert.deepEqual(back.transactions!.map((t) => t.id), ['t2', 't4'], '舊 signing／draft 應刪、舊交易與近季應留');
    const d2026 = back.draftHistory!.find((d) => d.year === 2026)!;
    assert.deepEqual(d2026.summerLeague.map((l) => l.playerId), [], '階段10 壓縮門檻 3→2 季，舊屆夏季聯賽全精簡（選秀結果仍保留）');
    assert.equal(d2026.results.length, 1, '舊屆選秀結果應完整保留');
    const d2029 = back.draftHistory!.find((d) => d.year === 2029)!;
    assert.equal(d2029.summerLeague.length, 2, '近屆夏季聯賽應完整保留');
  });

  it('draftPicks 不寫出但讀入時由 picks 回填；壓縮冪等；不修改原物件', () => {
    const league = leagueWithOldData();
    const json = serializeLeague(league);
    assert.ok(!json.includes('"draftPicks"'), '序列化不應寫出 draftPicks（與 picks 重複）');
    const back = deserializeLeague(json);
    assert.deepEqual(back.draftPicks, back.picks, '讀入後 draftPicks 應由 picks 回填');
    // 冪等：第一次讀入時 normalizeTeam 會補齊 mkLeague 未寫的預設欄位（見
    // phase4-integration 的說明），故比「補齊後再 round-trip」，而非比第一次。
    const once = serializeLeague(back);
    assert.equal(serializeLeague(deserializeLeague(once)), once, '補齊後再次 round-trip 應逐字相同（冪等）');
    assert.ok(league.archivedGames![0].quarterScores !== null, 'serialize 不應修改原物件的舊比賽各節比分');
    assert.equal(league.history!.length, 3, 'serialize 不應修改原物件的 history');
    assert.equal(league.draftHistory![0].summerLeague.length, 2, 'serialize 不應修改原物件的夏季聯賽');
  });

  it('舊形狀（物件陣列）存檔讀入相容', () => {
    const league = leagueWithOldData();
    const raw = JSON.parse(JSON.stringify(league)) as Record<string, unknown>;
    const back = deserializeLeague(JSON.stringify(raw));
    assert.equal(back.archivedGames!.find((g) => g.id === 'g-old')!.quarterScores !== null, true, '舊形狀舊比賽各節比分讀入應保留（壓縮只在序列化時發生）');
    assert.equal(back.seasonHistory!.find((s) => s.season === 2026)!.playerSeasons[0].regular.ppg, 1285 / 82, '舊形狀球員數據應讀入（場均由總數重算）');
  });
});

describe('階段 7：存檔再壓縮 round-trip（能力值元組／場均重算／topChanges 下標）', () => {
  it('球員能力值以元組寫出、讀入還原為物件；不修改原物件；壓縮冪等', () => {
    const p1 = mkPlayer('p1', 'T1', { overall: 80, age: 28 });
    p1.ratings = Object.fromEntries(
      (['closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk', 'postControl', 'hands', 'ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision', 'passingIQ', 'interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ', 'lateralQuickness', 'offensiveRebound', 'defensiveRebound', 'speed', 'acceleration', 'strength', 'vertical', 'stamina', 'hustle', 'durability', 'offensiveConsistency', 'defensiveConsistency', 'intangibles'] as const).map((k, i) => [k, 60 + (i % 20)]),
    ) as unknown as import('../src/types.ts').Ratings;
    const league = mkLeague([mkTeam('T1', [p1]), mkTeam('T2', [])], [p1], { userTeamId: 'T1', seasonYear: 2030 });
    const json = serializeLeague(league);
    const raw = JSON.parse(json) as Record<string, unknown>;
    const rawPlayer = (raw.players as Array<Record<string, unknown>>)[0]!;
    assert.ok(Array.isArray(rawPlayer.ratings), '序列化應把能力值寫成 32 數元組');
    assert.equal((rawPlayer.ratings as unknown[]).length, 32, '能力值元組應為 32 項');
    const back = deserializeLeague(json);
    assert.deepEqual(back.players[0]!.ratings, p1.ratings, '讀入後能力值物件應逐項還原');
    assert.equal(serializeLeague(deserializeLeague(serializeLeague(back))), serializeLeague(back), '壓縮冪等');
    assert.ok(!Array.isArray(p1.ratings), 'serialize 不應修改原物件的能力值形狀');
  });

  it('舊形狀能力值（物件）讀入相容；舊 26 欄球員數據行照讀、場均由總數重算', () => {
    const p1 = mkPlayer('p1', 'T1', { overall: 80, age: 28 });
    const league = mkLeague([mkTeam('T1', [p1]), mkTeam('T2', [])], [p1], { userTeamId: 'T1', seasonYear: 2030 });
    league.seasonHistory = [
      {
        season: 2029, championTeamId: 'T1', runnerUpTeamId: 'T2', fmvpPlayerId: 'p1',
        awards: [], leaders: { scoring: 'p1', rebounding: null, assists: null },
        teamRecords: [],
        playerSeasons: [{ playerId: 'p1', teamId: 'T1', regular: line({ points: 1640, gp: 80, fgMade: 600, fgAtt: 1200 }), playoff: null, awards: [] }],
      },
    ];
    // 舊形狀：能力值為物件、球員數據行為 26 欄元組（階段 7 改為 18 欄前
    // 的序列化形狀；手工拼出舊元組形狀驗證相容性）。
    const raw = JSON.parse(JSON.stringify(league)) as Record<string, unknown>;
    const rawSeason = (raw.seasonHistory as Array<Record<string, unknown>>)[0]!;
    const oldLineObj = line({ points: 1640, gp: 80, fgMade: 600, fgAtt: 1200 });
    const oldKeys = ['gp', 'minutes', 'points', 'rebounds', 'assists', 'steals', 'blocks', 'turnovers', 'fouls', 'fgMade', 'fgAtt', 'threeMade', 'threeAtt', 'ftMade', 'ftAtt', 'offReb', 'defReb', 'plusMinus', 'ppg', 'rpg', 'apg', 'spg', 'bpg', 'fgPct', 'threePct', 'ftPct'];
    rawSeason.playerSeasons = [['p1', 'T1', oldKeys.map((k) => (oldLineObj as unknown as Record<string, number>)[k] ?? 0), null, []]];
    const back = deserializeLeague(JSON.stringify(raw));
    assert.deepEqual(back.players[0]!.ratings, p1.ratings, '舊形狀能力值物件應讀入');
    const reg = back.seasonHistory![0]!.playerSeasons[0]!.regular;
    assert.equal(reg.ppg, 1640 / 80, '舊 26 欄數據行：ppg 應由總數重算');
    assert.equal(reg.fgPct, 600 / 1200, '舊 26 欄數據行：fgPct 應由總數重算');
    assert.equal(reg.points, 1640, '舊 26 欄數據行：總數應保留');
  });

  it('成長報告 topChanges 以能力下標寫出、讀入還原為能力鍵；舊字串鍵相容', () => {
    const p1 = mkPlayer('p1', 'T1', { overall: 80, age: 28 });
    const league = mkLeague([mkTeam('T1', [p1]), mkTeam('T2', [])], [p1], { userTeamId: 'T1', seasonYear: 2030 });
    league.growthReports = [
      { season: 2030, entries: [{ playerId: 'p1', overallDelta: 2, reason: 'age', topChanges: [['closeShot', 2], ['speed', 1]] }] },
    ];
    const json = serializeLeague(league);
    const raw = JSON.parse(json) as Record<string, unknown>;
    const rawEntry = ((raw.growthReports as unknown[])[0] as unknown[])[1] as unknown[];
    assert.deepEqual((rawEntry[0] as unknown[])[3], [[0, 2], [22, 1]], 'topChanges 應以 RATING_KEYS 下標寫出（closeShot=0、speed=22）');
    const back = deserializeLeague(json);
    assert.deepEqual(back.growthReports![0]!.entries[0]!.topChanges, [['closeShot', 2], ['speed', 1]], '讀入後 topChanges 應還原為能力鍵');
    // 舊形狀（字串鍵）讀入相容。
    const rawOld = JSON.parse(JSON.stringify(league)) as Record<string, unknown>;
    const backOld = deserializeLeague(JSON.stringify(rawOld));
    assert.deepEqual(backOld.growthReports![0]!.entries[0]!.topChanges, [['closeShot', 2], ['speed', 1]], '舊字串鍵 topChanges 應讀入');
  });
});

describe('階段 7 第三輪修正（7d）：舊季比賽摘要化', () => {
  function leagueWithManyOldGames() {
    const p1 = mkPlayer('p1', 'T1', { overall: 80, age: 28 });
    const league = mkLeague([mkTeam('T1', [p1]), mkTeam('T2', [])], [p1], { userTeamId: 'T1', seasonYear: 2030 });
    // 2026（舊季，< 2027）：兩場同隊同分（序號區分 id）＋一場不同比分；
    // 2027（邊界，＝ currentSeason−3）：維持元組；2029（近季）：維持元組。
    league.archivedGames = [
      { id: 'g-26a', season: 2026, date: '2026-11-01', homeTeamId: 'T1', awayTeamId: 'T2', homeScore: 110, awayScore: 105, quarterScores: { home: [28, 27, 30, 25], away: [25, 26, 24, 30] } },
      { id: 'g-26b', season: 2026, date: '2026-11-03', homeTeamId: 'T1', awayTeamId: 'T2', homeScore: 110, awayScore: 105, quarterScores: { home: [30, 30, 25, 25], away: [20, 25, 30, 30] } },
      { id: 'g-26c', season: 2026, date: '2026-11-05', homeTeamId: 'T2', awayTeamId: 'T1', homeScore: 98, awayScore: 101, quarterScores: null },
      { id: 'g-27', season: 2027, date: '2027-11-01', homeTeamId: 'T1', awayTeamId: 'T2', homeScore: 120, awayScore: 115, quarterScores: { home: [30, 30, 30, 30], away: [28, 29, 28, 30] } },
      { id: 'g-29', season: 2029, date: '2029-11-01', homeTeamId: 'T1', awayTeamId: 'T2', homeScore: 99, awayScore: 97, quarterScores: { home: [25, 25, 25, 24], away: [24, 24, 24, 25] } },
    ];
    return league;
  }

  it('舊季比賽寫成每季一條摘要字串，近 3 季維持元組', () => {
    const league = leagueWithManyOldGames();
    const json = serializeLeague(league);
    const raw = JSON.parse(json) as Record<string, unknown>;
    assert.deepEqual(
      raw.archivedGamesSummary,
      { '2026': 'T1:T2:110-105;T1:T2:110-105;T2:T1:98-101', '2027': 'T1:T2:120-115' }, // 階段10 門檻 3→2 季
      '2026 三場應 pack 成一條摘要字串（隊伍＋比分，不留 id／日期／各節）',
    );
    const tuples = raw.archivedGames as unknown[][];
    assert.equal(tuples.length, 1, '階段10 門檻 2 季：僅 2029 一場維持元組');
    assert.deepEqual(tuples.map((t) => t[0]), ['g-29'], '元組應保留原 id');
    assert.ok(!json.includes('g-26a') && !json.includes('2026-11-01'), '舊季 id 與日期不應寫出');
  });

  it('摘要展開：場數／隊伍／比分完整，同隊同分以序號區分 id；球員數據與歷史紀錄不受影響', () => {
    const league = leagueWithManyOldGames();
    league.seasonHistory = [
      {
        season: 2026, championTeamId: 'T1', runnerUpTeamId: 'T2', fmvpPlayerId: 'p1',
        awards: [], leaders: { scoring: 'p1', rebounding: null, assists: null },
        teamRecords: [], playerSeasons: [{ playerId: 'p1', teamId: 'T1', regular: line({ fgMade: 456 }), playoff: null, awards: ['MVP'] }],
      },
    ];
    league.history = [
      { id: 'h2', season: 2026, date: '2026-06-20', kind: 'championship', title: '舊冠軍', detail: 'x', teamId: 'T1', playerId: null },
    ];
    const back = deserializeLeague(serializeLeague(league));
    assert.equal(back.archivedGames!.length, 5, '讀入後比賽總場數應不變（3 舊＋2 近）');
    const old26 = back.archivedGames!.filter((g) => g.season === 2026);
    assert.deepEqual(
      old26.map((g) => [g.homeTeamId, g.awayTeamId, g.homeScore, g.awayScore]),
      [['T1', 'T2', 110, 105], ['T1', 'T2', 110, 105], ['T2', 'T1', 98, 101]],
      '舊季隊伍與比分應完整還原（含重複比分場次）',
    );
    assert.deepEqual(
      old26.map((g) => g.id),
      ['g-sum-2026-T1-T2-110-105-0', 'g-sum-2026-T1-T2-110-105-1', 'g-sum-2026-T2-T1-98-101-2'],
      '同隊同分場次以季內序號區分合成 id',
    );
    assert.ok(old26.every((g) => g.quarterScores === null && g.date === ''), '舊季各節比分與日期不保留');
    assert.equal(back.archivedGames!.find((g) => g.id === 'g-29')!.homeScore, 99, '近季比賽應原樣保留');
    assert.equal(back.seasonHistory![0]!.playerSeasons[0]!.regular.fgPct, 0.456, '球員生涯數據應完整保留');
    assert.deepEqual(back.seasonHistory![0]!.playerSeasons[0]!.awards, ['MVP'], '球員獎項應完整保留');
    assert.deepEqual(back.history!.map((h) => h.id), ['h2'], '歷史紀錄（冠軍）應完整保留');
  });

  it('摘要 round-trip 冪等；舊存檔無摘要鍵時照讀', () => {
    const league = leagueWithManyOldGames();
    const once = serializeLeague(league);
    const back = deserializeLeague(once);
    // 冪等：第一次讀入時 normalizeTeam 會補齊 mkLeague 未寫的預設欄位，
    // 故比「補齊後再 round-trip」，而非比第一次（見上方既有測試同款註解）。
    const twice = serializeLeague(back);
    assert.equal(serializeLeague(deserializeLeague(twice)), twice, '補齊後再次 round-trip 應逐字相同（冪等）');
    assert.equal(serializeLeague(deserializeLeague(serializeLeague(back))), serializeLeague(back), '二次 round-trip 亦冪等');
    // 舊存檔：無 archivedGamesSummary 鍵、舊季比賽為物件形。
    const rawOld = JSON.parse(JSON.stringify(league)) as Record<string, unknown>;
    const backOld = deserializeLeague(JSON.stringify(rawOld));
    assert.equal(backOld.archivedGames!.length, 5, '舊形狀存檔應照讀（5 場）');
    assert.equal(backOld.archivedGames!.find((g) => g.id === 'g-26a')!.homeScore, 110, '舊形狀舊比賽比分應保留');
  });
});
