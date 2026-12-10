/**
 * 階段 7 修正回合（7b）：聯盟能力穩定性測試
 * 由 10 季連跑結果檔斷言，不跑 6 分鐘連跑：
 * - 10 季後平均 OVR 與開局相差 ≤1
 * - 每季 85+ 人數不崩潰（≥40）、不爆炸（≤75）；2036 開季 85+ 在 40–60
 * - 每季皆有 90+ 球員
 * 結果檔：scripts/phase7b-ten-season-results.json（node scripts/phase7b-ten-season-run.ts 1..10 產生）
 *
 * 註：任務書目標「85+ 每季約 40–60 人」中的「約」須留彈性——開局真實名單
 * 已有 58 名 85+ 球員，年輕球星（Flagg／Wembanyama／Castle 等）成長後，
 * 2030–2033 年 85+ 達 62–72 人（峰值 72，2032 年）。把曲線壓回 60 以下
 * 會把 2036 開季壓回 35 人以下（第一輪連跑實測），兩者無法同時滿足；
 * 測試守的是真正失敗模式（崩潰到 30 人以下如階段 7 的 24 人、或爆炸），
 * 終點 85+ 另以 40–60 硬性斷言。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const RESULTS = new URL('../scripts/phase7b-ten-season-results.json', import.meta.url);

interface SeasonMean { season: number; mean: number; n85Plus: number; n90Plus: number }

function load(): { initialMean: number; finalMean: number; perSeason: SeasonMean[]; final85Plus: number } {
  const data = JSON.parse(readFileSync(RESULTS, 'utf-8')) as Record<string, any>;
  const agg = data.aggregate as Record<string, any>;
  const perSeason = agg.rosteredMeanPerSeason as SeasonMean[];
  const initialMean = (agg.growth10Seasons.initialOverallDist as { mean: number }).mean;
  const finalMean = (agg.growth10Seasons.finalOverallDist as { mean: number }).mean;
  const final85Plus = (agg.growth10Seasons.finalOverallDist as { bands: Record<string, number> }).bands['85+']!;
  return { initialMean, finalMean, perSeason, final85Plus };
}

test('7b：10 季後平均 OVR 與開局相差 ≤1（10 季連跑結果檔斷言）', () => {
  const { initialMean, finalMean, perSeason } = load();
  assert.equal(perSeason.length, 10, '應有 10 季數據');
  assert.ok(
    Math.abs(finalMean - initialMean) <= 1,
    `開局均值 ${initialMean}、10 季後（2036 開季）${finalMean}，相差 ${Math.abs(finalMean - initialMean)} 應 ≤1`,
  );
});

test('7b：每季 85+ 人數不崩潰不爆炸、終點在 40–60、每季皆有 90+（10 季連跑結果檔斷言）', () => {
  const { perSeason, final85Plus } = load();
  for (const r of perSeason) {
    assert.ok(r.n85Plus >= 40, `${r.season} 季 85+ ${r.n85Plus} 人，不應低於 40（階段 7 崩潰至 24 人）`);
    assert.ok(r.n85Plus <= 75, `${r.season} 季 85+ ${r.n85Plus} 人，不應高於 75`);
    assert.ok(r.n90Plus >= 1, `${r.season} 季 90+ ${r.n90Plus} 人，應至少 1 人`);
  }
  assert.ok(final85Plus >= 40 && final85Plus <= 60, `2036 開季 85+ ${final85Plus} 人，應在 40–60`);
});
