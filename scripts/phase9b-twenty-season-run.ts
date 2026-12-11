/**
 * 階段 9 修正回合校準：20 季連跑（核心保留／定位穩定／定位薪資差別／事件即時化）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase9b-twenty-season-run.ts [季數] [輸出前綴]
 * 例：node scripts/phase9b-twenty-season-run.ts 20 phase9b-twenty-season
 * → scripts/phase9b-twenty-season-results.json ＋ scripts/phase9b-twenty-season-tables.md
 *
 * 口徑（與 phase8-season-run.ts 相同單鏈）：同一個聯盟連跑 N 季，
 * 每季種子 1–N；runFullSeason（onDay 跑 runDailyTradeDuties，
 * tradeRng = seed*100+7）→ runDraftPhase（seed*1000+77）
 * → runOffseasonAuto（seed*1000+11，generateCount 0）
 * → syncTeamPhases → 休賽期 AI 交易 3 輪 → trim → 開季檢查。
 * 玩家行為假設：AI 提案一律拒絕（決策事件標 dismissed，不改變名單，
 * 只量測提案頻率）；其他決策事件季末一律標 dismissed（佇列不無限累積）。
 *
 * 量測（階段 9）：每季各定位隊數、定位切換次數（與上季開季定位相比）、
 * AI 之間交易數、AI 向玩家提案數、各定位平均年齡／薪資／進稅隊數、
 * 核心被放走次數（定義：開季時 AI 隊 Overall ≥85 且合約剩 1 年者，
 * 休賽期後不在原隊、未被提前續約、且未退休）、名單結構違規次數
 * （缺 PG 或 C 覆蓋的隊數，開季與休賽期後各量一次）、核心提前續約
 * 嘗試／成功數、事件量；另複核階段 7–8 穩定指標（平均 OVR、85+、90+、
 * 超稅隊數、最低薪資線補發、要求交易數、存檔大小）對照 phase8b。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, canAdvanceToNextSeason, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import { teamPayroll, salaryCapForSeason, taxLineForSeason, minSalaryLineForSeason, checkRosterLimits } from '../src/lib/salary.ts';
import { findContract, teamPlayers, standardCountOf } from '../src/lib/personnelUtil.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { addDays } from '../src/lib/season.ts';
import { phaseCounts, rosterStructureViolations } from '../src/lib/aiBehavior.ts';
import { pendingDecisionEvents, resolveDecisionEvent } from '../src/lib/events.ts';
import type { League, Player, TeamPhase } from '../src/types.ts';

function mean1(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

interface PhaseStats {
  teams: number;
  avgAge: number;
  avgPayrollM: number;
  avgPayrollPctCap: number;
  overTaxTeams: number;
}

function phaseStats(league: League, seasonYear: number): Record<TeamPhase, PhaseStats> {
  const taxLine = taxLineForSeason(seasonYear);
  const out = {} as Record<TeamPhase, PhaseStats>;
  for (const phase of ['contender', 'competitive', 'rebuilding'] as TeamPhase[]) {
    const teams = league.teams.filter((t) => t.phase === phase);
    const ages = teams.flatMap((t) => teamPlayers(league, t.id).map((p) => p.age));
    const payrolls = teams.map((t) => teamPayroll(t, teamPlayers(league, t.id), seasonYear).payroll);
    const avgPayroll = payrolls.length
      ? payrolls.reduce((a, b) => a + b, 0) / payrolls.length : 0;
    out[phase] = {
      teams: teams.length,
      avgAge: mean1(ages),
      avgPayrollM: Math.round((avgPayroll / 1e6) * 10) / 10,
      avgPayrollPctCap: Math.round((avgPayroll / salaryCapForSeason(seasonYear)) * 1000) / 10,
      overTaxTeams: payrolls.filter((p) => p > taxLine).length,
    };
  }
  return out;
}

function main(): void {
  const seasons = Number(process.argv[2] ?? 20);
  const prefix = process.argv[3] ?? `phase9b-${seasons}-season`;
  const runSeeds = Array.from({ length: seasons }, (_, i) => i + 1);
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名在隊球員（30 隊）；種子：1–${seasons}；單鏈連跑 ${seasons} 季（階段 9 修正回合）`);

  const league = buildLeagueFromRoster(structuredClone(players), { seed: runSeeds[0], deadMoney: data.deadMoney });
  const personalityCounts: Record<string, number> = {};
  for (const t of league.teams) personalityCounts[t.aiPersonality] = (personalityCounts[t.aiPersonality] ?? 0) + 1;
  console.log(`開局定位：${JSON.stringify(phaseCounts(league))}；個性分布：${JSON.stringify(personalityCounts)}`);

  const rows: Array<Record<string, unknown>> = [];
  let totalViolations = 0;
  let prevPhaseByTeam = new Map(league.teams.map((t) => [t.id, t.phase]));

  for (const seed of runSeeds) {
    const t0 = performance.now();
    const seasonYear = league.currentSeason;
    const taxLine = taxLineForSeason(seasonYear);
    const minLine = minSalaryLineForSeason(seasonYear);

    // 開季快照
    syncTeamPhases(league);
    const counts = phaseCounts(league);
    const switches = league.teams.filter((t) => prevPhaseByTeam.get(t.id) !== t.phase).length;
    const switchDetail = league.teams
      .filter((t) => prevPhaseByTeam.get(t.id) !== t.phase)
      .map((t) => `${t.id}:${prevPhaseByTeam.get(t.id)}→${t.phase}`);
    prevPhaseByTeam = new Map(league.teams.map((t) => [t.id, t.phase]));
    const rosteredAtStart = league.players.filter((p) => p.teamId !== null && !p.retired);
    const ovrs = rosteredAtStart.map((p) => p.overall);
    const opening = {
      n: ovrs.length,
      mean: mean1(ovrs),
      n85Plus: ovrs.filter((o) => o >= 85).length,
      n90Plus: ovrs.filter((o) => o >= 90).length,
    };
    const payrolls = league.teams.map((team) => teamPayroll(team, teamPlayers(league, team.id), seasonYear).payroll);
    const overTaxTeams = payrolls.filter((p) => p > taxLine).length;
    const belowFloorTeams = payrolls.filter((p) => p < minLine).length;
    const structureViolationsOpening = rosterStructureViolations(league);
    const openingPhaseStats = phaseStats(league, seasonYear);
    const demandsBefore = (league.tradeDemands ?? []).length;
    const tradesBefore = league.transactions.filter((t) => t.type === 'trade').length;
    const proposalsBefore = (league.aiTradeProposalLog ?? []).length;
    const txnBefore = league.transactions.length;
    const coreExtBefore = (league.coreExtensionLog ?? []).length;
    // 核心放走量測基準：開季 AI 隊 Overall ≥85 且合約剩 1 年者
    const coreWatch = league.players
      .filter((p) => p.teamId && p.teamId !== league.userTeamId && !p.retired && p.overall >= 85)
      .filter((p) => findContract(league, p.id)?.yearsRemaining === 1)
      .map((p) => {
        const team = league.teams.find((t) => t.id === p.teamId)!;
        const rank = teamPlayers(league, team.id).slice()
          .sort((a, b) => b.overall - a.overall).findIndex((x) => x.id === p.id) + 1;
        return { playerId: p.id, teamId: p.teamId!, overall: p.overall, age: p.age, phase: team.phase, rank, morale: Math.round(p.morale ?? 0) };
      });

    // 打完整季（玩家一律拒絕 AI 提案：標 dismissed，不改變名單）
    const tradeRng = createRng(seed * 100 + 7);
    let validationsFailed = 0;
    const s = runFullSeason(league, createRng(seed), {
      onDay: (date) => {
        const d = runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        if (d.trades) validationsFailed += d.trades.validations.filter((v) => !v.ok).length;
        for (const ev of pendingDecisionEvents(league)) {
          if (ev.kind === 'aiTradeProposal') resolveDecisionEvent(league, ev.id, 'dismissed', date);
        }
      },
    });
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，連跑中止`);
    // 季末把其餘待處理決策事件標 dismissed（玩家已處理的假設）
    for (const ev of pendingDecisionEvents(league)) {
      resolveDecisionEvent(league, ev.id, 'dismissed', league.season.currentDate);
    }

    runDraftPhase(league, createRng(seed * 1000 + 77));
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
    syncTeamPhases(league);
    for (const back of [14, 7, 0]) {
      const date = addDays(league.season.currentDate, -back);
      const r = runAiTrades(league, date, tradeRng);
      validationsFailed += r.validations.filter((v) => !v.ok).length;
    }
    trimRostersToRegularLimit(league, { autoUserTeam: true });

    // 違規檢查
    const violations: string[] = [];
    const gate = canAdvanceToNextSeason(league);
    if (!gate.ok) violations.push(...gate.issues);
    for (const team of league.teams) {
      const check = checkRosterLimits(standardCountOf(team), 'regular');
      for (const issue of check.issues) violations.push(`${team.id}：${issue}`);
    }
    totalViolations += violations.length;

    // 階段 9 量測
    const aiTrades = league.transactions.filter((t) => t.type === 'trade').length - tradesBefore;
    const proposals = (league.aiTradeProposalLog ?? []).length - proposalsBefore;
    const coreExt = (league.coreExtensionLog ?? []).slice(coreExtBefore);
    const extendedIds = new Set(
      (league.coreExtensionLog ?? []).filter((e) => e.ok && e.season === seasonYear).map((e) => e.playerId),
    );
    const seasonLog = (league.coreExtensionLog ?? []).filter((e) => e.season === seasonYear);
    const seasonTxns = league.transactions.slice(txnBefore);
    const coreDetail = coreWatch.map((w) => {
      const p = league.players.find((x) => x.id === w.playerId);
      const logs = seasonLog.filter((e) => e.playerId === w.playerId);
      const soldLog = logs.find((e) => e.action === 'sold');
      const tradeTxn = seasonTxns.find(
        (t) => t.type === 'trade' && t.playerIds.includes(w.playerId)
          && t.teamIds.includes(w.teamId),
      );
      let outcome: string;
      let reason: string;
      let returned = '';
      if (!p || p.retired) {
        outcome = 'retired'; reason = '退休';
      } else if (extendedIds.has(w.playerId) && p.teamId === w.teamId) {
        outcome = 'extended'; reason = '提前續約留隊';
      } else if (soldLog || (tradeTxn && p.teamId !== w.teamId)) {
        outcome = 'sold';
        reason = w.phase === 'rebuilding' ? '重建賣出換資產' : '到期前交易換資產';
        returned = soldLog?.detail ?? tradeTxn?.description ?? '';
      } else if (p.teamId === w.teamId) {
        outcome = 'retained'; reason = '休賽期續約／留隊';
      } else {
        outcome = 'freeDeparture';
        const skip = logs.find((e) => e.action?.startsWith('skipped'));
        const rejected = logs.find((e) => e.action === 'rejected');
        const sellFailed = logs.find((e) => e.action === 'sellFailed');
        reason = skip?.detail
          ?? (sellFailed ? `重建賣出未成交後自由離隊（${sellFailed.detail}）` : null)
          ?? (rejected ? `續約被拒後自由離隊（${rejected.detail}）` : null)
          ?? (w.phase === 'rebuilding'
            ? '重建隊未續約且未賣出，自由離隊'
            : '未提前續約、休賽期未留人，自由離隊');
        returned = '無（白白離開）';
      }
      return { ...w, outcome, reason, returned, nowTeamId: p?.teamId ?? null, logs: logs.map((e) => `${e.action ?? (e.ok ? 'extended' : 'rejected')}:${e.detail ?? ''}`) };
    });
    const coreLetGo = coreDetail.filter((d) => d.outcome === 'freeDeparture');
    const coreSold = coreDetail.filter((d) => d.outcome === 'sold');
    const coreRetained = coreDetail.filter(
      (d) => d.outcome === 'extended' || d.outcome === 'retained',
    );
    const structureViolationsAfter = rosterStructureViolations(league);
    const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    const shortfallTotal = off.shortfall.distributed.reduce((a, d) => a + d.total, 0);

    const row = {
      season: s.season, seed, champion: s.champion, seconds,
      opening, overTaxTeams, belowFloorTeams, shortfallUsd: shortfallTotal,
      population: league.players.filter((p) => !p.retired).length, saveMB,
      phaseCounts: counts,
      phaseSwitches: switches,
      phaseSwitchDetail: switchDetail,
      phaseStats: openingPhaseStats,
      aiTrades,
      aiProposalsToPlayer: proposals,
      salaryCapM: Math.round((salaryCapForSeason(seasonYear) / 1e6) * 10) / 10,
      taxLineM: Math.round((taxLine / 1e6) * 10) / 10,
      coreWatchCount: coreWatch.length,
      coreLetGoCount: coreLetGo.length,
      coreSoldCount: coreSold.length,
      coreRetainedCount: coreRetained.length,
      coreDetail,
      coreLetGo: coreLetGo.map((w) => `${w.playerId}(${w.teamId},${w.overall},${w.age}歲,${w.phase},隊內第${w.rank})`),
      coreExtensionAttempted: coreExt.filter(
        (e) => e.action === 'extended' || e.action === 'rejected' || e.action == null,
      ).length,
      coreExtensionSigned: coreExt.filter((e) => e.ok && e.action !== 'sold').length,
      structureViolationsOpening: structureViolationsOpening.length,
      structureViolationsAfterOffseason: structureViolationsAfter.length,
      structureViolationDetail: structureViolationsAfter.map((v) => `${v.teamId}:${v.missing.join('/')}`),
      demandsThisSeason: (league.tradeDemands ?? []).length - demandsBefore,
      infoEvents: (league.infoEvents ?? []).length,
      decisionEventsTotal: (league.decisionEvents ?? []).length,
      validationsFailed,
      violations,
    };
    rows.push(row);
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：冠軍 ${s.champion}｜均值 ${opening.mean}、85+ ${opening.n85Plus}、90+ ${opening.n90Plus}｜` +
      `定位 爭冠${counts.contender}/競爭${counts.competitive}/重建${counts.rebuilding}（切換 ${switches}）｜` +
      `AI交易 ${aiTrades}、提案 ${proposals}｜核心自由離隊 ${coreLetGo.length}/${coreWatch.length}、賣出 ${coreSold.length}、留隊 ${coreRetained.length}（提前續約 ${row.coreExtensionSigned}/${row.coreExtensionAttempted}）｜` +
      `結構違規 開季${structureViolationsOpening.length}/休賽期後${structureViolationsAfter.length}｜` +
      `超稅 ${overTaxTeams} 隊、補發 $${(shortfallTotal / 1e6).toFixed(1)}M、要求交易 ${row.demandsThisSeason}｜` +
      `事件 資訊${row.infoEvents}/決策${row.decisionEventsTotal}｜違規 ${validationsFailed} 項／${violations.length} 項｜存檔 ${saveMB} MB`,
    );
    if (violations.length > 0) for (const v of violations) console.log(`  違規：${v}`);
  }

  const finalRostered = league.players.filter((p) => p.teamId !== null && !p.retired);
  const finalOvrs = finalRostered.map((p) => p.overall);
  const finalSaveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
  const num = (r: Record<string, unknown>, k: string) => r[k] as number;
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    methodology: '單鏈連跑（同 phase8 口徑）：同一聯盟連跑 N 季、種子 1–N；玩家一律拒絕 AI 提案、其餘決策事件季末標 dismissed',
    seasons,
    seeds: runSeeds,
    openingPhaseCounts: rows[0]?.phaseCounts,
    personalityCounts,
    openingMean2026: (rows[0]?.opening as { mean: number })?.mean ?? 0,
    finalDistribution: {
      season: league.currentSeason, n: finalOvrs.length, mean: mean1(finalOvrs),
      n85Plus: finalOvrs.filter((o) => o >= 85).length,
      n90Plus: finalOvrs.filter((o) => o >= 90).length,
    },
    finalSaveMB,
    rows,
    aggregate: {
      meanOvrPerSeason: rows.map((r) => (r.opening as { mean: number }).mean),
      n85PlusPerSeason: rows.map((r) => (r.opening as { n85Plus: number }).n85Plus),
      n90PlusPerSeason: rows.map((r) => (r.opening as { n90Plus: number }).n90Plus),
      overTaxPerSeason: rows.map((r) => num(r, 'overTaxTeams')),
      avgOverTaxTeams: Math.round((rows.reduce((a, r) => a + num(r, 'overTaxTeams'), 0) / rows.length) * 10) / 10,
      shortfallTotalUsd: rows.reduce((a, r) => a + num(r, 'shortfallUsd'), 0),
      saveMBPerSeason: rows.map((r) => ({ season: r.season, saveMB: r.saveMB })),
      phaseCountsPerSeason: rows.map((r) => ({ season: r.season, ...(r.phaseCounts as object), switches: r.phaseSwitches })),
      totalPhaseSwitches: rows.reduce((a, r) => a + num(r, 'phaseSwitches'), 0),
      aiTradesPerSeason: rows.map((r) => num(r, 'aiTrades')),
      totalAiTrades: rows.reduce((a, r) => a + num(r, 'aiTrades'), 0),
      aiProposalsPerSeason: rows.map((r) => num(r, 'aiProposalsToPlayer')),
      totalAiProposals: rows.reduce((a, r) => a + num(r, 'aiProposalsToPlayer'), 0),
      coreLetGoPerSeason: rows.map((r) => ({ season: r.season, letGo: r.coreLetGoCount, watch: r.coreWatchCount })),
      totalCoreLetGo: rows.reduce((a, r) => a + num(r, 'coreLetGoCount'), 0),
      totalCoreSold: rows.reduce((a, r) => a + num(r, 'coreSoldCount'), 0),
      totalCoreRetained: rows.reduce((a, r) => a + num(r, 'coreRetainedCount'), 0),
      coreFreeDepartureRate: (() => {
        const watch = rows.reduce((a, r) => a + num(r, 'coreWatchCount'), 0);
        return watch ? Math.round((rows.reduce((a, r) => a + num(r, 'coreLetGoCount'), 0) / watch) * 1000) / 10 : 0;
      })(),
      phasePayrollPctCapLongRun: Object.fromEntries(
        (['contender', 'competitive', 'rebuilding'] as TeamPhase[]).map((phase) => {
          let weighted = 0; let teams = 0;
          for (const r of rows) {
            const st = (r.phaseStats as Record<TeamPhase, PhaseStats>)[phase];
            weighted += st.avgPayrollPctCap * st.teams; teams += st.teams;
          }
          return [phase, teams ? Math.round((weighted / teams) * 10) / 10 : 0];
        }),
      ),
      switchesPerSeason: rows.map((r) => num(r, 'phaseSwitches')),
      totalCoreWatch: rows.reduce((a, r) => a + num(r, 'coreWatchCount'), 0),
      coreExtensionPerSeason: rows.map((r) => ({ season: r.season, attempted: r.coreExtensionAttempted, signed: r.coreExtensionSigned })),
      totalCoreExtensionSigned: rows.reduce((a, r) => a + num(r, 'coreExtensionSigned'), 0),
      structureViolationsPerSeason: rows.map((r) => ({
        season: r.season, opening: r.structureViolationsOpening, afterOffseason: r.structureViolationsAfterOffseason,
      })),
      totalStructureViolations: rows.reduce(
        (a, r) => a + num(r, 'structureViolationsOpening') + num(r, 'structureViolationsAfterOffseason'), 0),
      demandsPerSeason: rows.map((r) => num(r, 'demandsThisSeason')),
      totalDemands: rows.reduce((a, r) => a + num(r, 'demandsThisSeason'), 0),
      totalViolations,
    },
    targets: {
      meanOvrMin: Math.min(...rows.map((r) => (r.opening as { mean: number }).mean)),
      meanOvrMax: Math.max(...rows.map((r) => (r.opening as { mean: number }).mean)),
      n85PlusMin: Math.min(...rows.map((r) => (r.opening as { n85Plus: number }).n85Plus)),
      n85PlusMax: Math.max(...rows.map((r) => (r.opening as { n85Plus: number }).n85Plus)),
      n90PlusMin: Math.min(...rows.map((r) => (r.opening as { n90Plus: number }).n90Plus)),
      overTaxAvg: Math.round((rows.reduce((a, r) => a + num(r, 'overTaxTeams'), 0) / rows.length) * 10) / 10,
      shortfallTotalUsd: rows.reduce((a, r) => a + num(r, 'shortfallUsd'), 0),
      structureViolationsTotal: rows.reduce(
        (a, r) => a + num(r, 'structureViolationsOpening') + num(r, 'structureViolationsAfterOffseason'), 0),
      finalSaveMB,
    },
  };
  writeFileSync(`scripts/${prefix}-results.json`, JSON.stringify(out, null, 2));

  // 校準表（Markdown）
  const lines: string[] = [];
  lines.push(`# 階段 9 修正回合校準表（${seasons} 季單鏈連跑，種子 1–${seasons}）`);
  lines.push('');
  lines.push(`- 口徑：${out.methodology}`);
  lines.push(`- 開局定位：${JSON.stringify(out.openingPhaseCounts)}；個性分布：${JSON.stringify(personalityCounts)}`);
  lines.push('- 核心觀察定義：開季時 AI 隊 Overall ≥85 且合約剩 1 年者；結果分留隊（提前續約／休賽期續約）、賣出換資產、自由離隊（白白離開）、退休。自由離隊比例目標約 25% 以下。');
  lines.push('- 名單結構違規：缺 PG 或 C 覆蓋（主／副位置皆算）的隊數，開季與休賽期後各量一次。');
  lines.push('');
  lines.push('## 逐季總覽');
  lines.push('');
  lines.push('| 季 | 冠軍 | 平均OVR | 85+ | 90+ | 爭冠/競爭/重建 | 切換 | AI交易 | AI提案 | 核心 自由離隊/賣出/留隊/觀察 | 提前續約 | 結構違規(開季/休賽期後) | 超稅隊 | 補發 | 要求交易 | 存檔MB |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const o = r.opening as { mean: number; n85Plus: number; n90Plus: number };
    const pc = r.phaseCounts as Record<TeamPhase, number>;
    lines.push(
      `| ${r.season} | ${r.champion} | ${o.mean} | ${o.n85Plus} | ${o.n90Plus} | ${pc.contender}/${pc.competitive}/${pc.rebuilding} | ${r.phaseSwitches} | ${r.aiTrades} | ${r.aiProposalsToPlayer} | ${r.coreLetGoCount}/${r.coreSoldCount}/${r.coreRetainedCount}/${r.coreWatchCount} | ${r.coreExtensionSigned}/${r.coreExtensionAttempted} | ${r.structureViolationsOpening}/${r.structureViolationsAfterOffseason} | ${r.overTaxTeams} | $${((r.shortfallUsd as number) / 1e6).toFixed(1)}M | ${r.demandsThisSeason} | ${r.saveMB} |`,
    );
  }
  lines.push('');
  lines.push('## 薪資帽／稅線與各定位平均薪資（開季快照）');
  lines.push('');
  lines.push('| 季 | 薪資帽M | 稅線M | 爭冠 年齡/薪資M/佔帽%/進稅 | 競爭 年齡/薪資M/佔帽%/進稅 | 重建 年齡/薪資M/佔帽%/進稅 |');
  lines.push('|---|---|---|---|---|---|');
  for (const r of rows) {
    const ps = r.phaseStats as Record<TeamPhase, PhaseStats>;
    const fmt = (x: PhaseStats) => `${x.avgAge}歲/$${x.avgPayrollM}M/${x.avgPayrollPctCap}%/${x.overTaxTeams}隊`;
    lines.push(`| ${r.season} | $${r.salaryCapM}M | $${r.taxLineM}M | ${fmt(ps.contender)} | ${fmt(ps.competitive)} | ${fmt(ps.rebuilding)} |`);
  }
  lines.push('');
  lines.push('## 核心觀察明細（每一位）');
  lines.push('');
  lines.push('| 季 | 球員 | 原隊 | 定位 | OVR/年齡/隊內排名 | 結果 | 原因 | 換回什麼／去向 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const detail = r.coreDetail as Array<Record<string, unknown>>;
    for (const d of detail) {
      lines.push(`| ${r.season} | ${d.playerId} | ${d.teamId} | ${d.phase} | ${d.overall}/${d.age}歲/第${d.rank} | ${d.outcome} | ${d.reason} | ${d.returned || d.nowTeamId || ''} |`);
    }
  }
  lines.push('');
  lines.push('## 合計與目標');
  lines.push('');
  lines.push(`- 平均 OVR 範圍 ${out.targets.meanOvrMin}–${out.targets.meanOvrMax}；85+ ${out.targets.n85PlusMin}–${out.targets.n85PlusMax}；90+ 最低 ${out.targets.n90PlusMin}`);
  lines.push(`- 超稅平均 ${out.targets.overTaxAvg} 隊；最低薪資線補發總額 $${(out.targets.shortfallTotalUsd / 1e6).toFixed(1)}M`);
  lines.push(`- 定位切換共 ${out.aggregate.totalPhaseSwitches} 次；AI 交易共 ${out.aggregate.totalAiTrades} 筆；AI 提案共 ${out.aggregate.totalAiProposals} 次`);
  lines.push(`- 核心自由離隊共 ${out.aggregate.totalCoreLetGo}/${out.aggregate.totalCoreWatch} 人次（${out.aggregate.coreFreeDepartureRate}%）；賣出換資產 ${out.aggregate.totalCoreSold} 人次；留隊 ${out.aggregate.totalCoreRetained} 人次；核心提前續約成功共 ${out.aggregate.totalCoreExtensionSigned} 人次`);
  lines.push(`- 各定位平均薪資佔帽長期平均：爭冠 ${out.aggregate.phasePayrollPctCapLongRun.contender}%／競爭 ${out.aggregate.phasePayrollPctCapLongRun.competitive}%／重建 ${out.aggregate.phasePayrollPctCapLongRun.rebuilding}%`);
  lines.push(`- 名單結構違規共 ${out.targets.structureViolationsTotal} 隊次；要求交易共 ${out.aggregate.totalDemands} 人次`);
  lines.push(`- ${seasons} 季後存檔 ${finalSaveMB} MB；總違規 ${totalViolations} 項`);
  lines.push('');
  writeFileSync(`scripts/${prefix}-tables.md`, lines.join('\n'));
  if (seasons >= 20) {
    // 校準鍵 phase9bTwentySeason：只加鍵、保留既有鍵順序（indent 2）。
    const calPath = 'scripts/calibration-results.json';
    const cal = JSON.parse(readFileSync(calPath, 'utf8')) as Record<string, unknown>;
    cal.phase9bTwentySeason = {
      generatedAt: out.generatedAt,
      methodology: out.methodology,
      seasons,
      seeds: runSeeds,
      aggregate: out.aggregate,
      targets: out.targets,
      finalDistribution: out.finalDistribution,
      finalSaveMB,
      rows: rows.map((r) => ({
        season: r.season, opening: r.opening, overTaxTeams: r.overTaxTeams,
        shortfallUsd: r.shortfallUsd, phaseCounts: r.phaseCounts,
        phaseSwitches: r.phaseSwitches, phaseStats: r.phaseStats,
        salaryCapM: r.salaryCapM, taxLineM: r.taxLineM,
        aiTrades: r.aiTrades, aiProposalsToPlayer: r.aiProposalsToPlayer,
        coreWatchCount: r.coreWatchCount, coreLetGoCount: r.coreLetGoCount,
        coreSoldCount: r.coreSoldCount, coreRetainedCount: r.coreRetainedCount,
        coreDetail: r.coreDetail, demandsThisSeason: r.demandsThisSeason,
        saveMB: r.saveMB,
      })),
    };
    writeFileSync(calPath, JSON.stringify(cal, null, 2));
    console.log('校準鍵 phase9bTwentySeason 已寫入 scripts/calibration-results.json');
  }
  console.log(`\n完成：${rows.length} 季，總違規 ${totalViolations} 項，結果已寫入 scripts/${prefix}-results.json 與 scripts/${prefix}-tables.md`);
  console.log(`目標複核：均值 ${out.targets.meanOvrMin}–${out.targets.meanOvrMax}｜85+ ${out.targets.n85PlusMin}–${out.targets.n85PlusMax}｜90+ 最低 ${out.targets.n90PlusMin}｜超稅均 ${out.targets.overTaxAvg} 隊｜補發 $${(out.targets.shortfallTotalUsd / 1e6).toFixed(1)}M｜結構違規 ${out.targets.structureViolationsTotal}｜存檔 ${finalSaveMB} MB`);
}

main();
