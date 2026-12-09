/**
 * 階段 5 整合測試：交易流程（tradeFlow.ts）
 * ============================================================
 * 覆蓋：proposeTrade（玩家提案／AI 對 AI／AI 給玩家 pending／截止日封鎖）、
 * 定期掃描間隔、AI 提案資料完整性、每日讓渡結算、續約 6 個月交易封鎖、
 * 定位同步。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { findAiTradeOpportunities } from '../src/lib/tradeAi.ts';
import { tradeDeadlineForYear, validateTrade } from '../src/lib/trade.ts';
import { extensionDemand, negotiateExtension } from '../src/lib/negotiation.ts';
import { listWaiverPlayers, waivePlayer } from '../src/lib/waivers.ts';
import { findContract } from '../src/lib/personnelUtil.ts';
import {
  checkAiTradeProposal,
  proposeTrade,
  runDailyTradeDuties,
  runScheduledAiTrades,
  syncTeamPhases,
} from '../src/lib/tradeFlow.ts';
import type { Player } from '../src/types.ts';
import { mkLeague, mkTeam, mkPlayer } from './phase4-helpers.ts';
import { buildComplementaryLeague, buildTwoTeamLeague, TRADE_AI_DATE } from './tradeAi-helpers.ts';

// ------------------------------------------------------------------ proposeTrade

test('proposeTrade：AI 對 AI 接受即執行，球員換隊、寫入異動', () => {
  const { league } = buildComplementaryLeague();
  const opps = findAiTradeOpportunities(league, TRADE_AI_DATE, createRng(7));
  assert.ok(opps.length >= 1, '互補聯盟應有機會');
  const before = league.transactions.length;
  const res = proposeTrade(league, opps[0]!.proposal, TRADE_AI_DATE, createRng(7));
  assert.equal(res.decision, 'accepted', res.reasons.join('；'));
  assert.ok(res.transaction, '應有異動紀錄');
  assert.equal(res.transaction!.type, 'trade');
  assert.equal(league.transactions.length, before + 1);
  const moved = league.players.find((p) => p.id === opps[0]!.proposal.fromPlayers[0])!;
  assert.equal(moved.teamId, opps[0]!.proposal.toTeamId);
});

test('proposeTrade：玩家提案（互補互換）被 AI 接受；明顯吃虧的提案被拒', () => {
  const { league } = buildComplementaryLeague();
  league.userTeamId = 'A';
  const ok = proposeTrade(league, {
    fromTeamId: 'A', toTeamId: 'B',
    fromPlayers: ['A-p2'], toPlayers: ['B-p2'], fromPicks: [], toPicks: [],
  }, TRADE_AI_DATE, createRng(7));
  assert.equal(ok.decision, 'accepted', ok.reasons.join('；'));
  // 拿 65 分中鋒換 90 分中鋒：對方明顯吃虧，應被拒
  const { league: league2 } = buildComplementaryLeague();
  league2.userTeamId = 'A';
  const bad = proposeTrade(league2, {
    fromTeamId: 'A', toTeamId: 'B',
    fromPlayers: ['A-p6'], toPlayers: ['B-p0'], fromPicks: [], toPicks: [],
  }, TRADE_AI_DATE, createRng(7));
  assert.equal(bad.decision, 'rejected');
  assert.ok(bad.reasons.length > 0);
});

test('proposeTrade：交易截止日後拒絕交易', () => {
  const { league } = buildTwoTeamLeague({ phase: 'regular', date: '2027-02-09' });
  const res = proposeTrade(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p7'], toPlayers: ['T2-p7'], fromPicks: [], toPicks: [],
  }, '2027-02-09', createRng(1));
  assert.equal(res.decision, 'rejected');
  assert.ok(res.reasons.some((r) => r.includes('交易截止日')), res.reasons.join('；'));
});

test('proposeTrade：AI 提案給玩家時 pending，玩家接受後執行', () => {
  const { league } = buildTwoTeamLeague();
  const pending = proposeTrade(league, {
    fromTeamId: 'T2', toTeamId: 'T1',
    fromPlayers: ['T2-p7'], toPlayers: ['T1-p7'], fromPicks: [], toPicks: [],
  }, TRADE_AI_DATE, createRng(1));
  assert.equal(pending.decision, 'pendingPlayer');
  assert.equal(pending.transaction, undefined);
  const accepted = proposeTrade(league, pending.proposal, TRADE_AI_DATE, createRng(1), { acceptByPlayer: true });
  assert.equal(accepted.decision, 'accepted', accepted.reasons.join('；'));
  assert.ok(accepted.transaction);
  assert.equal(league.players.find((p) => p.id === 'T2-p7')!.teamId, 'T1');
});

// ------------------------------------------------------------------ 定期掃描

test('runScheduledAiTrades：間隔控制（休賽期每 7 天；未到間隔回傳 null）', () => {
  const { league } = buildComplementaryLeague();
  const first = runScheduledAiTrades(league, '2027-06-15', createRng(1));
  assert.ok(first !== null, '第一次應掃描');
  const sameDay = runScheduledAiTrades(league, '2027-06-15', createRng(1));
  assert.equal(sameDay, null, '同一天不重掃');
  const day3 = runScheduledAiTrades(league, '2027-06-18', createRng(1));
  assert.equal(day3, null, '3 天後未到 7 天間隔');
  const day7 = runScheduledAiTrades(league, '2027-06-22', createRng(1));
  assert.ok(day7 !== null, '7 天後再次掃描');
});

// ------------------------------------------------------------------ AI 提案

function buildRealLeague() {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  return buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
}

test('checkAiTradeProposal：提案資料完整（雙方包裹、薪資變化、理由方向）', () => {
  const league = buildRealLeague();
  const payload = checkAiTradeProposal(league, '2026-12-01', createRng(7));
  assert.ok(payload, '真實聯盟 2026-12-01 應有 AI 提案');
  assert.ok(payload!.proposal.fromPlayers.length >= 1);
  assert.ok(payload!.proposal.toPlayers.length >= 1);
  assert.equal(payload!.proposal.toTeamId, league.userTeamId, '提案對象應為玩家隊');
  assert.ok(['positionNeed', 'winNow', 'youngAssets', 'picks', 'value'].includes(payload!.reasonDirection));
  assert.ok(payload!.reasonText.length > 0);
  assert.ok(payload!.explanation.length > 0);
  for (const side of [payload!.salaryChanges.fromTeam, payload!.salaryChanges.toTeam]) {
    assert.ok(typeof side.incomingUsd === 'number' && side.incomingUsd >= 0);
    assert.ok(typeof side.outgoingUsd === 'number' && side.outgoingUsd >= 0);
    assert.equal(side.deltaUsd, side.incomingUsd - side.outgoingUsd);
  }
  // 提案本身須合法
  const v = validateTrade(league, payload!.proposal, '2026-12-01');
  assert.equal(v.ok, true, v.violations.join('；'));
});

// ------------------------------------------------------------------ 讓渡結算

test('runDailyTradeDuties：讓渡期滿每日結算真的跑（無人認領者進自由球員市場）', () => {
  const { league } = buildTwoTeamLeague();
  // T1-p14（67 OVR、$2M）裁進讓渡名單；T2 名單已滿 15 人，無人可認領
  const w = waivePlayer(league, 'T1-p14', { viaWaivers: true, date: '2027-06-15' });
  assert.equal(w.ok, true, w.violations.join('；'));
  assert.equal(listWaiverPlayers(league).some((e) => e.playerId === 'T1-p14'), true);
  // 期滿前一天結算：還在讓渡期內，不清除
  const day1 = runDailyTradeDuties(league, '2027-06-16', createRng(1), { enableAiTrades: false });
  assert.deepEqual(day1.waiverCleared, []);
  assert.equal(listWaiverPlayers(league).some((e) => e.playerId === 'T1-p14'), true);
  // 期滿日（＋3 天）結算：清除、進自由球員市場
  const day3 = runDailyTradeDuties(league, '2027-06-18', createRng(1), { enableAiTrades: false });
  assert.deepEqual(day3.waiverCleared, ['T1-p14']);
  assert.equal(listWaiverPlayers(league).some((e) => e.playerId === 'T1-p14'), false);
  assert.equal(league.players.find((p) => p.id === 'T1-p14')!.teamId, null);
});

// ------------------------------------------------------------------ 續約封鎖

test('續約後 6 個月內不得交易：negotiateExtension 寫入 extensionDate／raisePct', () => {
  const { league, t1ps } = buildTwoTeamLeague();
  const player = t1ps[2]!; // 81 OVR、$20M
  const contract = findContract(league, player.id)!;
  (contract as unknown as Record<string, unknown>).yearsRemaining = 1;
  const demand = extensionDemand(league, player);
  const first = Math.max(demand.askingAvg, 30_000_000);
  const res = negotiateExtension(league, player.id, {
    years: 3,
    annualSalaries: [first, Math.round(first * 1.05), Math.round(first * 1.1)], // 每年加薪 ≤ 首年 5%
    exception: 'earlyBird', // yearsInTeam=2：僅 Early Bird（Full Bird 須連續在隊滿 3 年）
  });
  assert.equal(res.accepted, true, res.violations.join('；'));
  const after = findContract(league, player.id)!;
  assert.equal(after.extensionDate, league.season.currentDate);
  assert.ok((after.extensionRaisePct ?? 0) >= 0.2, `加薪幅度 ${(after.extensionRaisePct ?? 0) * 100}% 應 ≥20%`);
  // 續約後 1 個月內交易該球員 → 被擋
  const blocked = validateTrade(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: [player.id], toPlayers: ['T2-p7'], fromPicks: [], toPicks: [],
  }, '2027-07-15');
  assert.equal(blocked.ok, false);
  assert.ok(blocked.violations.some((v) => v.includes('續約')), blocked.violations.join('；'));
  // 續約後 7 個月 → 可交易（薪資配平另算：$40M 換 $5M 不配平，此處只驗續約限制已解禁，
  // 故改用等薪球員對照：直接驗 validateTrade 不再含續約違規）
  const later = validateTrade(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: [player.id], toPlayers: ['T2-p1'], fromPicks: [], toPicks: [],
  }, '2028-01-16');
  assert.ok(!later.violations.some((v) => v.includes('續約')), later.violations.join('；'));
});

// ------------------------------------------------------------------ 定位同步

test('syncTeamPhases：戰績差且輪替弱的隊伍變重建', () => {
  const weak = Array.from({ length: 8 }, (_, i) => mkPlayer(`W-p${i}`, 'W', { overall: 70, age: 25, position: 'SG' }));
  const strong = Array.from({ length: 8 }, (_, i) => mkPlayer(`S-p${i}`, 'S', { overall: 88, age: 28, position: 'SG' }));
  const w = mkTeam('W', weak, { wins: 10, losses: 50 });
  const s = mkTeam('S', strong, { wins: 55, losses: 10 });
  const league = mkLeague([w, s], [...weak, ...strong], { currentDate: '2027-01-15', phase: 'regular' });
  syncTeamPhases(league);
  assert.equal(w.phase, 'rebuilding');
  assert.equal(s.phase, 'contender');
});

// ------------------------------------------------------------------ 截止日（階段 5 回歸）

test('runFullSeason：換季後 phase 殘留 offseason 時，開季須重設為 regular、截止日後無交易', () => {
  const league = buildRealLeague();
  // 模擬換季後的狀態：runFullSeason 收尾把 phase 設為 'offseason'；
  // 下一季開季若不重設，定期掃描會把整季誤判為休賽期窗口、跳過截止日檢查
  // （第一輪 10 季連跑：第 2–10 季截止日後仍成交 50 筆，第 1 季因開局
  // phase='regular' 不受影響）。
  league.season.phase = 'offseason';
  const deadline = tradeDeadlineForYear(league.currentSeason); // 2027-02-08
  const tradeRng = createRng(107);
  const tradeDates: string[] = [];
  let firstPhase: string | null = null;
  let lastDate = '';
  const s = runFullSeason(league, createRng(1), {
    onDay: (date) => {
      if (firstPhase === null) firstPhase = league.season.phase;
      lastDate = date;
      const d = runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
      if (d.trades) for (const _det of d.trades.details) tradeDates.push(date);
    },
    // 打到截止日後約 3 週即停：覆蓋「截止日後禁交易」的窗口即可，
    // 不必打完整季（省時）；提早停止不影響本測試的斷言。
    shouldStop: () => lastDate > '2027-03-01',
  });
  assert.equal(s.stoppedEarly, true, '應在 3 月初提早停止');
  assert.equal(firstPhase, 'regular', '開季第一天階段須已是例行賽');
  assert.ok(lastDate > deadline, `應打到截止日之後，實際最後日期 ${lastDate}`);
  const after = tradeDates.filter((d) => d > deadline);
  assert.equal(after.length, 0, `截止日 ${deadline} 後不應有交易，實際 ${after.join('、')}`);
  assert.ok(tradeDates.length > 0, '截止日前應有交易，否則測試無覆蓋力');
});
