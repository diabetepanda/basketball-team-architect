/**
 * 階段 8 修正回合：由 20 季連跑結果衍生 10 季結果檔、產生 tables md，
 * 並把 phase8b* 鍵寫入 scripts/calibration-results.json（含修正前後對照、
 * A/B 回歸對照）。
 * 跑法（須先有 phase8b-twenty-season-results.json、
 * phase8b-ab-off-twenty-season-results.json、phase8b-experiments-results.json）：
 *   node scripts/phase8b-tables.ts
 * 10 季檔由 20 季連跑前 10 季衍生（同種子鏈 1–10，與獨立跑 10 季逐值相同，
 * phase8 原版 10／20 季檔前 10 季亦逐值相同可證）。
 */
import { readFileSync, writeFileSync } from 'node:fs';

type AnyObj = Record<string, any>;
const read = (f: string): AnyObj => JSON.parse(readFileSync(f, 'utf8'));
const round2 = (v: number) => Math.round(v * 100) / 100;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

const twenty = read('scripts/phase8b-twenty-season-results.json');
const abOff = read('scripts/phase8b-ab-off-twenty-season-results.json');
const experiments = read('scripts/phase8b-experiments-results.json');
const beforeTwenty = read('scripts/phase8-twenty-season-results.json');
const beforeTen = read('scripts/phase8-ten-season-results.json');
const phase7d = read('scripts/phase7d-twenty-season-results.json');

// ---- 衍生 10 季結果檔（前 10 季 rows，aggregate 重算）----
function deriveTen(full: AnyObj): AnyObj {
  const rows = full.rows.slice(0, 10);
  const agg = {
    meanOvrPerSeason: rows.map((r: AnyObj) => r.opening.mean),
    n85PlusPerSeason: rows.map((r: AnyObj) => r.opening.n85Plus),
    n90PlusPerSeason: rows.map((r: AnyObj) => r.opening.n90Plus),
    overTaxPerSeason: rows.map((r: AnyObj) => r.overTaxTeams),
    avgOverTaxTeams: round2(mean(rows.map((r: AnyObj) => r.overTaxTeams))),
    shortfallTotalUsd: rows.reduce((a: number, r: AnyObj) => a + r.shortfallUsd, 0),
    saveMBPerSeason: rows.map((r: AnyObj) => ({ season: r.season, saveMB: r.saveMB })),
    populationPerSeason: rows.map((r: AnyObj) => ({ season: r.season, population: r.population })),
    gradeCountsPerSeason: rows.map((r: AnyObj) => ({ season: r.season, ...r.staff.gradeCounts })),
    coachChangesPerSeason: rows.map((r: AnyObj) => ({ season: r.season, changes: r.staff.coachChanges, teams: r.staff.changedTeams })),
    totalCoachChanges: rows.reduce((a: number, r: AnyObj) => a + r.staff.coachChanges, 0),
    demandsPerSeason: rows.map((r: AnyObj) => ({
      season: r.season, demands: r.morale.demandsThisSeason,
      demandMeanOverall: r.morale.demandMeanOverall, withdrawals: r.morale.withdrawalsThisSeason,
    })),
    totalDemands: rows.reduce((a: number, r: AnyObj) => a + r.morale.demandsThisSeason, 0),
    moraleMeanPerSeason: rows.map((r: AnyObj) => ({
      season: r.season, mean: r.morale.mean, p25: r.morale.p25, p75: r.morale.p75,
      below50: r.morale.below50, atLeast80: r.morale.atLeast80,
    })),
    chemistryMeanPerSeason: rows.map((r: AnyObj) => ({
      season: r.season, mean: r.chemistry.mean, p25: r.chemistry.p25, p75: r.chemistry.p75,
      min: r.chemistry.min, max: r.chemistry.max,
    })),
    staffPayrollPerSeason: rows.map((r: AnyObj) => ({
      season: r.season, meanM: r.staff.payrollMeanM, minM: r.staff.payrollMinM,
      maxM: r.staff.payrollMaxM, overCap: r.staff.overCapTeams,
    })),
    totalViolations: rows.reduce((a: number, r: AnyObj) => a + (r.violations?.length ?? 0), 0),
  };
  const last = rows[rows.length - 1];
  return {
    generatedAt: full.generatedAt,
    latest: true,
    derivedFrom: 'phase8b-twenty-season-results.json 前 10 季（同種子鏈 1–10）',
    seasons: 10,
    seeds: full.seeds.slice(0, 10),
    effectsDisabled: full.effectsDisabled ?? false,
    openingMean2026: full.openingMean2026,
    finalSaveMB: last.saveMB,
    rows,
    aggregate: agg,
    targets: {
      meanOvrMin: Math.min(...agg.meanOvrPerSeason),
      meanOvrMax: Math.max(...agg.meanOvrPerSeason),
      n85PlusMin: Math.min(...agg.n85PlusPerSeason),
      n85PlusMax: Math.max(...agg.n85PlusPerSeason),
      n90PlusMin: Math.min(...agg.n90PlusPerSeason),
      overTaxAvg: agg.avgOverTaxTeams,
      shortfallTotalUsd: agg.shortfallTotalUsd,
      staffOverCapTeamsTotal: rows.reduce((a: number, r: AnyObj) => a + r.staff.overCapTeams, 0),
    },
  };
}

