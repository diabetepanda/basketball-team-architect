/**
 * 階段 9 測試：AI 球隊行為（定位動態化／遲滯／個性／行為差異／名單結構／
 * 核心提前續約／AI 提案頻率與不重抽）＋事件通知（決策佇列／設定暫停／
 * 資訊事件篩選與同步／紀錄簿／儀表板）＋新秀誤差拆解＋存檔遷移與重置。
 * 跑法：node --test tests/phase9-ai-events.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import type { DraftPick, League, Player, Team } from '../src/types.ts';
import { createRng } from '../src/lib/rng.ts';
import {
  adjustRotationForAiPhase, classifyTeamDynamic, freeAgentTargetScore,
  maxOfferVsExpected, missingStructurePositions, offerAskingMult,
  offerYearsFor, rosterStructureViolations, syncTeamPhases,
  taxRenewalMinOverall, tradeFrequencyMult, tradeThresholdBonus,
} from '../src/lib/aiBehavior.ts';
import {
  addInfoEvent, dashboardSummary, listInfoEvents, pausingDecisionEvents,
  pendingDecisionEvents, refreshDecisionEvents, resolveDecisionEvent,
  syncInfoEventsFromLeague,
} from '../src/lib/events.ts';
import { preferenceMultiplier, pickValueBySlot } from '../src/lib/valuation.ts';
import { maybeProposeTradeToPlayer } from '../src/lib/tradeAi.ts';
import { aiExtendCorePlayers, aiFillRosters, aiTeamsMakeOffers } from '../src/lib/offseason.ts';
import { createFreeAgencyState, expectedSalary } from '../src/lib/freeAgency.ts';
import { advanceDay, advanceToNextDecisionEvent } from '../src/lib/seasonFlow.ts';
import { estimateHalfWidth, halfWidthBreakdown } from '../src/lib/scouting.ts';
import { defaultRotation } from '../src/lib/rotation.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';
import { TRADE_AI_DATE, buildComplementaryLeague } from './tradeAi-helpers.ts';

/** 建一隊 10 人（同 Overall／年齡／合約年限），供定位判定用。 */
function teamWithRoster(
  league: League,
  team: Team,
  opts: { overall?: number; age?: number; years?: number } = {},
): Player[] {
  const players: Player[] = [];
  for (let i = 0; i < 10; i++) {
    const p = mkPlayer(`${team.id}-p${i}`, team.id, {
      overall: opts.overall ?? 80, age: opts.age ?? 27, yearsInTeam: 3,
    });
    league.players.push(p);
    team.rosterIds.push(p.id);
    mkContract(league, p, team.id, Array.from({ length: opts.years ?? 3 }, () => 10_000_000), {
      yearsRemaining: opts.years ?? 3,
    });
    players.push(p);
  }
  return players;
}

function futurePicks(teamId: string, count: number): DraftPick[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `pick-${teamId}-${2027 + i}-1`,
    currentTeamId: teamId,
    originalTeamId: teamId,
    season: 2027 + (i % 4),
    round: 1 as const,
    protection: null,
    status: 'held' as const,
  }));
}

// ------------------------------------------------------------------ 定位

test('定位：戰績決定主軸（55 勝爭冠、41 勝競爭、20 勝重建）且原因字串完整', () => {
  for (const [wins, expected] of [[55, 'contender'], [41, 'competitive'], [20, 'rebuilding']] as const) {
    const team = mkTeam('T2', [], { wins, losses: 82 - wins });
    const league = mkLeague([mkTeam('T1', []), team], [], { userTeamId: 'T1' });
    teamWithRoster(league, team);
    const c = classifyTeamDynamic(league, team);
    assert.equal(c.phase, expected, `${wins} 勝應為 ${expected}，分數 ${c.score}`);
    assert.ok(c.reason.includes('勝'), c.reason);
    assert.ok(c.reason.includes('輪替平均'), c.reason);
    assert.ok(c.reason.includes('核心合約'), c.reason);
  }
});

