/**
 * 數字格式化（階段 6 修正回合：浮點誤差）
 * ============================================================
 * 根因：舊寫法 `round1(x * 10) / 10`（round1(v) = Math.round(v*10)/10）
 * 是「先四捨五入到 1 位小數、再除以 10」——第二次除法作用在一個已經是
 * 小數的浮點數上，IEEE 754 雙精度無法精確表示 156.8/10 這類運算，
 * 實測產出 `15.680000000000001`（ppg）與 `11.709999999999999`（敏捷秒數）。
 * 修法：永遠只做一次「整數 ÷ 10^decimals」——Math.round 的回傳值是整數，
 * 整數除以 10 或 100 的最短字串表示即為乾淨小數（例：1568/100 = 15.68、
 * 1171/100 = 11.71），不會產生長小數殘值。
 *
 * 使用規則：
 * - 存值（寫入物件／存檔的數字）一律用 roundTo（回傳 number）；
 * - 顯示（要印給玩家看的字串）一律用 formatNumber（回傳固定小數位的字串）；
 * - 排行榜排序用的原始比率（seasonStats.ts 的場均／命中率）刻意保持
 *   未四捨五入的完整精度（排序才不會因四捨五入產生同分亂序），顯示時
 *   再經 formatNumber 格式化。
 */

/** 四捨五入到指定小數位（回傳 number；單次整數除法，不產生浮點殘值）。 */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/** 四捨五入到 1 位小數（最常用：場均、體測秒數以外的統計）。 */
export function round1dp(value: number): number {
  return roundTo(value, 1);
}

/** 四捨五入到 2 位小數（體測秒數、命中率等）。 */
export function round2dp(value: number): number {
  return roundTo(value, 2);
}

/**
 * 顯示用：固定小數位的字串（toFixed，永遠是乾淨小數）。
 * 例：formatNumber(15.68, 1) → "15.7"；formatNumber(11.71, 2) → "11.71"。
 */
export function formatNumber(value: number, decimals = 1): string {
  return roundTo(value, decimals).toFixed(decimals);
}

/** 顯示用：場均數據（1 位小數，例："15.7 分" 的數字部分）。 */
export function formatPerGame(value: number): string {
  return formatNumber(value, 1);
}

/** 顯示用：命中率（3 位小數，例："0.456"）。 */
export function formatPct(value: number): string {
  return formatNumber(value, 3);
}