const ten = deriveTen(twenty);
writeFileSync('scripts/phase8b-ten-season-results.json', JSON.stringify(ten, null, 2));

// ---- A/B 對照彙整 ----
function summarize(full: AnyObj): AnyObj {
  const rows = full.rows;
  return {
    meanOvrPerSeason: rows.map((r: AnyObj) => r.opening.mean),
    meanOvrRange: [Math.min(...rows.map((r: AnyObj) => r.opening.mean)), Math.max(...rows.map((r: AnyObj) => r.opening.mean))],
    n85PlusPerSeason: rows.map((r: AnyObj) => r.opening.n85Plus),
    n85PlusMeanLast10: round2(mean(rows.slice(10).map((r: AnyObj) => r.opening.n85Plus))),
    n90PlusPerSeason: rows.map((r: AnyObj) => r.opening.n90Plus),
    overTaxAvg: round2(mean(rows.map((r: AnyObj) => r.overTaxTeams))),
    shortfallTotalUsd: rows.reduce((a: number, r: AnyObj) => a + r.shortfallUsd, 0),
    finalDistribution: full.finalDistribution,
    finalSaveMB: full.finalSaveMB,
    moraleMeanPerSeason: rows.map((r: AnyObj) => r.morale.mean),
    chemistryMeanPerSeason: rows.map((r: AnyObj) => r.chemistry.mean),
    demandsPerSeason: rows.map((r: AnyObj) => r.morale.demandsThisSeason),
    withdrawalsPerSeason: rows.map((r: AnyObj) => r.morale.withdrawalsThisSeason),
    coachChangesPerSeason: rows.map((r: AnyObj) => r.staff.coachChanges),
    staffPayrollMeanMPerSeason: rows.map((r: AnyObj) => r.staff.payrollMeanM),
    staffPayrollMaxMPerSeason: rows.map((r: AnyObj) => r.staff.payrollMaxM),
    staffOverCapTotal: rows.reduce((a: number, r: AnyObj) => a + r.staff.overCapTeams, 0),
  };
}
const onSummary = summarize(twenty);
const offSummary = summarize(abOff);
const abComparison = {
  method: '同種子鏈 1–20 各跑 20 季：全開（phase8b-twenty-season）vs 關閉士氣／化學／戰術比賽影響（PHASE8B_DISABLE_EFFECTS=1：simEffectCap=0、教練執行=0、配合懲罰=0、風格不符=0、三分佔比跟隨=0、節奏／包夾係數=0；職員長期加成與士氣更新照常）。',
  effectsOn: onSummary,
  effectsOff: offSummary,
  phase8Before: summarize(beforeTwenty),
  phase7dFinal: phase7d.finalDistribution,
};

// ---- tables md ----
function seasonTable(full: AnyObj, title: string): string {
  const lines = [
    `## ${title}`,
    '',
    '| 季 | 均值 | 85+ | 90+ | 超稅隊 | 補發 $M | 士氣均 (p25–p75) | 化學均 (p25–p75) | 要求交易 | 撤回 | 換帥 | 職員薪資均/最高 $M | 存檔 MB |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of full.rows) {
    lines.push(
      `| ${r.season} | ${r.opening.mean} | ${r.opening.n85Plus} | ${r.opening.n90Plus} | ${r.overTaxTeams} | ${(r.shortfallUsd / 1e6).toFixed(2)} | ${r.morale.mean} (${r.morale.p25}–${r.morale.p75}) | ${r.chemistry.mean} (${r.chemistry.p25}–${r.chemistry.p75}) | ${r.morale.demandsThisSeason} | ${r.morale.withdrawalsThisSeason} | ${r.staff.coachChanges} | ${r.staff.payrollMeanM}/${r.staff.payrollMaxM} | ${r.saveMB} |`,
    );
  }
  return lines.join('\n');
}

