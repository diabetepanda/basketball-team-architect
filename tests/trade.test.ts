/** 階段 5 交易規則模組測試：薪資匹配／TPE／名單限制／交易限制／
 * Stepien 規則／選秀權保護與順延／選秀權到期作廢／validate 不通過時狀態不變。
 * 跑法：node --test tests/trade.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import {
  addMonthsISO,
  applyTrade,
  createInitialDraftPicks,
  ensureDraftPicks,
  freeAgentTradeUnlockDate,
  getDraftPickOverview,
  isTradeDeadlineBlocked,
  maxIncomingSalary,
  normalizeDraftPick,
  normalizeLeagueTradeFields,
  pickSlotForTeam,
  removeExpiredTradeExceptions,
  settleDraftPicksForSeason,
  validateTrade,
  validateTpeFreeAgentSigning,
  type TradeProposal,
} from '../src/lib/trade.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import type { Contract, DraftPick, League, Player, Team, TradeException } from '../src/types.ts';
import { mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

// ------------------------------------------------------------------ 共用 helper

/** 補到 n 人的薪資陣列（首筆＋底薪填充，預設每人 $2M）。 */
function salaries(first: number[], n = 15, filler = 2_000_000): number[] {
  const out = [...first];
  while (out.length < n) out.push(filler);
  return out;
}

interface TradeLeague {
  league: League;
  t1: Team;
  t2: Team;
  t1ps: Player[];
  t2ps: Player[];
}

/** 雙隊聯盟：每隊 15 人（可指定薪資陣列），日期預設 2027-01-15（截止日前）、例行賽階段。 */
function buildTradeLeague(
  t1Salaries: number[],
  t2Salaries: number[],
  opts: { date?: string; phase?: League['season']['phase']; t1Wins?: number; t2Wins?: number } = {},
): TradeLeague {
  const players: Player[] = [];
  const mkRoster = (teamId: string, sals: number[]): Player[] => {
    const list: Player[] = [];
    sals.forEach((s, i) => {
      const p = mkPlayer(`${teamId}-p${i}`, teamId, { overall: 75, age: 27, yearsInTeam: 2 });
      players.push(p);
      list.push(p);
      void s;
    });
    return list;
  };
  const t1ps = mkRoster('T1', t1Salaries);
  const t2ps = mkRoster('T2', t2Salaries);
  const t1 = mkTeam('T1', t1ps, { wins: opts.t1Wins ?? 41, losses: 41 });
  const t2 = mkTeam('T2', t2ps, { wins: opts.t2Wins ?? 41, losses: 41 });
  const league = mkLeague([t1, t2], players, {
    currentDate: opts.date ?? '2027-01-15',
    phase: opts.phase ?? 'regular',
  });
  t1ps.forEach((p, i) => mkContract(league, p, 'T1', [t1Salaries[i] as number], { yearsRemaining: 2 }));
  t2ps.forEach((p, i) => mkContract(league, p, 'T2', [t2Salaries[i] as number], { yearsRemaining: 2 }));
  return { league, t1, t2, t1ps, t2ps };
}

function proposal(over: Partial<TradeProposal> = {}): TradeProposal {
  return {
    fromTeamId: 'T1',
    toTeamId: 'T2',
    fromPlayers: [],
    toPlayers: [],
    fromPicks: [],
    toPicks: [],
    fromTpeId: null,
    toTpeId: null,
    ...over,
  };
}

/** 1 換 1 球員提案（T1 出 fromIdx，T2 出 toIdx）。 */
function swapProposal(fromIdx: number, toIdx: number): TradeProposal {
  return proposal({ fromPlayers: [`T1-p${fromIdx}`], toPlayers: [`T2-p${toIdx}`] });
}

function contractOf(league: League, playerId: string): Contract {
  return league.contracts!.find((c) => c.playerId === playerId)!;
}

function addTpe(team: Team, over: Partial<TradeException> = {}): TradeException {
  const tpe: TradeException = {
    id: `TPE-${team.id}-test-1`,
    teamId: team.id,
    amount: 10_000_000,
    createdDate: '2027-01-01',
    expiresDate: '2028-01-01',
    sourcePlayerId: null,
    ...over,
  };
  if (!team.tradeExceptions) team.tradeExceptions = [];
  team.tradeExceptions.push(tpe);
  return tpe;
}

// ------------------------------------------------------------------ 設定值

test('BALANCE.trade：薪資匹配分級與限制天數皆在設定檔（待查核初值）', () => {
  const t = BALANCE.trade;
  assert.equal(t.salaryMatchTier1Max, 7_500_000);
  assert.equal(t.salaryMatchTier2Max, 29_000_000);
  assert.equal(t.salaryMatchTier1Pct, 2.0);
  assert.equal(t.salaryMatchTier1Plus, 250_000);
  assert.equal(t.salaryMatchTier2Plus, 7_500_000);
  assert.equal(t.salaryMatchTier3Pct, 1.25);
  assert.equal(t.freeAgentTradeBlockMonths, 3);
  assert.equal(t.freeAgentTradeBlockMonthDay, '12-15');
  assert.equal(t.acquiredTradeBlockDays, 60);
  assert.equal(t.extensionTradeBlockMonths, 6);
  assert.equal(t.extensionTradeBlockRaisePct, 0.2);
  assert.equal(t.protectionMaxRolloverYears, 2);
  assert.equal(t.tpeExpiryDays, 365);
  assert.equal(t.draftPickFutureYears, 7);
});

test('maxIncomingSalary：三個分級與超稅一律 125%＋$25 萬', () => {
  assert.equal(maxIncomingSalary(5_000_000, false), 10_250_000); // 200%＋25 萬
  assert.equal(maxIncomingSalary(7_500_000, false), 15_250_000); // 分級邊界仍屬第一級
  assert.equal(maxIncomingSalary(20_000_000, false), 27_500_000); // 換出＋750 萬
  assert.equal(maxIncomingSalary(29_000_000, false), 36_500_000); // 第二／三級交界連續
  assert.equal(maxIncomingSalary(40_000_000, false), 50_250_000); // 125%＋25 萬
  assert.equal(maxIncomingSalary(0, false), 250_000); // 換出 0 元只能換入 25 萬
  assert.equal(maxIncomingSalary(20_000_000, true), 25_250_000); // 超稅一律 125%＋25 萬
  assert.equal(maxIncomingSalary(5_000_000, true), 6_500_000); // 超稅時第一級優惠取消
});

