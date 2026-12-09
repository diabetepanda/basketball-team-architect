/**
 * 階段 5 修正回合：名單上限測試。
 * 覆蓋任務書的三項單元測試：
 * - 交易後超上限被擋（例行賽 1 換 2／2 換 1 低於下限，validateTrade／
 *   proposeTrade／evaluateOffer 同一套入口）；
 * - 開季強制裁員到 15 人（enforceOpeningDayRosters，含雙向超編與玩家球隊）；
 * - 讓渡中不進自由球員名單（waive 後 pool 隱藏、市場登記移除，期滿才回市場）。
 * 另覆蓋：休賽期交易後自動裁員（applyTrade）、雙向認領歸位、10 天約當季底薪、
 * standardRosterIssues 依階段取上限、雙向超編球隊的交易驗證、advanceDay 開幕日裁員。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { validateTrade, applyTrade, type TradeProposal } from '../src/lib/trade.ts';
import { proposeTrade } from '../src/lib/tradeFlow.ts';
import { evaluateOffer } from '../src/lib/tradeAi.ts';
import { enforceOpeningDayRosters } from '../src/lib/offseason.ts';
import {
  createFreeAgencyState,
  listUnsignedFreeAgents,
  signPlayerFromOffer,
  submitOffer,
  __clearFreeAgencyStateForTests,
} from '../src/lib/freeAgency.ts';
import {
  claimOffWaivers,
  describeWaiverStatus,
  getWaiverOutcome,
  resolveWaivers,
  waivePlayer,
  waiverStatus,
  __clearWaiverStateForTests,
} from '../src/lib/waivers.ts';
import { signTenDayContract, signTwoWayContract } from '../src/lib/negotiation.ts';
import { minimumSalaryForSeason } from '../src/lib/salary.ts';
import { standardCountOf } from '../src/lib/personnelUtil.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { advanceDay } from '../src/lib/seasonFlow.ts';
import type { Player } from '../src/types.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';
import { buildTwoTeamLeague } from './tradeAi-helpers.ts';

function proposal(fromPlayers: string[], toPlayers: string[]): TradeProposal {
  return {
    fromTeamId: 'T1',
    toTeamId: 'T2',
    fromPlayers,
    toPlayers,
    fromPicks: [],
    toPicks: [],
    fromTpeId: null,
    toTpeId: null,
  };
}

/** T1／T2 各 15 人、薪資貼近期望帶的雙隊聯盟（見 tradeAi-helpers）。 */
function twoTeam(opts: { phase?: 'regular' | 'offseason'; date?: string } = {}) {
  return buildTwoTeamLeague(opts);
}