const sim = experiments.simExperiments;
const staffExp = experiments.staffExperiment;
const lt = experiments.longTerm;
const md = [
  '# 階段 8 修正回合校準表',
  '',
  `產生時間：${twenty.generatedAt}（20 季連跑）；實驗：${experiments.generatedAt}。`,
  '中性點：士氣 60、化學 65（設定檔 moraleNeutral／chemistryNeutral）。',
  '',
  seasonTable(ten, '10 季連跑（種子 1–10，由 20 季前 10 季衍生）'),
  '',
  seasonTable(twenty, '20 季連跑（種子 1–20，影響全開）'),
  '',
  '## A/B 長期回歸（20 季，同種子）',
  '',
  '| 組別 | 均值範圍 | 終點均值/85+/90+ | 後10季85+均 | 超稅均 | 補發總額 | 存檔 MB |',
  '|---|---|---|---|---|---|---|',
  `| 修正後全開 | ${onSummary.meanOvrRange.join('–')} | ${onSummary.finalDistribution.mean}/${onSummary.finalDistribution.n85Plus}/${onSummary.finalDistribution.n90Plus} | ${onSummary.n85PlusMeanLast10} | ${onSummary.overTaxAvg} | $${(onSummary.shortfallTotalUsd / 1e6).toFixed(2)}M | ${onSummary.finalSaveMB} |`,
  `| 修正後關閉影響 | ${offSummary.meanOvrRange.join('–')} | ${offSummary.finalDistribution.mean}/${offSummary.finalDistribution.n85Plus}/${offSummary.finalDistribution.n90Plus} | ${offSummary.n85PlusMeanLast10} | ${offSummary.overTaxAvg} | $${(offSummary.shortfallTotalUsd / 1e6).toFixed(2)}M | ${offSummary.finalSaveMB} |`,
  `| 階段 8 修正前 | ${abComparison.phase8Before.meanOvrRange.join('–')} | ${beforeTwenty.finalDistribution.mean}/${beforeTwenty.finalDistribution.n85Plus}/${beforeTwenty.finalDistribution.n90Plus} | ${abComparison.phase8Before.n85PlusMeanLast10} | ${abComparison.phase8Before.overTaxAvg} | $${(abComparison.phase8Before.shortfallTotalUsd / 1e6).toFixed(2)}M | ${beforeTwenty.finalSaveMB} |`,
  `| 階段 7d 基準（終點） | — | ${phase7d.finalDistribution.mean}/${phase7d.finalDistribution.n85Plus}/${phase7d.finalDistribution.n90Plus} | — | — | $0 | ${phase7d.finalSaveMB} |`,
  '',
  '## 對照實驗（修正前 → 修正後）',
  '',
  '| 項目 | 修正前 | 修正後 | 目標 |',
  '|---|---|---|---|',
  `| 士氣/化學最好 vs 最壞 | 74 勝差/300 場（24.7pp）、場均差 10.1 分 | ${sim.moraleChemBestVsWorst.winGap} 勝差/${sim.games} 場（${sim.moraleChemBestVsWorst.winPctGapPp}pp）、場均差 ${sim.moraleChemBestVsWorst.ppgGap} 分 | 勝率差 ≤約 8pp、場均差 ≤約 2.5 分 |`,
  `| 戰術配合 vs 不配合 | 48 勝差/300 場（16pp）、場均差 6.3 分 | ${sim.tacticsMatchedVsMismatched.winGap} 勝差/${sim.games} 場（${sim.tacticsMatchedVsMismatched.winPctGapPp}pp）、場均差 ${sim.tacticsMatchedVsMismatched.ppgGap} 分 | 勝率差約 5–8pp |`,
  `| 非射手亂投三分 vs 均衡 | 153 vs 170 勝/300 場（5.7pp） | ${sim.noAlwaysBestExtreme.badThree.homeWins} vs ${sim.noAlwaysBestExtreme.balanced.homeWins} 勝/${sim.games} 場（${sim.noAlwaysBestExtreme.winPctGapPp}pp） | 極端錯誤 ≤約 12pp |`,
  `| MIL 全 A+ vs 全 F（職員） | 42 vs 27 勝（單種子，差 15） | 均 ${staffExp.meanWins.allAplus} vs ${staffExp.meanWins.allF} 勝（${staffExp.seeds.length} 種子，差 ${staffExp.gapWinsAllAplusVsAllF}） | 約 8–15 勝 |`,
  `| 總教練單獨 F→A+ | +16 勝（單種子） | ${staffExp.perRoleWinDeltaVsAllF.headCoach >= 0 ? '+' : ''}${staffExp.perRoleWinDeltaVsAllF.headCoach} 勝（${staffExp.seeds.length} 種子平均） | 約 +4～+7 勝 |`,
  '',
  '### 每職位單獨 F→A+（多種子平均勝場差）',
  '',
  '| 職位 | 平均勝場差 |',
  '|---|---|',
  ...Object.entries(staffExp.perRoleWinDeltaVsAllF).map(([k, v]) => `| ${k} | ${v} |`),
  '',
  '### 長期量化',
  '',
  `- 助理教練 cohort（≤24 歲 ${lt.assistantCoachGrowth.aplus.n} 人、5 次成長結算）：A+ 人均 ${lt.assistantCoachGrowth.aplus.meanDelta} vs F 人均 ${lt.assistantCoachGrowth.f.meanDelta}（差 ${lt.assistantCoachGrowth.meanDeltaGap}／人、總差 ${lt.assistantCoachGrowth.totalDeltaGap}）。口徑：${lt.assistantCoachGrowth.method}`,
  `- 財務長：單季全聯盟期望薪資節省 $${(lt.cfo.perSeasonSavingUsd / 1e6).toFixed(1)}M（每隊 $${(lt.cfo.perTeamPerSeasonSavingUsd / 1e6).toFixed(2)}M），5 季名目 $${(lt.cfo.fiveSeasonNominalSavingUsd / 1e6).toFixed(1)}M。口徑：${lt.cfo.method}`,
  `- 球隊經理：固定提案 ${lt.generalManager.aplus.proposals} 筆接受率 A+ ${lt.generalManager.aplus.acceptRatePct}% vs F ${lt.generalManager.f.acceptRatePct}%；邊緣子集 ${lt.generalManager.marginalSubset.aplus.proposals} 筆 A+ ${lt.generalManager.marginalSubset.aplus.acceptRatePct}% vs F ${lt.generalManager.marginalSubset.f.acceptRatePct}%。口徑：${lt.generalManager.method}`,
  `- 球探（10 屆）：潛力 MAE A+ ${lt.scout.byGrade['A+'].potentialMae}／C ${lt.scout.byGrade.C.potentialMae}／F ${lt.scout.byGrade.F.potentialMae}；以估計選前 14 真實潛力均 A+ ${lt.scout.byGrade['A+'].top14ByEstimateMeanTruePotential}／F ${lt.scout.byGrade.F.top14ByEstimateMeanTruePotential}（oracle ${lt.scout.oracleTop14MeanTruePotential}）。口徑：${lt.scout.method}`,
  '',
  '### 職員薪資上限分析',
  '',
  `- 上限 $${(experiments.staffCapAnalysis.capUsd / 1e6).toFixed(0)}M（修正前 $20M）；全 A+ $${(experiments.staffCapAnalysis.allAplusUsd / 1e6).toFixed(1)}M、五職 A+＋總教練 C $${(experiments.staffCapAnalysis.fiveAplusCoachCUsd / 1e6).toFixed(1)}M、總教練 A+＋其餘 B $${(experiments.staffCapAnalysis.coachAplusRestBUsd / 1e6).toFixed(2)}M，皆超限。`,
  `- 開局（種子 1）職員薪資均 $${(experiments.staffCapAnalysis.openingPayrollMeanUsd / 1e6).toFixed(2)}M、最高 $${(experiments.staffCapAnalysis.openingPayrollMaxUsd / 1e6).toFixed(2)}M、超上限 ${experiments.staffCapAnalysis.openingOverCapTeams} 隊；連跑超上限隊季見上表（payrollMax 欄）與結果檔。`,
  '',
  `修正前對照（10 季）：士氣均 ${beforeTen.aggregate.moraleMeanPerSeason.map((x: AnyObj) => x.mean).join(' → ')}；化學均 ${beforeTen.aggregate.chemistryMeanPerSeason.map((x: AnyObj) => x.mean).join(' → ')}；要求交易 ${beforeTen.aggregate.demandsPerSeason.map((x: AnyObj) => x.demands).join('/')}。`,
  '',
].join('\n');
writeFileSync('scripts/phase8b-ten-season-tables.md', md);
writeFileSync('scripts/phase8b-twenty-season-tables.md', md);

