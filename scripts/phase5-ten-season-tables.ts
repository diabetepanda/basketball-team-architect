/**
 * 階段 5：由 10 季連跑結果 JSON 產生兩張統計表（Markdown）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase5-ten-season-tables.ts [結果 JSON] [輸出 .md]
 * 預設輸入 scripts/phase5-ten-season-results.json（階段 5 連跑結果檔；
 * 舊版 phase4c 結果檔亦可讀，缺交易欄位時該行顯示「—」），
 * 預設輸出 scripts/phase5-ten-season-tables.md。
 * 格式沿用 scripts/phase4c-ten-season-tables.md（手寫版）：
 * - 表一：每季分級年薪中位數（93+、85–89、80–84、76–79、72–75、68–71）
 *   ＋當季薪資帽＋每級佔薪資帽比例；附 2026 年真實中位數對照。
 * - 表二：每年前 10 名自由球員（去哪一隊、年薪、年限、爭冠隊／有空間隊、是否回原隊）。
 * 修正手寫版的一處錯誤：真實中位數對照行在手寫版被截斷
 * （93+ 寫成「0.1M」，應為 $50.1M）；本腳本由 realMedian2026_27 直接算出。
 * renderTenSeasonTables 為純函式（供測試引用）；直接執行本檔時才讀檔寫檔。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const BANDS = ['93+', '85-89', '80-84', '76-79', '72-75', '68-71'] as const;

interface BandComparison {
  band: string;
  n: number;
  median: number;
  medianCapPct: number | null;
  realMedian2026_27: number;
  realMedianCapPct: number;
}

interface TopFreeAgent {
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
}

interface SeasonRow {
  season: number;
  cap: number;
  overTaxTeams: string[];
  belowFloorTeams: string[];
  realBandComparison: BandComparison[];
  offseason: {
    shortfallDistributed: Array<{ teamId: string; total: number }>;
    topFreeAgents: TopFreeAgent[];
    starRetention: { expiring: number; retained: number; left: number };
  };
  waiverClaims?: { count: number; claims: unknown[] };
}

interface TenSeasonResults {
  generatedAt?: string;
  seeds?: number[];
  seasons: SeasonRow[];
  aggregate?: {
    totalViolations?: number;
    topFreeAgentDestinations10Seasons?: Record<string, number>;
    topFreeAgentsSigned?: number;
    topFreeAgentsTotal?: number;
    topFreeAgentsFirstWaveSigned?: number;
    topFreeAgentsAvgActualVsExpectedPct?: number | null;
    shortfallDistributedTeams10Seasons?: number;
    shortfallDistributedTotalUsd?: number;
    shortfallStillBelowTeams10Seasons?: number;
    starRetention10Seasons?: { expiring: number; retained: number; rate: number | null };
    saveSizeMB?: { afterSeason1: number | null; afterSeason10: number | null; growthPerSeasonMB: number | null; breakdownMB?: Record<string, number> };
    waiverClaims10Seasons?: { total: number; perSeason: number[] };
    trades10Seasons?: {
      total: number; inSeason: number; offseason: number;
      perSeason: Array<{ season: number; inSeason: number; offseason: number }>;
      afterDeadlineInSeason: number;
      starTrades: number;
      neutralFairness?: { medianDiffPct: number | null; maxDiffPct: number | null; buckets: Record<string, number> };
      rebuildingSellTrades: number; contenderBuyTrades: number;
      validationsFailed: number;
      aiProposals10Seasons: number;
    };
  };
}

function fmtM(usd: number | null): string {
  if (usd === null || typeof usd !== 'number' || !Number.isFinite(usd)) return '—';
  return `$${(usd / 1e6).toFixed(1)}M`;
}

function fmtPct(pct: number | null): string {
  return pct === null || typeof pct !== 'number' || !Number.isFinite(pct) ? '—' : `${pct.toFixed(1)}%`;
}

function fmtSeeds(seeds: number[]): string {
  if (seeds.length === 0) return '—';
  const sorted = [...seeds].sort((a, b) => a - b);
  const consecutive = sorted.every((v, i) => i === 0 || v === sorted[i - 1] + 1);
  return consecutive && sorted.length > 1 ? `${sorted[0]}–${sorted.at(-1)}` : sorted.join('、');
}

function bandCell(row: SeasonRow, band: string): string {
  const b = row.realBandComparison.find((x) => x.band === band);
  if (!b) return '—';
  return `${fmtM(b.median)}（${fmtPct(b.medianCapPct)}）`;
}

function shortfallTotal(row: SeasonRow): number {
  return row.offseason.shortfallDistributed.reduce((s, d) => s + d.total, 0);
}

/** 由 10 季結果產生兩張表的 Markdown（純函式；輸入缺欄位時以 —／0 補齊，不拋錯）。 */
export function renderTenSeasonTables(results: TenSeasonResults): string {
  const lines: string[] = [];
  const seeds = results.seeds ?? [];
  const generatedAt = results.generatedAt ?? new Date().toISOString();
  lines.push(`# 階段 5：10 季統計表（種子 ${fmtSeeds(seeds)}）`);
  lines.push('');
  lines.push(`產生時間：${generatedAt}`);
  lines.push('');
  lines.push('## 表一：每季分級年薪中位數與佔薪資帽比例');
  lines.push('');
  lines.push('| 季 | 薪資帽 | 93+ | 85–89 | 80–84 | 76–79 | 72–75 | 68–71 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const row of results.seasons) {
    const cells = BANDS.map((b) => bandCell(row, b));
    lines.push(`| ${row.season} | ${fmtM(row.cap)} | ${cells.join(' | ')} |`);
  }
  lines.push('');
  const first = results.seasons[0];
  if (first) {
    const real = BANDS.map((b) => {
      const x = first.realBandComparison.find((v) => v.band === b);
      return x ? `${b} ${fmtM(x.realMedian2026_27)}（${fmtPct(x.realMedianCapPct)}）` : `${b} —`;
    });
    lines.push(`2026 年真實中位數對照（BRef）：${real.join('、')}。`);
    lines.push('');
  }
  lines.push('## 表二：每年前 10 名自由球員去向');
  lines.push('');
  for (const row of results.seasons) {
    lines.push(`### ${row.season}（超稅 ${row.overTaxTeams.length} 隊，低於底線 ${row.belowFloorTeams.length} 隊，補發 ${row.offseason.shortfallDistributed.length} 隊共 ${fmtM(shortfallTotal(row))}）`);
    lines.push('');
    lines.push('| 球員 | OVR | 去向 | 年薪 | 年限 | 爭冠／空間／其他 | 回原隊 |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const f of row.offseason.topFreeAgents) {
      lines.push(
        `| ${f.playerId} | ${f.overall} | ${f.signedTeamId ?? '未簽'} | ${fmtM(f.firstYearSalary)} | ${f.years === null ? '—' : `${f.years} 年`} | ${f.destination} | ${f.returnedToOriginal ? '是' : '否'} |`,
      );
    }
    lines.push('');
  }
  const agg = results.aggregate ?? {};
  const dest = agg.topFreeAgentDestinations10Seasons ?? {};
  const stars = agg.starRetention10Seasons;
  const save = agg.saveSizeMB;
  lines.push('## 彙總');
  lines.push('');
  lines.push(`- 違規：${agg.totalViolations ?? 0} 項；明星留人：${stars ? `${stars.retained}/${stars.expiring}（${stars.rate ?? '—'}%）` : '—'}`);
  lines.push(`- 前 10 自由球員：${agg.topFreeAgentsSigned ?? 0}/${agg.topFreeAgentsTotal ?? 0} 簽約、第一波 ${agg.topFreeAgentsFirstWaveSigned ?? 0} 人；去向爭冠 ${dest.contender ?? 0}、其他 ${dest.other ?? 0}、有空間 ${dest.capSpace ?? 0}、未簽 ${dest.unsigned ?? 0}；實際／期望薪資 ${agg.topFreeAgentsAvgActualVsExpectedPct ?? '—'}%`);
  lines.push(`- 補發：${agg.shortfallDistributedTeams10Seasons ?? 0} 隊次、共 ${fmtM(agg.shortfallDistributedTotalUsd ?? 0)}；補發後仍低於底線 ${agg.shortfallStillBelowTeams10Seasons ?? 0} 隊次`);
  lines.push(`- 讓渡認領：${agg.waiverClaims10Seasons ? `${agg.waiverClaims10Seasons.total} 人（每季 ${agg.waiverClaims10Seasons.perSeason.join('、')}）` : '—（結果檔無 waiverClaims 欄位，舊版連跑未統計）'}`);
  const tr = agg.trades10Seasons;
  if (tr) {
    const nf = tr.neutralFairness;
    lines.push(`- 交易：${tr.total} 筆（季中 ${tr.inSeason}／休賽期 ${tr.offseason}，每季 ${tr.perSeason.map((p) => `${p.season}:${p.inSeason}+${p.offseason}`).join('、')}）；截止日後季中交易 ${tr.afterDeadlineInSeason} 筆（應為 0）；明星交易 ${tr.starTrades} 筆；中立價值差中位 ${nf?.medianDiffPct ?? '—'}%、最大 ${nf?.maxDiffPct ?? '—'}%（<5% ${nf?.buckets['<5%'] ?? 0}、5–10% ${nf?.buckets['5-10%'] ?? 0}、10–20% ${nf?.buckets['10-20%'] ?? 0}、>20% ${nf?.buckets['>20%'] ?? 0}）；重建賣老將 ${tr.rebuildingSellTrades} 筆、爭冠買即戰力 ${tr.contenderBuyTrades} 筆；成交前 validateTrade 違規 ${tr.validationsFailed} 項；AI 向玩家隊提案 ${tr.aiProposals10Seasons} 次`);
  } else {
    lines.push('- 交易：—（結果檔無 trades10Seasons 欄位，舊版連跑未統計）');
  }
  if (save) {
    const breakdown = save.breakdownMB
      ? `；最後一季拆解 ${Object.entries(save.breakdownMB).map(([k, v]) => `${k} ${v} MB`).join('、')}`
      : '';
    lines.push(`- 存檔：${save.afterSeason1 ?? '—'} MB → ${save.afterSeason10 ?? '—'} MB，每季約 +${save.growthPerSeasonMB ?? '—'} MB${breakdown}`);
  }
  lines.push('');
  return lines.join('\n');
}

function main(): void {
  const input = process.argv[2] ?? 'scripts/phase5-ten-season-results.json';
  const output = process.argv[3] ?? 'scripts/phase5-ten-season-tables.md';
  const results = JSON.parse(readFileSync(input, 'utf8')) as TenSeasonResults;
  const md = renderTenSeasonTables(results);
  writeFileSync(output, md);
  console.log(`兩張表已寫入 ${output}（${results.seasons.length} 季，來源 ${input}）`);
}

const invokedAsScript = typeof process.argv[1] === 'string'
  && (process.argv[1].endsWith('phase5-ten-season-tables.ts') || process.argv[1].endsWith('phase5-ten-season-tables.js'));
if (invokedAsScript) main();
