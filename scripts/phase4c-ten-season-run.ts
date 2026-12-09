/**
 * 階段 4c 驗收：10 季連跑（含休賽期，第二輪修正後）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase4c-ten-season-run.ts [種子...]
 * 與 phase4-ten-season-run.ts 的差異：
 * - 「頂級自由球員」改為本季真正進入市場的前 10 名（到期合約＋池中剩餘），
 *   而非休賽期開始時池中殘留的前 10 名（舊版量到的是上一季沒人要的殘留者，
 *   不是本季的到期球星——見 phase4b-diagnosis.md）。
 * - 每名前 10 自由球員列出期望薪資 vs 實際首年年薪、年限、是否第一波（報價 dayIndex ≤6）簽約。
 * - 每季列出生成補位球員數、最低薪資線補發（隊數／總額／補發後仍低於底線隊數）、
 *   市場成交 vs 補滿成交人數。
 * 結果寫入 scripts/phase4c-ten-season-results.json。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, canAdvanceToNextSeason } from '../src/lib/offseason.ts';
import { expectedSalary, getFreeAgencyState } from '../src/lib/freeAgency.ts';
import { serializeLeague } from '../src/lib/rollover.ts';
import {
  teamPayroll,
  salaryCapForSeason,
  taxLineForSeason,
  minSalaryLineForSeason,
  checkRosterLimits,
} from '../src/lib/salary.ts';
import {
  findContract,
  findPlayer,
  teamPlayers,
  contractCurrentSalary,
  standardCountOf,
} from '../src/lib/personnelUtil.ts';
import { listWaiverClaims, type WaiverClaimRecord } from '../src/lib/waivers.ts';
import type { League, Player } from '../src/types.ts';

// 階段 4c：任務指定分級（93+、85–89、80–84、76–79、72–75、68–71）。
const TASK_BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: '93+', min: 93, max: 99 },
  { label: '85-89', min: 85, max: 89 },
  { label: '80-84', min: 80, max: 84 },
  { label: '76-79', min: 76, max: 79 },
  { label: '72-75', min: 72, max: 75 },
  { label: '68-71', min: 68, max: 71 },
];
// 研究檔真實分布的帶（contracts-2025-26.json meta.salaryBands2026_27_byOverall），供對照。
const REAL_BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: '93+', min: 93, max: 99 },
  { label: '85-89', min: 85, max: 89 },
  { label: '80-84', min: 80, max: 84 },
  { label: '76-79', min: 76, max: 79 },
  { label: '72-75', min: 72, max: 75 },
  { label: '68-71', min: 68, max: 71 },
];
const REAL_MEDIAN: Record<string, number> = {
  '93+': 50105628,
  '85-89': 40160643,
  '80-84': 19506097,
  '76-79': 6822000,
  '72-75': 3688320,
  '68-71': 2743309,
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

function salaryOf(league: League, player: Player): number {
  const c = findContract(league, player.id);
  return c ? contractCurrentSalary(c) : 0;
}

interface SeasonRow {
  season: number;
  seed: number;
  champion: string | null;
  seconds: number;
  cap: number;
  taxLine: number;
  minLine: number;
  overTaxTeams: string[];
  belowFloorTeams: string[];
  payrolls: Array<{ teamId: string; payroll: number; deadMoney: number; capSpace: number }>;
  payrollMedian: number;
  payrollMin: number;
  payrollMax: number;
  salaryBands: Array<{ band: string; n: number; mean: number; median: number }>;
  realBandComparison: Array<{ band: string; n: number; median: number; medianCapPct: number | null; realMedian2026_27: number; realMedianCapPct: number }>;
  offseason: {
    signed: number;
    marketSigned: number;
    fillSigned: number;
    generatedCount: number;
    shortfallDistributed: Array<{ teamId: string; total: number }>;
    shortfallStillBelow: Array<{ teamId: string; payroll: number; floor: number }>;
    topFaFirstWaveSigned: number;
    rfaDecisions: Array<{ playerId: string; matched: boolean }>;
    topFreeAgents: Array<{
      playerId: string;
      overall: number;
      age: number;
      fromTeamId: string | null;
      expectedSalary: number;
      signedTeamId: string | null;
      firstYearSalary: number | null;
      years: number | null;
      firstWave: boolean;
      renewed: boolean;
      returnedToOriginal: boolean;
      destination: 'contender' | 'capSpace' | 'other' | 'unsigned';
    }>;
    starRetention: { expiring: number; retained: number; left: number; details: Array<{ playerId: string; overall: number; from: string; to: string | null; retained: boolean }> };
    violations: string[];
    gateOk: boolean;
  };
  /** 階段 5 遺留修復：本季 AI／手動認領讓渡球員的次數與例子
   * （球員、原隊、認領隊、承接合約），由 waivers.listWaiverClaims 收集。
   * 注意：自動流程的裁員走 viaWaivers:false（offseason.trimRostersToRegularLimit）、
   * 且季中無每日讓渡結算，故自動連跑的認領數預期為 0——欄位本身已就緒，
   * 待流程改走讓渡名單後即有數字。 */
  waiverClaims: { count: number; claims: WaiverClaimRecord[] };
  saveMB: number;
}

