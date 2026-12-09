/** 階段 6 第二波單元測試：選後簽約與發展。跑法：node --test tests/rookie-contracts.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { generateDraftClass } from '../src/lib/draftProspects.ts';
import { estimateProspect } from '../src/lib/scouting.ts';
import {
  signRookieScale,
  signSecondRound,
  holdDraftRights,
  signRightsHeldPlayer,
  processHeldDraftRights,
  rookieOptionDue,
  aiDecideRookieOption,
  applyRookieOptionPickup,
  runSummerLeague,
  assignToGLeague,
  recallFromGLeague,
  isGLeagueAssigned,
} from '../src/lib/rookieContracts.ts';
import { rookieScaleSalaries, salaryCapForSeason } from '../src/lib/salary.ts';
import { processExpiringContracts, resolveUserExpiringDecision, getOffseasonPendingDecisions, startOffseason, aiTeamsMakeOffers } from '../src/lib/offseason.ts';
import { createFreeAgencyState } from '../src/lib/freeAgency.ts';
import { defaultRotation } from '../src/lib/rotation.ts';
import { findContract, findPlayer, contractGuaranteeDate } from '../src/lib/personnelUtil.ts';
import { remainingGuaranteedSalary } from '../src/lib/waivers.ts';
import { serializeLeague, deserializeLeague } from '../src/lib/rollover.ts';
import { mkPlayer, mkTeam, mkLeague, mkContract, fillRoster } from './phase4-helpers.ts';
import { buildThirtyTeamLeague } from './phase6-helpers.ts';

/** 單隊小聯盟＋一名未簽約新秀（teamId 已設、無合約）。 */
function rookieLeague(opts: { overall?: number; teamSize?: number } = {}) {
  const player = mkPlayer('rookie-1', 'T1', { overall: opts.overall ?? 75, age: 19, draftYear: 2027 });
  (player as unknown as Record<string, unknown>).draftPick = 1;
  const team = mkTeam('T1', [player]);
  const league = mkLeague([team], [player], { seasonYear: 2027, currentDate: '2027-06-25', phase: 'offseason' });
  if (opts.teamSize) fillRoster(league, team, opts.teamSize);
  return { league, team, player };
}

test('新秀級距金額：依順位、跟薪資帽成長（2025 梯 120% 表 × 薪資帽比）', () => {
  // 2027 狀元首年＝2025 狀元首年 $13,825,920 × 176,508,270／154,647,000
  const cap2027 = salaryCapForSeason(2027);
  const expected1 = Math.round((13_825_920 * cap2027) / 154_647_000 / 1000) * 1000;
  const s1 = rookieScaleSalaries(1, 2027);
  assert.equal(s1[0], expected1);
  assert.equal(s1.length, 4);
  // 年薪遞增：第 2 年 ≈ 首年 ×1.05、第 3 年 ≈ 首年 ×1.10
  assert.ok(Math.abs(s1[1]! / s1[0]! - 1.05) < 0.005);
  assert.ok(Math.abs(s1[2]! / s1[0]! - 1.10) < 0.005);
  // 第 30 順位低於狀元、仍為正數
  const s30 = rookieScaleSalaries(30, 2027);
  assert.ok(s30[0]! > 0 && s30[0]! < s1[0]!);
  // 薪資帽成長：2028 年同順位高於 2027 年（約 ＋4%，階段 7 經濟調校後錨點）
  const s1y28 = rookieScaleSalaries(1, 2028);
  assert.ok(Math.abs(s1y28[0]! / s1[0]! - 1.04) < 0.01);
  // 簽約：4 年、前 2 年保證、第 3、4 年球隊選項、optionYear 為第 3 年標籤
  const { league, player } = rookieLeague();
  const contract = signRookieScale(league, player, 1, 2027, { date: '2027-06-25' });
  assert.ok(contract);
  assert.equal(contract.type, 'rookieScale');
  assert.deepEqual(contract.annualSalaries, s1);
  assert.deepEqual(contract.guaranteed, [true, true, false, false]);
  assert.equal(contract.teamOption, true);
  assert.equal(contract.optionYear, '2029-30');
  assert.equal(contract.yearsRemaining, 4);
  assert.equal(contract.contractSource, 'estimated');
  assert.equal(contract.signingException, 'rookieScale');
  // 簽約後進名單、簽約權清除、快照同步
  assert.ok(league.teams[0]!.rosterIds.includes(player.id));
  assert.equal(player.draftRights, null);
  assert.equal(player.teamId, 'T1');
  // 新秀級距不佔薪資空間：重複簽約被擋（已有合約）
  assert.equal(signRookieScale(league, player, 1, 2027), null);
  // 名單滿 21 人時簽不下
  const full = rookieLeague({ teamSize: 21 });
  assert.equal(signRookieScale(full.league, full.player, 5, 2027), null);
});

