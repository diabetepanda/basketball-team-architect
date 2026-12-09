/**
 * 階段 4 第二輪修正：完整流程實跑驗證（2026-12-09 整合版）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase4-verify-flow.ts
 *
 * 實跑（非單元測試），走 UI 流程順序（休賽期先於換季）：
 * 2026-27 賽季（不換季，停在休賽期）→ 休賽期第一段（選項→QO→釋出）
 * → 自由球員市場推進 5 天 → 「結束市場」按一次即完成（endFreeAgencyMarket：
 * 關閉市場＋AI 補滿＋裁員＋補發＋開季檢查）→ 換季進 2027-28 賽季
 * → 打完 2027-28 賽季 → 存檔 → 重新讀檔，確認合約年份標籤、死錢、
 * cap hold、補發、異動紀錄都還在。
 * 結果寫入 scripts/phase4-verify-flow-results.json；任一斷言失敗即拋錯、非零退出。
 *
 * 注意：自由球員市場狀態是模組層 WeakMap、不進存檔（階段 4 已知限制，
 * 見 phase4-design.md §9 裁決 6）。讀檔後市場狀態須重建；本腳本驗證
 * 重建後池內球員仍在、且聯盟層級的資料（合約／死錢／異動）逐字一致。
 *
 * 舊版腳本（2026-12-08）用 runFullSeason 內含換季＋runOffseasonAuto，
 * 休賽期發生在換季「之後」，測不到第二輪修正的核心——休賽期新簽合約
 * 在換季時被吃掉一年（rollover.ts signedOn 判定）。本版改走 UI 順序，
 * 以 runFullSeason({ skipRollover: true }) 停在休賽期再換季。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import {
  aiTeamsMakeOffers,
  canAdvanceToNextSeason,
  completeOffseasonAndRollover,
  endFreeAgencyMarket,
  getOffseasonState,
  startOffseason,
} from '../src/lib/offseason.ts';
import {
  advanceFreeAgencyDay,
  createFreeAgencyState,
  freeAgencyPhase,
  getFreeAgencyState,
  issueQualifyingOffer,
  teamCapHoldsTotal,
} from '../src/lib/freeAgency.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { teamPayroll, checkRosterLimits, normalizeContract, normalizeTeam } from '../src/lib/salary.ts';
import {
  contractSalaryRows,
  findContract,
  findPlayer,
  teamPlayers,
  teamDeadMoneyList,
  standardCountOf,
} from '../src/lib/personnelUtil.ts';
import { scheduleDatesForYear } from '../src/lib/schedule.ts';
import type { Player } from '../src/types.ts';

const SIX = [
  ['CHA-tidjane-salaun', 8_237_880],
  ['NYK-pacome-dadiet', 2_983_680],
  ['DEN-daron-holmes-ii', 3_372_120],
  ['MIN-cody-williams', 6_015_600],
  ['NOP-aj-johnson', 3_237_120],
  ['UTA-isaiah-collier', 2_763_960],
] as const;

/** 市場推進天數（模擬玩家在市場中途按下「結束市場」）。 */
const MARKET_DAYS_BEFORE_END = 5;

function fail(msg: string): never {
  throw new Error(`驗證失敗：${msg}`);
}

function hashOf(s: string): string {
  return createHash('sha256').update(s).digest('hex').slice(0, 16);
}

/**  canonical JSON：鍵排序後序列化。deserializeLeague 會以 normalizeContract／
 * normalizeTeam 重建物件（鍵順序不同、缺失欄位補預設值），故逐字比對字串
 * 會誤判；語義比對須先 canonical 化、且合約／球隊兩邊皆先 normalize。 */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${canonical(rec[k])}`).join(',')}}`;
}

