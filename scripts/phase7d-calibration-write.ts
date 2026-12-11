/**
 * 階段 7 第三輪修正（7d）：把假說探針、生涯探針、20 季／30 季連跑與
 * 存檔量測結果寫入 scripts/calibration-results.json（供校準頁讀取）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7d-calibration-write.ts
 * 讀取 scripts/phase7d-hypothesis-probe-results.json、
 * scripts/phase7d-career-probe-v2.json、
 * scripts/phase7d-twenty-season-results.json（v2 最終版）、
 * scripts/phase7d-thirty-season-results.json、
 * scripts/phase7d-save-measure-results.json，寫入 phase7dHypothesis／
 * phase7dCareerProbe／phase7dGrowth20／phase7dGrowth30／phase7dRookies／
 * phase7dEconomy20／phase7dSave／phase7dNoTwoWay 八個鍵；其餘鍵原樣保留。
 */
import { readFileSync, writeFileSync } from 'node:fs';

function main(): void {
  const hyp = JSON.parse(readFileSync('scripts/phase7d-hypothesis-probe-results.json', 'utf-8')) as Record<string, any>;
  const career = JSON.parse(readFileSync('scripts/phase7d-career-probe-v2.json', 'utf-8')) as Record<string, any>;
  const twenty = JSON.parse(readFileSync('scripts/phase7d-twenty-season-results.json', 'utf-8')) as Record<string, any>;
  const thirty = JSON.parse(readFileSync('scripts/phase7d-thirty-season-results.json', 'utf-8')) as Record<string, any>;
  const save = JSON.parse(readFileSync('scripts/phase7d-save-measure-results.json', 'utf-8')) as Record<string, any>;
  const agg20 = twenty.aggregate as Record<string, any>;
  const agg30 = thirty.aggregate as Record<string, any>;
  const t20 = twenty.targets as Record<string, any>;
  const t30 = thirty.targets as Record<string, any>;
  const cal = JSON.parse(readFileSync('scripts/calibration-results.json', 'utf-8')) as Record<string, any>;
  const now = new Date().toISOString();

  cal.phase7dHypothesis = {
    source: 'scripts/phase7d-hypothesis-probe.ts（單一時間線 20 季，種子 1–20）',
    generatedAt: hyp.generatedAt,
    note: `panda 的推測「開局真實球員評分分布比遊戲生成的新秀長大後的分布還高，老球星退休後補不上」：${hyp.conclusion.verdict}。開局（2026，全真實球員）：均值 ${hyp.openingDistribution.mean}、85+ ${hyp.openingDistribution.n85Plus} 人（${hyp.openingDistribution.pct85Plus}%）、90+ ${hyp.openingDistribution.n90Plus} 人（${hyp.openingDistribution.pct90Plus}%）；第 15–20 季生成球員平均：均值 ${hyp.lateGeneratedAvgDistribution.mean}、85+ ${hyp.lateGeneratedAvgDistribution.pct85Plus}%、90+ ${hyp.lateGeneratedAvgDistribution.pct90Plus}%；每屆 5 年後平均 85+ ${hyp.conclusion.perClass5yAvg85Plus} 人、90+ ${hyp.conclusion.perClass5yAvg90Plus} 人（穩態需 ${hyp.conclusion.steadyStateNeedPerClass85Plus} 人／屆，供需比 ${hyp.conclusion.supplyDemandRatio85Plus}）；落選 5 年後 ≥75 為 ${hyp.undrafted5y.reached75Plus}/${hyp.undrafted5y.n}。`,
    keyNumbers: {
      verdict: hyp.conclusion.verdict,
      openingDistribution: hyp.openingDistribution,
      lateGeneratedAvgDistribution: hyp.lateGeneratedAvgDistribution,
      seasonDistributions: hyp.seasonDistributions,
      perClass5y: hyp.perClass5y,
      undrafted5y: hyp.undrafted5y,
    },
  };

  cal.phase7dCareerProbe = {
    source: 'scripts/phase7d-career-probe.ts（40 屆、30 分鐘、12 年生涯，v2 參數）',
    generatedAt: career.generatedAt,
    note: `生涯探針（每屆 70 人全取、12 年成長）：v2 每屆峰值 85+ ${career.perClass.peak85} 人、90+ ${career.perClass.peak90} 人、5 年後 85+ ${career.perClass.y5_85} 人、90+ ${career.perClass.y5_90} 人；bust（前 5 順位）${career.bustTop5Rate}%、steal（15 順位以後）${career.steal15PlusRate}%、落選 steal ${career.undraftedStealRate}%（探針給每人 30 分鐘，實測兌現約為探針的一半，見 phase7-design.md §11.12）。7c 基線：峰值 85+ 6.43 人、90+ 1.40 人；v1：10.83／3.63 人。`,
    keyNumbers: {
      classes: career.classes,
      perClass: career.perClass,
      bands: career.bands,
      bustTop5Rate: career.bustTop5Rate,
      steal15PlusRate: career.steal15PlusRate,
      undraftedStealRate: career.undraftedStealRate,
    },
  };

  const mean85First5 = agg20.n85PlusPerSeason.slice(0, 5).reduce((a: number, n: number) => a + n, 0) / 5;
  const mean85Last5 = agg20.n85PlusPerSeason.slice(-5).reduce((a: number, n: number) => a + n, 0) / 5;
  cal.phase7dGrowth20 = {
    source: 'scripts/phase7d-twenty-season-run.ts（種子 1–20，20 季，v2 最終參數）',
    generatedAt: twenty.generatedAt,
    note: `20 季目標：均值每季與開局（77.9）相差 1 以內、85+ 每季 40–65 人、90+ 每季 ≥10 人。實測：均值 ${t20.meanOvrMin}–${t20.meanOvrMax}（${t20.meanOvrWithin1OfOpening ? '達成' : '未達成'}）、85+ ${t20.n85PlusMin}–${t20.n85PlusMax} 人（${t20.n85PlusAllWithin40_65 ? '達成' : '未達成'}）、90+ 最低 ${t20.n90PlusMin} 人（${t20.n90PlusAllAtLeast10 ? '達成' : '未達成'}）。85+ 前 5 季平均 ${mean85First5.toFixed(1)} 人、後 5 季平均 ${mean85Last5.toFixed(1)} 人；終點（2046 開季）：均值 ${twenty.finalDistribution.mean}、85+ ${twenty.finalDistribution.n85Plus} 人、90+ ${twenty.finalDistribution.n90Plus} 人。`,
    keyNumbers: {
      openingMean: twenty.openingMean2026,
      meanOvrPerSeason: agg20.meanOvrPerSeason,
      n85PlusPerSeason: agg20.n85PlusPerSeason,
      n90PlusPerSeason: agg20.n90PlusPerSeason,
      finalDistribution: twenty.finalDistribution,
      targets: t20,
      mean85First5: Math.round(mean85First5 * 10) / 10,
      mean85Last5: Math.round(mean85Last5 * 10) / 10,
    },
  };

  cal.phase7dGrowth30 = {
    source: 'scripts/phase7d-season-run.ts 30（種子 1–30，30 季，v2 最終參數）',
    generatedAt: thirty.generatedAt,
    note: `30 季漂移檢查：均值 ${t30.meanOvrMin}–${t30.meanOvrMax}（開局 ${thirty.openingMean2026}）、85+ ${t30.n85PlusMin}–${t30.n85PlusMax} 人、90+ 最低 ${t30.n90PlusMin} 人；終點（${thirty.finalDistribution.season} 開季）：均值 ${thirty.finalDistribution.mean}、85+ ${thirty.finalDistribution.n85Plus} 人、90+ ${thirty.finalDistribution.n90Plus} 人。`,
    keyNumbers: {
      openingMean: thirty.openingMean2026,
      meanOvrPerSeason: agg30.meanOvrPerSeason,
      n85PlusPerSeason: agg30.n85PlusPerSeason,
      n90PlusPerSeason: agg30.n90PlusPerSeason,
      finalDistribution: thirty.finalDistribution,
      targets: t30,
    },
  };

  cal.phase7dRookies = {
    source: 'scripts/phase7d-twenty-season-run.ts（2027–2041 屆，5 年後量測）',
    generatedAt: twenty.generatedAt,
    note: `bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。20 季：bust ${agg20.bustTop5.bust}/${agg20.bustTop5.n}（${agg20.bustTop5.rate}%）、steal ${agg20.steal15Plus.rate}%（${agg20.steal15Plus.steal}/${agg20.steal15Plus.n}）、落選 5 年後 ≥75 為 ${agg20.undrafted5y.reached75Plus}/${agg20.undrafted5y.n}（${agg20.undrafted5y.rate}%）；每屆平均 5 年後 85+ ${agg20.perClass5yAvg85} 人、90+ ${agg20.perClass5yAvg90} 人。`,
    keyNumbers: {
      perClass5y: agg20.perClass5y,
      perClass5yAvg85: agg20.perClass5yAvg85,
      perClass5yAvg90: agg20.perClass5yAvg90,
      bustTop5: agg20.bustTop5,
      steal15Plus: agg20.steal15Plus,
      undrafted5y: agg20.undrafted5y,
    },
  };

  cal.phase7dEconomy20 = {
    source: 'scripts/phase7d-twenty-season-run.ts（種子 1–20，20 季）',
    generatedAt: twenty.generatedAt,
    note: `超稅隊數逐季：${agg20.overTaxPerSeason.join('／')} 隊，平均 ${agg20.avgOverTaxTeams} 隊／季（目標大約 4–8）。補最低薪資線 20 季合計 $${(agg20.shortfallTotalUsd / 1e6).toFixed(1)}M（${agg20.shortfallTeamsTotal} 隊次，目標 < $500M）。7c 為超稅均值 4.2 隊／季、補發 $1,733.2M。`,
    keyNumbers: {
      overTaxPerSeason: agg20.overTaxPerSeason,
      avgOverTaxTeams: agg20.avgOverTaxTeams,
      shortfallPerSeason: agg20.shortfallPerSeason,
      shortfallTeamsTotal: agg20.shortfallTeamsTotal,
      shortfallTotalUsd: agg20.shortfallTotalUsd,
    },
  };

  const saveRows = save.rows as Array<{ afterSeason: number; totalMB: number; sectionsMB: Record<string, number> }>;
  const save10 = saveRows.find((r) => r.afterSeason === 2035) ?? saveRows[Math.min(10, saveRows.length - 1)];
  const save20 = saveRows[saveRows.length - 1]!;
  cal.phase7dSave = {
    source: 'scripts/phase7d-save-measure.ts（種子 1–10，10 季，v2 參數＋7d 摘要壓縮）',
    generatedAt: save.generatedAt,
    note: `7d 摘要壓縮：超過 3 季以前的逐場比賽 pack 成每季一條摘要字串（隊伍＋比分），以 archivedGamesSummary 寫出；最近 3 季維持元組。10 季存檔 ${save10?.totalMB ?? 0} MB（目標 < 6 MB）；20 季存檔 ${twenty.finalSaveMB} MB（目標 < 8 MB，連跑實測）；50 季估算見 phase7-design.md §11.12（以 20 季 7.58 MB → 30 季 9.97 MB（每季約 +0.24 MB）線性外推）。球員生涯數據（seasonHistory）與歷史紀錄完整保留。`,
    keyNumbers: {
      saveMBPerSeason: saveRows.map((r) => ({ season: r.afterSeason, saveMB: r.totalMB })),
      saveMB10Seasons: save10?.totalMB ?? 0,
      saveMB20Seasons: twenty.finalSaveMB,
      sectionsMBLastMeasured: save20?.sectionsMB ?? {},
    },
  };

  cal.phase7dNoTwoWay = {
    source: 'scripts/assemble.ts＋scripts/apply-contracts.ts（2026-12-11 重產）＋ scripts/phase7d-twenty-season-run.ts',
    generatedAt: now,
    note: '設計決定是「不做雙向合約」。開局資料：舊雙向 90 人中 15 人遞補為標準底薪合約（1 年、按年資取底薪表）、75 人改為自由球員（另 3 名具真實標準合約者 Nance／Vukcevic／Baba Miller 恢復回隊）；在隊 528→453 人、自由球員池 36→111 人、G League 池 21 人不變、總計 585 人不變；在隊薪資總額 $5,832,837,744（遊戲薪資較舊制 +$41,218,000＝15 名遞補底薪合計）；27 隊 15 人、MIL／LAC／WAS 16 人（開季強制裁員各裁 1 人）。20 季連跑：總違規 0、逐日名單違規 0 天。',
    keyNumbers: {
      openingInTeam: 453,
      openingFreeAgents: 111,
      openingGLeague: 21,
      openingTotal: 585,
      promotedStandard: 15,
      demotedToFreeAgent: 75,
      restoredToTeam: 3,
      overStandardRoster: ['LAC', 'MIL', 'WAS'],
      totalPayrollUsd: 5832837744,
      totalViolations20Seasons: twenty.aggregate.totalViolations,
    },
  };

  cal.generatedAt = now;
  writeFileSync('scripts/calibration-results.json', JSON.stringify(cal, null, 2));
  console.log('已寫入 phase7dHypothesis／phase7dCareerProbe／phase7dGrowth20／phase7dGrowth30／phase7dRookies／phase7dEconomy20／phase7dSave／phase7dNoTwoWay');
}

main();