function main(): void {
  const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const runSeeds = seeds.length > 0 ? seeds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${runSeeds.join(', ')}`);

  const league = buildLeagueFromRoster(structuredClone(players), { seed: runSeeds[0], deadMoney: data.deadMoney });
  const rows: SeasonRow[] = [];
  let totalViolations = 0;

  for (const seed of runSeeds) {
    const t0 = performance.now();
    const seasonYear = league.currentSeason;
    const cap = salaryCapForSeason(seasonYear);
    const taxLine = taxLineForSeason(seasonYear);
    const minLine = minSalaryLineForSeason(seasonYear);

    // ---- 開季前名單快照 ----
    const payrolls = league.teams.map((team) => {
      const info = teamPayroll(team, teamPlayers(league, team.id), seasonYear);
      return { teamId: team.id, payroll: info.payroll, deadMoney: info.deadMoney, capSpace: info.capSpace };
    });
    const payrollValues = payrolls.map((p) => p.payroll);
    const overTaxTeams = payrolls.filter((p) => p.payroll > taxLine).map((p) => p.teamId);
    const belowFloorTeams = payrolls.filter((p) => p.payroll < minLine).map((p) => p.teamId);
    const signedPlayers = league.players.filter((p) => p.teamId !== null);
    // 薪資帶只計標準合約球員（排除雙向）：研究檔的真實分布以 434 名標準合約
    // 球員統計（25+33+78+139+119+40），含雙向會把低帶中位拉到雙向薪資 $678,882。
    const twoWayIds = new Set(league.teams.flatMap((t) => t.twoWayIds));
    const standardPlayers = signedPlayers.filter((p) => !twoWayIds.has(p.id));
    const salaryBands = TASK_BANDS.map((band) => {
      const salaries = standardPlayers
        .filter((p) => p.overall >= band.min && p.overall <= band.max)
        .map((p) => salaryOf(league, p))
        .filter((s) => s > 0);
      return { band: band.label, n: salaries.length, mean: mean(salaries), median: median(salaries) };
    });
    const realBandComparison = REAL_BANDS.map((band) => {
      const salaries = standardPlayers
        .filter((p) => p.overall >= band.min && p.overall <= band.max)
        .map((p) => salaryOf(league, p))
        .filter((s) => s > 0);
      const med = median(salaries);
      // 階段 4c：同時列出中位佔當季薪資帽比例，看每一級是否穩定跟著薪資帽走。
      return { band: band.label, n: salaries.length, median: med, medianCapPct: cap > 0 ? Math.round((med / cap) * 1000) / 10 : null, realMedian2026_27: REAL_MEDIAN[band.label], realMedianCapPct: Math.round((REAL_MEDIAN[band.label] / salaryCapForSeason(2026)) * 1000) / 10 };
    });

    // ---- 打完整季 ----
    // 階段 5 遺留修復：讓渡認領統計——開季前快照已認領筆數（Map 依插入順序累積，
    // 以筆數切片 diff，同一球員多季重複被認領亦不漏）。
    const waiverClaimsBefore = listWaiverClaims(league).length;
    const s: SeasonSummary = runFullSeason(league, createRng(seed));
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，10 季連跑中止`);
    const playoffTeams = new Set(s.standings.filter((r) => r.seed <= 8).map((r) => r.teamId));

    // ---- 休賽期前快照（自由球員池、空間、到期明星）----
    // 階段 4b：頂級自由球員＝本季真正進入市場的前 10 名——合約到期者
    // （yearsRemaining ≤1 或已到期）＋池中剩餘者，依 Overall 排序。
    // 舊版只取休賽期開始時池中者，量到的是上一季沒人要的殘留者。
    const capSpaceAtStart = new Map(
      league.teams.map((team) => [team.id, teamPayroll(team, teamPlayers(league, team.id), league.currentSeason).capSpace]),
    );
    const expiredIdsPre = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
    const topFa = league.players
      .filter((p) => {
        if (p.teamId === null && p.pool === 'freeAgent') return true;
        if (p.teamId === null) return false;
        const c = findContract(league, p.id);
        return expiredIdsPre.has(p.id) || (c !== undefined && c.yearsRemaining <= 1);
      })
      .sort((a, b) => b.overall - a.overall)
      .slice(0, 10)
      .map((p) => ({
        playerId: p.id,
        overall: p.overall,
        age: p.age,
        fromTeamId: p.teamId,
        expectedSalary: expectedSalary(p, league.currentSeason),
      }));
    const expiredIds = expiredIdsPre;
    const expiringStars = league.players
      .filter((p) => p.overall >= 85 && p.teamId !== null)
      .filter((p) => {
        const c = findContract(league, p.id);
        return expiredIds.has(p.id) || (c !== undefined && c.yearsRemaining <= 1);
      })
      .map((p) => ({ playerId: p.id, overall: p.overall, from: p.teamId as string }));

    // ---- 休賽期 ----
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11));

    // ---- 休賽期後統計 ----
    const faState = getFreeAgencyState(league);
    const genYear = league.currentSeason;
    const generatedCount = league.players.filter((p) => p.id.startsWith(`gen-fa-${genYear}-`)).length;
    const topFreeAgents = topFa.map((t) => {
      const now = findPlayer(league, t.playerId)!;
      const c = findContract(league, t.playerId);
      let destination: 'contender' | 'capSpace' | 'other' | 'unsigned' = 'unsigned';
      if (now.teamId) {
        destination = playoffTeams.has(now.teamId)
          ? 'contender'
          : (capSpaceAtStart.get(now.teamId) ?? 0) >= 15_000_000
            ? 'capSpace'
            : 'other';
      }
      // 第一波：成交報價的 dayIndex ≤6（wave1）；母隊續約者無市場報價，renewed＝true。
      const entry = faState?.players[t.playerId];
      const offers = faState?.offers[t.playerId] ?? [];
      const signedOffer = now.teamId ? offers.find((o) => o.teamId === now.teamId) : undefined;
      const firstWave = signedOffer !== undefined && signedOffer.dayIndex <= 6;
      const renewed = entry === undefined && now.teamId === t.fromTeamId && t.fromTeamId !== null;
      return {
        playerId: t.playerId,
        overall: t.overall,
        age: t.age,
        fromTeamId: t.fromTeamId,
        expectedSalary: t.expectedSalary,
        signedTeamId: now.teamId,
        firstYearSalary: c ? contractCurrentSalary(c) : null,
        years: c ? c.yearsRemaining : null,
        firstWave,
        renewed,
        // 階段 4c：是否回原隊（母隊續約 renewed 已含；市場重簽回原隊亦算）。
        returnedToOriginal: now.teamId !== null && t.fromTeamId !== null && now.teamId === t.fromTeamId,
        destination,
      };
    });
    const starDetails = expiringStars.map((star) => {
      const now = findPlayer(league, star.playerId)!;
      const retained = now.teamId === star.from;
      return { ...star, to: now.teamId, retained };
    });
    const violations: string[] = [];
    const gate = canAdvanceToNextSeason(league);
    if (!gate.ok) violations.push(...gate.issues);
    for (const team of league.teams) {
      const check = checkRosterLimits(standardCountOf(team), team.twoWayIds.length, 'regular');
      for (const issue of check.issues) violations.push(`${team.id}：${issue}`);
    }
    for (const c of league.contracts) {
      if (c.yearsRemaining > 5) violations.push(`${c.playerId}：合約 ${c.yearsRemaining} 年超過 5 年上限`);
      if (c.signingException === 'minimum' && c.yearsRemaining > 2) violations.push(`${c.playerId}：底薪合約 ${c.yearsRemaining} 年超過 2 年上限`);
      if (c.signingException === 'taxpayerMLE' && c.yearsRemaining > 2) violations.push(`${c.playerId}：縮水中產合約 ${c.yearsRemaining} 年超過 2 年上限`);
    }
    totalViolations += violations.length;
    const saveMB = Math.round((serializeLeague(league).length / 1024 / 1024) * 100) / 100;
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    // 階段 5 遺留修復：本季新增的讓渡認領（開季前快照之後的筆數）。
    const waiverClaims = listWaiverClaims(league).slice(waiverClaimsBefore);

    rows.push({
      season: s.season,
      seed,
      champion: s.champion,
      seconds,
      cap,
      taxLine,
      minLine,
      overTaxTeams,
      belowFloorTeams,
      payrolls,
      payrollMedian: median(payrollValues),
      payrollMin: Math.min(...payrollValues),
      payrollMax: Math.max(...payrollValues),
      salaryBands,
      realBandComparison,
      offseason: {
        signed: off.freeAgency.signed,
        marketSigned: off.freeAgency.signed,
        fillSigned: off.fill.signed.length,
        generatedCount,
        shortfallDistributed: off.shortfall.distributed.map((d) => ({ teamId: d.teamId, total: d.total })),
        shortfallStillBelow: off.shortfall.stillBelow,
        topFaFirstWaveSigned: topFreeAgents.filter((f) => f.signedTeamId !== null && (f.firstWave || f.renewed)).length,
        rfaDecisions: off.rfaAutoDecisions,
        topFreeAgents,
        starRetention: {
          expiring: starDetails.length,
          retained: starDetails.filter((d) => d.retained).length,
          left: starDetails.filter((d) => !d.retained).length,
          details: starDetails,
        },
        violations,
        gateOk: gate.ok,
      },
      waiverClaims: { count: waiverClaims.length, claims: waiverClaims },
      saveMB,
    });
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：冠軍 ${s.champion}｜` +
      `超稅 ${overTaxTeams.length} 隊、低於最低薪資線 ${belowFloorTeams.length} 隊｜` +
      `薪資中位 $${(median(payrollValues) / 1e6).toFixed(1)}M｜` +
      `休賽期成交 ${off.freeAgency.signed} 人（市場 ${off.freeAgency.signed}／補滿 ${off.fill.signed.length}）、前 10 自由球員第一波簽約 ${topFreeAgents.filter((f) => f.signedTeamId !== null && (f.firstWave || f.renewed)).length}/10、明星留人 ${starDetails.filter((d) => d.retained).length}/${starDetails.length}｜` +
      `讓渡認領 ${waiverClaims.length} 人｜` +
      `補發 ${off.shortfall.distributed.length} 隊（$${(off.shortfall.distributed.reduce((a, d) => a + d.total, 0) / 1e6).toFixed(1)}M）、生成 ${generatedCount} 人｜` +
      `違規 ${violations.length} 項｜存檔 ${saveMB} MB`,
    );
    if (violations.length > 0) {
      for (const v of violations) console.log(`  違規：${v}`);
    }
  }

  const allTopFa = rows.flatMap((r) => r.offseason.topFreeAgents);
  const allStars = rows.flatMap((r) => r.offseason.starRetention.details);
  const destCounts: Record<string, number> = {};
  for (const f of allTopFa) destCounts[f.destination] = (destCounts[f.destination] ?? 0) + 1;
  const out = {
    generatedAt: new Date().toISOString(),
    seeds: runSeeds,
    seasons: rows,
    aggregate: {
      avgOverTaxTeams: Math.round((rows.reduce((a, r) => a + r.overTaxTeams.length, 0) / rows.length) * 10) / 10,
      avgBelowFloorTeams: Math.round((rows.reduce((a, r) => a + r.belowFloorTeams.length, 0) / rows.length) * 10) / 10,
      totalViolations,
      topFreeAgentDestinations10Seasons: destCounts,
      topFreeAgentsSigned: allTopFa.filter((f) => f.signedTeamId !== null).length,
      topFreeAgentsTotal: allTopFa.length,
      topFreeAgentsFirstWaveSigned: allTopFa.filter((f) => f.signedTeamId !== null && (f.firstWave || f.renewed)).length,
      topFreeAgentsFirstWaveSignedPerSeason: rows.map((r) => r.offseason.topFaFirstWaveSigned),
      topFreeAgentsSignedPerSeason: rows.map((r) => r.offseason.topFreeAgents.filter((f) => f.signedTeamId !== null).length),
      topFreeAgentsAvgActualVsExpectedPct: (() => {
        // 含母隊續約者（續約價＝要價，含談判因素加成，故比值可略高於 100%）。
        const ratios = allTopFa
          .filter((f) => f.signedTeamId !== null && f.firstYearSalary !== null && f.expectedSalary > 0)
          .map((f) => (f.firstYearSalary as number) / f.expectedSalary);
        return ratios.length > 0 ? Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100) : null;
      })(),
      shortfallDistributedTeams10Seasons: rows.reduce((a, r) => a + r.offseason.shortfallDistributed.length, 0),
      shortfallDistributedTotalUsd: rows.reduce((a, r) => a + r.offseason.shortfallDistributed.reduce((s, d) => s + d.total, 0), 0),
      shortfallStillBelowTeams10Seasons: rows.reduce((a, r) => a + r.offseason.shortfallStillBelow.length, 0),
      generatedPerSeason: rows.map((r) => r.offseason.generatedCount),
      // 階段 5 遺留修復：10 季讓渡認領合計（自動流程預期為 0，見 SeasonRow.waiverClaims 註解）。
      waiverClaims10Seasons: {
        total: rows.reduce((a, r) => a + r.waiverClaims.count, 0),
        perSeason: rows.map((r) => r.waiverClaims.count),
      },
      starRetention10Seasons: {
        expiring: allStars.length,
        retained: allStars.filter((d) => d.retained).length,
        rate: allStars.length > 0 ? Math.round((allStars.filter((d) => d.retained).length / allStars.length) * 1000) / 10 : null,
      },
      saveSizeMB: {
        afterSeason1: rows[0]?.saveMB ?? null,
        afterSeason10: rows.at(-1)?.saveMB ?? null,
        growthPerSeasonMB: rows.length > 1
          ? Math.round((((rows.at(-1)!.saveMB - rows[0].saveMB) / (rows.length - 1)) * 100)) / 100
          : null,
        phase3ReferenceMB: { afterSeason0: 0.97, afterSeason3: 2.73 },
      },
      avgSalaryBandMedian10Seasons: REAL_BANDS.map((band) => ({
        band: band.label,
        simulatedMedian: median(rows.flatMap((r) => r.realBandComparison.filter((b) => b.band === band.label).map((b) => b.median))),
        realMedian2026_27: REAL_MEDIAN[band.label],
      })),
    },
    notes: [
      '超稅／低於最低薪資線是開季前名單的狀態（超稅不違規、只計數；違規以 validate／checkRosterLimits／開季檢查實際檢查為準）。低於最低薪資線為開季前（上季休賽期補發後）的狀態。',
      '頂級自由球員＝本季真正進入市場的前 10 名（到期合約＋池中剩餘，休賽期前快照）；目的地 contender＝上季打進季後賽（種子 1–8）的球隊，capSpace＝休賽期開始時薪資空間 ≥ $15M 的球隊。第一波＝成交報價 dayIndex ≤6；renewed＝母隊續約、未進市場——續約發生在市場開市前，計入第一波簽約（同樣是立刻以期望薪資簽下）。',
      '明星留人＝Overall ≥85 且合約到期（yearsRemaining ≤1 或已到期）的球員，休賽期後仍在原隊的比例（含續約與自由球員重簽）。',
      '第 2 季起沒有新秀加入（選秀是階段 6），名單逐季老化、到期球員由生成補位自由球員（標 generated，每年約 60 人）與既有自由球員補充。',
      '存檔大小以 serializeLeague 的 JSON 字串長度計；階段 3 對照值見 scripts/save-measure.json（0 季 0.97 MB、3 季 2.73 MB）。',
      '最低薪資線補發（shortfall distribution）：開季前仍低於底線的球隊，差額按年薪比例補發給自家球員，計入總薪資；shortfallStillBelow 應為 0。',
      '讓渡認領（waiverClaims）：每季新增的讓渡認領筆數與例子（球員、原隊、認領隊、承接合約首年年薪／年限）。自動流程的裁員走 viaWaivers:false 且季中無每日讓渡結算，故自動連跑的認領數預期為 0；欄位已就緒，待流程改走讓渡名單後即有數字。',
    ],
  };
  writeFileSync('scripts/phase4c-ten-season-results.json', JSON.stringify(out, null, 2));
  console.log(`\n10 季完成：違規總計 ${totalViolations} 項；頂級 FA 去向 ${JSON.stringify(destCounts)}；前 10 自由球員第一波簽約 ${out.aggregate.topFreeAgentsFirstWaveSigned}/${out.aggregate.topFreeAgentsTotal}；明星留人 ${out.aggregate.starRetention10Seasons.retained}/${out.aggregate.starRetention10Seasons.expiring}；讓渡認領 ${out.aggregate.waiverClaims10Seasons.total} 人；補發 ${out.aggregate.shortfallDistributedTeams10Seasons} 隊次、補發後仍低於底線 ${out.aggregate.shortfallStillBelowTeams10Seasons} 隊次；存檔 ${rows[0]?.saveMB} → ${rows.at(-1)?.saveMB} MB；結果已寫入 scripts/phase4c-ten-season-results.json`);
}

main();