test('定位：年齡／核心合約／選秀權資產皆影響分數與原因', () => {
  const mk = (age: number, years: number, wins = 41) => {
    const team = mkTeam('T2', [], { wins, losses: 82 - wins });
    const league = mkLeague([mkTeam('T1', []), team], [], { userTeamId: 'T1' });
    teamWithRoster(league, team, { age, years });
    return { league, team };
  };
  // 年齡：同戰績下年長隊（窗口在現在）分數高於年輕隊（時間線偏未來）
  const young = mk(23, 3);
  const old = mk(31, 3);
  assert.ok(
    classifyTeamDynamic(old.league, old.team).score
      > classifyTeamDynamic(young.league, young.team).score,
  );
  assert.ok(classifyTeamDynamic(young.league, young.team).reason.includes('時間線偏未來'));
  // 核心合約：即將到期扣分且原因寫明
  const expiring = mk(27, 1);
  const locked = mk(27, 4);
  assert.ok(
    classifyTeamDynamic(expiring.league, expiring.team).score
      < classifyTeamDynamic(locked.league, locked.team).score,
  );
  assert.ok(classifyTeamDynamic(expiring.league, expiring.team).reason.includes('核心合約即將到期'));
  // 選秀權：弱隊多籤往重建、強隊多籤是交易籌碼往爭冠
  const weakFew = mk(27, 3, 30);
  weakFew.league.picks = futurePicks('T2', 1);
  weakFew.league.draftPicks = weakFew.league.picks;
  const weakMany = mk(27, 3, 30);
  weakMany.league.picks = futurePicks('T2', 8);
  weakMany.league.draftPicks = weakMany.league.picks;
  assert.ok(
    classifyTeamDynamic(weakMany.league, weakMany.team).score
      < classifyTeamDynamic(weakFew.league, weakFew.team).score,
  );
  assert.ok(classifyTeamDynamic(weakMany.league, weakMany.team).reason.includes('首輪籤'));
  const strongFew = mk(27, 3, 52);
  strongFew.league.picks = futurePicks('T2', 1);
  strongFew.league.draftPicks = strongFew.league.picks;
  const strongMany = mk(27, 3, 52);
  strongMany.league.picks = futurePicks('T2', 8);
  strongMany.league.draftPicks = strongMany.league.picks;
  assert.ok(
    classifyTeamDynamic(strongMany.league, strongMany.team).score
      > classifyTeamDynamic(strongFew.league, strongFew.team).score,
  );
});

test('定位遲滯：門檻邊緣保留前一定位，戰績大幅變化直接切換', () => {
  const team = mkTeam('T2', [], { wins: 48, losses: 34 });
  const league = mkLeague([mkTeam('T1', []), team], [], { userTeamId: 'T1' });
  teamWithRoster(league, team, { years: 2 });
  const raw = classifyTeamDynamic(league, team, { previousPhase: 'competitive' });
  assert.equal(raw.rawPhase, 'competitive', `分數 ${raw.score} 應在競爭區`);
  const held = classifyTeamDynamic(league, team, { previousPhase: 'contender' });
  assert.equal(held.phase, 'contender', '遲滯應保留爭冠定位');
  assert.equal(held.heldByHysteresis, true);
  assert.ok(held.reason.includes('遲滯'));
  // 戰績崩盤：20 勝直接跨到重建，不被遲滯擋住
  team.wins = 20;
  team.losses = 62;
  const crashed = classifyTeamDynamic(league, team, { previousPhase: 'contender' });
  assert.equal(crashed.phase, 'rebuilding');
  // syncTeamPhases 寫回定位／原因／分數並回報切換
  team.phase = 'contender';
  team.wins = 48;
  team.losses = 34;
  const changes = syncTeamPhases(league);
  assert.equal(team.phase, 'contender', '同步時遲滯保留');
  assert.ok(team.phaseReason && team.phaseReason.length > 0);
  assert.equal(typeof team.phaseScore, 'number');
  assert.ok(Array.isArray(changes));
});

// ------------------------------------------------------------------ 行為差異

test('行為差異：爭冠 vs 重建的估價方向不同（即戰力／年輕人／選秀權）', () => {
  const contender = mkTeam('T2', []);
  contender.phase = 'contender';
  const rebuilding = mkTeam('T3', []);
  rebuilding.phase = 'rebuilding';
  const league = mkLeague([mkTeam('T1', []), contender, rebuilding], [], { userTeamId: 'T1' });
  const veteranStar = mkPlayer('vet', null, { overall: 86, age: 33 });
  const young = mkPlayer('young', null, { overall: 76, age: 22 });
  assert.ok(
    preferenceMultiplier(veteranStar, contender) > preferenceMultiplier(veteranStar, rebuilding),
    '爭冠隊更看重老將即戰力',
  );
  assert.ok(
    preferenceMultiplier(young, rebuilding) > preferenceMultiplier(young, contender),
    '重建隊更看重年輕人',
  );
  assert.ok(
    pickValueBySlot(10, 2028, league, { team: rebuilding })
      > pickValueBySlot(10, 2028, league, { team: contender }),
    '重建隊選秀權估價高於爭冠隊（爭冠願送籤、重建想收籤）',
  );
});

