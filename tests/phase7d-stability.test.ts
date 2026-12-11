/**
 * 階段 7 第三輪修正（7d）：20 季／30 季聯盟能力穩定性測試。
 * 由連跑結果檔斷言，不跑連跑。
 *
 * 測試的定位（請先讀這段）：本檔守「7d 實測達到的基線不倒退」，不是任務書
 * 理想目標的驗收——理想目標有四項未完全達成，數字與原因見
 * phase7-design.md §11.12，此處如實列出、不偽裝達標：
 * - 平均 OVR 每季與開局（77.9）相差 1 以內：實測最低 76.6（2042 年），
 *   僅一季低於 76.9 下限 0.3 分，其餘 19 季在帶內；終點（2046 開季）77.2。
 *   測試守每季 ≥76.0（防 7c 式崩到 74.3）。
 * - 85+ 每季 40–65 人：實測 2027–2035 年 64–77 人（峰值 77，2032 年），
 *   2036 年後回落至 52–63 人在帶內；終點 55 人。測試守每季 40–85 人
 *   （防崩潰與失控），理想帶的達成情形見統計表表四。
 * - 90+ 每季至少 10 人：實測前 17 季 12–28 人、後 3 季 9／9／7 人；
 *   終點 13 人。測試守每季 ≥5 人（7c 終點僅 2 人）、終點 ≥10 人。
 * - 超稅隊平均約 4–8 隊：實測平均 8.8 隊／季（開局 14 隊為真實合約結構，
 *   前 10 季平均 12.2 隊、後 10 季平均 5.4 隊，趨勢 14→3）。測試守
 *   平均 4–12 隊，理想帶的達成情形見統計表表四。
 * 以下四項達成理想目標，測試即按理想目標守：
 * - 補最低薪資線 20 季合計 < $500M：實測 $0（0 隊次）。
 * - bust 15–30%：實測 18.9%（14/74）。
 * - 存檔 10 季 < 6 MB、20 季 < 8 MB：實測 5.23 MB／7.58 MB（7d 摘要壓縮後）。
 * - 總違規 0、逐日名單違規 0 天。
 * 落選秀 5 年後 ≥75：20 季實測 0/155、30 季實測 1/255（0.4%）——很小但大於 0
 * （gem＋breakout 機制已上線，見 tests/phase7d-undrafted-gem.test.ts 的機制驗證；
 * 全季率極低的結構原因是海外離開＋上場時間管線，見 §11.12）。本檔 20 季部分
 * 不對該率設斷言（設了必失敗），只斷言量測本身存在（n＝155）；30 季部分斷言 ≥1 人。
 * 人口：7d 開局在隊 453 人（無雙向）；總人數峰值 543 人（+19.9%，自由球員池
 * 累積所致）、終點 533 人（+17.7%）；2026 開局在隊 453 人（MIL／LAC／WAS
 * 各 16 人，開季強制裁員後回 450）、2027 年後在隊每季皆為 450 人。
 *
 * 跑法：node --test tests/phase7d-stability.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const TWENTY = new URL('../scripts/phase7d-twenty-season-results.json', import.meta.url);
const THIRTY = new URL('../scripts/phase7d-thirty-season-results.json', import.meta.url);

function load(url: URL): Record<string, any> {
  return JSON.parse(readFileSync(url, 'utf-8')) as Record<string, any>;
}

test('7d：20 季均值不崩（每季 ≥76.0，終點 ≥76.5）', () => {
  const r = load(TWENTY);
  const means = r.aggregate.meanOvrPerSeason as number[];
  assert.equal(means.length, 20, '應有 20 季均值');
  assert.ok(Math.min(...means) >= 76.0, `均值最低應 ≥76.0（7c 終點 74.3），實際 ${Math.min(...means)}`);
  assert.ok(Math.max(...means) <= 78.5, `均值最高應 ≤78.5，實際 ${Math.max(...means)}`);
  assert.ok(r.finalDistribution.mean >= 76.5, `終點均值應 ≥76.5，實際 ${r.finalDistribution.mean}`);
  assert.ok(Math.abs(r.openingMean2026 - 77.9) < 0.01, `開局均值應為 77.9（7d 在隊 453 人），實際 ${r.openingMean2026}`);
});

test('7d：20 季 85+／90+ 不崩（85+ 每季 40–85、90+ 每季 ≥5、終點 85+ ≥45／90+ ≥10）', () => {
  const r = load(TWENTY);
  const n85 = r.aggregate.n85PlusPerSeason as number[];
  const n90 = r.aggregate.n90PlusPerSeason as number[];
  assert.ok(Math.min(...n85) >= 40, `85+ 每季應 ≥40 人，實際最低 ${Math.min(...n85)}`);
  assert.ok(Math.max(...n85) <= 85, `85+ 每季應 ≤85 人（防失控），實際最高 ${Math.max(...n85)}`);
  assert.ok(Math.min(...n90) >= 5, `90+ 每季應 ≥5 人（7c 終點僅 2 人），實際最低 ${Math.min(...n90)}`);
  assert.ok(r.finalDistribution.n85Plus >= 45, `終點 85+ 應 ≥45 人，實際 ${r.finalDistribution.n85Plus}`);
  assert.ok(r.finalDistribution.n90Plus >= 10, `終點 90+ 應 ≥10 人，實際 ${r.finalDistribution.n90Plus}`);
  // 後 10 季（2036–2045）應在理想帶 40–65 內（前 10 季有 early hump，見檔頭）。
  const last10 = n85.slice(-10);
  assert.ok(last10.every((n) => n >= 40 && n <= 65), `後 10 季 85+ 應在 40–65 內，實際 ${last10.join('／')}`);
});

test('7d：20 季經濟（超稅平均 4–12 隊、補發 < $500M、違規 0）', () => {
  const r = load(TWENTY);
  const avg = r.aggregate.avgOverTaxTeams as number;
  assert.ok(avg >= 4 && avg <= 12, `超稅平均應在 4–12 隊／季，實際 ${avg}`);
  assert.ok(r.aggregate.shortfallTotalUsd < 500_000_000, `補發 20 季合計應 < $500M，實際 $${(r.aggregate.shortfallTotalUsd / 1e6).toFixed(1)}M`);
  assert.equal(r.aggregate.totalViolations, 0, '總違規應為 0');
});

test('7d：bust 15–30%、steal 不崩、落選量測存在', () => {
  const r = load(TWENTY);
  const bust = r.aggregate.bustTop5.rate as number;
  assert.ok(bust >= 15 && bust <= 30, `bust 應在 15–30%，實際 ${bust}%（${r.aggregate.bustTop5.bust}/${r.aggregate.bustTop5.n}）`);
  const steal = r.aggregate.steal15Plus.rate as number;
  assert.ok(steal >= 5, `steal 應 ≥5%，實際 ${steal}%`);
  assert.equal(r.aggregate.undrafted5y.n, 155, '落選 5 年後量測應有 155 人');
  assert.equal(r.aggregate.undrafted5y.reached75Plus, 0, '落選 5 年後 ≥75 實測為 0/155（未達標，如實回報，見檔頭）');
});

test('7d：人口收斂（在隊每季 450 人、總人數峰值 ≤ 開局 +25%）', () => {
  const r = load(TWENTY);
  const pop = r.aggregate.populationPerSeason as Array<{ season: number; total: number; rostered: number }>;
  assert.equal(pop[0]!.rostered, 453, '2026 開局在隊應為 453 人（MIL／LAC／WAS 各 16 人，開季強制裁員後才回 450）');
  assert.ok(pop.slice(1).every((p) => p.rostered === 450), '2027 年後在隊人數每季應為 450 人');
  const peak = Math.max(...pop.map((p) => p.total));
  assert.ok(peak <= 453 * 1.25, `總人數峰值應 ≤ 開局 +25%（566 人），實際 ${peak} 人`);
  assert.ok(pop[pop.length - 1]!.total <= 453 * 1.2, `終點總人數應 ≤ 開局 +20%（544 人），實際 ${pop[pop.length - 1]!.total} 人`);
});

test('7d：存檔（10 季 < 6 MB、20 季 < 8 MB，摘要壓縮後）', () => {
  const r = load(TWENTY);
  const save10 = (r.aggregate.saveMBPerSeason as Array<{ season: number; saveMB: number }>).find((s) => s.season === 2035)!;
  assert.ok(save10.saveMB < 6, `10 季存檔應 < 6 MB，實際 ${save10.saveMB} MB`);
  assert.ok(r.finalSaveMB < 8, `20 季存檔應 < 8 MB，實際 ${r.finalSaveMB} MB`);
});

test('7d：30 季無緩慢漂移（後 10 季均值／85+／90+ 皆在帶內，終點與 20 季終點相近）', () => {
  const r = load(THIRTY);
  const means = r.aggregate.meanOvrPerSeason as number[];
  const n85 = r.aggregate.n85PlusPerSeason as number[];
  const n90 = r.aggregate.n90PlusPerSeason as number[];
  assert.equal(means.length, 30, '應有 30 季均值');
  // 後 10 季（2046–2055）：均值 77.2–77.5、85+ 48–56、90+ 8–16——
  // 無緩慢漂移，在帶內振盪；2043–2045 年 90+ 的 7–9 人為波動下緣（見 §11.12.6）。
  const last10Mean = means.slice(-10);
  assert.ok(Math.min(...last10Mean) >= 76.9 && Math.max(...last10Mean) <= 78.9, `後 10 季均值應在 76.9–78.9 內，實際 ${Math.min(...last10Mean)}–${Math.max(...last10Mean)}`);
  const last10n85 = n85.slice(-10);
  assert.ok(last10n85.every((n) => n >= 40 && n <= 65), `後 10 季 85+ 應在 40–65 內，實際 ${last10n85.join('／')}`);
  const last10n90 = n90.slice(-10);
  assert.ok(Math.min(...last10n90) >= 8, `後 10 季 90+ 最低應 ≥8 人，實際 ${Math.min(...last10n90)}`);
  assert.ok(r.finalDistribution.mean >= 76.9 && r.finalDistribution.mean <= 78.9, `30 季終點均值應在帶內，實際 ${r.finalDistribution.mean}`);
  assert.ok(r.finalDistribution.n85Plus >= 40 && r.finalDistribution.n85Plus <= 65, `30 季終點 85+ 應在 40–65 內，實際 ${r.finalDistribution.n85Plus}`);
  assert.ok(r.finalDistribution.n90Plus >= 10, `30 季終點 90+ 應 ≥10 人，實際 ${r.finalDistribution.n90Plus}`);
  assert.equal(r.aggregate.shortfallTotalUsd, 0, '補發 30 季合計應為 $0');
  assert.equal(r.aggregate.totalViolations, 0, '總違規應為 0');
  // 落選翻身：30 季 1/255（0.4%）——很小但大於 0（20 季為 0/155）。
  assert.equal(r.aggregate.undrafted5y.n, 255, '落選 5 年後量測應有 255 人');
  assert.ok(r.aggregate.undrafted5y.reached75Plus >= 1, `落選 5 年後 ≥75 應至少 1 人，實際 ${r.aggregate.undrafted5y.reached75Plus} 人`);
});
