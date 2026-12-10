/**
 * 階段 7 修正回合（7b）季後賽 200+ 次重複模擬：把摘要寫入 scripts/calibration-results.json。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7b-playoff-200-calibration-write.ts
 * 讀取 scripts/phase7b-playoff-200-results.json，寫入 phase7bPlayoffs200 一個鍵；
 * 其餘鍵原樣保留。
 */
import { readFileSync, writeFileSync } from 'node:fs';

function main(): void {
  const results = JSON.parse(readFileSync('scripts/phase7b-playoff-200-results.json', 'utf-8')) as Record<string, any>;
  const cal = JSON.parse(readFileSync('scripts/calibration-results.json', 'utf-8')) as Record<string, any>;
  const now = new Date().toISOString();
  const pooled = (g: string): Record<string, any> => results.groups[g].pooled as Record<string, any>;

  cal.phase7bPlayoffs200 = {
    source: 'scripts/phase7b-playoff-200-run.ts（凍結例行賽種子 1、2；每組每凍結 100 次、季後賽種子 1001–1100；共 800 次季後賽）',
    generatedAt: now,
    note: '季後賽重複模擬：有傷病 vs 無傷病 vs 帶傷上陣扣減減半 vs 僅帶傷（診斷組）四組對照。合併首輪高種子勝率（n=400／組）：有傷病 1v8 68.8%／2v7 72.5%／3v6 63.5%／4v5 43.0%，皆低於階段 3 目標（90–95／85–90／70–80／50–60）；無傷病對照組亦未達標（77.3／78.5／58.8／58.3），故短缺主因不是傷病，而是兩個凍結例行賽的種子－強度倒掛（16 組首輪對戰中 8 組前 8 人均值為負差距）。拆解：季後賽中新傷只吃掉高種子約 2 個百分點（有傷病 − 僅帶傷：−2.5／−2.3／−1.8／+2.0pp）；真正吃掉優勢的是開打時已帶著的傷（僅帶傷 − 無傷病：−6.0／−3.7／+6.5／−17.3pp），且凍結季之間差異極大（凍結 1 的 1v8 帶傷效應約 0pp、凍結 2 達 −13.5pp）。帶傷上陣扣減減半幾乎不改變任何數字（±0.7pp 內），扣減不是問題所在。傷病集中度：季後賽 0.13 人次／場、每 100 球員場 0.81 人次；例行賽 0.135 人次／場、每 100 球員場 0.68 人次——按場次計無集中，按球員場次計高約 19%（季後賽輪替 8 人、分鐘較重，機制使然）。現實比較（約數、未逐季查核）：現實 1 號種子首輪勝率約九成以上、8 號種子從未奪冠、最低奪冠種子約為 6 號（1995 火箭）；模擬 1v8 68.8%、8 號種子 200 次奪冠 6 次（3%），與現實差距仍大，主因是名單強度跨度太窄（階段 3 §12.5 的結構性限制），不是傷病機制。詳見 phase7-design.md §11.10。',
    keyNumbers: {
      firstRoundWithInjuries: pooled('withInjuries').firstRound,
      firstRoundNoInjuries: pooled('noInjuries').firstRound,
      firstRoundHalfPenalty: pooled('halfPenalty').firstRound,
      firstRoundCarryoverOnly: pooled('carryoverOnly').firstRound,
      seedChampionshipsWithInjuries: pooled('withInjuries').seedChampionships,
      seedChampionshipsNoInjuries: pooled('noInjuries').seedChampionships,
      seedChampionshipsHalfPenalty: pooled('halfPenalty').seedChampionships,
      seedChampionshipsCarryoverOnly: pooled('carryoverOnly').seedChampionships,
      championSeedMean: {
        withInjuries: pooled('withInjuries').championSeedMean,
        noInjuries: pooled('noInjuries').championSeedMean,
        halfPenalty: pooled('halfPenalty').championSeedMean,
        carryoverOnly: pooled('carryoverOnly').championSeedMean,
      },
      comparisons: results.comparisons,
      injuriesWithInjuries: pooled('withInjuries').injuries,
      injuriesHalfPenalty: pooled('halfPenalty').injuries,
      regularSeasonInjuriesPooled: {
        incidents: 333,
        perGame: 0.14,
        per100PlayerGames: 0.68,
        bySeverity: { minor: 196, moderate: 86, major: 51 },
      },
      playoffAvgMeanWithInjuries: pooled('withInjuries').playoffAvgMean,
      playoffAvgMeanNoInjuries: pooled('noInjuries').playoffAvgMean,
      regularAvgPooled: { pts: 112.3, poss: 100.9, fgPct: 47.9, threeAtt: 31.9, threePct: 36 },
      frozenMatchupStrengthGaps: results.frozenSeasons.map((f: Record<string, any>) => ({
        regularSeed: f.regularSeed,
        matchupStrengthGap: f.matchupStrengthGap,
      })),
      targets: { '1v8': [90, 95], '2v7': [85, 90], '3v6': [70, 80], '4v5': [50, 60] },
    },
  };

  writeFileSync('scripts/calibration-results.json', JSON.stringify(cal, null, 2) + '\n');
  console.log('已寫入 phase7bPlayoffs200（其餘鍵原樣保留）');
}

main();
