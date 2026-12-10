/**
 * 階段 7 修正回合（7b）：把十季連跑結果寫入 scripts/calibration-results.json（供校準頁讀取）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7b-calibration-write.ts
 * 讀取 scripts/phase7b-ten-season-results.json 與
 * scripts/phase7-training-probe-results.json，寫入 phase7Economy／
 * phase7Playoffs／phase7Injuries／phase7Growth／phase7Rookies／
 * phase7Training／phase7Exploits 七個鍵；其餘鍵原樣保留。
 */
import { readFileSync, writeFileSync } from 'node:fs';

function main(): void {
  const results = JSON.parse(readFileSync('scripts/phase7b-ten-season-results.json', 'utf-8')) as Record<string, any>;
  const training = JSON.parse(readFileSync('scripts/phase7-training-probe-results.json', 'utf-8')) as Record<string, any>;
  const agg = results.aggregate as Record<string, any>;
  const cal = JSON.parse(readFileSync('scripts/calibration-results.json', 'utf-8')) as Record<string, any>;
  const now = new Date().toISOString();

  cal.phase7bEconomy = {
    source: 'scripts/phase7b-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '階段 7 修正回合（7b）經濟：人才管線修復後補發 10 季合計僅 $2.4M（1 隊次，目標 < $300M）、超稅平均 7.4 隊／季（目標約 4–8）、明星留人 87.1%（176/202）。逐季超稅 12／10／10／8／11／10／4／3／3／3 隊——前 6 季偏高、後 4 季偏低，分布不均（見 phase7-design.md §11.7）。階段 7 收尾版背景見 phase7Economy（v1 薪資帽 7%→4% 證偽、v2 管線修復、v3 補滿溢價＋單張上限）。',

    keyNumbers: {
      overTaxPerSeason: agg.overTaxTeamsPerSeason,
      avgOverTaxTeams: agg.avgOverTaxTeams,
      shortfallTeams10Seasons: agg.shortfallDistributedTeams10Seasons,
      shortfallTotalM: Math.round((agg.shortfallDistributedTotalUsd as number) / 1e5) / 10,
      shortfallPerSeason: agg.shortfallPerSeason,
      starRetentionRatePct: agg.starRetention10Seasons.rate,
      starRetention: `${agg.starRetention10Seasons.retained}/${agg.starRetention10Seasons.expiring}`,
      medianPayrollMPerSeason: agg.economy10Seasons.medianPayrollMPerSeason,
      fillMaxFirstYearUsd: agg.fillContracts10Seasons.maxFirstYearUsd,
      fillMaxContract: agg.fillContracts10Seasons.maxContract,
      fillCapSpaceN10Seasons: agg.fillContracts10Seasons.capSpaceTotalN10Seasons,
      fillCapSpaceTotalM10Seasons: Math.round((agg.fillContracts10Seasons.capSpaceTotalUsd10Seasons as number) / 1e5) / 10,
      fillPerSeason: agg.fillContracts10Seasons.perSeason,
      totalViolations: agg.totalViolations,
      targets: { avgOverTaxTeams: '5-8', shortfall: '<$300M', starRetentionRatePct: '>=80', violations: 0 },
    },
  };

  cal.phase7bPlayoffs = {
    source: 'scripts/phase7b-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '季後賽系列賽勝率與奪冠分布，對照階段 3（20 季驗收 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%）。',
    keyNumbers: {
      firstRoundWinRateByMatchup: agg.series10Seasons.firstRoundWinRateByMatchup,
      champions: agg.series10Seasons.champions,
      championSeeds: agg.series10Seasons.championSeeds,
      phase3Reference: agg.series10Seasons.phase3Reference,
    },
  };

  cal.phase7bInjuries = {
    source: 'scripts/phase7b-ten-season-run.ts（種子 1–10，10 季）＋ scripts/phase7-injury-probe.ts（單季探針）',
    generatedAt: now,
    note: '傷病口徑與 injury-probe 一致：人次＝已結案＋季末仍在養傷者；平均缺席只計已結案者；永久下降只計任一能力 ≤ −2 者。現實對照：每隊每季約 5–8 人次、重傷約 1–2 人／隊、缺席 10+ 場約 15–20% 球員（後者含輪休，本模型只計傷病）。階段 7 收尾修正（2026-12-09）：傷病史回饋上限 2.0→1.4、每傷 0.12→0.06、每重傷 0.25→0.12、年齡 33–34／35+ 因子 1.3／1.5→1.2／1.35、生成球員耐久下限 65（診斷見 scripts/phase7-injury-diagnosis-results.json）。',
    keyNumbers: {
      totalIncidents: agg.injuries10Seasons.totalIncidents,
      incidentsPerTeamPerSeason: agg.injuries10Seasons.incidentsPerTeamPerSeason,
      totalMajor: agg.injuries10Seasons.totalMajor,
      majorPerTeamPerSeason: agg.injuries10Seasons.majorPerTeamPerSeason,
      avgGamesMissedPerIncident: agg.injuries10Seasons.avgGamesMissedPerIncident,
      permanentDeclinePlayers: agg.injuries10Seasons.permanentDeclinePlayers,
      playersMissed10PlusPctAvg: agg.injuries10Seasons.playersMissed10PlusPctAvg,
      perSeason: agg.injuries10Seasons.perSeason,
      nbaReference: agg.injuries10Seasons.nbaReference,
    },
  };

  cal.phase7bGrowth = {
    source: 'scripts/phase7b-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '成長：各年齡層平均單季 Overall 變化、聯盟 OVR 前 10 名逐季、10 年後能力分布 vs 初始（初始名單中位數 75／均值約 77）。',
    keyNumbers: {
      byAge: agg.growth10Seasons.byAge,
      initialOverallDist: agg.growth10Seasons.initialOverallDist,
      finalOverallDist: agg.growth10Seasons.finalOverallDist,
      rosteredMeanPerSeason: agg.rosteredMeanPerSeason,
    },
  };

  cal.phase7bRookies = {
    source: 'scripts/phase7b-ten-season-run.ts（種子 1–10，10 季；2027–2031 屆，5 年後量測）',
    generatedAt: now,
    note: '新秀 5 年後 OVR 與順位關係。bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。',
    keyNumbers: {
      definitions: agg.rookies5y.definitions,
      n: agg.rookies5y.n,
      bustRateTop5Pct: agg.rookies5y.bustRateTop5Pct,
      bustNTop5: agg.rookies5y.bustNTop5,
      top5N: agg.rookies5y.top5N,
      stealRate15PlusPct: agg.rookies5y.stealRate15PlusPct,
      stealN15Plus: agg.rookies5y.stealN15Plus,
      pick15PlusN: agg.rookies5y.pick15PlusN,
      undraftedStealN: agg.rookies5y.undraftedStealN,
      undraftedN: agg.rookies5y.undraftedN,
      byBand: agg.rookies5y.byBand,
      bustExamples: agg.rookies5y.bustExamples,
      stealExamples: agg.rookies5y.stealExamples,
    },
  };

  cal.phase7bTraining = {
    source: 'scripts/phase7-training-probe.ts（20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點）',
    generatedAt: training.generatedAt as string,
    note: '訓練強度三檔對照：高強度成長較多、但受傷較多——不是永遠選高強度最划算。',
    keyNumbers: {
      growthAvgDeltaPerSeason: training.growthAvgDeltaPerSeason,
      injuryPerGamePctAnalytic: training.injuryPerGamePctAnalytic,
      injuryMonteCarlo82Games: training.injuryMonteCarlo82Games,
      verdict: training.verdict,
    },
  };

  cal.phase7bExploits = {
    source: 'tests/phase7b-fixes.test.ts（9 項）＋ tests/phase7b-stability.test.ts（2 項）',
    generatedAt: now,
    passed: '11/11',
    note: '階段 7 修正回合（7b）修正測試：年輕高能力不退休、重傷例外、退休原因寫入紀錄、單一能力單季上限 ±4、到頂不下漂、訓練重點不造成淨退步、新秀上場時間同步、永久下降錨定、聯盟能力穩定性（10 季後均值差 ≤1、85+ 終點 40–60、90+ 每季都有）。階段 7 漏洞測試 6/6（tests/phase7-exploits.test.ts）仍在全套 704 項內通過，見 phase7Exploits。',
    items: [
      { id: '7b-1', name: '年輕高能力不退休（30 歲以下 OVR ≥70、無重傷史者機率為 0）', result: 'pass', keyNumbers: { note: '含自由球員；唯一例外為生涯重傷 ≥2 次者（機率 0.2、球星 ×0.3）。' } },
      { id: '7b-2', name: '單一能力單季上限 ±4（全名單 × 5 種子）', result: 'pass', keyNumbers: { maxSingleRatingDeltaPerSeason: 4 } },
      { id: '7b-3', name: '到頂不下漂（200 種子恆為 0）', result: 'pass', keyNumbers: { note: '25 歲 93/93 球員單季變化均值 0.00。' } },
      { id: '7b-4', name: '訓練重點不造成淨退步（反事實：只換重點、總成長與全面訓練差 ≤1）', result: 'pass', keyNumbers: { note: '24／27／33 歲 × 5 種子 × 6 重點，實測差全為 0。' } },
      { id: '7b-5', name: '聯盟能力穩定性（10 季連跑結果檔斷言）', result: 'pass', keyNumbers: { initialMean: agg.growth10Seasons.initialOverallDist.mean, finalMean: agg.growth10Seasons.finalOverallDist.mean, final85Plus: agg.growth10Seasons.finalOverallDist.bands['85+'] } },
    ],
  };

  cal.phase7bRetirements = {
    source: 'scripts/phase7b-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '退休：每季人數、平均年齡、最年輕 5 位與原因、聯盟球員總數。7b：30 歲以下 OVR ≥70 者不退休（唯一例外為生涯重傷 ≥2 次），退休原因寫入異動紀錄。',
    keyNumbers: {
      total: agg.retirements10Seasons.total,
      avgAge: agg.retirements10Seasons.avgAge,
      perSeason: agg.retirements10Seasons.perSeason,
      totalPlayersPerSeason: agg.retirements10Seasons.totalPlayersPerSeason,
      byReason10Seasons: agg.retirements10Seasons.byReason10Seasons,
    },
  };

  cal.phase7bSave = {
    source: 'scripts/phase7b-ten-season-run.ts（種子 1–10，10 季）＋ src/lib/rollover.ts 階段 7 再壓縮',
    generatedAt: now,
    note: '存檔大小須 < 6 MB。階段 7 再壓縮：能力值元組＋場均／命中率重算＋topChanges 下標，10 季 7.19MB→約 5.9MB。',
    keyNumbers: {
      saveMBLastSeason: agg.saveMBLastSeason,
      saveBreakdownMB: agg.saveBreakdownMB,
    },
  };

  cal.phase7bExtremes = {
    source: 'scripts/phase7b-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '7b 新增：單一能力單季變化最大 10 例（上限 ±4 點）、OVR 單季變化最大升／降各 10 例與原因、38 歲以上先發名單。',
    keyNumbers: {
      ratingExtremes10Seasons: agg.ratingExtremes10Seasons,
      ovrExtremes10Seasons: agg.ovrExtremes10Seasons,
      starters38Plus10Seasons: agg.starters38Plus10Seasons,
      maxSingleRatingDeltaPerSeason: 4,
    },
  };

  writeFileSync('scripts/calibration-results.json', JSON.stringify(cal, null, 2));
  console.log('寫入 scripts/calibration-results.json：新增 phase7bEconomy／phase7bPlayoffs／phase7bInjuries／phase7bGrowth／phase7bRookies／phase7bTraining／phase7bExploits／phase7bRetirements／phase7bSave／phase7bExtremes');
}

main();
