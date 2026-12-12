/** 階段 3 單元測試：完整賽季決定性＋換季正確性。跑法：node --test tests/determinism.test.ts
 * 注意：每跑一季約 5 秒，本檔兩個完整賽季＋一個 adapter 端到端約 15–20 秒。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { generateSchedule } from '../src/lib/schedule.ts';
import { seasonIdForYear } from '../src/lib/schedule.ts';
import { applySimulatedGames, simulateUntil } from '../src/lib/season.ts';
import { BALANCE } from '../src/config.ts';
import { buildLeagueFromRoster, playoffsRunner, runFullSeason, toPlayoffBracketResult } from '../src/lib/runSeason.ts';
import { simulatePlayIn, simulatePlayoffs } from '../src/lib/playoffs.ts';
import { runPostseasonStage, advanceDay } from '../src/lib/seasonFlow.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import type { Player } from '../src/types.ts';

function loadRosterPlayers(): Player[] {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  return (data.players as Player[]).filter((p) => p.teamId);
}

/** 摘要中與決定性有關的欄位（排除 awards 票數浮點細節以外的全部） */
function summaryKey(s: ReturnType<typeof runFullSeason>): string {
  return JSON.stringify({
    season: s.season,
    champion: s.champion,
    runnerUp: s.runnerUp,
    fmvp: s.fmvp,
    mvp: s.mvp,
    roy: s.roy,
    championSeed: s.championSeed,
    gamesPlayed: s.gamesPlayed,
    standings: s.standings.map((r) => [r.teamId, r.wins, r.losses, r.seed]),
    regularAvg: s.regularAvg,
    playoffAvg: s.playoffAvg,
    allStar: s.allStar,
    awards: s.awards.map((b) => [b.type, b.winnerPlayerId, b.candidates.map((c) => [c.playerId, c.votes])]),
    rolloverArchived: s.rollover.archivedGames,
    rolloverExpired: s.rollover.expiredContracts.length,
  });
}

test('完整賽季決定性：同種子跑整季（含季後賽）兩次結果完全一樣', () => {
  const playersA = loadRosterPlayers();
  const playersB = loadRosterPlayers();
  const leagueA = buildLeagueFromRoster(playersA, { seed: 1 });
  const leagueB = buildLeagueFromRoster(playersB, { seed: 1 });
  const a = runFullSeason(leagueA, createRng(1));
  const b = runFullSeason(leagueB, createRng(1));
  assert.equal(summaryKey(a), summaryKey(b), '同種子兩次完整賽季摘要應完全相同');
  // 換季後狀態亦相同（createdAt／updatedAt 是牆上時間，逐字比較前先歸零——
  // 模擬結果本身不含時間，見 summaryKey 已通過）
  assert.equal(leagueA.currentSeason, leagueB.currentSeason);
  assert.equal(leagueA.season.currentDate, leagueB.season.currentDate);
  const stripTime = (json: string): string => {
    const obj = JSON.parse(json) as Record<string, unknown>;
    obj.createdAt = '';
    obj.updatedAt = '';
    // 階段 10：checksum 覆蓋時間戳，逐字比較前一併歸零。
    obj.saveChecksum = '';
    return JSON.stringify(obj);
  };
  assert.equal(stripTime(serializeLeague(leagueA)), stripTime(serializeLeague(leagueB)), '同種子兩次換季後存檔（除時間戳外）應逐字相同');
});