// ------------------------------------------------------------------ 薪資匹配：空間隊直接吸收

test('薪資匹配：薪資空間隊交易後不超過薪資帽即可直接吸收', () => {
  // T1 總薪資 58M（30M＋14×2M）、T2 總薪資 48M（20M＋14×2M），皆遠低於薪資帽。
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  const r = validateTrade(league, swapProposal(0, 0), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
});

test('薪資匹配：薪資空間隊交易後超過薪資帽 → 擋下', () => {
  // T1 送 2M 換 T2 的 120M 球員：交易後 T1 總薪資 58−2＋120＝176M＞薪資帽 164.96M。
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([120_000_000]));
  const r = validateTrade(league, swapProposal(1, 0), '2027-01-15');
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('薪資空間不足')), JSON.stringify(r.violations));
});

// ------------------------------------------------------------------ 薪資匹配：超帽隊三個分級

test('薪資匹配：超帽隊第一級（換出 $0–$7.5M：200%＋$25 萬）', () => {
  // T1 總薪資 187M（100M＋40M＋20M＋5M＋11×2M），超帽未超稅。
  const { league } = buildTradeLeague(
    salaries([100_000_000, 40_000_000, 20_000_000, 5_000_000], 15),
    salaries([10_000_000, 11_000_000]),
  );
  // 送 5M 換 10M：上限 10.25M → 通過
  const ok = validateTrade(league, swapProposal(3, 0), '2027-01-15');
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
  // 送 5M 換 11M：超過 10.25M → 擋下
  const bad = validateTrade(league, swapProposal(3, 1), '2027-01-15');
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('薪資匹配')), JSON.stringify(bad.violations));
});

test('薪資匹配：超帽隊第二級（換出 $7.5M–$29M：換出＋$750 萬）', () => {
  const { league } = buildTradeLeague(
    salaries([100_000_000, 40_000_000, 20_000_000, 5_000_000], 15),
    salaries([27_000_000, 28_000_000]),
  );
  // 送 20M 換 27M：上限 27.5M → 通過
  const ok = validateTrade(league, swapProposal(2, 0), '2027-01-15');
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
  // 送 20M 換 28M：超過 27.5M → 擋下
  const bad = validateTrade(league, swapProposal(2, 1), '2027-01-15');
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('薪資匹配')), JSON.stringify(bad.violations));
});

test('薪資匹配：超帽隊第三級（換出 $29M 以上：125%＋$25 萬）', () => {
  const { league } = buildTradeLeague(
    salaries([100_000_000, 40_000_000, 20_000_000, 5_000_000], 15),
    salaries([50_000_000, 51_000_000]),
  );
  // 送 40M 換 50M：上限 50.25M → 通過
  const ok = validateTrade(league, swapProposal(1, 0), '2027-01-15');
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
  // 送 40M 換 51M：超過 50.25M → 擋下
  const bad = validateTrade(league, swapProposal(1, 1), '2027-01-15');
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('薪資匹配')), JSON.stringify(bad.violations));
});

// ------------------------------------------------------------------ 薪資匹配：超稅隊更嚴格

test('薪資匹配：超稅隊一律 125%＋$25 萬（第二級優惠取消）', () => {
  // T1 總薪資 212M（170M＋14×3M），已超過奢侈稅線 200.428M。
  // 送 20M 換 26M：第二級本可換到 27.5M，但超稅上限只有 25.25M → 擋下。
  const { league } = buildTradeLeague(
    salaries([170_000_000, 20_000_000], 15, 3_000_000),
    salaries([26_000_000, 25_000_000]),
  );
  const bad = validateTrade(league, swapProposal(1, 0), '2027-01-15');
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('薪資匹配') && v.includes('超稅')), JSON.stringify(bad.violations));
  // 同樣換入 25M 在上限內 → 通過
  const ok = validateTrade(league, swapProposal(1, 1), '2027-01-15');
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
});

