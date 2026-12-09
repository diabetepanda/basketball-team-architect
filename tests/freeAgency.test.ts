/** 階段 4 單元測試：自由球員市場。跑法：node --test tests/freeAgency.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import {
  advanceFreeAgencyDay,
  createFreeAgencyState,
  expectedSalary,
  generateReplacementFreeAgents,
  issueQualifyingOffer,
  leadingOfferHint,
  pendingRfaMatches,
  preferenceWeights,
  resolveRfaMatch,
  renounceBirdRights,
  scoreOffer,
  signPlayerFromOffer,
  submitOffer,
  teamCapHoldsTotal,
  __clearFreeAgencyStateForTests,
} from '../src/lib/freeAgency.ts';
import { validateOffer, minimumSalary, minimumSalaryForSeason } from '../src/lib/salary.ts';
import { teamPayroll } from '../src/lib/salary.ts';
import { teamPlayers } from '../src/lib/personnelUtil.ts';
import { fillRoster, mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

/** 14 人球隊（例行賽下限，底薪 1.27M×14＝17.78M，遠低於薪資帽，空間充足），外加 1 名自由球員。 */
function buildLeague() {
  const fa = mkPlayer('fa-star', null, { overall: 84, age: 27, pool: 'freeAgent' });
  const faRole = mkPlayer('fa-role', null, { overall: 72, age: 26, pool: 'freeAgent' });
  const teamPlayersT1: Parameters<typeof mkTeam>[1] = [];
  const t1 = mkTeam('T1', teamPlayersT1, { wins: 55, losses: 27 });
  const t2 = mkTeam('T2', [], { wins: 20, losses: 62 });
  const league = mkLeague([t1, t2], [fa, faRole], { userTeamId: 'T1' });
  fillRoster(league, t1, 14, 74);
  fillRoster(league, t2, 14, 70);
  return { league, t1, t2, fa, faRole };
}

test('expectedSalary：球星遠高於角色球員，邊緣球員接近底薪；最高難度要價較高', () => {
  const star = mkPlayer('s', null, { overall: 92, age: 27 });
  const role = mkPlayer('r', null, { overall: 75, age: 27 });
  const fringe = mkPlayer('f', null, { overall: 58, age: 27 });
  const starAsk = expectedSalary(star, 2026);
  const roleAsk = expectedSalary(role, 2026);
  const fringeAsk = expectedSalary(fringe, 2026);
  assert.ok(starAsk > 30_000_000, `球星要價應 >30M，收到 ${starAsk}`);
  assert.ok(roleAsk > fringeAsk && roleAsk < starAsk);
  assert.equal(fringeAsk, minimumSalaryForSeason(8, 2026)); // 年齡 27、無 draftYear → 年資 8，底薪表第 8 年（賽季值取整到千位，見 salary.test.ts）
  // 階段 4c：球星要價已頂到 30% 頂薪（$49,488,300），最高難度 ×1.15 也會被
  // 頂薪夾取、與一般難度同價；改以角色球員驗證最高難度要價較高。
  assert.ok(expectedSalary(role, 2026, { difficulty: 'hard' }) > roleAsk);
});

test('preferenceWeights：年輕球員最重上場時間，老將球星最重爭冠', () => {
  const young = mkPlayer('y', null, { overall: 74, age: 22 });
  const vetStar = mkPlayer('v', null, { overall: 88, age: 34 });
  const wYoung = preferenceWeights(young);
  const wVet = preferenceWeights(vetStar);
  assert.ok(wYoung.minutes > wYoung.contention, '年輕球員上場時間權重應高於爭冠');
  assert.ok(wVet.contention > wVet.minutes, '老將球星爭冠權重應高於上場時間');
  assert.equal(Math.round((wYoung.salary + wYoung.contention + wYoung.minutes + wYoung.loyalty) * 100), 100);
});

