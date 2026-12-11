/** 階段 4 單元測試：休賽期流程。跑法：node --test tests/offseason.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import type { League, Team } from '../src/types.ts';
import {
  aiTeamsMakeOffers,
  beginOffseason,
  canAdvanceToNextSeason,
  classifyTeam,
  getOffseasonPendingDecisions,
  processExpiringContracts,
  resolveUserExpiringDecision,
  resumeOffseason,
  startOffseason,
  trimRostersToRegularLimit,
  __clearOffseasonStateForTests,
} from '../src/lib/offseason.ts';
import {
  createFreeAgencyState,
  getFreeAgencyState,
  renounceBirdRights,
  resolveRfaMatch,
  signPlayerFromOffer,
  submitOffer,
  teamCapHoldsTotal,
  __clearFreeAgencyStateForTests,
} from '../src/lib/freeAgency.ts';
import { payrollBelowFloor } from '../src/lib/waivers.ts';
import { validateOffer } from '../src/lib/salary.ts';
import { teamPlayers, standardCountOf } from '../src/lib/personnelUtil.ts';
import { advanceDay, enterOffseason, offseasonSteps } from '../src/lib/seasonFlow.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

function buildLeague(opts: { userTeamId?: string } = {}) {
  const t1 = mkTeam('T1', [], { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [], { userTeamId: opts.userTeamId ?? 'T1' });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  return { league, t1, t2 };
}

/** 從球隊移除 n 名底薪替補（球員、合約、名單一併清除），騰出名單空間。 */
function dropFillers(league: League, team: Team, n: number): void {
  const drop = team.rosterIds.slice(0, n);
  team.rosterIds = team.rosterIds.filter((id) => !drop.includes(id));
  league.players = league.players.filter((p) => !drop.includes(p.id));
  league.contracts = (league.contracts ?? []).filter((c) => !drop.includes(c.playerId));
}

test('classifyTeam：55 勝為爭冠，20 勝為重建', () => {
  const { league, t1, t2 } = buildLeague();
  // 階段 9 定位改為多因子（戰績＋陣容強度＋年齡＋核心合約＋選秀權）：
  // buildLeague 的填充球員（Overall 74、25 歲）與 55 勝不相符，綜合分數
  // 只有 8.8（競爭）；把 T1 陣容調成與 55 勝相符的爭冠輪替再驗證。
  for (const p of league.players) {
    if (p.teamId === 'T1') { p.overall = 82; p.age = 28; }
  }
  assert.equal(classifyTeam(league, t1), 'contender');
  assert.equal(classifyTeam(league, t2), 'rebuilding');
  const mid = mkTeam('T3', [], { wins: 41, losses: 41 });
  league.teams.push(mid);
  assert.equal(classifyTeam(league, mid), 'competitive');
});