test('薪資匹配：未超稅的超帽隊同樣交易可通過（對照組）', () => {
  // T1 總薪資 187M（超帽未超稅），送 20M 換 26M：第二級上限 27.5M → 通過。
  const { league } = buildTradeLeague(
    salaries([100_000_000, 40_000_000, 20_000_000, 5_000_000], 15),
    salaries([26_000_000]),
  );
  const r = validateTrade(league, swapProposal(2, 0), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
});

// ------------------------------------------------------------------ TPE

test('TPE：產生——超帽隊送出多於換入時，差額成為一年期交易特例', () => {
  const { league, t1 } = buildTradeLeague(
    salaries([100_000_000, 40_000_000, 20_000_000, 5_000_000], 15),
    salaries([5_000_000]),
  );
  // T1（187M，超帽）送 20M 換 5M → 產生 15M 的 TPE
  const r = applyTrade(league, swapProposal(2, 0), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  assert.equal(t1.tradeExceptions!.length, 1);
  const tpe = t1.tradeExceptions![0];
  assert.equal(tpe.amount, 15_000_000);
  assert.equal(tpe.createdDate, '2027-01-15');
  assert.equal(tpe.expiresDate, '2028-01-15'); // 建立日＋365 天
  assert.equal(tpe.sourcePlayerId, 'T1-p2');
  assert.ok(r.transaction!.description.includes('T1'));
});

test('TPE：不產生——薪資帽下隊伍送出多於換入時不產生特例', () => {
  const { league, t1 } = buildTradeLeague(salaries([30_000_000]), salaries([5_000_000]));
  const r = applyTrade(league, swapProposal(0, 0), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  assert.equal(t1.tradeExceptions!.length, 0);
});

test('TPE：吸收——用 TPE 吸收別隊球員，額度內直接通過、餘額保留', () => {
  // T2 14 人、總薪資 46M（20M＋13×2M），持有 10M 的 TPE；T1 送 8M 球員，T2 只出 TPE。
  const { league, t1, t2 } = buildTradeLeague(salaries([8_000_000]), salaries([20_000_000], 14));
  const tpe = addTpe(t2, { amount: 10_000_000 });
  const r = applyTrade(league, proposal({ fromPlayers: ['T1-p0'], toTpeId: tpe.id }), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  assert.equal(t2.rosterIds.length, 15);
  assert.equal(t1.rosterIds.length, 14);
  assert.equal(league.players.find((p) => p.id === 'T1-p0')!.teamId, 'T2');
  // 用掉 8M，餘額 2M 保留
  assert.equal(t2.tradeExceptions!.length, 1);
  assert.equal(t2.tradeExceptions![0].amount, 2_000_000);
});

test('TPE：吸收——用完整額吸收後特例移除', () => {
  const { league, t2 } = buildTradeLeague(salaries([10_000_000]), salaries([20_000_000], 14));
  const tpe = addTpe(t2, { amount: 10_000_000 });
  const r = applyTrade(league, proposal({ fromPlayers: ['T1-p0'], toTpeId: tpe.id }), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  assert.equal(t2.tradeExceptions!.length, 0);
});

test('TPE：吸收超過額度時，超出部分可改走薪資空間（不與換出薪資合併）', () => {
  // T2 總薪資 46M（帽下），持有 10M 的 TPE，想吸收 12M 球員：
  // TPE 吸收 10M，剩餘 2M 改走薪資空間（交易後 48M 仍在帽下）→ 通過。
  // 超出部分若在超帽隊身上，則須另走薪資匹配（見「不能合併」測試）。
  const { league } = buildTradeLeague(salaries([12_000_000]), salaries([20_000_000], 14));
  const t2 = league.teams.find((t) => t.id === 'T2')!;
  const tpe = addTpe(t2, { amount: 10_000_000 });
  const r = validateTrade(league, proposal({ fromPlayers: ['T1-p0'], toTpeId: tpe.id }), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
});

test('TPE：不能合併——TPE 額度不能加進換出薪資算匹配', () => {
  // T2 總薪資 192M（超帽未超稅），送 10M 球員、持 5M 的 TPE，想換 23M 球員。
  // 正確算法：TPE 吸收 5M，剩餘 18M 按換出 10M 匹配，上限 17.5M → 擋下。
  // 若錯把 TPE 加進換出（15M → 上限 22.5M）就會誤放行，本測試即防此漏洞。
  const { league, t2 } = buildTradeLeague(
    salaries([23_000_000]),
    salaries([100_000_000, 40_000_000, 20_000_000, 10_000_000], 15),
  );
  const tpe = addTpe(t2, { amount: 5_000_000 });
  const bad = validateTrade(
    league,
    proposal({ fromPlayers: ['T1-p0'], toPlayers: ['T2-p3'], toTpeId: tpe.id }),
    '2027-01-15',
  );
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('薪資匹配')), JSON.stringify(bad.violations));
  // 同樣條件、換入改為 22M：剩餘 17M ≤ 上限 17.5M → 通過
  const { league: league2, t2: t2b } = buildTradeLeague(
    salaries([22_000_000]),
    salaries([100_000_000, 40_000_000, 20_000_000, 10_000_000], 15),
  );
  const tpe2 = addTpe(t2b, { amount: 5_000_000 });
  const ok = validateTrade(
    league2,
    proposal({ fromPlayers: ['T1-p0'], toPlayers: ['T2-p3'], toTpeId: tpe2.id }),
    '2027-01-15',
  );
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
});

test('TPE：一年到期——到期日當天仍可用，隔天不可用；到期特例可清理', () => {
  // 到期日 2027-06-01 已過交易截止日，故用休賽期階段驗證（截止日規則不擋休賽期交易）。
  const { league, t2 } = buildTradeLeague(salaries([8_000_000]), salaries([20_000_000], 14), {
    date: '2027-06-01',
    phase: 'offseason',
  });
  const tpe = addTpe(t2, { amount: 10_000_000, createdDate: '2026-06-01', expiresDate: '2027-06-01' });
  const onDay = validateTrade(league, proposal({ fromPlayers: ['T1-p0'], toTpeId: tpe.id }), '2027-06-01');
  assert.equal(onDay.ok, true, JSON.stringify(onDay.violations));
  const afterDay = validateTrade(league, proposal({ fromPlayers: ['T1-p0'], toTpeId: tpe.id }), '2027-06-02');
  assert.equal(afterDay.ok, false);
  assert.ok(afterDay.violations.some((v) => v.includes('交易特例已到期')), JSON.stringify(afterDay.violations));
  // 清理：2027-06-02 時該 TPE 被移除
  const removed = removeExpiredTradeExceptions(league, '2027-06-02');
  assert.equal(removed.length, 1);
  assert.equal(t2.tradeExceptions!.length, 0);
  // 到期日當天清理不移除
  addTpe(t2, { amount: 5_000_000, id: 'TPE-T2-test-2', createdDate: '2026-06-01', expiresDate: '2027-06-01' });
  assert.equal(removeExpiredTradeExceptions(league, '2027-06-01').length, 0);
});

test('TPE：不能簽自由球員', () => {
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  const r = validateTpeFreeAgentSigning(league, 'T1');
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('不能用來簽自由球員')), JSON.stringify(r.violations));
});

test('TPE：使用特例卻沒有換入任何球員 → 擋下', () => {
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000], 14));
  const t2 = league.teams.find((t) => t.id === 'T2')!;
  const tpe = addTpe(t2);
  // T2 用 TPE 吸收 T1-p0（30M）：TPE 吸收 10M，剩餘 20M 走薪資空間（T2 46M＋20M＝66M 在帽下）→ 通過
  const r = validateTrade(league, proposal({ fromPlayers: ['T1-p0'], toTpeId: tpe.id }), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  // T1 用 TPE 卻沒換入任何球員（toPlayers 為空）→ 擋下
  const tpe1 = addTpe(league.teams.find((t) => t.id === 'T1')!, { id: 'TPE-T1-test-1' });
  const bad = validateTrade(
    league,
    proposal({ fromPlayers: ['T1-p0'], fromTpeId: tpe1.id, toPlayers: [] }),
    '2027-01-15',
  );
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('交易特例') && v.includes('沒有換入任何球員')), JSON.stringify(bad.violations));
});

