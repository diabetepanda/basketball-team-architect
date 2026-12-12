/**
 * 階段 9 修正回合測試：核心保留（爭冠／競爭提前續約、例外原因、重建賣出
 * 換資產）、定位切換遲滯／最短維持／切換窗口、重建薪資行為差別、
 * 決策事件當天觸發暫停、資訊事件球隊篩選（DEN 案例）、相同種子決定性。
 * 重建平均薪資低於爭冠的長期驗證以 20 季校準為準
 * （scripts/phase9b-twenty-season-tables.md），本檔以受控參數／年限斷言
 * 鎖定造成差別的機制。
 * 跑法：node --test tests/phase9b-fixes.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import type { League, Player, Team } from '../src/types.ts';
import { createRng } from '../src/lib/rng.ts';
import {
  isPhaseSwitchWindow, isSellCoreCandidate, maxOfferVsExpected,
  offerAskingMult, offerYearsFor, syncTeamPhases,
} from '../src/lib/aiBehavior.ts';
import { listInfoEvents, pendingDecisionEvents, syncInfoEventsFromLeague } from '../src/lib/events.ts';
import { aiExtendCorePlayers } from '../src/lib/offseason.ts';
import { aiSellExpiringCores } from '../src/lib/tradeFlow.ts';
import { advanceDay } from '../src/lib/seasonFlow.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';
import { buildComplementaryLeague } from './tradeAi-helpers.ts';

function addCore(
  league: League, team: Team, id: string,
  opts: { overall: number; age: number; salary?: number },
): Player {
  const p = mkPlayer(id, team.id, {
    overall: opts.overall, age: opts.age, yearsInTeam: 4,
  });
  league.players.push(p);
  team.rosterIds.push(p.id);
  mkContract(league, p, team.id, [opts.salary ?? 30_000_000], { yearsRemaining: 1 });
  return p;
}

// ------------------------------------------------------------------ 核心保留

test('核心保留：爭冠隊 84 分到期核心提前續約（舊門檻 85 會漏掉）', () => {
  const t1 = mkTeam('T1', []);
  const t2 = mkTeam('T2', [], { wins: 55, losses: 27 });
  t2.phase = 'contender';
  t2.phaseSinceSeason = 2025;
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1', phase: 'regular' });
  fillRoster(league, t1, 13, 72);
  fillRoster(league, t2, 12, 72);
  addCore(league, t2, 'contender-core', { overall: 84, age: 29 });
  const r = aiExtendCorePlayers(league, '2026-11-01');
  assert.equal(r.signed.length, 1, JSON.stringify(r));
  assert.equal(r.signed[0]!.playerId, 'contender-core');
  const log = league.coreExtensionLog!.find((e) => e.playerId === 'contender-core');
  assert.equal(log?.action, 'extended');
});

test('核心保留例外：競爭隊 35 歲衰退核心不提前續約且原因入紀錄', () => {
  const t1 = mkTeam('T1', []);
  const t2 = mkTeam('T2', [], { wins: 41, losses: 41 });
  t2.phase = 'competitive';
  t2.phaseSinceSeason = 2025;
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1', phase: 'regular' });
  fillRoster(league, t1, 13, 72);
  fillRoster(league, t2, 12, 72);
  addCore(league, t2, 'old-core', { overall: 86, age: 35 });
  const r = aiExtendCorePlayers(league, '2026-11-01');
  assert.equal(r.signed.length, 0);
  const log = league.coreExtensionLog!.find((e) => e.playerId === 'old-core');
  assert.equal(log?.action, 'skippedAge');
  assert.ok(log?.detail?.includes('衰退'));
  // 重跑不重複記錄
  aiExtendCorePlayers(league, '2026-12-01');
  assert.equal(
    league.coreExtensionLog!.filter((e) => e.playerId === 'old-core').length, 1,
  );
});

/** 重建 B 隊到期老核心賣給爭冠 A 隊的受控聯盟（互補需求：A 缺中鋒、B 缺控衛）。 */
function buildSellLeague(): League {
  const { league, tA, tB, bps } = buildComplementaryLeague();
  tA.wins = 55; tA.losses = 27;
  tA.phaseSinceSeason = 2026;
  tB.wins = 20; tB.losses = 62;
  tB.phase = 'rebuilding';
  tB.phaseSinceSeason = 2026;
  const core = bps[2]!; // 85 分中鋒
  core.age = 31;
  // 買家回報包裹：85 分 29 歲控衛（中立價值與到期老核心接近，
  // 雙方皆能通過既有中立護欄與 AI-AI 門檻）
  const ret = league.players.find((p) => p.id === 'A-p2')!;
  ret.age = 29;
  const contract = league.contracts!.find((c) => c.playerId === core.id)!;
  contract.yearsRemaining = 1;
  contract.annualSalaries = [31_000_000];
  contract.salaryByYear = [31_000_000];
  return league;
}