test('行為差異：出價積極度／上限／老將年限／稅線門檻依定位', () => {
  const mk = (phase: Team['phase']) => {
    const t = mkTeam('T2', []);
    t.phase = phase;
    return t;
  };
  assert.ok(offerAskingMult(mk('contender')) >= offerAskingMult(mk('competitive')), '階段10 競爭 1.02→1.04 與爭冠齊平');
  assert.ok(offerAskingMult(mk('competitive')) > offerAskingMult(mk('rebuilding')));
  assert.ok(maxOfferVsExpected(mk('contender')) > maxOfferVsExpected(mk('rebuilding')));
  const veteran = mkPlayer('vet', null, { overall: 78, age: 34 });
  assert.equal(offerYearsFor(mk('rebuilding'), veteran, 4), 1, '重建隊不簽長約老將');
  assert.equal(offerYearsFor(mk('contender'), veteran, 4), 3, '修正回合：爭冠隊老將至多 3 年');
  assert.ok(taxRenewalMinOverall(mk('contender')) < taxRenewalMinOverall(mk('competitive')),
    '爭冠隊願意進稅，續約門檻較低');
});

test('個性：保守門檻只加不減（反作弊不放寬）、激進交易頻率較高', () => {
  const mk = (personality: Team['aiPersonality']) => {
    const t = mkTeam('T2', []);
    t.aiPersonality = personality;
    return t;
  };
  for (const p of ['conservative', 'aggressive', 'youthFirst', 'veteranFirst', 'balanced'] as const) {
    assert.ok(tradeThresholdBonus(mk(p)) >= 0, `${p} 門檻修正不得為負`);
  }
  assert.ok(tradeThresholdBonus(mk('conservative')) > 0);
  assert.equal(tradeThresholdBonus(mk('aggressive')), 0, '激進差異在頻率、不在門檻');
  assert.equal(BALANCE.tradeAi.acceptSurplusPct, 0.12, '玩家面盈餘門檻不變');
  assert.equal(BALANCE.tradeAi.aiTradeAiAcceptSurplusPct, 0.02, 'AI-AI 盈餘門檻不變');
  assert.ok(
    tradeFrequencyMult(mk('aggressive'), mk('aggressive'))
      > tradeFrequencyMult(mk('conservative'), mk('conservative')),
  );
});

test('位置缺口加權：缺中鋒的球隊對中鋒目標排序分數較高', () => {
  const lacking = mkTeam('T2', []);
  const stocked = mkTeam('T3', []);
  const league = mkLeague([mkTeam('T1', []), lacking, stocked], [], { userTeamId: 'T1' });
  fillRoster(league, lacking, 10, 78); // 全 SG
  fillRoster(league, stocked, 10, 78);
  const center = mkPlayer('stocked-c', 'T3', { overall: 84, age: 27, position: 'C' });
  league.players.push(center);
  stocked.rosterIds.push(center.id);
  mkContract(league, center, 'T3', [10_000_000], { yearsRemaining: 3 });
  const target = mkPlayer('fa-c', null, { overall: 76, age: 27, position: 'C' });
  assert.ok(
    freeAgentTargetScore(league, lacking, target) > freeAgentTargetScore(league, stocked, target),
  );
});

test('重建隊輪替：年輕人分鐘增加、老將減少、總和 240；玩家隊不受影響', () => {
  const team = mkTeam('T2', []);
  team.phase = 'rebuilding';
  const league = mkLeague([mkTeam('T1', []), team], [], { userTeamId: 'T1' });
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: Player[] = [];
  for (let i = 0; i < 10; i++) {
    const age = i < 5 ? 21 : 34;
    const p = mkPlayer(`T2-r${i}`, 'T2', {
      overall: 80 - i, age, position: positions[i % 5],
    });
    league.players.push(p);
    team.rosterIds.push(p.id);
    players.push(p);
  }
  const base = defaultRotation(players);
  const adjusted = adjustRotationForAiPhase(base, players, team, false);
  const youngBase = players.filter((p) => p.age <= 23)
    .reduce((s, p) => s + (base.targetMinutes[p.id] ?? 0), 0);
  const youngAdj = players.filter((p) => p.age <= 23)
    .reduce((s, p) => s + (adjusted.targetMinutes[p.id] ?? 0), 0);
  const oldBase = players.filter((p) => p.age >= 32)
    .reduce((s, p) => s + (base.targetMinutes[p.id] ?? 0), 0);
  const oldAdj = players.filter((p) => p.age >= 32)
    .reduce((s, p) => s + (adjusted.targetMinutes[p.id] ?? 0), 0);
  assert.ok(youngAdj > youngBase, `年輕人分鐘 ${youngBase} → ${youngAdj}`);
  assert.ok(oldAdj < oldBase, `老將分鐘 ${oldBase} → ${oldAdj}`);
  assert.equal(
    Object.values(adjusted.targetMinutes).reduce((s, v) => s + v, 0), 240,
  );
  assert.deepEqual(adjustRotationForAiPhase(base, players, team, true), base, '玩家隊不調整');
});

