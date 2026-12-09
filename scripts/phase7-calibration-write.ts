/**
 * 階段 7：把十季連跑結果寫入 scripts/calibration-results.json（供校準頁讀取）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7-calibration-write.ts
 * 讀取 scripts/phase7-ten-season-results.json 與
 * scripts/phase7-training-probe-results.json，寫入 phase7Economy／
 * phase7Playoffs／phase7Injuries／phase7Growth／phase7Rookies／
 * phase7Training／phase7Exploits 七個鍵；其餘鍵原樣保留。
 */
import { readFileSync, writeFileSync } from 'node:fs';

function main(): void {
  const results = JSON.parse(readFileSync('scripts/phase7-ten-season-results.json', 'utf-8')) as Record<string, any>;
  const training = JSON.parse(readFileSync('scripts/phase7-training-probe-results.json', 'utf-8')) as Record<string, any>;
  const agg = results.aggregate as Record<string, any>;
  const cal = JSON.parse(readFileSync('scripts/calibration-results.json', 'utf-8')) as Record<string, any>;
  const now = new Date().toISOString();

  cal.phase7Economy = {
    source: 'scripts/phase7-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '階段 7 經濟調校收尾版：v3 補滿缺口均攤溢價＋收尾單張上限（max(期望薪資 ×1.5，全額中產），超過部分留給最低薪資線補發）。v1 薪資帽 7%→4% 證偽（補發僅 \$1,575M→\$1,345M，薪資中位數 10 年僅 ＋6%）；v2 管線修復後補發 \$908M；v3 補滿溢價後 \$119M，但 2035 年空間例外 14 張共 \$594.8M、平均 \$42.5M／張（底薪球員拿大約）；收尾加單張上限後單張最高 \$29.6M。明星留人收尾（2026-12-09，診斷見 scripts/phase7-star-retention-probe-results.json）：留人 75.3%→84.2%——超稅隊門檻改看季末 Overall（成長後掉到 83–84 的季末球星不再被誤擋，8 人）、重建隊球星留到 29 歲（28–29 歲當打球星，9 人）；傷病史計數修復（injuryHistoryCount 受傷時 ＋1）＋退休傷病加成 0.07→0.01（舊係數是計數恆為 0 時的死碼，未校準）。協調員最終收斂（2026-12-09）：成長側傷病史係數同為死碼——0.15／0.05 收為 0.02／0.01，否則生涯 5 傷者每季 −0.75 分、衰退 ×1.25；收斂後最終 10 季見 keyNumbers。未達標：補發 \$945M（目標 <\$300M），集中在 2033–2035（11／12／14 隊），主因是人才通縮（85+ 球星 58→29 人、均值 76.7→74.5）使後期薪資總量追不上薪資帽，滿編 15 人球隊無法再簽人、只能領補發；下一步須校準人才管線，本階段不再迭代。',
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

  cal.phase7Playoffs = {
    source: 'scripts/phase7-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '季後賽系列賽勝率與奪冠分布，對照階段 3（20 季驗收 1v8 67.5%、2v7 75%、奪冠 1 種子 7 次；repeat-200：1v8 82.0%、2v7 74.8%）。',
    keyNumbers: {
      firstRoundWinRateByMatchup: agg.series10Seasons.firstRoundWinRateByMatchup,
      champions: agg.series10Seasons.champions,
      championSeeds: agg.series10Seasons.championSeeds,
      phase3Reference: agg.series10Seasons.phase3Reference,
    },
  };

  cal.phase7Injuries = {
    source: 'scripts/phase7-ten-season-run.ts（種子 1–10，10 季）＋ scripts/phase7-injury-probe.ts（單季探針）',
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

  cal.phase7Growth = {
    source: 'scripts/phase7-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '成長：各年齡層平均單季 Overall 變化、聯盟 OVR 前 10 名逐季、10 年後能力分布 vs 初始（初始名單中位數 75／均值約 77）。',
    keyNumbers: {
      byAge: agg.growth10Seasons.byAge,
      initialOverallDist: agg.growth10Seasons.initialOverallDist,
      finalOverallDist: agg.growth10Seasons.finalOverallDist,
      rosteredMeanPerSeason: agg.growth10Seasons.rosteredMeanPerSeason,
    },
  };

  cal.phase7Rookies = {
    source: 'scripts/phase7-ten-season-run.ts（種子 1–10，10 季；2027–2031 屆，5 年後量測）',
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

  cal.phase7Training = {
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

  cal.phase7Exploits = {
    source: 'tests/phase7-exploits.test.ts',
    generatedAt: now,
    passed: '6/6',
    note: '階段 7 漏洞測試（任務書第七節第 4 項）：(a) 高強度訓練套利、(b) 坐板凳壓合約、(c) 賣受傷球員估價、(d) 讀檔重抽決定性。',
    items: [
      { id: 'a', name: '高強度訓練不是永遠最划算', result: 'pass', keyNumbers: { growthHigh: training.growthAvgDeltaPerSeason.high.avgDelta, growthNormal: training.growthAvgDeltaPerSeason.normal.avgDelta, incidentsHigh: training.injuryMonteCarlo82Games.high.incidentsPerPlayerSeason, incidentsNormal: training.injuryMonteCarlo82Games.normal.incidentsPerPlayerSeason } },
      { id: 'b', name: '坐板凳成長明顯較低；期望薪資只看能力、不看上場時間', result: 'pass', keyNumbers: { note: '先發 30 分鐘平均成長比板凳 0 分鐘高 1 分以上；同 Overall 同年齡，先發與板凳要價相同；壓合約只能透過壓低能力。' } },
      { id: 'c', name: '交易估價含傷病折扣', result: 'pass', keyNumbers: { currentMajorFactor: 0.85, majorHistoryFactorEach: 0.88, note: 'valuePlayer 經 talentValue 吃 injuryRiskFactor：當前受傷 ×0.85、每次重傷史 ×0.88。' } },
      { id: 'd', name: '讀檔重抽決定性', result: 'pass', keyNumbers: { note: '同一存檔讀回來、同一種子跑成長，Overall 與成長報告逐字相同；全 src/lib／src 程式碼（註解除外）無 Math.random。' } },
    ],
  };

  cal.phase7Retirements = {
    source: 'scripts/phase7-ten-season-run.ts（種子 1–10，10 季）',
    generatedAt: now,
    note: '退休：每季人數與平均年齡。24 歲以下自由球員不因低於輪替水準退休（v2 滲漏修復）。',
    keyNumbers: {
      total: agg.retirements10Seasons.total,
      avgAge: agg.retirements10Seasons.avgAge,
      perSeason: agg.retirements10Seasons.perSeason,
    },
  };

  cal.phase7Save = {
    source: 'scripts/phase7-ten-season-run.ts（種子 1–10，10 季）＋ src/lib/rollover.ts 階段 7 再壓縮',
    generatedAt: now,
    note: '存檔大小須 < 6 MB。階段 7 再壓縮：能力值元組＋場均／命中率重算＋topChanges 下標，10 季 7.19MB→約 5.9MB。',
    keyNumbers: {
      saveMBLastSeason: agg.saveMBLastSeason,
      saveBreakdownMB: agg.saveBreakdownMB,
    },
  };

  writeFileSync('scripts/calibration-results.json', JSON.stringify(cal, null, 2));
  console.log('寫入 scripts/calibration-results.json：新增 phase7Economy／phase7Playoffs／phase7Injuries／phase7Growth／phase7Rookies／phase7Training／phase7Exploits／phase7Retirements／phase7Save');
}

main();
