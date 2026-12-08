/**
 * 階段 4 驗收：10 季連跑（含休賽期）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase4-ten-season-run.ts [種子...]
 * 預設種子 1–10（第 N 季用種子 N；休賽期用種子 N*1000+11）。
 * 每季：runFullSeason → runOffseasonAuto（選項→QO→自由球員→補滿名單），
 * 同一條聯盟連續跑 10 季。
 * 結果寫入 scripts/phase4-ten-season-results.json：
 * - 每季（開季前名單）：超稅隊數、低於最低薪資線隊數、各隊薪資分布、
 *   依能力分級的平均／中位年薪；
 * - 每季休賽期：頂級自由球員（前 10 名）去向／金額／目的地性質、
 *   明星球員（Overall ≥85、合約到期）母隊留人比例、
 *   validate／checkRosterLimits 實際檢查的違規數（預期 0）；
 * - 存檔大小變化（對照階段 3：0 季 0.97 MB、3 季 2.73 MB）。
 * 每季約 13 秒（賽季 5 秒＋休賽期 8 秒），10 季約 2 分鐘。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason, type SeasonSummary } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, canAdvanceToNextSeason } from '../src/lib/offseason.ts';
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
import type { League, Player } from '../src/types.ts';

const TASK_BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: '93+', min: 93, max: 99 },
  { label: '85-92', min: 85, max: 92 },
  { label: '76-84', min: 76, max: 84 },
  { label: '68-75', min: 68, max: 75 },
  { label: '60-67', min: 60, max: 67 },
];
// 研究檔真實分布的帶（contracts-2025-26.json meta.salaryBands2026_27_byOverall），供對照。
const REAL_BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: '90-99', min: 90, max: 99 },
  { label: '85-89', min: 85, max: 89 },
  { label: '80-84', min: 80, max: 84 },
  { label: '76-79', min: 76, max: 79 },
  { label: '72-75', min: 72, max: 75 },
  { label: '68-71', min: 68, max: 71 },
];
const REAL_MEDIAN: Record<string, number> = {
  '90-99': 50105628,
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
  realBandComparison: Array<{ band: string; n: number; median: number; realMedian2026_27: number }>;
  offseason: {
    signed: number;
    rfaDecisions: Array<{ playerId: string; matched: boolean }>;
    topFreeAgents: Array<{
      playerId: string;
      overall: number;
      signedTeamId: string | null;
      firstYearSalary: number | null;
      destination: 'contender' | 'capSpace' | 'other' | 'unsigned';
    }>;
    starRetention: { expiring: number; retained: number; left: number; details: Array<{ playerId: string; overall: number; from: string; to: string | null; retained: boolean }> };
    violations: string[];
    gateOk: boolean;
  };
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
      return { band: band.label, n: salaries.length, median: median(salaries), realMedian2026_27: REAL_MEDIAN[band.label] };
    });

    // ---- 打完整季 ----
    const s: SeasonSummary = runFullSeason(league, createRng(seed));
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，10 季連跑中止`);
    const playoffTeams = new Set(s.standings.filter((r) => r.seed <= 8).map((r) => r.teamId));

    // ---- 休賽期前快照（自由球員池、空間、到期明星）----
    const capSpaceAtStart = new Map(
      league.teams.map((team) => [team.id, teamPayroll(team, teamPlayers(league, team.id), league.currentSeason).capSpace]),
    );
    const topFa = league.players
      .filter((p) => p.teamId === null && p.pool === 'freeAgent')
      .sort((a, b) => b.overall - a.overall)
      .slice(0, 10);
    const expiredIds = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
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
    const topFreeAgents = topFa.map((p) => {
      const now = findPlayer(league, p.id)!;
      const c = findContract(league, p.id);
      let destination: 'contender' | 'capSpace' | 'other' | 'unsigned' = 'unsigned';
      if (now.teamId) {
        destination = playoffTeams.has(now.teamId)
          ? 'contender'
          : (capSpaceAtStart.get(now.teamId) ?? 0) >= 15_000_000
            ? 'capSpace'
            : 'other';
      }
      return {
        playerId: p.id,
        overall: p.overall,
        signedTeamId: now.teamId,
        firstYearSalary: c ? contractCurrentSalary(c) : null,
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
      saveMB,
    });
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：冠軍 ${s.champion}｜` +
      `超稅 ${overTaxTeams.length} 隊、低於最低薪資線 ${belowFloorTeams.length} 隊｜` +
      `薪資中位 $${(median(payrollValues) / 1e6).toFixed(1)}M｜` +
      `休賽期成交 ${off.freeAgency.signed} 人、明星留人 ${starDetails.filter((d) => d.retained).length}/${starDetails.length}｜` +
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
      '超稅／低於最低薪資線是開季前名單的狀態（超稅不違規、只計數；違規以 validate／checkRosterLimits／開季檢查實際檢查為準）。',
      '頂級自由球員＝休賽期開始時自由球員池 Overall 前 10 名；目的地 contender＝上季打進季後賽（種子 1–8）的球隊，capSpace＝休賽期開始時薪資空間 ≥ $15M 的球隊。',
      '明星留人＝Overall ≥85 且合約到期（yearsRemaining ≤1 或已到期）的球員，休賽期後仍在原隊的比例（含續約與自由球員重簽）。',
      '第 2 季起沒有新秀加入（選秀是階段 6），名單逐季老化、到期球員由生成補位自由球員（標 generated）與既有自由球員補充。',
      '存檔大小以 serializeLeague 的 JSON 字串長度計；階段 3 對照值見 scripts/save-measure.json（0 季 0.97 MB、3 季 2.73 MB）。',
    ],
  };
  writeFileSync('scripts/phase4-ten-season-results.json', JSON.stringify(out, null, 2));
  console.log(`\n10 季完成：違規總計 ${totalViolations} 項；頂級 FA 去向 ${JSON.stringify(destCounts)}；明星留人 ${out.aggregate.starRetention10Seasons.retained}/${out.aggregate.starRetention10Seasons.expiring}；存檔 ${rows[0]?.saveMB} → ${rows.at(-1)?.saveMB} MB；結果已寫入 scripts/phase4-ten-season-results.json`);
}

main();
