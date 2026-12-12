/**
 * 階段 5 交易 AI 模組測試：盈餘門檻／核心保護／名單結構／薪資垃圾／
 * 交易疲勞／還價合理性／拒絕原因不含數字／不可觸碰／AI 對 AI／
 * 交易後裁員死錢／交易限制折價／交易區塊／主動提案／存檔序列化。
 * 跑法：node --test tests/tradeAi.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { applyTrade, validateTrade, type TradeProposal } from '../src/lib/trade.ts';
import {
  corePlayerIds,
  evaluateOffer,
  fatigueFor,
  findAiTradeOpportunities,
  getTradeBlock,
  incomingWaiveCost,
  maybeProposeTradeToPlayer,
  recordProposal,
  restrictionDiscount,
  runAiTrades,
  surplusForProposal,
} from '../src/lib/tradeAi.ts';
import { valuePlayerNeutral } from '../src/lib/valuation.ts';
import { teamPayroll } from '../src/lib/salary.ts';
import { waivePlayer } from '../src/lib/waivers.ts';
import { createRng } from '../src/lib/rng.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import type { TradeProposal as TP } from '../src/types.ts';
import {
  TRADE_AI_DATE,
  buildComplementaryLeague,
  buildTwoTeamLeague,
  makeDumpPlayer,
  pickId,
} from './tradeAi-helpers.ts';

function proposal(over: Partial<TP> = {}): TP {
  return {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: [], toPlayers: [], fromPicks: [], toPicks: [],
    ...over,
  };
}

/** 斷言所有原因都是中文文字且不含數字／金額符號（不洩漏確切數字）。 */
function assertReasonsClean(reasons: string[]): void {
  assert.ok(reasons.length > 0, '拒絕／還價應有原因');
  for (const r of reasons) {
    assert.ok(r.length > 0, '原因不可為空字串');
    assert.ok(!/[0-9$%％]/.test(r), `原因不得含數字或金額符號：${r}`);
  }
}

// ------------------------------------------------------------------ 盈餘門檻

test('盈餘門檻：低於門檻拒絕、高於門檻接受、只差一點還價', () => {
  // 低於門檻：T1 用三名角色球員（81＋80＋78，薪資 $46M）換 T2 的 90 明星（$49M）
  {
    const { league } = buildTwoTeamLeague();
    const ev = evaluateOffer(league, proposal({
      fromPlayers: ['T1-p2', 'T1-p3', 'T1-p4'], toPlayers: ['T2-p0'],
    }), TRADE_AI_DATE);
    assert.equal(ev.decision, 'reject');
    assertReasonsClean(ev.reasons);
    assert.ok(ev.surplusPct < BALANCE.tradeAi.acceptSurplusPct);
  }
  // 高於門檻：T1 送 88 明星換 T2 三名角色球員，AI 大賺
  {
    const { league } = buildTwoTeamLeague();
    const ev = evaluateOffer(league, proposal({
      fromPlayers: ['T1-p1'], toPlayers: ['T2-p3', 'T2-p4', 'T2-p5'],
    }), TRADE_AI_DATE);
    assert.equal(ev.decision, 'accept');
    assert.ok(ev.surplusPct >= BALANCE.tradeAi.acceptSurplusPct);
  }
  // 只差一點：81 換 76＋75，盈餘約 +2.2%（中立 −4.9%），AI 還價而非直接拒絕。
  // 階段 10 重校：期望薪資中段上調（78+ 0.058→0.068、75+ 0.033→0.041 佔帽）
  // 後，原包裹 81 換 78＋76 盈餘移至 −18.4%（中立 −14.6%，低於 −10% 護欄，
  // 直接拒絕屬反作弊正確行為），已移出還價區間（−5%～12%）；改換 76＋75
  // 回到區間內，門檻本身（12%／−5%）未變。
  {
    const { league } = buildTwoTeamLeague();
    const p = proposal({ fromPlayers: ['T1-p2'], toPlayers: ['T2-p5', 'T2-p6'] });
    const before = surplusForProposal(league, p, 'T2', TRADE_AI_DATE);
    assert.ok(before.surplusPct > BALANCE.tradeAi.counterCloseThresholdPct);
    assert.ok(before.surplusPct < BALANCE.tradeAi.acceptSurplusPct);
    const ev = evaluateOffer(league, p, TRADE_AI_DATE);
    assert.equal(ev.decision, 'counter');
    assert.ok(ev.counterProposal);
    assertReasonsClean(ev.reasons);
  }
  // 遠低於門檻：直接拒絕，不還價
  {
    const { league } = buildTwoTeamLeague();
    const ev = evaluateOffer(league, proposal({
      fromPlayers: ['T1-p14'], toPlayers: ['T2-p2'],
    }), TRADE_AI_DATE);
    assert.equal(ev.decision, 'reject');
    assert.equal(ev.counterProposal, undefined);
  }
});