test('次輪：2 年底薪合約；保留簽約權不佔名單與薪資、3 年後失效', () => {
  const { league, player } = rookieLeague();
  const contract = signSecondRound(league, player, 2027, { date: '2027-06-25' });
  assert.ok(contract);
  assert.equal(contract.type, 'minimum');
  assert.equal(contract.yearsRemaining, BALANCE.draft.secondRoundContractYears);
  assert.deepEqual(contract.guaranteed, [true, false]);
  assert.ok(contract.annualSalaries[0]! > 0);
  assert.ok(league.teams[0]!.rosterIds.includes(player.id));

  // 保留簽約權
  const { league: league2, player: player2 } = rookieLeague();
  player2.draftRights = { teamId: 'T1', expiryYear: 2030 };
  holdDraftRights(league2, player2, 2027, { date: '2027-06-25' });
  assert.equal(player2.teamId, null);
  assert.equal(player2.pool, 'freeAgent');
  assert.deepEqual(player2.draftRights, { teamId: 'T1', expiryYear: 2027 + BALANCE.draft.secondRoundRightsExpiryYears });
  assert.ok(!league2.teams[0]!.rosterIds.includes(player2.id));
  assert.equal(league2.contracts.length, 0);
  // 持有期間可簽下（簽約權持有者）
  const signed = signRightsHeldPlayer(league2, player2, 2028, { date: '2028-07-01' });
  assert.ok(signed);
  assert.equal(player2.teamId, 'T1');
  assert.equal(player2.draftRights, null);

  // 到期失效：2027 屆簽約權到 2030 年失效
  const { league: league3, player: player3 } = rookieLeague();
  player3.draftRights = { teamId: 'T1', expiryYear: 2030 };
  player3.teamId = null;
  player3.pool = 'freeAgent';
  const out = processHeldDraftRights(league3, 2030, { date: '2030-07-01' });
  assert.deepEqual(out.expired, [player3.id]);
  assert.equal(player3.draftRights, null);
  assert.equal(player3.pool, 'freeAgent');
  // 未到期且 Overall ≥60、有名單空間者簽下
  const { league: league4, player: player4 } = rookieLeague({ overall: 65 });
  player4.draftRights = { teamId: 'T1', expiryYear: 2030 };
  player4.teamId = null;
  player4.pool = 'freeAgent';
  const out4 = processHeldDraftRights(league4, 2028, { date: '2028-07-01' });
  assert.deepEqual(out4.signed, [player4.id]);
  assert.equal(player4.teamId, 'T1');
});

