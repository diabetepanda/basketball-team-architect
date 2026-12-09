/**
 * 階段 6 第二波：由 10 季連跑結果 JSON 產生統計表（Markdown）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase6-ten-season-tables.ts [結果 JSON] [輸出 .md]
 * 預設輸入 scripts/phase6-ten-season-results.json，預設輸出 scripts/phase6-ten-season-tables.md。
 * 表格：
 * - 表一：每屆新秀真實能力分布（依順位分組：1–5、6–14、15–30、第二輪、落選）
 *   ＋潛力上限均值、強弱年份（classStrength）。
 * - 表二：球探誤差（平均絕對誤差、依曝光度分組、高估／低估人數）。
 * - 表三：AI 選人合理性（平均順位差、每季最差 3 隊、10 季最差 5 隊）。
 * - 表四：樂透結果（10 年來每個種子拿到狀元的次數）。
 * - 表五：新秀合約（每年首輪第 1 年總額、平均每隊佔薪資帽比、4 年總額）。
 * - 表六：階段 5 指標續列（每季超稅隊數、補發隊數與金額、AI 交易筆數、明星留人率、讓渡認領）。
 * - 表七：名單逐日檢查與存檔大小（違規天數、存檔 MB 與拆解）。
 * renderTenSeasonTables 為純函式（供測試引用）；直接執行本檔時才讀檔寫檔。
 */
import { readFileSync, writeFileSync } from 'node:fs';

interface BandStats {
  band: string;
  n: number;
  trueOverallMean: number;
  trueOverallMin: number;
  trueOverallMax: number;
  potentialMean: number;
  potentialMin: number;
  potentialMax: number;
}

interface DraftSeasonRow {
  draftYear: number;
  classStrength: number;
  classLabel: string;
  realCount: number;
  estimatedCount: number;
  bands: BandStats[];
  undrafted: { n: number; trueOverallMean: number; potentialMean: number };
  scoutError: {
    meanAbsError: number;
    byExposure: Array<{ exposure: string; n: number; meanAbsError: number }>;
    overestimated: number;
    underestimated: number;
    threshold: number;
  };
  aiPickSanity: {
    meanPickDistance: number;
    perTeam: Array<{ teamId: string; picks: number; meanDistance: number }>;
    worstTeams: Array<{ teamId: string; meanDistance: number }>;
  };
  lottery: { firstPickSeed: number; firstPickTeamId: string; topFourTeamIds: string[] };
  rookieContracts: {
    round1Year1Total: number;
    round1Year1AvgPerTeamPctOfCap: number;
    round1FourYearTotal: number;
    round1Signed: number;
    round2Signed: number;
    rightsHeld: number;
  };
  aiDraftDayTrades: number;
  restoredPicks: number;
  lostPicks: number;
  settleActions: number;
  slotDuplicates: number;
}

interface SeasonRow {
  season: number;
  seed: number;
  champion: string | null;
  cap: number;
  overTaxTeams: string[];
  belowFloorTeams: string[];
  draft: DraftSeasonRow;
  rosterDaily: { daysChecked: number; violationDays: number; violations: number };
  offseason: {
    signed: number;
    fillSigned: number;
    shortfallDistributed: Array<{ teamId: string; total: number }>;
    shortfallStillBelow: Array<{ teamId: string; payroll: number; floor: number }>;
    starRetention: { expiring: number; retained: number; left: number };
    violations: string[];
    gateOk: boolean;
  };
  trades: { inSeason: number; offseason: number; validationsFailed: number };
  waiverClaims: number;
  saveMB: number;
}

interface TenSeasonResults {
  generatedAt?: string;
  latest?: boolean;
  seeds?: number[];
  seasons: SeasonRow[];
  aggregate?: {
    avgOverTaxTeams?: number;
    overTaxTeamsPerSeason?: number[];
    shortfallDistributedTeams10Seasons?: number;
    shortfallDistributedTotalUsd?: number;
    shortfallPerSeason?: Array<{ season: number; teams: number; totalUsd: number }>;
    totalViolations?: number;
    rosterDailyViolationDays10Seasons?: number;
    rosterDailyViolations10Seasons?: number;
    tradesInSeason10Seasons?: number;
    tradesOffseason10Seasons?: number;
    tradesValidationsFailed10Seasons?: number;
    starRetention10Seasons?: { expiring: number; retained: number; rate: number | null };
    waiverClaims10Seasons?: number;
    draftBands10Seasons?: Array<{ band: string; n: number; trueOverallMean: number; potentialMean: number }>;
    undrafted10Seasons?: { n: number; trueOverallMean: number; potentialMean: number };
    scoutError10Seasons?: {
      meanAbsError: number;
      byExposure: Array<{ exposure: string; n: number; meanAbsError: number }>;
      overestimated: number;
      underestimated: number;
    };
    aiPickMeanDistance10Seasons?: number;
    aiPickWorstTeams10Seasons?: Array<{ teamId: string; meanDistance: number; seasons: number }>;
    lotteryFirstPickSeeds10Seasons?: Record<string, number>;
    rookieContracts10Seasons?: {
      round1Year1TotalUsd: number;
      round1Year1AvgPerTeamPctOfCapPerSeason: number[];
      round1FourYearTotalUsd: number;
      round1Signed: number;
      round2Signed: number;
      rightsHeld: number;
      aiDraftDayTrades: number;
    };
    classStrengths?: Array<{ draftYear: number; classStrength: number; classLabel: string }>;
    saveMBLastSeason?: number;
    saveBreakdownMB?: Record<string, number>;
  };
}

