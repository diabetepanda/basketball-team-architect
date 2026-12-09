/**
 * 階段 6 第二波：完整流程實跑驗證
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase6-verify-flow.ts
 *
 * 實跑（非單元測試），走 UI 流程順序，並在休賽期插入選秀步驟：
 * 2026-27 賽季（不換季，停在休賽期）→ 樂透 → 選秀大會 → 首輪簽約
 * → 夏季聯賽 → 休賽期第一段（選項→QO→釋出，含簽約權重評）
 * → 自由球員市場推進 5 天 → 「結束市場」按一次即完成
 * → 休賽期 AI 交易 1 輪（chance: 1，強制掃描）＋補裁員＋開季檢查
 * → 換季進 2027-28 賽季（確認每隊 14–15 人、雙向 ≤3 人）
 * → 打完 2027-28 賽季 → 存檔 → 重新讀檔，確認名單、合約、選秀權、
 *   選秀結果、異動紀錄都還在。
 * 結果寫入 scripts/phase6-verify-flow-results.json；任一斷言失敗即拋錯、非零退出。
 */
import { readFileSync, writeFileSync } from 'node:fs';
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
  trimRostersToRegularLimit,
} from '../src/lib/offseason.ts';
import {
  advanceFreeAgencyDay,
  createFreeAgencyState,
  freeAgencyPhase,
  getFreeAgencyState,
  issueQualifyingOffer,
} from '../src/lib/freeAgency.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { teamPayroll, checkRosterLimits, normalizeContract, normalizeTeam } from '../src/lib/salary.ts';
import {
  findContract,
  findPlayer,
  teamPlayers,
  teamDeadMoneyList,
  standardCountOf,
} from '../src/lib/personnelUtil.ts';
import { draftPickList } from '../src/lib/trade.ts';
import type { Player } from '../src/types.ts';

/** 市場推進天數（模擬玩家在市場中途按下「結束市場」）。 */
const MARKET_DAYS_BEFORE_END = 5;

function fail(msg: string): never {
  throw new Error(`驗證失敗：${msg}`);
}

/** canonical JSON：鍵排序後序列化（見 phase4-verify-flow.ts 說明）。 */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const rec = value as Record<string, unknown>;
  return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${canonical(rec[k])}`).join(',')}}`;
}

/** 斷言全聯盟名單合法（例行賽口徑），回傳每隊人數快照。 */
function assertRosters(league: ReturnType<typeof buildLeagueFromRoster>, stage: string): Array<{ teamId: string; standard: number; twoWay: number }> {
  const snapshot: Array<{ teamId: string; standard: number; twoWay: number }> = [];
  for (const team of league.teams) {
    const std = standardCountOf(team);
    const tw = team.twoWayIds.length;
    snapshot.push({ teamId: team.id, standard: std, twoWay: tw });
    const check = checkRosterLimits(std, tw, 'regular');
    if (!check.ok) fail(`${stage}：${team.id} 名單不合法：${check.issues.join('；')}`);
  }
  return snapshot;
}