test('重建賣出：到期老核心不續約、到期前交易換回資產', () => {
  const league = buildSellLeague();
  const tB = league.teams.find((t) => t.id === 'B')!;
  const core = league.players.find((p) => p.id === 'B-p2')!;
  assert.equal(isSellCoreCandidate(league, tB, core), true, '應列入賣出清單');
  const r = aiSellExpiringCores(league, '2027-01-15');
  assert.equal(r.sold.length, 1, JSON.stringify(r));
  assert.equal(r.sold[0]!.playerId, 'B-p2');
  assert.equal(core.teamId, 'A', '核心被賣到爭冠隊，不是白白到期離開');
  assert.ok(r.sold[0]!.detail.includes('換回'), r.sold[0]!.detail);
  const log = league.coreExtensionLog!.find((e) => e.playerId === 'B-p2');
  assert.equal(log?.action, 'sold');
  // 換回的球員確實進了重建隊名單
  assert.ok(tB.rosterIds.length >= 14);
});

test('相同種子決定性：同一受控聯盟跑兩次賣出流程結果完全一致', () => {
  const run = () => {
    const league = buildSellLeague();
    const r = aiSellExpiringCores(league, '2027-01-15');
    return {
      sold: r.sold,
      assignments: league.players.map((p) => [p.id, p.teamId]),
      log: league.coreExtensionLog,
      picks: (league.draftPicks ?? league.picks ?? []).map(
        (pk) => [pk.id, pk.currentTeamId],
      ),
    };
  };
  assert.deepEqual(run(), run());
});

// ------------------------------------------------------------------ 定位切換

function phaseLeague(wins: number): { league: League; team: Team } {
  const team = mkTeam('T2', [], { wins, losses: 82 - wins });
  team.phase = 'competitive';
  team.phaseSinceSeason = 2025;
  const league = mkLeague([mkTeam('T1', []), team], [], {
    userTeamId: 'T1', phase: 'regular', currentDate: '2026-11-15',
  });
  for (let i = 0; i < 10; i++) {
    const p = mkPlayer(`T2-p${i}`, 'T2', { overall: 80, age: 27, yearsInTeam: 3 });
    league.players.push(p);
    team.rosterIds.push(p.id);
    mkContract(league, p, 'T2', [10_000_000, 10_000_000, 10_000_000], { yearsRemaining: 3 });
  }
  return { league, team };
}

test('定位切換窗口：窗口外不切換、截止日前窗口內才切換', () => {
  const { league, team } = phaseLeague(55);
  assert.equal(isPhaseSwitchWindow(league, '2026-11-15'), false, '11 月不在窗口');
  assert.equal(isPhaseSwitchWindow(league, '2027-01-15'), true, '截止日前 45 天內在窗口');
  syncTeamPhases(league, { date: '2026-11-15' });
  assert.equal(team.phase, 'competitive', '窗口外維持原定位');
  assert.ok(team.phaseReason?.includes('不在切換窗口'), team.phaseReason);
  syncTeamPhases(league, { date: '2027-01-15' });
  assert.equal(team.phase, 'contender', '窗口內依分數切換');
});

test('定位最短維持一季：本季剛切換者窗口內也不再切，下一季才放行', () => {
  const { league, team } = phaseLeague(54);
  team.phaseSinceSeason = 2026; // 本季剛定下競爭定位
  syncTeamPhases(league, { date: '2027-01-15' });
  assert.equal(team.phase, 'competitive', '未滿一季不切換');
  assert.ok(team.phaseReason?.includes('最短維持'), team.phaseReason);
  league.currentSeason = 2027;
  syncTeamPhases(league, { date: '2028-01-15' });
  assert.equal(team.phase, 'contender', '滿一季後窗口內可切換');
});

test('定位進入遲滯：52 勝分數在門檻邊緣不進爭冠，55 勝才進', () => {
  const edge = phaseLeague(52);
  syncTeamPhases(edge.league, { date: '2027-01-15' });
  assert.equal(edge.team.phase, 'competitive',
    `52 勝分數 ${edge.team.phaseScore} 應被進入遲滯擋下`);
  const clear = phaseLeague(55);
  syncTeamPhases(clear.league, { date: '2027-01-15' });
  assert.equal(clear.team.phase, 'contender');
});