test('完整賽季換季後：年齡、合約年數、歷史紀錄正確', () => {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 3 });
  const doncicBefore = league.players.find((p) => p.id === 'LAL-luka-doncic')!;
  const ageBefore = doncicBefore.age;
  const contractBefore = league.contracts!.find((c) => c.playerId === 'LAL-luka-doncic')!;
  const yearsBefore = contractBefore.yearsRemaining;
  const summary = runFullSeason(league, createRng(3));

  assert.equal(league.currentSeason, 2027);
  assert.equal(league.season.phase, 'preseason');
  assert.equal(league.season.currentDate, '2027-10-20');
  assert.equal(league.season.id, '2027-28', '換季後 Season.id 應為當季年份標籤（非寫死的 2026-27）');
  assert.equal(league.games.length, 1230, '新賽季賽程 1230 場');
  assert.ok(league.games.every((g) => g.season === 2027));
  // 年齡＋1、合約年數−1
  assert.equal(league.players.find((p) => p.id === 'LAL-luka-doncic')!.age, ageBefore + 1);
  assert.equal(
    league.contracts!.find((c) => c.playerId === 'LAL-luka-doncic')!.yearsRemaining,
    yearsBefore - 1,
  );
  // 歷史紀錄：上一季完整留存
  assert.equal(league.seasonHistory?.length, 1);
  const hist = league.seasonHistory![0];
  assert.equal(hist.season, 2026);
  assert.equal(hist.championTeamId, summary.champion);
  assert.equal(hist.fmvpPlayerId, summary.fmvp);
  assert.equal(hist.awards.length, 13);
  assert.equal(hist.teamRecords.length, 30);
  // 有出賽紀錄者：階段 7 之前正好 300 人（30 隊 × 預設 10 人輪替；
  // 第 11 人之後整季不上場）。階段 7 傷病讓輪替遞補上場（受傷者缺陣時
  // 第 11／12 人遞補進輪替），故人數 > 300；上限為名單總人數。
  assert.ok(
    hist.playerSeasons.length > 300 && hist.playerSeasons.length <= league.players.length,
    `出賽人數應 >300（傷病遞補）且 ≤ 名單人數，實際 ${hist.playerSeasons.length}`,
  );
  // 歸檔：舊賽季比賽全數歸檔、只留比分
  assert.equal(league.archivedGames?.length, summary.rollover.archivedGames);
  assert.ok(league.archivedGames!.every((g) => !('boxScore' in g)));
  // 存檔 round-trip
  const back = deserializeLeague(serializeLeague(league));
  assert.equal(back.currentSeason, 2027);
  assert.equal(back.seasonHistory?.length, 1);
});

test('toPlayoffBracketResult：由 bracket 逐輪推導每隊結果', () => {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 2 });
  league.games = generateSchedule(2026, createRng(2));
  const { played } = simulateUntil(league, BALANCE.schedule.seasonEnd, createRng(202));
  applySimulatedGames(league, played, BALANCE.schedule.seasonEnd);
  const playIn = simulatePlayIn(league, createRng(2));
  const bracket = simulatePlayoffs(league, createRng(2), { playInResult: playIn });
  const result = toPlayoffBracketResult(bracket, playIn);
  assert.equal(result.championTeamId, bracket.championTeamId);
  assert.equal(result.runnerUpTeamId, bracket.runnerUpTeamId);
  assert.equal(result.fmvpPlayerId, bracket.fmvpPlayerId);
  assert.equal(result.results[bracket.championTeamId], 'champion');
  assert.equal(result.results[bracket.runnerUpTeamId], 'runnerUp');
  for (const teamId of playIn.eliminated) {
    assert.equal(result.results[teamId], 'playIn', `${teamId} 附加賽淘汰應為 playIn`);
  }
  // 首輪敗者 8 隊、分區準決賽敗者 4 隊、分區決賽敗者 2 隊
  const counts: Record<string, number> = {};
  for (const v of Object.values(result.results)) counts[v] = (counts[v] ?? 0) + 1;
  assert.equal(counts.firstRound, 8);
  assert.equal(counts.semifinals, 4);
  assert.equal(counts.conferenceFinals, 2);
  assert.equal(counts.runnerUp, 1);
  assert.equal(counts.champion, 1);
  assert.equal(counts.playIn, 4);
});

test('playoffsRunner adapter：經 seasonFlow 逐輪執行附加賽＋季後賽，輪間暫停、最後進頒獎', () => {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 4 });
  league.games = generateSchedule(2026, createRng(4));
  const { played } = simulateUntil(league, BALANCE.schedule.seasonEnd, createRng(404));
  applySimulatedGames(league, played, BALANCE.schedule.seasonEnd);
  // 例行賽最後一天打完後，須再推一天（04-12）才進附加賽階段（derivePhase 以日期判定）
  advanceDay(league, createRng(4));

  // 附加賽
  const r0 = runPostseasonStage(league, createRng(4), playoffsRunner);
  assert.equal(r0.executed, true);
  assert.equal(r0.games.length, 6, '附加賽 6 場');
  assert.equal(r0.phase, 'playoffs');

  // 季後賽逐輪：前三輪暫停、最後一輪進頒獎
  const rounds: string[] = [];
  for (let i = 0; i < 4; i++) {
    const r = runPostseasonStage(league, createRng(4), playoffsRunner);
    assert.equal(r.executed, true, `第 ${i + 1} 輪應執行`);
    rounds.push(r.round ?? '');
    if (i < 3) assert.equal(r.pauseReason, 'playoffRound');
    else {
      assert.equal(r.pauseReason, null);
      assert.equal(r.bracketComplete, true);
    }
  }
  assert.deepEqual(rounds, ['firstRound', 'conferenceSemis', 'conferenceFinals', 'finals']);
  assert.ok(league.season.championTeamId);
  assert.equal(r0.phase, 'playoffs');
  assert.equal(league.season.phase, 'awards');
  assert.ok(league.games.some((g) => g.isPlayoff && g.playoffRound === 'finals'));
});