test('漏洞 1：超過薪資帽且無例外時硬簽應被拒（capSpace 塞不進去）', () => {
  const { league, t1, fa } = buildLeague();
  // 把 T1 薪資灌到接近薪資帽：13 名底薪球員之外，再給一名 150M 的球星
  const star = mkPlayer('t1-star', 'T1', { overall: 95, age: 28, yearsInTeam: 4 });
  league.players.push(star);
  t1.rosterIds.push(star.id);
  mkContract(league, star, 'T1', [150_000_000], { yearsRemaining: 2 });
  const payroll = teamPayroll(t1, teamPlayers(league, 'T1'), 2026);
  assert.ok(payroll.capSpace < 10_000_000, `空間應 <10M，收到 ${payroll.capSpace}`);
  const state = createFreeAgencyState(league, { rng: createRng(1) });
  const r = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T1', years: 2,
    annualSalaries: [20_000_000, 21_000_000], exception: 'capSpace',
  });
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('薪資空間不足')), r.violations.join('；'));
  // 同一報價改用底薪例外也應被拒（首年 20M 超過底薪上限）
  const r2 = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T1', years: 1,
    annualSalaries: [20_000_000], exception: 'minimum',
  });
  assert.equal(r2.ok, false);
  __clearFreeAgencyStateForTests(league);
});

test('漏洞 2：cap hold 擋住先簽外人再 Bird 簽回自家人；放棄權利後放行', () => {
  // T1：14 名底薪（17.78M）＋自家自由球員（前年薪 20M、待 3 年＝Full Bird，hold 30M）
  const { league, t1, fa } = buildLeague();
  const own = mkPlayer('own-fa', null, { overall: 82, age: 28, yearsInTeam: 3, pool: 'freeAgent' });
  league.players.push(own);
  const state = createFreeAgencyState(league, {
    rng: createRng(2),
    extraFreeAgents: [{ playerId: own.id, prevTeamId: 'T1', prevSalary: 20_000_000 }],
  });
  const holds = teamCapHoldsTotal(state, league, 'T1');
  assert.equal(holds, 30_000_000, `Full Bird hold 應為 30M，收到 ${holds}`);
  // T1 空間：cap 164.96M − 17.78M ＝ 約 147M，看似很多——先把薪資灌高再測：
  // 讓空間（扣 hold 後）只剩約 10M：先騰出 1 個名額，再補一名 120M 球星進 T1
  // （13 名底薪＋球星＝14 人，16.51M＋120M＝136.51M；扣 30M hold 後空間約 −1.5M）
  // （騰出名額是為了讓放棄權利後的 r2 報價能成交，否則名單滿編會先擋下）
  const dropId = t1.rosterIds[0];
  t1.rosterIds = t1.rosterIds.filter((id) => id !== dropId);
  league.players = league.players.filter((p) => p.id !== dropId);
  league.contracts = (league.contracts ?? []).filter((c) => c.playerId !== dropId);
  const big = mkPlayer('t1-big', 'T1', { overall: 94, age: 29, yearsInTeam: 5 });
  league.players.push(big);
  t1.rosterIds.push(big.id);
  mkContract(league, big, 'T1', [120_000_000], { yearsRemaining: 2 });
  const payroll = teamPayroll(t1, teamPlayers(league, 'T1'), 2026);
  const effective = payroll.capSpace - holds;
  assert.ok(effective < 20_000_000, `扣 hold 後空間應 <20M，收到 ${effective}`);
  // 外人 20M capSpace 報價 → 被 hold 擋住
  const r = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T1', years: 2,
    annualSalaries: [20_000_000, 21_000_000], exception: 'capSpace',
  });
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('cap hold')), r.violations.join('；'));
  // 放棄自家自由球員權利 → hold 歸零，同一報價放行
  const renounced = renounceBirdRights(state, league, own.id);
  assert.equal(renounced.freedHold, 30_000_000);
  const r2 = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T1', years: 2,
    annualSalaries: [20_000_000, 21_000_000], exception: 'capSpace',
  });
  assert.equal(r2.ok, true, r2.violations.join('；'));
  __clearFreeAgencyStateForTests(league);
});