// ------------------------------------------------------------------ 名單限制

test('名單限制：例行賽交易後超過 15 人 → 擋下', () => {
  const { league } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000]));
  // T1 送 1 人換 2 人 → 16 人
  const r = validateTrade(
    league,
    proposal({ fromPlayers: ['T1-p0'], toPlayers: ['T2-p0', 'T2-p1'] }),
    '2027-01-15',
  );
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('名單限制')), JSON.stringify(r.violations));
});

test('名單限制：例行賽交易後低於 14 人 → 擋下', () => {
  // T2 只有 13 人起手（測交易後下限用），T1 送 2 人換 1 張選秀權 → T1 剩 13 人。
  const { league } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000], 13));
  ensureDraftPicks(league);
  const r = validateTrade(
    league,
    proposal({ fromPlayers: ['T1-p0', 'T1-p1'], fromPicks: [], toPicks: ['PICK-T2-2027-R2'] }),
    '2027-01-15',
  );
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('名單限制') && v.includes('低於下限')), JSON.stringify(r.violations));
});

test('名單限制：休賽期最多 21 人——21 人通過、22 人擋下', () => {
  // T1 休賽期 20 人，送 1 人換 2 人 → 21 人（通過）；送選秀權換 2 人 → 22 人（擋下）。
  const mkOffseason = (t1n: number) => {
    const { league } = buildTradeLeague(salaries([2_000_000], t1n), salaries([2_000_000]), {
      date: '2027-06-15',
      phase: 'offseason',
    });
    ensureDraftPicks(league);
    return league;
  };
  const leagueOk = mkOffseason(20);
  const ok = validateTrade(
    leagueOk,
    proposal({ fromPlayers: ['T1-p0'], toPlayers: ['T2-p0', 'T2-p1'] }),
    '2027-06-15',
  );
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
  const leagueBad = mkOffseason(20);
  const bad = validateTrade(
    leagueBad,
    proposal({ fromPicks: ['PICK-T1-2027-R2'], toPlayers: ['T2-p0', 'T2-p1'] }),
    '2027-06-15',
  );
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('名單限制') && v.includes('休賽期')), JSON.stringify(bad.violations));
});

// ------------------------------------------------------------------ 交易限制

test('交易限制：剛簽約自由球員——簽約後 3 個月或 12 月 15 日之前不能交易（取較晚者）', () => {
  // 2026-07-01 簽約：＋3 個月＝10-01，12 月 15 日較晚 → 解禁日 2026-12-15。
  assert.equal(freeAgentTradeUnlockDate('2026-07-01'), '2026-12-15');
  // 2026-10-20 簽約：＋3 個月＝2027-01-20，比 12 月 15 日晚 → 解禁日 2027-01-20。
  assert.equal(freeAgentTradeUnlockDate('2026-10-20'), '2027-01-20');
  // 2027-01-10 簽約（季中）：所屬賽季為 2026-27，12 月 15 日已過 → 解禁日為＋3 個月。
  assert.equal(freeAgentTradeUnlockDate('2027-01-10'), '2027-04-10');

  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]), { date: '2026-12-01' });
  contractOf(league, 'T1-p0').signedDate = '2026-07-01';
  const blocked = validateTrade(league, swapProposal(0, 0), '2026-12-01');
  assert.equal(blocked.ok, false);
  assert.ok(blocked.violations.some((v) => v.includes('剛簽約限制') && v.includes('2026-12-15')), JSON.stringify(blocked.violations));
  // 解禁日當天可交易
  const allowed = validateTrade(league, swapProposal(0, 0), '2026-12-15');
  assert.equal(allowed.ok, true, JSON.stringify(allowed.violations));
});

test('交易限制：剛交易來的球員 60 天內不能與其他球員合併換出（單獨換出可以）', () => {
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  contractOf(league, 'T1-p0').acquiredViaTradeDate = '2026-12-20'; // 交易日 2027-01-15 為取得後 26 天
  // 與另一名球員合併（2 換 2，名單不變）→ 擋下
  const combined = validateTrade(
    league,
    proposal({ fromPlayers: ['T1-p0', 'T1-p1'], toPlayers: ['T2-p0', 'T2-p1'] }),
    '2027-01-15',
  );
  assert.equal(combined.ok, false);
  assert.ok(combined.violations.some((v) => v.includes('剛交易合併限制')), JSON.stringify(combined.violations));
  // 單獨換出 → 通過
  const alone = validateTrade(league, swapProposal(0, 0), '2027-01-15');
  assert.equal(alone.ok, true, JSON.stringify(alone.violations));
  // 滿 60 天後合併可換出（2026-11-01 取得 → 2027-01-15 已 75 天）
  contractOf(league, 'T1-p0').acquiredViaTradeDate = '2026-11-01';
  const after60 = validateTrade(
    league,
    proposal({ fromPlayers: ['T1-p0', 'T1-p1'], toPlayers: ['T2-p0', 'T2-p1'] }),
    '2027-01-15',
  );
  assert.equal(after60.ok, true, JSON.stringify(after60.violations));
});