// ------------------------------------------------------------------ 薪資行為差別

test('重建薪資行為：出價折價、期望薪資上限較低、老將年限最短', () => {
  const mk = (phase: Team['phase']) => {
    const t = mkTeam('T2', []);
    t.phase = phase;
    return t;
  };
  assert.ok(offerAskingMult(mk('rebuilding')) < 1, '重建隊出價折價（階段10 0.93→0.98，後段薪資總量）');
  assert.ok(offerAskingMult(mk('contender')) > 1, '爭冠隊願意溢價進稅');
  assert.ok(maxOfferVsExpected(mk('rebuilding')) < maxOfferVsExpected(mk('competitive')), '重建隊出價上限最低（階段10 0.99→1.05）');
  assert.ok(maxOfferVsExpected(mk('contender')) > maxOfferVsExpected(mk('competitive')));
  const vet29 = mkPlayer('vet29', null, { overall: 80, age: 29 });
  const mid27 = mkPlayer('mid27', null, { overall: 80, age: 27 });
  assert.equal(offerYearsFor(mk('rebuilding'), vet29, 4), 1, '重建 29 歲只簽 1 年');
  assert.equal(offerYearsFor(mk('rebuilding'), mid27, 4), 2, '重建 27 歲至多 2 年');
  assert.equal(offerYearsFor(mk('contender'), mid27, 4), 4, '爭冠中生代可簽長約');
  assert.ok(
    BALANCE.ai.behavior.taxRenewalMinOverallByPhase.rebuilding!
      > BALANCE.ai.behavior.taxRenewalMinOverallByPhase.contender!,
    '重建隊超稅續約門檻最高（清薪資）、爭冠最低（願進稅）',
  );
});

// ------------------------------------------------------------------ 事件即時化

test('決策事件當天觸發並暫停：非每月 1 日也停（合約到期＋要求交易）', () => {
  const t1 = mkTeam('T1', []);
  const league = mkLeague([t1, mkTeam('T2', [])], [], {
    userTeamId: 'T1', phase: 'regular', currentDate: '2026-11-14',
  });
  fillRoster(league, t1, 13, 70);
  addCore(league, t1, 'user-core', { overall: 86, age: 28, salary: 25_000_000 });
  league.tradeDemands = [{
    id: 'demand-today', playerId: 'user-core', teamId: 'T1', date: '2026-11-15',
    season: 2026, reason: '不滿角色', resolved: false,
  }];
  // 不開 AI 交易也須即時通知（純推進路徑）
  const r = advanceDay(league, createRng(1), { enableAiTrades: false });
  assert.equal(r.pausedAt, '2026-11-15', '推進到事件當天停下，不等每月檢查點');
  assert.equal(r.pauseReason, 'decisionEvent', JSON.stringify(r.pauseDetail));
  assert.ok(r.decisionEvents.some((e) => e.kind === 'expiringContract'));
  assert.ok(r.decisionEvents.some((e) => e.kind === 'tradeDemand'));
  assert.ok(pendingDecisionEvents(league).length >= 2);
});

test('資訊事件球隊篩選：選 DEN 列出 DEN 交易，交易對方隊也查得到', () => {
  const star = mkPlayer('den-star', 'DEN', { overall: 88, age: 28 });
  const league = mkLeague(
    [mkTeam('T1', []), mkTeam('DEN', [star]), mkTeam('LAL', []), mkTeam('BOS', [])],
    [star],
    { userTeamId: 'T1' },
  );
  mkContract(league, star, 'DEN', [30_000_000], { yearsRemaining: 3 });
  league.transactions = [{
    id: 'txn-den-lal', date: '2026-12-01', season: 2026, type: 'trade',
    teamIds: ['DEN', 'LAL'], playerIds: ['den-star'], pickIds: [], cashUsd: 0,
    description: 'DEN 與 LAL 完成交易', aiEvaluation: null,
  }];
  syncInfoEventsFromLeague(league);
  const den = listInfoEvents(league, { teamId: 'DEN' });
  assert.ok(den.some((e) => e.kind === 'trade'), 'DEN 篩選應列出該交易');
  const lal = listInfoEvents(league, { teamId: 'LAL' });
  assert.ok(lal.some((e) => e.kind === 'trade'), '交易對方 LAL 也應查得到');
  const bos = listInfoEvents(league, { teamId: 'BOS' });
  assert.ok(!bos.some((e) => e.kind === 'trade'), '無關球隊不應列出');
});
