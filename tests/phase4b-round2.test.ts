/** 階段 4 第二輪修正測試（bug 組，2026-12-09）：
 * 1. 換季後合約年份標錯（休賽期新簽合約被換季吃掉一年）
 * 2. 「結束市場，AI 補滿名單」按一次沒反應（市場結束狀態未觸發補滿／推進）
 * 3. Bird 例外檢查只在介面上擋，邏輯層沒擋
 * 4. AI 認領讓渡球員（舊版根本沒接線）
 * 5. 生成球員名字顯示方式與真實球員不一致
 * 跑法：node --test tests/phase4b-round2.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import { rolloverSeason } from '../src/lib/rollover.ts';
import { contractSalaryRows, displayName } from '../src/lib/personnelUtil.ts';
import { validateOffer } from '../src/lib/salary.ts';
import {
  advanceFreeAgencyDay,
  createFreeAgencyState,
  freeAgencyPhase,
  generateReplacementFreeAgents,
  getFreeAgencyState,
  listUnsignedFreeAgents,
  renounceBirdRights,
  signPlayerFromOffer,
  submitOffer,
  __clearFreeAgencyStateForTests,
} from '../src/lib/freeAgency.ts';
import { proposeOffer, __clearNegotiationStateForTests } from '../src/lib/negotiation.ts';
import {
  aiTeamsMakeOffers,
  canAdvanceToNextSeason,
  endFreeAgencyMarket,
  getOffseasonState,
  resumeOffseason,
} from '../src/lib/offseason.ts';
import {
  aiClaimWaivers,
  getWaiverOutcome,
  listWaiverPlayers,
  resolveWaivers,
  waivePlayer,
  __clearWaiverStateForTests,
} from '../src/lib/waivers.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

// ------------------------------------------------------------------ bug 1

function buildRolloverLeague() {
  const pFa = mkPlayer('T1-fa', 'T1', { overall: 80, age: 28, yearsInTeam: 0 });
  const pVet = mkPlayer('T1-vet', 'T1', { overall: 82, age: 30, yearsInTeam: 5 });
  const pMid = mkPlayer('T2-mid', 'T2', { overall: 78, age: 27, yearsInTeam: 2 });
  const pOne = mkPlayer('T2-one', 'T2', { overall: 75, age: 26, yearsInTeam: 1 });
  const t1 = mkTeam('T1', [pFa, pVet]);
  const t2 = mkTeam('T2', [pMid, pOne]);
  const league = mkLeague([t1, t2], [pFa, pVet, pMid, pOne], { seasonYear: 2026, currentDate: '2027-06-15', phase: 'offseason' });
  // 休賽期新簽（signedOn 在 2026-27 例行賽結束日 2027-04-11 之後）：第一年是下季。
  const cFa = mkContract(league, pFa, 'T1', [10_000_000, 11_000_000, 12_000_000]);
  (cFa as unknown as Record<string, unknown>).signedOn = '2027-06-15';
  const cOne = mkContract(league, pOne, 'T2', [5_000_000]);
  (cOne as unknown as Record<string, unknown>).signedOn = '2027-06-15';
  // 匯入合約（signedOn null）與季中簽約（signedOn 在結束日前）：照舊遞減。
  mkContract(league, pVet, 'T1', [10_000_000, 11_000_000, 12_000_000]);
  const cMid = mkContract(league, pMid, 'T2', [8_000_000, 9_000_000]);
  (cMid as unknown as Record<string, unknown>).signedOn = '2027-02-01';
  return { league, pFa, pVet, pMid, pOne, cFa, cOne, cMid };
}

test('bug 1：休賽期新簽合約換季不遞減，季中／匯入合約照舊遞減', () => {
  const { league, cFa, cOne, cMid } = buildRolloverLeague();
  const r = rolloverSeason(league, createRng(5));
  assert.equal(league.currentSeason, 2027);
  const byId = new Map(league.contracts!.map((c) => [c.playerId, c]));
  // 休賽期新簽 3 年約：仍為 3 年、首年仍是簽約首年 $10M（不是第 2 年 $11M）。
  assert.equal(byId.get('T1-fa')!.yearsRemaining, 3);
  assert.deepEqual(byId.get('T1-fa')!.salaryByYear, [10_000_000, 11_000_000, 12_000_000]);
  // 休賽期新簽 1 年約：仍為 1 年，不被列為到期（舊版會變 0 年＋expired）。
  assert.equal(byId.get('T2-one')!.yearsRemaining, 1);
  assert.deepEqual(byId.get('T2-one')!.salaryByYear, [5_000_000]);
  assert.ok(!r.expiredContracts.some((e) => e.playerId === 'T2-one'), '休賽期 1 年約不應在換季時到期');
  // 匯入 3 年約：遞減為 2 年、移出已打完的一年。
  assert.equal(byId.get('T1-vet')!.yearsRemaining, 2);
  assert.deepEqual(byId.get('T1-vet')!.salaryByYear, [11_000_000, 12_000_000]);
  // 季中簽約 2 年約：遞減為 1 年、首年為原第 2 年。
  assert.equal(byId.get('T2-mid')!.yearsRemaining, 1);
  assert.deepEqual(byId.get('T2-mid')!.salaryByYear, [9_000_000]);
  // 快照年數與合約一致（休賽期新簽者快照不遞減）。
  const snapFa = (league.players.find((p) => p.id === 'T1-fa') as unknown as Record<string, { yearsRemaining?: number }>).contract;
  assert.equal(snapFa?.yearsRemaining, 3);
  void cFa; void cOne; void cMid;
});

test('bug 1：合約年份標籤跟著當季走，連續換季兩次皆然、無過去年度', () => {
  const { league } = buildRolloverLeague();
  rolloverSeason(league, createRng(5));
  const byId = () => new Map(league.contracts!.map((c) => [c.playerId, c]));
  // 2027-28：休賽期新簽 3 年約首列為 2027-28；匯入約首列亦為 2027-28（第 2 年薪資）。
  assert.deepEqual(contractSalaryRows(league, byId().get('T1-fa')!).map((r) => r.seasonLabel), ['2027-28', '2028-29', '2029-30']);
  assert.deepEqual(contractSalaryRows(league, byId().get('T1-fa')!).map((r) => r.salary), [10_000_000, 11_000_000, 12_000_000]);
  assert.deepEqual(contractSalaryRows(league, byId().get('T1-vet')!).map((r) => r.seasonLabel), ['2027-28', '2028-29']);
  assert.deepEqual(contractSalaryRows(league, byId().get('T1-vet')!).map((r) => r.salary), [11_000_000, 12_000_000]);
  // 第二次換季：先把 2027-28 賽程全標打完，再換季到 2028。
  for (const g of league.games) {
    g.status = 'final';
    g.homeScore = 110;
    g.awayScore = 100;
  }
  rolloverSeason(league, createRng(6));
  assert.equal(league.currentSeason, 2028);
  // 休賽期新簽約在第二次換季才正常遞減（簽約日的下一個換季已非「剛簽」）：
  // 3 年 → 2 年，首列 2028-29、首年 $11M；匯入約剩 1 年、首列 2028-29。
  assert.deepEqual(contractSalaryRows(league, byId().get('T1-fa')!).map((r) => r.seasonLabel), ['2028-29', '2029-30']);
  assert.deepEqual(contractSalaryRows(league, byId().get('T1-fa')!).map((r) => r.salary), [11_000_000, 12_000_000]);
  assert.deepEqual(contractSalaryRows(league, byId().get('T1-vet')!).map((r) => r.seasonLabel), ['2028-29']);
  assert.deepEqual(contractSalaryRows(league, byId().get('T1-vet')!).map((r) => r.salary), [12_000_000]);
  // 1 年約在第二次換季到期（第一次換季未被吃掉）。
  assert.equal(byId().get('T2-one')!.yearsRemaining, 0);
  assert.ok((league.expiredContracts ?? []).some((e) => e.playerId === 'T2-one'));
});

// ------------------------------------------------------------------ bug 2

function buildMarketLeague() {
  const t1 = mkTeam('T1', [], { wins: 50, losses: 32 });
  const t2 = mkTeam('T2', [], { wins: 30, losses: 52 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 70);
  fillRoster(league, t2, 12, 70);
  for (let i = 1; i <= 5; i++) {
    const fa = mkPlayer(`fa-${i}`, null, { overall: 70, age: 25, pool: 'freeAgent' });
    league.players.push(fa);
  }
  return { league, t1, t2 };
}

test('bug 2：endFreeAgencyMarket 呼叫一次即關閉市場、補滿、開季檢查通過', () => {
  const { league, t2 } = buildMarketLeague();
  const fa = createFreeAgencyState(league, { rng: createRng(1) });
  // 先跑 2 天市場（逐日推進的 UI 流程中途結束）。
  for (let d = 0; d < 2; d++) {
    aiTeamsMakeOffers(fa, league, createRng(10 + d), { autoUserTeam: true });
    advanceFreeAgencyDay(fa, league, createRng(20 + d));
  }
  assert.notEqual(freeAgencyPhase(fa), 'closed');
  assert.equal(t2.rosterIds.length, 12, '結束前 T2 仍缺人');
  const r = endFreeAgencyMarket(league, createRng(99), { autoUserTeam: true });
  assert.equal(r.waitingForUser, false);
  // 市場結束：狀態 closed、休賽期步驟完成、之後推進一天不再復活市場。
  assert.equal(freeAgencyPhase(getFreeAgencyState(league)!), 'closed');
  assert.equal(getOffseasonState(league)?.freeAgencyDone, true);
  const after = advanceFreeAgencyDay(getFreeAgencyState(league)!, league, createRng(1));
  assert.equal(after.dayIndex, fa.maxDays);
  assert.deepEqual(after.decisions, []);
  // AI 補滿：T2 補到 14–15 人（補滿 14 人後守最低薪資線可能再簽一人）、開季檢查通過——不需額外推進一天。
  assert.ok(t2.rosterIds.length >= 14 && t2.rosterIds.length <= 15, `T2 應補到 14–15 人，實際 ${t2.rosterIds.length} 人`);
  assert.equal(r.gate.ok, true, r.gate.issues.join('；'));
  assert.equal(canAdvanceToNextSeason(league).ok, true);
  // 再次呼叫安全：不重複簽人、不翻回進行中。
  const r2 = endFreeAgencyMarket(league, createRng(100), { autoUserTeam: true });
  assert.equal(r2.waitingForUser, false);
  assert.equal(r2.fill.signed.length, 0, '已補滿，再次結束不應重複簽人');
  assert.equal(getOffseasonState(league)?.freeAgencyDone, true);
  assert.equal(canAdvanceToNextSeason(league).ok, true);
  __clearFreeAgencyStateForTests(league);
});

test('bug 2：提前結束後再跑 resumeOffseason，freeAgencyDone 不翻回 false', () => {
  const { league } = buildMarketLeague();
  createFreeAgencyState(league, { rng: createRng(1) });
  endFreeAgencyMarket(league, createRng(99), { autoUserTeam: true });
  assert.equal(getOffseasonState(league)?.freeAgencyDone, true);
  const resumed = resumeOffseason(league, createRng(7), { autoUserTeam: true });
  assert.equal(resumed.waitingForUser, false);
  assert.equal(getOffseasonState(league)?.freeAgencyDone, true, '已關閉的市場不應因重跑而倒退回進行中');
  assert.equal(resumed.gate.ok, true, resumed.gate.issues.join('；'));
  __clearFreeAgencyStateForTests(league);
});

// ------------------------------------------------------------------ bug 3

function buildBirdLeague(yearsInTeam: number) {
  const t1 = mkTeam('T1', [], { wins: 50, losses: 32 });
  const t2 = mkTeam('T2', [], { wins: 30, losses: 52 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 70);
  fillRoster(league, t2, 14, 70);
  const fa = mkPlayer('fa-bird', null, { overall: 82, age: 29, yearsInTeam, draftYear: 2015, pool: 'freeAgent' });
  league.players.push(fa);
  const state = createFreeAgencyState(league, {
    rng: createRng(1),
    extraFreeAgents: [{ playerId: fa.id, prevTeamId: 'T1', prevSalary: 20_000_000, isRfa: false }],
  });
  return { league, t1, t2, fa, state };
}

function birdOffer(teamId: string, exception: 'bird' | 'earlyBird' | 'nonBird') {
  return {
    playerId: 'fa-bird', teamId, years: 3,
    annualSalaries: [20_000_000, 21_000_000, 22_000_000], exception,
  };
}

test('bug 3：validateOffer 直接呼叫——自由球員 Bird 報價須傳入權利，否則擋下；等級區分 Full／Early／Non-Bird', () => {
  const { league, t1 } = buildBirdLeague(3);
  const players = league.players.filter((p) => p.teamId === 'T1');
  const ctx = { team: t1, players, seasonYear: 2026 };
  // 未傳 birdRights：自由球員的 Bird 報價直接擋下（舊版放行，漏洞本身）。
  const noRights = validateOffer(ctx, birdOffer('T1', 'bird'));
  assert.equal(noRights.ok, false);
  assert.ok(noRights.violations.some((v) => v.includes('Bird 權利無法確認')), noRights.violations.join('；'));
  // 傳入 Full：Bird 可過；Early 不夠 Bird。
  assert.equal(validateOffer({ ...ctx, birdRights: 'full' }, birdOffer('T1', 'bird')).ok, true);
  const earlyForBird = validateOffer({ ...ctx, birdRights: 'early' }, birdOffer('T1', 'bird'));
  assert.equal(earlyForBird.ok, false);
  assert.ok(earlyForBird.violations.some((v) => v.includes('Bird 權利不足')), earlyForBird.violations.join('；'));
  // Early 可用 Early Bird；Non-Bird 不夠 Early Bird；Non-Bird 可用 Non-Bird。
  assert.equal(validateOffer({ ...ctx, birdRights: 'early' }, birdOffer('T1', 'earlyBird')).ok, true);
  assert.equal(validateOffer({ ...ctx, birdRights: 'nonBird' }, birdOffer('T1', 'earlyBird')).ok, false);
  assert.equal(validateOffer({ ...ctx, birdRights: 'nonBird' }, birdOffer('T1', 'nonBird')).ok, true);
  assert.equal(validateOffer({ ...ctx, birdRights: 'none' }, birdOffer('T1', 'nonBird')).ok, false);
  __clearFreeAgencyStateForTests(league);
});

test('bug 3：submitOffer／signPlayerFromOffer——只有前東家能用 Bird 簽回，別隊與放棄權利者皆擋下', () => {
  const { league, state, fa } = buildBirdLeague(3);
  // 別隊（T2）用 Bird 簽前東家 T1 的自由球員 → 擋下。
  const other = submitOffer(state, league, birdOffer('T2', 'bird'));
  assert.equal(other.ok, false);
  assert.ok(other.violations.some((v) => v.includes('Bird 權利')), other.violations.join('；'));
  // 直接成交路徑亦擋（繞過 submitOffer 也不行）。
  const direct = signPlayerFromOffer(state, league, fa.id, birdOffer('T2', 'bird'));
  assert.equal(direct.ok, false);
  assert.ok(direct.violations.some((v) => v.includes('Bird 權利')), direct.violations.join('；'));
  // 前東家（T1）用 Bird 簽回 → 放行且成交，合約帶 Full Bird。
  const own = submitOffer(state, league, birdOffer('T1', 'bird'));
  assert.equal(own.ok, true, own.violations.join('；'));
  const signed = signPlayerFromOffer(state, league, fa.id, own.offer!);
  assert.equal(signed.ok, true, signed.violations.join('；'));
  assert.equal(signed.contract?.birdRights, 'full');
  assert.equal(fa.teamId, 'T1');
  __clearFreeAgencyStateForTests(league);
});

test('bug 3：放棄 Bird 權利後前東家也不能用 Bird 簽；年資 2 年者 Early 可過、Bird 不可', () => {
  const { league, state } = buildBirdLeague(3);
  const renounced = renounceBirdRights(state, league, 'fa-bird');
  assert.equal(renounced.ok, true);
  const after = submitOffer(state, league, birdOffer('T1', 'bird'));
  assert.equal(after.ok, false, '放棄權利後前東家亦不得用 Bird 簽回');
  assert.ok(after.violations.some((v) => v.includes('Bird 權利')), after.violations.join('；'));
  __clearFreeAgencyStateForTests(league);

  const two = buildBirdLeague(2);
  assert.equal(submitOffer(two.state, two.league, birdOffer('T1', 'earlyBird')).ok, true, '在隊 2 年可用 Early Bird');
  assert.equal(submitOffer(two.state, two.league, birdOffer('T1', 'bird')).ok, false, '在隊 2 年不可用 Full Bird');
  __clearFreeAgencyStateForTests(two.league);

  const one = buildBirdLeague(1);
  assert.equal(submitOffer(one.state, one.league, birdOffer('T1', 'nonBird')).ok, true, '在隊 1 年可用 Non-Bird');
  assert.equal(submitOffer(one.state, one.league, birdOffer('T1', 'earlyBird')).ok, false, '在隊 1 年不可用 Early Bird');
  __clearFreeAgencyStateForTests(one.league);
});

// ------------------------------------------------------------------ bug 4

function buildWaiverLeague() {
  const t1 = mkTeam('T1', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  return { league, t1, t2 };
}

function addWaivedStar(league: ReturnType<typeof buildWaiverLeague>['league'], salaries: number[], overall = 84) {
  const p = mkPlayer(`T1-star-${salaries[0]}-${overall}`, 'T1', { overall, age: 28, yearsInTeam: 4 });
  league.players.push(p);
  league.teams.find((t) => t.id === 'T1')!.rosterIds.push(p.id);
  mkContract(league, p, 'T1', salaries, { yearsRemaining: salaries.length });
  const r = waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  assert.equal(r.ok, true, r.violations.join('；'));
  return p;
}

test('bug 4：AI 會認領值得認領的讓渡球員（低於市價的合約＋有空間的 AI 隊），異動有認領紀錄', () => {
  const { league, t2 } = buildWaiverLeague();
  const p = addWaivedStar(league, [5_000_000, 5_250_000], 84);
  assert.equal(listWaiverPlayers(league).length, 1);
  // 讓渡期內（截止日 2027-06-17）結算：AI 應認領，不等到過期。
  const cleared = resolveWaivers(league, { date: '2027-06-16', rng: createRng(1) });
  assert.deepEqual(cleared, [], '被認領者不進期滿結算');
  assert.equal(p.teamId, 'T2', '戰績最差且有空間的 AI 球隊應認領');
  assert.ok(t2.rosterIds.includes(p.id));
  assert.equal(listWaiverPlayers(league).length, 0);
  const outcome = getWaiverOutcome(league, p.id);
  assert.ok(outcome);
  assert.equal(outcome.outcome, 'claimed');
  assert.equal(outcome.claimedByTeamId, 'T2');
  assert.ok(league.transactions.some((t) => t.type === 'signing' && t.playerIds.includes(p.id) && t.description.includes('讓渡名單認領')));
  assert.ok(league.history.some((h) => h.kind === 'signing' && h.playerId === p.id));
  __clearWaiverStateForTests(league);
});

test('bug 4：AI 不認領高薪低能者（期望薪資低於合約首年），期滿進自由球員市場', () => {
  const { league } = buildWaiverLeague();
  const p = addWaivedStar(league, [10_000_000], 65);
  const clearedEarly = resolveWaivers(league, { date: '2027-06-16', rng: createRng(1) });
  assert.deepEqual(clearedEarly, [], '截止日前不結算、無人認領');
  assert.equal(p.teamId, null, '高薪低能者不應被認領');
  assert.equal(listWaiverPlayers(league).length, 1);
  const cleared = resolveWaivers(league, { date: '2027-06-18', rng: createRng(1) });
  assert.deepEqual(cleared, [p.id]);
  assert.equal(getWaiverOutcome(league, p.id)?.outcome, 'freeAgent');
  assert.equal(p.pool, 'freeAgent');
  __clearWaiverStateForTests(league);
});

test('bug 4：AI 不認領原裁隊伍的球員、也不代玩家球隊認領', () => {
  // 玩家球隊改為 T2：T1（AI、原裁隊）與 T2（玩家）都有空間，但兩者皆不得認領。
  const t1 = mkTeam('T1', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { userTeamId: 'T2' });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  const p = mkPlayer('T1-star-claim', 'T1', { overall: 84, age: 28, yearsInTeam: 4 });
  league.players.push(p);
  t1.rosterIds.push(p.id);
  mkContract(league, p, 'T1', [5_000_000, 5_250_000], { yearsRemaining: 2 });
  waivePlayer(league, p.id, { viaWaivers: true, rng: createRng(1) });
  const claimed = aiClaimWaivers(league, { date: '2027-06-16' });
  assert.deepEqual(claimed, [], '原裁隊伍與玩家球隊皆不得由 AI 認領');
  assert.equal(listWaiverPlayers(league).length, 1);
  const cleared = resolveWaivers(league, { date: '2027-06-18', rng: createRng(1) });
  assert.deepEqual(cleared, [p.id]);
  assert.equal(getWaiverOutcome(league, p.id)?.outcome, 'freeAgent');
  __clearWaiverStateForTests(league);
});

// ------------------------------------------------------------------ bug 5

test('bug 5：生成球員中文名與真實球員同一格式（名·姓音譯），保留「生成」標籤', () => {
  const league = mkLeague([mkTeam('T1', []), mkTeam('T2', [])], [], { userTeamId: 'T1' });
  const generated = generateReplacementFreeAgents(league, createRng(7));
  assert.equal(generated.length, 60);
  // 與真實名單相同的音譯（抽樣自真實球員名單的譯法，非實作對照表）：
  const known: Record<string, string> = {
    Jalen: '傑倫', Jaylen: '傑倫', Kevin: '凱文', Noah: '諾亞',
    Johnson: '強森', Brown: '布朗', Williams: '威廉斯', Carter: '卡特',
  };
  for (const p of generated) {
    assert.equal(p.generated, true);
    assert.ok(p.dataNotes?.includes('生成'), '生成標籤應保留在 dataNotes');
    // 英文名仍為「名 姓」。
    assert.match(p.name, /^[A-Za-z]+ [A-Za-z]+( Jr\.)?$/);
    // 中文名須為繁體中文「名·姓」（Jr. 冠「小」），不得再是英文原名。
    assert.notEqual(p.nameZh, p.name, `${p.name} 的 nameZh 不應再是英文原名`);
    assert.match(p.nameZh ?? '', /^小?[\u4e00-\u9fff]+·[\u4e00-\u9fff]+$/, `${p.name} → ${p.nameZh}`);
    assert.equal(displayName(p), p.nameZh, '顯示名應走中文名，與真實球員同一條路');
    // 音譯與真實球員一致（抽樣比對）。
    const [first, last] = p.name.replace(' Jr.', '').split(' ');
    const [firstZh, lastZh] = (p.nameZh ?? '').replace(/^小/, '').split('·');
    if (known[first!]) assert.equal(firstZh, known[first!], `${first} 的音譯應與真實球員一致`);
    if (known[last!]) assert.equal(lastZh, known[last!], `${last} 的音譯應與真實球員一致`);
    if (p.name.endsWith(' Jr.')) assert.ok((p.nameZh ?? '').startsWith('小'), 'Jr. 的中文名應冠「小」');
  }
  // 同批內姓名不重複。
  assert.equal(new Set(generated.map((p) => p.name)).size, generated.length);
  assert.equal(new Set(generated.map((p) => p.nameZh)).size, generated.length);
});

// ------------------------------------------------------------------ 整合：Bird fail closed 漏傳點

test('整合：proposeOffer 也須傳入 Bird 權利——前東家 Bird 報價放行，別隊擋下', () => {
  // bug 3 的 validateOffer 改為 fail closed 後，freeAgency 的三處呼叫已補傳
  // birdRights；但玩家出價的前置檢查 proposeOffer（negotiation.ts）漏傳，
  // 會讓自家自由球員的合法 Bird 報價在前置檢查就被誤擋（整合時補上）。
  const { league } = buildBirdLeague(3);
  const own = proposeOffer(league, birdOffer('T1', 'bird'));
  assert.equal(own.ok, true, own.violations.join('；'));
  const other = proposeOffer(league, birdOffer('T2', 'bird'));
  assert.equal(other.ok, false);
  assert.ok(other.violations.some((v) => v.includes('Bird 權利')), other.violations.join('；'));
  __clearNegotiationStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});