test('新秀球隊選項：第 3 年（剩 2 年）與第 4 年（剩 1 年）判定與執行', () => {
  const mkRookieContract = (overall: number, salaries: number[], yearsRemaining: number, optionYear: string) => {
    const player = mkPlayer(`rk-${overall}-${yearsRemaining}`, 'T1', { overall, age: 21, draftYear: 2027 });
    const team = mkTeam('T1', [player]);
    const league = mkLeague([team], [player], { seasonYear: 2028, currentDate: '2028-06-20', phase: 'offseason' });
    const c = mkContract(league, player, 'T1', salaries, {
      yearsRemaining, teamOption: true, optionYear, type: 'rookieScale',
    });
    return { league, player, contract: c };
  };
  // rookieOptionDue
  const y3 = mkRookieContract(80, [10_000_000, 10_000_000], 2, '2029-30');
  assert.equal(rookieOptionDue(y3.contract), 'year3');
  const y4 = mkRookieContract(80, [10_000_000], 1, '2030-31');
  assert.equal(rookieOptionDue(y4.contract), 'year4');
  const noOpt = mkRookieContract(80, [10_000_000, 10_000_000], 2, '2029-30');
  (noOpt.contract as unknown as Record<string, unknown>).type = 'standard';
  assert.equal(rookieOptionDue(noOpt.contract), null);
  // AI 決定：高價值執行、低價值放棄（門檻＝選項年年薪 90%）
  assert.equal(aiDecideRookieOption(y3.league, y3.player, y3.contract), true); // Overall 80、選項年 $10M
  const cheap = mkRookieContract(60, [20_000_000, 20_000_000], 2, '2029-30');
  assert.equal(aiDecideRookieOption(cheap.league, cheap.player, cheap.contract), false);
  // 執行：第 3 年選項 → 保障年＋optionYear 前進為第 4 年標籤
  applyRookieOptionPickup(y3.league, y3.contract, 'year3');
  assert.equal(y3.contract.guaranteed[0], true);
  assert.equal(y3.contract.optionExercised, true);
  assert.equal(y3.contract.optionYear, '2030-31');
  // 執行：第 4 年選項 → optionYear 清空（無更多選項）
  applyRookieOptionPickup(y4.league, y4.contract, 'year4');
  assert.equal(y4.contract.optionYear, null);
  assert.equal(y4.contract.guaranteed[0], true);
});

test('新秀選項接進休賽期流程：AI 自動決定、玩家隊列入待決、玩家執行推進選項年', () => {
  // AI 隊高價值新秀：第 3 年選項自動執行
  const aiPlayer = mkPlayer('rk-ai', 'T2', { overall: 82, age: 21, draftYear: 2027 });
  const aiTeam = mkTeam('T2', [aiPlayer]);
  const userPlayer = mkPlayer('rk-user', 'T1', { overall: 80, age: 21, draftYear: 2027 });
  const userTeam = mkTeam('T1', [userPlayer]);
  const league = mkLeague([userTeam, aiTeam], [aiPlayer, userPlayer], { seasonYear: 2028, currentDate: '2028-06-20', phase: 'offseason', userTeamId: 'T1' });
  mkContract(league, aiPlayer, 'T2', [10_000_000, 10_000_000], { yearsRemaining: 2, teamOption: true, optionYear: '2029-30', type: 'rookieScale' });
  const userContract = mkContract(league, userPlayer, 'T1', [10_000_000, 10_000_000], { yearsRemaining: 2, teamOption: true, optionYear: '2029-30', type: 'rookieScale' });
  const result = processExpiringContracts(league, createRng(3));
  // AI 隊：執行選項、留隊
  assert.ok(result.decisions.some((d) => d.playerId === 'rk-ai' && d.action === 'teamPickUp'));
  assert.equal(league.contracts.find((c) => c.playerId === 'rk-ai')!.optionYear, '2030-31');
  // 玩家隊：列入待決（不自動處理）
  const pending = getOffseasonPendingDecisions(league).find((d) => d.playerId === 'rk-user');
  assert.ok(pending);
  assert.equal(pending.kind, 'teamOption');
  assert.ok(pending.description.includes('第 3 年'));
  // 玩家執行：選項年推進、改為保障年
  const resolved = resolveUserExpiringDecision(league, pending, 'teamPickUp', { rng: createRng(3) });
  assert.equal(resolved.ok, true);
  assert.equal(userContract.optionYear, '2030-31');
  assert.equal(userContract.guaranteed[0], true);
  assert.equal(userContract.yearsRemaining, 2);
});