test('交易限制：剛續約且加薪 ≥20% 的球員 6 個月內不能交易', () => {
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  const c = contractOf(league, 'T1-p0');
  c.extensionDate = '2026-12-01';
  c.extensionRaisePct = 0.25;
  const blocked = validateTrade(league, swapProposal(0, 0), '2027-01-15');
  assert.equal(blocked.ok, false);
  assert.ok(blocked.violations.some((v) => v.includes('剛續約限制')), JSON.stringify(blocked.violations));
  // 加薪 15%（＜20%）→ 不受限
  c.extensionRaisePct = 0.15;
  const smallRaise = validateTrade(league, swapProposal(0, 0), '2027-01-15');
  assert.equal(smallRaise.ok, true, JSON.stringify(smallRaise.violations));
  // 加薪 25% 但已過 6 個月（2026-06-01 續約 → 2027-01-15 已 7 個半月）→ 不受限
  c.extensionRaisePct = 0.25;
  c.extensionDate = '2026-06-01';
  const after6mo = validateTrade(league, swapProposal(0, 0), '2027-01-15');
  assert.equal(after6mo.ok, true, JSON.stringify(after6mo.violations));
});

test('交易限制：有不可交易條款（no-trade clause）的球員不得被交易', () => {
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  contractOf(league, 'T1-p0').noTradeClause = true;
  const r = validateTrade(league, swapProposal(0, 0), '2027-01-15');
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('不可交易條款')), JSON.stringify(r.violations));
});

test('交易限制：交易截止日後到總冠軍賽結束前不能交易（截止日當天可、隔天不可、休賽期可）', () => {
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  assert.equal(isTradeDeadlineBlocked(league, '2027-02-08'), false); // 截止日當天可交易
  assert.equal(isTradeDeadlineBlocked(league, '2027-02-09'), true); // 隔天禁
  const blocked = validateTrade(league, swapProposal(0, 0), '2027-02-09');
  assert.equal(blocked.ok, false);
  assert.ok(blocked.violations.some((v) => v.includes('交易截止日已過')), JSON.stringify(blocked.violations));
  const onDay = validateTrade(league, swapProposal(0, 0), '2027-02-08');
  assert.equal(onDay.ok, true, JSON.stringify(onDay.violations));
  // 休賽期（階段 offseason）即使已過截止日也可交易
  const { league: offLeague } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]), {
    date: '2027-06-15',
    phase: 'offseason',
  });
  assert.equal(isTradeDeadlineBlocked(offLeague, '2027-06-15'), false);
  const offOk = validateTrade(offLeague, swapProposal(0, 0), '2027-06-15');
  assert.equal(offOk.ok, true, JSON.stringify(offOk.violations));
});

// ------------------------------------------------------------------ 提案形狀

test('validateTrade：提案形狀錯誤——同隊交易、球員不存在、歸屬不符、選秀權不屬於該隊', () => {
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  const sameTeam = validateTrade(league, proposal({ fromTeamId: 'T1', toTeamId: 'T1', fromPlayers: ['T1-p0'] }), '2027-01-15');
  assert.ok(sameTeam.violations.some((v) => v.includes('同一隊')));
  const missing = validateTrade(league, proposal({ fromPlayers: ['T1-nope'] }), '2027-01-15');
  assert.ok(missing.violations.some((v) => v.includes('球員不存在')));
  const wrongTeam = validateTrade(league, proposal({ fromPlayers: ['T2-p0'] }), '2027-01-15');
  assert.ok(wrongTeam.violations.some((v) => v.includes('歸屬不符')));
  ensureDraftPicks(league);
  const wrongPick = validateTrade(league, proposal({ fromPicks: ['PICK-T2-2027-R1'] }), '2027-01-15');
  assert.ok(wrongPick.violations.some((v) => v.includes('選秀權歸屬不符')));
  const empty = validateTrade(league, proposal({}), '2027-01-15');
  assert.ok(empty.violations.some((v) => v.includes('沒有提出任何籌碼')));
  const badDate = validateTrade(league, swapProposal(0, 0), 'not-a-date');
  assert.ok(badDate.violations.some((v) => v.includes('交易日期格式不正確')));
});

// ------------------------------------------------------------------ Stepien 規則

test('Stepien 規則：交易後連續兩年沒有首輪 → 擋下；只少一年可通過', () => {
  const { league } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000]));
  ensureDraftPicks(league);
  // T1 一次送出 2027＋2028 首輪 → 交易後 2027、2028 連續兩年無首輪
  const bad = validateTrade(
    league,
    proposal({
      fromPlayers: ['T1-p0'],
      fromPicks: ['PICK-T1-2027-R1', 'PICK-T1-2028-R1'],
      toPlayers: ['T2-p0'],
    }),
    '2027-01-15',
  );
  assert.equal(bad.ok, false);
  assert.ok(
    bad.violations.some((v) => v.includes('Stepien') && v.includes('2027') && v.includes('2028')),
    JSON.stringify(bad.violations),
  );
  // 只送 2027 首輪（2028 還在）→ 通過
  const ok = validateTrade(
    league,
    proposal({
      fromPlayers: ['T1-p0'],
      fromPicks: ['PICK-T1-2027-R1'],
      toPlayers: ['T2-p0'],
    }),
    '2027-01-15',
  );
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
});

// ------------------------------------------------------------------ 選秀權：建立／總覽／正規化

test('createInitialDraftPicks：開局每隊未來 7 年首輪＋次輪共 420 張', () => {
  const teams = Array.from({ length: 30 }, (_, i) => mkTeam(`T${i}`, []));
  const picks = createInitialDraftPicks(teams, 2027);
  assert.equal(picks.length, 420);
  assert.equal(new Set(picks.map((p) => p.id)).size, 420);
  assert.ok(picks.every((p) => p.currentTeamId === p.originalTeamId && p.status === 'held'));
  assert.equal(picks.filter((p) => p.season === 2027 && p.round === 1).length, 30);
  assert.equal(picks.filter((p) => p.season === 2033).length, 60);
  assert.equal(picks.filter((p) => p.season === 2034).length, 0);
});

test('ensureDraftPicks：聯盟無選秀權時補建 420 張並同步 draftPickIds；已有時不動', () => {
  const { league, t1 } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000]));
  assert.equal(league.picks.length, 0);
  const picks = ensureDraftPicks(league);
  assert.equal(picks.length, 28); // 本測試聯盟只有 2 隊：2×7×2
  assert.equal(league.draftPicks!.length, 28);
  assert.equal(league.picks.length, 28);
  assert.equal(t1.draftPickIds.length, 14);
  assert.ok(t1.draftPickIds.includes('PICK-T1-2027-R1'));
  const again = ensureDraftPicks(league);
  assert.equal(again.length, 28); // 已有選秀權時不重建
});

