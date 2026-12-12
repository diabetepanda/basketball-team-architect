/**
 * 階段 4 整合測試（2026-12-08，整合者新增）
 * ============================================================
 * 覆蓋三件事（見 phase4-design.md §測試）：
 * 1. 合約資料套用後名單薪資總額正確（對照 contracts-2025-26.json 獨立重算）。
 * 2. 休賽期完整走完一輪：選項 → QO → 自由球員 → 補滿名單 → 開季名單合法
 *    （一季例行賽＋休賽期；開季檢查以 canAdvanceToNextSeason 為準）。
 * 3. 舊存檔相容：舊形狀存檔讀入補齊、新形狀存檔 round-trip 不變。
 *
 * 已知資料狀態（套用後、開季前，見 scripts/apply-contracts-report.json）：
 * - MIL、LAC、WAS 標準名單 16 人（Nance／Baba Miller／Vukcevic 具真實標準合約，
 *   7d 恢復回隊所致），其餘 27 隊 15 人；7d 已移除雙向合約。
 *   開季第一季的 gate 會列出這 3 隊；開季強制裁員會在第一天把他們裁回 15 人，
 *   第一季打完、合約到期釋出後，休賽期補滿流程會把名單帶回 14–15 人
 *   （見本檔第 2 項斷言）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BALANCE } from '../src/config.ts';
import { canAdvanceToNextSeason, runOffseasonAuto } from '../src/lib/offseason.ts';
import { createRng } from '../src/lib/rng.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { checkRosterLimits, teamPayrollForSeason } from '../src/lib/salary.ts';
import { standardCountOf } from '../src/lib/personnelUtil.ts';
import type { Player } from '../src/types.ts';

const rosterData = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8')) as {
  players: Player[];
  deadMoney: Array<{ teamId: string; playerId: string; amount: number; seasonsRemaining: number }>;
};
const contractsData = JSON.parse(
  readFileSync('../research_notes/basketball-sim-phase1/contracts-2025-26.json', 'utf8'),
) as {
  players: Array<{
    playerId: string;
    verification: string;
    salaries: Record<string, number>;
  }>;
};

function buildLeague() {
  const players = rosterData.players.filter((p) => p.teamId);
  return buildLeagueFromRoster(structuredClone(players), {
    seed: 7,
    deadMoney: rosterData.deadMoney,
  });
}

test('整合：合約套用——重點球員年薪／年限／來源正確', () => {
  const league = buildLeague();
  const byId = new Map(league.contracts.map((c) => [c.playerId, c]));
  // Harden：名單 $42,317,307 是錯的，BRef $30,647,619×3 年
  const harden = byId.get('CLE-james-harden')!;
  assert.deepEqual(harden.salaryByYear, [30_647_619, 32_180_000, 33_712_381]);
  assert.equal(harden.yearsRemaining, 3);
  assert.equal(harden.contractSource, 'real');
  // Isaac：名單誤植底薪 $2,449,421，BRef $10,449,421
  assert.equal(byId.get('ORL-jonathan-isaac')!.salaryByYear[0], 10_449_421);
  // Klay：名單 $7,660,317 是獨行俠 dead cap，MIA 現役 $5,600,000
  assert.equal(byId.get('MIA-klay-thompson')!.salaryByYear[0], 5_600_000);
  // Nance、Baba Miller：BRef 證實標準合約（7d：assemble 曾列舊雙向，
  // apply-contracts 依合約檔 teamId 恢復回隊）
  const nance = byId.get('GL-pete-nance')!;
  assert.equal(nance.type, 'standard');
  assert.equal(nance.salaryByYear[0], 2_537_526);
  const miller = byId.get('LAC-baba-miller')!;
  assert.equal(miller.type, 'standard');
  assert.equal(miller.yearsRemaining, 4);
  assert.deepEqual(miller.salaryByYear, [1_705_630, 2_294_370, 2_694_363, 2_918_152]);
  // 遞補標準名額的舊雙向球員（7d）：底薪 1 年、無保障、estimated
  const tw = byId.get('BOS-devin-carter')!;
  assert.equal(tw.type, 'standard');
  assert.deepEqual(tw.salaryByYear, [2_449_000]);
  assert.equal(tw.yearsRemaining, 1);
  assert.equal(tw.contractSource, 'estimated');
  // 全部 435 名 BRef 驗證者：合約與研究檔年份陣列逐人一致
  let verified = 0;
  for (const c of contractsData.players) {
    if (c.verification !== 'bref-verified') continue;
    const lc = byId.get(c.playerId)!;
    const years = Object.keys(c.salaries).filter((y) => y >= '2026-27').sort();
    assert.deepEqual(lc.salaryByYear, years.map((y) => c.salaries[y]), c.playerId);
    assert.equal(lc.contractSource, 'real', c.playerId);
    verified += 1;
  }
  assert.equal(verified, 435);
});

test('整合：被拒選項年陣列截斷——六名 2024 梯球員 2027-28 年不應留在合約內', () => {
  // 2026-12-08 階段 4 修正回合裁決 1：六人的 2027-28 球隊選項皆於 2026-11-02
  // 被拒絕（Hoops Rumors 總整理 2026-11-03；RealGM／NBC Sports 一致），
  // 合約至 2026-27 季末到期；只改旗標會讓該年變保障年，故陣列截斷為 1 年。
  // 研究檔 contracts-2025-26.json 的 salaries 亦同步截斷（Topic 早已是此寫法）。
  const league = buildLeague();
  const byId = new Map(league.contracts.map((c) => [c.playerId, c]));
  const cases: Array<[string, number]> = [
    ['CHA-tidjane-salaun', 8_237_880],
    ['NYK-pacome-dadiet', 2_983_680],
    ['DEN-daron-holmes-ii', 3_372_120],
    ['MIN-cody-williams', 6_015_600],
    ['NOP-aj-johnson', 3_237_120],
    ['UTA-isaiah-collier', 2_763_960],
  ];
  for (const [id, firstYear] of cases) {
    const c = byId.get(id)!;
    assert.deepEqual(c.salaryByYear, [firstYear], id);
    assert.equal(c.yearsRemaining, 1, id);
    assert.equal(c.playerOption, false, id);
    assert.equal(c.teamOption, false, id);
    assert.equal(c.optionYear, null, id);
  }
});

test('整合：合約套用——各隊薪資總額與獨立重算一致、死錢正確', () => {
  const league = buildLeague();
  // 獨立重算：研究檔 2026-27 年薪（標準合約者）＋死錢，按遊戲隊伍歸屬加總。
  // 7d：roster-only 遞補者以名單底薪計（合約檔仍為舊雙向薪資 $678,882）；
  // 未遞補、已轉自由球員者 teamId 為 null，不計入。
  const expected: Record<string, number> = {};
  for (const c of contractsData.players) {
    const p = rosterData.players.find((x) => x.id === c.playerId)!;
    if (!p.teamId) continue;
    if (c.verification === 'not-found') continue;
    const sal = c.verification === 'roster-only'
      ? (p.salary2026_27 ?? 0)
      : (c.salaries['2026-27'] ?? 0);
    expected[p.teamId] = (expected[p.teamId] ?? 0) + sal;
  }
  for (const d of rosterData.deadMoney) {
    expected[d.teamId] = (expected[d.teamId] ?? 0) + d.amount;
  }
  for (const team of league.teams) {
    const got = teamPayrollForSeason(team, league.players, 2026, league.contracts).payroll;
    assert.equal(got, expected[team.id], `${team.id} 薪資總額不符`);
  }
  // 死錢總額 $49,701,705；MEM 死錢 4 筆共 $13,488,913
  const memDead = rosterData.deadMoney.filter((d) => d.teamId === 'MEM');
  assert.equal(memDead.length, 4);
  assert.equal(memDead.reduce((s, d) => s + d.amount, 0), 13_488_913);
  assert.equal(rosterData.deadMoney.reduce((s, d) => s + d.amount, 0), 49_701_705);
  // 開季 14 隊超稅、僅 MEM 低於最低薪資線（資料現況，非流程違規；
  // 7d 遞補底薪使 HOU（＋$2,538,000）與另一隊越過稅線，舊值 12 隊）
  const overTax = league.teams.filter(
    (t) => teamPayrollForSeason(t, league.players, 2026, league.contracts).payroll > BALANCE.salary.luxuryTaxLine,
  );
  assert.equal(overTax.length, 14);
  const belowFloor = league.teams.filter(
    (t) => teamPayrollForSeason(t, league.players, 2026, league.contracts).payroll < BALANCE.salary.minTeamSalary,
  );
  assert.deepEqual(belowFloor.map((t) => t.id), ['MEM']);
});

test('整合：聯盟建構——7d 無雙向合約，全隊皆標準名單', () => {
  const league = buildLeague();
  for (const team of league.teams) {
    assert.equal('twoWayIds' in team, false, `${team.id} 不應有 twoWayIds`);
    assert.equal(standardCountOf(team), league.players.filter(
      (p) => p.teamId === team.id,
    ).length, team.id);
    assert.ok(league.contracts.every((c) => c.type === 'standard'), '合約一律為標準合約');
  }
  // 已知資料狀態：MIL、LAC、WAS 標準 16 人（具真實標準合約者恢復回隊所致），其餘 15 人
  const overStd = league.teams.filter((t) => standardCountOf(t) > 15).map((t) => t.id).sort();
  assert.deepEqual(overStd, ['LAC', 'MIL', 'WAS']);
  const underStd = league.teams.filter((t) => standardCountOf(t) < 15).map((t) => t.id).sort();
  assert.deepEqual(underStd, [], '除超編 3 隊外皆應為 15 人');
  // 其餘隊伍皆在規則內
  for (const team of league.teams) {
    if (overStd.includes(team.id)) continue;
    assert.ok(checkRosterLimits(standardCountOf(team), 'regular').ok, team.id);
  }
});

test('整合：休賽期完整走完一輪——選項→QO→自由球員→補滿名單→開季名單合法', () => {
  const league = buildLeague();
  const s = runFullSeason(league, createRng(7));
  assert.equal(s.stoppedEarly, false);
  assert.ok(s.rollover.expiredContracts.length > 0, '第一季應有到期合約');
  const off = runOffseasonAuto(league, createRng(8));
  assert.equal(off.waitingForUser, false, '自動流程跑完不應停等');
  assert.ok(off.freeAgency.signed > 0, `自由球員市場應有成交，實際 ${off.freeAgency.signed}`);
  assert.ok(off.expiring.decisions.length > 0, '應有到期合約決定');
  // 開季檢查：名單人數皆合法（第一季的 3 隊資料超編應已被開季強制裁員消化）
  const gate = canAdvanceToNextSeason(league);
  assert.equal(gate.ok, true, `開季檢查未通過：${gate.issues.join('；')}`);
  // 自由球員成交皆有合法合約：每張新合約皆通過 validateOffer 的年限／頂薪規則
  // （成交時已重驗；此處抽查：無任何合約年限超過 5 年、無底薪合約超過 2 年）
  for (const c of league.contracts) {
    assert.ok(c.yearsRemaining <= 5, `${c.playerId} 合約 ${c.yearsRemaining} 年`);
    if (c.signingException === 'minimum') assert.ok(c.yearsRemaining <= 2, `${c.playerId} 底薪合約 ${c.yearsRemaining} 年`);
    if (c.signingException === 'taxpayerMLE') assert.ok(c.yearsRemaining <= 2, `${c.playerId} 縮水中產 ${c.yearsRemaining} 年`);
  }
});

test('整合：舊存檔相容——舊形狀讀入補齊、新形狀 round-trip 不變', () => {
  const league = buildLeague();
  const json = serializeLeague(league);
  const back = deserializeLeague(json);
  assert.equal(back.contracts.length, league.contracts.length);
  assert.equal(back.teams.length, 30);
  assert.deepEqual(back.teams.find((t) => t.id === 'MEM')!.deadMoney, league.teams.find((t) => t.id === 'MEM')!.deadMoney);
  // 新形狀存檔 round-trip：第一次讀入時 normalizeTeam 會補齊 buildLeague 未寫的
  // 預設欄位（exceptionsUsed／repeaterTaxYears），故第一次序列化與原始 JSON
  // 差在這些補齊欄位；補齊後再次 round-trip 應逐字穩定（冪等）。
  const once = serializeLeague(back);
  assert.equal(serializeLeague(deserializeLeague(once)), once, '補齊後再次 round-trip 應逐字一致');
  // 舊形狀：拔掉新欄位，讀入應補預設值、不拋錯
  const oldShape = JSON.parse(json) as Record<string, unknown>;
  for (const c of oldShape.contracts as Array<Record<string, unknown>>) {
    delete c.salaryByYear;
    delete c.contractSource;
    delete c.birdRights;
    delete c.birdYears;
    // 階段 5：交易限制日期拔掉後應由 signedOn／acquiredOn 回填或補 null
    delete c.signedDate;
    delete c.acquiredViaTradeDate;
    delete c.extensionDate;
    delete c.extensionRaisePct;
  }
  for (const t of oldShape.teams as Array<Record<string, unknown>>) {
    delete t.deadMoney;
    delete t.exceptionsUsed;
    delete t.repeaterTaxYears;
    delete t.tradeExceptions;
  }
  // 階段 5：draftPicks 拔掉後應由 picks 回填同步
  delete oldShape.draftPicks;
  delete oldShape.saveVersion;
  delete oldShape.saveChecksum;
  const oldBack = deserializeLeague(JSON.stringify(oldShape));
  assert.equal(oldBack.contracts.length, league.contracts.length);
  assert.ok(oldBack.contracts.every((c) => Array.isArray(c.salaryByYear) && c.salaryByYear.length >= 0));
  assert.ok(oldBack.teams.every((t) => Array.isArray(t.deadMoney)));
  assert.ok(oldBack.contracts.every((c) => c.signedDate === null && c.acquiredViaTradeDate === null && c.extensionDate === null && c.extensionRaisePct === null));
  assert.ok(oldBack.teams.every((t) => Array.isArray(t.tradeExceptions)));
  assert.ok(Array.isArray(oldBack.draftPicks) && Array.isArray(oldBack.picks));
  assert.equal(oldBack.draftPicks!.length, oldBack.picks.length);
});