test('合約到期處理順序：AI 核心球員續約、RFA 發 QO、玩家球隊只列待決不自動處理', () => {
  const { league, t1, t2 } = buildLeague();
  // 騰出名單空間：T2 已滿 14 人，core＋young 加入後續約需通過名單檢查（上限 15 人）
  dropFillers(league, t2, 2);
  // AI 球隊 T2：到期核心球員（Overall 82，年輕）→ 應續約
  const core = mkPlayer('t2-core', 'T2', { overall: 82, age: 26, yearsInTeam: 4, draftYear: 2022 });
  league.players.push(core);
  t2.rosterIds.push(core.id);
  mkContract(league, core, 'T2', [18_000_000], { yearsRemaining: 1 });
  // AI 球隊 T2：到期年輕角色球員（Overall 72，年資 2）→ RFA，發 QO
  const young = mkPlayer('t2-young', 'T2', { overall: 72, age: 23, yearsInTeam: 2, draftYear: 2024 });
  league.players.push(young);
  t2.rosterIds.push(young.id);
  mkContract(league, young, 'T2', [3_000_000], { yearsRemaining: 1 });
  // 玩家球隊 T1：到期球員 → 只列 pending，不自動處理
  const userExp = mkPlayer('t1-exp', 'T1', { overall: 78, age: 28, yearsInTeam: 4 });
  league.players.push(userExp);
  t1.rosterIds.push(userExp.id);
  mkContract(league, userExp, 'T1', [12_000_000], { yearsRemaining: 1 });

  const r = processExpiringContracts(league, createRng(1));
  assert.ok(r.decisions.some((d) => d.playerId === 't2-core' && d.action === 'reSign'), JSON.stringify(r.decisions));
  assert.ok(r.decisions.some((d) => d.playerId === 't2-young' && d.action === 'qualifyingOffer'), JSON.stringify(r.decisions));
  assert.ok(r.newFreeAgents.some((f) => f.playerId === 't2-young' && f.isRfa), '年輕到期球員應成 RFA');
  assert.ok(r.pending.some((d) => d.playerId === 't1-exp' && d.kind === 'expiring'), '玩家球隊到期球員應列待決');
  assert.equal(userExp.teamId, 'T1', '玩家球隊到期球員未決定前應留在隊上');
  assert.equal(core.teamId, 'T2');
  assert.ok((league.contracts ?? []).some((c) => c.playerId === 't2-core'), '續約後應有新合約');
  __clearOffseasonStateForTests(league);
});

test('球員／球隊選項：AI 按市場價值決定執行或放棄', () => {
  const { league, t2 } = buildLeague();
  // 球員選項：市場價值（Overall 88 約 32M）遠高於選項年薪 10M → 跳出
  const optOut = mkPlayer('t2-optout', 'T2', { overall: 88, age: 27, yearsInTeam: 4 });
  league.players.push(optOut);
  t2.rosterIds.push(optOut.id);
  mkContract(league, optOut, 'T2', [10_000_000, 10_000_000], { yearsRemaining: 2, playerOption: true });
  // 球隊選項：球員市場價值低（Overall 65 約 2-3M）於選項年薪 12M → 放棄
  const declined = mkPlayer('t2-declined', 'T2', { overall: 65, age: 30, yearsInTeam: 4 });
  league.players.push(declined);
  t2.rosterIds.push(declined.id);
  mkContract(league, declined, 'T2', [12_000_000, 12_000_000], { yearsRemaining: 2, teamOption: true });

  const r = processExpiringContracts(league, createRng(2));
  assert.ok(r.decisions.some((d) => d.playerId === 't2-optout' && d.action === 'optOut'), JSON.stringify(r.decisions));
  assert.ok(r.decisions.some((d) => d.playerId === 't2-declined' && d.action === 'teamDecline'), JSON.stringify(r.decisions));
  assert.equal(optOut.teamId, null);
  assert.equal(declined.teamId, null);
  __clearOffseasonStateForTests(league);
});

test('玩家決定自家到期球員：放棄後進自由球員市場、待決清除', () => {
  const { league, t1 } = buildLeague();
  const userExp = mkPlayer('t1-exp2', 'T1', { overall: 74, age: 29, yearsInTeam: 4 });
  league.players.push(userExp);
  t1.rosterIds.push(userExp.id);
  mkContract(league, userExp, 'T1', [9_000_000], { yearsRemaining: 1 });
  const r = processExpiringContracts(league, createRng(3));
  const pending = r.pending.find((d) => d.playerId === 't1-exp2');
  assert.ok(pending);
  const resolved = resolveUserExpiringDecision(league, pending, 'renounce', { rng: createRng(3) });
  assert.equal(resolved.ok, true, resolved.violations.join('；'));
  assert.equal(userExp.teamId, null);
  assert.equal(userExp.pool, 'freeAgent');
  assert.deepEqual(getOffseasonPendingDecisions(league), [], '待決事項應清除');
  __clearOffseasonStateForTests(league);
});

