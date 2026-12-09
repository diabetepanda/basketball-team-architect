/** 階段 4 單元測試：裁員／買斷／讓渡。跑法：node --test tests/waivers.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import {
  buyoutPlayer,
  claimOffWaivers,
  expireTenDayContracts,
  getWaiverOutcome,
  listWaiverOutcomes,
  listWaiverPlayers,
  remainingGuaranteedSalary,
  resolveWaivers,
  teamDeadMoneyTotal,
  waivePlayer,
  waiverStatus,
  __clearWaiverStateForTests,
} from '../src/lib/waivers.ts';
import { signTenDayContract, __clearNegotiationStateForTests } from '../src/lib/negotiation.ts';
import { createFreeAgencyState, getFreeAgencyState, submitOffer, teamCapHoldsTotal, __clearFreeAgencyStateForTests } from '../src/lib/freeAgency.ts';
import { capHoldAmount } from '../src/lib/salary.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

function buildLeague() {
  const t1 = mkTeam('T1', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  return { league, t1, t2 };
}

let addStarSeq = 0;

function addStar(league: ReturnType<typeof buildLeague>['league'], teamId: string, salaries: number[], opts: { yearsRemaining?: number; guaranteed?: boolean[]; guaranteeDate?: string } = {}) {
  const team = league.teams.find((t) => t.id === teamId)!;
  const p = mkPlayer(`${teamId}-star-${salaries[0]}-${addStarSeq++}`, teamId, { overall: 84, age: 28, yearsInTeam: 4 });
  league.players.push(p);
  team.rosterIds.push(p.id);
  const c = mkContract(league, p, teamId, salaries, {
    yearsRemaining: opts.yearsRemaining ?? salaries.length,
    guaranteed: opts.guaranteed,
  });
  if (opts.guaranteeDate) {
    (c as unknown as Record<string, unknown>).guaranteeDate = opts.guaranteeDate;
  }
  return { p, c };
}

test('裁員：剩餘保障薪資變死錢，球員進讓渡名單，異動有 waive 紀錄', () => {
  const { league, t1 } = buildLeague();
  const { p } = addStar(league, 'T1', [10_000_000, 10_500_000, 11_000_000]);
  const r = waivePlayer(league, p.id, { viaWaivers: false, rng: createRng(1) });
  assert.equal(r.ok, true, r.violations.join('；'));
  assert.equal(r.deadMoneyTotal, 31_500_000);
  assert.equal(r.deadMoneyPerYear, 10_500_000);
  assert.equal(r.deadMoneySeasons, 3);
  assert.equal(teamDeadMoneyTotal(league, 'T1'), 10_500_000, '死錢每年認列 10.5M');
  assert.equal(p.teamId, null);
  assert.equal(p.pool, 'freeAgent');
  assert.ok(!t1.rosterIds.includes(p.id));
  assert.ok(league.transactions.some((t) => t.type === 'waive' && t.playerIds.includes(p.id)));
  assert.ok(league.history.some((h) => h.kind === 'milestone' && h.playerId === p.id));
  __clearWaiverStateForTests(league);
});

test('Stretch：死錢攤成 2N+1 年，每年認列較少', () => {
  const { league } = buildLeague();
  const { p } = addStar(league, 'T1', [10_000_000, 10_500_000, 11_000_000]);
  const r = waivePlayer(league, p.id, { stretch: true, viaWaivers: false, rng: createRng(1) });
  assert.equal(r.ok, true, r.violations.join('；'));
  assert.equal(r.deadMoneyTotal, 31_500_000);
  assert.equal(r.deadMoneySeasons, 7, '3 年剩餘 → 攤 7 年');
  assert.equal(r.deadMoneyPerYear, Math.floor(31_500_000 / 7));
  assert.ok(r.deadMoneyPerYear < 10_500_000, 'Stretch 後每年認列應較少');
  __clearWaiverStateForTests(league);
});

test('不保障合約：保障日前裁掉，該年薪資不產生死錢', () => {
  const { league } = buildLeague();
  const { p, c } = addStar(league, 'T1', [10_000_000, 10_500_000], {
    yearsRemaining: 2,
    guaranteed: [true, false],
    guaranteeDate: '2027-01-10',
  });
  // 2026-12-01 裁掉（保障日 2027-01-10 之前）：第 2 年不保障 → 死錢只有第 1 年 10M
  const before = remainingGuaranteedSalary(c, '2026-12-01', 2026);
  assert.equal(before, 10_000_000);
  const r = waivePlayer(league, p.id, { viaWaivers: false, date: '2026-12-01', rng: createRng(1) });
  assert.equal(r.deadMoneyTotal, 10_000_000);
  // 保障日後裁掉則全額計入（另一名相同合約球員）
  const { p: p2, c: c2 } = addStar(league, 'T1', [10_000_000, 10_500_000], {
    yearsRemaining: 2,
    guaranteed: [true, false],
    guaranteeDate: '2027-01-10',
  });
  const after = remainingGuaranteedSalary(c2, '2027-01-15', 2026);
  assert.equal(after, 20_500_000);
  const r2 = waivePlayer(league, p2.id, { viaWaivers: false, date: '2027-01-15', rng: createRng(1) });
  assert.equal(r2.deadMoneyTotal, 20_500_000);
  __clearWaiverStateForTests(league);
});

test('買斷：折扣太高球員拒絕，合理折扣接受且死錢＝買斷金額', () => {
  const { league } = buildLeague();
  // 市場價值低的邊緣球員（Overall 65）：最多接受小折扣
  const { p } = addStar(league, 'T1', [8_000_000, 8_000_000]);
  (p as unknown as Record<string, unknown>).overall = 65;
  p.overall = 65;
  const refused = buyoutPlayer(league, p.id, 0.4);
  assert.equal(refused.ok, true);
  assert.equal(refused.accepted, false, '40% 折扣應被市場價值低的球員拒絕');
  assert.match(refused.reason, /拒絕買斷/);
  assert.equal(p.teamId, 'T1', '拒絕後什麼都不應發生');
  const accepted = buyoutPlayer(league, p.id, 0.1);
  assert.equal(accepted.accepted, true, accepted.reason);
  assert.equal(accepted.buyoutAmount, Math.round(16_000_000 * 0.9));
  assert.equal(accepted.savedAmount, 16_000_000 - accepted.buyoutAmount);
  assert.equal(p.teamId, null);
  assert.equal(teamDeadMoneyTotal(league, 'T1'), Math.floor(accepted.buyoutAmount / 2));
  assert.ok(league.transactions.some((t) => t.type === 'buyout' && t.playerIds.includes(p.id)));
  __clearWaiverStateForTests(league);
});

test('買斷：市場價值高的球星願意接受較大折扣', () => {
  const { league } = buildLeague();
  const { p } = addStar(league, 'T1', [30_000_000, 30_000_000]);
  p.overall = 90;
  // 期望薪資約 40M，剩餘 60M → maxDiscount ≈ 15%＋min(25%, 40/60×25%＝16.7%) ≈ 31.7%
  const r = buyoutPlayer(league, p.id, 0.25);
  assert.equal(r.accepted, true, r.reason);
  __clearWaiverStateForTests(league);
});

test('讓渡認領：認領方承接整張合約；薪資空間不足時被拒', () => {
  const { league, t2 } = buildLeague();
  const { p } = addStar(league, 'T1', [5_000_000, 5_250_000]);
  const waived = waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  assert.equal(waived.ok, true);
  assert.equal(listWaiverPlayers(league).length, 1);
  assert.equal(listWaiverPlayers(league)[0].claimDeadline, '2027-06-17');
  // T2 空間充足 → 認領成功，承接原合約
  const claimed = claimOffWaivers(league, 'T2', p.id, { exception: 'capSpace' });
  assert.equal(claimed.ok, true, claimed.violations.join('；'));
  assert.deepEqual(claimed.contract!.annualSalaries, [5_000_000, 5_250_000]);
  assert.equal(p.teamId, 'T2');
  assert.ok(t2.rosterIds.includes(p.id));
  assert.equal(listWaiverPlayers(league).length, 0);
  assert.ok(league.transactions.some((t) => t.type === 'signing' && t.description.includes('讓渡名單認領')));
  __clearWaiverStateForTests(league);
});

test('讓渡認領：超帽球隊無空間認領時被拒', () => {
  const { league } = buildLeague();
  // 把 T2 薪資灌到超帽：補一名 160M 球星
  const big = mkPlayer('t2-big', 'T2', { overall: 95, age: 28, yearsInTeam: 5 });
  league.players.push(big);
  league.teams.find((t) => t.id === 'T2')!.rosterIds.push(big.id);
  mkContract(league, big, 'T2', [160_000_000], { yearsRemaining: 2 });
  const { p } = addStar(league, 'T1', [5_000_000, 5_250_000]);
  waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  const claimed = claimOffWaivers(league, 'T2', p.id, { exception: 'capSpace' });
  assert.equal(claimed.ok, false);
  assert.ok(claimed.violations.some((v) => v.includes('薪資空間不足')), claimed.violations.join('；'));
  __clearWaiverStateForTests(league);
});

test('讓渡認領（階段 5 修正）：承接合約不套新簽約的加薪／年限上限', () => {
  const { league, t2 } = buildLeague();
  // 新秀型 3 年約：第 2 年加薪 $399,993（首年 17%）、第 3 年再加 $223,789，
  // 皆超過新簽約的 5% 加薪上限；舊版以 validateOffer 驗整份承接合約，
  // 此類合約一律被擋，導致自動流程認領數恆為 0（Veesaar 案實測）。
  const { p } = addStar(league, 'T1', [2_294_370, 2_694_363, 2_918_152]);
  waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  const claimed = claimOffWaivers(league, 'T2', p.id, { exception: 'capSpace' });
  assert.equal(claimed.ok, true, claimed.violations.join('；'));
  assert.deepEqual(claimed.contract!.annualSalaries, [2_294_370, 2_694_363, 2_918_152], '承接整張合約，年薪與年限不變');
  assert.equal(p.teamId, 'T2');
  assert.ok(t2.rosterIds.includes(p.id));
  __clearWaiverStateForTests(league);
});

test('讓渡認領（階段 5 修正）：底薪例外可承接 3 年約（首年 ≤ 底薪即可）', () => {
  const { league } = buildLeague();
  // 28 歲（年資 9 年）底薪約 $3.3M：首年 $2.5M ≤ 底薪，但 3 年超過
  // 底薪「新簽」最多 2 年的上限——承接合約不應被此限擋下。
  const { p } = addStar(league, 'T1', [2_500_000, 3_000_000, 3_500_000]);
  waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  const claimed = claimOffWaivers(league, 'T2', p.id, { exception: 'minimum' });
  assert.equal(claimed.ok, true, claimed.violations.join('；'));
  assert.deepEqual(claimed.contract!.annualSalaries, [2_500_000, 3_000_000, 3_500_000]);
  __clearWaiverStateForTests(league);
});

test('讓渡認領（階段 5 修正）：原裁隊不得認領；底薪例外首年超底薪仍被拒', () => {
  const { league } = buildLeague();
  const { p } = addStar(league, 'T1', [5_000_000, 5_250_000]);
  waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  const selfClaim = claimOffWaivers(league, 'T1', p.id, { exception: 'capSpace' });
  assert.equal(selfClaim.ok, false);
  assert.ok(selfClaim.violations.some((v) => v.includes('原裁隊')), selfClaim.violations.join('；'));
  const minClaim = claimOffWaivers(league, 'T2', p.id, { exception: 'minimum' });
  assert.equal(minClaim.ok, false, '首年 $5M 超過底薪，底薪例外應拒絕');
  assert.ok(minClaim.violations.some((v) => v.includes('底薪')), minClaim.violations.join('；'));
  __clearWaiverStateForTests(league);
});

test('讓渡期結算：逾期無人認領者進自由球員市場', () => {
  const { league } = buildLeague();
  const { p } = addStar(league, 'T1', [5_000_000]);
  // 階段 4 第二輪修正：AI 認領已接線——84 OVR 拿 $5M 是低於市價的合約，
  // AI 球隊會認領；本測試要測的是「期滿結算」機制，須用確實無人認領的
  // 情境：65 OVR（期望薪資約 $2.2M）拿 $5M，高薪低能，無人認領。
  p.overall = 65;
  const state = createFreeAgencyState(league, { rng: createRng(1) });
  waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  assert.equal(listWaiverPlayers(league).length, 1);
  const clearedEarly = resolveWaivers(league, { date: '2027-06-16', rng: createRng(1) });
  assert.deepEqual(clearedEarly, [], '截止日前不結算');
  const cleared = resolveWaivers(league, { date: '2027-06-18', rng: createRng(1) });
  assert.deepEqual(cleared, [p.id]);
  assert.ok(state.players[p.id], '逾期未認領者應進自由球員市場');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('被裁球員不佔前東家 cap hold（直接進市場）：死錢仍在、hold 歸零', () => {
  const { league } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(1) });
  // addStar 年資 4 年：修復前 capHoldAmount 會退回底薪 × Full Bird 150%、
  // 在前東家帳上佔一筆數百萬的幽靈 hold（死錢之外另計）。
  const { p } = addStar(league, 'T1', [10_000_000, 10_500_000, 11_000_000]);
  waivePlayer(league, p.id, { viaWaivers: false, rng: createRng(1) });
  const entry = getFreeAgencyState(league)!.players[p.id];
  assert.ok(entry, '被裁者應進自由球員市場');
  assert.equal(entry.prevTeamId, null, '被裁者登記不應帶前東家（Bird 權利已隨合約終止）');
  assert.equal(teamCapHoldsTotal(state, league, 'T1'), 0, '前東家 cap hold 應為 0');
  assert.ok(capHoldAmount(p) > 0, '對照：若仍帶前東家，退回估算的 hold 會大於 0（本測試須能區分修復前後）');
  assert.equal(teamDeadMoneyTotal(league, 'T1'), 10_500_000, '死錢仍在帳上（每年認列 10.5M）');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('被裁球員不佔前東家 cap hold（讓渡期滿）：死錢仍在、hold 歸零', () => {
  const { league } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(1) });
  const { p } = addStar(league, 'T1', [10_000_000, 10_500_000, 11_000_000]);
  // 階段 4 第二輪修正：AI 認領已接線——84 OVR 拿 $10M 會被 AI 認領走；
  // 本測試要測的是「期滿進市場且不佔 cap hold」，改用 65 OVR 高薪
  // （期望約 $2.2M < $10M）確保無人認領，死錢數字不受影響。
  p.overall = 65;
  waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  const cleared = resolveWaivers(league, { date: '2027-06-18', rng: createRng(1) });
  assert.deepEqual(cleared, [p.id]);
  assert.equal(getWaiverOutcome(league, p.id)?.outcome, 'freeAgent');
  const entry = getFreeAgencyState(league)!.players[p.id];
  assert.ok(entry, '讓渡期滿者應進自由球員市場');
  assert.equal(entry.prevTeamId, null, '被裁者登記不應帶前東家');
  assert.equal(teamCapHoldsTotal(state, league, 'T1'), 0, '前東家 cap hold 應為 0');
  assert.equal(teamDeadMoneyTotal(league, 'T1'), 10_500_000, '死錢仍在帳上');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('漏洞 4：裁掉再立刻簽回同一人應被擋（30 天內不得簽回）', () => {
  const { league } = buildLeague();
  const { p } = addStar(league, 'T1', [10_000_000]);
  waivePlayer(league, p.id, { viaWaivers: false, rng: createRng(1) });
  const state = createFreeAgencyState(league, { rng: createRng(1) });
  // 同隊立刻簽回 → 被擋
  const blocked = submitOffer(state, league, {
    playerId: p.id, teamId: 'T1', years: 1,
    annualSalaries: [1_270_000], exception: 'minimum',
  });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.violations.some((v) => v.includes('30 天')), blocked.violations.join('；'));
  // 別隊簽回不受限
  const other = submitOffer(state, league, {
    playerId: p.id, teamId: 'T2', years: 1,
    annualSalaries: [1_270_000], exception: 'minimum',
  });
  assert.equal(other.ok, true, other.violations.join('；'));
  // 30 天後原隊可簽回（但死錢仍計入薪資，清薪資無利可圖：死錢仍在帳上）
  league.season.currentDate = '2027-07-16'; // 裁員日 2027-06-15＋30 天＝07-15，07-16 已過
  const after = submitOffer(state, league, {
    playerId: p.id, teamId: 'T1', years: 1,
    annualSalaries: [1_270_000], exception: 'minimum',
  });
  assert.equal(after.ok, true, after.violations.join('；'));
  assert.ok(teamDeadMoneyTotal(league, 'T1') > 0, '死錢仍在帳上，裁員沒有清掉薪資空間');
  __clearWaiverStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('10 天合約到期：合約移除、球員回池、不產生死錢', () => {
  const { league, t1 } = buildLeague();
  const fa = mkPlayer('fa-tenday-x', null, { overall: 68, age: 24, pool: 'freeAgent' });
  league.players.push(fa);
  const signed = signTenDayContract(league, 'T1', fa.id);
  assert.equal(signed.ok, true, signed.violations.join('；'));
  assert.ok(t1.rosterIds.includes(fa.id));
  const cleared = expireTenDayContracts(league, [fa.id]);
  assert.deepEqual(cleared, [fa.id]);
  assert.equal(fa.teamId, null);
  assert.equal(fa.pool, 'freeAgent');
  assert.ok(!t1.rosterIds.includes(fa.id));
  assert.equal(teamDeadMoneyTotal(league, 'T1'), 0);
  __clearWaiverStateForTests(league);
  __clearNegotiationStateForTests(league);
});

test('讓渡查詢：waiverStatus 回傳剩幾天；listWaiverPlayers 附 daysRemaining', () => {
  const { league } = buildLeague();
  const { p } = addStar(league, 'T1', [10_000_000, 10_500_000, 11_000_000]);
  const r = waivePlayer(league, p.id, { rng: createRng(1) }); // 預設 viaWaivers，裁掉日 2027-06-15
  assert.equal(r.ok, true, r.violations.join('；'));
  const s0 = waiverStatus(league, p.id);
  assert.equal(s0.onWaivers, true);
  assert.equal(s0.daysRemaining, 2, '讓渡期 2 天，裁掉當天剩 2 天');
  assert.equal(s0.claimDeadline, '2027-06-17');
  assert.equal(s0.waivedByTeamId, 'T1');
  assert.equal(s0.waivedOn, '2027-06-15');
  league.season.currentDate = '2027-06-16';
  assert.equal(waiverStatus(league, p.id).daysRemaining, 1);
  league.season.currentDate = '2027-06-17';
  assert.equal(waiverStatus(league, p.id).daysRemaining, 0, '截止日當天剩 0 天');
  assert.equal(listWaiverPlayers(league)[0].daysRemaining, 0);
  // 不在讓渡名單上的球員：onWaivers false，其餘 null
  const sOther = waiverStatus(league, 'nobody');
  assert.equal(sOther.onWaivers, false);
  assert.equal(sOther.daysRemaining, null);
  __clearWaiverStateForTests(league);
});

test('讓渡期滿認領：結果記為 claimed（認領球隊＋日期），異動有認領紀錄', () => {
  const { league, t2 } = buildLeague();
  const { p } = addStar(league, 'T1', [10_000_000, 10_500_000, 11_000_000]);
  const r = waivePlayer(league, p.id, { rng: createRng(1) });
  assert.equal(r.ok, true, r.violations.join('；'));
  assert.equal(waiverStatus(league, p.id).daysRemaining, 2);
  // T2 薪資空間充足，以 capSpace 認領整張合約
  const claim = claimOffWaivers(league, 'T2', p.id);
  assert.equal(claim.ok, true, claim.violations.join('；'));
  assert.ok(claim.contract);
  assert.equal(p.teamId, 'T2');
  assert.ok(t2.rosterIds.includes(p.id));
  const outcome = getWaiverOutcome(league, p.id);
  assert.ok(outcome, '認領後應有期滿結果紀錄');
  assert.equal(outcome.outcome, 'claimed');
  assert.equal(outcome.claimedByTeamId, 'T2');
  assert.equal(outcome.date, '2027-06-15');
  assert.equal(waiverStatus(league, p.id).onWaivers, false, '認領後即離開讓渡名單');
  assert.ok(league.transactions.some((t) => t.type === 'signing' && t.playerIds.includes(p.id) && t.description.includes('讓渡名單認領')));
  assert.ok(league.history.some((h) => h.kind === 'signing' && h.playerId === p.id));
  assert.equal(listWaiverOutcomes(league).length, 1);
  __clearWaiverStateForTests(league);
});

test('讓渡期滿無人認領：結果記為 freeAgent，異動有期滿紀錄，球員進自由球員市場', () => {
  const { league } = buildLeague();
  const { p } = addStar(league, 'T1', [10_000_000, 10_500_000, 11_000_000]);
  // 階段 4 第二輪修正：AI 認領已接線——84 OVR 拿 $10M 會被 AI 認領走；
  // 本測試要測的是「無人認領→freeAgent」結果，改用 65 OVR 高薪
  // （期望約 $2.2M < $10M）確保無人認領。
  p.overall = 65;
  const r = waivePlayer(league, p.id, { rng: createRng(1) });
  assert.equal(r.ok, true, r.violations.join('；'));
  assert.equal(getWaiverOutcome(league, p.id), null, '期滿前尚無結果');
  league.season.currentDate = '2027-06-18'; // 截止日 06-17 已過
  const cleared = resolveWaivers(league, { date: league.season.currentDate });
  assert.ok(cleared.includes(p.id));
  const outcome = getWaiverOutcome(league, p.id);
  assert.ok(outcome, '期滿後應有結果紀錄');
  assert.equal(outcome.outcome, 'freeAgent');
  assert.equal(outcome.claimedByTeamId, null);
  assert.equal(outcome.date, '2027-06-18');
  assert.equal(waiverStatus(league, p.id).onWaivers, false);
  assert.equal(p.pool, 'freeAgent');
  assert.ok(league.history.some((h) => h.kind === 'milestone' && h.playerId === p.id && h.title.includes('讓渡期滿，無人認領')));
  assert.equal(listWaiverOutcomes(league).length, 1);
  __clearWaiverStateForTests(league);
});
