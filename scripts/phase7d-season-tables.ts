/**
 * 階段 7 第三輪修正（7d）：連跑統計表（由結果 JSON 產生）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7d-season-tables.ts [結果 JSON] [輸出 .md]
 * 預設輸入 scripts/phase7d-twenty-season-results.json，預設輸出 scripts/phase7d-twenty-season-tables.md。
 * 表一：逐季開局分布（均值／中位數／85+／90+、超稅隊數、補發隊數與金額、人口、存檔）；
 * 表二：每屆選秀 5 年後 85+／90+；表三：bust／steal／落選翻身；表四：目標達成檢查。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const input = process.argv[2] ?? 'scripts/phase7d-twenty-season-results.json';
const output = process.argv[3] ?? 'scripts/phase7d-twenty-season-tables.md';
const r = JSON.parse(readFileSync(input, 'utf8')) as any;
const rows = r.rows as any[];
const agg = r.aggregate;
const t = r.targets;

const money = (usd: number): string => `$${(usd / 1e6).toFixed(1)}M`;
const lines: string[] = [];
lines.push(`# 階段 7 第三輪修正（7d）${r.seasons} 季連跑統計表`);
lines.push('');
lines.push(`產生時間：${r.generatedAt}；種子 1–${r.seasons}；${r.seasons} 季（2026–${2026 + r.seasons - 1}）。開局（2026）均值 ${r.openingMean2026}、85+ ${rows[0]?.opening.n85Plus}、90+ ${rows[0]?.opening.n90Plus}（7d 開局在隊 453 人、無雙向合約；均值以在隊球員計）。`);
lines.push('');
lines.push('## 表一：逐季開局分布與經濟');
lines.push('');
lines.push('| 季 | 均值 | 中位數 | 85+ | 90+ | 超稅隊 | 補發隊數 | 補發金額 | 人口（有約／自由） | 存檔 |');
lines.push('|---|---|---|---|---|---|---|---|---|---|');
for (const row of rows) {
  lines.push(
    `| ${row.season} | ${row.opening.mean} | ${row.opening.median} | ${row.opening.n85Plus} | ${row.opening.n90Plus} | ${row.overTaxTeams.length} | ${row.shortfall.teams} | ${money(row.shortfall.totalUsd)} | ${row.population.total}（${row.population.rostered}／${row.population.freeAgents}） | ${row.saveMB} MB |`,
  );
}
lines.push('');
lines.push(`${r.seasons} 季合計補發 ${money(agg.shortfallTotalUsd)}（${agg.shortfallTeamsTotal} 隊次）；最終開季分布（${r.finalDistribution.season}）：均值 ${r.finalDistribution.mean}、85+ ${r.finalDistribution.n85Plus}、90+ ${r.finalDistribution.n90Plus}；最終存檔 ${r.finalSaveMB} MB。`);
lines.push('');
lines.push('## 表二：每屆選秀 5 年後 85+／90+');
lines.push('');
lines.push('| 屆 | 5 年後 85+ | 5 年後 90+ | 量測人數 |');
lines.push('|---|---|---|---|');
for (const c of agg.perClass5y) {
  lines.push(`| ${c.draftYear} | ${c.n85} | ${c.n90} | ${c.n} |`);
}
lines.push('');
lines.push(`每屆平均 5 年後 85+ ${agg.perClass5yAvg85} 人、90+ ${agg.perClass5yAvg90} 人。`);
lines.push('');
lines.push('## 表三：bust／steal／落選翻身（5 年後）');
lines.push('');
lines.push(`| 指標 | 分子／分母 | 比率 |`);
lines.push(`|---|---|---|`);
lines.push(`| bust（前 5 順位、5 年後 OVR < 75） | ${agg.bustTop5.bust}/${agg.bustTop5.n} | ${agg.bustTop5.rate}% |`);
lines.push(`| steal（15 順位以後、5 年後 ≥78；落選 ≥75） | ${agg.steal15Plus.steal}/${agg.steal15Plus.n} | ${agg.steal15Plus.rate}% |`);
lines.push(`| 落選 5 年後 ≥75 | ${agg.undrafted5y.reached75Plus}/${agg.undrafted5y.n} | ${agg.undrafted5y.rate}% |`);
lines.push('');
lines.push('## 表四：目標達成檢查');
lines.push('');
const check = (ok: boolean): string => (ok ? '達成' : '未達成');
lines.push(`| 目標 | 實測 | 結果 |`);
lines.push(`|---|---|---|`);
lines.push(`| 平均 OVR 每季與開局相差 1 以內 | ${t.meanOvrMin}–${t.meanOvrMax}（開局 ${r.openingMean2026}） | ${check(t.meanOvrWithin1OfOpening)} |`);
lines.push(`| 85+ 每季 40–65 人 | ${t.n85PlusMin}–${t.n85PlusMax} 人 | ${check(t.n85PlusAllWithin40_65)} |`);
lines.push(`| 90+ 每季至少 10 人 | 最低 ${t.n90PlusMin} 人 | ${check(t.n90PlusAllAtLeast10)} |`);
lines.push(`| 超稅隊平均約 4–8 隊 | 平均 ${t.overTaxAvg} 隊 | ${check(t.overTaxAvg4_8)} |`);
lines.push(`| 補最低薪資線 ${r.seasons} 季合計低於 5 億 | ${money(t.shortfallTotalUsd)} | ${check(t.shortfallTotalUnder500M)} |`);
lines.push(`| bust 15–30% | ${t.bustRate}% | ${check(t.bustWithin15_30)} |`);
lines.push('');
writeFileSync(output, lines.join('\n'));
console.log(`已寫入 ${output}`);