test('normalizeDraftPick：舊形狀（ownerTeamId／字串保護／無 status）補預設值', () => {
  const old = normalizeDraftPick({
    id: 'PICK-ATL-2027-R1',
    ownerTeamId: 'BOS',
    originalTeamId: 'ATL',
    season: 2027,
    round: 1,
    protection: 'top-4 protected',
    tradeable: true,
  });
  assert.equal(old.currentTeamId, 'BOS');
  assert.equal(old.ownerTeamId, 'BOS');
  assert.equal(old.status, 'held');
  assert.equal(old.protection, 'top-4 protected'); // 字串原樣保留，讀取時即時解析
  assert.equal(old.owedTeamId, 'BOS'); // 持有者不是原屬球隊 → 債權人即持有者
  const own = normalizeDraftPick({
    id: 'PICK-ATL-2027-R1',
    ownerTeamId: 'ATL',
    originalTeamId: 'ATL',
    season: 2027,
    round: 1,
    protection: null,
    tradeable: true,
  });
  assert.equal(own.owedTeamId, null);
  assert.throws(() => normalizeDraftPick({ ownerTeamId: 'ATL' }), /缺少 id/);
  assert.throws(() => normalizeDraftPick(null), /不是物件/);
});

test('normalizeLeagueTradeFields：舊存檔只有 picks 時同步 draftPicks、不憑空產生選秀權', () => {
  const { league } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000]));
  league.picks = [normalizeDraftPick({
    id: 'PICK-T1-2027-R1', ownerTeamId: 'T1', originalTeamId: 'T1',
    season: 2027, round: 1, protection: null, tradeable: true,
  })];
  delete (league as Record<string, unknown>).draftPicks;
  normalizeLeagueTradeFields(league);
  assert.equal(league.draftPicks!.length, 1);
  assert.equal(league.draftPicks![0].id, 'PICK-T1-2027-R1');
  assert.equal(league.draftPicks![0], league.picks[0]); // 同一批物件
});

test('getDraftPickOverview：每隊擁有的選秀權（含別隊原屬的、保護條件）', () => {
  const { league } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000]));
  ensureDraftPicks(league);
  const pick = league.picks.find((p) => p.id === 'PICK-T1-2027-R1')!;
  pick.currentTeamId = 'T2';
  pick.ownerTeamId = 'T2';
  pick.owedTeamId = 'T2';
  pick.protection = { topN: 4, rolloverYears: 2, convertsToSecondRound: true };
  const overview = getDraftPickOverview(league);
  const t1 = overview.find((o) => o.teamId === 'T1')!;
  const t2 = overview.find((o) => o.teamId === 'T2')!;
  assert.equal(t1.picks.length, 13);
  assert.equal(t2.picks.length, 15);
  const moved = t2.picks.find((p) => p.id === 'PICK-T1-2027-R1')!;
  assert.equal(moved.originalTeamId, 'T1');
  assert.equal(moved.season, 2027);
  assert.equal(moved.round, 1);
  assert.ok(moved.protection!.includes('前 4 順位保護'), moved.protection!);
  assert.ok(moved.protection!.includes('轉第二輪'), moved.protection!);
  assert.equal(moved.owedTeamId, 'T2');
});

test('pickSlotForTeam：依當季戰績排名，勝率最低者為第 1 順位', () => {
  const { league } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000]), {
    t1Wins: 10,
    t2Wins: 60,
  });
  league.teams.find((t) => t.id === 'T1')!.losses = 72;
  league.teams.find((t) => t.id === 'T2')!.losses = 22;
  assert.equal(pickSlotForTeam(league, 'T1'), 1);
  assert.equal(pickSlotForTeam(league, 'T2'), 2);
});

// ------------------------------------------------------------------ 選秀權保護與順延／到期作廢

function pickLeagueWithPick(pick: DraftPick, t1Wins = 10, t2Wins = 60): League {
  const { league } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000]), { t1Wins, t2Wins });
  league.teams.find((t) => t.id === 'T1')!.losses = 72;
  league.teams.find((t) => t.id === 'T2')!.losses = 22;
  league.picks = [pick];
  league.draftPicks = [pick];
  return league;
}

/** 結算後重新讀取選秀權（normalizeLeagueTradeFields 會以正規化後的新物件取代原物件，
 * 測試手上的舊參照會過期，故一律以此函式重讀）。 */
function settledPick(league: League, id: string): DraftPick {
  return league.picks.find((p) => p.id === id)!;
}

test('選秀權保護：觸發時順延下一年，持有者回到原屬球隊、債權保留', () => {
  const pick: DraftPick = {
    id: 'PICK-T1-2027-R1', currentTeamId: 'T2', originalTeamId: 'T1',
    season: 2027, round: 1,
    protection: { topN: 4, rolloverYears: 2, convertsToSecondRound: false },
    status: 'held', owedTeamId: 'T2', rolloversUsed: 0,
  };
  const league = pickLeagueWithPick(pick);
  // T1 戰績最差 → 第 1 順位，落在前 4 保護內
  const actions = settleDraftPicksForSeason(league, 2027);
  const after = settledPick(league, pick.id);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].action, 'rollover');
  assert.equal(after.season, 2028);
  assert.equal(after.rolloversUsed, 1);
  assert.equal(after.currentTeamId, 'T1'); // 本年留在原屬球隊
  assert.equal(after.owedTeamId, 'T2'); // 債權保留，下一年再判定
  assert.equal(after.status, 'held');
  assert.ok(league.transactions.some((t) => t.pickIds.includes(pick.id) && t.description.includes('順延')));
  assert.ok(league.history.some((h) => h.title.includes('順延')));
});