test('漏洞 3：同一中產例外重複使用，第二次成交應被拒', () => {
  const { league, fa, faRole } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(3) });
  // T2（20 勝爛隊）薪資低於稅線，可用全額中產 15.1M
  const offer1 = { playerId: fa.id, teamId: 'T2', years: 2, annualSalaries: [14_000_000, 14_700_000], exception: 'fullMLE' as const };
  const s1 = submitOffer(state, league, offer1);
  assert.equal(s1.ok, true, s1.violations.join('；'));
  const signed1 = signPlayerFromOffer(state, league, fa.id, offer1);
  assert.equal(signed1.ok, true, signed1.violations.join('；'));
  // 第二人再用全額中產 → validateOffer 應因已使用過而拒絕
  const v = validateOffer(
    { team: league.teams.find((t) => t.id === 'T2')!, players: teamPlayers(league, 'T2'), seasonYear: 2026 },
    { playerId: faRole.id, teamId: 'T2', years: 2, annualSalaries: [10_000_000, 10_500_000], exception: 'fullMLE' },
  );
  assert.equal(v.ok, false);
  assert.ok(v.violations.some((x) => x.includes('已使用過')), v.violations.join('；'));
  const s2 = submitOffer(state, league, {
    playerId: faRole.id, teamId: 'T2', years: 2, annualSalaries: [10_000_000, 10_500_000], exception: 'fullMLE',
  });
  assert.equal(s2.ok, false);
  __clearFreeAgencyStateForTests(league);
});

test('要價隨時間下降：沒人要的球員第 3 天起每天 −3%', () => {
  const { league, faRole } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(4) });
  const before = state.players[faRole.id].askingSalary;
  advanceFreeAgencyDay(state, league, createRng(4));
  advanceFreeAgencyDay(state, league, createRng(4));
  const day2 = state.players[faRole.id].askingSalary;
  assert.equal(day2, before, '第 2 天前不應下降');
  const r3 = advanceFreeAgencyDay(state, league, createRng(4));
  const day3 = state.players[faRole.id].askingSalary;
  assert.ok(day3 < before, `第 3 天要價應下降，${before} → ${day3}`);
  assert.ok(r3.askingDrops.some((d) => d.playerId === faRole.id));
  __clearFreeAgencyStateForTests(league);
});

test('球員決定日依滿意度挑報價成交，異動寫入 Transaction', () => {
  const { league, t1, t2, fa } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(5) });
  // 決定日強制為第 1 天
  state.players[fa.id].decisionDay = 1;
  // T1（55 勝爭冠隊）開高薪，T2（20 勝）開低薪 → 應選 T1
  const o1 = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T1', years: 3,
    annualSalaries: [24_000_000, 25_200_000, 26_400_000], exception: 'capSpace',
  });
  const o2 = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T2', years: 3,
    annualSalaries: [18_000_000, 18_900_000, 19_800_000], exception: 'capSpace',
  });
  assert.equal(o1.ok, true, o1.violations.join('；'));
  assert.equal(o2.ok, true, o2.violations.join('；'));
  const s1 = scoreOffer(state, league, fa, o1.offer!);
  const s2 = scoreOffer(state, league, fa, o2.offer!);
  assert.ok(s1.total > s2.total, `爭冠＋高薪報價滿意度應較高：${s1.total} vs ${s2.total}`);
  const day = advanceFreeAgencyDay(state, league, createRng(5));
  assert.ok(day.decisions.some((d) => d.playerId === fa.id && d.signed && d.teamId === 'T1'));
  assert.equal(fa.teamId, 'T1');
  assert.ok(t1.rosterIds.includes(fa.id));
  assert.ok(league.transactions.some((t) => t.type === 'signing' && t.playerIds.includes(fa.id)));
  assert.ok(league.history.some((h) => h.kind === 'signing' && h.playerId === fa.id));
  __clearFreeAgencyStateForTests(league);
});

test('leadingOfferHint：只給等級與在意的事，不揭露確切金額', () => {
  const { league, fa } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(6) });
  const empty = leadingOfferHint(state, league, fa.id);
  assert.equal(empty.tier, '尚無報價');
  assert.equal(empty.offersCount, 0);
  submitOffer(state, league, {
    playerId: fa.id, teamId: 'T2', years: 2,
    annualSalaries: [12_000_000, 12_600_000], exception: 'capSpace',
  });
  const hint = leadingOfferHint(state, league, fa.id);
  assert.equal(hint.offersCount, 1);
  assert.ok(['底薪等級', '中產等級', '高薪等級'].includes(hint.tier));
  assert.ok(hint.caresAbout.length === 2);
  // 提示內不得出現任何報價金額數字
  const text = JSON.stringify(hint);
  assert.ok(!text.includes('12000000'), '提示不得揭露報價金額');
  assert.ok(!text.includes('12600000'), '提示不得揭露報價金額');
  __clearFreeAgencyStateForTests(league);
});