test('賽季年份標籤：seasonIdForYear 依開季年產生；建聯盟與換季後皆正確', () => {
  assert.equal(seasonIdForYear(2026), '2026-27');
  assert.equal(seasonIdForYear(2027), '2027-28');
  assert.equal(seasonIdForYear(2030), '2030-31');
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 5 });
  assert.equal(league.season.id, '2026-27');
  assert.equal(league.currentSeason, 2026);
});

test('runFullSeason 停止推進：中途停止回傳部分摘要、停在當天結束、狀態可存檔、再次呼叫可繼續跑完', () => {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 6 });
  // 停在明星賽之後：前 114 天（10/21–02/11）＋明星賽（currentDate 推到 02/14）＋
  // 15 天（02/15–03/01；02/12–02/14 為明星賽週空檔，無例行賽），
  // 第 130 次檢查（03/02 前）喊停，驗證續跑時明星賽不重打
  let checks = 0;
  const stopped = runFullSeason(league, createRng(6), { shouldStop: () => ++checks >= 130 });
  assert.equal(stopped.stoppedEarly, true);
  assert.equal(league.season.currentDate, '2027-03-01');
  assert.equal(league.currentSeason, 2026, '未換季');
  assert.equal(stopped.champion, null);
  assert.equal(stopped.awards.length, 0);
  assert.ok(stopped.allStar, '停在明星賽後，部分摘要應含明星賽');
  assert.ok(stopped.gamesPlayed > 0 && stopped.gamesPlayed < 1230, `部分摘要場數應介於 0 與 1230 之間，實際 ${stopped.gamesPlayed}`);
  // 狀態一致：已打比賽皆 final、有比分；未打仍為 scheduled
  const finals = league.games.filter((g) => g.status === 'final');
  assert.equal(finals.length, stopped.gamesPlayed + 1, 'final 場數＝例行賽已打場數＋1 場明星賽');
  assert.ok(finals.every((g) => g.homeScore !== null && g.awayScore !== null));
  assert.ok(league.games.some((g) => g.status === 'scheduled'));
  const allStarBefore = league.games.find((g) => g.id === 'AS-2026')!;
  assert.equal(allStarBefore.status, 'final');
  // 可存檔：序列化 round-trip 後日期與場數不變
  const restored = deserializeLeague(serializeLeague(league));
  assert.equal(restored.season.currentDate, '2027-03-01');
  assert.equal(restored.games.filter((g) => g.status === 'final').length, stopped.gamesPlayed + 1);

  // 再次呼叫可繼續：跑完本季並換季（明星賽不重打：歸檔的 AS-2026 比分與停止前一致）
  const resumed = runFullSeason(league, createRng(6));
  assert.equal(resumed.stoppedEarly, false);
  assert.ok(resumed.champion);
  assert.equal(league.currentSeason, 2027);
  assert.equal(league.season.id, '2027-28');
  const archivedAllStar = league.archivedGames.find((g) => g.id === 'AS-2026')!;
  assert.equal(archivedAllStar.homeScore, allStarBefore.homeScore);
  assert.equal(archivedAllStar.awayScore, allStarBefore.awayScore);
  assert.equal(resumed.allStar?.mvpPlayerId, stopped.allStar?.mvpPlayerId);
});

test('runFullSeason 決定性：shouldStop 永不觸發時，與不傳該選項結果完全相同', () => {
  const leagueA = buildLeagueFromRoster(loadRosterPlayers(), { seed: 7 });
  const leagueB = buildLeagueFromRoster(loadRosterPlayers(), { seed: 7 });
  const a = runFullSeason(leagueA, createRng(7), { shouldStop: () => false });
  const b = runFullSeason(leagueB, createRng(7));
  assert.equal(a.stoppedEarly, false);
  assert.equal(summaryKey(a), summaryKey(b), 'shouldStop 永不觸發時摘要應與不傳選項完全相同');
});