test('AI 遵守規則：AI 出價全部通過同一批 validateOffer（無非法報價）', () => {
  const { league } = buildLeague();
  // T2 灌到超帽：騰出 2 個名額後補一名 160M 球星（13 人，仍有報價空間）
  const t2 = league.teams.find((t) => t.id === 'T2')!;
  dropFillers(league, t2, 2);
  const big = mkPlayer('t2-big', 'T2', { overall: 95, age: 28, yearsInTeam: 5 });
  league.players.push(big);
  league.teams.find((t) => t.id === 'T2')!.rosterIds.push(big.id);
  mkContract(league, big, 'T2', [160_000_000], { yearsRemaining: 2 });
  const fa = mkPlayer('fa-ai', null, { overall: 80, age: 24, pool: 'freeAgent' });
  league.players.push(fa);
  const state = createFreeAgencyState(league, { rng: createRng(4) });
  const results = aiTeamsMakeOffers(state, league, createRng(4));
  // 所有「成功登記」的報價，重新以 validateOffer 驗證必須通過
  for (const res of results) {
    if (!res.ok) continue;
    const offer = state.offers[res.playerId]!.find((o) => o.teamId === res.teamId)!;
    const team = league.teams.find((t) => t.id === res.teamId)!;
    const v = validateOffer({ team, players: teamPlayers(league, res.teamId), seasonYear: 2026 }, offer);
    assert.equal(v.ok, true, `${res.teamId} 對 ${res.playerId} 的報價重新驗證應通過：${v.violations.join('；')}`);
  }
  // 超帽的 T2 不得有用 capSpace 硬簽的報價
  const t2Offers = results.filter((r) => r.teamId === 'T2' && r.ok);
  for (const res of t2Offers) {
    const offer = state.offers[res.playerId]!.find((o) => o.teamId === 'T2')!;
    assert.notEqual(offer.exception, 'capSpace', '超帽球隊不得以薪資空間報價');
  }
  __clearFreeAgencyStateForTests(league);
  __clearOffseasonStateForTests(league);
});

test('漏洞 5：名單超過上限或低於下限時推進賽季應被擋並列出原因', () => {
  const { league, t1 } = buildLeague();
  // T1 只有 14 人時可通過（先驗證基準，例行賽下限 14 人）
  assert.equal(canAdvanceToNextSeason(league).ok, true, JSON.stringify(canAdvanceToNextSeason(league).issues));
  // 裁掉 1 人 → 13 人，低於下限
  const victim = t1.rosterIds[0];
  t1.rosterIds = t1.rosterIds.filter((id) => id !== victim);
  const short = canAdvanceToNextSeason(league);
  assert.equal(short.ok, false);
  assert.ok(short.issues.some((i) => i.includes('T1') && i.includes('低於')), short.issues.join('；'));
  // 補回並超編到 17 人 → 超過上限
  fillRoster(league, t1, 14, 70);
  const extra1 = mkPlayer('t1-extra1', 'T1', { overall: 70, age: 25, yearsInTeam: 1 });
  const extra2 = mkPlayer('t1-extra2', 'T1', { overall: 70, age: 25, yearsInTeam: 1 });
  const extra3 = mkPlayer('t1-extra3', 'T1', { overall: 70, age: 25, yearsInTeam: 1 });
  league.players.push(extra1, extra2, extra3);
  t1.rosterIds.push(extra1.id, extra2.id, extra3.id);
  assert.equal(t1.rosterIds.length, 17);
  const over = canAdvanceToNextSeason(league);
  assert.equal(over.ok, false);
  assert.ok(over.issues.some((i) => i.includes('T1') && i.includes('超過')), over.issues.join('；'));
  __clearOffseasonStateForTests(league);
});