test('選秀權保護：順延上限用完且不轉第二輪 → 直接移交給受讓球隊', () => {
  const pick: DraftPick = {
    id: 'PICK-T1-2027-R1', currentTeamId: 'T2', originalTeamId: 'T1',
    season: 2027, round: 1,
    protection: { topN: 4, rolloverYears: 2, convertsToSecondRound: false },
    status: 'held', owedTeamId: 'T2', rolloversUsed: 2, // 已順延 2 次＝上限
  };
  const league = pickLeagueWithPick(pick);
  const actions = settleDraftPicksForSeason(league, 2027);
  const after = settledPick(league, pick.id);
  assert.equal(actions[0].action, 'convey');
  assert.equal(after.status, 'conveyed');
  assert.equal(after.currentTeamId, 'T2');
});

test('選秀權保護：順延上限用完且轉第二輪 → 轉為下一年第二輪、移交給受讓球隊', () => {
  const pick: DraftPick = {
    id: 'PICK-T1-2027-R1', currentTeamId: 'T2', originalTeamId: 'T1',
    season: 2027, round: 1,
    protection: { topN: 4, rolloverYears: 1, convertsToSecondRound: true },
    status: 'held', owedTeamId: 'T2', rolloversUsed: 1, // 已順延 1 次＝上限
  };
  const league = pickLeagueWithPick(pick);
  const actions = settleDraftPicksForSeason(league, 2027);
  const after = settledPick(league, pick.id);
  assert.equal(actions[0].action, 'convert');
  assert.equal(after.round, 2);
  assert.equal(after.season, 2028);
  assert.equal(after.currentTeamId, 'T2');
  assert.equal(after.protection, null);
  assert.equal(after.status, 'held');
});

test('選秀權保護：未觸發保護（順位在保護外）→ 移交給受讓球隊', () => {
  const pick: DraftPick = {
    id: 'PICK-T1-2027-R1', currentTeamId: 'T2', originalTeamId: 'T1',
    season: 2027, round: 1,
    protection: { topN: 4, rolloverYears: 2, convertsToSecondRound: false },
    status: 'held', owedTeamId: 'T2', rolloversUsed: 0,
  };
  // T1 戰績好（60 勝）→ 第 2 順位？兩隊聯盟中 T1 仍是第 1 順位；改讓 T1 為 60 勝、T2 為 10 勝
  const league = pickLeagueWithPick(pick, 60, 10);
  league.teams.find((t) => t.id === 'T1')!.losses = 22;
  league.teams.find((t) => t.id === 'T2')!.losses = 72;
  assert.equal(pickSlotForTeam(league, 'T1'), 2); // 第 2 順位，不在前 4？第 2 順位仍在前 4 內！
  // 兩隊聯盟順位只有 1–2 名，永遠在前 4 保護內；改用 topN: 1（狀元保護）驗證未觸發
  pick.protection = { topN: 1, rolloverYears: 2, convertsToSecondRound: false };
  const actions = settleDraftPicksForSeason(league, 2027);
  const after = settledPick(league, pick.id);
  assert.equal(actions[0].action, 'convey');
  assert.equal(after.status, 'conveyed');
  assert.equal(after.currentTeamId, 'T2');
});

test('選秀權到期作廢：年份到了、自家選秀權、選秀未開放 → status expired 並寫進異動紀錄', () => {
  const pick: DraftPick = {
    id: 'PICK-T1-2027-R1', currentTeamId: 'T1', originalTeamId: 'T1',
    season: 2027, round: 1, protection: null,
    status: 'held', owedTeamId: null, rolloversUsed: 0,
  };
  const league = pickLeagueWithPick(pick);
  const beforeTxns = league.transactions.length;
  const actions = settleDraftPicksForSeason(league, 2027);
  const after = settledPick(league, pick.id);
  assert.equal(actions[0].action, 'expire');
  assert.equal(after.status, 'expired');
  assert.equal(league.transactions.length, beforeTxns + 1);
  assert.ok(league.transactions.some((t) => t.pickIds.includes(pick.id) && t.description.includes('作廢')));
  assert.ok(league.history.some((h) => h.title.includes('作廢')));
  // 作廢後不再列入總覽與 draftPickIds
  assert.equal(getDraftPickOverview(league).find((o) => o.teamId === 'T1')!.picks.length, 0);
  assert.equal(league.teams.find((t) => t.id === 'T1')!.draftPickIds.length, 0);
});

test('選秀權到期：未到年份的選秀權不受影響', () => {
  const pick: DraftPick = {
    id: 'PICK-T1-2028-R1', currentTeamId: 'T1', originalTeamId: 'T1',
    season: 2028, round: 1, protection: null,
    status: 'held', owedTeamId: null, rolloversUsed: 0,
  };
  const league = pickLeagueWithPick(pick);
  const actions = settleDraftPicksForSeason(league, 2027);
  const after = settledPick(league, pick.id);
  assert.equal(actions.length, 0);
  assert.equal(after.status, 'held');
});

// ------------------------------------------------------------------ applyTrade：成功路徑

