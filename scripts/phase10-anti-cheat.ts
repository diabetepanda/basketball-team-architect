/**
 * 階段 10 反作弊與漏洞檢查探針。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase10-anti-cheat.ts
 * → scripts/phase10-anti-cheat-results.json。
 *
 * 逐項驗證（每項 pass + 證據數字／原因）：
 * 1. 交易：多爛約換球星、反覆試探疲勞、剛簽約限制期、AI 名單不合規佔便宜。
 * 2. 自由市場：例外使用順序與額度、撤回冷卻／好感不累積、RFA cap hold。
 * 3. 續約殺價校準：0/5/10/20% 各 1000 次 × 六種財務長等級。
 * 4. 鐵人：存讀檔後 RNG 計數器與決策佇列不重抽。
 * 5. 存檔完整性：checksum、雙槽回退、quota 錯誤碼。
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { evaluateOffer, fatigueFor } from '../src/lib/tradeAi.ts';
import { validateTrade } from '../src/lib/trade.ts';
import { validateOffer } from '../src/lib/salary.ts';
import {
  guidedSubmitFreeAgentOffer, guidedWithdrawFreeAgentOffer,
} from '../src/lib/guided.ts';
import { createFreeAgencyState, submitOffer } from '../src/lib/freeAgency.ts';
import {
  negotiationAcceptProbability, cfoEstimateErrorPp,
} from '../src/lib/guidedNegotiation.ts';
import { serializeLeague, deserializeLeague } from '../src/lib/rollover.ts';
import {
  saveLeagueAtomic, loadLeagueAtomic, createMemorySaveStore,
  type SaveSlotStore,
} from '../src/lib/saveSystem.ts';
import { nextGuidedRng } from '../src/lib/guidedState.ts';
import { mkLeague, mkPlayer, mkTeam, mkContract } from '../tests/phase4-helpers.ts';
import { buildTwoTeamLeague, TRADE_AI_DATE } from '../tests/tradeAi-helpers.ts';
import type { League, Player, Position, StaffGrade } from '../src/types.ts';

const round2 = (v: number) => Math.round(v * 100) / 100;
const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function guidedLeague(teamSizes: Record<string, number>, salary = 8_000_000): League {
  const teams = Object.keys(teamSizes).map((id) => mkTeam(id, []));
  const league = mkLeague(teams, [], {
    userTeamId: 'T1', seasonYear: 2027, currentDate: '2027-07-01', phase: 'freeAgency',
  });
  for (const team of teams) {
    const players: Player[] = [];
    for (let i = 0; i < teamSizes[team.id]!; i++) {
      const p = mkPlayer(`${team.id}-p${i}`, team.id, {
        overall: 72, age: 27, position: POSITIONS[i % 5],
      });
      league.players.push(p);
      players.push(p);
      mkContract(league, p, team.id, [salary, salary], { yearsRemaining: 2 });
    }
    team.rosterIds = players.map((p) => p.id);
  }
  league.guidedOffseason = {
    version: 1, seasonYear: 2027, completedSeason: 2026, currentStep: 'freeAgency',
    completedSteps: [], stepSummaries: {}, pendingRequirements: [], notifications: [],
    history: [],
    timing: { startedAt: '2027-06-25', updatedAt: '2027-06-25', stepStartedAt: '2027-06-25' },
    rngCounter: 0, settled: {}, negotiationSessions: {},
    offseasonState: null, freeAgencyState: null, negotiationState: null,
    freeAgency: {
      startDate: '2027-07-01', moratoriumEndDate: '2027-07-05',
      signingOpensDate: '2027-07-06', dayIndex: 0, closed: false,
      signedCount: 0, userTargetPlayerIds: [],
    },
    draft: {
      aiDraftDayTrades: 0, tradeOffers: [], signedRound1: 0, signedRound2: 0,
      rightsHeld: 0, undraftedToMarket: 0, userPicks: [],
    },
  } as never;
  return league;
}

// ------------------------------------------------------------------ 1. 交易
function tradeProbes(): Record<string, unknown> {
  const { league } = buildTwoTeamLeague();
  const steal = evaluateOffer(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p2', 'T1-p3', 'T1-p4'], toPlayers: ['T2-p0'],
    fromPicks: [], toPicks: [],
  }, TRADE_AI_DATE);
  const probe = {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p2'], toPlayers: ['T2-p4', 'T2-p5'],
    fromPicks: [], toPicks: [],
  };
  const thresholds: number[] = [];
  let accepts = 0;
  for (let i = 0; i < 8; i++) {
    const ev = evaluateOffer(league, probe, TRADE_AI_DATE);
    thresholds.push(round2(ev.thresholdPct * 100));
    if (ev.decision === 'accept') accepts += 1;
  }
  const fatigue = fatigueFor(league, 'T1', 'T2', TRADE_AI_DATE);
  const { league: league2 } = buildTwoTeamLeague();
  league2.contracts!.find((x) => x.playerId === 'T1-p6')!.signedDate = '2027-06-01';
  const justSigned = validateTrade(league2, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p6'], toPlayers: ['T2-p6'], fromPicks: [], toPicks: [],
  }, TRADE_AI_DATE);
  const { league: league3, t2 } = buildTwoTeamLeague({ phase: 'regular', date: '2027-01-15' });
  for (let i = 0; i < 2; i++) {
    const extra = mkPlayer(`T2-extra-${i}`, 'T2', { overall: 70, position: 'SF' });
    league3.players.push(extra);
    t2.rosterIds.push(extra.id);
    mkContract(league3, extra, 'T2', [2_000_000], { yearsRemaining: 2 });
  }
  const nonCompliant = validateTrade(league3, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p6'], toPlayers: ['T2-p6'], fromPicks: [], toPicks: [],
  }, '2027-01-15');
  const stealNonCompliant = evaluateOffer(league3, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p2', 'T1-p3', 'T1-p4'], toPlayers: ['T2-p0'],
    fromPicks: [], toPicks: [],
  }, '2027-01-15');
  return {
    multiBadContractsForStar: {
      pass: steal.decision === 'reject',
      decision: steal.decision,
      surplusPct: round2(steal.surplusPct * 100),
      thresholdPct: round2(steal.thresholdPct * 100),
      reasons: steal.reasons,
    },
    repeatedProbingFatigue: {
      pass: accepts === 0 && thresholds[thresholds.length - 1]! >= 30,
      proposals: thresholds.length,
      accepts,
      thresholdPctByAttempt: thresholds,
      effectiveProposals: fatigue.effectiveProposals,
      note: '同一低價提案連提 8 次，門檻由疲勞推高且從未接受；試探不能刷出 AI 底線成交。',
    },
    justSignedTradeRestriction: {
      pass: !justSigned.ok && justSigned.violations.some((v) => v.includes('剛簽約')),
      ok: justSigned.ok,
      violations: justSigned.violations,
    },
    aiRosterNonCompliant: {
      pass: !nonCompliant.ok && stealNonCompliant.decision === 'reject',
      aiRosterSize: t2.rosterIds.length,
      validateOk: nonCompliant.ok,
      validateViolations: nonCompliant.violations,
      stealDecision: stealNonCompliant.decision,
      note: 'AI 超編 17 人時 1 換 1（交易後仍超編）被規則擋下；能幫 AI 回合規的偷核心提案仍被價值／核心保護拒絕。',
    },
  };
}

// ------------------------------------------------------------------ 2. 自由市場
function freeAgencyProbes(): Record<string, unknown> {
  const league = guidedLeague({ T1: 14, T2: 14 }, 14_000_000);
  const t1 = league.teams[0]!;
  const players = league.players.filter((p) => p.teamId === 'T1');
  const offer = (exception: 'fullMLE' | 'room' | 'taxpayerMLE', firstYear: number) => ({
    playerId: 'fa-x', teamId: 'T1', years: 2,
    annualSalaries: [firstYear, firstYear], exception,
  });
  const ctx = { team: t1, players, seasonYear: 2027, phase: 'offseason' as const };
  t1.exceptionsUsed = {};
  const mleBeforeCapSpace = validateOffer(ctx, offer('fullMLE', 12_000_000));
  t1.exceptionsUsed = { capSpace: true };
  const mleAfterCapSpace = validateOffer(ctx, offer('fullMLE', 5_000_000));
  const taxMleAfterCapSpace = validateOffer(ctx, offer('taxpayerMLE', 5_000_000));
  t1.exceptionsUsed = {};
  const overAmount = validateOffer(ctx, offer('fullMLE', 30_000_000));
  t1.exceptionsUsed = { fullMLE: true };
  const reuse = validateOffer(ctx, offer('fullMLE', 10_000_000));
  const roomAfterMle = validateOffer(ctx, offer('room', 8_000_000));

  // 撤回冷卻／好感不累積
  const league2 = guidedLeague({ T1: 14, T2: 14 });
  league2.players.push(mkPlayer('fa-9', null, { overall: 76, age: 28, pool: 'freeAgent' }));
  const fa2 = createFreeAgencyState(league2, { rng: createRng(9) });
  const first = guidedSubmitFreeAgentOffer(league2, { playerId: 'fa-9', years: 2, avgAnnual: 8_000_000 });
  guidedWithdrawFreeAgentOffer(league2, 'fa-9');
  const retryInCooldown = guidedSubmitFreeAgentOffer(league2, { playerId: 'fa-9', years: 2, avgAnnual: 10_000_000 });
  fa2.dayIndex += BALANCE.guided.faWithdrawCooldownDays;
  const afterCooldown = guidedSubmitFreeAgentOffer(league2, { playerId: 'fa-9', years: 2, avgAnnual: 8_000_000 });
  const offerRows = (fa2.offers['fa-9'] ?? []).filter((o) => o.teamId === 'T1').length;

  // RFA cap hold
  const league3 = guidedLeague({ T1: 14, T2: 14 }, 11_000_000);
  const own = mkPlayer('rfa-own', null, { overall: 82, age: 24, pool: 'freeAgent' });
  own.yearsInTeam = 3;
  league3.players.push(own);
  league3.players.push(mkPlayer('rfa-other', null, { overall: 80, age: 24, pool: 'freeAgent' }));
  const fa3 = createFreeAgencyState(league3, {
    rng: createRng(11),
    extraFreeAgents: [
      { playerId: 'rfa-own', prevTeamId: 'T1', prevSalary: 20_000_000, isRfa: true, qualifyingOffer: 25_000_000 },
      { playerId: 'rfa-other', prevTeamId: 'T2', prevSalary: 6_000_000, isRfa: true, qualifyingOffer: 7_500_000 },
    ],
  });
  const capHoldBypass = submitOffer(fa3, league3, {
    playerId: 'rfa-other', teamId: 'T1', years: 3,
    annualSalaries: [12_000_000, 12_000_000, 12_000_000], exception: 'capSpace',
  });

  return {
    exceptionOrder: {
      pass: mleBeforeCapSpace.ok && !mleAfterCapSpace.ok && !taxMleAfterCapSpace.ok
        && !overAmount.ok && !reuse.ok && !roomAfterMle.ok,
      mleBeforeCapSpaceOk: mleBeforeCapSpace.ok,
      mleAfterCapSpaceViolations: mleAfterCapSpace.violations,
      taxMleAfterCapSpaceViolations: taxMleAfterCapSpace.violations,
      overAmountViolations: overAmount.violations,
      reuseViolations: reuse.violations,
      roomAfterMleViolations: roomAfterMle.violations,
      note: '用過薪資空間簽約後不得再用全額／縮水中產（改用空間中產）；空間中產與全額中產互斥；額度與每季一次檢查不變。',
    },
    withdrawCooldown: {
      pass: first.ok && !retryInCooldown.ok && afterCooldown.ok && offerRows === 1,
      cooldownDays: BALANCE.guided.faWithdrawCooldownDays,
      retryInCooldownViolations: retryInCooldown.violations,
      afterCooldownOk: afterCooldown.ok,
      userOfferRowsAfterReoffer: offerRows,
      note: '撤回後冷卻期內提高出價亦擋下；冷卻後同價重出價狀態與首次一致，同一隊同時只有一張報價，好感不累積。',
    },
    rfaCapHold: {
      pass: !capHoldBypass.ok && capHoldBypass.violations.some((v) => v.includes('cap hold')),
      ok: capHoldBypass.ok,
      violations: capHoldBypass.violations,
      note: 'RFA 報價單與一般報價同口徑扣自家 cap hold（舊版 RFA 分支未扣，可繞過佔位）。',
    },
  };
}

// ------------------------------------------------------------------ 3. 殺價校準
function negotiationCalibration(): Record<string, unknown> {
  // 口徑：每個（財務長等級 × 殺價幅度）模擬 1000 個獨立 session：
  // 顯示估計 = 真實機率 + session 固定偏移（±errorPp 均勻，與生產程式同式），
  // 實際判定以真實機率抽籤。判定標準：
  // (a) 1000 次實際同意率落在平均顯示估計 ± errorPp 內；
  // (b) 任一 session 顯示估計與真實機率差 ≤ errorPp（誤差標示誠實）。
  const grades: StaffGrade[] = ['F', 'D', 'C', 'B', 'A', 'A+'];
  const discounts = [0, 0.05, 0.1, 0.2];
  const askingAvg = 20_000_000;
  const askingYears = 3;
  const rows: Array<Record<string, unknown>> = [];
  let allPass = true;
  for (const [gradeIdx, grade] of grades.entries()) {
    const errorPp = cfoEstimateErrorPp(grade);
    for (const d of discounts) {
      const offerAvg = Math.round(askingAvg * (1 - d));
      const trueP = negotiationAcceptProbability({
        askingAvg, askingYears, offerAvg, terms: { years: askingYears },
      });
      const rng = createRng(20261212 + gradeIdx * 100000 + Math.round(d * 10000));
      let accepts = 0;
      let estimateSum = 0;
      let maxEstimateDeviationPp = 0;
      const trials = 1000;
      for (let i = 0; i < trials; i++) {
        const offsetPp = Math.round((rng.next() * 2 - 1) * errorPp * 10) / 10;
        const estimatedPct = Math.max(0, Math.min(100,
          Math.round((trueP * 100 + offsetPp) * 10) / 10));
        estimateSum += estimatedPct;
        maxEstimateDeviationPp = Math.max(
          maxEstimateDeviationPp, Math.abs(estimatedPct - trueP * 100));
        if (rng.next() < trueP) accepts += 1;
      }
      const actualRatePct = round2((accepts / trials) * 100);
      const meanEstimatePct = round2(estimateSum / trials);
      const diffPp = round2(Math.abs(actualRatePct - meanEstimatePct));
      const pass = diffPp <= errorPp && maxEstimateDeviationPp <= errorPp + 0.05;
      allPass = allPass && pass;
      rows.push({
        cfoGrade: grade, discountPct: d * 100, trials,
        trueAcceptPct: round2(trueP * 100),
        meanEstimatedPct: meanEstimatePct,
        errorPp,
        actualAccepts: accepts,
        actualRatePct,
        diffPp,
        maxEstimateDeviationPp: round2(maxEstimateDeviationPp),
        pass,
      });
    }
  }
  return {
    pass: allPass,
    method: '每（財務長等級 × 殺價幅度）1000 個獨立 session：顯示估計＝真實機率＋±errorPp 均勻偏移（與 guidedNegotiation 同式），實際判定以真實機率抽籤；實際同意率須落在平均顯示估計 ±errorPp 內，且任一 session 估計偏差 ≤errorPp。',
    coefficients: {
      baseAcceptAtAsk: BALANCE.guided.negotiation.baseAcceptAtAsk,
      slopePerDiscount: BALANCE.guided.negotiation.slopePerDiscount,
      cfoEstimateErrorPpByGrade: BALANCE.guided.negotiation.cfoEstimateErrorPpByGrade,
    },
    rows,
  };
}

// ------------------------------------------------------------------ 4. 鐵人
function ironmanProbe(): Record<string, unknown> {
  const build = () => {
    const league = guidedLeague({ T1: 14, T2: 14 });
    (league.guidedOffseason as unknown as { rngCounter: number }).rngCounter = 41;
    league.decisionEvents = [{
      id: 'decision:minutesDemand:2027:T1-p0', kind: 'minutesDemand',
      date: '2027-07-01', season: 2027, teamId: 'T1', playerId: 'T1-p0',
      title: '要求上場時間', detail: '預期約 32 分鐘，實際輪替約 0 分鐘（未排進輪替）。',
      status: 'pending', targetMinutes: 32, actualMinutes: 0,
    }] as never;
    return league;
  };
  const original = build();
  const restored = deserializeLeague(serializeLeague(build()));
  const a = nextGuidedRng(original, 'probe');
  const b = nextGuidedRng(restored, 'probe');
  const seqA = [a.next(), a.next(), a.next()];
  const seqB = [b.next(), b.next(), b.next()];
  return {
    pass: JSON.stringify(seqA) === JSON.stringify(seqB)
      && JSON.stringify(restored.decisionEvents) === JSON.stringify(build().decisionEvents),
    rngCounterBefore: 41,
    rngCounterAfterRestoreAndDraw:
      (restored.guidedOffseason as unknown as { rngCounter: number }).rngCounter,
    nextDrawsOriginal: seqA,
    nextDrawsRestored: seqB,
    decisionQueuePreserved:
      JSON.stringify(restored.decisionEvents) === JSON.stringify(build().decisionEvents),
  };
}

// ------------------------------------------------------------------ 5. 存檔完整性
async function saveProbes(): Promise<Record<string, unknown>> {
  const league = guidedLeague({ T1: 14, T2: 14 });
  const json = serializeLeague(league);
  const parsed = JSON.parse(json) as Record<string, unknown>;
  let checksumBlocked = false;
  try {
    deserializeLeague(JSON.stringify({ ...parsed, userTeamId: 'T2' }));
  } catch { checksumBlocked = true; }
  let futureBlocked = false;
  try {
    const legacy = { ...parsed };
    delete legacy.saveChecksum;
    deserializeLeague(JSON.stringify({ ...legacy, saveVersion: 999 }));
  } catch { futureBlocked = true; }
  const store = createMemorySaveStore();
  const l1 = guidedLeague({ T1: 14, T2: 14 });
  l1.currentSeason = 2027;
  await saveLeagueAtomic(store, 'd', l1);
  const l2 = guidedLeague({ T1: 14, T2: 14 });
  l2.currentSeason = 2028;
  await saveLeagueAtomic(store, 'd', l2);
  const pointer = JSON.parse(store.data.get('d:pointer')!) as { active: string };
  const activeKey = `d:slot:${pointer.active}`;
  store.data.set(activeKey, store.data.get(activeKey)!.slice(0, 40));
  const recovered = await loadLeagueAtomic(store, 'd');
  const quotaStore: SaveSlotStore = {
    read: (k) => store.read(k),
    write: () => {
      const err = new Error('QuotaExceededError: storage full');
      err.name = 'QuotaExceededError';
      throw err;
    },
  };
  const quota = await saveLeagueAtomic(quotaStore, 'd', l2);
  return {
    pass: checksumBlocked && futureBlocked
      && recovered.ok && recovered.recoveredFromBackup
      && !quota.ok && quota.error.code === 'quotaExceeded',
    saveVersion: parsed.saveVersion,
    checksumBlockedTampering: checksumBlocked,
    futureVersionBlocked: futureBlocked,
    dualSlotRecovery: recovered.ok
      ? { season: recovered.league.currentSeason, recoveredFromBackup: recovered.recoveredFromBackup }
      : { error: recovered.error },
    quotaError: quota.ok ? null : quota.error,
  };
}

async function main(): Promise<void> {
  const t0 = performance.now();
  const trade = tradeProbes();
  const freeAgency = freeAgencyProbes();
  const negotiation = negotiationCalibration();
  const ironman = ironmanProbe();
  const save = await saveProbes();
  const sections = { trade, freeAgency, negotiation, ironman, save };
  const allPass = Object.values(sections).every((section) => {
    const rec = section as Record<string, unknown>;
    if (rec.pass === false) return false;
    return Object.values(rec).every((v) =>
      typeof v !== 'object' || v === null || !('pass' in (v as object))
      || (v as { pass: boolean }).pass);
  });
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    allPass,
    ...sections,
    seconds: Math.round((performance.now() - t0) / 1000),
  };
  writeFileSync('scripts/phase10-anti-cheat-results.json', JSON.stringify(out, null, 2));
  console.log(`反作弊探針完成：allPass=${allPass}（${out.seconds} 秒）→ scripts/phase10-anti-cheat-results.json`);
  for (const [name, section] of Object.entries(sections)) {
    for (const [k, v] of Object.entries(section as Record<string, unknown>)) {
      if (v && typeof v === 'object' && 'pass' in (v as object)) {
        console.log(`  ${name}.${k}: pass=${(v as { pass: boolean }).pass}`);
      }
    }
  }
}

void main();
