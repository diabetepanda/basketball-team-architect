/**
 * 階段 7 第二輪修正（7c）：把 10 季／20 季連跑與 100 季季後賽模擬結果寫入
 * scripts/calibration-results.json（供校準頁讀取）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7c-calibration-write.ts
 * 讀取 scripts/phase7c-ten-season-results.json、
 * scripts/phase7c-twenty-season-results.json、
 * scripts/phase7c-playoff-100-results.json，寫入 phase7cPopulation／
 * phase7cRookies／phase7cGrowth20／phase7cEconomy20／phase7cPlayoffs100／
 * phase7cCurry／phase7cSave／phase7cFixes 八個鍵；其餘鍵原樣保留。
 */
import { readFileSync, writeFileSync } from 'node:fs';

function main(): void {
  const ten = JSON.parse(readFileSync('scripts/phase7c-ten-season-results.json', 'utf-8')) as Record<string, any>;
  const twenty = JSON.parse(readFileSync('scripts/phase7c-twenty-season-results.json', 'utf-8')) as Record<string, any>;
  const playoff = JSON.parse(readFileSync('scripts/phase7c-playoff-100-results.json', 'utf-8')) as Record<string, any>;
  const agg10 = ten.aggregate as Record<string, any>;
  const agg20 = twenty.aggregate as Record<string, any>;
  const cal = JSON.parse(readFileSync('scripts/calibration-results.json', 'utf-8')) as Record<string, any>;
  const now = new Date().toISOString();

  const pop10 = agg10.population7c as Record<string, any>;
  const pop20 = agg20.population7c as Record<string, any>;
  cal.phase7cPopulation = {
    source: 'scripts/phase7c-ten-season-run.ts（種子 1–10，10 季）＋ scripts/phase7c-twenty-season-run.ts（種子 1–20，20 季）',
    generatedAt: now,
    note: `聯盟人口：7b 問題為 528→882 人（自由球員池無限累積）。7c 新增「長期無合約離開聯盟（海外）」：連續 1 季無約且 OVR<75 者 75% 離開、2 季達 95% 上限、連續 3 季無約且 OVR<72 者強制離開；簽約權持有者不計。第一版（門檻 2 季、45%）10 季實測 528→750，第二版（1 季、60%）實測 528→598、在約 580–600 企穩，仍高於目標帶，故第三版再加嚴至 75%（見 phase7-design.md §11.11）。10 季：開局 ${pop10.openingTotal} 人 → 終點 ${pop10.finalTotal} 人（目標帶 ${pop10.targetBand[0]}–${pop10.targetBand[1]} 人），新進 ${pop10.totalNewEntrants} 人、退休＋離開 ${pop10.totalRetired} 人（其中海外 ${pop10.totalOverseasLeft} 人）。20 季：開局 ${pop20.openingTotal} 人 → 終點 ${pop20.finalTotal} 人，新進 ${pop20.totalNewEntrants} 人、退休＋離開 ${pop20.totalRetired} 人（其中海外 ${pop20.totalOverseasLeft} 人）。`,
    keyNumbers: {
      openingTotal: pop10.openingTotal,
      targetBand: pop10.targetBand,
      tenSeason: { perSeason: pop10.perSeason, flowCheck: pop10.flowCheck, finalTotal: pop10.finalTotal },
      twentySeason: { perSeason: pop20.perSeason, flowCheck: pop20.flowCheck, finalTotal: pop20.finalTotal },
    },
  };

  const rk10 = agg10.rookies5y as Record<string, any>;
  const rk20 = agg20.rookies5y as Record<string, any>;
  cal.phase7cRookies = {
    source: 'scripts/phase7c-ten-season-run.ts（2027–2031 屆，5 年後量測）＋ scripts/phase7c-twenty-season-run.ts（2027–2036 屆，5 年後量測）',
    generatedAt: now,
    note: `bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。7b 前 5 順位 bust 0/23（修過頭）。7c 機制改為 bust 當季永久下修隱藏潛力上限（舊上限 −6 與現值 ＋1 取較小值；顯示用的 potential 不動），下修只對前 5 順位生效，bustChance 最終 0.08（生涯探針 24/300＝8.0%；第一版 0.15、不分順位時探針 43/300＝14.3%、10 季連跑 bust 衝到 37.5%，故回調並限定順位）。10 季：bust ${rk10.bustNTop5}/${rk10.top5N}（${rk10.bustRateTop5Pct}%）、steal ${rk10.stealRate15PlusPct}%、落選 steal ${rk10.undraftedStealN}/${rk10.undraftedN}。20 季：bust ${rk20.bustNTop5}/${rk20.top5N}（${rk20.bustRateTop5Pct}%）、steal ${rk20.stealRate15PlusPct}%、落選 steal ${rk20.undraftedStealN}/${rk20.undraftedN}。現實參考見 phase7-design.md §11.5（2015–2019 年前 5 順位粗估約 25–35% 水掉——不確定、未經逐人數據驗算）。`,
    keyNumbers: {
      definitions: rk10.definitions,
      tenSeason: {
        bustRateTop5Pct: rk10.bustRateTop5Pct, bustNTop5: rk10.bustNTop5, top5N: rk10.top5N,
        stealRate15PlusPct: rk10.stealRate15PlusPct, stealN15Plus: rk10.stealN15Plus, pick15PlusN: rk10.pick15PlusN,
        undraftedStealN: rk10.undraftedStealN, undraftedN: rk10.undraftedN, byBand: rk10.byBand,
        bustExamples: rk10.bustExamples, stealExamples: rk10.stealExamples,
      },
      twentySeason: {
        bustRateTop5Pct: rk20.bustRateTop5Pct, bustNTop5: rk20.bustNTop5, top5N: rk20.top5N,
        stealRate15PlusPct: rk20.stealRate15PlusPct, stealN15Plus: rk20.stealN15Plus, pick15PlusN: rk20.pick15PlusN,
        undraftedStealN: rk20.undraftedStealN, undraftedN: rk20.undraftedN, byBand: rk20.byBand,
      },
    },
  };

  const mean85First5 = (agg20.rosteredMeanPerSeason as Array<{ n85Plus: number }>).slice(0, 5).reduce((a, r) => a + r.n85Plus, 0) / 5;
  const mean85Last5 = (agg20.rosteredMeanPerSeason as Array<{ n85Plus: number }>).slice(-5).reduce((a, r) => a + r.n85Plus, 0) / 5;
  cal.phase7cGrowth20 = {
    source: 'scripts/phase7c-twenty-season-run.ts（種子 1–20，20 季）',
    generatedAt: now,
    note: `20 季後段：85+ 每季目標 40–65 人、90+ 每季至少 10 人、超稅每季大約 4–8 隊。85+ 前 5 季平均 ${mean85First5.toFixed(1)} 人、後 5 季平均 ${mean85Last5.toFixed(1)} 人；90+ 最低 ${(agg20.rosteredMeanPerSeason as Array<{ n90Plus: number }>).reduce((a, r) => Math.min(a, r.n90Plus), 99)} 人／季。7b 疑似結構原因（前 5 順位潛力均值 85.8、最高 89，幾無新秀能到 90+）見 phase7-design.md §11.11。`,
    keyNumbers: {
      rosteredMeanPerSeason: agg20.rosteredMeanPerSeason,
      initialOverallDist: agg20.growth20Seasons.initialOverallDist,
      finalOverallDist: agg20.growth20Seasons.finalOverallDist,
      finalTop10: agg20.growth20Seasons.finalTop10,
      mean85First5: Math.round(mean85First5 * 10) / 10,
      mean85Last5: Math.round(mean85Last5 * 10) / 10,
    },
  };

  cal.phase7cEconomy20 = {
    source: 'scripts/phase7c-twenty-season-run.ts（種子 1–20，20 季）',
    generatedAt: now,
    note: `超稅隊數逐季：${(agg20.overTaxTeamsPerSeason as number[]).join('／')} 隊，平均 ${agg20.avgOverTaxTeams} 隊／季（目標大約 4–8）。7b 為平均 7.4 隊／季、但後 4 季僅 3–4 隊、分布不均。`,
    keyNumbers: {
      overTaxPerSeason: agg20.overTaxTeamsPerSeason,
      avgOverTaxTeams: agg20.avgOverTaxTeams,
      avgBelowFloorTeams: agg20.avgBelowFloorTeams,
      medianPayrollMPerSeason: agg20.economy20Seasons.medianPayrollMPerSeason,
      totalViolations: agg20.totalViolations,
    },
  };

  const pooledWith = (playoff.groups as Record<string, any>).withInjuries.pooled as Record<string, any>;
  const pooledNo = (playoff.groups as Record<string, any>).noInjuries.pooled as Record<string, any>;
  cal.phase7cPlayoffs100 = {
    source: 'scripts/phase7c-playoff-100-run.ts（凍結例行賽種子 1–100，100 個不同例行賽季、每季每組各 1 次）',
    generatedAt: playoff.generatedAt as string,
    note: '7b 只凍結 2 個例行賽季、種子與實力倒掛佔一半，數字不能用；7c 改為 100 個不同的例行賽季、每季各跑一次。首輪高種子勝率（有傷病／無傷病）與實力排名勝率表見 keyNumbers；階段 3 目標（1v8 90–95%／2v7 85–90%／3v6 70–80%／4v5 50–60%）應以實力表檢驗。',
    keyNumbers: {
      config: playoff.config,
      firstRoundWithInjuries: pooledWith.firstRound,
      firstRoundNoInjuries: pooledNo.firstRound,
      firstRoundByStrengthWithInjuries: pooledWith.firstRoundByStrength,
      firstRoundByStrengthNoInjuries: pooledNo.firstRoundByStrength,
      seedChampionshipsWithInjuries: pooledWith.seedChampionships,
      seedChampionshipsNoInjuries: pooledNo.seedChampionships,
      comparisons: playoff.comparisons,
      injuriesWithInjuries: pooledWith.injuries,
      injuriesNoInjuries: pooledNo.injuries,
    },
  };

  cal.phase7cCurry = {
    source: 'scripts/phase7c-ten-season-run.ts（種子 1–10，10 季）＋ scripts/phase7c-twenty-season-run.ts（種子 1–20，20 季）',
    generatedAt: now,
    note: `Curry 逐季 OVR／目標上場時間／先發與否（defaultRotation 先發名單為準）。7c 十季：38 歲 95、39 歲 92、40 歲 89、41 歲 85、42 歲 81，皆為 GSW 先發，43 歲開季已退休（40 歲以上退休機率約 12% 擲中）。他在 40–42 歲時仍是隊內最佳 PG，AI 先發選擇不須修正；「40–42 歲先發」是能力仍夠先發、43 歲退休是退休擲骰，不是選擇錯誤（見 phase7-design.md §11.11.6）。`,
    keyNumbers: {
      tenSeason: agg10.curry7c,
      twentySeason: agg20.curry7c,
    },
  };

  cal.phase7cSave = {
    source: 'scripts/phase7c-ten-season-run.ts（種子 1–10，10 季）＋ scripts/phase7c-twenty-season-run.ts（種子 1–20，20 季）',
    generatedAt: now,
    note: `存檔大小 < 6 MB 是 10 季目標（階段 7）。10 季最後一季 ${agg10.saveMBLastSeason} MB；20 季最後一季 ${agg20.saveMBLastSeason} MB（隨 seasonHistory 與 archivedGames 每季約 +0.3 MB 線性成長，20 季數字如實回報、見 phase7-design.md §11.11.9）。`,
    keyNumbers: {
      saveMBLastSeason10: agg10.saveMBLastSeason,
      saveBreakdownMB10: agg10.saveBreakdownMB,
      saveMBLastSeason20: agg20.saveMBLastSeason,
      saveBreakdownMB20: agg20.saveBreakdownMB,
      saveMBPerSeason10: agg10.population7c.saveMBPerSeason,
      saveMBPerSeason20: agg20.population7c.saveMBPerSeason,
    },
  };

  cal.phase7cFixes = {
    source: 'tests/phase7c-fixes.test.ts（10 項）＋ tests/phase7c-stability.test.ts（5 項）＋ tests/draft-protection.test.ts（7c 新增 1 項）',
    generatedAt: now,
    passed: '16/16',
    note: '階段 7 第二輪修正（7c）修正測試：trade.ts 保護結算恢復可交易（順延合併／轉輪合併／轉輪退回舊做法三分支）、長期無合約離開聯盟（海外）機率與原因、未簽約季數計數、bust 永久下修潛力上限、新遊戲重置（newGameReset）、AI 雙向名額補滿、季後賽系列賽中傷癒歸隊；穩定性測試：10／20 季人口收斂進帶（峰值 ≤ 開局 +12%、後 4 季在 ±5% 內、終點在 ±5% 內；前兩季超過帶內是開局狀態的結構性暫態，見 §11.11.2）、bust 目標帶、20 季 85+／90+／超稅。另修 7b 遺留：VERSION 測試未隨收尾更新（fedb812 改 label 為「階段 7 修正回合」但測試仍斷言舊值）。',
    items: [
      { id: '7c-1', name: 'trade.ts 保護順延／轉輪合併後選秀權恢復可交易', result: 'pass', keyNumbers: { note: '三分支皆補 pick.tradeable = true；順延退回舊做法分支保持 false（正確）。' } },
      { id: '7c-2', name: '長期無合約離開聯盟（海外）', result: 'pass', keyNumbers: { note: '1 季無約 75%、2 季 95% 上限、3 季無約且 OVR<72 強制；簽約權持有者不計。第一版（2 季、45%）10 季 528→750，第二版（1 季、60%）10 季 528→598，第三版再加嚴。' } },
      { id: '7c-3', name: 'bust 永久下修隱藏潛力上限、顯示 potential 不動', result: 'pass', keyNumbers: { note: 'bustChance 0.08、cut 6、cap 1、下修只對前 5 順位生效。第一版（0.15、不分順位）10 季連跑 bust 37.5%、steal 跌到 3.5%、85+ 由 58 掉到 37，第二版回調並限定順位。生涯探針（0.15 時）43/300＝14.3%。' } },
      { id: '7c-4', name: '新遊戲重置 newGameReset', result: 'pass', keyNumbers: { note: '舊遊戲 7c 欄位（unsignedSeasons／truePotentialCeiling）不殘留。' } },
      { id: '7c-5', name: 'AI 雙向名額補滿（26 歲以下、RFA 除外）', result: 'pass', keyNumbers: { note: '雙向合約不是殘留功能：開局 90 個雙向名額，7c 前無 AI 呼叫端。' } },
      { id: '7c-6', name: '季後賽系列賽中傷癒歸隊', result: 'pass', keyNumbers: { note: '預計復出日落在第 3 場，球星前 2 場 0 分鐘、第 3 場起先發分鐘。' } },
    ],
  };

  writeFileSync('scripts/calibration-results.json', JSON.stringify(cal, null, 2));
  console.log('寫入 scripts/calibration-results.json：新增 phase7cPopulation／phase7cRookies／phase7cGrowth20／phase7cEconomy20／phase7cPlayoffs100／phase7cCurry／phase7cSave／phase7cFixes');
}

main();
