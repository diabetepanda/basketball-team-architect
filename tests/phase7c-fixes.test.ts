/** 階段 7 第二輪修正（7c）測試：trade.ts 保護結算恢復可交易（見
 * tests/draft-protection.test.ts 的 7c 測試）、長期無合約離開聯盟（海外）、
 * bust 永久下修潛力上限、新遊戲重置（newGameReset）、AI 雙向名額補滿、
 * 季後賽系列賽中傷癒歸隊。跑法：node --test tests/phase7c-fixes.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { computeOverall } from '../src/lib/ratings.ts';
import { applyPlayerGrowth } from '../src/lib/growth.ts';
import {
  processRetirements,
  retirementProbability,
  retirementReasonOf,
  __clearRetirementStateForTests,
} from '../src/lib/retirement.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { fillTwoWayRosters, __clearOffseasonStateForTests } from '../src/lib/offseason.ts';
import { createFreeAgencyState, __clearFreeAgencyStateForTests } from '../src/lib/freeAgency.ts';
import { findContract } from '../src/lib/personnelUtil.ts';
import { simulateSeries } from '../src/lib/playoffs.ts';
import { mkLeague, mkPlayer, mkTeam, baseRatings, fillRoster } from './phase4-helpers.ts';
import type { Injury, Player, TrainingFocus } from '../src/types.ts';

// ------------------------------------------------------------------ 一、長期無合約離開聯盟（海外）

function mkFaPlayer(id: string, opts: { age?: number; level?: number; unsignedSeasons?: number; draftRights?: boolean } = {}): Player {
  const p = mkPlayer(id, null, { age: opts.age ?? 24, position: 'SG', pool: 'freeAgent' });
  p.ratings = baseRatings(opts.level ?? 65);
  p.overall = computeOverall(p.position, p.ratings);
  p.potential = p.overall;
  p.unsignedSeasons = opts.unsignedSeasons;
  if (opts.draftRights) p.draftRights = { teamId: 'T1', expiryYear: 2030 };
  return p;
}

test('海外退出機率：連續 1 季無約 OVR<75 者 75%、2 季達 95% 上限、3 季無約且 OVR<72 者強制離開', () => {
  const one = mkFaPlayer('fa-1y', { age: 24, level: 65, unsignedSeasons: 1 });
  assert.ok(one.overall < 75, `測試前提：OVR 應 <75，實為 ${one.overall}`);
  assert.equal(retirementProbability(one), 0.75, '1 季無約應為 75%');
  const two = mkFaPlayer('fa-2y', { age: 24, level: 65, unsignedSeasons: 2 });
  assert.equal(retirementProbability(two), 0.95, '2 季無約應為 95%（機率上限）');
  const forced = mkFaPlayer('fa-3y', { age: 24, level: 60, unsignedSeasons: 3 });
  assert.ok(forced.overall < 72, `測試前提：OVR 應 <72，實為 ${forced.overall}`);
  assert.equal(retirementProbability(forced), 1, '3 季無約且 OVR<72 應強制離開');
  const notForced = mkFaPlayer('fa-3y-74', { age: 24, level: 65, unsignedSeasons: 3 });
  assert.ok(notForced.overall >= 72 && notForced.overall < 75, `測試前提：OVR 應在 72–74，實為 ${notForced.overall}`);
  assert.equal(retirementProbability(notForced), 0.95, '3 季無約但 OVR ≥72 者 95%（機率上限）、不強制');
  const good = mkFaPlayer('fa-1y-78', { age: 24, level: 68, unsignedSeasons: 1 });
  assert.ok(good.overall >= 75, `測試前提：OVR 應 ≥75，實為 ${good.overall}`);
  assert.equal(retirementProbability(good), 0, 'OVR ≥75 的無約球員不受海外退出條款（年輕保護）');
});

test('海外退出不適用簽約權持有者：未簽約是球隊保留決定，不是沒人要', () => {
  const rights = mkFaPlayer('fa-rights', { age: 24, level: 65, unsignedSeasons: 2, draftRights: true });
  assert.ok(retirementProbability(rights) < 0.45, `簽約權持有者不應走海外退出（45%），實為 ${retirementProbability(rights)}`);
  assert.notEqual(retirementReasonOf(rights), '長期無合約，離開聯盟（海外）');
});

test('海外退出原因寫入：長期無約者 retirementReasonOf 為離開聯盟（海外）', () => {
  const p = mkFaPlayer('fa-reason', { age: 24, level: 65, unsignedSeasons: 2 });
  assert.equal(retirementReasonOf(p), '長期無合約，離開聯盟（海外）');
});

test('processRetirements：有合約者未簽約季數歸 0、無約者 +1、3 季無約低能力者強制離開', () => {
  const rostered = mkPlayer('ros-1', 'T1', { age: 25, position: 'SG' });
  rostered.ratings = baseRatings(80);
  rostered.overall = computeOverall(rostered.position, rostered.ratings);
  rostered.potential = rostered.overall;
  rostered.unsignedSeasons = 2; // 之前無約過、今年有約者應歸 0
  const fa1 = mkFaPlayer('fa-count-1', { age: 24, level: 65, unsignedSeasons: 1 });
  const faForced = mkFaPlayer('fa-count-3', { age: 24, level: 60, unsignedSeasons: 2 });
  const rights = mkFaPlayer('fa-count-rights', { age: 24, level: 65, unsignedSeasons: 5, draftRights: true });
  const team = mkTeam('T1', [rostered]);
  const league = mkLeague([team], [rostered, fa1, faForced, rights], { seasonYear: 2026 });
  __clearRetirementStateForTests(league);
  const result = processRetirements(league, createRng(7));
  assert.equal(rostered.unsignedSeasons, 0, '有合約者未簽約季數應歸 0');
  assert.equal(rostered.retired, undefined, '25 歲 OVR 80 有約者不應退休');
  assert.equal(fa1.unsignedSeasons, 2, '無約者未簽約季數應 +1');
  assert.equal(faForced.unsignedSeasons, 3, '強制離開者季數亦應先 +1 再判定');
  assert.equal(faForced.retired, true, '連續 3 季無約且 OVR<72 者應強制離開聯盟');
  assert.ok(result.retired.some((r) => r.playerId === faForced.id && r.reason === '長期無合約，離開聯盟（海外）'), '強制離開者退休名單原因應為海外');
  assert.equal(rights.unsignedSeasons, 5, '簽約權持有者未簽約季數不計、不 +1');
});

// ------------------------------------------------------------------ 二、Bust 永久下修潛力上限

function mkBustPlayer(id: string): Player {
  const p = mkPlayer(id, 'T1', { age: 20, position: 'SG', targetMinutes: 30 });
  p.ratings = baseRatings(65);
  p.overall = computeOverall(p.position, p.ratings);
  p.potential = 90;
  p.draftPick = 3;
  p.trainingFocus = 'balanced' as TrainingFocus;
  p.trainingIntensity = 'normal';
  p.injury = null;
  p.health = 'healthy';
  p.injuryHistoryCount = 0;
  return p;
}

test('bust 當季永久下修隱藏潛力上限、顯示用的 potential 不動', () => {
  const league = mkLeague([mkTeam('T1', [])], [], { seasonYear: 2026 });
  let bustFound = 0;
  for (let seed = 0; seed < 300; seed++) {
    const p = mkBustPlayer(`bust-${seed}`);
    const before = p.potential;
    applyPlayerGrowth(p, league, createRng(5000 + seed));
    const entry = p.growthHistory?.[p.growthHistory.length - 1];
    if (entry?.reason !== 'bust') continue;
    bustFound += 1;
    assert.ok(p.truePotentialCeiling !== undefined, 'bust 後應寫入隱藏潛力上限 truePotentialCeiling');
    assert.ok(p.truePotentialCeiling! <= before - BALANCE.growth.bustCeilingCut, `bust 後上限應 ≤ 潛力 −${BALANCE.growth.bustCeilingCut}（${before - BALANCE.growth.bustCeilingCut}），實為 ${p.truePotentialCeiling}`);
    assert.equal(p.potential, before, '顯示用的 potential 不動（被高估的期望還在）');
    // 下修後再長兩季，Overall 不得超過新上限。
    for (let y = 0; y < 2; y++) {
      p.age += 1;
      applyPlayerGrowth(p, league, createRng(6000 + seed * 10 + y));
    }
    assert.ok(p.overall <= p.truePotentialCeiling!, `bust 後 Overall ${p.overall} 不得超過新上限 ${p.truePotentialCeiling}`);
    if (bustFound >= 3) break;
  }
  assert.ok(bustFound >= 3, `300 個種子內應至少出現 3 次 bust，實為 ${bustFound}`);
});

// ------------------------------------------------------------------ 三、新遊戲重置（newGameReset）

function loadRosterPlayers(): Player[] {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  return (data.players as Player[]).filter((p: Player) => p.teamId);
}

test('newGameReset：舊遊戲打到一半重開新遊戲，7c 新增狀態不殘留', () => {
  const players = loadRosterPlayers();
  const old = buildLeagueFromRoster(structuredClone(players), { seed: 1, userTeamId: 'LAL' });
  // 模擬舊遊戲：賽季推進、7c 欄位被寫入（未簽約季數、bust 下修上限）。
  old.currentSeason = 2027;
  old.season.year = 2027;
  old.season.id = '2027-28';
  old.season.phase = 'regular';
  const victim = old.players.find((p) => p.teamId === 'LAL')!;
  victim.unsignedSeasons = 3;
  victim.truePotentialCeiling = 70;
  // 同一份名單陣列再開新遊戲：不得殘留舊遊戲的任何賽季狀態與 7c 欄位。
  const fresh = buildLeagueFromRoster(players, { seed: 1, userTeamId: 'LAL' });
  assert.equal(fresh.currentSeason, 2026);
  assert.equal(fresh.season.id, '2026-27');
  assert.equal(fresh.season.phase, 'preseason');
  for (const p of fresh.players) {
    assert.equal(p.unsignedSeasons, undefined, `${p.name} 新遊戲不應帶有未簽約季數`);
    assert.equal(p.truePotentialCeiling, undefined, `${p.name} 新遊戲不應帶有 bust 下修上限`);
  }
  assert.equal(old.currentSeason, 2027, '舊聯盟物件本身不被新遊戲改動');
});

// ------------------------------------------------------------------ 四、AI 雙向名額補滿

test('fillTwoWayRosters：每隊以 26 歲以下自由球員填滿 3 個雙向名額、RFA 除外', () => {
  const t1 = mkTeam('T1', [], { wins: 41, losses: 41 });
  const t2 = mkTeam('T2', [], { wins: 41, losses: 41 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1', seasonYear: 2026 });
  fillRoster(league, t1, 14, 70);
  fillRoster(league, t2, 14, 70);
  const youngIds: string[] = [];
  for (const [id, age] of [['tw-20', 20], ['tw-22', 22], ['tw-24', 24], ['tw-25a', 25], ['tw-25b', 25], ['tw-26', 26]] as const) {
    const p = mkPlayer(id, null, { age, overall: 62, pool: 'freeAgent' });
    league.players.push(p);
    youngIds.push(id);
  }
  const oldFa = mkPlayer('tw-old', null, { age: 30, overall: 70, pool: 'freeAgent' });
  league.players.push(oldFa);
  const rfa = mkPlayer('tw-rfa', null, { age: 21, overall: 68, pool: 'freeAgent' });
  league.players.push(rfa);
  createFreeAgencyState(league, {
    rng: createRng(3),
    extraFreeAgents: [{ playerId: 'tw-rfa', prevTeamId: 'T2', isRfa: true, qualifyingOffer: 2_000_000 }],
  });
  const result = fillTwoWayRosters(league, { autoUserTeam: true });
  assert.equal(result.signed.length, 6, `兩隊各應簽滿 3 人，實為 ${result.signed.length}`);
  for (const teamId of ['T1', 'T2']) {
    const team = league.teams.find((t) => t.id === teamId)!;
    assert.equal(team.twoWayIds.length, 3, `${teamId} 雙向名額應滿 3 人`);
    for (const pid of team.twoWayIds) {
      const contract = findContract(league, pid);
      assert.ok(contract && contract.type === 'twoWay', `${pid} 應為雙向合約`);
      const player = league.players.find((p) => p.id === pid)!;
      assert.equal(player.teamId, teamId);
      assert.ok(player.age <= 26, `${pid} 應為 26 歲以下，實為 ${player.age} 歲`);
    }
  }
  assert.ok(!result.signed.some((s) => s.playerId === 'tw-rfa'), 'RFA 不得以雙向合約繞過報價單配對');
  assert.ok(!result.signed.some((s) => s.playerId === 'tw-old'), '30 歲老將不進雙向名單');
  assert.ok(result.signed.some((s) => s.playerId === 'tw-20'), '最年輕者應優先簽下');
  __clearFreeAgencyStateForTests(league);
  __clearOffseasonStateForTests(league);
});

test('fillTwoWayRosters：非自動模式不動玩家球隊的雙向名額', () => {
  const t1 = mkTeam('T1', [], { wins: 41, losses: 41 });
  const t2 = mkTeam('T2', [], { wins: 41, losses: 41 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1', seasonYear: 2026 });
  fillRoster(league, t1, 14, 70);
  fillRoster(league, t2, 14, 70);
  for (const [id, age] of [['tw2-20', 20], ['tw2-22', 22], ['tw2-24', 24]] as const) {
    league.players.push(mkPlayer(id, null, { age, overall: 62, pool: 'freeAgent' }));
  }
  createFreeAgencyState(league, { rng: createRng(4) });
  const result = fillTwoWayRosters(league);
  assert.equal(t1.twoWayIds.length, 0, '玩家球隊雙向名額應留給玩家自己決定');
  assert.equal(t2.twoWayIds.length, 3, 'AI 球隊仍應填滿');
  assert.ok(result.signed.every((s) => s.teamId === 'T2'));
  __clearFreeAgencyStateForTests(league);
  __clearOffseasonStateForTests(league);
});

// ------------------------------------------------------------------ 五、季後賽系列賽中傷癒歸隊

function mkSeriesLeague(): { league: ReturnType<typeof mkLeague>; star: Player } {
  const star = mkPlayer('E01-star', 'E01', { age: 28, position: 'PG', overall: 90, targetMinutes: 32 });
  star.ratings = baseRatings(90);
  star.overall = computeOverall(star.position, star.ratings);
  star.potential = 90;
  const t1 = mkTeam('E01', [star]);
  const t2 = mkTeam('E02', []);
  const league = mkLeague([t1, t2], [star], { seasonYear: 2026, userTeamId: 'E01' });
  fillRoster(league, t1, 10, 78);
  // 填補者不得蓋過球星：先發按 Overall 選，球星 90 分仍為隊內最高。
  fillRoster(league, t2, 10, 70);
  return { league, star };
}

function mkInjury(playerId: string, expectedReturnOn: string): Injury {
  return {
    id: `inj-${playerId}`, playerId,
    description: '腳踝扭傷', severity: 'moderate', startedOn: '2027-04-28',
    expectedReturnOn, gamesMissed: 3, permanentEffect: {},
    bodyPart: '腳踝', injuryName: '腳踝扭傷', recurrenceRate: 0.05, isSeasonEnding: false,
  } as Injury;
}

test('季後賽傷癒歸隊：預計復出日落在第 3 場，球星前 2 場 0 分鐘、第 3 場起以先發分鐘出賽', () => {
  let found: { games: Array<{ playoffGame: number | null; boxScore: Array<{ playerId: string; minutes: number }> }>; seed: number } | null = null;
  for (let seed = 0; seed < 30 && !found; seed++) {
    const { league, star } = mkSeriesLeague();
    star.injury = mkInjury(star.id, '2027-05-05'); // 第 3 場比賽日
    star.health = 'injured';
    const series = simulateSeries(league, 'E01', 'E02', 'firstRound', createRng(seed), { startDate: '2027-05-01' });
    assert.ok(series.games.length >= 4, '系列賽至少打 4 場');
    const g3 = series.games[2]!;
    const mins3 = g3.boxScore.find((b) => b.playerId === star.id)?.minutes ?? 0;
    if (mins3 > 0) found = { games: series.games, seed };
  }
  assert.ok(found, '30 個種子內應出現球星第 3 場歸隊的系列賽（排除第 3 場又受傷的種子）');
  const { games, seed } = found!;
  const minutesOf = (n: number) => games[n - 1]!.boxScore.find((b) => b.playerId === 'E01-star')?.minutes ?? 0;
  assert.equal(minutesOf(1), 0, `種子 ${seed}：第 1 場（復出日前）球星應 0 分鐘`);
  assert.equal(minutesOf(2), 0, `種子 ${seed}：第 2 場（復出日前）球星應 0 分鐘`);
  assert.ok(minutesOf(3) >= 24, `種子 ${seed}：第 3 場（復出日當天）球星應以先發分鐘出賽（≥24 分鐘、非帶傷上陣 20 分鐘上限），實為 ${minutesOf(3)} 分鐘`);
});

test('季後賽傷癒歸隊：復出日落在系列賽之後者整輪都不上場', () => {
  const { league, star } = mkSeriesLeague();
  star.injury = mkInjury(star.id, '2027-06-01'); // 系列賽打完後才復出
  star.health = 'injured';
  const series = simulateSeries(league, 'E01', 'E02', 'firstRound', createRng(11), { startDate: '2027-05-01' });
  for (const g of series.games) {
    const mins = g.boxScore.find((b) => b.playerId === star.id)?.minutes ?? 0;
    assert.equal(mins, 0, `第 ${g.playoffGame} 場球星未到復出日，應 0 分鐘`);
  }
});
