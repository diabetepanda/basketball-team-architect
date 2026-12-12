/**
 * 階段 9B 修正回合校準：guided 完整流程連跑（phase9d）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase9d-season-run.ts [季數] [輸出前綴]
 * 例：node scripts/phase9d-season-run.ts 10 phase9d-ten-season
 * → scripts/phase9d-ten-season-results.json ＋ scripts/phase9d-ten-season-tables.md
 * （20 季另寫 calibration-results.json 的 phase9dTwentySeason；10 季寫 phase9dTenSeason）
 *
 * 口徑：createGuidedDynasty 背景模擬 2026-27（種子 1，玩家隊 LAL）後停在
 * 2027 休賽期第一關；之後每季：guided 12 關全部交給 AI（autoGuidedOffseason）
 * → 開季快照量測 → runFullSeason（種子＝季序，onDay 跑 runDailyTradeDuties、
 * tradeRng = seed*100+7、AI 提案一律拒絕）→ startGuidedOffseason。
 * 連跑 N 個完整賽季（2026-27 起算）含每季 guided 休賽期；與 phase9b 差異：
 * phase9b 從 2026-27 開季快照起算、用 runDraftPhase＋runOffseasonAuto；
 * 本腳本第一季為背景模擬、休賽期改走 guided 12 關（含季前賽、moratorium、
 * 職員挖角、選秀交易提案等），開季快照在 guided opening 完成後量測。
 * 補位自由球員 generateCount＝0（同 phase9b，靠落選者供給）。
 *
 * 量測：逐季開季 mean/85+/90+/超稅隊/補發/要求交易/核心自由離隊比例/存檔；
 * 第一休賽期每關摘要；每休賽期模擬時間；決定性檢查（同種子背景季＋
 * auto 休賽期跑兩次，摘要 hash 比對）；例行賽彈窗例子（完整模擬中實際
 * 觸發的 expiringContract 與 tradeDemand/minutesDemand，附暫停證據；
 * 主鏈未觸發時多種子搜尋並如實記錄）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import { teamPayroll, taxLineForSeason, checkRosterLimits } from '../src/lib/salary.ts';
import { findContract, teamPlayers, standardCountOf, displayName } from '../src/lib/personnelUtil.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import {
  pendingDecisionEvents, pausingDecisionEvents, resolveDecisionEvent,
} from '../src/lib/events.ts';
import {
  createGuidedDynasty, startGuidedOffseason, autoGuidedOffseason,
  guidedOpeningCheck,
} from '../src/lib/guided.ts';
import type { League, Player } from '../src/types.ts';

function mean1(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

interface PopupExample {
  kind: string; date: string; season: number; playerId: string | null;
  playerName: string; teamId: string; title: string; detail: string;
  pausing: boolean; source: string;
}

function openingSnapshot(league: League, seasonYear: number) {
  const rostered = league.players.filter((p) => p.teamId !== null && !p.retired);
  const ovrs = rostered.map((p) => p.overall);
  const payrolls = league.teams.map(
    (t) => teamPayroll(t, teamPlayers(league, t.id), seasonYear).payroll);
  return {
    n: ovrs.length,
    mean: mean1(ovrs),
    n85Plus: ovrs.filter((o) => o >= 85).length,
    n90Plus: ovrs.filter((o) => o >= 90).length,
    overTaxTeams: payrolls.filter((p) => p > taxLineForSeason(seasonYear)).length,
  };
}

function coreWatchOf(league: League) {
  return league.players
    .filter((p) => p.teamId && p.teamId !== league.userTeamId && !p.retired && p.overall >= 85)
    .filter((p) => findContract(league, p.id)?.yearsRemaining === 1)
    .map((p) => ({ playerId: p.id, teamId: p.teamId!, overall: p.overall, age: p.age }));
}

function main(): void {
  const seasons = Number(process.argv[2] ?? 10);
  const prefix = process.argv[3] ?? `phase9d-${seasons}-season`;
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`階段 9B 修正回合校準：${seasons} 季 guided 連跑（背景 2026-27 種子 1，玩家隊 LAL）`);

  const popups: Record<string, PopupExample | null> = {
    expiringContract: null, tradeDemand: null, minutesDemand: null,
  };
  const capturePopups = (league: League, source: string) => {
    const pausingIds = new Set(pausingDecisionEvents(league).map((e) => e.id));
    for (const ev of pendingDecisionEvents(league)) {
      if (!(ev.kind in popups) || popups[ev.kind]) continue;
      const player = ev.playerId
        ? league.players.find((p) => p.id === ev.playerId) : undefined;
      popups[ev.kind] = {
        kind: ev.kind, date: ev.date, season: ev.season,
        playerId: ev.playerId,
        playerName: player ? displayName(player) : (ev.playerId ?? ''),
        teamId: ev.teamId, title: ev.title, detail: ev.detail,
        pausing: pausingIds.has(ev.id), source,
      };
    }
  };

  const tAll = performance.now();
  const { league, backgroundSeason } = createGuidedDynasty({
    players, deadMoney: data.deadMoney, userTeamId: 'LAL', seed: 1,
  });
  console.log(`背景季 2026-27 完成：冠軍 ${backgroundSeason.champion}`);

  const rows: Array<Record<string, unknown>> = [];
  // 核心觀察：開季時 AI 隊 Overall ≥85 且合約剩 1 年（同 phase9b 定義）；
  // 第一季以開局名單資料量測，之後每季在 guided opening 後量測、下一列結算去向。
  let pendingCoreWatch = players
    .filter((p) => p.teamId && p.teamId !== 'LAL' && p.overall >= 85)
    .filter((p) => (p as unknown as { contractYearsRemaining?: number }).contractYearsRemaining === 1)
    .map((p) => ({ playerId: p.id, teamId: p.teamId!, overall: p.overall, age: p.age }));
  let pendingDemands: number | null = null; // 背景季要求交易數未量測（null）
  let firstOffseasonSummaries: unknown = null;
  const offseasonSeconds: number[] = [];
  let totalViolations = 0;

  for (let i = 1; i <= seasons; i++) {
    const seasonYear = 2026 + i; // 本季結束後休賽期進入的賽季（2027 起）
    const champion = i === 1
      ? backgroundSeason.champion
      : (league.seasonHistory ?? []).find((h) => h.season === seasonYear - 1)?.championTeamId ?? null;
    const coreWatch = pendingCoreWatch;

    const t0 = performance.now();
    const summaries = autoGuidedOffseason(league);
    const offSeconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    offseasonSeconds.push(offSeconds);
    if (i === 1) firstOffseasonSummaries = summaries;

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

    const coreOutcomes = coreWatch.map((w) => {
      const p = league.players.find((x) => x.id === w.playerId);
      // 賣出換資產（交易離隊）與自由離隊分開計（同 phase9b 定義）。
      const sold = league.transactions.some((t) => t.type === 'trade'
        && t.season >= seasonYear - 1
        && t.playerIds.includes(w.playerId) && t.teamIds.includes(w.teamId));
      const outcome = !p || p.retired ? 'retired'
        : p.teamId === w.teamId ? 'retained'
        : sold ? 'sold' : 'freeDeparture';
      return { ...w, outcome, nowTeamId: p?.teamId ?? null };
    });
    const coreLetGo = coreOutcomes.filter((o) => o.outcome === 'freeDeparture').length;
    const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;

    const row = {
      season: seasonYear - 1, seed: i, champion,
      opening, overTaxTeams: opening.overTaxTeams,
      shortfallUsd, offseasonSeconds: offSeconds,
      demandsThisSeason: pendingDemands, // 本列完成賽季的要求交易數（背景季未量測=null）
      coreWatchCount: coreWatch.length, coreLetGoCount: coreLetGo,
      coreSoldCount: coreOutcomes.filter((o) => o.outcome === 'sold').length,
      coreRetainedCount: coreOutcomes.filter((o) => o.outcome === 'retained').length,
      coreDetail: coreOutcomes,
      saveMB, violations,
      totalPayrollM: Math.round(league.teams.reduce(
        (s, t) => s + teamPayroll(t, teamPlayers(league, t.id), seasonYear).payroll, 0) / 1e6),
      faSigned: Number(summaries.find((s) => s.step === 'freeAgency')?.data.signed ?? 0),
      qoReSign: Number(summaries.find((s) => s.step === 'qualifyingOffers')?.data.reSign ?? 0),
      qoRenounce: Number(summaries.find((s) => s.step === 'qualifyingOffers')?.data.renounce ?? 0),
      qualifyingOffers: Number(summaries.find((s) => s.step === 'qualifyingOffers')?.data.qualifyingOffer ?? 0),
      releasedToMarket: Number(summaries.find((s) => s.step === 'qualifyingOffers')?.data.released ?? 0),
      negotiationExtensions: Number(summaries.find((s) => s.step === 'freeAgency')?.data.extensionsAccepted ?? 0),
      rfaCount: Number(summaries.find((s) => s.step === 'freeAgency')?.data.rfaCount ?? 0),
      rfaOfferSheets: Number(summaries.find((s) => s.step === 'freeAgency')?.data.rfaOfferSheets ?? 0),
      rfaMatched: Number(summaries.find((s) => s.step === 'freeAgency')?.data.rfaMatched ?? 0),
      userRfaOfferSheets: Number(summaries.find((s) => s.step === 'freeAgency')?.data.userRfaOfferSheets ?? 0),
      draftTradeOffers: ((summaries.find((s) => s.step === 'draft')?.data.tradeOffers as unknown[]) ?? []).length,
      draftSignedRound2: Number(summaries.find((s) => s.step === 'draft')?.data.signedRound2 ?? 0),
      retired: Number(summaries.find((s) => s.step === 'retirement')?.data.retiredCount ?? 0),
      notifications: (league.guidedOffseason?.notifications ?? []).map((n) => n.kind),
    };
    rows.push(row);
    console.log(
      `休賽期→${seasonYear}（${offSeconds} 秒）：開季均值 ${opening.mean}、85+ ${opening.n85Plus}、90+ ${opening.n90Plus}｜`
      + `超稅 ${opening.overTaxTeams} 隊、補發 $${(shortfallUsd / 1e6).toFixed(1)}M｜`
      + `核心自由離隊 ${coreLetGo}/${coreWatch.length}｜存檔 ${saveMB} MB｜違規 ${violations.length}`,
    );
    if (violations.length > 0) for (const v of violations) console.log(`  違規：${v}`);

    // 開季快照量測下一季核心觀察名單
    pendingCoreWatch = coreWatchOf(league);
    if (i === seasons) break;
    // 打下一季（種子 i+1）
    const demandsBefore = (league.tradeDemands ?? []).length;
    syncTeamPhases(league);
    const tradeRng = createRng((i + 1) * 100 + 7);
    const s = runFullSeason(league, createRng(i + 1), {
      onDay: (date) => {
        runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        capturePopups(league, `主鏈 ${seasonYear}-${String(seasonYear + 1).slice(2)} 賽季`);
        for (const ev of pendingDecisionEvents(league)) {
          if (ev.kind === 'aiTradeProposal') resolveDecisionEvent(league, ev.id, 'dismissed', date);
        }
      },
    });
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，連跑中止`);
    capturePopups(league, `主鏈 ${seasonYear} 賽季季末`);
    for (const ev of pendingDecisionEvents(league)) {
      resolveDecisionEvent(league, ev.id, 'dismissed', league.season.currentDate);
    }
    pendingDemands = (league.tradeDemands ?? []).length - demandsBefore;
    startGuidedOffseason(league);
  }

  // 彈窗例子：主鏈未觸發的種類，多種子完整模擬搜尋（如實記錄）。
  const popupSearchSeeds: number[] = [];
  if (!popups.expiringContract || (!popups.tradeDemand && !popups.minutesDemand)) {
    for (let seed = 101; seed <= 130; seed++) {
      if (popups.expiringContract && (popups.tradeDemand || popups.minutesDemand)) break;
      popupSearchSeeds.push(seed);
      const probe = buildLeagueFromRoster(structuredClone(players), {
        seed, deadMoney: data.deadMoney, userTeamId: 'LAL',
      });
      const tradeRng = createRng(seed * 100 + 7);
      runFullSeason(probe, createRng(seed), {
        onDay: (date) => {
          runDailyTradeDuties(probe, date, tradeRng, { enableAiTrades: true });
          capturePopups(probe, `多種子搜尋 seed=${seed} 完整 2026-27`);
          for (const ev of pendingDecisionEvents(probe)) {
            if (ev.kind === 'aiTradeProposal') resolveDecisionEvent(probe, ev.id, 'dismissed', date);
          }
        },
      });
      console.log(`彈窗搜尋 seed=${seed}：expiring=${!!popups.expiringContract} trade=${!!popups.tradeDemand} minutes=${!!popups.minutesDemand}`);
    }
  }

  // 決定性檢查：同種子背景季＋auto 休賽期再跑一次，摘要 hash 比對。
  const hashOf = (summaries: unknown, lg: League) => createHash('sha256')
    .update(JSON.stringify({
      summaries,
      roster: lg.teams.map((t) => [...t.rosterIds].sort()),
      notifications: lg.guidedOffseason?.notifications.map((n) => n.id),
    })).digest('hex');
  const firstHash = hashOf(firstOffseasonSummaries, league); // 主鏈已跑多季，僅供參考
  const det1 = createGuidedDynasty({ players, deadMoney: data.deadMoney, userTeamId: 'LAL', seed: 7 });
  const detSummaries1 = autoGuidedOffseason(det1.league);
  const detHash1 = hashOf(detSummaries1, det1.league);
  const det2 = createGuidedDynasty({ players, deadMoney: data.deadMoney, userTeamId: 'LAL', seed: 7 });
  const detSummaries2 = autoGuidedOffseason(det2.league);
  const detHash2 = hashOf(detSummaries2, det2.league);
  const determinism = {
    seed: 7, hash1: detHash1, hash2: detHash2,
    identical: detHash1 === detHash2,
    note: '同種子 createGuidedDynasty 背景季＋autoGuidedOffseason 兩次，'
      + '每關摘要＋各隊名單＋通知 id 的 SHA-256 比對',
    mainChainFirstOffseasonHashNote: firstHash,
  };
  console.log(`決定性檢查：${determinism.identical ? '一致' : '不一致'}（${detHash1.slice(0, 12)}…）`);

  const num = (r: Record<string, unknown>, k: string) => r[k] as number;
  const finalSaveMB = num(rows[rows.length - 1]!, 'saveMB');
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    methodology: 'guided 連跑：背景模擬 2026-27（種子 1）→ 每季 12 關全部交給 AI → 開季快照 → '
      + 'runFullSeason（種子＝季序、AI 提案一律拒絕）→ startGuidedOffseason；'
      + '與 phase9b 差異：休賽期走 guided 12 關（含季前賽/moratorium/職員挖角），'
      + '開季快照在 guided opening 後量測；補位 generateCount=0',
    seasons,
    seeds: Array.from({ length: seasons }, (_, i) => i + 1),
    rows,
    firstOffseasonSummaries,
    popups,
    popupSearchSeeds,
    determinism,
    aggregate: {
      meanOvrPerSeason: rows.map((r) => (r.opening as { mean: number }).mean),
      n85PlusPerSeason: rows.map((r) => (r.opening as { n85Plus: number }).n85Plus),
      n90PlusPerSeason: rows.map((r) => (r.opening as { n90Plus: number }).n90Plus),
      overTaxPerSeason: rows.map((r) => num(r, 'overTaxTeams')),
      avgOverTaxTeams: Math.round((rows.reduce((a, r) => a + num(r, 'overTaxTeams'), 0) / rows.length) * 10) / 10,
      shortfallTotalUsd: rows.reduce((a, r) => a + num(r, 'shortfallUsd'), 0),
      demandsPerSeason: rows.map((r) => num(r, 'demandsThisSeason')),
      totalDemands: rows.reduce((a, r) => a + (typeof r.demandsThisSeason === 'number' ? r.demandsThisSeason : 0), 0),
      coreLetGoPerSeason: rows.map((r) => ({
        season: r.season, letGo: r.coreLetGoCount, watch: r.coreWatchCount,
      })),
      totalCoreLetGo: rows.reduce((a, r) => a + num(r, 'coreLetGoCount'), 0),
      totalCoreWatch: rows.reduce((a, r) => a + num(r, 'coreWatchCount'), 0),
      coreFreeDepartureRate: (() => {
        const watch = rows.reduce((a, r) => a + num(r, 'coreWatchCount'), 0);
        return watch
          ? Math.round((rows.reduce((a, r) => a + num(r, 'coreLetGoCount'), 0) / watch) * 1000) / 10
          : 0;
      })(),
      firstOffseasonReSign: rows.length ? num(rows[0]!, 'qoReSign') : 0,
      reSignPerSeason: rows.map((r) => num(r, 'qoReSign')),
      rfaOfferSheetsPerSeason: rows.map((r) => num(r, 'rfaOfferSheets')),
      rfaMatchedPerSeason: rows.map((r) => num(r, 'rfaMatched')),
      userRfaOfferSheetsPerSeason: rows.map((r) => num(r, 'userRfaOfferSheets')),
      draftTradeOffersPerSeason: rows.map((r) => num(r, 'draftTradeOffers')),
      shortfallMaxUsd: Math.max(...rows.map((r) => num(r, 'shortfallUsd'))),
      offseasonSecondsPerSeason: offseasonSeconds,
      avgOffseasonSeconds: Math.round(
        (offseasonSeconds.reduce((a, b) => a + b, 0) / offseasonSeconds.length) * 10) / 10,
      saveMBPerSeason: rows.map((r) => ({ season: r.season, saveMB: r.saveMB })),
      totalViolations,
    },
    targets: {
      meanOvrMin: Math.min(...rows.map((r) => (r.opening as { mean: number }).mean)),
      meanOvrMax: Math.max(...rows.map((r) => (r.opening as { mean: number }).mean)),
      n85PlusMin: Math.min(...rows.map((r) => (r.opening as { n85Plus: number }).n85Plus)),
      n85PlusMax: Math.max(...rows.map((r) => (r.opening as { n85Plus: number }).n85Plus)),
      n90PlusMin: Math.min(...rows.map((r) => (r.opening as { n90Plus: number }).n90Plus)),
      n90PlusMax: Math.max(...rows.map((r) => (r.opening as { n90Plus: number }).n90Plus)),
      overTaxAvg: Math.round((rows.reduce((a, r) => a + num(r, 'overTaxTeams'), 0) / rows.length) * 10) / 10,
      shortfallTotalUsd: rows.reduce((a, r) => a + num(r, 'shortfallUsd'), 0),
      finalSaveMB,
    },
    totalSeconds: Math.round((performance.now() - tAll) / 100) / 10,
  };
  writeFileSync(`scripts/${prefix}-results.json`, JSON.stringify(out, null, 2));

  const lines: string[] = [];
  lines.push(`# 階段 9B 修正回合校準表（guided ${seasons} 季連跑）`);
  lines.push('');
  lines.push(`- 口徑：${out.methodology}`);
  lines.push('- 核心觀察定義：休賽期前 AI 隊 Overall ≥85 且合約剩 1 年者；guided 休賽期後不在原隊且未退休＝自由離隊。');
  lines.push('');
  lines.push('## 逐季總覽（開季快照＝guided opening 完成後）');
  lines.push('');
  lines.push('| 完成賽季 | 冠軍 | 平均OVR | 85+ | 90+ | 超稅隊 | 補發 | 要求交易 | 核心自由離隊/觀察 | AI續約 | RFA報價單/配對 | 選秀提案 | 休賽期秒 | 存檔MB |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const o = r.opening as { mean: number; n85Plus: number; n90Plus: number };
    lines.push(
      `| ${r.season} | ${r.champion} | ${o.mean} | ${o.n85Plus} | ${o.n90Plus} | ${r.overTaxTeams} | `
      + `$${((r.shortfallUsd as number) / 1e6).toFixed(1)}M | ${r.demandsThisSeason} | `
      + `${r.coreLetGoCount}/${r.coreWatchCount} | ${r.qoReSign} | ${r.rfaOfferSheets}/${r.rfaMatched} | ${r.draftTradeOffers} | ${r.offseasonSeconds} | ${r.saveMB} |`,
    );
  }
  lines.push('');
  lines.push('## 第一休賽期（2027）每關摘要');
  lines.push('');
  for (const s of firstOffseasonSummaries as Array<{ step: string; lines: string[] }>) {
    lines.push(`- **${s.step}**：${s.lines.join('；')}`);
  }
  lines.push('');
  lines.push('## 例行賽彈窗例子（完整模擬實際觸發）');
  lines.push('');
  for (const [kind, ex] of Object.entries(popups)) {
    lines.push(ex
      ? `- **${kind}**：${ex.date} ${ex.playerName}（${ex.teamId}）「${ex.title}」${ex.detail}；`
        + `暫停證據 pausing=${ex.pausing}；來源：${ex.source}`
      : `- **${kind}**：未觸發（搜尋種子 ${popupSearchSeeds.join(',') || '無'}）`);
  }
  lines.push('');
  // 三方對照：階段 9（phase9b）／9B 第一版（phase9c）／本次（phase9d），同季數檔。
  try {
    const loadAgg = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
    const b = loadAgg(seasons >= 20 ? 'scripts/phase9b-twenty-season-results.json' : 'scripts/phase9-ten-season-results.json');
    const c = loadAgg(`scripts/phase9c-${seasons >= 20 ? 'twenty' : 'ten'}-season-results.json`);
    const aggOf = (x: { aggregate: Record<string, unknown>; targets?: Record<string, unknown> }) => x.aggregate;
    const fmt = (x: { rows: Array<Record<string, unknown>>; aggregate: Record<string, unknown> }) => {
      const means = x.rows.map((r) => (r.opening as { mean: number }).mean);
      const n85 = x.rows.map((r) => (r.opening as { n85Plus: number }).n85Plus);
      const n90 = x.rows.map((r) => (r.opening as { n90Plus: number }).n90Plus);
      const short = x.rows.map((r) => Number(r.shortfallUsd ?? 0));
      const watch = x.rows.reduce((a, r) => a + Number(r.coreWatchCount ?? 0), 0);
      const letGo = x.rows.reduce((a, r) => a + Number(r.coreLetGoCount ?? 0), 0);
      return {
        mean: `${Math.min(...means)}–${Math.max(...means)}（末季 ${means[means.length - 1]}）`,
        n85: `${Math.min(...n85)}–${Math.max(...n85)}`,
        n90: `${Math.min(...n90)}–${Math.max(...n90)}`,
        short: `$${(short.reduce((a, v) => a + v, 0) / 1e6).toFixed(1)}M（單季最高 $${(Math.max(...short) / 1e6).toFixed(1)}M）`,
        core: watch ? `${letGo}/${watch}（${(100 * letGo / watch).toFixed(1)}%）` : '—',
        demands: String(x.aggregate.totalDemands ?? '—'),
        save: `${x.rows[x.rows.length - 1]?.saveMB ?? '—'} MB`,
      };
    };
    const fb = fmt(b); const fc = fmt(c); const fd = fmt(out as never);
    lines.push('## 三方對照（階段 9／9B 第一版／本次修正）');
    lines.push('');
    lines.push('| 指標 | 階段 9（phase9b） | 9B 第一版（phase9c） | 本次（phase9d） |');
    lines.push('|---|---|---|---|');
    lines.push(`| 平均 OVR 範圍 | ${fb.mean} | ${fc.mean} | ${fd.mean} |`);
    lines.push(`| 85+ 範圍 | ${fb.n85} | ${fc.n85} | ${fd.n85} |`);
    lines.push(`| 90+ 範圍 | ${fb.n90} | ${fc.n90} | ${fd.n90} |`);
    lines.push(`| 補最低薪資線合計 | ${fb.short} | ${fc.short} | ${fd.short} |`);
    lines.push(`| 核心自由離隊 | ${fb.core} | ${fc.core} | ${fd.core} |`);
    lines.push(`| 要求交易總計 | ${fb.demands} | ${fc.demands} | ${fd.demands} |`);
    lines.push(`| 末季存檔 | ${fb.save} | ${fc.save} | ${fd.save} |`);
    lines.push('');
    lines.push('- 註：phase9b 第一列為 2026 開季快照、phase9c/9d 第一列為 2027 開季快照，口徑差一年；逐季對照見各 results 檔。');
    lines.push('');
  } catch (err) {
    lines.push(`## 三方對照（讀取舊結果失敗：${String(err)}）`);
    lines.push('');
  }
  lines.push('## 合計與目標');
  lines.push('');
  lines.push(`- 平均 OVR 範圍 ${out.targets.meanOvrMin}–${out.targets.meanOvrMax}（目標 76.5–78）；`
    + `85+ ${out.targets.n85PlusMin}–${out.targets.n85PlusMax}（目標大致 50+）；`
    + `90+ ${out.targets.n90PlusMin}–${out.targets.n90PlusMax}（目標大致 10+）`);
  lines.push(`- 超稅平均 ${out.targets.overTaxAvg} 隊；補發總額 $${(out.targets.shortfallTotalUsd / 1e6).toFixed(1)}M（目標約 0）`);
  lines.push(`- 核心自由離隊共 ${out.aggregate.totalCoreLetGo}/${out.aggregate.totalCoreWatch} 人次（${out.aggregate.coreFreeDepartureRate}%）；要求交易共 ${out.aggregate.totalDemands} 人次`);
  lines.push(`- 每休賽期平均模擬時間 ${out.aggregate.avgOffseasonSeconds} 秒；${seasons} 季後存檔 ${finalSaveMB} MB；總違規 ${totalViolations} 項`);
  lines.push(`- 決定性檢查（種子 7 兩次）：${determinism.identical ? 'hash 一致' : 'hash 不一致'} ${detHash1.slice(0, 16)}…`);
  lines.push('');
  writeFileSync(`scripts/${prefix}-tables.md`, lines.join('\n'));

  const calPath = 'scripts/calibration-results.json';
  const cal = JSON.parse(readFileSync(calPath, 'utf8')) as Record<string, unknown>;
  const key = seasons >= 20 ? 'phase9dTwentySeason' : 'phase9dTenSeason';
  cal[key] = {
    generatedAt: out.generatedAt,
    methodology: out.methodology,
    seasons,
    aggregate: out.aggregate,
    targets: out.targets,
    firstOffseasonSummaries,
    popups,
    determinism: { seed: 7, identical: determinism.identical, hash: detHash1 },
    rows: rows.map((r) => ({
      season: r.season, champion: r.champion, opening: r.opening,
      overTaxTeams: r.overTaxTeams, shortfallUsd: r.shortfallUsd,
      demandsThisSeason: r.demandsThisSeason,
      coreWatchCount: r.coreWatchCount, coreLetGoCount: r.coreLetGoCount,
      offseasonSeconds: r.offseasonSeconds, saveMB: r.saveMB,
      qoReSign: r.qoReSign, rfaOfferSheets: r.rfaOfferSheets,
      rfaMatched: r.rfaMatched, userRfaOfferSheets: r.userRfaOfferSheets,
      draftTradeOffers: r.draftTradeOffers,
    })),
  };
  writeFileSync(calPath, JSON.stringify(cal, null, 2));
  console.log(`校準鍵 ${key} 已寫入 scripts/calibration-results.json`);
  console.log(`完成：${seasons} 季，總違規 ${totalViolations}，結果 scripts/${prefix}-results.json / -tables.md`);
  console.log(`目標複核：均值 ${out.targets.meanOvrMin}–${out.targets.meanOvrMax}｜85+ ${out.targets.n85PlusMin}–${out.targets.n85PlusMax}｜90+ ${out.targets.n90PlusMin}–${out.targets.n90PlusMax}｜超稅均 ${out.targets.overTaxAvg}｜補發 $${(out.targets.shortfallTotalUsd / 1e6).toFixed(1)}M｜存檔 ${finalSaveMB} MB｜休賽期均 ${out.aggregate.avgOffseasonSeconds} 秒`);
}

main();
