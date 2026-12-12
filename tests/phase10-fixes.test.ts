/**
 * 階段 10 邏輯層測試（第一棒）：9B 三 bug、職員係數、反作弊、存檔系統。
 * 跑法：node --test tests/phase10-fixes.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import {
  guidedSubmitFreeAgentOffer, guidedUserOfferStatus,
  guidedWithdrawFreeAgentOffer, guidedFreeAgencyView,
  guidedResolveDraftTradeOffer, expireStaleDraftTradeOffers,
} from '../src/lib/guided.ts';
import {
  createFreeAgencyState, advanceFreeAgencyDay, submitOffer,
} from '../src/lib/freeAgency.ts';
import { refreshDecisionEvents } from '../src/lib/events.ts';
import { tradeableDraftPicks, validateTrade } from '../src/lib/trade.ts';
import { evaluateOffer, fatigueFor } from '../src/lib/tradeAi.ts';
import { validateOffer } from '../src/lib/salary.ts';
import {
  serializeLeague, deserializeLeague, CURRENT_SAVE_VERSION, saveChecksum,
} from '../src/lib/rollover.ts';
import {
  saveLeagueAtomic, loadLeagueAtomic, createMemorySaveStore,
  type SaveSlotStore,
} from '../src/lib/saveSystem.ts';
import { nextGuidedRng } from '../src/lib/guidedState.ts';
import { staffBonusBreakdown } from '../src/lib/staff.ts';
import { createRng } from '../src/lib/rng.ts';
import { mkLeague, mkPlayer, mkTeam, mkContract } from './phase4-helpers.ts';
import { buildTwoTeamLeague, TRADE_AI_DATE } from './tradeAi-helpers.ts';
import type { League, Player, Position, Staff } from '../src/types.ts';

const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function guidedLeague(
  step: string,
  teamSizes: Record<string, number>,
  salary = 8_000_000,
): League {
  const teams = Object.keys(teamSizes).map((id) => mkTeam(id, []));
  const league = mkLeague(teams, [], {
    userTeamId: 'T1', seasonYear: 2027, currentDate: '2027-07-01', phase: 'freeAgency',
  });
  for (const team of teams) {
    const players: Player[] = [];
    for (let i = 0; i < teamSizes[team.id]!; i++) {
      const p = mkPlayer(`${team.id}-p${i}`, team.id, {
        overall: 72, age: 27, position: POSITIONS[i % 5],
      });
      league.players.push(p);
      players.push(p);
      mkContract(league, p, team.id, [salary, salary], { yearsRemaining: 2 });
    }
    team.rosterIds = players.map((p) => p.id);
  }
  league.guidedOffseason = {
    version: 1, seasonYear: 2027, completedSeason: 2026, currentStep: step,
    completedSteps: [], stepSummaries: {}, pendingRequirements: [], notifications: [],
    history: [],
    timing: { startedAt: '2027-06-25', updatedAt: '2027-06-25', stepStartedAt: '2027-06-25' },
    rngCounter: 0, settled: {}, negotiationSessions: {},
    offseasonState: null, freeAgencyState: null, negotiationState: null,
    freeAgency: {
      startDate: '2027-07-01', moratoriumEndDate: '2027-07-05',
      signingOpensDate: '2027-07-06', dayIndex: 0, closed: false,
      signedCount: 0, userTargetPlayerIds: [],
    },
    draft: {
      aiDraftDayTrades: 0, tradeOffers: [], signedRound1: 0, signedRound2: 0,
      rightsHeld: 0, undraftedToMarket: 0, userPicks: [],
    },
  } as never;
  return league;
}

function addRfa(league: League, id = 'rfa-1', overall = 80): Player {
  const p = mkPlayer(id, null, { overall, age: 24, pool: 'freeAgent' });
  league.players.push(p);
  return p;
}

// ------------------------------------------------------------------ bug 1 RFA

test('階段10 bug1：玩家對 RFA 出價 $12M×3 有明確狀態（金額／年限／配對期限），推進後原球隊配對或放走', () => {
  // T1 薪資 14×8M=112M（帽下有空間）；RFA 原球隊 T2。
  const league = guidedLeague('freeAgency', { T1: 14, T2: 14 });
  addRfa(league);
  const fa = createFreeAgencyState(league, {
    rng: createRng(5),
    extraFreeAgents: [{
      playerId: 'rfa-1', prevTeamId: 'T2', prevSalary: 6_000_000,
      isRfa: true, qualifyingOffer: 7_500_000,
    }],
  });
  assert.ok(fa.rfa['rfa-1'], 'RFA 應登記');
  const r = guidedSubmitFreeAgentOffer(league, {
    playerId: 'rfa-1', years: 3, avgAnnual: 12_000_000,
  });
  assert.equal(r.ok, true, r.violations.join(';'));
  assert.equal(r.isOfferSheet, true);
  assert.ok(r.status, '成功須附狀態');
  assert.equal(r.status!.registered, true);
  assert.equal(r.status!.statusCode, 'offerSheetPendingMatch');
  assert.equal(r.status!.years, 3);
  assert.ok(Math.abs((r.status!.avgAnnual ?? 0) - 12_000_000) < 100_000);
  assert.equal(r.status!.originalTeamId, 'T2');
  // moratorium 期間登記：配對期限自開簽日（7/6）起算 2 天＝7/8（dayIndex 7）。
  assert.equal(r.status!.matchDeadlineDay, BALANCE.guided.faMoratoriumDays + 2);
  assert.equal(r.status!.matchDeadlineDate, '2027-07-08');
  assert.match(r.status!.statusText, /待原球隊 T2 決定配對/);
  // 市場視圖：報價數與玩家出價狀態可查（舊 bug：推進一天報價數仍 0）。
  const view = guidedFreeAgencyView(league);
  const listed = view.topFreeAgents.find((x) => x.playerId === 'rfa-1');
  assert.ok(listed, 'RFA 應在市場清單');
  assert.ok(listed!.offerCount >= 1, `報價數應 ≥1，實際 ${listed!.offerCount}`);
  assert.equal(listed!.userHasOffer, true);
  assert.equal(listed!.userOfferStatusCode, 'offerSheetPendingMatch');
  assert.equal(view.userOffers.length, 1);
  // 推進到開簽日後：AI 原球隊決定配對或放走，狀態隨之更新。
  league.season.currentDate = '2027-07-06';
  for (let i = 0; i < 6; i++) {
    advanceFreeAgencyDay(fa, league, createRng(100 + i), { signingAllowed: true });
    if (fa.players['rfa-1']!.decided) break;
  }
  const after = guidedUserOfferStatus(league, 'rfa-1');
  assert.ok(
    ['signedUser', 'signedElsewhere', 'matched', 'declined'].includes(after.statusCode),
    `推進後應有配對／放走結果，實際 ${after.statusCode}：${after.statusText}`,
  );
  const player = league.players.find((p) => p.id === 'rfa-1')!;
  assert.ok(player.teamId === 'T1' || player.teamId === 'T2',
    `球員應簽 T1（放走）或留 T2（配對），實際 ${player.teamId}`);
});

test('階段10 bug1：超帽球隊未指定例外出價自動改用中產，不再無聲失敗；全部不合法時回傳原因', () => {
  // T1 14 人 × 14M = 196M：超帽（2027 帽約 176.5M）、稅線下（約 214M）。
  const league = guidedLeague('freeAgency', { T1: 14, T2: 14 }, 14_000_000);
  addRfa(league, 'rfa-2', 78);
  createFreeAgencyState(league, {
    rng: createRng(6),
    extraFreeAgents: [{
      playerId: 'rfa-2', prevTeamId: 'T2', prevSalary: 6_000_000,
      isRfa: true, qualifyingOffer: 7_500_000,
    }],
  });
  const r = guidedSubmitFreeAgentOffer(league, {
    playerId: 'rfa-2', years: 3, avgAnnual: 12_000_000,
  });
  assert.equal(r.ok, true, r.violations.join(';'));
  assert.equal(r.status!.exception, 'fullMLE', 'capSpace 不足應自動改全額中產');
  assert.equal(r.status!.registered, true);
  // 不合法出價（年限 5 年非 Bird）：失敗回傳原因且狀態未登記。
  const league2 = guidedLeague('freeAgency', { T1: 14, T2: 14 });
  const faPlayer = mkPlayer('fa-1', null, { overall: 76, age: 28, pool: 'freeAgent' });
  league2.players.push(faPlayer);
  createFreeAgencyState(league2, { rng: createRng(7) });
  const bad = guidedSubmitFreeAgentOffer(league2, {
    playerId: 'fa-1', years: 5, avgAnnual: 10_000_000,
  });
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.length > 0, '失敗須回傳原因');
  assert.equal(bad.status!.registered, false);
});

// ------------------------------------------------------------------ bug 2 選秀權

test('階段10 bug2：已用順位不出現在提案資產與可交易清單，舊提案自動過期', () => {
  const league = guidedLeague('draft', { T1: 14, BKN: 14 });
  league.currentSeason = 2027;
  league.season.currentDate = '2027-06-25';
  const mkPick = (id: string, teamId: string, season: number, round: 1 | 2) => ({
    id, season, round, originalTeamId: teamId, currentTeamId: teamId,
    status: 'held' as const, tradeable: true, protection: null, kind: 'default' as const,
  });
  league.draftPicks = [
    mkPick('pick-bkn-2027-2', 'BKN', 2027, 2),
    mkPick('pick-t1-2027-2', 'T1', 2027, 2),
    mkPick('pick-bkn-2028-2', 'BKN', 2028, 2),
  ] as never;
  league.picks = league.draftPicks as never;
  // 第 36 順位 BKN 已選人（nextPickIndex 已越過），舊存檔 tradeable 仍 true。
  league.draftState = {
    year: 2027, date: '2027-06-25', status: 'inProgress', aiDraftDayTrades: 0,
    slots: [
      { pick: 36, round: 2, originalTeamId: 'BKN', holderTeamId: 'BKN', pickId: 'pick-bkn-2027-2', forfeited: false },
      { pick: 40, round: 2, originalTeamId: 'T1', holderTeamId: 'T1', pickId: 'pick-t1-2027-2', forfeited: false },
    ],
    nextPickIndex: 1,
    results: [{
      pick: 36, round: 2, teamId: 'BKN', prospectId: 'pr-36', name: 'Picked',
      nameZh: null, position: 'SG', estimatedOverall: 70, overallRange: [65, 75],
      estimatedPotential: 75, potentialRange: [70, 80], source: 'generated', dataSource: 'estimated',
    }],
  } as never;
  const g = league.guidedOffseason as unknown as {
    draft: { tradeOffers: unknown[] };
  };
  g.draft.tradeOffers = [{
    id: 'offer-stale', fromTeamId: 'BKN', status: 'pending',
    explanation: 'BKN 提議以第 36 順位交換你的第 40 順位',
    proposal: {
      fromTeamId: 'BKN', toTeamId: 'T1', fromPlayers: [], toPlayers: [],
      fromPicks: ['pick-bkn-2027-2'], toPicks: ['pick-t1-2027-2'],
    },
  }];
  // 可交易清單不含已用順位（含舊存檔 tradeable=true 的情形）。
  const tradeable = tradeableDraftPicks(league, 'BKN').map((p) => p.id);
  assert.ok(!tradeable.includes('pick-bkn-2027-2'), `已用順位不得可交易：${tradeable}`);
  assert.ok(tradeable.includes('pick-bkn-2028-2'));
  // 提案過期清理＋接受被擋並說明。
  assert.equal(expireStaleDraftTradeOffers(league), 1);
  const offer = (g.draft.tradeOffers[0] as { status: string });
  assert.equal(offer.status, 'expired');
  const accept = guidedResolveDraftTradeOffer(league, 'offer-stale', true);
  assert.equal(accept.ok, false);
  assert.match(accept.violations.join(''), /過期/);
  // validateTrade 亦擋已用順位（status 改 used 後）。
  (league.draftPicks![0] as { status: string }).status = 'used';
  const v = validateTrade(league, {
    fromTeamId: 'BKN', toTeamId: 'T1', fromPlayers: [], toPlayers: [],
    fromPicks: ['pick-bkn-2027-2'], toPicks: ['pick-t1-2027-2'],
  }, '2027-06-25');
  assert.equal(v.ok, false);
});

// ------------------------------------------------------------------ bug 3 上場時間

test('階段10 bug3：要求上場時間事件顯示正確數字，未排進輪替顯示 0 分鐘並註明，舊事件回填', () => {
  const league = guidedLeague('done', { T1: 14, T2: 14 });
  league.season.phase = 'regular';
  league.currentSeason = 2026;
  const star = league.players.find((p) => p.id === 'T1-p0')!;
  star.overall = 86;
  star.targetMinutes = 32;
  const t1 = league.teams[0]!;
  // 手動輪替：star 未排進輪替（不在 targetMinutes 內）。
  const others = t1.rosterIds.filter((id) => id !== star.id);
  t1.rotation = {
    starters: others.slice(0, 5),
    benchOrder: others.slice(5, 10),
    targetMinutes: Object.fromEntries(others.slice(0, 10).map((id) => [id, 24])),
    auto: false,
  };
  refreshDecisionEvents(league, '2026-11-01');
  const created = refreshDecisionEvents(league, '2026-12-01');
  const ev = created.find((e) => e.kind === 'minutesDemand');
  assert.ok(ev, '應產生上場時間事件');
  assert.equal(ev!.targetMinutes, 32);
  assert.equal(ev!.actualMinutes, 0);
  assert.match(ev!.detail, /實際輪替約 0 分鐘（未排進輪替）/);
  assert.ok(!ev!.detail.includes('?'), '不得出現 ? 分鐘');
  // 舊存檔 pending 事件缺 actualMinutes：刷新時回填。
  const legacy = league.decisionEvents!.find((e) => e.kind === 'minutesDemand')!;
  delete legacy.actualMinutes;
  delete legacy.targetMinutes;
  legacy.detail = '預期約 32 分鐘，實際輪替約 ? 分鐘';
  refreshDecisionEvents(league, '2026-12-02');
  assert.equal(legacy.actualMinutes, 0);
  assert.equal(legacy.targetMinutes, 32);
  assert.ok(!legacy.detail.includes('?'));
});

// ------------------------------------------------------------------ 職員係數

function mkStaff(role: Staff['role'], grade: Staff['potential'], teamId = 'T1'): Staff {
  return {
    id: `staff-${role}-${grade}`, teamId, name: role, role, age: 50,
    salary: 1_000_000, contractYearsRemaining: 3, hiredOn: '2026-10-01',
    skills: {}, potential: grade,
  } as unknown as Staff;
}

test('階段10 職員：總教練執行下調、助理執行新增，六職 F→A+ 執行差合計受總上限約束', () => {
  const league = guidedLeague('done', { T1: 14 });
  league.season.currentDate = '2027-01-15';
  for (const role of ['headCoach', 'assistantCoach', 'generalManager', 'trainer'] as const) {
    league.staff!.push(mkStaff(role, 'A+'));
  }
  const aplus = staffBonusBreakdown(league, 'T1');
  assert.ok(Math.abs(aplus.coachExecutionFgDelta - 0.0078) < 1e-9);
  assert.ok(Math.abs(aplus.assistantExecutionFgDelta - 0.006) < 1e-9);
  assert.ok(aplus.coachExecutionFgDelta <= aplus.assistantExecutionFgDelta * 2,
    '總教練執行不應遠超助理');
  const leagueF = guidedLeague('done', { T1: 14 });
  leagueF.season.currentDate = '2027-01-15';
  for (const role of ['headCoach', 'assistantCoach'] as const) {
    leagueF.staff!.push(mkStaff(role, 'F'));
  }
  const f = staffBonusBreakdown(leagueF, 'T1');
  const coachGap = aplus.coachExecutionFgDelta - f.coachExecutionFgDelta;
  const asstGap = aplus.assistantExecutionFgDelta - f.assistantExecutionFgDelta;
  assert.ok(Math.abs(coachGap - 0.013) < 1e-9, `總教練 F→A+ 差 1.30pp，實際 ${coachGap}`);
  assert.ok(Math.abs(asstGap - 0.01) < 1e-9, `助理 F→A+ 差 1.00pp，實際 ${asstGap}`);
  assert.ok(coachGap <= asstGap * 1.5,
    '總教練執行差不應遠超助理（影響分散）；合計仍受 totalFgDeltaMax 夾制');
  // 士氣／化學／戰術上限維持階段 8 範圍。
  assert.equal(BALANCE.chemistry.simEffectCap, 0.007);
  assert.equal(BALANCE.tactics.totalFgDeltaMax, 0.02);
  assert.equal(BALANCE.tactics.fitPenaltyMax, 0.01);
});

// ------------------------------------------------------------------ 反作弊：交易

test('階段10 反作弊：多個爛約換球星被拒、反覆試探疲勞擋下、剛簽約不可交易', () => {
  const { league } = buildTwoTeamLeague();
  const steal = evaluateOffer(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p2', 'T1-p3', 'T1-p4'], toPlayers: ['T2-p0'],
    fromPicks: [], toPicks: [],
  }, TRADE_AI_DATE);
  assert.equal(steal.decision, 'reject', '三個角色球員換明星應拒絕');
  // 反覆試探：同一提案連提，門檻上升且最終暫停。
  const probe = {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p2'], toPlayers: ['T2-p4', 'T2-p5'],
    fromPicks: [], toPicks: [],
  };
  let lastThreshold = 0;
  for (let i = 0; i < 6; i++) {
    const ev = evaluateOffer(league, probe, TRADE_AI_DATE);
    assert.notEqual(ev.decision, 'accept');
    lastThreshold = ev.thresholdPct;
  }
  // 階段 10 第二棒：期望薪資中段上調後 probe 盈餘差距拉大，由還價
  // 改為直接拒絕，連續拒絕達 5 次即疲勞暫停（門檻停在 27% 但一律
  // 拒絕，防護不弱於門檻 30%）；斷言改為門檻 ≥27% 且已暫停。
  assert.ok(lastThreshold >= 0.27 - 1e-9, `試探後門檻應 ≥27%，實際 ${lastThreshold}`);
  assert.ok(fatigueFor(league, 'T1', 'T2', TRADE_AI_DATE).blocked,
    '反覆試探後應進入疲勞暫停（一律拒絕）');
  assert.ok(fatigueFor(league, 'T1', 'T2', TRADE_AI_DATE).effectiveProposals >= 5);
  // 剛簽約限制期。
  const { league: league2 } = buildTwoTeamLeague();
  const c = league2.contracts!.find((x) => x.playerId === 'T1-p6')!;
  c.signedDate = '2027-06-01';
  const v = validateTrade(league2, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p6'], toPlayers: ['T2-p6'], fromPicks: [], toPicks: [],
  }, TRADE_AI_DATE);
  assert.equal(v.ok, false);
  assert.ok(v.violations.some((x) => x.includes('剛簽約')));
});

test('階段10 反作弊：AI 名單不合規時不能佔便宜（交易後仍超編擋下、偷核心仍拒絕）', () => {
  const { league, t2 } = buildTwoTeamLeague({ phase: 'regular', date: '2027-01-15' });
  // AI 隊名單超編 17 人（不合規狀態）。
  for (let i = 0; i < 2; i++) {
    const extra = mkPlayer(`T2-extra-${i}`, 'T2', { overall: 70, position: 'SF' });
    league.players.push(extra);
    t2.rosterIds.push(extra.id);
    mkContract(league, extra, 'T2', [2_000_000], { yearsRemaining: 2 });
  }
  assert.equal(t2.rosterIds.length, 17);
  // 1 換 1 後 AI 仍 17 人超編：規則擋下。
  const v = validateTrade(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p6'], toPlayers: ['T2-p6'], fromPicks: [], toPicks: [],
  }, '2027-01-15');
  assert.equal(v.ok, false);
  assert.ok(v.violations.some((x) => x.includes('名單')));
  // 即使交易能幫 AI 回到合規（1 換 3），偷核心仍被價值／核心保護拒絕。
  const steal = evaluateOffer(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p2', 'T1-p3', 'T1-p4'], toPlayers: ['T2-p0'],
    fromPicks: [], toPicks: [],
  }, '2027-01-15');
  assert.equal(steal.decision, 'reject');
});

// ------------------------------------------------------------------ 反作弊：自由市場

test('階段10 反作弊：例外使用順序——用過薪資空間後不得再用中產，額度與重複使用檢查', () => {
  const league = guidedLeague('freeAgency', { T1: 14, T2: 14 }, 14_000_000);
  const t1 = league.teams[0]!;
  const players = league.players.filter((p) => p.teamId === 'T1');
  const offer = (exception: 'fullMLE' | 'room' | 'taxpayerMLE', firstYear: number) => ({
    playerId: 'fa-x', teamId: 'T1', years: 2,
    annualSalaries: [firstYear, firstYear], exception,
  });
  // 未用空間時全額中產合法（超帽、稅線下、額度內）。
  const okMle = validateOffer(
    { team: t1, players, seasonYear: 2027, phase: 'offseason' },
    offer('fullMLE', 12_000_000),
  );
  assert.equal(okMle.ok, true, okMle.violations.join(';'));
  // 用過薪資空間後：全額／縮水中產皆擋，原因明示順序。
  t1.exceptionsUsed = { capSpace: true };
  for (const kind of ['fullMLE', 'taxpayerMLE'] as const) {
    const v = validateOffer(
      { team: t1, players, seasonYear: 2027, phase: 'offseason' },
      offer(kind, 5_000_000),
    );
    assert.equal(v.ok, false, `${kind} 應被順序檢查擋下`);
    assert.ok(v.violations.some((x) => x.includes('例外使用順序')), v.violations.join(';'));
  }
  // 額度檢查：全額中產首年超過額度擋下；重複使用擋下。
  t1.exceptionsUsed = {};
  const overAmount = validateOffer(
    { team: t1, players, seasonYear: 2027, phase: 'offseason' },
    offer('fullMLE', 30_000_000),
  );
  assert.equal(overAmount.ok, false);
  t1.exceptionsUsed = { fullMLE: true };
  const reuse = validateOffer(
    { team: t1, players, seasonYear: 2027, phase: 'offseason' },
    offer('fullMLE', 10_000_000),
  );
  assert.equal(reuse.ok, false);
  // 空間中產與全額中產互斥。
  const roomAfterMle = validateOffer(
    { team: t1, players, seasonYear: 2027, phase: 'offseason' },
    offer('room', 8_000_000),
  );
  assert.equal(roomAfterMle.ok, false);
  assert.ok(roomAfterMle.violations.some((x) => x.includes('例外使用順序')));
});

test('階段10 反作弊：撤回再出價有冷卻，好感不累積（同價重出價狀態一致）', () => {
  const league = guidedLeague('freeAgency', { T1: 14, T2: 14 });
  const faPlayer = mkPlayer('fa-9', null, { overall: 76, age: 28, pool: 'freeAgent' });
  league.players.push(faPlayer);
  const fa = createFreeAgencyState(league, { rng: createRng(9) });
  const first = guidedSubmitFreeAgentOffer(league, {
    playerId: 'fa-9', years: 2, avgAnnual: 8_000_000,
  });
  assert.equal(first.ok, true, first.violations.join(';'));
  const withdrawn = guidedWithdrawFreeAgentOffer(league, 'fa-9');
  assert.equal(withdrawn.ok, true);
  assert.equal(withdrawn.status!.statusCode, 'withdrawnCooldown');
  // 冷卻內提高出價亦擋下（不能撤回再提高刷好感）。
  const retry = guidedSubmitFreeAgentOffer(league, {
    playerId: 'fa-9', years: 2, avgAnnual: 10_000_000,
  });
  assert.equal(retry.ok, false);
  assert.match(retry.violations.join(''), /冷卻/);
  // 冷卻過後可再出價，且不因先前出價累積任何好感欄位。
  fa.dayIndex += BALANCE.guided.faWithdrawCooldownDays;
  const again = guidedSubmitFreeAgentOffer(league, {
    playerId: 'fa-9', years: 2, avgAnnual: 8_000_000,
  });
  assert.equal(again.ok, true, again.violations.join(';'));
  assert.equal(again.status!.avgAnnual, first.status!.avgAnnual);
  assert.equal((fa.offers['fa-9'] ?? []).filter((o) => o.teamId === 'T1').length, 1,
    '同一隊同時只有一張報價，好感不累積');
});

test('階段10 反作弊：RFA 報價單不得繞過 cap hold', () => {
  // T1 14×11M=154M，2027 帽約 176.5M，空間約 22.5M；
  // 自家未簽 RFA 的 cap hold 佔掉大部分空間後，12M 報價單應擋下。
  const league = guidedLeague('freeAgency', { T1: 14, T2: 14 }, 11_000_000);
  addRfa(league, 'rfa-own', 82).yearsInTeam = 3; // full Bird → cap hold 150%×20M
  addRfa(league, 'rfa-other', 80);
  const fa = createFreeAgencyState(league, {
    rng: createRng(11),
    extraFreeAgents: [
      {
        playerId: 'rfa-own', prevTeamId: 'T1', prevSalary: 20_000_000,
        isRfa: true, qualifyingOffer: 25_000_000,
      },
      {
        playerId: 'rfa-other', prevTeamId: 'T2', prevSalary: 6_000_000,
        isRfa: true, qualifyingOffer: 7_500_000,
      },
    ],
  });
  const r = submitOffer(fa, league, {
    playerId: 'rfa-other', teamId: 'T1', years: 3,
    annualSalaries: [12_000_000, 12_000_000, 12_000_000], exception: 'capSpace',
  });
  assert.equal(r.ok, false, 'cap hold 佔用後空間不足，RFA 報價單應擋下');
  assert.match(r.violations.join(''), /cap hold/);
});

// ------------------------------------------------------------------ 鐵人

test('階段10 鐵人：存讀檔後 RNG 計數器與決策佇列不重抽，下一步結果一致', () => {
  const build = () => {
    const league = guidedLeague('freeAgency', { T1: 14, T2: 14 });
    (league.guidedOffseason as unknown as { rngCounter: number }).rngCounter = 41;
    league.decisionEvents = [{
      id: 'decision:minutesDemand:2027:T1-p0', kind: 'minutesDemand',
      date: '2027-07-01', season: 2027, teamId: 'T1', playerId: 'T1-p0',
      title: '要求上場時間', detail: '預期約 32 分鐘，實際輪替約 0 分鐘（未排進輪替）。',
      status: 'pending', targetMinutes: 32, actualMinutes: 0,
    }] as never;
    return league;
  };
  const original = build();
  const restored = deserializeLeague(serializeLeague(build()));
  assert.equal(
    (restored.guidedOffseason as unknown as { rngCounter: number }).rngCounter, 41,
  );
  assert.deepEqual(restored.decisionEvents, original.decisionEvents);
  // 存讀檔前後下一步 RNG 抽籤完全一致（計數器延續、不重抽）。
  const a = nextGuidedRng(original, 'probe');
  const b = nextGuidedRng(restored, 'probe');
  assert.deepEqual(
    [a.next(), a.next(), a.next()],
    [b.next(), b.next(), b.next()],
  );
  assert.equal(
    (restored.guidedOffseason as unknown as { rngCounter: number }).rngCounter, 42,
  );
});

// ------------------------------------------------------------------ 存檔系統

test('階段10 存檔：saveVersion 寫入、9B 舊格式遷移、未來版本與 checksum 損壞清楚報錯', () => {
  const league = guidedLeague('freeAgency', { T1: 14, T2: 14 });
  const json = serializeLeague(league);
  const parsed = JSON.parse(json) as Record<string, unknown>;
  assert.equal(parsed.saveVersion, CURRENT_SAVE_VERSION);
  assert.equal(typeof parsed.saveChecksum, 'string');
  const restored = deserializeLeague(json);
  assert.equal(restored.saveVersion, CURRENT_SAVE_VERSION);
  assert.equal(restored.teams.length, 2);
  // 9B 舊格式 fixture：無 saveVersion／saveChecksum，遷移後資料完整。
  const legacy = { ...parsed };
  delete legacy.saveVersion;
  delete legacy.saveChecksum;
  const migrated = deserializeLeague(JSON.stringify(legacy));
  assert.equal(migrated.saveVersion, CURRENT_SAVE_VERSION);
  assert.equal(migrated.players.length, league.players.length);
  assert.equal(migrated.userTeamId, 'T1');
  // 未來版本：清楚錯誤，不默默遺失。
  const future = { ...legacy, saveVersion: CURRENT_SAVE_VERSION + 1 };
  assert.throws(
    () => deserializeLeague(JSON.stringify(future)),
    /比目前支援的.*新/,
  );
  // 版本形狀錯誤。
  assert.throws(
    () => deserializeLeague(JSON.stringify({ ...legacy, saveVersion: 'x' })),
    /saveVersion 形狀錯誤/,
  );
  // checksum 損壞（竄改內容）。
  const tampered = { ...parsed, userTeamId: 'T2' };
  assert.throws(
    () => deserializeLeague(JSON.stringify(tampered)),
    /checksum 不符/,
  );
  assert.equal(saveChecksum('abc'), saveChecksum('abc'));
  assert.notEqual(saveChecksum('abc'), saveChecksum('abd'));
});

test('階段10 存檔：雙槽原子寫入——寫一半損壞回退上一完整存檔', async () => {
  const store = createMemorySaveStore();
  const league1 = guidedLeague('freeAgency', { T1: 14, T2: 14 });
  league1.currentSeason = 2027;
  const first = await saveLeagueAtomic(store, 'dynasty-1', league1);
  assert.equal(first.ok, true);
  const league2 = guidedLeague('freeAgency', { T1: 14, T2: 14 });
  league2.currentSeason = 2028;
  const second = await saveLeagueAtomic(store, 'dynasty-1', league2);
  assert.equal(second.ok, true);
  if (first.ok && second.ok) assert.notEqual(first.slot, second.slot, '雙槽交替');
  const loaded = await loadLeagueAtomic(store, 'dynasty-1');
  assert.equal(loaded.ok, true);
  if (loaded.ok) {
    assert.equal(loaded.league.currentSeason, 2028);
    assert.equal(loaded.recoveredFromBackup, false);
  }
  // 模擬寫一半損壞：有效槽內容截斷 → 回退上一完整存檔（2027）。
  const pointer = JSON.parse(store.data.get('dynasty-1:pointer')!) as { active: string };
  const activeKey = `dynasty-1:slot:${pointer.active}`;
  store.data.set(activeKey, store.data.get(activeKey)!.slice(0, 40));
  const recovered = await loadLeagueAtomic(store, 'dynasty-1');
  assert.equal(recovered.ok, true);
  if (recovered.ok) {
    assert.equal(recovered.league.currentSeason, 2027);
    assert.equal(recovered.recoveredFromBackup, true);
  }
  // 無存檔明確錯誤。
  const empty = await loadLeagueAtomic(createMemorySaveStore(), 'nope');
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.error.code, 'noSave');
});

test('階段10 存檔：quota 錯誤回傳明確狀態，舊存檔仍可讀', async () => {
  const inner = createMemorySaveStore();
  const league = guidedLeague('freeAgency', { T1: 14, T2: 14 });
  assert.equal((await saveLeagueAtomic(inner, 'd', league)).ok, true);
  const quotaStore: SaveSlotStore = {
    read: (k) => inner.read(k),
    write: () => {
      const err = new Error('QuotaExceededError: storage full');
      err.name = 'QuotaExceededError';
      throw err;
    },
  };
  const failed = await saveLeagueAtomic(quotaStore, 'd', league);
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.error.code, 'quotaExceeded');
    assert.match(failed.error.message, /空間不足/);
  }
  const loaded = await loadLeagueAtomic(inner, 'd');
  assert.equal(loaded.ok, true, 'quota 失敗後舊存檔仍可讀');
});

test('階段10 存檔：30 季摘要壓縮保留生涯／獎項／選秀／交易紀錄，序列化冪等', () => {
  const league = guidedLeague('done', { T1: 14, T2: 14 });
  league.currentSeason = 2056;
  // 30 季歸檔比賽（每季 10 場摘要樣本）＋生涯數據＋獎項＋選秀＋交易。
  league.archivedGames = [];
  for (let season = 2026; season < 2056; season++) {
    for (let i = 0; i < 10; i++) {
      league.archivedGames.push({
        id: `g-${season}-${i}`, season, date: `${season}-11-01`,
        homeTeamId: 'T1', awayTeamId: 'T2', homeScore: 110, awayScore: 100,
        quarterScores: { home: [30, 30, 25, 25], away: [25, 25, 25, 25] },
      } as never);
    }
  }
  league.seasonHistory = Array.from({ length: 30 }, (_, i) => ({
    season: 2026 + i,
    championTeamId: 'T1',
    teamRecords: [],
    playerSeasons: [{
      playerId: 'T1-p0', teamId: 'T1',
      regular: {
        gp: 82, minutes: 2800, points: 2000, rebounds: 600, assists: 500,
        steals: 100, blocks: 50, turnovers: 200, fouls: 150,
        fgMade: 700, fgAtt: 1400, threeMade: 200, threeAtt: 500,
        ftMade: 400, ftAtt: 500, offReb: 100, defReb: 500, plusMinus: 300,
        ppg: 2000 / 82, rpg: 600 / 82, apg: 500 / 82, spg: 100 / 82,
        bpg: 50 / 82, fgPct: 0.5, threePct: 0.4, ftPct: 0.8,
      },
      playoff: null,
      awards: i === 0 ? ['mvp'] : [],
    }],
    awards: i === 0 ? [{ type: 'mvp', playerId: 'T1-p0' }] : [],
  })) as never;
  league.draftHistory = Array.from({ length: 30 }, (_, i) => ({
    year: 2027 + i,
    lottery: { year: 2027 + i, order: [] },
    results: [{
      pick: 1, round: 1, teamId: 'T1', prospectId: `pr-${i}`, name: `Pick ${i}`,
      nameZh: null, position: 'PG', estimatedOverall: 75,
      overallRange: [70, 80], estimatedPotential: 85, potentialRange: [80, 90],
      source: 'generated', dataSource: 'estimated',
    }],
    summerLeague: [],
  })) as never;
  league.transactions = Array.from({ length: 30 }, (_, i) => ({
    id: `txn-${i}`, season: 2026 + i, date: `${2026 + i}-02-01`, type: 'trade',
    teamIds: ['T1', 'T2'], playerIds: [], description: `trade ${i}`,
  })) as never;
  league.history = Array.from({ length: 30 }, (_, i) => ({
    id: `hist-${i}`, season: 2026 + i, date: `${2026 + i}-06-01`,
    kind: 'championship', title: `冠軍 ${2026 + i}`, detail: '', teamId: 'T1', playerId: null,
  })) as never;
  const json = serializeLeague(league);
  const restored = deserializeLeague(json);
  assert.equal(restored.seasonHistory!.length, 30, '生涯數據 30 季保留');
  assert.equal(
    (restored.seasonHistory![0]!.playerSeasons[0]!.regular as { points: number }).points,
    2000,
  );
  assert.deepEqual(restored.seasonHistory![0]!.playerSeasons[0]!.awards, ['mvp']);
  assert.equal(restored.draftHistory!.length, 30, '選秀紀錄保留');
  assert.equal(restored.transactions!.filter((t) => t.type === 'trade').length, 30,
    '交易紀錄永久保留');
  assert.equal(restored.history!.filter((h) => h.kind === 'championship').length, 30,
    '冠軍紀錄永久保留');
  assert.equal(restored.archivedGames!.length, 300, '舊季比賽摘要展開筆數一致');
  // 冪等：正規化後第二輪存讀檔逐字相同（同種子 hash 不變的前提；
  // 第一輪會補齊舊欄位預設值，屬遷移正規化而非資料遺失）。
  const second = serializeLeague(restored);
  assert.equal(serializeLeague(deserializeLeague(second)), second);
  assert.ok(json.length > 0 && second.length > 0);
});