test('RFA：資格報價＝前年薪 ×125%，報價單＋配對流程', () => {
  const { league, t1, t2 } = buildLeague();
  const rfa = mkPlayer('rfa-young', null, {
    overall: 76, age: 23, yearsInTeam: 3, draftYear: 2023, pool: 'freeAgent',
  });
  league.players.push(rfa);
  const state = createFreeAgencyState(league, {
    rng: createRng(7),
    extraFreeAgents: [{ playerId: rfa.id, prevTeamId: 'T1', prevSalary: 8_000_000 }],
  });
  const qo = issueQualifyingOffer(state, league, rfa.id);
  assert.equal(qo.ok, true, qo.violations.join('；'));
  assert.equal(qo.qualifyingOffer, 10_000_000, 'QO 應為前年薪 8M ×125%');
  // T2 開報價單
  const sheet = submitOffer(state, league, {
    playerId: rfa.id, teamId: 'T2', years: 3,
    annualSalaries: [12_000_000, 12_600_000, 13_200_000], exception: 'capSpace',
  });
  assert.equal(sheet.ok, true, sheet.violations.join('；'));
  assert.equal(sheet.isOfferSheet, true);
  assert.equal(pendingRfaMatches(state).length, 1);
  // 原球隊 T1 配對 → 以相同條件簽回 T1
  const matched = resolveRfaMatch(state, league, rfa.id, true);
  assert.equal(matched.ok, true, matched.violations.join('；'));
  assert.equal(matched.matched, true);
  assert.equal(rfa.teamId, 'T1');
  assert.ok(t1.rosterIds.includes(rfa.id));
  __clearFreeAgencyStateForTests(league);
});

test('RFA：原球隊不配對，球員與報價球隊成交', () => {
  const { league, t2 } = buildLeague();
  const rfa = mkPlayer('rfa-young2', null, {
    overall: 76, age: 23, yearsInTeam: 3, draftYear: 2023, pool: 'freeAgent',
  });
  league.players.push(rfa);
  const state = createFreeAgencyState(league, {
    rng: createRng(8),
    extraFreeAgents: [{ playerId: rfa.id, prevTeamId: 'T1', prevSalary: 8_000_000 }],
  });
  issueQualifyingOffer(state, league, rfa.id);
  const sheet = submitOffer(state, league, {
    playerId: rfa.id, teamId: 'T2', years: 2,
    annualSalaries: [11_000_000, 11_550_000], exception: 'capSpace',
  });
  assert.equal(sheet.ok, true, sheet.violations.join('；'));
  const declined = resolveRfaMatch(state, league, rfa.id, false);
  assert.equal(declined.ok, true, declined.violations.join('；'));
  assert.equal(declined.matched, false);
  assert.equal(rfa.teamId, 'T2');
  assert.ok(t2.rosterIds.includes(rfa.id));
  __clearFreeAgencyStateForTests(league);
});

test('生成補位自由球員：數量、Overall 區間、generated 標示、種子決定性', () => {
  const { league } = buildLeague();
  const before = league.players.length;
  const gen1 = generateReplacementFreeAgents(league, createRng(99), { count: 6 });
  assert.equal(gen1.length, 6);
  assert.equal(league.players.length, before + 6);
  for (const p of gen1) {
    assert.ok(p.overall >= 55 && p.overall <= 72, `Overall 應在 55–72，收到 ${p.overall}`);
    assert.equal((p as unknown as Record<string, unknown>).generated, true);
    assert.equal(p.teamId, null);
    assert.equal(p.pool, 'freeAgent');
    assert.match(p.dataNotes ?? '', /生成/);
  }
  // 同一種子產出同一批
  const league2 = buildLeague().league;
  const gen2 = generateReplacementFreeAgents(league2, createRng(99), { count: 6 });
  assert.deepEqual(gen1.map((p) => p.id), gen2.map((p) => p.id));
  assert.deepEqual(gen1.map((p) => p.overall), gen2.map((p) => p.overall));
  assert.deepEqual(gen1.map((p) => p.name), gen2.map((p) => p.name));
});

test('薪資數字 sanity：BALANCE 帽線與 stub 一致', () => {
  assert.equal(BALANCE.salary.cap, 164_961_000);
  assert.equal(BALANCE.salary.luxuryTaxLine, 200_428_000);
  assert.equal(BALANCE.salary.minTeamSalary, 148_465_000);
});