// ------------------------------------------------------------------ 核心保護

test('核心不可取：一般報價拒絕；重建隊＋遠高於市價才放人', () => {
  // 88＋81＋兩張非連續年首輪籤換 90 核心：非重建隊時拒絕（核心原因）
  const richOffer = (league: ReturnType<typeof buildTwoTeamLeague>['league']): TP => proposal({
    fromPlayers: ['T1-p1', 'T1-p2'], toPlayers: ['T2-p0'],
    fromPicks: [pickId(league, 'T1', 2027, 1), pickId(league, 'T1', 2029, 1)],
  });
  {
    const { league } = buildTwoTeamLeague();
    const ev = evaluateOffer(league, richOffer(league), TRADE_AI_DATE);
    assert.equal(ev.decision, 'reject');
    assert.ok(ev.reasons.some((r) => r.includes('核心')), `原因應提到核心：${ev.reasons}`);
    assertReasonsClean(ev.reasons);
  }
  // 同一報價，T2 改為重建隊：盈餘遠高於 40% 門檻，放人
  {
    const { league, t2 } = buildTwoTeamLeague();
    t2.phase = 'rebuilding';
    const p = richOffer(league);
    const s = surplusForProposal(league, p, 'T2', TRADE_AI_DATE);
    assert.ok(s.surplusPct >= BALANCE.tradeAi.coreReleaseSurplusPct, `盈餘 ${(s.surplusPct * 100).toFixed(1)}% 應 ≥40%`);
    const ev = evaluateOffer(league, p, TRADE_AI_DATE);
    assert.equal(ev.decision, 'accept');
  }
  // Team.cores 指定者亦受保護：把 T2-p2 指定為核心後，一般報價拒絕
  {
    const { league, t2 } = buildTwoTeamLeague();
    t2.cores = ['T2-p2'];
    assert.deepEqual(corePlayerIds(t2, league), ['T2-p2']);
    const ev = evaluateOffer(league, proposal({
      fromPlayers: ['T1-p2'], toPlayers: ['T2-p2'],
    }), TRADE_AI_DATE);
    assert.equal(ev.decision, 'reject');
    assert.ok(ev.reasons.some((r) => r.includes('核心')));
  }
});

// ------------------------------------------------------------------ 名單結構

test('名單結構：換完沒有中鋒拒絕、超過名單上限拒絕', () => {
  // T2 只有一名中鋒（把其他中鋒改位置），換走他就沒有中鋒
  {
    const { league, t2ps } = buildTwoTeamLeague();
    t2ps[9]!.position = 'PF';
    t2ps[14]!.position = 'SF';
    const ev = evaluateOffer(league, proposal({
      fromPlayers: ['T1-p3'], toPlayers: ['T2-p4'],
    }), TRADE_AI_DATE);
    assert.equal(ev.decision, 'reject');
    assert.ok(ev.reasons.some((r) => r.includes('中鋒')), `原因應提到中鋒：${ev.reasons}`);
    assertReasonsClean(ev.reasons);
  }
  // 例行賽 1 換 2：名單 16 人超過上限，validateTrade 已擋，AI 直接拒絕
  {
    const { league } = buildTwoTeamLeague({ phase: 'regular', date: '2027-01-15' });
    const p = proposal({ fromPlayers: ['T1-p6'], toPlayers: ['T2-p5', 'T2-p6'] });
    assert.equal(validateTrade(league, p, '2027-01-15').ok, false);
    const ev = evaluateOffer(league, p, '2027-01-15');
    assert.equal(ev.decision, 'reject');
    assertReasonsClean(ev.reasons);
  }
  // 多收人頭的裁員成本算進價值：休賽期 2 換 1，裁員死錢 > 0
  {
    const { league, t2 } = buildTwoTeamLeague();
    const p = proposal({ fromPlayers: ['T1-p5', 'T1-p6'], toPlayers: ['T2-p5'] });
    const plan = incomingWaiveCost(league, t2, p, TRADE_AI_DATE);
    assert.equal(plan.waivedIncomingIds.length + plan.waivedExistingIds.length, 1);
    assert.ok(plan.deadMoneyUsd > 0, '多收 1 人應有裁員死錢');
    assert.ok(plan.costPoints > 0);
  }
});