function main(): void {
  const t0 = performance.now();
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
  const checks: string[] = [];

  // ---- 0. 開局超編現況（資料現況，見逐日檢查腳本說明）----
  const initialOverage = league.teams
    .map((t) => ({ teamId: t.id, standard: standardCountOf(t), twoWay: t.twoWayIds.length }))
    .filter((r) => r.standard > 15 || r.twoWay > 3);
  checks.push(`開局超編（資料現況）：${initialOverage.map((r) => `${r.teamId} 標準 ${r.standard} 人／雙向 ${r.twoWay} 人`).join('、') || '無'}`);

  // ---- 1. 打完 2026-27 賽季，不換季、停在休賽期 ----
  const s1 = runFullSeason(league, createRng(1), { skipRollover: true });
  if (s1.stoppedEarly) fail('2026-27 賽季提早停止');
  if (league.currentSeason !== 2026) fail(`未換季時 currentSeason 應仍為 2026，實際 ${league.currentSeason}`);
  if (league.season.phase !== 'offseason') fail(`季末階段應為 offseason，實際 ${league.season.phase}`);
  if (!s1.openingDayTrim) fail('runFullSeason 應回報開季強制裁員結果');
  const trimWaived = s1.openingDayTrim.waived;
  if (trimWaived.length < 3) fail(`開季強制裁員應至少裁 3 人（MIL／LAC／MEM），實際 ${trimWaived.length} 人`);
  if (s1.openingDayTrim.stillOver.length > 0) fail(`開季強制裁員後仍有超編：${JSON.stringify(s1.openingDayTrim.stillOver)}`);
  checks.push(`2026-27 賽季完成，冠軍 ${s1.champion}，停在休賽期未換季；開季強制裁員 ${trimWaived.length} 人，裁員後無超編`);

  // ---- 2. 選秀階段：樂透 → 選秀大會 → 首輪簽約 → 夏季聯賽 → 落選者進自由市場 ----
  const draftOut = runDraftPhase(league, createRng(2027));
  const draft = draftOut.result;
  if (draft.results.length !== 60) fail(`選秀應選 60 人，實際 ${draft.results.length} 人`);
  if (draftOut.signedRound1 !== 30) fail(`首輪應簽 30 人，實際 ${draftOut.signedRound1} 人`);
  if (draftOut.signedRound2 + draftOut.rightsHeld !== 30) fail(`次輪簽約＋保留簽約權應為 30 人，實際 ${draftOut.signedRound2}＋${draftOut.rightsHeld} 人`);
  if (draft.summerLeague.length === 0) fail('夏季聯賽應有球員數據');
  if (league.prospects.length !== 0) fail('選秀後當屆選秀班應已清空');
  if (league.draftHistory?.length !== 1) fail('選秀結果應已歸檔至 draftHistory');
  const undrafted = league.players.filter((p) => p.isUndraftedRookie);
  if (undrafted.length !== 10) fail(`落選新秀應有 10 人進自由球員市場，實際 ${undrafted.length} 人`);
  if (!undrafted.every((p) => p.teamId === null && p.pool === 'freeAgent')) fail('落選新秀應為自由身');
  const firstPick = draft.results.find((r) => r.pick === 1)!;
  const firstPlayer = findPlayer(league, `p-${firstPick.prospectId}`)!;
  const firstContract = findContract(league, firstPlayer.id);
  if (!firstContract || firstContract.type !== 'rookieScale' || firstContract.yearsRemaining !== 4) {
    fail('狀元應有 4 年新秀級距合約');
  }
  checks.push(
    `選秀 ${draft.year} 完成：樂透狀元 ${draft.lottery.entries.find((e) => e.finalPick === 1)?.teamId}（種子 #${draft.lottery.entries.find((e) => e.finalPick === 1)?.seed}）、` +
    `狀元 ${firstPick.name}（${firstPick.teamId}，球探評估 ${firstPick.estimatedOverall}）→ ${firstContract ? `$${firstContract.annualSalaries[0]!.toLocaleString('en-US')}／年` : '無合約'}；` +
    `首輪簽約 ${draftOut.signedRound1} 人、次輪簽約 ${draftOut.signedRound2} 人、保留簽約權 ${draftOut.rightsHeld} 人、落選進市場 ${undrafted.length} 人；` +
    `夏季聯賽 ${draft.summerLeague.length} 人有數據；選秀日 AI 交易 ${draftOut.aiDraftDayTrades} 筆；` +
    `舊存檔作廢選秀權重建 ${draftOut.restoredPicks} 張、永久失去 ${draftOut.lostPicks} 張`,
  );

  // ---- 3. 休賽期第一段：選項→QO→釋出＋簽約權重評＋生成補位自由球員 ----
  const started = startOffseason(league, createRng(1011), { autoUserTeam: true });
  if (started.waitingForUser) fail('休賽期第一段不應停等（autoUserTeam 已代決玩家事項）');
  checks.push(`休賽期第一段完成：到期處理 ${started.expiring?.decisions.length ?? 0} 項、生成補位自由球員 ${started.generatedCount} 人`);

  // ---- 4. 自由球員市場：開市、逐日推進 5 天 ----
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

  // ---- 5. 「結束市場」按一次即完成 ----
  const ended = endFreeAgencyMarket(league, createRng(1011), { autoUserTeam: true });
  if (ended.waitingForUser) fail('結束市場不應停等（無玩家球隊未決 RFA 報價單）');
  if (freeAgencyPhase(getFreeAgencyState(league)!) !== 'closed') fail('結束市場後市場階段應為 closed');
  if (getOffseasonState(league)?.freeAgencyDone !== true) fail('結束市場後 freeAgencyDone 應為 true');
  if (!ended.gate.ok) fail(`結束市場後開季檢查未通過：${ended.gate.issues.join('；')}`);
  assertRosters(league, '結束市場後');
  checks.push(
    `結束市場按一次即完成：市場成交 ${ended.freeAgency.signed} 人、AI 補滿 ${ended.fill.signed.length} 人、補發 ${ended.shortfall.distributed.length} 隊，開季檢查通過，全隊 14–15 人`,
  );

  // ---- 6. 休賽期 AI 交易 1 輪（強制掃描）＋補裁員＋開季檢查 ----
  const tradeDate = league.season.currentDate;
  const tradeResult = runAiTrades(league, tradeDate, createRng(3011), { chance: 1 });
  const autoWaivedCount = tradeResult.details.reduce((n, d) => n + (d.autoWaived?.length ?? 0), 0);
  const postTradeTrim = trimRostersToRegularLimit(league, { autoUserTeam: true });
  if (postTradeTrim.waived.length > 0) {
    fail(`休賽期交易後補裁員應為 0（applyTrade 已自動裁員），實際 ${postTradeTrim.waived.length} 人：${postTradeTrim.waived.map((w) => `${w.teamId}:${w.playerId}`).join('、')}`);
  }
  const gateAfterTrades = canAdvanceToNextSeason(league);
  if (!gateAfterTrades.ok) fail(`休賽期交易後開季檢查未通過：${gateAfterTrades.issues.join('；')}`);
  const rostersAfterTrades = assertRosters(league, '休賽期交易後');
  checks.push(
    `休賽期 AI 交易 1 輪（${tradeDate}，強制掃描）：成交 ${tradeResult.details.length} 筆、交易中自動裁員 ${autoWaivedCount} 人、補裁員 ${postTradeTrim.waived.length} 人（應為 0）、開季檢查通過，全隊 14–15 人`,
  );

  // ---- 7. 換季進 2027-28 賽季，確認每隊 14–15 人、雙向 ≤3 人 ----
  const rollover = completeOffseasonAndRollover(league, createRng(1011));
  if (league.currentSeason !== 2027) fail(`換季後 currentSeason 應為 2027，實際 ${league.currentSeason}`);
  const rostersAtSeasonStart = assertRosters(league, '換季進 2027-28 後');
  const minStd = Math.min(...rostersAtSeasonStart.map((r) => r.standard));
  const maxStd = Math.max(...rostersAtSeasonStart.map((r) => r.standard));
  const maxTw = Math.max(...rostersAtSeasonStart.map((r) => r.twoWay));
  // 新秀合約換季後不遞減：簽約日 2027-06-25 在上季季末（2027-04-11）之後，
  // contractStartsNextSeason 為真，合約首年即將開始的 2027-28 賽季，
  // 換季時 yearsRemaining 仍為 4（打完 2027-28 後才變 3 年，步驟 8 驗）。
  const firstContractAfter = findContract(league, firstPlayer.id);
  if (!firstContractAfter || firstContractAfter.yearsRemaining !== 4) {
    fail(`換季後狀元新秀合約應仍為 4 年（首年尚未開打），實際 ${firstContractAfter?.yearsRemaining ?? '無合約'} 年`);
  }
  checks.push(
    `換季到 2027：到期合約 ${rollover.expiredContracts.length} 張，進入 2027-28 賽季時每隊標準 ${minStd}–${maxStd} 人、雙向最多 ${maxTw} 人；狀元新秀合約剩 ${firstContractAfter.yearsRemaining} 年`,
  );

  // ---- 8. 打完 2027-28 賽季 ----
  const s2 = runFullSeason(league, createRng(2));
  if (s2.stoppedEarly) fail('2027-28 賽季提早停止');
  if (league.currentSeason !== 2028) fail(`2027-28 季末換季後 currentSeason 應為 2028，實際 ${league.currentSeason}`);
  const firstContractAfterSeason2 = findContract(league, firstPlayer.id);
  if (!firstContractAfterSeason2 || firstContractAfterSeason2.yearsRemaining !== 3) {
    fail(`打完 2027-28 後狀元新秀合約應剩 3 年，實際 ${firstContractAfterSeason2?.yearsRemaining ?? '無合約'} 年`);
  }
  checks.push(`2027-28 賽季完成，冠軍 ${s2.champion}，換季到 2028；狀元新秀合約剩 ${firstContractAfterSeason2.yearsRemaining} 年`);

  // ---- 9. 存檔前快照 → 存檔 → 重新讀檔 → 逐項比對 ----
  const rostersBefore = league.teams.map((t) => ({
    teamId: t.id,
    standard: standardCountOf(t),
    twoWay: t.twoWayIds.length,
    rosterIds: [...t.rosterIds].sort(),
    twoWayIds: [...t.twoWayIds].sort(),
  }));
  const contractsBefore = canonical(league.contracts.map((c) => normalizeContract(c)));
  const deadMoneyBefore = canonical(
    league.teams.map((t) => ({ teamId: t.id, deadMoney: teamDeadMoneyList(t) })),
  );
  const txBefore = canonical(league.transactions);
  const histBefore = canonical(league.history);
  const picksBefore = canonical(draftPickList(league).map((p) => ({ id: p.id, currentTeamId: p.currentTeamId, season: p.season, round: p.round, originalTeamId: p.originalTeamId, status: p.status })));
  const draftHistoryBefore = canonical(league.draftHistory ?? []);
  const payrollsBefore = canonical(
    league.teams.map((t) => teamPayroll(t, teamPlayers(league, t.id), league.currentSeason).payroll),
  );
  const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
  const json = serializeLeague(league);
  const reloaded = deserializeLeague(json);
  const rostersAfter = reloaded.teams.map((t) => ({
    teamId: t.id,
    standard: standardCountOf(t),
    twoWay: t.twoWayIds.length,
    rosterIds: [...t.rosterIds].sort(),
    twoWayIds: [...t.twoWayIds].sort(),
  }));
  if (canonical(rostersAfter) !== canonical(rostersBefore)) fail('讀檔後名單不一致');
  if (canonical(reloaded.contracts.map((c) => normalizeContract(c))) !== contractsBefore) fail('讀檔後合約不一致');
  if (canonical(reloaded.teams.map((t) => ({ teamId: t.id, deadMoney: teamDeadMoneyList(t) }))) !== deadMoneyBefore) fail('讀檔後死錢不一致');
  if (canonical(reloaded.transactions) !== txBefore) fail('讀檔後異動紀錄不一致');
  if (canonical(reloaded.history) !== histBefore) fail('讀檔後歷史紀錄不一致');
  if (reloaded.currentSeason !== league.currentSeason) fail('讀檔後賽季不一致');
  if (
    canonical(draftPickList(reloaded).map((p) => ({ id: p.id, currentTeamId: p.currentTeamId, season: p.season, round: p.round, originalTeamId: p.originalTeamId, status: p.status }))) !==
    picksBefore
  ) {
    fail('讀檔後選秀權不一致');
  }
  if (canonical(reloaded.draftHistory ?? []) !== draftHistoryBefore) fail('讀檔後選秀結果（draftHistory）不一致');
  if ((reloaded.draftHistory ?? []).length !== 1 || reloaded.draftHistory![0]!.results.length !== 60) {
    fail('讀檔後選秀結果應有 1 屆、60 順位');
  }
  if (
    canonical(reloaded.teams.map((t) => teamPayroll(t, teamPlayers(reloaded, t.id), reloaded.currentSeason).payroll)) !==
    payrollsBefore
  ) {
    fail('讀檔後各隊薪資總額不一致');
  }
  const secondRoundTripIdentical =
    serializeLeague(deserializeLeague(serializeLeague(reloaded))) === serializeLeague(reloaded);
  if (!secondRoundTripIdentical) fail('第二次 round-trip 不穩定（補齊後應逐字一致）');
  checks.push(
    `存檔讀檔語義一致：名單／合約／死錢／異動／歷史／選秀權／選秀結果／各隊薪資讀檔後皆一致（存檔 ${saveMB} MB）；第二次 round-trip 逐字一致：${secondRoundTripIdentical}`,
  );

  const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
  const result = {
    generatedAt: new Date().toISOString(),
    seeds: { season2026_27: 1, draft2027: 2027, offseason2027: 1011, season2027_28: 2, offseasonTrades: 3011 },
    champion2026_27: s1.champion,
    champion2027_28: s2.champion,
    initialOverage,
    openingDayTrim: {
      waived: trimWaived,
      stillOver: s1.openingDayTrim.stillOver,
      belowMin: s1.openingDayTrim.belowMin,
    },
    draft: {
      year: draft.year,
      firstPick: { pick: firstPick.pick, teamId: firstPick.teamId, name: firstPick.name, estimatedOverall: firstPick.estimatedOverall },
      lotteryFirstPickTeamId: draft.lottery.entries.find((e) => e.finalPick === 1)?.teamId,
      lotteryFirstPickSeed: draft.lottery.entries.find((e) => e.finalPick === 1)?.seed,
      signedRound1: draftOut.signedRound1,
      signedRound2: draftOut.signedRound2,
      rightsHeld: draftOut.rightsHeld,
      undraftedToFreeAgency: undrafted.length,
      summerLeaguePlayers: draft.summerLeague.length,
      aiDraftDayTrades: draftOut.aiDraftDayTrades,
      restoredPicks: draftOut.restoredPicks,
      lostPicks: draftOut.lostPicks,
      settleActions: draftOut.settleActions,
      slotDuplicates: draftOut.slotDuplicates.length,
    },
    marketDaysBeforeEnd: MARKET_DAYS_BEFORE_END,
    marketSignedBeforeEnd,
    endMarket: {
      marketSigned: ended.freeAgency.signed,
      fillSigned: ended.fill.signed.length,
      shortfallDistributed: ended.shortfall.distributed.map((d) => ({ teamId: d.teamId, total: d.total })),
      shortfallStillBelow: ended.shortfall.stillBelow,
      gateOk: ended.gate.ok,
    },
    offseasonTrades: {
      date: tradeDate,
      trades: tradeResult.details.length,
      autoWaived: autoWaivedCount,
      postTradeTrimWaived: postTradeTrim.waived.length,
      gateOk: gateAfterTrades.ok,
    },
    rostersAfterTrades,
    rostersAtSeasonStart2027_28: rostersAtSeasonStart,
    rolloverExpiredContracts: rollover.expiredContracts.length,
    contractsCount: league.contracts.length,
    transactionsCount: league.transactions.length,
    historyCount: league.history.length,
    picksCount: draftPickList(league).length,
    draftHistoryCount: (league.draftHistory ?? []).length,
    saveMB,
    secondRoundTripIdentical,
    seconds,
    checks,
  };
  writeFileSync('scripts/phase6-verify-flow-results.json', JSON.stringify(result, null, 2));
  console.log('完整流程驗證通過：');
  for (const c of checks) console.log(`  - ${c}`);
  console.log(`耗時 ${seconds} 秒；結果見 scripts/phase6-verify-flow-results.json`);
}

main();