test('夏季聯賽：打完 5 場、球探誤差半寬 ×0.8', () => {
  const { league } = buildThirtyTeamLeague();
  // 階段 7：夏季聯賽只放符合資格者——合成名單球員須標為本屆新秀才有資格
  // （舊版「年齡 ≤24」會放進所有人；新版見 isSummerLeagueEligible）。
  for (const p of league.players) p.draftYear = 2027;
  const cls = generateDraftClass(2027, createRng(77));
  league.prospects = cls.prospects;
  league.draftScoutState = { grade: 'C', focusedProspectIds: [], daysToDraft: 0 };
  const probe = cls.prospects[0]!;
  const opts = { bias: probe.scoutBias, seedKey: `player:${probe.id}`, grade: 'C' as const, daysToDraft: 0, focused: false };
  const before = estimateProspect(probe, opts).halfWidth;
  const result = runSummerLeague(league, 2027, createRng(78), { date: '2027-08-10' });
  assert.equal(result.gamesPlayed, 75); // 30 隊 × 5 場 ÷ 2
  assert.equal(result.teamsPlayed, 30);
  assert.ok(result.lines.length > 0);
  assert.ok(result.lines.every((l) => l.games >= 1 && l.games <= 5 && l.ppg >= 0));
  // 打完夏季聯賽的新秀誤差縮小 0.8
  assert.equal(probe.summerLeagueShrink, BALANCE.draft.summerLeagueErrorShrink);
  const after = estimateProspect(probe, opts).halfWidth;
  assert.ok(Math.abs(after - before * 0.8) < 1e-9, `半寬 ${before} → ${after}（預期 ×0.8）`);
  // 未打夏季聯賽者不縮小（其他年份新秀）
  const other = generateDraftClass(2028, createRng(79)).prospects[0]!;
  assert.equal(other.summerLeagueShrink, undefined);
});

test('發展聯盟：下放者不進輪替、仍佔名單；召回恢復', () => {
  const players = Array.from({ length: 10 }, (_, i) =>
    mkPlayer(`T1-P${i + 1}`, 'T1', { overall: 78 - i, age: 20 + i, position: (['PG', 'SG', 'SF', 'PF', 'C'] as const)[i % 5] }),
  );
  const team = mkTeam('T1', players);
  const league = mkLeague([team], players, { seasonYear: 2027 });
  const young = players[9]!; // Overall 最低者
  const before = defaultRotation(players);
  assert.ok(before.targetMinutes[young.id] !== undefined || before.benchOrder.includes(young.id) || before.starters.includes(young.id));
  const assigned = assignToGLeague(league, young.id);
  assert.equal(assigned.ok, true);
  assert.equal(isGLeagueAssigned(young), true);
  const after = defaultRotation(players);
  assert.equal(after.targetMinutes[young.id], undefined);
  assert.ok(!after.starters.includes(young.id) && !after.benchOrder.includes(young.id));
  // 仍佔名單
  assert.ok(team.rosterIds.includes(young.id));
  // 召回
  assert.equal(recallFromGLeague(league, young.id).ok, true);
  assert.equal(isGLeagueAssigned(young), false);
  const recalled = defaultRotation(players);
  assert.ok(recalled.targetMinutes[young.id] !== undefined);
  // 自由球員無法下放
  const fa = mkPlayer('fa-1', null, { overall: 70, age: 20, pool: 'freeAgent' });
  league.players.push(fa);
  assert.equal(assignToGLeague(league, fa.id).ok, false);
});