// ------------------------------------------------------------------ 薪資垃圾

test('薪資垃圾須補償：無補償拒絕、有選秀權補償接受', () => {
  // 70 分拿 $25M×3 年的毒藥約，單換 81 分球員
  {
    const { league, t1ps } = buildTwoTeamLeague();
    makeDumpPlayer(league, t1ps[10]!);
    assert.ok(valuePlayerNeutral(t1ps[10]!, league) < 0, '垃圾球員中立價值應為負');
    const ev = evaluateOffer(league, proposal({
      fromPlayers: ['T1-p10'], toPlayers: ['T2-p2'],
    }), TRADE_AI_DATE);
    assert.equal(ev.decision, 'reject');
    assert.ok(ev.reasons.some((r) => r.includes('合約')), `原因應提到合約：${ev.reasons}`);
    assertReasonsClean(ev.reasons);
  }
  // 同一毒藥約＋首輪＋兩張次輪籤補償：AI 接受
  {
    const { league, t1ps } = buildTwoTeamLeague();
    makeDumpPlayer(league, t1ps[10]!);
    const ev = evaluateOffer(league, proposal({
      fromPlayers: ['T1-p10'], toPlayers: ['T2-p2'],
      fromPicks: [
        pickId(league, 'T1', 2027, 1),
        pickId(league, 'T1', 2027, 2),
        pickId(league, 'T1', 2028, 2),
      ],
    }), TRADE_AI_DATE);
    assert.equal(ev.decision, 'accept');
  }
});

// ------------------------------------------------------------------ 交易疲勞

test('交易疲勞：連續提議門檻上升、5 次被拒後暫停 7 天、隨時間衰減', () => {
  // 門檻上升：盈餘 22.5% 的提案（T1-p4 換 T2-p5，階段 10 係數下實測），新鮮時接受
  const marginal = proposal({ fromPlayers: ['T1-p4'], toPlayers: ['T2-p5'] });
  {
    const { league } = buildTwoTeamLeague();
    const s = surplusForProposal(league, marginal, 'T2', TRADE_AI_DATE);
    assert.ok(s.surplusPct > 0.12 && s.surplusPct < 0.25, `邊際盈餘應在 12–25%：${(s.surplusPct * 100).toFixed(1)}%`);
    assert.equal(evaluateOffer(league, marginal, TRADE_AI_DATE).decision, 'accept');
  }
  // 同一對球隊先被拒 4 次，門檻升到 24%，邊際提案不再接受
  {
    const { league } = buildTwoTeamLeague();
    for (let i = 0; i < 4; i++) recordProposal(league, 'T1', 'T2', TRADE_AI_DATE, 'rejected');
    const f = fatigueFor(league, 'T1', 'T2', TRADE_AI_DATE);
    assert.equal(f.effectiveProposals, 4);
    assert.ok(Math.abs(f.thresholdBonusPct - 0.12) < 1e-9, `門檻加成應為 12%：${f.thresholdBonusPct}`);
    const ev = evaluateOffer(league, marginal, TRADE_AI_DATE);
    assert.notEqual(ev.decision, 'accept');
    assert.ok(Math.abs(ev.thresholdPct - 0.24) < 1e-9, `門檻應為 24%：${ev.thresholdPct}`);
  }
  // 5 次被拒後暫停：連大賺的提案都拒絕；7 天後恢復
  // （被拒提案須合法才計入疲勞：三名角色球員換明星，薪資配平通過、價值上被拒）
  {
    const { league } = buildTwoTeamLeague();
    const bad = proposal({ fromPlayers: ['T1-p2', 'T1-p3', 'T1-p4'], toPlayers: ['T2-p0'] });
    assert.equal(validateTrade(league, bad, TRADE_AI_DATE).ok, true);
    for (let i = 0; i < 5; i++) {
      assert.equal(evaluateOffer(league, bad, TRADE_AI_DATE).decision, 'reject');
    }
    const f = fatigueFor(league, 'T1', 'T2', TRADE_AI_DATE);
    assert.equal(f.blocked, true);
    assert.ok(f.blockedUntil !== null);
    // 階段 10 重校：原包裹 88 換 80＋78＋76 盈餘由 >27% 移至 +19.0%，
    // 暫停期過後疲勞加成仍在（門檻 27%），只會還價而非接受——疲勞口徑
    // 本身正確（衰減 30 天／次），是包裹移出「大賺」區間。加一張 2029
    // 次輪籤後盈餘 +34.0%，恢復「暫停擋下、期滿接受」的設計對照。
    const great = proposal({
      fromPlayers: ['T1-p1'], toPlayers: ['T2-p3', 'T2-p4', 'T2-p5'],
      fromPicks: [pickId(league, 'T1', 2029, 2)],
    });
    const blockedEv = evaluateOffer(league, great, TRADE_AI_DATE);
    assert.equal(blockedEv.decision, 'reject');
    assert.ok(blockedEv.reasons.some((r) => r.includes('休息')), `原因應提到休息：${blockedEv.reasons}`);
    // 8 天後（暫停期過）同一提案接受
    const laterEv = evaluateOffer(league, great, '2027-06-23');
    assert.equal(laterEv.decision, 'accept');
  }
  // 隨時間衰減：3 次提議，60 天後有效次數剩 1，90 天後歸零
  {
    const { league } = buildTwoTeamLeague();
    for (let i = 0; i < 3; i++) recordProposal(league, 'T1', 'T2', TRADE_AI_DATE, 'rejected');
    assert.equal(fatigueFor(league, 'T1', 'T2', TRADE_AI_DATE).effectiveProposals, 3);
    assert.equal(fatigueFor(league, 'T1', 'T2', '2027-08-14').effectiveProposals, 1);
    assert.equal(fatigueFor(league, 'T1', 'T2', '2027-09-13').effectiveProposals, 0);
    assert.equal(fatigueFor(league, 'T1', 'T2', '2027-09-13').thresholdBonusPct, 0);
  }
  // 成交後疲勞歸零
  {
    const { league } = buildTwoTeamLeague();
    recordProposal(league, 'T1', 'T2', TRADE_AI_DATE, 'rejected');
    recordProposal(league, 'T1', 'T2', TRADE_AI_DATE, 'accepted');
    const f = fatigueFor(league, 'T1', 'T2', TRADE_AI_DATE);
    assert.equal(f.proposals, 0);
    assert.equal(f.consecutiveRejections, 0);
  }
});