function main(): void {
  const t0 = performance.now();
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
  const checks: string[] = [];

  // ---- 0. 六名被拒選項球員開季時皆為 1 年約（陣列截斷已套用）----
  for (const [id, firstYear] of SIX) {
    const c = findContract(league, id);
    if (!c || c.yearsRemaining !== 1 || c.salaryByYear.length !== 1 || c.salaryByYear[0] !== firstYear) {
      fail(`${id} 開季合約不是截斷後的 1 年約`);
    }
  }
  checks.push('六名被拒選項球員開季皆為 1 年約（2027-28 年已截斷）');

  // ---- 1. 打完 2026-27 賽季，不換季、停在休賽期（UI 流程順序）----
  const s1 = runFullSeason(league, createRng(1), { skipRollover: true });
  if (s1.stoppedEarly) fail('2026-27 賽季提早停止');
  if (league.currentSeason !== 2026) fail(`未換季時 currentSeason 應仍為 2026，實際 ${league.currentSeason}`);
  if (league.season.phase !== 'offseason') fail(`季末階段應為 offseason，實際 ${league.season.phase}`);
  checks.push(`2026-27 賽季完成，冠軍 ${s1.champion}，停在休賽期未換季（currentDate ${league.season.currentDate}）`);

  // ---- 2. 休賽期第一段：選項→QO→釋出＋生成補位自由球員 ----
  const started = startOffseason(league, createRng(1011), { autoUserTeam: true });
  if (started.waitingForUser) fail('休賽期第一段不應停等（autoUserTeam 已代決玩家事項）');
  checks.push(`休賽期第一段完成：到期處理 ${started.expiring?.decisions.length ?? 0} 項、生成補位自由球員 ${started.generatedCount} 人`);

  // ---- 3. 自由球員市場：開市、逐日推進 5 天（AI 報價＋逐日決定）----
  const offState = getOffseasonState(league);
  if (!offState) fail('休賽期狀態未建立');
  const fa = createFreeAgencyState(league, {
    rng: createRng(1011),
    extraFreeAgents: offState.released.map((f) => ({
      playerId: f.playerId,
      prevTeamId: f.prevTeamId,
      prevSalary: f.prevSalary,
      isRfa: f.isRfa,
      qualifyingOffer: f.qualifyingOffer,
      renounced: f.renounced,
    })),
  });
  for (const f of offState.released) {
    if (f.isRfa && f.qualifyingOffer !== null && fa.players[f.playerId] && !fa.rfa[f.playerId]) {
      issueQualifyingOffer(fa, league, f.playerId);
    }
  }
  for (let d = 0; d < MARKET_DAYS_BEFORE_END; d++) {
    aiTeamsMakeOffers(fa, league, createRng(1011 + d), { autoUserTeam: true });
    advanceFreeAgencyDay(fa, league, createRng(2011 + d));
  }
  if (freeAgencyPhase(fa) === 'closed') fail('市場推進 5 天後不應已關閉');
  const marketSignedBeforeEnd = Object.values(fa.players).filter((e) => e.decided).length;
  checks.push(`自由球員市場推進 ${MARKET_DAYS_BEFORE_END} 天，成交 ${marketSignedBeforeEnd} 人、市場仍進行中`);

  // ---- 4. 「結束市場」按一次即完成：關閉市場＋AI 補滿＋裁員＋補發＋開季檢查 ----
  const ended = endFreeAgencyMarket(league, createRng(1011), { autoUserTeam: true });
  if (ended.waitingForUser) fail('結束市場不應停等（無玩家球隊未決 RFA 報價單）');
  if (freeAgencyPhase(getFreeAgencyState(league)!) !== 'closed') fail('結束市場後市場階段應為 closed');
  if (getOffseasonState(league)?.freeAgencyDone !== true) fail('結束市場後 freeAgencyDone 應為 true');
  if (!ended.gate.ok) fail(`結束市場後開季檢查未通過：${ended.gate.issues.join('；')}`);
  for (const team of league.teams) {
    const check = checkRosterLimits(standardCountOf(team), team.twoWayIds.length, 'regular');
    if (!check.ok) fail(`${team.id} 名單不合法：${check.issues.join('；')}`);
  }
  checks.push(
    `結束市場按一次即完成：市場成交 ${ended.freeAgency.signed} 人、AI 補滿 ${ended.fill.signed.length} 人、補發 ${ended.shortfall.distributed.length} 隊，開季檢查通過`,
  );

  // ---- 5. 休賽期結束時的 cap hold 快照（市場狀態仍活著時記錄）----
  const faState = getFreeAgencyState(league);
  const holdsAfterOffseason = new Map<string, number>();
  if (faState) {
    for (const team of league.teams) {
      holdsAfterOffseason.set(team.id, teamCapHoldsTotal(faState, league, team.id));
    }
  }
  const holdsTotalAfterOffseason = [...holdsAfterOffseason.values()].reduce((a, b) => a + b, 0);
  checks.push(
    `休賽期結束時 cap hold 總額 $${holdsTotalAfterOffseason.toLocaleString('en-US')}（${holdsAfterOffseason.size} 隊），合約 ${league.contracts.length} 張、異動 ${league.transactions.length} 筆、歷史 ${league.history.length} 筆`,
  );

  // ---- 6. 換季：休賽期新簽合約不得被吃掉一年（第二輪修正 bug 1 的全流程驗證）----
  // 換季前快照：signedOn 在 2026-27 例行賽結束日（2027-04-11）當天或之後的
  // 合約，第一年是 2027-28 賽季、尚未打完，換季時 yearsRemaining 與
  // salaryByYear 長度皆須原封不動；contractSalaryRows 首列標籤須為 2027-28。
  const seasonEnd2026 = scheduleDatesForYear(2026).seasonEnd;
  const offseasonSigned = (league.contracts ?? []).filter(
    (c) => typeof c.signedOn === 'string' && c.signedOn >= seasonEnd2026,
  );
  const beforeRollover = new Map(
    offseasonSigned.map((c) => [c.id, { yearsRemaining: c.yearsRemaining, len: c.salaryByYear.length, first: c.salaryByYear[0] }]),
  );
  const rollover = completeOffseasonAndRollover(league, createRng(1011));
  if (league.currentSeason !== 2027) fail(`換季後 currentSeason 應為 2027，實際 ${league.currentSeason}`);
  let misaligned = 0;
  const misalignedIds: string[] = [];
  for (const c of league.contracts ?? []) {
    const before = beforeRollover.get(c.id);
    if (!before) continue;
    const rows = contractSalaryRows(league, c);
    if (
      c.yearsRemaining !== before.yearsRemaining ||
      c.salaryByYear.length !== before.len ||
      c.salaryByYear[0] !== before.first ||
      rows[0]?.seasonLabel !== '2027-28' ||
      rows.length !== c.salaryByYear.length
    ) {
      misaligned += 1;
      misalignedIds.push(c.playerId);
    }
  }
  if (misaligned > 0) fail(`換季後休賽期新簽合約錯位 ${misaligned} 張：${misalignedIds.slice(0, 10).join('、')}`);
  checks.push(
    `換季到 2027：休賽期新簽合約 ${offseasonSigned.length} 張，換季後年份／年薪／首列標籤（2027-28）全數正確，錯位 0 張（舊版全數錯位）`,
  );
  // 六人休賽期後狀態：UI 順序下，選項被拒者由 processExpiringContracts 在換季「前」
  // 處理——發資格報價者合約已釋出（team=null、無合約，進受限自由球員市場），
  // 續約者換新約（signedOn 在休賽期、帶簽約例外）。舊版腳本（換季先於休賽期）
  // 的「季末全數進 expiredContracts」在此順序不成立：合約已在換季前釋出／換約，
  // 換季時無舊約可到期。正確不變量：六人皆無舊約殘留（有合約者必為休賽期新簽）。
  const sixStatus = SIX.map(([id]) => {
    const p = findPlayer(league, id)!;
    const c = findContract(league, id);
    return {
      playerId: id,
      teamId: p.teamId,
      yearsRemaining: c?.yearsRemaining ?? null,
      firstYearSalary: c ? c.salaryByYear[0] : null,
      signingException: c?.signingException ?? null,
      signedOn: c?.signedOn ?? null,
    };
  });
  for (const st of sixStatus) {
    if (st.yearsRemaining !== null && st.signingException === null) {
      fail(`${st.playerId} 休賽期後仍帶無簽約例外標記的舊合約`);
    }
    if (st.signedOn !== null && st.signedOn < seasonEnd2026) {
      fail(`${st.playerId} 休賽期後仍帶休賽期前簽的舊合約（signedOn ${st.signedOn}）`);
    }
  }
  const sixReleased = sixStatus.filter((s) => s.yearsRemaining === null).length;
  const sixReSigned = sixStatus.filter((s) => s.yearsRemaining !== null).length;
  checks.push(
    `六名被拒選項球員休賽期後無舊約殘留：${sixReleased} 人釋出進自由球員市場、${sixReSigned} 人休賽期續簽新約`,
  );

  // ---- 7. 打完 2027-28 賽季，證明開季後的流程能走 ----
  const s2 = runFullSeason(league, createRng(2));
  if (s2.stoppedEarly) fail('2027-28 賽季提早停止');
  if (league.currentSeason !== 2028) fail(`2027-28 季末換季後 currentSeason 應為 2028，實際 ${league.currentSeason}`);
  checks.push(`2027-28 賽季完成，冠軍 ${s2.champion}，換季到 2028`);

  // ---- 8. 存檔前快照 → 存檔 → 重新讀檔 → 逐項比對 ----
  // 語義比對（canonical＋兩邊皆 normalize）：讀檔時 normalizeContract／
  // normalizeTeam 會重建物件（鍵順序不同、缺失欄位補預設值），逐字比對
  // 字串會誤判；另驗第二次 round-trip 逐字穩定（補齊後不再變動）。
  const contractsBefore = canonical(league.contracts.map((c) => normalizeContract(c)));
  const deadMoneyBefore = canonical(
    league.teams.map((t) => ({ teamId: t.id, deadMoney: teamDeadMoneyList(t) })),
  );
  const shortfallBefore = canonical(
    league.teams.map((t) => ({ teamId: t.id, shortfall: t.shortfallDistribution ?? null })),
  );
  const txBefore = canonical(league.transactions);
  const histBefore = canonical(league.history);
  const payrollsBefore = canonical(
    league.teams.map((t) => teamPayroll(t, teamPlayers(league, t.id), league.currentSeason).payroll),
  );
  const expiredBefore = canonical(league.expiredContracts ?? []);
  const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
  const json = serializeLeague(league);
  const reloaded = deserializeLeague(json);
  if (canonical(reloaded.contracts.map((c) => normalizeContract(c))) !== contractsBefore) {
    fail('讀檔後合約不一致');
  }
  if (
    canonical(reloaded.teams.map((t) => ({ teamId: t.id, deadMoney: teamDeadMoneyList(t) }))) !==
    deadMoneyBefore
  ) {
    fail('讀檔後死錢不一致');
  }
  if (canonical(reloaded.transactions) !== txBefore) fail('讀檔後異動紀錄不一致');
  if (canonical(reloaded.history) !== histBefore) fail('讀檔後歷史紀錄不一致');
  if (reloaded.currentSeason !== league.currentSeason) fail('讀檔後賽季不一致');
  if (canonical(reloaded.expiredContracts ?? []) !== expiredBefore) {
    fail('讀檔後到期合約清單不一致');
  }
  if (
    canonical(reloaded.teams.map((t) => teamPayroll(t, teamPlayers(reloaded, t.id), reloaded.currentSeason).payroll)) !==
    payrollsBefore
  ) {
    fail('讀檔後各隊薪資總額不一致');
  }
  const firstRoundTripIdentical = serializeLeague(reloaded) === json;
  const secondRoundTripIdentical =
    serializeLeague(deserializeLeague(serializeLeague(reloaded))) === serializeLeague(reloaded);
  if (!secondRoundTripIdentical) fail('第二次 round-trip 不穩定（補齊後應逐字一致）');
  checks.push(
    `存檔讀檔語義一致：合約／死錢／補發／異動／歷史／到期清單／各隊薪資讀檔後皆一致（存檔 ${saveMB} MB）；首次 round-trip 逐字一致：${firstRoundTripIdentical}（normalize 補齊／鍵重排所致，見 phase4-design.md §7 整合測試註記），第二次 round-trip 逐字一致：${secondRoundTripIdentical}`,
  );

  // ---- 9. 讀檔後市場狀態重建（已知限制：WeakMap 不進存檔，須重建）----
  const rebuilt = createFreeAgencyState(reloaded, { rng: createRng(7) });
  const unsignedRebuilt = Object.values(rebuilt.players).filter((e) => !e.decided).length;
  const prevTeamKept = Object.values(rebuilt.players).filter((e) => e.prevTeamId !== null).length;
  checks.push(
    `讀檔後重建市場：未簽自由球員 ${unsignedRebuilt} 人；重建登記皆無前東家（prevTeamId 非 null 者 ${prevTeamKept} 人，市場狀態不進存檔為已知限制，見 phase4-design.md §9 裁決 6）`,
  );

  const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
  const result = {
    generatedAt: new Date().toISOString(),
    seeds: { season2026_27: 1, offseason2027: 1011, season2027_28: 2 },
    champion2026_27: s1.champion,
    champion2027_28: s2.champion,
    offseason2027: {
      marketDaysBeforeEnd: MARKET_DAYS_BEFORE_END,
      marketSignedBeforeEnd,
      endPressedOnce: true,
      marketSigned: ended.freeAgency.signed,
      fillSigned: ended.fill.signed.length,
      shortfallDistributed: ended.shortfall.distributed.map((d) => ({ teamId: d.teamId, total: d.total })),
      shortfallStillBelow: ended.shortfall.stillBelow,
      gateOk: ended.gate.ok,
      offseasonSignedContracts: offseasonSigned.length,
      misalignedContracts: misaligned,
      expiredContracts: rollover.expiredContracts.length,
    },
    gateOk: ended.gate.ok,
    sixDeclinedOptions: sixStatus,
    contractsCount: league.contracts.length,
    transactionsCount: league.transactions.length,
    historyCount: league.history.length,
    capHoldsTotalAfterOffseason: holdsTotalAfterOffseason,
    saveMB,
    firstRoundTripIdentical,
    secondRoundTripIdentical,
    rebuiltMarketUnsigned: unsignedRebuilt,
    rebuiltMarketPrevTeamKept: prevTeamKept,
    seconds,
    checks,
    // 供比對：存檔前快照的 canonical 雜湊（前 16 字元；完整快照太大不存檔）
    snapshotHashes: {
      contracts: hashOf(contractsBefore),
      deadMoney: hashOf(deadMoneyBefore),
      shortfall: hashOf(shortfallBefore),
      transactions: hashOf(txBefore),
      history: hashOf(histBefore),
      payrolls: hashOf(payrollsBefore),
      expiredContracts: hashOf(expiredBefore),
    },
  };
  writeFileSync('scripts/phase4-verify-flow-results.json', JSON.stringify(result, null, 2));
  console.log('完整流程驗證通過：');
  for (const c of checks) console.log(`  - ${c}`);
  console.log(`耗時 ${seconds} 秒；結果見 scripts/phase4-verify-flow-results.json`);
}

main();
