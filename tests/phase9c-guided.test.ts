/**
 * 階段 9B 測試：引導式王朝／休賽期（guided）邏輯 API。
 * 整合測試以真實名單背景模擬 2026-27 後逐關手動推進（約 40 秒）；
 * 其餘為純函式與小聯盟測試。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createDynastyMeta, updateDynastyMeta, validateDynastyCompatibility,
  createGuidedDynasty, guidedTeamSelectionSummary, guidedStepView,
  advanceGuidedStep, autoGuidedStep, serializeDynasty, deserializeDynasty,
  extractDynastyMeta, cloneLeague, guidedLotteryView, guidedRevealLotteryNext,
  guidedDraftView, guidedFastForwardDraft, guidedMakeDraftPick,
  guidedResolveDraftTradeOffer, guidedOptionsView, guidedResolveTeamOption,
  guidedQualifyingOffersView, guidedResolveExpiring, guidedFreeAgencyView,
  guidedSubmitFreeAgentOffer, guidedWithdrawFreeAgentOffer,
  guidedAdvanceFreeAgencyDay, guidedCloseFreeAgency, guidedResolveRfaMatch,
  guidedSetTrainingCamp, guidedRunPreseason, guidedPreseasonView,
  guidedOpeningCheck, guidedFillUserRosterMinimum, guidedStaffView,
  guidedResolveStaffPoach, startGuidedOffseason,
  negotiationAcceptProbability, effectiveAskingAvg, cfoEstimateErrorPp,
  isEarlyExtensionEligible, startGuidedNegotiation, guidedNegotiationView,
  submitGuidedNegotiationOffer, GUIDED_STEPS,
} from '../src/lib/guided.ts';
import { BALANCE } from '../src/config.ts';
import { findContract } from '../src/lib/personnelUtil.ts';
import {
  createFreeAgencyState, closeFreeAgencyMarket,
} from '../src/lib/freeAgency.ts';
import { createRng } from '../src/lib/rng.ts';
import { validateTrade } from '../src/lib/trade.ts';
import { mkLeague, mkPlayer, mkTeam, mkContract, fillRoster } from './phase4-helpers.ts';
import type { League, Player, Position, Team } from '../src/types.ts';

// ---------------------------------------------------------------- 純函式

test('9B 王朝 metadata：建立／更新（id 與 createdAt 不可變）', () => {
  const meta = createDynastyMeta({
    id: 'd1', name: '測試王朝', userTeamId: 'LAL', seed: 3, currentSeason: 2027,
  });
  assert.equal(meta.id, 'd1');
  assert.equal(meta.ironman, false);
  const updated = updateDynastyMeta(meta, { id: 'hacked', step: 'draft' } as never,
    '2027-06-25T00:00:00.000Z');
  assert.equal(updated.id, 'd1');
  assert.equal(updated.step, 'draft');
  assert.equal(updated.createdAt, meta.createdAt);
  assert.equal(updated.updatedAt, '2027-06-25T00:00:00.000Z');
});

test('9B 相容性驗證：舊存檔可讀、壞存檔給清楚錯誤', () => {
  const legacy = validateDynastyCompatibility({
    id: 'old', name: '舊王朝', userTeamId: 'BOS', currentSeason: 2028, seed: 5,
    teams: [{ id: 'BOS' }], players: [], season: { phase: 'offseason' }, version: 1,
    createdAt: '2026-01-01', updatedAt: '2026-01-02',
  });
  assert.equal(legacy.ok, true);
  assert.equal(legacy.legacy, true);
  assert.equal(legacy.meta?.userTeamId, 'BOS');

  const bad = validateDynastyCompatibility({ teams: 'nope' });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 2);
  assert.equal(validateDynastyCompatibility(null).ok, false);
  assert.equal(validateDynastyCompatibility('x').ok, false);
});

test('9B 談判機率純函式：殺價越深機率越低、條款方向正確', () => {
  const base = { askingAvg: 20_000_000, askingYears: 3, terms: { years: 3 } };
  const p0 = negotiationAcceptProbability({ ...base, offerAvg: 20_000_000 });
  const p5 = negotiationAcceptProbability({ ...base, offerAvg: 19_000_000 });
  const p10 = negotiationAcceptProbability({ ...base, offerAvg: 18_000_000 });
  const p20 = negotiationAcceptProbability({ ...base, offerAvg: 16_000_000 });
  assert.ok(p0 > p5 && p5 > p10 && p10 > p20, `${p0} ${p5} ${p10} ${p20}`);
  assert.equal(p0, BALANCE.guided.negotiation.baseAcceptAtAsk);
  // 球員選項／NTC 降價、球隊選項加價
  assert.ok(effectiveAskingAvg(20_000_000, 3, { years: 3, playerOption: true }) < 20_000_000);
  assert.ok(effectiveAskingAvg(20_000_000, 3, { years: 3, noTradeClause: true }) < 20_000_000);
  assert.ok(effectiveAskingAvg(20_000_000, 3, { years: 3, teamOption: true }) > 20_000_000);
  // 財務長等級越高估計誤差越小
  assert.ok(cfoEstimateErrorPp('A+') < cfoEstimateErrorPp('C'));
  assert.ok(cfoEstimateErrorPp('C') < cfoEstimateErrorPp('F'));
});

test('9B 提前續約資格：rookieScale 且剩 2 年', () => {
  const mk = (type: string, yearsRemaining: number) =>
    ({ type, yearsRemaining }) as never;
  assert.equal(isEarlyExtensionEligible(mk('rookieScale', 2)), true);
  assert.equal(isEarlyExtensionEligible(mk('rookieScale', 1)), false);
  assert.equal(isEarlyExtensionEligible(mk('standard', 2)), false);
  assert.equal(isEarlyExtensionEligible(undefined), false);
});

test('9B 無完整賽季紀錄時 startGuidedOffseason 給清楚錯誤', () => {
  const p = mkPlayer('a1', 'T1');
  const league = mkLeague([mkTeam('T1', [p])], [p], { seasonYear: 2027 });
  assert.throws(() => startGuidedOffseason(league), /找不到.*完整賽季紀錄/);
});

// ---------------------------------------------------------------- 整合

function loadRoster() {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  return {
    players: (data.players as Player[]).filter((p) => p.teamId),
    deadMoney: data.deadMoney,
  };
}

test('9B 整合：背景季→12 關手動／auto 推進→開季，序列化不重抽', async () => {
  const { players, deadMoney } = loadRoster();
  const { league, backgroundSeason, view } = createGuidedDynasty({
    players, deadMoney, userTeamId: 'LAL', seed: 1,
  });
  // 背景季完成、停在第一關、合約已扣一年（currentSeason=2027）
  assert.ok(backgroundSeason.champion);
  assert.equal(league.currentSeason, 2027);
  assert.equal(view.step, 'seasonReview');
  assert.equal(view.progress.total, 12);
  assert.deepEqual([...GUIDED_STEPS], [
    'seasonReview', 'retirement', 'staff', 'lottery', 'draft', 'options',
    'qualifyingOffers', 'freeAgency', 'summerLeague', 'trainingCamp',
    'preseason', 'opening',
  ]);
  const meta = extractDynastyMeta(league);
  assert.equal(meta.userTeamId, 'LAL');
  assert.equal(meta.step, 'seasonReview');
  assert.ok(meta.record && meta.record.wins + meta.record.losses === 82);

  // 選隊摘要：30 隊、核心／薪資／籤／難度齊全且確定性
  const sel1 = guidedTeamSelectionSummary(league);
  const sel2 = guidedTeamSelectionSummary(cloneLeague(league));
  assert.equal(sel1.length, 30);
  assert.deepEqual(sel1, sel2);
  for (const s of sel1) {
    assert.ok(s.core.length >= 1 && s.difficultyLabel.length > 0);
    assert.ok(s.futureFirstRoundPicks >= 0 && s.phaseReason.length > 0);
  }

  // 不可跳關：staff 關未處理挖角／空缺時 advance 被擋（若有待辦）
  assert.equal(advanceGuidedStep(league).ok, true); // review → retirement
  assert.equal(guidedStepView(league).step, 'retirement');
  const retiredCount = league.guidedOffseason?.retirement?.retired.length ?? 0;
  assert.equal(advanceGuidedStep(league).ok, true); // → staff
  assert.equal(league.guidedOffseason?.retirement?.retired.length, retiredCount);

  // 職員關：挖角若存在，序列化後完全一致（不重抽）；手動處理後可前進
  const staffView = guidedStaffView(league);
  const restored1 = deserializeDynasty(serializeDynasty(league));
  assert.deepEqual(
    JSON.parse(JSON.stringify(restored1.guidedOffseason?.staff?.poachOffers)),
    JSON.parse(JSON.stringify(league.guidedOffseason?.staff?.poachOffers)),
  );
  for (const offer of staffView.poachOffers.filter((o) => o.status === 'pending')) {
    const r = guidedResolveStaffPoach(league, offer.id, true);
    if (!r.ok) assert.equal(guidedResolveStaffPoach(league, offer.id, false).ok, true);
  }
  const staffAdvance = advanceGuidedStep(league);
  if (!staffAdvance.ok) {
    // 職員空缺待辦：交給 AI 補齊
    assert.equal(autoGuidedStep(league).ok, true);
  }
  assert.equal(guidedStepView(league).step, 'lottery');

  // 樂透逐一揭曉：未揭曉不洩漏、未完成不可前進
  const lot0 = guidedLotteryView(league);
  assert.ok(lot0);
  assert.equal(lot0!.revealedCount, 0);
  assert.ok(lot0!.entries.every((e) => e.finalPick === null));
  assert.equal(advanceGuidedStep(league).ok, false);
  const reveal = guidedRevealLotteryNext(league);
  assert.equal(reveal.ok, true);
  assert.equal(reveal.revealedCount, 1);
  assert.equal(guidedLotteryView(league)!.entries.filter((e) => e.revealed).length, 1);
  while (!guidedLotteryView(league)!.fullyRevealed) guidedRevealLotteryNext(league);
  assert.equal(advanceGuidedStep(league).ok, true); // → draft

  // 選秀：交易提案若存在先拒絕；快轉到玩家順位並選人（或 auto 完成）
  const draftView0 = guidedDraftView(league);
  for (const offer of draftView0.tradeOffers.filter((o) => o.status === 'pending')) {
    // 階段 9B 修正回合：選秀當晚 AI 提案須符合交易規則（舊版恆被擋為 0 次）
    const check = validateTrade(league, offer.proposal, league.season.currentDate);
    assert.equal(check.ok, true, check.violations.join(';'));
    assert.equal(guidedResolveDraftTradeOffer(league, offer.id, false).ok, true);
  }
  const ff = guidedFastForwardDraft(league);
  assert.equal(ff.ok, true);
  if (ff.stoppedAtUserPick) {
    const dv = guidedDraftView(league);
    assert.equal(dv.isUserPick, true);
    const pick = guidedMakeDraftPick(league, dv.availableProspects[0]!.prospectId);
    assert.equal(pick.ok, true, pick.violations.join(';'));
  }
  assert.equal(autoGuidedStep(league).ok, true); // draft 完成 → options
  assert.equal(guidedStepView(league).step, 'options');
  assert.ok((league.draftHistory ?? []).some((d) => d.year === 2027));

  // 選項關：玩家球隊選項逐項決定
  for (const d of guidedOptionsView(league).pending) {
    assert.equal(guidedResolveTeamOption(league, d.playerId, true).ok, true);
  }
  assert.equal(advanceGuidedStep(league).ok, true); // → qualifyingOffers

  // QO 關：RFA 發資格報價、其餘放棄（auto 亦可；此處手動驗證 API）
  for (const d of guidedQualifyingOffersView(league).pending) {
    const r = guidedResolveExpiring(
      league, d.playerId, d.rfaEligible ? 'qualifyingOffer' : 'renounce');
    assert.equal(r.ok, true, r.violations.join(';'));
  }
  assert.equal(advanceGuidedStep(league).ok, true); // → freeAgency

  // 自由市場 moratorium：7/1 談判期不可關閉、不可配對；出價可撤回
  const fa0 = guidedFreeAgencyView(league);
  assert.equal(fa0.date, '2027-07-01');
  assert.equal(fa0.phase, 'moratorium');
  assert.equal(fa0.signingOpensDate, '2027-07-06');
  assert.equal(guidedCloseFreeAgency(league).ok, false);
  const target = fa0.topFreeAgents.find((f) => !f.isRfa) ?? fa0.topFreeAgents[0]!;
  const offer = guidedSubmitFreeAgentOffer(league, {
    playerId: target.playerId, years: target.askingYears,
    avgAnnual: target.askingSalary, exception: 'capSpace',
  });
  if (offer.ok) {
    assert.equal(guidedWithdrawFreeAgentOffer(league, target.playerId).ok, true);
  }
  // 推進到開簽日：moratorium 期間無人正式簽約
  let guard = 0;
  while (guidedFreeAgencyView(league).phase === 'moratorium' && guard < 10) {
    guard += 1;
    const r = guidedAdvanceFreeAgencyDay(league, { autoUserTeam: true });
    assert.equal(r.ok, true, r.violations.join(';'));
    if (guidedFreeAgencyView(league).phase === 'moratorium') {
      assert.equal(guidedFreeAgencyView(league).signedCount, 0);
    }
  }
  assert.equal(guidedFreeAgencyView(league).phase, 'signing');
  // 序列化中途讀檔：FA dayIndex／出價完全一致
  const restored2 = deserializeDynasty(serializeDynasty(league));
  assert.equal(
    restored2.guidedOffseason?.freeAgency?.dayIndex,
    league.guidedOffseason?.freeAgency?.dayIndex,
  );
  assert.deepEqual(
    restored2.guidedOffseason?.freeAgencyState?.dayIndex,
    league.guidedOffseason?.freeAgencyState?.dayIndex,
  );
  // RFA 配對 API（若有待配對）
  for (const m of guidedFreeAgencyView(league).pendingRfaMatches) {
    guidedResolveRfaMatch(league, m.playerId, true);
  }
  assert.equal(autoGuidedStep(league).ok, true); // FA 完成 → summerLeague
  assert.equal(guidedStepView(league).step, 'summerLeague');
  assert.equal(advanceGuidedStep(league).ok, true); // → trainingCamp

  // 訓練營：auto 設定後可前進；手動錯誤分鐘被擋
  const badCamp = guidedSetTrainingCamp(league, {
    targetMinutes: { nobody: 240 },
  });
  assert.equal(badCamp.ok, false);
  assert.equal(autoGuidedStep(league).ok, true); // → preseason

  // 季前賽：真模擬、每隊 4–5 場、數據隔離（不進例行賽 games）
  const gamesBefore = league.games.length;
  const pre = guidedRunPreseason(league, { userStarMinutesCap: 20 });
  assert.equal(pre.ok, true, pre.violations.join(';'));
  const preView = guidedPreseasonView(league);
  assert.equal(preView.userStarMinutesCap, 20);
  const perTeam = new Map<string, number>();
  for (const g of preView.games) {
    perTeam.set(g.homeTeamId, (perTeam.get(g.homeTeamId) ?? 0) + 1);
    perTeam.set(g.awayTeamId, (perTeam.get(g.awayTeamId) ?? 0) + 1);
  }
  assert.equal(perTeam.size, 30);
  for (const n of perTeam.values()) assert.ok(n >= 4 && n <= 5, `每隊 ${n} 場`);
  assert.equal(league.games.length, gamesBefore);
  // 不可重抽
  assert.equal(guidedRunPreseason(league, {}).ok, false);
  const restored3 = deserializeDynasty(serializeDynasty(league));
  assert.deepEqual(
    JSON.parse(JSON.stringify(restored3.guidedOffseason?.preseason)),
    JSON.parse(JSON.stringify(league.guidedOffseason?.preseason)),
  );
  assert.equal(advanceGuidedStep(league).ok, true); // → opening

  // 開季：檢查／補滿／完成後 phase=preseason、名單 14–15、合約未重複扣年
  const check = guidedOpeningCheck(league);
  assert.ok(check.userRosterCount >= 0);
  guidedFillUserRosterMinimum(league);
  const sample = league.players.find(
    (p) => p.teamId === 'LAL' && findContract(league, p.id));
  const yearsBefore = sample ? findContract(league, sample.id)!.yearsRemaining : 0;
  assert.equal(autoGuidedStep(league).ok, true); // opening → done
  assert.equal(guidedStepView(league).step, 'done');
  assert.equal(league.season.phase, 'preseason');
  assert.equal(league.currentSeason, 2027);
  if (sample) {
    assert.equal(findContract(league, sample.id)!.yearsRemaining, yearsBefore);
  }
  for (const team of league.teams) {
    assert.ok(team.rosterIds.length >= 14 && team.rosterIds.length <= 15,
      `${team.id} 名單 ${team.rosterIds.length}`);
  }
  assert.equal((league.guidedHistory ?? []).length, 1);
});

test('9B 談判 session：殺價表／還價一次／序列化不重抽', () => {
  const { players, deadMoney } = loadRoster();
  const { league } = createGuidedDynasty({
    players, deadMoney, userTeamId: 'LAL', seed: 2,
  });
  // 找自家合約剩 1 年（或 rookieScale 剩 2 年）球員談續約／提前續約
  const candidate = league.players.find((p) => {
    if (p.teamId !== 'LAL') return false;
    const c = findContract(league, p.id);
    return c && (c.yearsRemaining === 1
      || (c.type === 'rookieScale' && c.yearsRemaining === 2));
  });
  assert.ok(candidate, '應有可談續約的自家球員');
  const contract = findContract(league, candidate!.id)!;
  const kind = contract.type === 'rookieScale' && contract.yearsRemaining === 2
    ? 'earlyExtension' : 'extension';
  const started = startGuidedNegotiation(league, { playerId: candidate!.id, kind });
  assert.equal(started.ok, true, started.violations.join(';'));
  const sessionId = started.session!.id;
  // 同球員重開回同一 session
  assert.equal(
    startGuidedNegotiation(league, { playerId: candidate!.id, kind }).session!.id,
    sessionId,
  );
  const view = guidedNegotiationView(league, sessionId);
  assert.ok(view);
  assert.deepEqual(view!.discountTable.map((d) => d.discountPct), [0, 5, 10, 20]);
  assert.ok(view!.discountTable[0]!.estimatedAcceptPct
    > view!.discountTable[3]!.estimatedAcceptPct);
  assert.equal(view!.estimateErrorPp, cfoEstimateErrorPp(view!.cfoGrade));
  // 深殺價出價：結果寫入 session，讀檔後一致（不可重抽）
  const lowOffer = Math.round(view!.askingAvg * 0.7);
  const r1 = submitGuidedNegotiationOffer(league, sessionId, {
    years: view!.askingYears, avgAnnual: lowOffer,
  });
  assert.equal(r1.ok, true, r1.violations.join(';'));
  const restored = deserializeDynasty(serializeDynasty(league));
  assert.deepEqual(
    JSON.parse(JSON.stringify(restored.guidedOffseason?.negotiationSessions[sessionId])),
    JSON.parse(JSON.stringify(league.guidedOffseason?.negotiationSessions[sessionId])),
  );
});

// ---------------------------------------------------------------- 開季關修復
// 小聯盟直接偽造 opening 狀態（市場已關閉），不跑完整王朝。

const OPENING_POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function openingLeague(sizes: Record<string, number>): { league: League; teams: Team[] } {
  const teams = Object.keys(sizes).map((id) => mkTeam(id, []));
  const league = mkLeague(teams, [], {
    userTeamId: 'T1', seasonYear: 2027, currentDate: '2027-10-20',
  });
  for (const team of teams) {
    const players: Player[] = [];
    for (let i = 0; i < sizes[team.id]!; i++) {
      const p = mkPlayer(`${team.id}-p${i}`, team.id, {
        overall: 72, age: 27, position: OPENING_POSITIONS[i % 5],
      });
      league.players.push(p);
      players.push(p);
      mkContract(league, p, team.id, [12_000_000, 12_000_000], { yearsRemaining: 2 });
    }
    team.rosterIds = players.map((p) => p.id);
  }
  league.guidedOffseason = {
    version: 1, seasonYear: 2027, completedSeason: 2026, currentStep: 'opening',
    completedSteps: [], stepSummaries: {}, pendingRequirements: [], notifications: [],
    history: [],
    timing: { startedAt: '2027-06-25', updatedAt: '2027-06-25', stepStartedAt: '2027-06-25' },
    rngCounter: 0, settled: {}, negotiationSessions: {},
    offseasonState: null, freeAgencyState: null, negotiationState: null,
    freeAgency: {
      startDate: '2027-07-01', moratoriumEndDate: '2027-07-05',
      signingOpensDate: '2027-07-06', dayIndex: 30, closed: true,
      signedCount: 0, userTargetPlayerIds: [],
    },
  } as never;
  closeFreeAgencyMarket(createFreeAgencyState(league, { rng: createRng(7) }));
  return { league, teams };
}

test('9B 開季修復 (a)：AI 隊超編不擋玩家，玩家合規可手動完成並結算全聯盟', () => {
  const { league } = openingLeague({ T1: 14, T2: 18, T3: 14, T4: 17 });
  // 全聯盟檢查仍如實列 AI 超編，但擋關事項（userIssues／pending）為空
  const check = guidedOpeningCheck(league);
  assert.equal(check.ok, false);
  assert.ok(check.issues.some((i) => i.startsWith('T2：')));
  assert.deepEqual(check.userIssues, []);
  const view = guidedStepView(league);
  assert.deepEqual(view.pendingRequirements, []);
  assert.equal(view.canAdvance, true);
  // 手動完成：結算 AI 裁員／讓渡後全聯盟 14–15 人，進入 done
  const r = advanceGuidedStep(league);
  assert.equal(r.ok, true, r.missing.join(';'));
  assert.equal(r.step, 'done');
  for (const team of league.teams) {
    assert.ok(team.rosterIds.length >= 14 && team.rosterIds.length <= 15,
      `${team.id} 名單 ${team.rosterIds.length}`);
  }
});

test('9B 開季修復：擋關只列玩家隊缺人／超編，不列 AI 隊問題', () => {
  const short = openingLeague({ T1: 12, T2: 18, T3: 14, T4: 14 }).league;
  const view = guidedStepView(short);
  assert.equal(view.canAdvance, false);
  assert.ok(view.pendingRequirements.some((s) => s.includes('仍缺 2 人')));
  assert.ok(!view.pendingRequirements.some((s) => s.includes('T2')));
  assert.equal(advanceGuidedStep(short).ok, false);
  assert.notEqual(short.guidedOffseason?.settled.opening, true);

  const over = openingLeague({ T1: 16, T2: 14, T3: 14, T4: 14 }).league;
  assert.ok(guidedStepView(over).pendingRequirements
    .some((s) => s.includes('超編 1 人')));
});

test('9B 開季修復 (b)：市場池空時一鍵補滿擴大至無合約池（G League），不簽 draftRights', () => {
  const { league, teams } = openingLeague({ T1: 12, T2: 14 });
  // 市場未簽約者為 0（無 pool='freeAgent' 球員）；聯盟無合約池有 G League 球員，
  // 其中能力最高者有 draftRights，必須跳過。
  const rightsHeld = mkPlayer('gl-rights', null, { overall: 80, age: 22, pool: 'gLeague' });
  rightsHeld.draftRights = { teamId: 'T2', expiryYear: 2030 };
  league.players.push(
    rightsHeld,
    mkPlayer('gl-0', null, { overall: 68, age: 23, pool: 'gLeague', position: 'PG' }),
    mkPlayer('gl-1', null, { overall: 67, age: 24, pool: 'gLeague', position: 'C' }),
    mkPlayer('gl-2', null, { overall: 66, age: 25, pool: 'gLeague' }),
  );
  assert.ok(guidedStepView(league).pendingRequirements
    .some((s) => s.includes('仍缺 2 人')));
  const fill = guidedFillUserRosterMinimum(league);
  assert.equal(fill.ok, true, fill.violations.join(';'));
  assert.deepEqual(fill.signed, ['gl-0', 'gl-1']);
  assert.match(fill.detail, /補進 2 人/);
  assert.equal(teams[0]!.rosterIds.length, 14);
  for (const id of fill.signed) {
    const p = league.players.find((x) => x.id === id)!;
    assert.equal(p.teamId, 'T1');
    assert.equal(p.pool, undefined);
    assert.ok(findContract(league, id), `${id} 應有底薪合約`);
  }
  assert.equal(rightsHeld.teamId, null);
  // 補滿後手動完成開季
  assert.equal(advanceGuidedStep(league).ok, true);
  assert.equal(guidedStepView(league).step, 'done');
});

test('9B 開季修復 (c)：真的無人可簽時 detail 與 violations 一致且 ok:false', () => {
  const { league } = openingLeague({ T1: 12, T2: 14 });
  // 無合約池僅剩不可簽者：draftRights 持有者與已退休者
  const rightsHeld = mkPlayer('gl-rights', null, { overall: 80, age: 22, pool: 'gLeague' });
  rightsHeld.draftRights = { teamId: 'T2', expiryYear: 2030 };
  const retired = mkPlayer('fa-retired', null, { overall: 75, age: 38, pool: 'gLeague' });
  retired.retired = true;
  league.players.push(rightsHeld, retired);
  const fill = guidedFillUserRosterMinimum(league);
  assert.equal(fill.ok, false);
  assert.deepEqual(fill.signed, []);
  assert.match(fill.violations[0]!, /仍缺 2 人/);
  assert.match(fill.detail, /仍缺 2 人/);
  assert.match(fill.detail, /市場未簽約剩餘 0 人/);
  assert.match(fill.detail, /無合約池剩餘 0 人/);
  assert.ok(!fill.detail.includes('無需補人'));
});

test('9B 開季修復 (d)：結算後仍不合規先說明、再按完成重試結算後放行；交給 AI 直接放行', () => {
  // AI 隊 T2 只有 8 人且全聯盟無人可簽：結算也補不滿
  const { league } = openingLeague({ T1: 14, T2: 8, T3: 14, T4: 14 });
  const first = advanceGuidedStep(league);
  assert.equal(first.ok, false);
  assert.ok(first.missing.some((s) => s.includes('結算後仍不合規') && s.includes('T2')));
  assert.ok(first.missing.some((s) => s.includes('再按一次')));
  assert.equal(league.guidedOffseason?.settled.opening, true);
  // 說明後不再卡死：可再次完成（重試結算一次，仍不合規也開季）
  assert.equal(guidedStepView(league).canAdvance, true);
  const second = advanceGuidedStep(league);
  assert.equal(second.ok, true, second.missing.join(';'));
  assert.equal(second.step, 'done');
  assert.equal(league.guidedOffseason?.opening?.settleAttempts, 2);
  assert.ok(second.summary!.lines.some((s) => s.includes('結算後仍不合規：T2')));
  assert.ok((league.guidedOffseason?.opening?.checks ?? [])
    .some((s) => s.startsWith('T2：')));

  // 交給 AI 路徑：同情境一次完成，不卡死
  const auto = openingLeague({ T1: 14, T2: 8, T3: 14, T4: 14 }).league;
  const r = autoGuidedStep(auto);
  assert.equal(r.ok, true, r.missing.join(';'));
  assert.equal(r.step, 'done');
  assert.ok(r.summary!.lines.some((s) => s.includes('結算後仍不合規：T2')));
});