const usdM = (v: number): string => `$${(v / 1e6).toFixed(1)}M`;

export function renderTenSeasonTables(data: TenSeasonResults): string {
  const { seasons, aggregate } = data;
  const lines: string[] = [];
  lines.push('# 階段 6：10 季連跑報告（含選秀）');
  lines.push('');
  lines.push(`產生時間：${data.generatedAt ?? '—'}；種子：${(data.seeds ?? []).join('、')}；latest：${data.latest === true ? '是' : '否'}`);
  lines.push('');

  // ---- 表一：新秀真實能力分布 ----
  lines.push('## 表一：每屆新秀真實當前能力分布（依順位分組）');
  lines.push('');
  lines.push('| 選秀年 | 強度 | 標籤 | 1–5 順位均值（人數） | 6–14 順位均值 | 15–30 順位均值 | 第二輪均值 | 落選均值 | 潛力上限均值（1–5／第二輪） |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of seasons) {
    const d = r.draft;
    const band = (label: string): BandStats | undefined => d.bands.find((b) => b.band === label);
    const fmt = (b: BandStats | undefined): string => (b ? `${b.trueOverallMean}（${b.n}）` : '—');
    lines.push(
      `| ${d.draftYear} | ${d.classStrength} | ${d.classLabel} | ${fmt(band('1-5'))} | ${fmt(band('6-14'))} | ${fmt(band('15-30'))} | ${fmt(band('round2'))} | ${d.undrafted.trueOverallMean}（${d.undrafted.n}） | ${band('1-5')?.potentialMean ?? '—'}／${band('round2')?.potentialMean ?? '—'} |`,
    );
  }
  if (aggregate?.draftBands10Seasons) {
    lines.push('');
    lines.push('10 季合計（各組人數／真實能力均值／潛力均值）：');
    lines.push('');
    lines.push('| 分組 | 人數 | 真實能力均值 | 潛力上限均值 |');
    lines.push('| --- | --- | --- | --- |');
    for (const b of aggregate.draftBands10Seasons) {
      lines.push(`| ${b.band} | ${b.n} | ${b.trueOverallMean} | ${b.potentialMean} |`);
    }
    if (aggregate.undrafted10Seasons) {
      lines.push(`| 落選 | ${aggregate.undrafted10Seasons.n} | ${aggregate.undrafted10Seasons.trueOverallMean} | ${aggregate.undrafted10Seasons.potentialMean} |`);
    }
  }
  if (aggregate?.classStrengths) {
    const strengths = aggregate.classStrengths.map((c) => c.classStrength);
    const strongest = aggregate.classStrengths.reduce((a, b) => (b.classStrength > a.classStrength ? b : a));
    const weakest = aggregate.classStrengths.reduce((a, b) => (b.classStrength < a.classStrength ? b : a));
    lines.push('');
    lines.push(`強弱年份：最強 ${strongest.draftYear} 年（${strongest.classStrength}、${strongest.classLabel}）、最弱 ${weakest.draftYear} 年（${weakest.classStrength}、${weakest.classLabel}）；強度範圍 ${Math.min(...strengths)}–${Math.max(...strengths)}。`);
  }
  lines.push('');

  // ---- 表二：球探誤差 ----
  lines.push('## 表二：球探誤差（估計值 vs 真實值，選秀日玩家視圖）');
  lines.push('');
  lines.push('| 選秀年 | 平均絕對誤差 | 高曝光（人數／誤差） | 中曝光 | 低曝光 | 高估人數（≥5） | 低估人數（≤−5） |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const r of seasons) {
    const e = r.draft.scoutError;
    const ex = (label: string): string => {
      const row = e.byExposure.find((x) => x.exposure === label);
      return row ? `${row.n}／${row.meanAbsError}` : '—';
    };
    lines.push(`| ${r.draft.draftYear} | ${e.meanAbsError} | ${ex('high')} | ${ex('medium')} | ${ex('low')} | ${e.overestimated} | ${e.underestimated} |`);
  }
  if (aggregate?.scoutError10Seasons) {
    const se = aggregate.scoutError10Seasons;
    lines.push('');
    lines.push(`10 季合計：平均絕對誤差 ${se.meanAbsError}；高估 ${se.overestimated} 人、低估 ${se.underestimated} 人（門檻 ±${se.byExposure ? '5' : '5'}）；依曝光度：${se.byExposure.map((x) => `${x.exposure} ${x.n} 人／${x.meanAbsError}`).join('、')}。`);
  }
  lines.push('');

  // ---- 表三：AI 選人合理性 ----
  lines.push('## 表三：AI 選人合理性（與真實最佳人選的平均順位差，0＝每次都選當時最佳）');
  lines.push('');
  lines.push('| 選秀年 | 平均順位差 | 當屆最差 3 隊（平均順位差） |');
  lines.push('| --- | --- | --- |');
  for (const r of seasons) {
    const a = r.draft.aiPickSanity;
    lines.push(`| ${r.draft.draftYear} | ${a.meanPickDistance} | ${a.worstTeams.map((t) => `${t.teamId} ${t.meanDistance}`).join('、')} |`);
  }
  if (aggregate?.aiPickMeanDistance10Seasons !== undefined) {
    lines.push('');
    lines.push(`10 季平均順位差：${aggregate.aiPickMeanDistance10Seasons}。`);
  }
  if (aggregate?.aiPickWorstTeams10Seasons && aggregate.aiPickWorstTeams10Seasons.length > 0) {
    lines.push(`10 季最差 5 隊：${aggregate.aiPickWorstTeams10Seasons.map((t) => `${t.teamId} ${t.meanDistance}（${t.seasons} 季）`).join('、')}。`);
  }
  lines.push('');

  // ---- 表四：樂透結果 ----
  lines.push('## 表四：樂透結果（10 年來每個種子拿到狀元的次數）');
  lines.push('');
  lines.push('| 種子（戰績由差到好） | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  const counts = aggregate?.lotteryFirstPickSeeds10Seasons ?? {};
  const row = Array.from({ length: 14 }, (_, i) => counts[String(i + 1)] ?? counts[i + 1] ?? 0);
  lines.push(`| 狀元次數 | ${row.join(' | ')} |`);
  lines.push('');
  lines.push('| 選秀年 | 狀元種子 | 狀元球隊 | 前 4 順位球隊 |');
  lines.push('| --- | --- | --- | --- |');
  for (const r of seasons) {
    lines.push(`| ${r.draft.draftYear} | #${r.draft.lottery.firstPickSeed} | ${r.draft.lottery.firstPickTeamId} | ${r.draft.lottery.topFourTeamIds.join('、')} |`);
  }
  lines.push('');

  // ---- 表五：新秀合約 ----
  lines.push('## 表五：新秀合約（首輪）');
  lines.push('');
  lines.push('| 選秀年 | 薪資帽 | 首輪第 1 年總額 | 平均每隊第 1 年 | 平均每隊佔薪資帽比 | 首輪 4 年總額 | 首輪簽約 | 次輪簽約 | 保留簽約權 | 選秀日 AI 交易 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of seasons) {
    const c = r.draft.rookieContracts;
    lines.push(
      `| ${r.draft.draftYear} | ${usdM(r.cap)} | ${usdM(c.round1Year1Total)} | ${usdM(c.round1Year1Total / Math.max(1, c.round1Signed))} | ${c.round1Year1AvgPerTeamPctOfCap}% | ${usdM(c.round1FourYearTotal)} | ${c.round1Signed} | ${c.round2Signed} | ${c.rightsHeld} | ${r.draft.aiDraftDayTrades} |`,
    );
  }
  if (aggregate?.rookieContracts10Seasons) {
    const rc = aggregate.rookieContracts10Seasons;
    lines.push('');
    lines.push(`10 季合計：首輪第 1 年總額 ${usdM(rc.round1Year1TotalUsd)}、4 年總額 ${usdM(rc.round1FourYearTotalUsd)}、首輪簽約 ${rc.round1Signed} 人、次輪簽約 ${rc.round2Signed} 人、保留簽約權 ${rc.rightsHeld} 人、選秀日 AI 交易 ${rc.aiDraftDayTrades} 筆。`);
  }
  lines.push('');

  // ---- 表六：階段 5 指標續列 ----
  lines.push('## 表六：階段 5 指標續列');
  lines.push('');
  lines.push('| 賽季 | 超稅隊數 | 低於最低薪資線隊數 | 補發隊數 | 補發總額 | AI 交易（季中＋休賽期） | 交易違規 | 明星留人 | 讓渡認領 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of seasons) {
    const shortTotal = r.offseason.shortfallDistributed.reduce((a, d) => a + d.total, 0);
    lines.push(
      `| ${r.season} | ${r.overTaxTeams.length} | ${r.belowFloorTeams.length} | ${r.offseason.shortfallDistributed.length} | ${usdM(shortTotal)} | ${r.trades.inSeason}＋${r.trades.offseason} | ${r.trades.validationsFailed} | ${r.offseason.starRetention.retained}/${r.offseason.starRetention.expiring} | ${r.waiverClaims} |`,
    );
  }
  if (aggregate) {
    lines.push('');
    lines.push(`10 季合計：平均超稅 ${aggregate.avgOverTaxTeams ?? '—'} 隊／季；補發 ${aggregate.shortfallDistributedTeams10Seasons ?? 0} 隊次、共 ${usdM(aggregate.shortfallDistributedTotalUsd ?? 0)}；AI 交易 ${((aggregate.tradesInSeason10Seasons ?? 0) + (aggregate.tradesOffseason10Seasons ?? 0))} 筆（季中 ${aggregate.tradesInSeason10Seasons ?? 0}＋休賽期 ${aggregate.tradesOffseason10Seasons ?? 0}）、違規 ${aggregate.tradesValidationsFailed10Seasons ?? 0} 項；明星留人 ${aggregate.starRetention10Seasons?.retained ?? 0}/${aggregate.starRetention10Seasons?.expiring ?? 0}（${aggregate.starRetention10Seasons?.rate ?? '—'}%）；讓渡認領 ${aggregate.waiverClaims10Seasons ?? 0} 人。`);
  }
  lines.push('');

  // ---- 表七：名單與存檔 ----
  lines.push('## 表七：名單逐日檢查與存檔大小');
  lines.push('');
  lines.push('| 賽季 | 檢查天數 | 違規天數 | 違規項數 | 開季檢查 | 違規總數 | 存檔 MB |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of seasons) {
    lines.push(`| ${r.season} | ${r.rosterDaily.daysChecked} | ${r.rosterDaily.violationDays} | ${r.rosterDaily.violations} | ${r.offseason.gateOk ? '通過' : '未通過'} | ${r.offseason.violations.length} | ${r.saveMB} |`);
  }
  if (aggregate) {
    lines.push('');
    lines.push(`10 季合計：逐日名單違規 ${aggregate.rosterDailyViolationDays10Seasons ?? 0} 天／${aggregate.rosterDailyViolations10Seasons ?? 0} 項；總違規 ${aggregate.totalViolations ?? 0} 項；最後一季存檔 ${aggregate.saveMBLastSeason ?? '—'} MB。`);
    if (aggregate.saveBreakdownMB) {
      lines.push('');
      lines.push('存檔拆解（最後一季，未壓縮口徑的各陣列 JSON 大小；實際存檔已壓縮，見上）：');
      lines.push('');
      lines.push('| 部分 | MB |');
      lines.push('| --- | --- |');
      for (const [key, value] of Object.entries(aggregate.saveBreakdownMB)) {
        lines.push(`| ${key} | ${value} |`);
      }
      const biggest = Object.entries(aggregate.saveBreakdownMB).sort((a, b) => b[1] - a[1])[0];
      if (biggest) {
        lines.push('');
        lines.push(`最大部分為 ${biggest[0]}（${biggest[1]} MB，未壓縮口徑）。階段 6b 已實施存檔壓縮（見 rollover.ts）：archivedGames 與 seasonHistory.playerSeasons 改緊湊陣列、各節比分只留近 2 季、history／transactions 只留近 3 季＋歷年冠軍／交易、舊選秀班夏季聯賽只留被選中者、draftPicks 不重複寫出；最後一季實際存檔 ${aggregate.saveMBLastSeason ?? '—'} MB（未壓縮 10.25 MB）。`);
      }
    }
  }
  lines.push('');
  return lines.join('\n');
}

function main(): void {
  const input = process.argv[2] ?? 'scripts/phase6-ten-season-results.json';
  const output = process.argv[3] ?? 'scripts/phase6-ten-season-tables.md';
  const data = JSON.parse(readFileSync(input, 'utf8')) as TenSeasonResults;
  writeFileSync(output, renderTenSeasonTables(data));
  console.log(`已寫入 ${output}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