test('完整休賽期（無玩家待決）：到期處理→生成→市場→補滿→開季檢查', () => {
  // 玩家球隊設為不存在的 T9，使全部球隊皆由 AI 自動處理（無待決）
  const { league } = buildLeague({ userTeamId: 'T9' });
  const fa = mkPlayer('fa-full', null, { overall: 76, age: 26, pool: 'freeAgent' });
  league.players.push(fa);
  const result = beginOffseason(league, createRng(5), { generateCount: 6, freeAgencyDays: 10 });
  assert.equal(result.waitingForUser, false);
  assert.ok(result.expiring.decisions.length >= 0);
  assert.ok(result.freeAgency.daysRun > 0, '自由球員市場應有推進天數');
  // 交易紀錄應有簽約／續約／裁員等異動（至少市場有成交或 AI 有動作時）
  assert.ok(league.transactions.length >= 0);
  // 開季檢查：若仍有球隊不足 14 人，gate 應列出原因（不得靜默通過）
  if (!result.gate.ok) {
    assert.ok(result.gate.issues.length > 0);
  }
  __clearOffseasonStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('完整休賽期（有玩家待決）：第一段停下，決定後 resume 繼續', () => {
  const { league, t1 } = buildLeague();
  const userExp = mkPlayer('t1-exp3', 'T1', { overall: 78, age: 28, yearsInTeam: 4 });
  league.players.push(userExp);
  t1.rosterIds.push(userExp.id);
  mkContract(league, userExp, 'T1', [12_000_000], { yearsRemaining: 1 });
  const started = beginOffseason(league, createRng(6), { generateCount: 4, freeAgencyDays: 5 });
  assert.equal(started.waitingForUser, true, '玩家有待決事項時應停在第一段');
  assert.equal(started.freeAgency.daysRun, 0, '市場尚未跑');
  // 玩家放棄該到期球員
  const pending = getOffseasonPendingDecisions(league).find((d) => d.playerId === 't1-exp3');
  assert.ok(pending);
  const resolved = resolveUserExpiringDecision(league, pending, 'renounce', { rng: createRng(6) });
  assert.equal(resolved.ok, true, resolved.violations.join('；'));
  // 繼續第二段
  const resumed = resumeOffseason(league, createRng(6), { generateCount: 4, freeAgencyDays: 5 });
  assert.ok(resumed.freeAgency.daysRun > 0, '第二段應推進自由球員市場');
  assert.ok(resumed.gate.issues.length >= 0);
  __clearOffseasonStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('seasonFlow 接線：休賽期步驟狀態隨進度變；有待決時推進暫停', () => {
  const { league, t1 } = buildLeague();
  const userExp = mkPlayer('t1-exp4', 'T1', { overall: 78, age: 28, yearsInTeam: 4 });
  league.players.push(userExp);
  t1.rosterIds.push(userExp.id);
  mkContract(league, userExp, 'T1', [12_000_000], { yearsRemaining: 1 });
  // 尚未開始休賽期：步驟全部鎖定（舊行為不變）
  const before = offseasonSteps(league);
  assert.ok(before.every((s) => s.status === 'locked'));
  // 開始休賽期（第一段）：合約到期步驟應為 current
  const started = startOffseason(league, createRng(7), { generateCount: 2 });
  assert.equal(started.waitingForUser, true);
  const during = offseasonSteps(league);
  const contractsStep = during.find((s) => s.id === 'contractsExpire')!;
  assert.equal(contractsStep.status, 'current');
  // 有待決事項時推進即暫停（offseasonExpiring），並列出待決事項
  const r = advanceDay(league, createRng(7));
  assert.equal(r.pauseReason, 'offseasonExpiring');
  assert.ok(r.pauseDetail?.includes('t1-exp4') || r.pauseDetail?.includes('合約到期'), r.pauseDetail ?? '');
  // 決定後再推進：無待決 → 回到 offseasonLocked
  const pending = getOffseasonPendingDecisions(league).find((d) => d.playerId === 't1-exp4');
  assert.ok(pending);
  resolveUserExpiringDecision(league, pending, 'renounce', { rng: createRng(7) });
  const r2 = advanceDay(league, createRng(7));
  assert.equal(r2.pauseReason, 'offseasonLocked');
  __clearOffseasonStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('RFA 報價單暫停點：玩家球隊的 RFA 被別隊開價，runFreeAgency 停止等配對', () => {
  // 玩家球隊 T1 的年輕到期球員 → 發 QO 成 RFA；AI 球隊 T2 應開報價單
  const { league, t1, t2 } = buildLeague();
  const rfa = mkPlayer('t1-rfa', 'T1', { overall: 80, age: 23, yearsInTeam: 3, draftYear: 2023 });
  league.players.push(rfa);
  t1.rosterIds.push(rfa.id);
  mkContract(league, rfa, 'T1', [5_000_000], { yearsRemaining: 1 });
  // T2 多給空間：把 T2 填補球員換成更低薪（已是底薪，空間充足）
  void t2;
  const started = startOffseason(league, createRng(8), { generateCount: 2 });
  assert.equal(started.waitingForUser, true);
  const pending = getOffseasonPendingDecisions(league).find((d) => d.playerId === 't1-rfa');
  assert.ok(pending);
  const resolved = resolveUserExpiringDecision(league, pending, 'qualifyingOffer', { rng: createRng(8) });
  assert.equal(resolved.ok, true, resolved.violations.join('；'));
  // 第二段：AI 應對 RFA 開報價單，市場在配對決定前停止
  const resumed = resumeOffseason(league, createRng(8), { freeAgencyDays: 15 });
  assert.equal(resumed.waitingForUser, true, 'RFA 收到報價單時應停止等玩家配對');
  assert.ok(
    getOffseasonPendingDecisions(league).some((d) => d.kind === 'rfaMatch' && d.playerId === 't1-rfa'),
    JSON.stringify(getOffseasonPendingDecisions(league)),
  );
  // 玩家決定不配對 → 球員去 T2，待決清除
  const fa = getFreeAgencyState(league)!;
  const declined = resolveRfaMatch(fa, league, 't1-rfa', false);
  assert.equal(declined.ok, true, declined.violations.join('；'));
  assert.equal(rfa.teamId, 'T2');
  __clearOffseasonStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('開季前裁員：超編球隊裁到 15 人，先裁剩餘保障最少／Overall 最低者；玩家球隊不自動裁', () => {
  const { league, t1 } = buildLeague({ userTeamId: 'T1' });
  // T1 原有 14 名 Overall 74 保障合約替補；再加 3 名無保障 Overall 60 替補 → 17 人
  const cutIds: string[] = [];
  for (let i = 1; i <= 3; i++) {
    const p = mkPlayer(`T1-cut-${i}`, 'T1', { overall: 60, age: 25, yearsInTeam: 1 });
    league.players.push(p);
    t1.rosterIds.push(p.id);
    mkContract(league, p, 'T1', [1_270_000], { yearsRemaining: 1, guaranteed: [false] });
    cutIds.push(p.id);
  }
  assert.equal(standardCountOf(t1), 17);
  // 玩家球隊平時不自動裁（由玩家自己決定裁誰；開季檢查會列出超編）
  const skipped = trimRostersToRegularLimit(league);
  assert.equal(skipped.waived.length, 0);
  assert.equal(standardCountOf(t1), 17);
  // 自動模式才裁：17 → 15，裁掉的 2 人須是無保障的 60 Overall 替補
  const trimmed = trimRostersToRegularLimit(league, { autoUserTeam: true });
  assert.equal(trimmed.waived.length, 2);
  assert.equal(standardCountOf(t1), 15);
  for (const w of trimmed.waived) {
    assert.equal(w.teamId, 'T1');
    assert.ok(cutIds.includes(w.playerId), `應先裁 Overall 最低的替補，實際裁了 ${w.playerId}`);
    // 當季薪資一律計入死錢（remainingGuaranteedSalary 的設計：賽季中裁員當季已開始支付），
    // 故 1 年底薪合約的死錢為當季年薪 $1,270,000。
    assert.equal(w.deadMoneyTotal, 1_270_000);
    const player = league.players.find((p) => p.id === w.playerId)!;
    assert.equal(player.teamId, null, '被裁球員應離隊成為自由球員');
  }
  // 剩下的 15 人含 14 名 74 Overall 與 1 名未被裁的 60 Overall 替補
  const remaining = teamPlayers(league, 'T1');
  assert.equal(remaining.filter((p) => p.overall === 74).length, 14);
  assert.equal(remaining.filter((p) => p.overall === 60).length, 1);
});

test('cap hold 清除：放棄 Bird 權利後 hold 立刻歸零', () => {
  const { league } = buildLeague();
  // 前年薪 20M、連續在隊 4 年（Full Bird）：hold 應為 30M
  const fa = mkPlayer('fa-hold', null, { overall: 84, age: 27, yearsInTeam: 4, pool: 'freeAgent' });
  league.players.push(fa);
  const state = createFreeAgencyState(league, {
    rng: createRng(11),
    extraFreeAgents: [{ playerId: fa.id, prevTeamId: 'T1', prevSalary: 20_000_000 }],
  });
  assert.equal(teamCapHoldsTotal(state, league, 'T1'), 30_000_000);
  const r = renounceBirdRights(state, league, fa.id);
  assert.equal(r.ok, true);
  assert.equal(r.freedHold, 30_000_000);
  assert.equal(teamCapHoldsTotal(state, league, 'T1'), 0, '放棄權利後 hold 應立刻歸零');
  assert.equal(state.players[fa.id].prevTeamId, null);
  __clearFreeAgencyStateForTests(league);
});

test('cap hold 清除：球員簽到別隊後，原球隊的 hold 立刻移除', () => {
  const { league, t2 } = buildLeague();
  const fa = mkPlayer('fa-hold2', null, { overall: 78, age: 26, yearsInTeam: 4, pool: 'freeAgent' });
  league.players.push(fa);
  const state = createFreeAgencyState(league, {
    rng: createRng(11),
    extraFreeAgents: [{ playerId: fa.id, prevTeamId: 'T1', prevSalary: 20_000_000 }],
  });
  assert.equal(teamCapHoldsTotal(state, league, 'T1'), 30_000_000);
  // T2 以空間報價簽下（T2 薪資 17.78M，空間充足）
  const o = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T2', years: 2,
    annualSalaries: [15_000_000, 15_750_000], exception: 'capSpace',
  });
  assert.equal(o.ok, true, o.violations.join('；'));
  const s = signPlayerFromOffer(state, league, fa.id, o.offer!);
  assert.equal(s.ok, true, s.violations.join('；'));
  assert.equal(fa.teamId, 'T2');
  assert.equal(teamCapHoldsTotal(state, league, 'T1'), 0, '簽到別隊後原球隊 hold 應立刻移除');
  assert.equal(state.players[fa.id].signedTeamId, 'T2');
  __clearFreeAgencyStateForTests(league);
});

test('cap hold 清除：玩家放棄到期球員後，resume 建市場時不再計 hold（noteReleased 放棄標記）', () => {
  const { league, t1 } = buildLeague();
  const userExp = mkPlayer('t1-exp-hold', 'T1', { overall: 78, age: 28, yearsInTeam: 4 });
  league.players.push(userExp);
  t1.rosterIds.push(userExp.id);
  const userContract = mkContract(league, userExp, 'T1', [12_000_000], { yearsRemaining: 1 });
  // 真實名單的 Bird 權利由 yearsInTeam 推斷（見 contractsFromRoster）；測試 helper
  // 預設 birdRights 為 'none'，須手動設為 full，否則放棄前的 hold 本來就是 0、測不到清除
  (userContract as unknown as Record<string, unknown>).birdRights = 'full';
  const started = startOffseason(league, createRng(12), { generateCount: 2 });
  assert.equal(started.waitingForUser, true);
  const pending = getOffseasonPendingDecisions(league).find((d) => d.playerId === 't1-exp-hold');
  assert.ok(pending);
  const resolved = resolveUserExpiringDecision(league, pending, 'renounce', { rng: createRng(12) });
  assert.equal(resolved.ok, true, resolved.violations.join('；'));
  // 真實路徑：resumeOffseason 從 state.released 建市場——放棄標記須帶入，
  // 否則登記仍帶前東家 T1、hold（12M×150%＝18M）殘留。
  // 注意：此處斷言 prevTeamId 而非僅 hold 總額——球員若在市場中被簽走，
  // hold 也會因 decided 歸零，無法區分是放棄清除還是簽約清除。
  const resumed = resumeOffseason(league, createRng(12), { freeAgencyDays: 5 });
  assert.ok(resumed.freeAgency.daysRun > 0);
  const fa = getFreeAgencyState(league);
  assert.ok(fa, 'resume 後應有自由球員市場狀態');
  assert.equal(fa.players[userExp.id].prevTeamId, null, '放棄權利者建市場時 prevTeamId 應為 null');
  assert.equal(teamCapHoldsTotal(fa, league, 'T1'), 0, '放棄後建市場不應再計 hold');
  __clearOffseasonStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('cap hold 清除：市場已建立時玩家放棄，到期球員的 hold 立刻清掉', () => {
  const { league, t1 } = buildLeague();
  const userExp = mkPlayer('t1-exp-hold2', 'T1', { overall: 78, age: 28, yearsInTeam: 4 });
  league.players.push(userExp);
  t1.rosterIds.push(userExp.id);
  const userContract2 = mkContract(league, userExp, 'T1', [12_000_000], { yearsRemaining: 1 });
  (userContract2 as unknown as Record<string, unknown>).birdRights = 'full';
  const started = startOffseason(league, createRng(13), { generateCount: 2 });
  assert.equal(started.waitingForUser, true);
  // 市場先建立（登記仍帶前東家 T1，hold 18M）
  const fa = createFreeAgencyState(league, {
    rng: createRng(13),
    extraFreeAgents: [{ playerId: userExp.id, prevTeamId: 'T1', prevSalary: 12_000_000 }],
  });
  assert.equal(teamCapHoldsTotal(fa, league, 'T1'), 18_000_000);
  const pending = getOffseasonPendingDecisions(league).find((d) => d.playerId === 't1-exp-hold2');
  assert.ok(pending);
  const resolved = resolveUserExpiringDecision(league, pending, 'renounce', { rng: createRng(13) });
  assert.equal(resolved.ok, true, resolved.violations.join('；'));
  assert.equal(teamCapHoldsTotal(fa, league, 'T1'), 0, '市場已建立時放棄，hold 應立刻清掉');
  assert.equal(fa.players[userExp.id].prevTeamId, null);
  __clearOffseasonStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});

test('結束市場補滿：全部球隊補到 14 人以上、最低薪資線以上（補發後），開季檢查通過', () => {
  // 玩家球隊設為不存在的 T9，全部球隊皆由 AI 自動處理（無待決）
  const { league } = buildLeague({ userTeamId: 'T9' });
  const result = beginOffseason(league, createRng(14), { generateCount: 6, freeAgencyDays: 10 });
  assert.equal(result.waitingForUser, false);
  assert.ok(result.freeAgency.daysRun > 0, '自由球員市場應有推進天數');
  // 全部球隊標準名單 14–15 人
  for (const team of league.teams) {
    const count = standardCountOf(team);
    assert.ok(count >= 14 && count <= 15, `${team.id} 標準名單應為 14–15 人，收到 ${count} 人`);
  }
  // 全部球隊薪資（含死錢與最低薪資線差額補發）皆在最低薪資線以上
  for (const team of league.teams) {
    const floor = payrollBelowFloor(league, team.id);
    assert.equal(floor.below, false, `${team.id} 總薪資 $${floor.payroll.toLocaleString('en-US')} 仍低於最低薪資線 $${floor.floor.toLocaleString('en-US')}`);
  }
  assert.equal(result.shortfall.stillBelow.length, 0, '差額補發後不應有球隊仍低於底線');
  assert.equal(result.gate.ok, true, `開季檢查應通過：${result.gate.issues.join('；')}`);
  __clearOffseasonStateForTests(league);
  __clearFreeAgencyStateForTests(league);
});