test('applyTrade：成功時更新名單、合約、交易取得日、輪替移除、異動／歷史紀錄', () => {
  const { league, t1, t2, t1ps, t2ps } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  // 把 T1-p0 排進 T1 輪替、T2-p0 排進 T2 輪替
  t1.rotation.starters = ['T1-p0', 'T1-p1', 'T1-p2', 'T1-p3', 'T1-p4'];
  t1.rotation.benchOrder = ['T1-p5'];
  t1.rotation.targetMinutes = { 'T1-p0': 32, 'T1-p1': 20 };
  t2.rotation.starters = ['T2-p0', 'T2-p1', 'T2-p2', 'T2-p3', 'T2-p4'];
  const beforeTxns = league.transactions.length;
  const beforeHist = league.history.length;
  const r = applyTrade(league, swapProposal(0, 0), '2027-01-15');
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  assert.ok(r.transaction);
  assert.equal(r.transaction!.type, 'trade');
  assert.deepEqual(r.transaction!.teamIds, ['T1', 'T2']);
  assert.deepEqual([...r.transaction!.playerIds].sort(), ['T1-p0', 'T2-p0']);
  // 名單互換
  assert.ok(t1.rosterIds.includes('T2-p0') && !t1.rosterIds.includes('T1-p0'));
  assert.ok(t2.rosterIds.includes('T1-p0') && !t2.rosterIds.includes('T2-p0'));
  assert.equal(t1ps[0].teamId, 'T2');
  assert.equal(t2ps[0].teamId, 'T1');
  // 合約：teamId 與交易取得日更新、Bird 年數歸零
  const c = contractOf(league, 'T1-p0');
  assert.equal(c.teamId, 'T2');
  assert.equal(c.acquiredViaTradeDate, '2027-01-15');
  assert.equal(c.acquiredOn, '2027-01-15');
  assert.equal(c.birdYears, 0);
  assert.equal(c.birdRights, 'none');
  assert.equal(t1ps[0].yearsInTeam, 0);
  // 輪替：被換走的人移出原隊輪替
  assert.ok(!t1.rotation.starters.includes('T1-p0'));
  assert.ok(!('T1-p0' in t1.rotation.targetMinutes));
  assert.ok(!t2.rotation.starters.includes('T2-p0'));
  // 異動／歷史紀錄
  assert.equal(league.transactions.length, beforeTxns + 1);
  assert.equal(league.history.length, beforeHist + 1);
  assert.equal(league.history[league.history.length - 1].kind, 'trade');
  assert.ok(r.transaction!.description.includes('T1') && r.transaction!.description.includes('T2'));
});

test('applyTrade：選秀權歸屬與 draftPickIds 同步更新', () => {
  const { league, t1, t2 } = buildTradeLeague(salaries([2_000_000]), salaries([2_000_000]));
  ensureDraftPicks(league);
  const r = applyTrade(
    league,
    proposal({ fromPlayers: ['T1-p0'], fromPicks: ['PICK-T1-2027-R1'], toPlayers: ['T2-p0'] }),
    '2027-01-15',
  );
  assert.equal(r.ok, true, JSON.stringify(r.violations));
  const pick = league.picks.find((p) => p.id === 'PICK-T1-2027-R1')!;
  assert.equal(pick.currentTeamId, 'T2');
  assert.equal(pick.owedTeamId, 'T2');
  assert.ok(t2.draftPickIds.includes('PICK-T1-2027-R1'));
  assert.ok(!t1.draftPickIds.includes('PICK-T1-2027-R1'));
  assert.ok(r.transaction!.pickIds.includes('PICK-T1-2027-R1'));
});

test('applyTrade：不通過時不動任何狀態（名單／薪資／選秀權／TPE／紀錄皆不變）', () => {
  const { league, t1, t2 } = buildTradeLeague(
    salaries([100_000_000, 40_000_000, 20_000_000, 5_000_000], 15),
    salaries([11_000_000]),
  );
  ensureDraftPicks(league);
  const snapshot = {
    t1Roster: [...t1.rosterIds],
    t2Roster: [...t2.rosterIds],
    t1Picks: [...t1.draftPickIds],
    txns: league.transactions.length,
    hist: league.history.length,
    tpe: JSON.stringify(t1.tradeExceptions ?? []),
  };
  // 送 5M 換 11M：第一級上限 10.25M → 不通過
  const r = applyTrade(league, swapProposal(3, 0), '2027-01-15');
  assert.equal(r.ok, false);
  assert.equal(r.transaction, null);
  assert.ok(r.violations.some((v) => v.includes('薪資匹配')));
  assert.deepEqual(t1.rosterIds, snapshot.t1Roster);
  assert.deepEqual(t2.rosterIds, snapshot.t2Roster);
  assert.deepEqual(t1.draftPickIds, snapshot.t1Picks);
  assert.equal(league.transactions.length, snapshot.txns);
  assert.equal(league.history.length, snapshot.hist);
  assert.equal(JSON.stringify(t1.tradeExceptions ?? []), snapshot.tpe);
  // 球員仍在原隊、合約未動
  assert.equal(league.players.find((p) => p.id === 'T1-p3')!.teamId, 'T1');
  assert.equal(contractOf(league, 'T1-p3').teamId, 'T1');
  assert.equal(contractOf(league, 'T1-p3').acquiredViaTradeDate, null);
});

// ------------------------------------------------------------------ 舊存檔相容

test('舊存檔相容：deserializeLeague 讀入舊形狀選秀權與合約，補齊階段 5 欄位', () => {
  const { league } = buildTradeLeague(salaries([30_000_000]), salaries([20_000_000]));
  const json = serializeLeague(league);
  const oldShape = JSON.parse(json) as Record<string, unknown>;
  // 拔掉階段 5 欄位，模擬階段 4 存檔
  for (const c of oldShape.contracts as Array<Record<string, unknown>>) {
    delete c.signedDate;
    delete c.acquiredViaTradeDate;
    delete c.extensionDate;
    delete c.extensionRaisePct;
  }
  for (const t of oldShape.teams as Array<Record<string, unknown>>) {
    delete t.tradeExceptions;
  }
  delete oldShape.draftPicks;
  // 階段 10：舊存檔無 saveVersion／saveChecksum（v1 遷移路徑）
  delete oldShape.saveVersion;
  delete oldShape.saveChecksum;
  const back = deserializeLeague(JSON.stringify(oldShape));
  assert.ok(back.contracts!.every((c) => c.signedDate === null && c.acquiredViaTradeDate === null));
  assert.ok(back.teams.every((t) => Array.isArray(t.tradeExceptions)));
  assert.ok(Array.isArray(back.draftPicks));
  assert.equal(back.draftPicks!.length, back.picks.length);
  // 補齊後再次 round-trip 逐字一致（冪等）
  const once = serializeLeague(back);
  assert.equal(serializeLeague(deserializeLeague(once)), once);
});

test('addMonthsISO：月份加法（月底夾取）', () => {
  assert.equal(addMonthsISO('2026-10-31', 3), '2027-01-31');
  assert.equal(addMonthsISO('2026-07-01', 3), '2026-10-01');
  assert.equal(addMonthsISO('2026-12-01', 6), '2027-06-01');
});