test('簽約權保護：保留簽約權者不進自由球員市場（別隊簽不走）', () => {
  const { league } = buildThirtyTeamLeague();
  const held = mkPlayer('held-1', null, { overall: 68, age: 20, draftYear: 2027, pool: 'freeAgent' });
  held.draftRights = { teamId: 'T01', expiryYear: 2030 };
  league.players.push(held);
  const fa = createFreeAgencyState(league, { rng: createRng(4) });
  assert.equal(fa.players[held.id], undefined);
  // 同時確認一般落選新秀（無簽約權）仍進市場
  const undrafted = mkPlayer('und-1', null, { overall: 62, age: 20, draftYear: 2027, pool: 'freeAgent' });
  undrafted.isUndraftedRookie = true;
  league.players.push(undrafted);
  const fa2 = createFreeAgencyState(league, { rng: createRng(5) });
  // 市場狀態已建立（同季回傳既有狀態）：改以新聯盟驗證落選者進市場
  const { league: league2 } = buildThirtyTeamLeague();
  league2.players.push(undrafted);
  const fa3 = createFreeAgencyState(league2, { rng: createRng(6) });
  assert.ok(fa3.players[undrafted.id]);
  void fa2;
});

test('休賽期重評接線：舊屆簽約權簽下或到期、剛選完那屆本季不重評', () => {
  const team = mkTeam('T1', []);
  const league = mkLeague([team], [], { seasonYear: 2026, currentDate: '2027-06-20', phase: 'offseason' });
  // 舊屆（2026 選進、Overall 65）：休賽期應簽下
  const old = mkPlayer('old-rights', null, { overall: 65, age: 21, draftYear: 2026, pool: 'freeAgent' });
  old.draftRights = { teamId: 'T1', expiryYear: 2029 };
  // 剛選完（2027 選進、Overall 65）：本季不重評（選秀當下已決定保留）
  const fresh = mkPlayer('fresh-rights', null, { overall: 65, age: 20, draftYear: 2027, pool: 'freeAgent' });
  fresh.draftRights = { teamId: 'T1', expiryYear: 2030 };
  // 已到期（2025 選進、expiry 2027）：失效
  const expired = mkPlayer('expired-rights', null, { overall: 65, age: 22, draftYear: 2025, pool: 'freeAgent' });
  expired.draftRights = { teamId: 'T1', expiryYear: 2027 };
  league.players.push(old, fresh, expired);
  const started = startOffseason(league, createRng(8), { autoUserTeam: true, generateCount: 0 });
  assert.equal(started.waitingForUser, false);
  assert.equal(old.teamId, 'T1');
  assert.equal(old.draftRights, null);
  assert.ok(team.rosterIds.includes(old.id));
  assert.equal(fresh.teamId, null);
  assert.ok(fresh.draftRights);
  assert.equal(expired.draftRights, null);
  assert.equal(expired.pool, 'freeAgent');
});

// ------------------------------------------------------------------ 選秀後休賽期名單上限回歸（階段 6 第二波）
// 選秀後球隊帶著 16–17 人進休賽期：舊版 validateOffer／aiTeamsMakeOffers
// 一律用例行賽上限 15 人，母隊續約談判失敗 → 明星被釋出 → 10 季明星留人率
// 從 88% 掉到 38%。休賽期上限應為 21 人（見 salary.ts／offseason.ts 說明）。

test('選秀後休賽期：16 人名單的球隊，剩 1 年合約的明星續約不被名單擋下', () => {
  const { league, teams } = buildThirtyTeamLeague();
  const team = teams.find((t) => t.id === 'T02')!;
  // 模擬選進 2 名新秀後的休賽期名單：5 人 → 16 人
  fillRoster(league, team, 16);
  const star = league.players.find((p) => p.id === 'T02-P1')!;
  star.overall = 93;
  star.age = 25;
  const contract = findContract(league, star.id)!;
  contract.yearsRemaining = 1;
  const result = processExpiringContracts(league, createRng(3), { autoUserTeam: true });
  const after = findPlayer(league, star.id)!;
  assert.equal(after.teamId, 'T02', '明星應續約留隊，不因名單 16 人被釋出');
  assert.ok(findContract(league, star.id), '明星應有續約後的新合約');
  assert.ok(result.decisions.some((d) => d.playerId === star.id && d.action === 'reSign'));
});