// ------------------------------------------------------------------ 還價合理性

test('還價合理性：還價差距比原報價小（至少縮小一半）、且還價合法', () => {
  const { league } = buildTwoTeamLeague();
  // 階段 10 重校包裹（同盈餘門檻測試）：81 換 76＋75，盈餘 +2.2%、中立 −4.9%，
  // 落在還價區間；原 78＋76 包裹盈餘 −18.4% 已被中立護欄直接拒絕、無還價可測。
  const p = proposal({ fromPlayers: ['T1-p2'], toPlayers: ['T2-p5', 'T2-p6'] });
  const before = surplusForProposal(league, p, 'T2', TRADE_AI_DATE);
  const ev = evaluateOffer(league, p, TRADE_AI_DATE);
  assert.equal(ev.decision, 'counter');
  assert.ok(ev.counterProposal);
  assert.equal(validateTrade(league, ev.counterProposal, TRADE_AI_DATE).ok, true);
  const after = surplusForProposal(league, ev.counterProposal, 'T2', TRADE_AI_DATE);
  const shortfallBefore = ev.thresholdPct - before.surplusPct;
  const shortfallAfter = ev.thresholdPct - after.surplusPct;
  assert.ok(shortfallBefore > 0, '原報價應低於門檻');
  assert.ok(
    shortfallAfter <= shortfallBefore / 2,
    `還價差距應縮小至少一半：原 ${shortfallBefore.toFixed(3)} → 還價 ${shortfallAfter.toFixed(3)}`,
  );
  // 還價只動一處（加一張籤或少送／多送一名球員），不是整筆重寫
  const changed =
    Math.abs(ev.counterProposal.fromPlayers.length - p.fromPlayers.length)
    + Math.abs(ev.counterProposal.toPlayers.length - p.toPlayers.length)
    + Math.abs(ev.counterProposal.fromPicks.length - p.fromPicks.length)
    + Math.abs(ev.counterProposal.toPicks.length - p.toPicks.length);
  assert.ok(changed >= 1 && changed <= 2, `還價應只動一到兩處，實際動了 ${changed} 處`);
});