// ------------------------------------------------------------------ 名單結構／補滿

test('名單結構：缺 PG／C 被列為違規，副位置可覆蓋', () => {
  const team = mkTeam('T2', []);
  const league = mkLeague([mkTeam('T1', []), team], [], { userTeamId: 'T1' });
  fillRoster(league, team, 10, 70); // 全 SG
  assert.deepEqual(missingStructurePositions(league, team), ['PG', 'C']);
  assert.equal(rosterStructureViolations(league).find((v) => v.teamId === 'T2')?.missing.length, 2);
  const pg = mkPlayer('T2-pg', 'T2', { overall: 72, position: 'PG' });
  pg.secondaryPositions = ['C'];
  league.players.push(pg);
  team.rosterIds.push(pg.id);
  assert.deepEqual(missingStructurePositions(league, team), []);
});

test('補滿保證名單結構：缺 PG／C 時優先簽能覆蓋缺口者', () => {
  const t1 = mkTeam('T1', []);
  const t2 = mkTeam('T2', []);
  const faPg = mkPlayer('fa-pg', null, { overall: 65, age: 24, position: 'PG', pool: 'freeAgent' });
  const faC = mkPlayer('fa-c', null, { overall: 65, age: 24, position: 'C', pool: 'freeAgent' });
  const faSg = mkPlayer('fa-sg', null, { overall: 72, age: 24, position: 'SG', pool: 'freeAgent' });
  const league = mkLeague([t1, t2], [faPg, faC, faSg], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 70);
  fillRoster(league, t2, 13, 70); // 全 SG、13 人
  createFreeAgencyState(league, { rng: createRng(1) });
  aiFillRosters(league, createRng(2)); // T2 為 AI 隊；玩家隊不代補，避免先搶走缺口人選
  assert.deepEqual(missingStructurePositions(league, t2), [],
    `補滿後不應缺位置，名單：${t2.rosterIds.join(',')}`);
});

// ------------------------------------------------------------------ 核心提前續約／出價上限