test('決定原因：接受報價回傳 decisionReason，不含滿意度分數等確切數字', () => {
  const { league, fa } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(5) });
  state.players[fa.id].decisionDay = 1;
  const o1 = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T1', years: 3,
    annualSalaries: [24_000_000, 25_200_000, 26_400_000], exception: 'capSpace',
  });
  const o2 = submitOffer(state, league, {
    playerId: fa.id, teamId: 'T2', years: 3,
    annualSalaries: [18_000_000, 18_900_000, 19_800_000], exception: 'capSpace',
  });
  assert.equal(o1.ok, true, o1.violations.join('；'));
  assert.equal(o2.ok, true, o2.violations.join('；'));
  const day = advanceFreeAgencyDay(state, league, createRng(5));
  const d = day.decisions.find((x) => x.playerId === fa.id);
  assert.ok(d && d.signed && d.teamId === 'T1', JSON.stringify(day.decisions));
  assert.equal(d.decisionReason.code, 'acceptedBestOffer');
  assert.ok(d.decisionReason.text.includes('T1'), d.decisionReason.text);
  assert.ok(d.reason.includes('T1'), d.reason);
  // 原因文案不得含滿意度分數或報價金額（不洩漏 AI 的確切數字；隊名 T1 的數字不在此限）
  assert.ok(!d.reason.includes('滿意度'), d.reason);
  assert.ok(!/\$/.test(d.decisionReason.text), `原因不得含金額：${d.decisionReason.text}`);
  assert.ok(!/\$/.test(d.reason), `原因不得含金額：${d.reason}`);
  // 2026-12-08 階段 4 修正回合裁決 2：決定結果不得帶滿意度分數欄位
  // （舊版 bestScore 會把 AI 的確切數字交給 UI）；介面只讀 decisionReason。
  assert.ok(!('bestScore' in d), 'DayDecision 不得含 bestScore 欄位');
  assert.ok(!('score' in d), 'DayDecision 不得含 score 欄位');
  __clearFreeAgencyStateForTests(league);
});

test('決定原因：最佳報價未達門檻時回傳拒絕原因（薪水／爭冠／上場時間）', () => {
  const { league, faRole } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(5) });
  state.players[faRole.id].decisionDay = 1;
  // T2（20 勝）只開底薪：薪水遠低於要價、爭冠分數也低，必未達門檻。
  // 階段 4c：72 帶要價已校準到 $3.29M，7 年底薪（$3.29M）已接近要價、不再是
  // 低報價；改用新秀底薪（$1.36M）才構成低報價。
  const o = submitOffer(state, league, {
    playerId: faRole.id, teamId: 'T2', years: 1,
    annualSalaries: [minimumSalaryForSeason(0, 2026)], exception: 'minimum',
  });
  assert.equal(o.ok, true, o.violations.join('；'));
  const day = advanceFreeAgencyDay(state, league, createRng(5));
  const d = day.decisions.find((x) => x.playerId === faRole.id);
  assert.ok(d && !d.signed, JSON.stringify(day.decisions));
  assert.equal(d.decisionReason.code, 'belowThreshold');
  assert.ok(
    ['報價薪水低於他的要價', '想去更有爭冠機會的球隊', '在這裡上場時間不夠', '想換個環境試試'].includes(d.decisionReason.text),
    d.decisionReason.text,
  );
  assert.ok(!/\$/.test(d.decisionReason.text), `原因不得含金額：${d.decisionReason.text}`);
  assert.ok(!d.reason.includes('滿意度'), d.reason);
  __clearFreeAgencyStateForTests(league);
});

test('決定原因：尚無報價時回傳 noOffers，繼續等待', () => {
  const { league, fa } = buildLeague();
  const state = createFreeAgencyState(league, { rng: createRng(5) });
  state.players[fa.id].decisionDay = 1;
  const day = advanceFreeAgencyDay(state, league, createRng(5));
  const d = day.decisions.find((x) => x.playerId === fa.id);
  assert.ok(d && !d.signed, JSON.stringify(day.decisions));
  assert.equal(d.decisionReason.code, 'noOffers');
  assert.equal(d.decisionReason.text, '尚無報價，繼續等待');
  __clearFreeAgencyStateForTests(league);
});