// ------------------------------------------------------------------ 拒絕原因不含數字

test('拒絕原因為文字且不含數字：多種拒絕情境皆然', () => {
  const { league, t2 } = buildTwoTeamLeague();
  const cases: TP[] = [
    proposal({ fromPlayers: ['T1-p2', 'T1-p3', 'T1-p4'], toPlayers: ['T2-p0'] }), // 核心＋價值差
    proposal({ fromPlayers: ['T1-p14'], toPlayers: ['T2-p2'] }), // 價值差太大
    proposal({ fromPlayers: ['T1-p2'], toPlayers: ['T2-p5', 'T2-p6'] }), // 還價（階段 10 重校包裹，盈餘 +2.2%）
    proposal({ fromPlayers: ['T1-p0'], toPlayers: ['T2-p0'] }), // 雙方核心互換（不合法薪資也可能）
    proposal({ fromPlayers: ['T1-p99'], toPlayers: ['T2-p2'] }), // 不存在的球員
  ];
  for (const p of cases) {
    const ev = evaluateOffer(league, p, TRADE_AI_DATE);
    assertReasonsClean(ev.reasons);
  }
  void t2;
});

// ------------------------------------------------------------------ 不可觸碰

test('不可觸碰球員直接拒絕', () => {
  const { league, t2ps } = buildTwoTeamLeague();
  t2ps[5]!.isUntouchable = true;
  const ev = evaluateOffer(league, proposal({
    fromPlayers: ['T1-p6'], toPlayers: ['T2-p5'],
  }), TRADE_AI_DATE);
  assert.equal(ev.decision, 'reject');
  assert.ok(ev.reasons.some((r) => r.includes('不可觸碰')), `原因應提到不可觸碰：${ev.reasons}`);
  assertReasonsClean(ev.reasons);
});

// ------------------------------------------------------------------ 交易限制折價

test('交易限制折價：剛簽約者 ×0.8、剛交易者 ×0.9、舊合約不打折', () => {
  const { league } = buildTwoTeamLeague();
  const p = league.players.find((x) => x.id === 'T1-p5')!;
  const c = league.contracts!.find((x) => x.playerId === p.id)!;
  assert.equal(restrictionDiscount(p, league, TRADE_AI_DATE), 1);
  c.signedDate = '2027-06-01'; // 14 天前簽約
  assert.equal(restrictionDiscount(p, league, TRADE_AI_DATE), BALANCE.tradeAi.recentlySignedDiscount);
  c.signedDate = '2026-01-01'; // 很久以前簽約
  c.acquiredViaTradeDate = '2027-06-10'; // 5 天前交易取得
  assert.equal(restrictionDiscount(p, league, TRADE_AI_DATE), BALANCE.tradeAi.recentlyTradedDiscount);
  c.acquiredViaTradeDate = '2026-01-01';
  assert.equal(restrictionDiscount(p, league, TRADE_AI_DATE), 1);
});

// ------------------------------------------------------------------ 交易區塊

test('交易區塊：掛牌、老將、到期約列入；核心不列入', () => {
  const { league, t1, t1ps } = buildTwoTeamLeague();
  t1ps[5]!.onTradeBlock = true; // 76 分掛牌
  t1ps[13]!.age = 34; // 老將
  const expiring = league.contracts!.find((x) => x.playerId === 'T1-p7')!;
  expiring.yearsRemaining = 1; // 到期約
  const block = getTradeBlock(league).find((e) => e.teamId === 'T1')!;
  assert.ok(block.playerIds.includes('T1-p5'), '掛牌者應在交易區塊');
  assert.ok(block.playerIds.includes('T1-p13'), '老將應在交易區塊');
  assert.ok(block.playerIds.includes('T1-p7'), '到期約應在交易區塊');
  assert.ok(!block.playerIds.includes('T1-p0'), '核心不應在交易區塊');
  assert.ok(!block.playerIds.includes('T1-p1'), '核心不應在交易區塊');
  void t1;
});

// ------------------------------------------------------------------ AI 主動提案

