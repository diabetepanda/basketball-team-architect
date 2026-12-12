/**
 * 階段 10b 小修校準：guided 完整流程 30 季連跑（同 phase10 口徑）＋超稅診斷量測。
 * 跑法：node scripts/phase10b-thirty-season-run.ts [季數=30] [輸出前綴=phase10b-thirty-season]
 * 前綴以 phase10b 開頭且季數=30 時才寫 calibration 鍵 phase10bThirtySeason
 * 與 scripts/phase10b-final-report-data.json；實驗前綴（tmp-*）不動校準檔。
 * 口徑：createGuidedDynasty 背景模擬 2026-27（種子 1，玩家隊 LAL）→ 每季
 * guided 12 關全部交給 AI（autoGuidedOffseason）→ 開季快照 → runFullSeason
 * （種子＝季序 2..30、onDay 跑 runDailyTradeDuties、tradeRng=seed*100+7、
 * AI 提案一律拒絕）→ startGuidedOffseason。共 30 個完成賽季（2026-27..2055-56）、
 * 30 次休賽期、開季快照 2027..2056。
 * 量測：逐季均值/85+/90+/超稅/補發/要求交易/核心自由離隊（含逐人原因）/
 * 重建賣核心/選秀提案/休賽期與整季秒數/存檔/違規/薪資佔帽/例外使用/
 * 人口結構（真實 vs 生成、年齡帶）/首輪 1v8/低順位與落選 5 年後翻身。
 * 決定性：全鏈摘要 hash（逐季冠軍＋開季快照＋各隊名單排序）寫入結果，
 * 同口徑再跑一次比對 hash（見 phase10-design.md）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { createRng } from '../src/lib/rng.ts';
import { runFullSeason } from '../src/lib/runSeason.ts';
import { serializeLeague, deserializeLeague, CURRENT_SAVE_VERSION } from '../src/lib/rollover.ts';
import { expectedSalary } from '../src/lib/freeAgency.ts';
import { existsSync } from 'node:fs';
import {
  teamPayroll, taxLineForSeason, checkRosterLimits, salaryCapForSeason, playerCurrentSalary,
} from '../src/lib/salary.ts';
import {
  findContract, teamPlayers, standardCountOf, displayName, contractCurrentSalary,
  teamSalaryTable, playerContractView,
} from '../src/lib/personnelUtil.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { pendingDecisionEvents, resolveDecisionEvent } from '../src/lib/events.ts';
import {
  createGuidedDynasty, startGuidedOffseason, autoGuidedOffseason, guidedOpeningCheck,
} from '../src/lib/guided.ts';
import type { League, Player } from '../src/types.ts';

const r1 = (v: number) => Math.round(v * 10) / 10;
const mean1 = (vs: number[]) => (vs.length ? r1(vs.reduce((a, b) => a + b, 0) / vs.length) : 0);

function openingSnapshot(league: League, seasonYear: number) {
  const rostered = league.players.filter((p) => p.teamId !== null && !p.retired);
  const ovrs = rostered.map((p) => p.overall);
  const payrolls = league.teams.map(
    (t) => teamPayroll(t, teamPlayers(league, t.id), seasonYear).payroll);
  const cap = salaryCapForSeason(seasonYear);
  const sortedPay = [...payrolls].sort((a, b) => a - b);
  const generated = rostered.filter((p) => (p.draftYear ?? 0) >= 2027);
  const real = rostered.filter((p) => (p.draftYear ?? 0) < 2027);
  const ageBand = (lo: number, hi: number) => {
    const g = rostered.filter((p) => p.age >= lo && p.age <= hi);
    return { n: g.length, mean: mean1(g.map((p) => p.overall)), n85: g.filter((p) => p.overall >= 85).length };
  };

  // ---- 階段 10b 超稅診斷量測（不影響模擬，只讀狀態）----
  const taxLine = taxLineForSeason(seasonYear);
  const pctCap = (v: number) => r1((v / cap) * 100);
  const q = (arr: number[], f: number) => arr[Math.min(arr.length - 1, Math.floor(f * arr.length))]!;
  const payrollDistPctCap = {
    min: pctCap(sortedPay[0]!), p25: pctCap(q(sortedPay, 0.25)),
    median: pctCap(sortedPay[15]!), p75: pctCap(q(sortedPay, 0.75)),
    max: pctCap(sortedPay[29]!), mean: pctCap(payrolls.reduce((a, b) => a + b, 0) / 30),
    teamsOverCap: payrolls.filter((v) => v > cap).length,
    teamsBelowFloor: payrolls.filter((v) => v < cap * 0.9).length,
  };
  const phaseNames = ['contender', 'competitive', 'rebuilding'];
  const byPhase: Record<string, unknown> = {};
  for (const ph of phaseNames) {
    const idx = league.teams.map((t, i) => (t.phase === ph ? i : -1)).filter((i) => i >= 0);
    const pays = idx.map((i) => payrolls[i]!).sort((a, b) => a - b);
    byPhase[ph] = {
      teams: idx.length,
      overTaxTeams: pays.filter((v) => v > taxLine).length,
      payrollMedianPctCap: pays.length ? pctCap(pays[Math.floor(pays.length / 2)]!) : null,
      payrollMeanPctCap: pays.length ? pctCap(pays.reduce((a, b) => a + b, 0) / pays.length) : null,
    };
  }
  const bands: Array<[string, number, number]> = [
    ['90+', 90, 99], ['85-89', 85, 89], ['81-84', 81, 84], ['78-80', 78, 80],
    ['75-77', 75, 77], ['72-74', 72, 74], ['<72', 0, 71],
  ];
  let actualSalaryTotal = 0;
  let expectedSalaryTotal = 0;
  const salaryByBand: Record<string, unknown> = {};
  for (const [label, lo, hi] of bands) {
    const g = rostered.filter((p) => p.overall >= lo && p.overall <= hi);
    const actual = g.reduce((a, p) => {
      const c = findContract(league, p.id);
      return a + (playerCurrentSalary(p) ?? (c ? contractCurrentSalary(c) : 0));
    }, 0);
    const expected = g.reduce((a, p) => a + expectedSalary(p, seasonYear), 0);
    actualSalaryTotal += actual;
    expectedSalaryTotal += expected;
    salaryByBand[label] = {
      n: g.length,
      actualPerTeamPctCap: r1((actual / 30 / cap) * 100),
      expectedPerTeamPctCap: r1((expected / 30 / cap) * 100),
      actualVsExpected: expected ? Math.round((actual / expected) * 1000) / 1000 : null,
    };
  }
  const expiry: Record<string, unknown> = {};
  for (const y of [1, 2, 3, 4, 5]) {
    const g = rostered.filter((p) => (findContract(league, p.id)?.yearsRemaining ?? 0) === y
      || (y === 5 && (findContract(league, p.id)?.yearsRemaining ?? 0) >= 5));
    const sal = g.reduce((a, p) => {
      const c = findContract(league, p.id);
      return a + (playerCurrentSalary(p) ?? (c ? contractCurrentSalary(c) : 0));
    }, 0);
    expiry[y === 5 ? '5+' : String(y)] = {
      n: g.length, n85Plus: g.filter((p) => p.overall >= 85).length,
      salarySharePct: actualSalaryTotal ? r1((sal / actualSalaryTotal) * 100) : 0,
    };
  }
  const diagnostics = {
    payrollDistPctCap, byPhase, salaryByBand, expiry,
    actualSalaryPerTeamPctCap: r1((actualSalaryTotal / 30 / cap) * 100),
    expectedSalaryPerTeamPctCap: r1((expectedSalaryTotal / 30 / cap) * 100),
    actualVsExpected: expectedSalaryTotal
      ? Math.round((actualSalaryTotal / expectedSalaryTotal) * 1000) / 1000 : null,
    deadMoneyPerTeamPctCap: r1((league.teams.reduce((a, t) => a
      + (t.deadMoney ?? []).filter((e) => e.seasonsRemaining >= 1)
        .reduce((x, e) => x + Math.max(0, e.amount), 0), 0) / 30 / cap) * 100),
  };
  return {
    diagnostics,
    n: ovrs.length,
    mean: mean1(ovrs),
    n85Plus: ovrs.filter((o) => o >= 85).length,
    n90Plus: ovrs.filter((o) => o >= 90).length,
    overTaxTeams: payrolls.filter((p) => p > taxLineForSeason(seasonYear)).length,
    payrollMedianPctCap: r1((sortedPay[15]! / cap) * 100),
    payrollMeanPctCap: r1(((payrolls.reduce((a, b) => a + b, 0) / 30) / cap) * 100),
    taxLinePctCap: r1((taxLineForSeason(seasonYear) / cap) * 100),
    generated: {
      n: generated.length, mean: mean1(generated.map((p) => p.overall)),
      n85: generated.filter((p) => p.overall >= 85).length,
      n90: generated.filter((p) => p.overall >= 90).length,
    },
    real: {
      n: real.length, mean: mean1(real.map((p) => p.overall)),
      n85: real.filter((p) => p.overall >= 85).length,
      n90: real.filter((p) => p.overall >= 90).length,
    },
    ageBands: { u24: ageBand(0, 24), a25_29: ageBand(25, 29), a30_34: ageBand(30, 34), a35p: ageBand(35, 99) },
    freeAgentPool: league.players.filter((p) => !p.teamId && !p.retired).length,
    totalPlayers: league.players.filter((p) => !p.retired).length,
  };
}

function coreWatchOf(league: League) {
  return league.players
    .filter((p) => p.teamId && p.teamId !== league.userTeamId && !p.retired && p.overall >= 85)
    .filter((p) => findContract(league, p.id)?.yearsRemaining === 1)
    .map((p) => ({
      playerId: p.id, name: displayName(p), teamId: p.teamId!,
      overall: p.overall, age: p.age,
      phase: league.teams.find((t) => t.id === p.teamId)?.phase ?? null,
      morale: league.playerMorale?.[p.id]?.morale ?? null,
    }));
}

function main(): void {
  const seasons = Number(process.argv[2] ?? 30);
  const prefix = process.argv[3] ?? 'phase10b-thirty-season';
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`階段 10b 校準：${seasons} 季 guided 連跑（背景 2026-27 種子 1，玩家隊 LAL）`);
  const tAll = performance.now();
  const tBg = performance.now();
  const { league, backgroundSeason } = createGuidedDynasty({
    players, deadMoney: data.deadMoney, userTeamId: 'LAL', seed: 1,
  });
  const backgroundElapsedSeconds = r1((performance.now() - tBg) / 1000);
  console.log(`背景季 2026-27 完成：冠軍 ${backgroundSeason.champion}`);

  const rows: Array<Record<string, unknown>> = [];
  let pendingCoreWatch = players
    .filter((p) => p.teamId && p.teamId !== 'LAL' && p.overall >= 85)
    .filter((p) => (p as unknown as { contractYearsRemaining?: number }).contractYearsRemaining === 1)
    .map((p) => ({
      playerId: p.id, name: displayName(p), teamId: p.teamId!,
      overall: p.overall, age: p.age, phase: null as string | null, morale: null as number | null,
    }));
  let pendingDemands: number | null = null;
  let pendingSeasonSeconds: number | null = null;
  let pendingFirstRound: Array<Record<string, unknown>> = [];
  let pendingSellCore: Array<Record<string, unknown>> = [];
  let totalViolations = 0;
  // 低順位翻身 cohort：開季 Y 首次量測 draftYear=Y 者，5 年後開季 Y+5 對照。
  const cohortMembers = new Map<number, Array<{ id: string; pick: number | null }>>();
  const overallByOpening = new Map<number, Map<string, number>>();
  const chainHashParts: string[] = [];

  for (let i = 1; i <= seasons; i++) {
    const seasonYear = 2026 + i;
    const champion = i === 1
      ? backgroundSeason.champion
      : (league.seasonHistory ?? []).find((h) => h.season === seasonYear - 1)?.championTeamId ?? null;
    const coreWatch = pendingCoreWatch;
    const logBefore = (league.coreExtensionLog ?? []).length;

    const t0 = performance.now();
    const summaries = autoGuidedOffseason(league);
    const offSeconds = r1((performance.now() - t0) / 1000);

    const opening = openingSnapshot(league, seasonYear);
    const openingSummary = summaries.find((s) => s.step === 'opening');
    const shortfallUsd = Number(openingSummary?.data.shortfallTotal ?? 0);
    const violations: string[] = [];
    for (const team of league.teams) {
      const check = checkRosterLimits(standardCountOf(team), 'regular');
      for (const issue of check.issues) violations.push(`${team.id}：${issue}`);
    }
    const gate = guidedOpeningCheck(league);
    if (!gate.ok) violations.push(...gate.issues);
    totalViolations += violations.length;

    // cohort 登記（本屆新秀 draftYear=seasonYear，含落選進池者）
    if (!cohortMembers.has(seasonYear)) {
      cohortMembers.set(seasonYear, league.players
        .filter((p) => p.draftYear === seasonYear && !p.retired)
        .map((p) => ({ id: p.id, pick: p.draftPick ?? null })));
    }
    overallByOpening.set(seasonYear, new Map(
      league.players.filter((p) => !p.retired).map((p) => [p.id, p.overall])));

    const newLog = (league.coreExtensionLog ?? []).slice(logBefore);
    const coreOutcomes = coreWatch.map((w) => {
      const p = league.players.find((x) => x.id === w.playerId);
      const sold = league.transactions.some((t) => t.type === 'trade'
        && t.season >= seasonYear - 1
        && t.playerIds.includes(w.playerId) && t.teamIds.includes(w.teamId));
      const outcome = !p || p.retired ? 'retired'
        : p.teamId === w.teamId ? 'retained'
        : sold ? 'sold' : 'freeDeparture';
      const letGo = newLog.find((e) => e.playerId === w.playerId && e.action === 'letGo');
      return {
        ...w, outcome, nowTeamId: p?.teamId ?? null,
        reason: outcome === 'freeDeparture'
          ? (letGo?.detail ?? '未記錄原因（續約失敗或市場流失）') : null,
      };
    });
    const coreLetGo = coreOutcomes.filter((o) => o.outcome === 'freeDeparture').length;
    const serialized = serializeLeague(league);
    const saveMB = Math.round((serialized.length / 1024 / 1024) * 100) / 100;
    let saveComponents: Record<string, number> | null = null;
    if (i === 20 || i === seasons) {
      const parsed = JSON.parse(serialized) as Record<string, unknown>;
      saveComponents = {};
      for (const [k, v] of Object.entries(parsed)) {
        saveComponents[k] = Math.round((JSON.stringify(v)?.length ?? 0) / 1024);
      }
      saveComponents = Object.fromEntries(
        Object.entries(saveComponents).sort((a, b) => b[1] - a[1]));
    }
    const exceptionsUsed = {
      capSpace: league.teams.filter((t) => t.exceptionsUsed?.capSpace).length,
      fullMLE: league.teams.filter((t) => t.exceptionsUsed?.fullMLE).length,
      taxpayerMLE: league.teams.filter((t) => t.exceptionsUsed?.taxpayerMLE).length,
      room: league.teams.filter((t) => t.exceptionsUsed?.room).length,
    };
    const heldFuturePicks = (league.draftPicks ?? league.picks ?? [])
      .filter((p) => p.status === 'held' && p.season > seasonYear).length;
    const userFuturePicks = (league.draftPicks ?? league.picks ?? [])
      .filter((p) => p.status === 'held' && p.season >= seasonYear
        && p.currentTeamId === league.userTeamId).length;

    const row: Record<string, unknown> = {
      season: seasonYear - 1, openingSeason: seasonYear, seed: i, champion,
      opening, overTaxTeams: opening.overTaxTeams,
      shortfallUsd, offseasonSeconds: offSeconds,
      seasonSeconds: pendingSeasonSeconds,
      demandsThisSeason: pendingDemands,
      coreWatchCount: coreWatch.length, coreLetGoCount: coreLetGo,
      coreSoldCount: coreOutcomes.filter((o) => o.outcome === 'sold').length,
      coreRetainedCount: coreOutcomes.filter((o) => o.outcome === 'retained').length,
      coreDetail: coreOutcomes,
      sellCoreThisSeason: pendingSellCore,
      firstRound1v8: pendingFirstRound,
      saveMB, saveComponents, violations, exceptionsUsed, heldFuturePicks, userFuturePicks,
      faSigned: Number(summaries.find((s) => s.step === 'freeAgency')?.data.signed ?? 0),
      qoReSign: Number(summaries.find((s) => s.step === 'qualifyingOffers')?.data.reSign ?? 0),
      draftTradeOffers: ((summaries.find((s) => s.step === 'draft')?.data.tradeOffers as unknown[]) ?? []).length,
      retired: Number(summaries.find((s) => s.step === 'retirement')?.data.retiredCount ?? 0),
    };
    rows.push(row);
    chainHashParts.push(JSON.stringify({
      season: seasonYear - 1, champion, opening,
      rosters: league.teams.map((t) => [...t.rosterIds].sort()),
      shortfallUsd, demands: pendingDemands,
    }));
    console.log(
      `休賽期→${seasonYear}（${offSeconds} 秒）：均值 ${opening.mean}、85+ ${opening.n85Plus}、90+ ${opening.n90Plus}｜`
      + `超稅 ${opening.overTaxTeams}、補發 $${(shortfallUsd / 1e6).toFixed(1)}M｜`
      + `核心離隊 ${coreLetGo}/${coreWatch.length}、賣核心 ${pendingSellCore.length}、選秀提案 ${row.draftTradeOffers}｜`
      + `存檔 ${saveMB} MB｜違規 ${violations.length}`,
    );
    if (violations.length > 0) for (const v of violations) console.log(`  違規：${v}`);

    // checkpoint（防 VM 重啟遺失進度；不影響模擬）
    writeFileSync(`scripts/${prefix}-checkpoint.json`, JSON.stringify({ rows, chainHashParts }, null, 2));
    pendingCoreWatch = coreWatchOf(league);
    if (i === seasons) break;
    const demandsBefore = (league.tradeDemands ?? []).length;
    const sellLogBefore = (league.coreExtensionLog ?? []).length;
    syncTeamPhases(league);
    const tradeRng = createRng((i + 1) * 100 + 7);
    const firstRound: Array<Record<string, unknown>> = [];
    const standingsSeed = new Map<string, number>();
    const tSeason = performance.now();
    const s = runFullSeason(league, createRng(i + 1), {
      onDay: (date) => {
        runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        for (const ev of pendingDecisionEvents(league)) {
          if (ev.kind === 'aiTradeProposal') resolveDecisionEvent(league, ev.id, 'dismissed', date);
        }
      },
      onRound: (round, series) => {
        if (round !== 'firstRound') return;
        for (const sr of series) {
          const homeSeed = standingsSeed.get(sr.homeTeamId) ?? null;
          const awaySeed = standingsSeed.get(sr.awayTeamId) ?? null;
          firstRound.push({
            homeTeamId: sr.homeTeamId, awayTeamId: sr.awayTeamId,
            homeSeed, awaySeed, winnerTeamId: sr.winnerTeamId,
            homeWins: sr.homeWins, awayWins: sr.awayWins,
            // 1v8 以 bracket 配對定義：首輪高種子主場，homeSeed=1 即 1v8
            // （附加賽勝者例行賽種子可為 7–10，不以 awaySeed=8 判定）。
            is1v8: homeSeed === 1,
            seed1Won: homeSeed === 1 ? sr.winnerTeamId === sr.homeTeamId : null,
          });
        }
      },
    });
    pendingSeasonSeconds = r1((performance.now() - tSeason) / 1000);
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，連跑中止`);
    // standings seed 對照（onRound 當下 standingsSeed 尚未填，季後以摘要補）
    for (const st of s.standings) {
      const seed = (st as unknown as { seed?: number }).seed;
      if (seed) standingsSeed.set(st.teamId, seed);
    }
    for (const fr of firstRound) {
      fr.homeSeed = standingsSeed.get(fr.homeTeamId as string) ?? null;
      fr.awaySeed = standingsSeed.get(fr.awayTeamId as string) ?? null;
      fr.is1v8 = fr.homeSeed === 1;
      fr.seed1Won = fr.homeSeed === 1 ? fr.winnerTeamId === fr.homeTeamId : null;
    }
    pendingFirstRound = firstRound;
    for (const ev of pendingDecisionEvents(league)) {
      resolveDecisionEvent(league, ev.id, 'dismissed', league.season.currentDate);
    }
    pendingDemands = (league.tradeDemands ?? []).length - demandsBefore;
    pendingSellCore = (league.coreExtensionLog ?? []).slice(sellLogBefore)
      .filter((e) => e.action === 'sold')
      .map((e) => ({ playerId: e.playerId, teamId: e.teamId, date: e.date, detail: e.detail }));
    startGuidedOffseason(league);
  }

  // 低順位／落選翻身（5 年後開季 Overall）
  const stealStats = (pickFilter: (pick: number | null) => boolean) => {
    let denom = 0; let ge75 = 0; let ge78 = 0; let ge85 = 0;
    const perCohort: Array<Record<string, unknown>> = [];
    for (const [year, members] of [...cohortMembers.entries()].sort((a, b) => a[0] - b[0])) {
      const later = overallByOpening.get(year + 5);
      if (!later) continue;
      const group = members.filter((m) => pickFilter(m.pick));
      const d = group.length;
      const a = group.filter((m) => (later.get(m.id) ?? 0) >= 75).length;
      const b = group.filter((m) => (later.get(m.id) ?? 0) >= 78).length;
      const c = group.filter((m) => (later.get(m.id) ?? 0) >= 85).length;
      denom += d; ge75 += a; ge78 += b; ge85 += c;
      perCohort.push({ draftYear: year, denom: d, ge75: a, ge78: b, ge85: c });
    }
    const pct = (n: number) => (denom ? r1((n / denom) * 100) : 0);
    return { denom, ge75, ge75Pct: pct(ge75), ge78, ge78Pct: pct(ge78), ge85, ge85Pct: pct(ge85), perCohort };
  };
  const lowPickSteal = stealStats((pick) => pick === null || pick >= 31);
  const undraftedSteal = stealStats((pick) => pick === null);
  const secondRoundSteal = stealStats((pick) => pick !== null && pick >= 31);

  const num = (r: Record<string, unknown>, k: string) => r[k] as number;
  const openings = rows.map((r) => r.opening as ReturnType<typeof openingSnapshot>);
  const all1v8 = rows.flatMap((r) => (r.firstRound1v8 as Array<Record<string, unknown>>)
    .filter((x) => x.is1v8));
  const seed1Wins = all1v8.filter((x) => x.seed1Won).length;
  const chainHash = createHash('sha256').update(chainHashParts.join('\n')).digest('hex');
  const watch = rows.reduce((a, r) => a + num(r, 'coreWatchCount'), 0);
  const letGo = rows.reduce((a, r) => a + num(r, 'coreLetGoCount'), 0);
  const aggregate = {
    meanOvrPerSeason: openings.map((o) => o.mean),
    n85PlusPerSeason: openings.map((o) => o.n85Plus),
    n90PlusPerSeason: openings.map((o) => o.n90Plus),
    overTaxPerSeason: rows.map((r) => num(r, 'overTaxTeams')),
    avgOverTaxTeams: r1(rows.reduce((a, r) => a + num(r, 'overTaxTeams'), 0) / rows.length),
    overTaxFirst10Avg: r1(rows.slice(0, 10).reduce((a, r) => a + num(r, 'overTaxTeams'), 0) / 10),
    overTaxLast10Avg: r1(rows.slice(-10).reduce((a, r) => a + num(r, 'overTaxTeams'), 0) / Math.min(10, rows.length)),
    shortfallTotalUsd: rows.reduce((a, r) => a + num(r, 'shortfallUsd'), 0),
    shortfallMaxUsd: Math.max(...rows.map((r) => num(r, 'shortfallUsd'))),
    demandsPerSeason: rows.map((r) => r.demandsThisSeason),
    totalDemands: rows.reduce((a, r) => a + (typeof r.demandsThisSeason === 'number' ? r.demandsThisSeason : 0), 0),
    coreWatchTotal: watch, coreLetGoTotal: letGo,
    coreFreeDepartureRatePct: watch ? r1((letGo / watch) * 100) : 0,
    coreSoldTotal: rows.reduce((a, r) => a + num(r, 'coreSoldCount'), 0),
    sellCorePerSeason: rows.map((r) => (r.sellCoreThisSeason as unknown[]).length),
    sellCoreTotal: rows.reduce((a, r) => a + (r.sellCoreThisSeason as unknown[]).length, 0),
    draftTradeOffersPerSeason: rows.map((r) => num(r, 'draftTradeOffers')),
    draftTradeOffersTotal: rows.reduce((a, r) => a + num(r, 'draftTradeOffers'), 0),
    offseasonSecondsPerSeason: rows.map((r) => num(r, 'offseasonSeconds')),
    avgOffseasonSeconds: r1(rows.reduce((a, r) => a + num(r, 'offseasonSeconds'), 0) / rows.length),
    maxOffseasonSeconds: Math.max(...rows.map((r) => num(r, 'offseasonSeconds'))),
    seasonSecondsPerSeason: rows.map((r) => r.seasonSeconds),
    saveMBPerSeason: rows.map((r) => ({ season: r.season, saveMB: r.saveMB })),
    saveMBSeason20: rows[19]?.saveMB ?? null,
    saveMBFinal: rows[rows.length - 1]?.saveMB ?? null,
    totalViolations,
    firstRound1v8: {
      series: all1v8.length, seed1Wins,
      seed1WinPct: all1v8.length ? r1((seed1Wins / all1v8.length) * 100) : 0,
      note: '背景季 2026-27 未量測（createGuidedDynasty 內部），量測季數＝連跑季數−1',
    },
    lowPickSteal, undraftedSteal, secondRoundSteal,
    chainHash,
  };
  const targets = [
    { item: '平均 OVR 逐季 76.5–78', actual: `${Math.min(...aggregate.meanOvrPerSeason)}–${Math.max(...aggregate.meanOvrPerSeason)}`, pass: aggregate.meanOvrPerSeason.every((v) => v >= 76.5 && v <= 78) },
    { item: '85+ 逐季 50–75', actual: `${Math.min(...aggregate.n85PlusPerSeason)}–${Math.max(...aggregate.n85PlusPerSeason)}`, pass: aggregate.n85PlusPerSeason.every((v) => v >= 50 && v <= 75) },
    { item: '90+ 逐季 ≥10', actual: `${Math.min(...aggregate.n90PlusPerSeason)}–${Math.max(...aggregate.n90PlusPerSeason)}`, pass: aggregate.n90PlusPerSeason.every((v) => v >= 10) },
    { item: '補發單季 ≤$5M', actual: `最高 $${(aggregate.shortfallMaxUsd / 1e6).toFixed(1)}M、合計 $${(aggregate.shortfallTotalUsd / 1e6).toFixed(1)}M`, pass: aggregate.shortfallMaxUsd <= 5_000_000 },
    { item: '超稅逐季大致 5–12 隊', actual: `${Math.min(...aggregate.overTaxPerSeason)}–${Math.max(...aggregate.overTaxPerSeason)}（均 ${aggregate.avgOverTaxTeams}、前10均 ${aggregate.overTaxFirst10Avg}、後10均 ${aggregate.overTaxLast10Avg}）`, pass: aggregate.overTaxPerSeason.every((v) => v >= 5 && v <= 12) },
    { item: '核心自由離隊 10–20%', actual: `${letGo}/${watch}（${aggregate.coreFreeDepartureRatePct}%）`, pass: aggregate.coreFreeDepartureRatePct >= 10 && aggregate.coreFreeDepartureRatePct <= 20 },
    { item: '重建賣到期核心每季數次', actual: `共 ${aggregate.sellCoreTotal} 次、逐季 ${aggregate.sellCorePerSeason.join('/')}`, pass: aggregate.sellCoreTotal >= seasons },
    { item: '要求交易每季 1–9 次', actual: `逐季 ${aggregate.demandsPerSeason.join('/')}（首季背景未量測）`, pass: aggregate.demandsPerSeason.slice(1).every((v) => typeof v === 'number' && v >= 1 && v <= 9) },
    { item: '選秀提案每季 0–3 且持續出現', actual: `逐季 ${aggregate.draftTradeOffersPerSeason.join('/')}`, pass: aggregate.draftTradeOffersPerSeason.every((v) => v <= 3) && aggregate.draftTradeOffersPerSeason.slice(-10).some((v) => v > 0) },
    { item: '低順位（31+／落選）5 年後 ≥78 比例 5–15%', actual: `${lowPickSteal.ge78}/${lowPickSteal.denom}（${lowPickSteal.ge78Pct}%）；≥75 ${lowPickSteal.ge75Pct}%；落選 ≥75 ${undraftedSteal.ge75}/${undraftedSteal.denom}（${undraftedSteal.ge75Pct}%）`, pass: lowPickSteal.ge78Pct >= 5 && lowPickSteal.ge78Pct <= 15 },
    { item: '首輪 1v8 勝率 85–90%', actual: `${seed1Wins}/${all1v8.length}（${aggregate.firstRound1v8.seed1WinPct}%）`, pass: aggregate.firstRound1v8.seed1WinPct >= 85 && aggregate.firstRound1v8.seed1WinPct <= 90 },
    { item: '每休賽期 ≤10 秒', actual: `均 ${aggregate.avgOffseasonSeconds}、最高 ${aggregate.maxOffseasonSeconds}`, pass: aggregate.maxOffseasonSeconds <= 10 },
    { item: '存檔第 20 季 ≤10MB、第 30 季 ≤15MB', actual: `第20季 ${aggregate.saveMBSeason20} MB、末季 ${aggregate.saveMBFinal} MB`, pass: (aggregate.saveMBSeason20 as number) <= 10 && (aggregate.saveMBFinal as number) <= 15 },
    { item: '名單／薪資違規 0', actual: `${totalViolations} 項`, pass: totalViolations === 0 },
  ];

  const out = {
    generatedAt: new Date().toISOString(),
    methodology: 'guided 連跑同 phase9d 口徑擴至 30 季：背景模擬 2026-27（種子 1）→ '
      + '每季 12 關全部交給 AI → 開季快照 → runFullSeason（種子＝季序 2..30、AI 提案一律拒絕）'
      + '→ startGuidedOffseason；核心觀察＝開季 AI 隊 Overall ≥85 且合約剩 1 年；'
      + '低順位翻身＝draftYear 屆 31 順位後或落選者，5 年後開季 Overall ≥75/≥78 比例（分母＝該屆開季量測到的人數）；'
      + '1v8＝首輪第 1 種子系列賽勝率（背景季未量測）',
    seasons, rows, aggregate, targets,
    totalSeconds: r1((performance.now() - tAll) / 1000),
  };
  writeFileSync(`scripts/${prefix}-results.json`, JSON.stringify(out, null, 2));

  const lines: string[] = [];
  lines.push(`# 階段 10b 校準表（guided ${seasons} 季連跑）`);
  lines.push('');
  lines.push(`- 口徑：${out.methodology}`);
  lines.push(`- 全鏈 hash：\`${chainHash}\``);
  lines.push('');
  lines.push('## 逐季總覽（開季快照＝guided opening 完成後；列標籤＝完成賽季）');
  lines.push('');
  lines.push('| 完成賽季 | 冠軍 | 平均OVR | 85+ | 90+ | 超稅隊 | 薪資中位%帽 | 補發 | 要求交易 | 核心離隊/觀察 | 賣核心 | 選秀提案 | 休賽期秒 | 整季秒 | 存檔MB |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const o = r.opening as ReturnType<typeof openingSnapshot>;
    lines.push(
      `| ${r.season} | ${r.champion} | ${o.mean} | ${o.n85Plus} | ${o.n90Plus} | ${r.overTaxTeams} | ${o.payrollMedianPctCap} | `
      + `$${((r.shortfallUsd as number) / 1e6).toFixed(1)}M | ${r.demandsThisSeason} | `
      + `${r.coreLetGoCount}/${r.coreWatchCount} | ${(r.sellCoreThisSeason as unknown[]).length} | ${r.draftTradeOffers} | `
      + `${r.offseasonSeconds} | ${r.seasonSeconds} | ${r.saveMB} |`,
    );
  }
  lines.push('');
  lines.push('## 人口結構（真實 vs 生成、年齡帶）');
  lines.push('');
  lines.push('| 開季 | 真實 n/均值/85+ | 生成 n/均值/85+/90+ | ≤24 均值 | 25–29 均值/85+ | 30–34 均值/85+ | 35+ n/均值 | 自由池 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const o = r.opening as ReturnType<typeof openingSnapshot>;
    lines.push(`| ${r.openingSeason} | ${o.real.n}/${o.real.mean}/${o.real.n85} | ${o.generated.n}/${o.generated.mean}/${o.generated.n85}/${o.generated.n90} | ${o.ageBands.u24.mean} | ${o.ageBands.a25_29.mean}/${o.ageBands.a25_29.n85} | ${o.ageBands.a30_34.mean}/${o.ageBands.a30_34.n85} | ${o.ageBands.a35p.n}/${o.ageBands.a35p.mean} | ${o.freeAgentPool} |`);
  }
  lines.push('');
  lines.push('## 核心自由離隊逐人（原因）');
  lines.push('');
  const departures = rows.flatMap((r) => (r.coreDetail as Array<Record<string, unknown>>)
    .filter((d) => d.outcome === 'freeDeparture')
    .map((d) => ({ season: r.season, ...d })));
  if (departures.length === 0) lines.push('- 無');
  for (const d of departures) {
    lines.push(`- ${d.season} ${d.name}（${d.teamId}→${d.nowTeamId ?? '自由市場'}，OVR ${d.overall}、${d.age} 歲、定位 ${d.phase}）：${d.reason}`);
  }
  lines.push('');
  lines.push('## 重建賣到期核心逐筆');
  lines.push('');
  const sells = rows.flatMap((r) => (r.sellCoreThisSeason as Array<Record<string, unknown>>)
    .map((d) => ({ season: r.season, ...d })));
  if (sells.length === 0) lines.push('- 無');
  for (const d of sells) lines.push(`- ${d.season} ${d.date} ${d.teamId}：${d.detail}`);
  lines.push('');
  lines.push('## 低順位／落選翻身（5 年後開季）');
  lines.push('');
  lines.push(`- 31 順位後＋落選：分母 ${lowPickSteal.denom}，≥75 ${lowPickSteal.ge75}（${lowPickSteal.ge75Pct}%）、≥78 ${lowPickSteal.ge78}（${lowPickSteal.ge78Pct}%）、≥85 ${lowPickSteal.ge85}（${lowPickSteal.ge85Pct}%）`);
  lines.push(`- 次輪（31–60）：分母 ${secondRoundSteal.denom}，≥75 ${secondRoundSteal.ge75Pct}%、≥78 ${secondRoundSteal.ge78Pct}%`);
  lines.push(`- 落選：分母 ${undraftedSteal.denom}，≥75 ${undraftedSteal.ge75}（${undraftedSteal.ge75Pct}%）、≥78 ${undraftedSteal.ge78Pct}%、≥85 ${undraftedSteal.ge85Pct}%`);
  lines.push('');
  lines.push('## 首輪 1v8');
  lines.push('');
  lines.push(`- 第 1 種子系列賽勝率 ${seed1Wins}/${all1v8.length}（${aggregate.firstRound1v8.seed1WinPct}%；背景季未量測）`);
  lines.push('');
  lines.push('## 目標／實際／達標');
  lines.push('');
  lines.push('| 目標 | 實際 | 達標 |');
  lines.push('|---|---|---|');
  for (const t of targets) lines.push(`| ${t.item} | ${t.actual} | ${t.pass ? '是' : '否'} |`);
  lines.push('');
  writeFileSync(`scripts/${prefix}-tables.md`, lines.join('\n'));


  function writeFinalReportData(): void {
    // 30 季後各頁載入時間（邏輯層等效量測：資料準備函式，不含 DOM 渲染；
    // 每項重複 30 次取中位數，單位毫秒）。
    const bench = (fn: () => unknown): number => {
      const times: number[] = [];
      for (let k = 0; k < 30; k++) {
        const t = performance.now();
        fn();
        times.push(performance.now() - t);
      }
      times.sort((a, b) => a - b);
      return Math.round(times[15]! * 100) / 100;
    };
    const topPlayer = [...league.players].filter((p) => p.teamId && !p.retired)
      .sort((a, b) => b.overall - a.overall)[0]!;
    const serializedFinal = serializeLeague(league);
    const pageLoadMs = {
      method: '邏輯層等效量測（資料準備，不含 DOM 渲染）：30 季連跑結束、開季 '
        + `${2026 + seasons} 狀態下每項重複 30 次取中位數`,
      rosterPage: bench(() => teamSalaryTable(league, league.userTeamId)),
      playerDetailPage: bench(() => {
        const view = playerContractView(league, topPlayer.id);
        const seasonsHist = (league.seasonHistory ?? [])
          .flatMap((h) => h.playerSeasons.filter((ps) => ps.playerId === topPlayer.id));
        return { view, seasonsHist };
      }),
      historyPage: bench(() => (league.seasonHistory ?? []).map((h) => ({
        season: h.season, champion: h.championTeamId, awards: h.awards,
        teamRecords: h.teamRecords,
      }))),
      eventsPage: bench(() => ({
        decision: [...(league.decisionEvents ?? [])].reverse(),
        info: [...(league.infoEvents ?? [])].reverse(),
      })),
      saveSerialize: bench(() => serializeLeague(league)),
      saveDeserialize: bench(() => deserializeLeague(serializedFinal)),
    };
    let negotiation: unknown = null;
    if (existsSync('scripts/phase10-anti-cheat-results.json')) {
      const ac = JSON.parse(readFileSync('scripts/phase10-anti-cheat-results.json', 'utf8'));
      negotiation = {
        source: 'scripts/phase10-anti-cheat-results.json negotiation（階段 10 探針，係數未變）',
        method: ac.negotiation?.method ?? null,
        coefficients: ac.negotiation?.coefficients ?? null,
        rows: ac.negotiation?.rows ?? [],
      };
    }
    let saveEvidence: unknown = null;
    if (existsSync('scripts/phase10b-save-evidence.json')) {
      saveEvidence = JSON.parse(readFileSync('scripts/phase10b-save-evidence.json', 'utf8'));
    }
    const report = {
      generatedAt: out.generatedAt,
      note: '階段 10b 最終報告數據；versionCommit 由協調員於 commit 後填入。',
      versionCommit: null as string | null,
      baseCommit: '870d510',
      saveVersion: CURRENT_SAVE_VERSION,
      chainHash,
      seasons,
      perSeason: rows.map((r) => {
        const o = r.opening as ReturnType<typeof openingSnapshot>;
        return {
          completedSeason: r.season, openingSeason: r.openingSeason,
          champion: r.champion, meanOvr: o.mean, n85Plus: o.n85Plus,
          n90Plus: o.n90Plus, overTaxTeams: r.overTaxTeams,
          payrollMedianPctCap: o.payrollMedianPctCap,
          shortfallUsd: r.shortfallUsd, tradeDemands: r.demandsThisSeason,
          coreWatch: r.coreWatchCount, coreLetGo: r.coreLetGoCount,
          sellCore: (r.sellCoreThisSeason as unknown[]).length,
          draftTradeOffers: r.draftTradeOffers,
          offseasonSeconds: r.offseasonSeconds, seasonSeconds: r.seasonSeconds,
          saveMB: r.saveMB, violations: (r.violations as string[]).length,
        };
      }),
      aggregate, targets,
      seasonTiming: {
        backgroundSeason2026ElapsedSeconds: backgroundElapsedSeconds,
        backgroundNote: 'createGuidedDynasty 全程（含建聯盟＋背景模擬 2026-27＋啟動休賽期），非純例行賽',
        firstMeasuredSeason: rows[1] ? { season: rows[1].season, seconds: rows[1].seasonSeconds } : null,
        lastMeasuredSeason: rows.length
          ? { season: rows[rows.length - 1]!.season, seconds: rows[rows.length - 1]!.seasonSeconds } : null,
        seasonSecondsPerSeason: aggregate.seasonSecondsPerSeason,
        offseasonSecondsPerSeason: aggregate.offseasonSecondsPerSeason,
      },
      pageLoadMsAfter30Seasons: pageLoadMs,
      negotiationDiscountTable: negotiation,
      saveTests: saveEvidence,
    };
    writeFileSync('scripts/phase10b-final-report-data.json', JSON.stringify(report, null, 2));
  }

  const calPath = 'scripts/calibration-results.json';
  const cal = JSON.parse(readFileSync(calPath, 'utf8')) as Record<string, unknown>;
  if (prefix.startsWith('phase10b') && seasons === 30) cal.phase10bThirtySeason = {
    generatedAt: out.generatedAt, methodology: out.methodology, seasons,
    aggregate, targets,
    rows: rows.map((r) => ({
      season: r.season, champion: r.champion, opening: r.opening,
      overTaxTeams: r.overTaxTeams, shortfallUsd: r.shortfallUsd,
      demandsThisSeason: r.demandsThisSeason,
      coreWatchCount: r.coreWatchCount, coreLetGoCount: r.coreLetGoCount,
      coreDetail: r.coreDetail,
      sellCoreCount: (r.sellCoreThisSeason as unknown[]).length,
      draftTradeOffers: r.draftTradeOffers,
      offseasonSeconds: r.offseasonSeconds, seasonSeconds: r.seasonSeconds,
      saveMB: r.saveMB, violations: r.violations,
    })),
  };
  if (prefix.startsWith('phase10b') && seasons === 30) {
    writeFileSync(calPath, JSON.stringify(cal, null, 2));
    writeFinalReportData();
  }
  console.log(`完成：${seasons} 季，總違規 ${totalViolations}，hash ${chainHash.slice(0, 16)}…`);
  for (const t of targets) console.log(`  ${t.pass ? '達標' : '未達'}｜${t.item}｜${t.actual}`);
}

main();