test('交易後超上限被擋：例行賽 1 換 2，validateTrade／proposeTrade／evaluateOffer 皆拒絕', () => {
  const { league } = twoTeam({ phase: 'regular', date: '2027-01-15' });
  // T1 送 1 人（$8M）、收 2 人（$8M＋$8M）：薪資配平通過，只剩名單 15→16 違規。
  const p = proposal(['T1-p6'], ['T2-p6', 'T2-p7']);
  const v = validateTrade(league, p, '2027-01-15');
  assert.equal(v.ok, false, '例行賽 1 換 2（15→16 人）應被擋');
  assert.ok(v.violations.some((x) => x.includes('名單限制')), `違規應提到名單限制：${v.violations.join('；')}`);
  assert.ok(v.violations.some((x) => x.includes('16 人')), `違規應寫明交易後人數：${v.violations.join('；')}`);
  const flow = proposeTrade(league, p, '2027-01-15');
  assert.equal(flow.decision, 'rejected');
  assert.ok(flow.reasons.some((x) => x.includes('名單限制')));
  const ev = evaluateOffer(league, p, '2027-01-15');
  assert.equal(ev.decision, 'reject');
  assert.ok(ev.reasons.some((r) => r.includes('規則')), `AI 拒絕原因應提到規則：${ev.reasons.join('；')}`);
  // 名單未變動（拒絕不動任何狀態）
  assert.equal(standardCountOf(league.teams[0]!), 15);
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('交易後低於下限被擋：例行賽 2 換 1，14 人隊掉到 13 人', () => {
  const { league, t1, t2 } = twoTeam({ phase: 'regular', date: '2027-01-15' });
  // 兩隊各裁 1 人到 14 人（T2 再裁 1 人到 13 人，收 2 人後回到 14 人、不違規）
  assert.equal(waivePlayer(league, 'T1-p14', { viaWaivers: false, date: '2027-01-15' }).ok, true);
  assert.equal(waivePlayer(league, 'T2-p13', { viaWaivers: false, date: '2027-01-15' }).ok, true);
  assert.equal(waivePlayer(league, 'T2-p14', { viaWaivers: false, date: '2027-01-15' }).ok, true);
  assert.equal(standardCountOf(t1), 14);
  assert.equal(standardCountOf(t2), 13);
  // T1 送 2 人（$8M＋$8M）、收 1 人（$8M）：薪資配平通過，T1 14→13 人違規。
  const p = proposal(['T1-p5', 'T1-p6'], ['T2-p5']);
  const v = validateTrade(league, p, '2027-01-15');
  assert.equal(v.ok, false, '例行賽 2 換 1（14→13 人）應被擋');
  assert.ok(v.violations.some((x) => x.includes('低於下限')), `違規應提到低於下限：${v.violations.join('；')}`);
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('休賽期交易上限 21 人，但 applyTrade 成交後自動裁員回 15 人', () => {
  const { league, t1, t2 } = twoTeam(); // 預設休賽期 2027-06-15
  // T1 送 1 人（$41M）、收 2 人（$31M＋$2M＝$33M）：薪資配平雙向通過
  // （T1 收 $33M ≤ 125%×$41M；T2 收 $41M ≤ 125%×$33M＋$25 萬＝$41.5M），
  // 休賽期上限 21 人，驗證通過。
  const p2 = proposal(['T1-p1'], ['T2-p1', 'T2-p14']);
  assert.equal(validateTrade(league, p2, '2027-06-15').ok, true, validateTrade(league, p2, '2027-06-15').violations.join('；'));
  const res = applyTrade(league, p2, '2027-06-15');
  assert.equal(res.ok, true, res.violations.join('；'));
  // T1：15－1＋2＝16 人 → 自動裁員 1 人回 15 人；T2：15－2＋1＝14 人，不裁——
  // 但讓渡結算時 T2 可能認領被裁者（休賽期上限 21 人），故 T2 標準名單為
  // 14–16 人皆合法，只斷言不超過休賽期上限。
  assert.equal(standardCountOf(t1), 15, 'T1 交易後應自動裁員回 15 人');
  assert.ok(standardCountOf(t2) >= 14 && standardCountOf(t2) <= 21, `T2 標準名單應在 14–21 人，實際 ${standardCountOf(t2)} 人`);
  assert.equal(res.autoWaived.length, 1, '應回報 1 名自動裁員');
  assert.ok(res.autoWaived.every((w) => w.teamId === 'T1'));
  assert.ok(res.transaction!.description.includes('裁員計畫'), `交易紀錄應註明自動裁員：${res.transaction!.description}`);
  // 被裁者有讓渡結果（被認領或期滿進自由球員市場），且 T1 死錢增加。
  for (const w of res.autoWaived) {
    const outcome = getWaiverOutcome(league, w.playerId);
    assert.ok(outcome, `${w.playerId} 應有讓渡期滿結果`);
    assert.ok(outcome!.outcome === 'claimed' || outcome!.outcome === 'freeAgent');
  }
  const t1Dead = (t1 as unknown as { deadMoney: Array<{ amount: number }> }).deadMoney ?? [];
  assert.ok(t1Dead.length > 0, '自動裁員應產生死錢');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('開季強制裁員：16 人隊與雙向 4 人隊（含玩家球隊）皆裁回上限', () => {
  const t1ps = Array.from({ length: 16 }, (_, i) => mkPlayer(`T1-p${i}`, 'T1', { overall: 70, age: 25, yearsInTeam: 1 }));
  const t2ps = Array.from({ length: 14 }, (_, i) => mkPlayer(`T2-p${i}`, 'T2', { overall: 70, age: 25, yearsInTeam: 1 }));
  const tw = Array.from({ length: 4 }, (_, i) => mkPlayer(`T2-tw${i}`, 'T2', { overall: 65, age: 22 }));
  const t1 = mkTeam('T1', t1ps);
  const t2 = mkTeam('T2', [...t2ps, ...tw]);
  t2.twoWayIds = tw.map((p) => p.id);
  // 雙向球員不佔 rosterIds（buildLeagueFromRoster 的同一規則）。
  t2.rosterIds = t2ps.map((p) => p.id);
  const league = mkLeague([t1, t2], [...t1ps, ...t2ps, ...tw], { userTeamId: 'T1', phase: 'regular', currentDate: '2026-10-20' });
  for (const p of [...t1ps, ...t2ps]) mkContract(league, p, p.teamId!, [1_270_000], { yearsRemaining: 2 });
  for (const p of tw) mkContract(league, p, 'T2', [678_882], { yearsRemaining: 2, type: 'twoWay' });
  const r = enforceOpeningDayRosters(league, { date: '2026-10-20' });
  assert.equal(standardCountOf(t1), 15, 'T1（玩家球隊）16 人應裁到 15 人');
  // T2 標準名單 14 人不裁；但讓渡結算時 T2 可能認領 T1 被裁者（T2 薪資空間
  // 充足），故為 14 或 15 人皆合法。
  assert.ok(standardCountOf(t2) >= 14 && standardCountOf(t2) <= 15, `T2 標準名單應在 14–15 人，實際 ${standardCountOf(t2)} 人`);
  assert.equal(t2.twoWayIds.length, 3, 'T2 雙向 4 人應裁到 3 人');
  assert.equal(r.waived.length, 2, '共裁 2 人（T1 標準 1 人、T2 雙向 1 人）');
  assert.deepEqual(r.stillOver, [], '裁員後不應仍有超編');
  assert.deepEqual(r.belowMin, [], '裁員後不應有低於下限');
  // 裁員寫進異動紀錄與死錢（T1 被裁者為 Overall 最低／死錢最少者）。
  assert.ok(league.transactions.some((t) => t.type === 'waive' && t.teamIds.includes('T1')));
  assert.ok(league.transactions.some((t) => t.type === 'waive' && t.teamIds.includes('T2')));
  const t1Dead = (t1 as unknown as { deadMoney: Array<{ amount: number }> }).deadMoney ?? [];
  assert.ok(t1Dead.length > 0, 'T1 應有裁員死錢');
  // 冪等：再呼叫一次不做任何事。
  const r2 = enforceOpeningDayRosters(league, { date: '2026-10-20' });
  assert.equal(r2.waived.length, 0, '名單已合法時應為空操作');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('讓渡中不進自由球員名單：期滿無人認領才變自由球員', () => {
  const { league, t1 } = twoTeam(); // 休賽期
  const rng = createRng(7);
  // 先騰出名額：裁 1 人（直接進市場），再簽 1 名自由球員進 T1。
  assert.equal(waivePlayer(league, 'T1-p14', { viaWaivers: false, date: '2027-06-15' }).ok, true);
  const fa = mkPlayer('fa-waive-test', null, { overall: 68, age: 24, pool: 'freeAgent' });
  league.players.push(fa);
  const state = createFreeAgencyState(league, { rng });
  const offer = {
    playerId: fa.id, teamId: 'T1', years: 1,
    annualSalaries: [minimumSalaryForSeason(5, league.currentSeason)], exception: 'minimum' as const,
  };
  assert.equal(submitOffer(state, league, offer).ok, true);
  assert.equal(signPlayerFromOffer(state, league, fa.id, offer).ok, true);
  assert.equal(standardCountOf(t1), 15);
  // 裁掉剛簽下的球員（走讓渡，2 天期）。
  const waived = waivePlayer(league, fa.id, { viaWaivers: true, date: '2027-06-15' });
  assert.equal(waived.ok, true);
  const st = waiverStatus(league, fa.id);
  assert.equal(st.onWaivers, true);
  assert.equal(st.daysRemaining, 2);
  assert.equal(describeWaiverStatus(league, fa.id), '讓渡中（剩 2 天，截止 2027-06-17）');
  // 讓渡期間：pool 隱藏、市場登記移除——查詢不到、報價被拒。
  assert.equal(fa.pool, undefined, '讓渡期間 pool 應隱藏');
  assert.equal(state.players[fa.id], undefined, '讓渡期間市場登記應移除');
  assert.ok(!listUnsignedFreeAgents(state, league).some((r) => r.player.id === fa.id), '讓渡中不應出現在自由球員查詢');
  const reOffer = submitOffer(state, league, offer);
  assert.equal(reOffer.ok, false);
  assert.ok(reOffer.violations.some((v) => v.includes('不在自由球員市場內')));
  // 讓渡期滿（＋3 天）無人認領：回到自由球員市場。
  const cleared = resolveWaivers(league, { date: '2027-06-18', rng });
  assert.ok(cleared.includes(fa.id));
  assert.equal(fa.pool, 'freeAgent');
  assert.ok(state.players[fa.id], '期滿後市場登記應恢復');
  assert.ok(listUnsignedFreeAgents(state, league).some((r) => r.player.id === fa.id), '期滿後應出現在自由球員查詢');
  assert.equal(getWaiverOutcome(league, fa.id)?.outcome, 'freeAgent');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('雙向認領進雙向名單：不佔標準名額', () => {
  const { league, t1, t2 } = twoTeam(); // 休賽期，兩隊皆 15 人標準、0 雙向
  const fa = mkPlayer('fa-tw', null, { overall: 65, age: 22, pool: 'freeAgent' });
  league.players.push(fa);
  const signed = signTwoWayContract(league, 'T1', fa.id);
  assert.equal(signed.ok, true, signed.violations.join('；'));
  assert.equal(t1.twoWayIds.length, 1);
  const waived = waivePlayer(league, fa.id, { viaWaivers: true, date: '2027-06-15' });
  assert.equal(waived.ok, true);
  // T2 以底薪例外認領（首年 $678,882 ≤ 底薪）。
  const claimed = claimOffWaivers(league, 'T2', fa.id, { exception: 'minimum', date: '2027-06-15' });
  assert.equal(claimed.ok, true, claimed.violations.join('；'));
  assert.ok(t2.twoWayIds.includes(fa.id), '雙向認領應進雙向名單');
  assert.ok(!t2.rosterIds.includes(fa.id), '雙向認領不應進標準名單');
  assert.equal(standardCountOf(t2), 15, '標準名單人數不變');
  assert.equal(getWaiverOutcome(league, fa.id)?.outcome, 'claimed');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('10 天合約：2027 賽季底薪按當季表（非 2026 年表）', () => {
  const t1 = mkTeam('T1', [], { wins: 41, losses: 41 });
  const t2 = mkTeam('T2', [], { wins: 41, losses: 41 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1', seasonYear: 2027, phase: 'regular', currentDate: '2028-01-15' });
  fillRoster(league, t1, 14, 74);
  const fa = mkPlayer('fa-tenday-27', null, { overall: 68, age: 24, pool: 'freeAgent' });
  league.players.push(fa);
  const res = signTenDayContract(league, 'T1', fa.id);
  assert.equal(res.ok, true, res.violations.join('；'));
  // 年齡 24 → 年資 5；2027-28 年資 5 年底薪 $3,045,000（2026 年表 $2,845,883
  // 取整 $2,846,000 會算出 $160,791），10 天約應為 $172,034。
  const expected2027 = Math.round((minimumSalaryForSeason(5, 2027) / 177) * 10);
  assert.equal(expected2027, 172034);
  assert.equal(res.contract!.annualSalaries[0], expected2027);
  assert.notEqual(res.contract!.annualSalaries[0], 160791, '不應沿用 2026 年表金額');
});

test('standardRosterIssues 依階段取上限：例行賽 15 人隊簽第 16 人被拒', () => {
  const { league } = twoTeam({ phase: 'regular', date: '2027-01-15' });
  const fa = mkPlayer('fa-full', null, { overall: 68, age: 24, pool: 'freeAgent' });
  league.players.push(fa);
  const state = createFreeAgencyState(league, { rng: createRng(3) });
  const offer = {
    playerId: fa.id, teamId: 'T1', years: 1,
    annualSalaries: [minimumSalaryForSeason(5, league.currentSeason)], exception: 'minimum' as const,
  };
  const r = submitOffer(state, league, offer);
  assert.equal(r.ok, false, '例行賽 15 人隊簽第 16 人應被拒');
  assert.ok(r.violations.some((v) => v.includes('名單')), `違規應提到名單：${r.violations.join('；')}`);
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('雙向超編球隊的交易驗證：4 雙向時無辜交易亦被擋，開季裁員後放行', () => {
  const { league, t1 } = twoTeam({ phase: 'regular', date: '2027-01-15' });
  // T1 雙向補到 4 人（開局資料 MEM 現況）。
  for (let i = 0; i < 4; i++) {
    const p = mkPlayer(`T1-tw${i}`, 'T1', { overall: 65, age: 22 });
    league.players.push(p);
    t1.twoWayIds.push(p.id);
    mkContract(league, p, 'T1', [678_882], { yearsRemaining: 2, type: 'twoWay' });
  }
  assert.equal(t1.twoWayIds.length, 4);
  // 1 換 1（名單人數不變）仍被擋：雙向 4 人本身已違規。
  const p = proposal(['T1-p6'], ['T2-p6']);
  const v = validateTrade(league, p, '2027-01-15');
  assert.equal(v.ok, false);
  assert.ok(v.violations.some((x) => x.includes('雙向合約')), `違規應提到雙向合約：${v.violations.join('；')}`);
  // 開季強制裁員把雙向裁回 3 人後，同一筆交易驗證通過。
  const r = enforceOpeningDayRosters(league, { date: '2027-01-15' });
  assert.equal(r.waived.length, 1);
  assert.equal(t1.twoWayIds.length, 3);
  const v2 = validateTrade(league, p, '2027-01-15');
  assert.equal(v2.ok, true, v2.violations.join('；'));
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('advanceDay 開幕日：MIL／LAC 16 人與 MEM 雙向 4 人在第一天開打前裁回上限', () => {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
  // 開局現況：MIL／LAC 標準 16 人、MEM 雙向 4 人。
  const mil = league.teams.find((t) => t.id === 'MIL')!;
  const lac = league.teams.find((t) => t.id === 'LAC')!;
  const mem = league.teams.find((t) => t.id === 'MEM')!;
  assert.equal(standardCountOf(mil), 16);
  assert.equal(standardCountOf(lac), 16);
  assert.equal(mem.twoWayIds.length, 4);
  assert.equal(league.season.currentDate, '2026-10-20', '開季前一天');
  const r = advanceDay(league, createRng(1));
  assert.ok(r.openingDayTrim, '開幕日應回報開季強制裁員結果');
  assert.equal(r.openingDayTrim!.waived.length, 3, '應裁 3 人（MIL／LAC 各 1、MEM 雙向 1）');
  assert.equal(standardCountOf(mil), 15);
  assert.equal(standardCountOf(lac), 15);
  assert.equal(mem.twoWayIds.length, 3);
  assert.deepEqual(r.openingDayTrim!.stillOver, [], '裁員後不應仍有超編');
  // buildLeagueFromRoster 不產生賽程（league.games 為空、seasonStart 未定義），
  // 開幕日無比賽可打是資料現況——本測試只驗證開幕日裁員與日期推進；
  // 整季比賽流程由既有 seasonFlow／runSeason 測試覆蓋。
  assert.equal(r.pauseReason, null, '開幕日推進不應暫停');
  assert.equal(league.season.currentDate, '2026-10-21');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('休賽期交易驗證仍用 21 人上限：15 人隊 1 換 2 合法', () => {
  const { league } = twoTeam(); // 休賽期
  // 與自動裁員測試同一筆交易：驗證通過（21 人上限），成交後才自動裁員。
  const p = proposal(['T1-p1'], ['T2-p1', 'T2-p14']);
  const v = validateTrade(league, p, '2027-06-15');
  assert.equal(v.ok, true, v.violations.join('；'));
  assert.equal(BALANCE.salary.rosterMaxOffseason, 21);
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});
