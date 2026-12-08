/**
 * 七戰四勝系列賽理論勝率（階段 4 前診斷工具）
 * ============================================================
 * 用途：給定某隊單場勝率，算出它贏下一個七戰四勝系列賽的機率，
 * 供「以淨勝分／teamStrength 推算理論系列賽勝率、對照實測」使用。
 * 本函式只做機率計算，不讀名單、不跑模擬、不改任何機制。
 *
 * 主客場的處理：單場勝率分主場／客場兩個數字（pHome／pAway），
 * 因為主場優勢會讓勝率隨場地變；主客場安排由 homePattern 給出
 * （第 i 場 true＝該隊主場、false＝該隊客場，預設 2-2-1-1-1，
 * 與 BALANCE.playoffs.series.homePattern 一致）。
 * 若主客場勝率相同（pHome＝pAway＝p），主客場安排不影響結果
 * （七場中主客場次固定為 4 主 3 客，排列順序不改變總機率），
 * 此時可用 seriesWinProbabilityUniform(p) 簡寫。
 *
 * 演算法：動態規劃。狀態 (w, l) 為目前勝／敗場數（皆 < 4 才繼續打），
 * 依 homePattern 逐場轉移：勝→(w+1, l)，機率 p；敗→(w, l+1)，機率 1-p。
 * 先到 4 勝者贏得系列賽；回傳所有 (4, l) 狀態的機率總和。
 * 與窮舉全部 2^7 種勝負序列的結果一致（見 tests/seriesWinProbability.test.ts
 * 的獨立窮舉對照）。
 *
 * 已知值對照（均為不分主客的均勻 p）：
 *   p = 0.50 → 0.5（對稱，必為 0.5）
 *   p = 0.60 → 0.710208（Σ_{k=0..3} C(3+k,k)·0.6^4·0.4^k）
 *   p = 0.75 → 0.929443359375
 *   p = 1 → 1、p = 0 → 0
 */

/** 七戰四勝預設主場安排：2-2-1-1-1（true＝該隊主場） */
export const SERIES_HOME_PATTERN_2_2_1_1_1: readonly boolean[] = [
  true, true, false, false, true, false, true,
];

/** 七戰四勝要贏下系列賽所需的勝場數 */
export const SERIES_GAMES_TO_WIN = 4;

/** 七戰四勝最多打的場數 */
export const SERIES_MAX_GAMES = 7;

function checkProbability(p: number, name: string): void {
  if (typeof p !== 'number' || Number.isNaN(p) || p < 0 || p > 1) {
    throw new Error(`系列賽勝率計算失敗：${name} 須為 0–1 之間的數字，實際為 ${String(p)}`);
  }
}

function checkPattern(homePattern: readonly boolean[]): void {
  if (!Array.isArray(homePattern) || homePattern.length !== SERIES_MAX_GAMES) {
    throw new Error(
      `系列賽勝率計算失敗：主客場安排須為 ${SERIES_MAX_GAMES} 場的布林陣列，實際長度為 ${Array.isArray(homePattern) ? homePattern.length : '非陣列'}`,
    );
  }
  for (const v of homePattern) {
    if (typeof v !== 'boolean') {
      throw new Error(`系列賽勝率計算失敗：主客場安排須全為布林值，實際含有 ${String(v)}`);
    }
  }
}

/**
 * 七戰四勝理論勝率（分主客場單場勝率）。
 * @param pHome 該隊在主場的單場勝率（0–1）
 * @param pAway 該隊在客場的單場勝率（0–1）
 * @param homePattern 第 i 場是否為該隊主場（預設 2-2-1-1-1）；長度須為 7
 * @returns 該隊贏下系列賽的機率（0–1）
 */
export function seriesWinProbability(
  pHome: number,
  pAway: number,
  homePattern: readonly boolean[] = SERIES_HOME_PATTERN_2_2_1_1_1,
): number {
  checkProbability(pHome, 'pHome');
  checkProbability(pAway, 'pAway');
  checkPattern(homePattern);

  // dp：key 為 `${w},${l}`，value 為走到該比分的機率；先到 4 勝／4 敗即停，不再展開。
  let dp = new Map<string, number>([['0,0', 1]]);
  for (let game = 0; game < SERIES_MAX_GAMES; game++) {
    const p = homePattern[game] ? pHome : pAway;
    const next = new Map<string, number>();
    for (const [key, prob] of dp) {
      const [w, l] = key.split(',').map(Number);
      if (w === SERIES_GAMES_TO_WIN || l === SERIES_GAMES_TO_WIN) {
        // 已分出勝負的終態：機率原樣帶到下一輪（不再打）
        next.set(key, (next.get(key) ?? 0) + prob);
        continue;
      }
      const winKey = `${w + 1},${l}`;
      const loseKey = `${w},${l + 1}`;
      next.set(winKey, (next.get(winKey) ?? 0) + prob * p);
      next.set(loseKey, (next.get(loseKey) ?? 0) + prob * (1 - p));
    }
    dp = next;
  }
  let winProb = 0;
  for (const [key, prob] of dp) {
    const [w] = key.split(',').map(Number);
    if (w === SERIES_GAMES_TO_WIN) winProb += prob;
  }
  // 浮點誤差夾取（理論值必在 [0, 1] 內）
  return Math.min(1, Math.max(0, winProb));
}

/**
 * 七戰四勝理論勝率（主客場同一單場勝率 p）。
 * 主客場勝率相同時，主客場安排不影響結果（見模組註解）。
 * @param p 該隊每場的單場勝率（0–1，不分主客）
 * @param homePattern 第 i 場是否為該隊主場（預設 2-2-1-1-1）；長度須為 7
 * @returns 該隊贏下系列賽的機率（0–1）
 */
export function seriesWinProbabilityUniform(
  p: number,
  homePattern: readonly boolean[] = SERIES_HOME_PATTERN_2_2_1_1_1,
): number {
  return seriesWinProbability(p, p, homePattern);
}
