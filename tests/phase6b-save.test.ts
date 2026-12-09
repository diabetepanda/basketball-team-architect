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
  return {
    playerId: 'p1', teamId: 'T1', gp: 82, minutes: 2500, points: 1285, rebounds: 400,
    assists: 300, steals: 80, blocks: 40, turnovers: 150, fouls: 120, fgMade: 500,
    fgAtt: 1000, threeMade: 150, threeAtt: 400, ftMade: 135, ftAtt: 180, offReb: 100,
    defReb: 300, plusMinus: 120, ppg: 15.68, rpg: 4.88, apg: 3.66, spg: 0.98,
    bpg: 0.49, fgPct: 0.5, threePct: 0.375, ftPct: 0.75,
    ...over,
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
        teamRecords: [], playerSeasons: [{ playerId: 'p1', teamId: 'T1', regular: line({ ppg: 15.68, fgPct: 0.456 }), playoff: line({ ppg: 18.2 }), awards: ['MVP'] }],
      },
      {
        season: 2029, championTeamId: 'T2', runnerUpTeamId: 'T1', fmvpPlayerId: null,
        awards: [], leaders: { scoring: null, rebounding: null, assists: null },
        teamRecords: [], playerSeasons: [{ playerId: 'p1', teamId: 'T1', regular: line({ ppg: 11.71 }), playoff: null, awards: [] }],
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
    const oldGame = back.archivedGames!.find((g) => g.id === 'g-old')!;
    assert.equal(oldGame.quarterScores, null, '2026 舊比賽各節比分應清掉');
    assert.equal(oldGame.homeScore, 110, '舊比賽比分應保留');
    const recentGame = back.archivedGames!.find((g) => g.id === 'g-recent')!;
    assert.deepEqual(recentGame.quarterScores, { home: [28, 27, 30, 25], away: [25, 26, 24, 30] }, '2029 近季比賽各節比分應保留');
    const s2026 = back.seasonHistory!.find((s) => s.season === 2026)!;
    assert.equal(s2026.playerSeasons[0].regular.ppg, 15.68, '浮點數 ppg 15.68 應精確還原');
    assert.equal(s2026.playerSeasons[0].regular.fgPct, 0.456, 'fgPct 0.456 應精確還原');
    assert.equal(s2026.playerSeasons[0].playoff!.ppg, 18.2, '季後賽數據應還原');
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
    assert.deepEqual(d2026.summerLeague.map((l) => l.playerId), ['p-draft-2026-aaa'], '舊屆夏季聯賽只留被選中球員');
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
    assert.equal(back.seasonHistory!.find((s) => s.season === 2026)!.playerSeasons[0].regular.ppg, 15.68, '舊形狀球員數據應讀入');
  });
});