test('核心提前續約：AI 隊合約最後一季優先續約核心且冪等，玩家隊不自動續', () => {
  const t1 = mkTeam('T1', []);
  const t2 = mkTeam('T2', [], { wins: 50, losses: 32 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1', phase: 'regular' });
  fillRoster(league, t1, 13, 72);
  fillRoster(league, t2, 13, 72);
  const aiCore = mkPlayer('ai-core', 'T2', { overall: 88, age: 27, yearsInTeam: 4 });
  league.players.push(aiCore);
  t2.rosterIds.push(aiCore.id);
  mkContract(league, aiCore, 'T2', [30_000_000], { yearsRemaining: 1 });
  const userCore = mkPlayer('user-core', 'T1', { overall: 88, age: 27, yearsInTeam: 4 });
  league.players.push(userCore);
  t1.rosterIds.push(userCore.id);
  mkContract(league, userCore, 'T1', [30_000_000], { yearsRemaining: 1 });

  const first = aiExtendCorePlayers(league, '2026-11-01');
  assert.equal(first.signed.length, 1, JSON.stringify(first));
  assert.equal(first.signed[0]!.playerId, 'ai-core');
  const contract = league.contracts!.find((c) => c.playerId === 'ai-core')!;
  assert.ok(contract.yearsRemaining > 1, '續約後合約年限應延長');
  assert.equal(
    league.contracts!.find((c) => c.playerId === 'user-core')!.yearsRemaining, 1,
    '玩家隊核心不自動續約',
  );
  const second = aiExtendCorePlayers(league, '2026-12-01');
  assert.equal(second.attempted, 0, '同一球員同一季只嘗試一次');
});

test('出價上限與積極度：爭冠隊 Bird 續約小幅溢價但不超過期望薪資上限', () => {
  const t1 = mkTeam('T1', []);
  const t2 = mkTeam('T2', [], { wins: 60, losses: 22 });
  const fa = mkPlayer('fa-star', null, { overall: 85, age: 28, yearsInTeam: 4, pool: 'freeAgent' });
  const league = mkLeague([t1, t2], [fa], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 70);
  fillRoster(league, t2, 13, 76);
  const state = createFreeAgencyState(league, {
    rng: createRng(1),
    extraFreeAgents: [{
      playerId: 'fa-star', prevTeamId: 'T2', prevSalary: 25_000_000,
      isRfa: false, qualifyingOffer: null,
    }],
  });
  const asking = state.players['fa-star']!.askingSalary;
  aiTeamsMakeOffers(state, league, createRng(2));
  const offer = (state.offers['fa-star'] ?? []).find((o) => o.teamId === 'T2');
  assert.ok(offer, '爭冠隊應對自家球星出價');
  const firstYear = offer!.annualSalaries[0]!;
  assert.ok(firstYear > asking, `爭冠溢價：${firstYear} 應高於要價 ${asking}`);
  const cap = Math.round(expectedSalary(fa, league.currentSeason) * maxOfferVsExpected(t2));
  assert.ok(firstYear <= cap, `首年 ${firstYear} 不得超過期望薪資上限 ${cap}`);
});

// ------------------------------------------------------------------ AI 提案

test('AI 提案：入決策佇列、讀檔不重抽、頻率上限擋下新提案', () => {
  const { league } = buildComplementaryLeague();
  const first = maybeProposeTradeToPlayer(league, 'A', TRADE_AI_DATE, createRng(7));
  assert.ok(first, '互補需求時應有提案');
  const pending = pendingDecisionEvents(league).filter((e) => e.kind === 'aiTradeProposal');
  assert.equal(pending.length, 1, '提案應入決策佇列');
  assert.deepEqual(pending[0]!.proposal, first!.proposal);
  // 讀檔後原樣回傳待處理提案，不重抽、不新增紀錄
  const restored = deserializeLeague(serializeLeague(league));
  const again = maybeProposeTradeToPlayer(restored, 'A', '2027-06-20', createRng(99));
  assert.ok(again);
  assert.deepEqual(again!.proposal, first!.proposal, '讀檔後提案內容不變');
  assert.equal(restored.aiTradeProposalLog?.length, 1, '不重抽故不新增提案紀錄');
  // 解決後、間隔內不再提案
  resolveDecisionEvent(restored, pending[0]!.id, 'dismissed', '2027-06-20');
  const tooSoon = maybeProposeTradeToPlayer(restored, 'A', '2027-06-25', createRng(3));
  assert.equal(tooSoon, null, '間隔未滿不得再提案');
  // 每季次數上限：灌滿紀錄後即使間隔已滿也不提案
  restored.aiTradeProposalLog = Array.from({ length: BALANCE.ai.proposal.maxPerSeason }, (_, i) => ({
    date: `2026-${String(10 + i).padStart(2, '0')}-01`,
    fromTeamId: 'B', toTeamId: 'A', season: restored.currentSeason,
  }));
  const capped = maybeProposeTradeToPlayer(restored, 'A', '2027-08-01', createRng(4));
  assert.equal(capped, null, '每季提案次數達上限不得再提案');
});

// ------------------------------------------------------------------ 事件

test('決策事件刷新：合約到期附要求與行情、要求交易入列、要求上場時間需連續檢查', () => {
  const t1 = mkTeam('T1', []);
  const league = mkLeague([t1, mkTeam('T2', [])], [], { userTeamId: 'T1', phase: 'regular' });
  fillRoster(league, t1, 12, 72);
  const core = mkPlayer('core', 'T1', { overall: 86, age: 28, yearsInTeam: 4, targetMinutes: 32 });
  league.players.push(core);
  t1.rosterIds.push(core.id);
  mkContract(league, core, 'T1', [25_000_000], { yearsRemaining: 1 });
  const benchStar = mkPlayer('bench-star', 'T1', {
    overall: 82, age: 27, yearsInTeam: 2, targetMinutes: 32,
  });
  league.players.push(benchStar);
  t1.rosterIds.push(benchStar.id);
  mkContract(league, benchStar, 'T1', [15_000_000, 15_000_000], { yearsRemaining: 2 });
  // 手動輪替把 bench-star 壓到 10 分鐘（差距 22）
  t1.rotation = {
    starters: t1.rosterIds.slice(0, 5),
    benchOrder: t1.rosterIds.slice(5, 10),
    targetMinutes: Object.fromEntries(t1.rosterIds.map((id) => [id, id === 'bench-star' ? 10 : 24])),
    auto: false,
  };
  league.tradeDemands = [{
    id: 'demand-1', playerId: 'core', teamId: 'T1', date: '2026-11-01',
    season: 2026, reason: '與教練不合', resolved: false,
  }];

  const first = refreshDecisionEvents(league, '2026-11-01');
  const expiring = first.find((e) => e.kind === 'expiringContract');
  assert.ok(expiring, '核心合約到期應產生決策事件');
  assert.ok((expiring!.askingAvg ?? 0) > 0 && (expiring!.askingYears ?? 0) > 0);
  assert.ok((expiring!.marketAvg ?? 0) > 0, '附市場行情');
  assert.ok(first.some((e) => e.kind === 'tradeDemand'), '要求交易入列');
  assert.ok(!first.some((e) => e.kind === 'minutesDemand'), '第一次檢查不立即產生上場時間事件');
  const second = refreshDecisionEvents(league, '2026-12-01');
  assert.ok(second.some((e) => e.kind === 'minutesDemand'), '連續兩次檢查差距過大才產生');
  // 冪等：同月重跑不重複產生
  const third = refreshDecisionEvents(league, '2026-12-01');
  assert.equal(third.length, 0);
});

test('決策事件暫停推進：設定開啟時停下，關閉時不暫停但事件仍在佇列', () => {
  const build = () => {
    const t1 = mkTeam('T1', []);
    const league = mkLeague([t1, mkTeam('T2', [])], [], {
      userTeamId: 'T1', phase: 'regular', currentDate: '2026-10-31',
    });
    fillRoster(league, t1, 13, 70);
    const core = mkPlayer('core', 'T1', { overall: 86, age: 28, yearsInTeam: 4 });
    league.players.push(core);
    t1.rosterIds.push(core.id);
    mkContract(league, core, 'T1', [25_000_000], { yearsRemaining: 1 });
    return league;
  };
  const paused = build();
  const r1 = advanceDay(paused, createRng(1), { enableAiTrades: true });
  assert.equal(r1.pauseReason, 'decisionEvent', JSON.stringify(r1.pauseDetail));
  assert.ok(r1.decisionEvents.some((e) => e.kind === 'expiringContract'));

  const muted = build();
  muted.eventSettings = {
    pauseOnAiTradeProposal: true, pauseOnExpiringContract: false,
    pauseOnTradeDemand: true, pauseOnMinutesDemand: true, pauseOnInjury: true,
  };
  const r2 = advanceDay(muted, createRng(1), { enableAiTrades: true });
  assert.notEqual(r2.pauseReason, 'decisionEvent', '設定關閉不暫停');
  assert.ok(
    pendingDecisionEvents(muted).some((e) => e.kind === 'expiringContract'),
    '事件仍進佇列',
  );
  assert.equal(pausingDecisionEvents(muted).length, 0);
});

test('advanceToNextDecisionEvent：已有待處理暫停事件時直接停下回報', () => {
  const t1 = mkTeam('T1', []);
  const league = mkLeague([t1, mkTeam('T2', [])], [], {
    userTeamId: 'T1', phase: 'regular', currentDate: '2026-11-15',
  });
  fillRoster(league, t1, 13, 70);
  const core = mkPlayer('core', 'T1', { overall: 86, age: 28, yearsInTeam: 4 });
  league.players.push(core);
  t1.rosterIds.push(core.id);
  mkContract(league, core, 'T1', [25_000_000], { yearsRemaining: 1 });
  refreshDecisionEvents(league, '2026-11-15');
  const r = advanceToNextDecisionEvent(league, createRng(1), { enableAiTrades: true });
  assert.equal(r.pauseReason, 'decisionEvent');
  assert.equal(r.pausedAt, '2026-11-15', '不推進日期');
  assert.ok(r.decisionEvents.length > 0);
});

test('資訊事件同步與篩選：重要交易／獎項／重傷／要求交易入列，玩家隊交易不列', () => {
  const t1 = mkTeam('T1', []);
  const t2 = mkTeam('T2', []);
  const star = mkPlayer('star', 'T2', { overall: 88, age: 28 });
  const league = mkLeague([t1, t2], [star], { userTeamId: 'T1' });
  mkContract(league, star, 'T2', [30_000_000], { yearsRemaining: 3 });
  league.transactions = [
    {
      id: 'txn-trade', date: '2026-12-01', season: 2026, type: 'trade',
      teamIds: ['T2', 'T3'], playerIds: ['star'], pickIds: [], cashUsd: 0,
      description: 'T2 交易得到 star', aiEvaluation: null,
    },
    {
      id: 'txn-user', date: '2026-12-02', season: 2026, type: 'signing',
      teamIds: ['T1'], playerIds: ['star'], pickIds: [], cashUsd: 0,
      description: 'T1 簽下 star', aiEvaluation: null,
    },
  ];
  league.history = [{
    id: 'hist-award', season: 2026, date: '2027-06-01', kind: 'award',
    title: 'star 獲選 MVP', detail: '', teamId: 'T2', playerId: 'star',
  }];
  league.injuryNotices = [{
    id: 'inj-1', date: '2026-12-05', teamId: 'T2', playerId: 'star',
    injuryName: '前十字韌帶撕裂', severity: 'major', expectedReturnOn: '2027-10-01',
  }];
  league.tradeDemands = [{
    id: 'demand-9', playerId: 'star', teamId: 'T2', date: '2026-12-03',
    season: 2026, reason: '不滿角色', resolved: false,
  }];
  const created = syncInfoEventsFromLeague(league);
  assert.ok(created >= 4, `應同步至少 4 筆，實際 ${created}`);
  assert.equal(syncInfoEventsFromLeague(league), 0, '同步冪等');
  const all = listInfoEvents(league);
  assert.ok(all.some((e) => e.kind === 'trade'));
  assert.ok(!all.some((e) => e.sourceId === 'txn-user'), '玩家隊簽約不列他隊資訊');
  assert.ok(all.some((e) => e.kind === 'award'));
  assert.ok(all.some((e) => e.kind === 'injury'));
  assert.ok(all.some((e) => e.kind === 'tradeDemand'));
  // 篩選：類型、球隊、時間倒序
  assert.ok(listInfoEvents(league, { kinds: ['injury'] }).every((e) => e.kind === 'injury'));
  assert.ok(listInfoEvents(league, { teamId: 'T2' }).every((e) => e.teamId === 'T2'));
  const dates = all.map((e) => e.date);
  assert.deepEqual(dates, dates.slice().sort().reverse(), '時間倒序');
  // 手動加入與上限截斷
  for (let i = 0; i < BALANCE.events.maxInfoEvents + 20; i++) {
    addInfoEvent(league, {
      id: `info-bulk-${i}`, kind: 'milestone', date: '2027-01-01', season: 2026,
      teamId: 'T2', playerId: null, title: `里程碑 ${i}`, detail: '', sourceId: `bulk-${i}`,
    });
  }
  assert.ok((league.infoEvents ?? []).length <= BALANCE.events.maxInfoEvents, '資訊事件有上限');
});

test('紀錄簿：首季建立基準不發事件，次季打破紀錄發資訊事件', () => {
  const league = mkLeague([mkTeam('T1', []), mkTeam('T2', [])], [], { userTeamId: 'T1' });
  const season = (year: number, ppg: number, wins: number) => ({
    season: year, championTeamId: null, runnerUpTeamId: null, fmvpPlayerId: null,
    awards: [], leaders: { scoring: null, rebounding: null, assists: null },
    teamRecords: [{ teamId: 'T2', wins, losses: 82 - wins, playoffResult: 'missedPlayoffs' as const }],
    playerSeasons: [{
      playerId: 'star', teamId: 'T2',
      regular: {
        playerId: 'star', teamId: 'T2', gp: 70, minutes: 2400,
        points: Math.round(ppg * 70), rebounds: 350, assists: 350,
        steals: 0, blocks: 0, turnovers: 0, fouls: 0,
        fgMade: 0, fgAtt: 0, threeMade: 0, threeAtt: 0, ftMade: 0, ftAtt: 0,
        offReb: 0, defReb: 0, plusMinus: 0,
      },
      playoff: null, awards: [],
    }],
  });
  league.players.push(mkPlayer('star', 'T2', { overall: 90 }));
  league.seasonHistory = [season(2026, 28, 50)] as League['seasonHistory'];
  syncInfoEventsFromLeague(league);
  assert.equal(listInfoEvents(league, { kinds: ['record'] }).length, 0, '首季只建立基準');
  league.seasonHistory = [season(2026, 28, 50), season(2027, 31, 62)] as League['seasonHistory'];
  syncInfoEventsFromLeague(league);
  const records = listInfoEvents(league, { kinds: ['record'] });
  assert.ok(records.length >= 2, `得分與勝場紀錄皆打破：${JSON.stringify(records)}`);
  assert.equal(league.leagueRecords?.ppg?.value, 31);
});

test('儀表板摘要：戰績排名薪資士氣化學與待處理決策數', () => {
  const t1 = mkTeam('T1', [], { wins: 30, losses: 20 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 30 });
  t2.conference = 'East';
  t1.conference = 'East';
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1', phase: 'regular' });
  fillRoster(league, t1, 14, 75);
  const summary = dashboardSummary(league);
  assert.equal(summary.wins, 30);
  assert.equal(summary.conferenceRank, 1);
  assert.ok(summary.payrollUsd > 0);
  assert.ok(summary.salaryCapUsd > 0 && summary.taxLineUsd > summary.salaryCapUsd);
  assert.equal(summary.pendingDecisionCount, 0);
  assert.ok(summary.moraleAvg > 0);
});

// ------------------------------------------------------------------ 誤差拆解

test('新秀誤差拆解：目前值＝基礎×乘數，C 級 9.0／F 級最高 19.2 為設計結果', () => {
  const c = halfWidthBreakdown('C', 0.5, 240, false);
  assert.equal(c.base, 5.0);
  assert.ok(Math.abs(c.current - 9.0) < 1e-9, `C 級目前值 ${c.current}`);
  assert.ok(c.reason.includes('基礎半寬') && c.reason.includes('目前半寬'));
  const f = halfWidthBreakdown('F', 0, 240, false);
  assert.equal(f.base, 8.0);
  assert.ok(Math.abs(f.current - 19.2) < 1e-9, `F 級最高目前值 ${f.current}`);
  // 拆解與原函式一致
  assert.equal(
    halfWidthBreakdown('B', 0.3, 100, true).current,
    estimateHalfWidth('B', 0.3, 100, true),
  );
  // 同條件等級越高半寬越小；A+ 仍有誤差（看不到真實值）
  const grades = ['A+', 'A', 'B', 'C', 'D', 'F'] as const;
  const widths = grades.map((g) => estimateHalfWidth(g, 0.5, 120, false));
  for (let i = 1; i < widths.length; i++) {
    assert.ok(widths[i]! > widths[i - 1]!, `${grades[i]} 半寬應大於 ${grades[i - 1]}`);
  }
  assert.ok(estimateHalfWidth('A+', 1, 0, true) > 0, 'A+ 曝光充足＋重點觀察仍有誤差');
});

// ------------------------------------------------------------------ 重置與遷移

test('新遊戲重置：個性開局生成（同種子相同）、定位原因與事件設定齊全', () => {
  const players = [mkPlayer('p1', 'LAL', { overall: 90 }), mkPlayer('p2', 'BOS', { overall: 88 })];
  const a = buildLeagueFromRoster(structuredClone(players), { seed: 7 });
  const b = buildLeagueFromRoster(structuredClone(players), { seed: 7 });
  assert.deepEqual(
    a.teams.map((t) => t.aiPersonality),
    b.teams.map((t) => t.aiPersonality),
    '同種子個性生成相同',
  );
  assert.ok(a.teams.every((t) => t.phaseReason && t.phaseReason.length > 0));
  assert.deepEqual(a.decisionEvents, []);
  assert.deepEqual(a.infoEvents, []);
  assert.equal(a.eventSettings?.pauseOnAiTradeProposal, true);
  const personalities = new Set(a.teams.map((t) => t.aiPersonality));
  assert.ok(personalities.size > 1, '個性有分布、不是全隊同一種');
});

test('舊存檔遷移：缺個性／定位原因／事件欄位補齊且冪等', () => {
  const players = [mkPlayer('p1', 'LAL', { overall: 90 })];
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 3 });
  const raw = JSON.parse(serializeLeague(league)) as Record<string, unknown>;
  delete raw.decisionEvents;
  delete raw.infoEvents;
  delete raw.eventSettings;
  delete raw.leagueRecords;
  for (const t of raw.teams as Array<Record<string, unknown>>) {
    delete t.aiPersonality;
    delete t.phaseReason;
    delete t.phaseScore;
    delete t.phaseSinceSeason;
  }
  delete raw.saveVersion;
  delete raw.saveChecksum;
  const migrated = deserializeLeague(JSON.stringify(raw));
  assert.ok(migrated.teams.every((t) => typeof t.aiPersonality === 'string'));
  assert.ok(migrated.teams.every((t) => t.phaseReason && t.phaseReason.length > 0));
  assert.deepEqual(migrated.decisionEvents, []);
  assert.equal(migrated.eventSettings?.pauseOnInjury, true);
  const again = deserializeLeague(serializeLeague(migrated));
  assert.deepEqual(
    again.teams.map((t) => [t.aiPersonality, t.phase, t.phaseReason]),
    migrated.teams.map((t) => [t.aiPersonality, t.phase, t.phaseReason]),
    '遷移後 round-trip 穩定',
  );
});
