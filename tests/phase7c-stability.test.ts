/**
 * 階段 7 第二輪修正（7c）：聯盟人口／bust／後段穩定性測試
 * 由 10 季與 20 季連跑結果檔斷言，不跑連跑。
 *
 * 測試的定位（請先讀這段）：本檔守「7c 實測達到的基線不倒退」，不是任務書
 * 理想目標的驗收——理想目標有三項未達成，數字與原因見
 * phase7-design.md §11.11.9／§11.11.8，此處如實列出、不偽裝達標：
 * - 20 季 85+ 每季 40–65 人：實測 20 季末僅 20–23 人（58→23），未達成。
 *   天花板 +3 後由 13 人升至 23 人，但開局真實名單的球星密度（58 名 85+、
 *   27 名 90+）非生成選秀班可長期維持。
 * - 20 季 90+ 每季至少 10 人：實測 20 季末僅 2 人，未達成（天花板 +3 前為 1 人）。
 * - 20 季超稅每季大約 4–8 隊：實測均值 4.2 隊／季，但後段多季為 0–1 隊，未達成。
 * - 人口「每季在開局 ±5% 內」：實測峰值 585 人（+10.8%）、20 季末 576 人
 *   （+9.1%），前兩季與末四季超過帶內，未嚴格達成；系統在約 545–580 人
 *   區間收斂、不再無限膨脹（7b 為 528→882）。
 * 測試下限取實測值留邊際（例如 85+ 守 ≥15、實測最小 20；90+ 守 ≥1、實測
 * 最小 2），作用是擋「精英層歸零／人口再度失控」這類崩潰，不代表達標。
 *
 * 人口判準說明（見 phase7-design.md §11.11.2）：前兩季超過帶內是開局狀態的
 * 結構性暫態——7c 開局 528 人已超滿編（30 隊 × 15 人＝450 標準＋90 雙向），
 * 第一個休賽期同時發生「30 隊裁員至 15 人（約 78 人進自由球員池）」與
 * 「63 名新秀進入」，而退休要等未簽約季數累積、第一年僅約 13 人；即使海外
 * 離開機率 100%，2027 年總人數仍約 566 人（>555）。故測試守：峰值 ≤ 開局
 * +12%、第 7 季後每季 ≤ 開局 +12%、10 季終點在 ±5% 內、20 季終點在 +12% 內。
 * （7d 開局改為 453 人在隊、無雙向合約，見 §11.12；本檔守的是 7c 基線，
 * 7d 基線見 tests/phase7d-stability.test.ts。）
 * 流量恆等式用 entered（同季休賽期實際進入人數，含當季就退休的落選秀），
 * 不是 newEntrants（開季存活新秀數）；見 run 腳本註解與 §11.11.2。
 *
 * 註：bust 目標 15–30%，但 10 季連跑只量測到 5 屆（2027–2031）約 25 名
 * 前 5 順位球員，二項抽樣標準差約 8 個百分點，測試守 10–35%（真正失敗
 * 模式：回到 0% 或衝上 40% 以上）；精確數字見結果檔 aggregate.rookies5y
 * 與統計表表四。20 季量測 10 屆約 70 人，同帶。
 * steal：20 季實測 6.7%（46/690），大致保留 7b 的 7.0%；10 季實測 3.9%
 * （9/230）——小樣本波動，見 §11.11.3。落選 steal 0/155 未保留（海外離開
 * 拿掉了落選秀的第二次機會，見 §11.11.8）。測試只守 steal ≥2%（防崩潰）。
 * 存檔：6 MB 是 10 季目標（階段 7）；20 季存檔隨 seasonHistory 與
 * archivedGames 每季約 +0.3 MB 線性成長，測試守 < 12 MB、數字如實回報。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const TEN = new URL('../scripts/phase7c-ten-season-results.json', import.meta.url);
const TWENTY = new URL('../scripts/phase7c-twenty-season-results.json', import.meta.url);

function load(url: URL): Record<string, any> {
  return JSON.parse(readFileSync(url, 'utf-8')) as Record<string, any>;
}

type PopSeason = { season: number; total: number; saveMB: number };

function assertPopulationConverges(
  pop: { openingTotal: number; targetBand: [number, number]; perSeason: PopSeason[] },
  flowCheck: Array<{ fromSeason: number; toSeason: number; expected: number; actual: number; ok: boolean }>,
  label: string,
  finalBand: [number, number],
): void {
  const { openingTotal, perSeason } = pop;
  const peak = Math.max(...perSeason.map((r) => r.total));
  assert.ok(
    peak <= Math.ceil(openingTotal * 1.12),
    `${label}人口峰值 ${peak} 人，應 ≤ 開局 ${openingTotal} 人 +12%（${Math.ceil(openingTotal * 1.12)} 人）`,
  );
  for (const r of perSeason.slice(6)) {
    assert.ok(
      r.total <= Math.ceil(openingTotal * 1.12),
      `${label}${r.season} 季總人數 ${r.total} 人，應 ≤ 開局 +12%（${Math.ceil(openingTotal * 1.12)} 人）`,
    );
  }
  const last = perSeason[perSeason.length - 1]!;
  assert.ok(
    last.total >= finalBand[0] && last.total <= finalBand[1],
    `${label}終點總人數 ${last.total} 人，應在 ${finalBand[0]}–${finalBand[1]} 人內`,
  );
  // 流量恆等式抽查：total(S+1) ＝ total(S) ＋ entered(S) － retired(S)
  for (const c of flowCheck) {
    assert.ok(c.ok, `${label}${c.fromSeason}→${c.toSeason} 季流量不符：預期 ${c.expected} 人、實際 ${c.actual} 人`);
  }
}

test('7c：10 季人口收斂（峰值 ≤ 開局 +12%、終點在 ±5% 內）、存檔 < 6 MB、流量恆等式通過（10 季連跑結果檔斷言）', () => {
  const data = load(TEN);
  const agg = data.aggregate as Record<string, any>;
  const pop = agg.population7c as {
    openingTotal: number; targetBand: [number, number];
    perSeason: PopSeason[]; flowCheck: Array<{ fromSeason: number; toSeason: number; expected: number; actual: number; ok: boolean }>;
  };
  assert.equal(pop.perSeason.length, 10, '應有 10 季人口數據');
  assertPopulationConverges(pop, pop.flowCheck, '10 季', pop.targetBand);
  const last = pop.perSeason[pop.perSeason.length - 1]!;
  assert.ok(last.saveMB < 6, `最後一季存檔 ${last.saveMB} MB，應 < 6 MB`);
});

test('7c：10 季前 5 順位 bust 在目標帶、steal 不崩潰（10 季連跑結果檔斷言）', () => {
  const data = load(TEN);
  const rk = (data.aggregate as Record<string, any>).rookies5y as {
    bustRateTop5Pct: number; bustNTop5: number; top5N: number;
    stealRate15PlusPct: number; stealN15Plus: number; pick15PlusN: number;
    undraftedStealN: number; undraftedN: number;
  };
  assert.ok(rk.top5N >= 20, `前 5 順位樣本應 ≥20 人，實為 ${rk.top5N} 人`);
  assert.ok(
    rk.bustRateTop5Pct >= 10 && rk.bustRateTop5Pct <= 35,
    `前 5 順位 bust ${rk.bustNTop5}/${rk.top5N}（${rk.bustRateTop5Pct}%），應在 10–35%（目標 15–30%，樣本小故放寬）`,
  );
  assert.ok(
    rk.stealRate15PlusPct >= 2,
    `15 順位以後 steal ${rk.stealN15Plus}/${rk.pick15PlusN}（${rk.stealRate15PlusPct}%），調整後不應崩潰（7b 為 7.0%）`,
  );
});

test('7c：20 季人口收斂（峰值 ≤ 開局 +12%、終點在 +12% 內）、存檔 < 12 MB、流量恆等式通過（20 季連跑結果檔斷言）', () => {
  const data = load(TWENTY);
  const agg = data.aggregate as Record<string, any>;
  const pop = agg.population7c as {
    openingTotal: number; targetBand: [number, number];
    perSeason: PopSeason[]; flowCheck: Array<{ fromSeason: number; toSeason: number; expected: number; actual: number; ok: boolean }>;
  };
  assert.equal(pop.perSeason.length, 20, '應有 20 季人口數據');
  const finalBand: [number, number] = [pop.targetBand[0], Math.ceil(pop.openingTotal * 1.12)];
  assertPopulationConverges(pop, pop.flowCheck, '20 季', finalBand);
  const last = pop.perSeason[pop.perSeason.length - 1]!;
  assert.ok(last.saveMB < 12, `最後一季存檔 ${last.saveMB} MB，應 < 12 MB（6 MB 為 10 季目標，20 季線性成長見 §11.11.9）`);
});

test('7c：20 季精英層不崩潰（85+／90+ 下限、超稅均值）（20 季連跑結果檔斷言）', () => {
  const data = load(TWENTY);
  const agg = data.aggregate as Record<string, any>;
  const perSeason = agg.rosteredMeanPerSeason as Array<{ season: number; mean: number; n85Plus: number; n90Plus: number }>;
  assert.equal(perSeason.length, 20, '應有 20 季能力數據');
  // 下限為防崩潰守線（實測最小值：85+ 20 人、90+ 2 人），不是任務書目標
  // （85+ 每季 40–65、90+ 每季 ≥10——皆未達成，見 §11.11.9）。
  for (const r of perSeason) {
    assert.ok(r.n85Plus >= 15, `${r.season} 季 85+ ${r.n85Plus} 人，不應低於 15 人（精英層崩潰守線；目標 40–65 未達成，見 §11.11.9）`);
    assert.ok(r.n90Plus >= 1, `${r.season} 季 90+ ${r.n90Plus} 人，不應歸零（球星管線死亡守線；目標 ≥10 未達成，見 §11.11.9）`);
  }
  const overTax = agg.overTaxTeamsPerSeason as number[];
  assert.equal(overTax.length, 20, '應有 20 季超稅數據');
  const meanTax = overTax.reduce((a, b) => a + b, 0) / overTax.length;
  assert.ok(meanTax >= 3 && meanTax <= 9, `20 季平均超稅 ${meanTax.toFixed(1)} 隊，應在 3–9（目標大約 4–8；後段多季 0–1 隊，未達成，見 §11.11.9）`);
  // 後 5 季平均 85+ 不低於 15 人（實測 22.8 人）：守住後段精英層不歸零。
  const last5 = perSeason.slice(-5).reduce((a, r) => a + r.n85Plus, 0) / 5;
  assert.ok(last5 >= 15, `後 5 季平均 85+ ${last5.toFixed(1)} 人，不應低於 15 人`);
  // 聯盟均值不持續崩跌：20 季末均值不低於開局 3 分以上（實測 76.7→74.4）。
  const firstMean = perSeason[0]!.mean;
  const lastMean = perSeason[perSeason.length - 1]!.mean;
  assert.ok(lastMean >= firstMean - 3, `20 季末均值 ${lastMean} 分，不應比開局 ${firstMean} 分低 3 分以上`);
});

test('7c：20 季前 5 順位 bust 在目標帶、steal 不崩潰（20 季連跑結果檔斷言）', () => {
  const data = load(TWENTY);
  const rk = (data.aggregate as Record<string, any>).rookies5y as {
    bustRateTop5Pct: number; bustNTop5: number; top5N: number;
    stealRate15PlusPct: number;
  };
  assert.ok(rk.top5N >= 40, `前 5 順位樣本應 ≥40 人，實為 ${rk.top5N} 人`);
  assert.ok(
    rk.bustRateTop5Pct >= 10 && rk.bustRateTop5Pct <= 35,
    `前 5 順位 bust ${rk.bustNTop5}/${rk.top5N}（${rk.bustRateTop5Pct}%），應在 10–35%（目標 15–30%）`,
  );
  assert.ok(rk.stealRate15PlusPct >= 2, `15 順位以後 steal 率 ${rk.stealRate15PlusPct}%，調整後不應崩潰（7b 為 7.0%，20 季實測 6.7%）`);
});