test('AI 主動提案：互補需求時提案、頻率上限內不再提案', () => {
  const { league } = buildComplementaryLeague();
  const first = maybeProposeTradeToPlayer(league, 'A', TRADE_AI_DATE, createRng(7));
  assert.ok(first, '互補需求時應有主動提案');
  assert.equal(validateTrade(league, first!.proposal, TRADE_AI_DATE).ok, true);
  assert.ok(first!.explanation.length > 0);
  assert.equal(first!.proposal.toTeamId, 'A');
  // 全聯盟 30 天內已有提案，第二次不提案
  const second = maybeProposeTradeToPlayer(league, 'A', TRADE_AI_DATE, createRng(8));
  assert.equal(second, null);
  assert.equal(league.aiTradeProposalLog?.length, 1);
  // 31 天後可再提案
  const later = maybeProposeTradeToPlayer(league, 'A', '2027-07-16', createRng(9));
  assert.ok(later, '冷卻期過後可再提案');
});

// ------------------------------------------------------------------ AI 對 AI

test('AI 對 AI 交易通過 AI-AI 門檻（2%）：機會雙方盈餘皆 ≥2%，執行後寫入異動', () => {
  const { league } = buildComplementaryLeague();
  const opps = findAiTradeOpportunities(league, TRADE_AI_DATE, createRng(7));
  assert.ok(opps.length >= 1, '互補聯盟應有 AI 對 AI 交易機會');
  for (const o of opps) {
    assert.ok(o.surplusForFrom >= BALANCE.tradeAi.aiTradeAiAcceptSurplusPct, `A 方盈餘 ${(o.surplusForFrom * 100).toFixed(1)}% 應 ≥2%（AI-AI 門檻）`);
    assert.ok(o.surplusForTo >= BALANCE.tradeAi.aiTradeAiAcceptSurplusPct, `B 方盈餘 ${(o.surplusForTo * 100).toFixed(1)}% 應 ≥2%（AI-AI 門檻）`);
  }
  const before = league.transactions.length;
  const res = runAiTrades(league, TRADE_AI_DATE, createRng(7), { chance: 1 });
  assert.ok(res.executed.length >= 1, '強制執行時至少成交一筆');
  assert.equal(res.transactions.length, res.executed.length);
  assert.equal(league.transactions.length, before + res.executed.length);
  assert.ok(league.transactions.some((t) => t.type === 'trade'), '異動應有交易紀錄');
  // 成交後球員真的換隊了
  const moved = league.players.find((p) => p.id === 'A-p2')!;
  assert.equal(moved.teamId, 'B');
});

// ------------------------------------------------------------------ 交易後裁員死錢

test('交易後立即裁掉仍有死錢：全額剩餘保障薪資計入死錢', () => {
  const { league, t2 } = buildTwoTeamLeague();
  const res = applyTrade(league, proposal({
    fromPlayers: ['T1-p1'], toPlayers: ['T2-p3', 'T2-p4', 'T2-p5'],
  }), TRADE_AI_DATE);
  assert.equal(res.ok, true);
  const acquired = league.players.find((p) => p.id === 'T1-p1')!;
  assert.equal(acquired.teamId, 'T2');
  const before = teamPayroll(t2, league.players, league.currentSeason, league.contracts);
  const waive = waivePlayer(league, 'T1-p1', { date: TRADE_AI_DATE, viaWaivers: false });
  assert.equal(waive.ok, true);
  // 88 明星 $41M×2 年，全額剩餘保障薪資 $82M 變死錢（分 2 年認列，每年 $41M）
  assert.equal(waive.deadMoneyTotal, 82_000_000);
  assert.equal(waive.deadMoneyPerYear, 41_000_000);
  assert.equal(waive.deadMoneySeasons, 2);
  const after = teamPayroll(t2, league.players, league.currentSeason, league.contracts);
  // 當季認列 $41M 死錢：裁員拿掉 $41M 年薪、卻認列 $41M 死錢，總薪資完全沒降
  assert.equal(after.deadMoney, before.deadMoney + 41_000_000);
  assert.equal(after.payroll, before.payroll);
});

// ------------------------------------------------------------------ 存檔序列化

test('交易疲勞可序列化進存檔：round-trip 後疲勞不變', () => {
  const { league } = buildTwoTeamLeague();
  recordProposal(league, 'T1', 'T2', TRADE_AI_DATE, 'rejected');
  recordProposal(league, 'T1', 'T2', TRADE_AI_DATE, 'rejected');
  const json = serializeLeague(league);
  const back = deserializeLeague(json);
  const f = fatigueFor(back, 'T1', 'T2', TRADE_AI_DATE);
  assert.equal(f.proposals, 2);
  assert.equal(f.consecutiveRejections, 2);
  assert.ok(Math.abs(f.thresholdBonusPct - 0.06) < 1e-9);
});