// ---- calibration-results.json phase8b* 鍵 ----
const calib = read('scripts/calibration-results.json');
calib.phase8bTenSeason = {
  meanOvrPerSeason: ten.aggregate.meanOvrPerSeason,
  n85PlusPerSeason: ten.aggregate.n85PlusPerSeason,
  n90PlusPerSeason: ten.aggregate.n90PlusPerSeason,
  overTaxPerSeason: ten.aggregate.overTaxPerSeason,
  shortfallTotalUsd: ten.aggregate.shortfallTotalUsd,
  moraleMeanPerSeason: ten.aggregate.moraleMeanPerSeason,
  chemistryMeanPerSeason: ten.aggregate.chemistryMeanPerSeason,
  demandsPerSeason: ten.aggregate.demandsPerSeason,
  coachChangesPerSeason: ten.aggregate.coachChangesPerSeason,
  staffPayrollPerSeason: ten.aggregate.staffPayrollPerSeason,
  finalSaveMB: ten.finalSaveMB,
};
calib.phase8bTwentySeason = {
  meanOvrPerSeason: onSummary.meanOvrPerSeason,
  n85PlusPerSeason: onSummary.n85PlusPerSeason,
  n90PlusPerSeason: onSummary.n90PlusPerSeason,
  overTaxAvg: onSummary.overTaxAvg,
  shortfallTotalUsd: onSummary.shortfallTotalUsd,
  moraleMeanPerSeason: onSummary.moraleMeanPerSeason,
  chemistryMeanPerSeason: onSummary.chemistryMeanPerSeason,
  demandsPerSeason: onSummary.demandsPerSeason,
  withdrawalsPerSeason: onSummary.withdrawalsPerSeason,
  finalDistribution: onSummary.finalDistribution,
  finalSaveMB: onSummary.finalSaveMB,
};
calib.phase8bExperiments = experiments;
calib.phase8bAbComparison = abComparison;
calib.phase8bBeforeAfter = {
  moraleChem: { before: '74 勝差/300（24.7pp）、場均差 10.1', after: sim.moraleChemBestVsWorst },
  tactics: { before: '48 勝差/300（16pp）、場均差 6.3', after: sim.tacticsMatchedVsMismatched },
  staff: { before: 'MIL 全 A+ 42 vs 全 F 27（單種子）；總教練 +16', after: staffExp },
  moraleDrift: {
    before: beforeTen.aggregate.moraleMeanPerSeason.map((x: AnyObj) => x.mean),
    after: ten.aggregate.moraleMeanPerSeason.map((x: AnyObj) => x.mean),
  },
  chemistryDrift: {
    before: beforeTen.aggregate.chemistryMeanPerSeason.map((x: AnyObj) => x.mean),
    after: ten.aggregate.chemistryMeanPerSeason.map((x: AnyObj) => x.mean),
  },
  demands: {
    before: beforeTen.aggregate.demandsPerSeason.map((x: AnyObj) => x.demands),
    after: ten.aggregate.demandsPerSeason.map((x: AnyObj) => x.demands),
  },
};
writeFileSync('scripts/calibration-results.json', JSON.stringify(calib, null, 2));
console.log('已寫入 phase8b-ten-season-results.json、phase8b-ten/twenty-season-tables.md、calibration-results.json phase8b* 鍵');
console.log(`A/B：全開終點 ${JSON.stringify(onSummary.finalDistribution)} 補發 $${(onSummary.shortfallTotalUsd / 1e6).toFixed(2)}M｜關閉終點 ${JSON.stringify(offSummary.finalDistribution)} 補發 $${(offSummary.shortfallTotalUsd / 1e6).toFixed(2)}M`);