test('選秀後休賽期：16 人名單的球隊仍可在自由市場出價（aiTeamsMakeOffers 不跳過）', () => {
  const { league, teams } = buildThirtyTeamLeague();
  const team = teams.find((t) => t.id === 'T02')!;
  fillRoster(league, team, 16);
  const fa = mkPlayer('FA-star', null, { overall: 85, age: 27, pool: 'freeAgent' });
  league.players.push(fa);
  const state = createFreeAgencyState(league, { rng: createRng(5) });
  assert.ok(state.players['FA-star'], '明星自由球員應在市場內');
  const results = aiTeamsMakeOffers(state, league, createRng(6), { autoUserTeam: true });
  const t02Offers = (state.offers['FA-star'] ?? []).filter((o) => o.teamId === 'T02');
  assert.ok(t02Offers.length > 0, 'T02 雖有 16 人仍應出價');
  assert.ok(results.some((r) => r.teamId === 'T02' && r.playerId === 'FA-star' && r.ok));
});

test('新秀合約保障日（階段 6 修正回合）：首輪無保障日、次輪為第 2 年賽季的 1 月 10 日', () => {
  // 首輪：前 2 年保障、第 3、4 年球隊選項（10 月 31 日前決定），沒有 1 月 10 日保障日。
  // 舊版 contractGuaranteeDate 對它亦回傳預設值（2027 簽約者顯示 2028-01-10），
  // 那只是「當季通用預設日」，不是該合約的條款。
  const { league, player } = rookieLeague();
  const c1 = signRookieScale(league, player, 1, 2027, { date: '2027-06-25' });
  assert.ok(c1);
  assert.equal(c1.guaranteeDate, null, '首輪新秀合約不應寫入保障日');
  assert.equal(contractGuaranteeDate(c1, 2027), null);
  assert.equal(contractGuaranteeDate(c1, 2028), null, '保障日不應隨季別冒出舊日期');
  // 首輪第 4 年（未執行選項年）：即使在舊預設日 2028-01-10 之後裁掉，也不產生死錢
  // （舊版：2028-02-01 裁掉會把第 4 年年薪計入死錢；新版：選項未執行＝不欠薪）。
  const s1 = c1.annualSalaries;
  assert.equal(remainingGuaranteedSalary(c1, '2028-02-01', 2027), s1[0]! + s1[1]!);

  // 次輪：2027 簽約 → 第 2 年是 2028-29 賽季 → 保障日 2029-01-10（不是 2028-01-10）。
  const r2 = rookieLeague();
  const c2 = signSecondRound(r2.league, r2.player, 2027, { date: '2027-06-25' });
  assert.ok(c2);
  assert.equal(c2.guaranteeDate, '2029-01-10', '次輪第 2 年非保障，保障日為第 2 年賽季的 1 月 10 日');
  assert.equal(contractGuaranteeDate(c2, 2027), '2029-01-10');
  assert.equal(contractGuaranteeDate(c2, 2028), '2029-01-10', '寫入的絕對日期不隨季別漂移');
  // 死錢：第 2 年在保障日前裁掉不產生死錢、保障日後全額產生（以 2028-29 賽季計）。
  const s2 = c2.annualSalaries;
  assert.equal(remainingGuaranteedSalary(c2, '2028-11-01', 2028), s2[0]!);
  assert.equal(remainingGuaranteedSalary(c2, '2029-01-11', 2028), s2[0]! + s2[1]!);
  // 存檔 round-trip：寫入的保障日留得住、首輪的 null 也留得住。
  const back = deserializeLeague(serializeLeague(r2.league));
  assert.equal(findContract(back, r2.player.id)?.guaranteeDate, '2029-01-10');
  const back1 = deserializeLeague(serializeLeague(league));
  assert.equal(findContract(back1, player.id)?.guaranteeDate, null);
});
