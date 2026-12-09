/** 階段 4 單元測試：談判。跑法：node --test tests/negotiation.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import {
  NEGOTIATION_COOLDOWN_DAYS,
  extensionDemand,
  negotiateExtension,
  negotiationCooldownUntil,
  negotiationSeasonLabel,
  negotiationSeasonLabelForYear,
  proposeOffer,
  signTenDayContract,
  signTwoWayContract,
  __clearNegotiationStateForTests,
} from '../src/lib/negotiation.ts';
import { minimumSalaryForSeason } from '../src/lib/salary.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

function buildLeague() {
  const fa = mkPlayer('fa-1', null, { overall: 78, age: 26, pool: 'freeAgent' });
  const t1 = mkTeam('T1', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [fa], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  return { league, t1, t2, fa };
}

test('proposeOffer：年限與年薪陣列不符、漲幅超標、中產超額皆以繁中說明違規', () => {
  const { league } = buildLeague();
  const badLength = proposeOffer(league, {
    playerId: 'fa-1', teamId: 'T1', years: 3,
    annualSalaries: [10_000_000, 10_500_000], exception: 'capSpace',
  });
  assert.equal(badLength.ok, false);
  assert.ok(badLength.violations.some((v) => v.includes('年薪陣列長度')), badLength.violations.join('；'));

  const badRaise = proposeOffer(league, {
    playerId: 'fa-1', teamId: 'T1', years: 2,
    annualSalaries: [10_000_000, 12_000_000], exception: 'capSpace',
  });
  assert.equal(badRaise.ok, false);
  assert.ok(badRaise.violations.some((v) => v.includes('加薪超過上限')), badRaise.violations.join('；'));

  const overMle = proposeOffer(league, {
    playerId: 'fa-1', teamId: 'T2', years: 2,
    annualSalaries: [16_000_000, 16_800_000], exception: 'fullMLE',
  });
  assert.equal(overMle.ok, false);
  assert.ok(overMle.violations.some((v) => v.includes('全額中產額度不足')), overMle.violations.join('；'));

  const good = proposeOffer(league, {
    playerId: 'fa-1', teamId: 'T1', years: 2,
    annualSalaries: [10_000_000, 10_500_000], exception: 'capSpace',
  });
  assert.equal(good.ok, true, good.violations.join('；'));
  assert.ok(good.offer);
  __clearNegotiationStateForTests(league);
});

test('續約談判：只有合約最後一季能談；低報價破裂進冷卻期，高報價接受', () => {
  const { league, t1 } = buildLeague();
  const star = mkPlayer('t1-star', 'T1', { overall: 86, age: 27, yearsInTeam: 4, satisfaction: 80 });
  league.players.push(star);
  t1.rosterIds.push(star.id);
  const contract = mkContract(league, star, 'T1', [20_000_000, 21_000_000], { yearsRemaining: 2 });
  // 還剩 2 年 → 不能談
  const tooEarly = negotiateExtension(league, star.id, {
    years: 3, annualSalaries: [30_000_000, 31_500_000, 33_075_000], exception: 'bird',
  });
  assert.equal(tooEarly.accepted, false);
  assert.ok(tooEarly.violations.some((v) => v.includes('最後一季')), tooEarly.violations.join('；'));
  // 改為最後一季
  (contract as unknown as Record<string, unknown>).yearsRemaining = 1;
  const demand = extensionDemand(league, star);
  assert.ok(demand.askingAvg > 0);
  // 低報價 → 破裂＋冷卻期
  const low = negotiateExtension(league, star.id, {
    years: 3, annualSalaries: [10_000_000, 10_500_000, 11_025_000], exception: 'bird',
  });
  assert.equal(low.accepted, false);
  assert.ok(low.cooldownUntil, '破裂應進入冷卻期');
  assert.ok(negotiationCooldownUntil(league, star.id) !== null);
  // 冷卻期內再談 → 被拒
  const duringCool = negotiateExtension(league, star.id, {
    years: 3, annualSalaries: [40_000_000, 42_000_000, 44_100_000], exception: 'bird',
  });
  assert.equal(duringCool.accepted, false);
  assert.ok(duringCool.violations.some((v) => v.includes('冷卻期')), duringCool.violations.join('；'));
  // 推進日期過冷卻期（直接改 currentDate 模擬時間經過）
  league.season.currentDate = '2027-06-30'; // 原 2027-06-15＋7 天＝06-22，06-30 已過
  assert.equal(negotiationCooldownUntil(league, star.id), null);
  // 高報價 → 接受，舊合約被取代、異動有 extension 紀錄
  const high = negotiateExtension(league, star.id, {
    years: 3, annualSalaries: [40_000_000, 42_000_000, 44_100_000], exception: 'bird',
  });
  assert.equal(high.accepted, true, high.violations.join('；'));
  assert.ok(high.contract);
  assert.ok(league.transactions.some((t) => t.type === 'extension' && t.playerIds.includes(star.id)));
  __clearNegotiationStateForTests(league);
});

test('續約要價（簡化版士氣）：戰績差、滿意度低會提高要價並列出因素', () => {
  const { league, t2 } = buildLeague();
  const unhappy = mkPlayer('t2-unhappy', 'T2', {
    overall: 80, age: 26, yearsInTeam: 3, satisfaction: 30, targetMinutes: 35,
  });
  league.players.push(unhappy);
  t2.rosterIds.push(unhappy.id);
  mkContract(league, unhappy, 'T2', [12_000_000], { yearsRemaining: 1 });
  const demand = extensionDemand(league, unhappy);
  assert.ok(demand.factors.some((f) => f.includes('戰績')), demand.factors.join('；'));
  assert.ok(demand.factors.some((f) => f.includes('滿意度')), demand.factors.join('；'));
  // 同條件但戰績好、滿意度高的球員要價較低
  const { league: league2, t1 } = buildLeague();
  const happy = mkPlayer('t1-happy', 'T1', {
    overall: 80, age: 26, yearsInTeam: 3, satisfaction: 90, targetMinutes: 25,
  });
  league2.players.push(happy);
  t1.rosterIds.push(happy.id);
  mkContract(league2, happy, 'T1', [12_000_000], { yearsRemaining: 1 });
  const demand2 = extensionDemand(league2, happy);
  assert.ok(demand.askingAvg > demand2.askingAvg, `${demand.askingAvg} 應 > ${demand2.askingAvg}`);
  __clearNegotiationStateForTests(league);
  __clearNegotiationStateForTests(league2);
});

test('10 天合約：金額＝當季底薪 ×10/177，每隊每季最多 2 張', () => {
  const { league, t1 } = buildLeague();
  // 騰出名單空間：T1 目前 14 人，10 天合約佔 1 人名額，仍可簽
  const fa = mkPlayer('fa-tenday', null, { overall: 68, age: 24, pool: 'freeAgent' });
  league.players.push(fa);
  const first = signTenDayContract(league, 'T1', fa.id);
  assert.equal(first.ok, true, first.violations.join('；'));
  // 階段 5 修正回合：底薪按當季表（minimumSalaryForSeason，取整到千位），
  // 不再沿用 2026 年表——2026-27 年資 5 年底薪 $2,846,000（表值 $2,845,883
  // 取整），10 天約 $160,791；2027-28 起隨薪資帽成長（約 7%/年）。
  const expected = Math.round((minimumSalaryForSeason(5, league.currentSeason) / 177) * 10); // 年齡 24 → 年資 5
  assert.equal(first.contract!.annualSalaries[0], expected);
  assert.equal(first.contract!.type, 'tenDay');
  assert.ok(t1.rosterIds.includes(fa.id));
  // 裁掉後再簽第 2 張（模擬合約到期：直接把球員移回 pool）
  fa.teamId = null;
  fa.pool = 'freeAgent';
  t1.rosterIds = t1.rosterIds.filter((id) => id !== fa.id);
  league.contracts = (league.contracts ?? []).filter((c) => c.playerId !== fa.id);
  const second = signTenDayContract(league, 'T1', fa.id);
  assert.equal(second.ok, true, second.violations.join('；'));
  // 第 3 張應被拒
  fa.teamId = null;
  fa.pool = 'freeAgent';
  t1.rosterIds = t1.rosterIds.filter((id) => id !== fa.id);
  league.contracts = (league.contracts ?? []).filter((c) => c.playerId !== fa.id);
  const third = signTenDayContract(league, 'T1', fa.id);
  assert.equal(third.ok, false);
  assert.ok(third.violations.some((v) => v.includes('2 張')), third.violations.join('；'));
  __clearNegotiationStateForTests(league);
});

test('雙向合約：年薪 678,882（2026-27 官方值）、不佔 15 人名單、上限 3 人', () => {
  const { league, t1 } = buildLeague();
  assert.equal(BALANCE.salary.twoWaySalary, 678_882);
  const players = [1, 2, 3, 4].map((i) => {
    const p = mkPlayer(`fa-tw-${i}`, null, { overall: 62, age: 21, pool: 'gLeague' });
    league.players.push(p);
    return p;
  });
  for (let i = 0; i < 3; i++) {
    const r = signTwoWayContract(league, 'T1', players[i].id);
    assert.equal(r.ok, true, r.violations.join('；'));
    assert.equal(r.contract!.type, 'twoWay');
    assert.equal(r.contract!.annualSalaries[0], 678_882);
  }
  assert.equal(t1.twoWayIds.length, 3);
  assert.equal(t1.rosterIds.length, 14, '雙向合約不佔標準名單');
  const fourth = signTwoWayContract(league, 'T1', players[3].id);
  assert.equal(fourth.ok, false);
  assert.ok(fourth.violations.some((v) => v.includes('雙向名額已滿')), fourth.violations.join('；'));
  __clearNegotiationStateForTests(league);
});

test('冷卻期常數：7 天（待移入 BALANCE.salary，見 negotiation.ts）', () => {
  assert.equal(NEGOTIATION_COOLDOWN_DAYS, 7);
});

test('續約談判原因：拒絕與接受皆回傳 decisionReason（結構化欄位，不含確切數字）', () => {
  const { league, t2 } = buildLeague();
  // T2 戰績差（20 勝），要價因素含「戰績不佳」，拒絕原因應點出主因
  const star = mkPlayer('t2-star2', 'T2', { overall: 86, age: 27, yearsInTeam: 4, satisfaction: 80 });
  league.players.push(star);
  t2.rosterIds.push(star.id);
  mkContract(league, star, 'T2', [20_000_000, 21_000_000], { yearsRemaining: 1 });
  const low = negotiateExtension(league, star.id, {
    years: 3, annualSalaries: [10_000_000, 10_500_000, 11_025_000], exception: 'bird',
  });
  assert.equal(low.accepted, false);
  assert.equal(low.decisionReason.code, 'belowAsking');
  assert.ok(low.decisionReason.text.includes('報價低於要價'), low.decisionReason.text);
  assert.ok(low.decisionReason.text.includes('戰績不佳'), low.decisionReason.text);
  assert.ok(!/\d/.test(low.decisionReason.text), `原因不得含數字：${low.decisionReason.text}`);
  assert.ok(low.cooldownUntil, '破裂應進入冷卻期');
  // 過冷卻期後高報價接受
  league.season.currentDate = '2027-06-30';
  const high = negotiateExtension(league, star.id, {
    years: 3, annualSalaries: [40_000_000, 42_000_000, 44_100_000], exception: 'bird',
  });
  assert.equal(high.accepted, true, high.violations.join('；'));
  assert.equal(high.decisionReason.code, 'accepted');
  assert.ok(high.decisionReason.text.includes('接受續約'), high.decisionReason.text);
  assert.ok(!/\d/.test(high.decisionReason.text), `原因不得含數字：${high.decisionReason.text}`);
  __clearNegotiationStateForTests(league);
});

test('續約談判原因：未到最後一季／冷卻期內亦回傳 decisionReason', () => {
  const { league, t1 } = buildLeague();
  const star = mkPlayer('t1-star3', 'T1', { overall: 86, age: 27, yearsInTeam: 4, satisfaction: 80 });
  league.players.push(star);
  t1.rosterIds.push(star.id);
  mkContract(league, star, 'T1', [20_000_000, 21_000_000], { yearsRemaining: 2 });
  const tooEarly = negotiateExtension(league, star.id, {
    years: 3, annualSalaries: [40_000_000, 42_000_000, 44_100_000], exception: 'bird',
  });
  assert.equal(tooEarly.accepted, false);
  assert.equal(tooEarly.decisionReason.code, 'notEligible');
  __clearNegotiationStateForTests(league);
});

// ------------------------------------------------------------------ 階段 6 前置修復：談判視窗標題賽季標籤
// 標籤寫的是「這次談判的合約首年屬於哪個賽季」（upcomingSeasonLabel）：
// 休賽期（換季前，currentSeason 仍指剛結束的賽季）為即將開始的賽季；
// 例行賽期間與換季後（preseason）為當季。
// 舊版測試曾以 phase='offseason'＋currentSeason=2027 的聯盟斷言 '2027-28'，
// 並稱之為「換季後」——但真實流程換季後 phase 為 'preseason'，
// phase='offseason'＋currentSeason=2027 是 2028 年休賽期（換季前），
// 正確標籤應為 '2028-29'；舊斷言編碼的正是本次修復的 bug。
test('談判視窗標題賽季標籤：休賽期為即將開始的賽季，例行賽／換季後為當季', () => {
  // 純函式版
  assert.equal(negotiationSeasonLabelForYear(2026), '2026-27');
  assert.equal(negotiationSeasonLabelForYear(2027), '2027-28');
  assert.equal(negotiationSeasonLabelForYear(2028), '2028-29');
  // 例行賽期間：2026 賽季 → 2026-27
  const league2026 = mkLeague([], [], { seasonYear: 2026, phase: 'regular', currentDate: '2027-01-15' });
  assert.equal(negotiationSeasonLabel(league2026), '2026-27');
  // 2027 年休賽期（換季前：currentSeason=2026、phase='offseason'）→ 2027-28
  const league2027off = mkLeague([], [], { seasonYear: 2026, phase: 'offseason', currentDate: '2027-06-15' });
  assert.equal(league2027off.currentSeason, 2026);
  assert.equal(negotiationSeasonLabel(league2027off), '2027-28');
  assert.notEqual(negotiationSeasonLabel(league2027off), '2026-27');
  // 2028 年休賽期（換季前：currentSeason=2027、phase='offseason'）→ 2028-29
  const league2028off = mkLeague([], [], { seasonYear: 2027, phase: 'offseason', currentDate: '2028-06-15' });
  assert.equal(league2028off.currentSeason, 2027);
  assert.equal(negotiationSeasonLabel(league2028off), '2028-29');
  assert.notEqual(negotiationSeasonLabel(league2028off), '2027-28');
  // 換季後（currentSeason 已為新賽季、phase='preseason'）→ 當季標籤
  const league2027pre = mkLeague([], [], { seasonYear: 2027, phase: 'preseason', currentDate: '2027-10-01' });
  assert.equal(negotiationSeasonLabel(league2027pre), '2027-28');
  // 例行賽期間不受影響：2027-28 例行賽 → 2027-28
  const league2027reg = mkLeague([], [], { seasonYear: 2027, phase: 'regular', currentDate: '2028-01-15' });
  assert.equal(negotiationSeasonLabel(league2027reg), '2027-28');
});
