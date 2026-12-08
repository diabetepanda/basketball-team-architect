/** 理論系列賽勝率測試：跑法 node --test tests/seriesWinProbability.test.ts
 * 已知值手算對照（p=0.5／0.6／0.75 均勻勝率）＋獨立窮舉對照
 * （窮舉全部 2^7 種勝負序列、依「先到 4 勝者贏」判定，與 DP 實作無關）。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seriesWinProbability,
  seriesWinProbabilityUniform,
  SERIES_HOME_PATTERN_2_2_1_1_1,
} from '../src/lib/seriesWinProbability.ts';

/** 幾乎相等（浮點誤差容許 1e-12） */
function close(actual: number, expected: number, msg: string): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-12,
    `${msg}：實際 ${actual}，期望 ${expected}`,
  );
}

/**
 * 獨立窮舉：遞迴枚舉「恰好打 k 場分勝負」的序列（k=4..7），每條互斥，
 * 權重為各場勝率的連乘（主場用 pHome、客場用 pAway）；與 DP 實作無關。
 */
function bruteForce(pHome: number, pAway: number, homePattern: readonly boolean[]): number {
  let winProb = 0;
  const rec = (game: number, w: number, l: number, weight: number): void => {
    if (w === 4) {
      winProb += weight;
      return;
    }
    if (l === 4 || game === 7) return;
    const p = homePattern[game] ? pHome : pAway;
    rec(game + 1, w + 1, l, weight * p);
    rec(game + 1, w, l + 1, weight * (1 - p));
  };
  rec(0, 0, 0, 1);
  return winProb;
}

test('均勻勝率已知值：p=0.5 → 0.5（對稱）', () => {
  close(seriesWinProbabilityUniform(0.5), 0.5, 'p=0.5');
});

test('均勻勝率已知值：p=0.6 → 0.710208（手算：Σ C(3+k,k)·0.6^4·0.4^k，k=0..3）', () => {
  // k=0：1×0.1296＝0.1296；k=1：4×0.1296×0.4＝0.20736；
  // k=2：10×0.1296×0.16＝0.20736；k=3：20×0.1296×0.064＝0.165888；合計 0.710208
  close(seriesWinProbabilityUniform(0.6), 0.710208, 'p=0.6');
  close(seriesWinProbability(0.6, 0.6), 0.710208, 'pHome=pAway=0.6 應與均勻版一致');
});

test('均勻勝率已知值：p=0.75 → 0.929443359375（手算同上）', () => {
  close(seriesWinProbabilityUniform(0.75), 0.929443359375, 'p=0.75');
});

test('邊界值：p=1 必勝、p=0 必敗', () => {
  assert.equal(seriesWinProbabilityUniform(1), 1);
  assert.equal(seriesWinProbabilityUniform(0), 0);
  assert.equal(seriesWinProbability(1, 0), 1, '主場全勝（2-2-1-1-1 有 4 個主場，夠拿 4 勝）');
  assert.equal(seriesWinProbability(0, 1), 0, '主場全敗、客場全勝：G7 在主場輸掉，3 勝 4 敗');
});

test('主客場勝率相同時，主客場安排不影響結果', () => {
  const patterns: Array<readonly boolean[]> = [
    [true, true, true, true, false, false, false],
    [false, false, false, true, true, true, true],
    [true, false, true, false, true, false, true],
  ];
  for (const pattern of patterns) {
    close(seriesWinProbability(0.6, 0.6, pattern), 0.710208, `pattern ${pattern.join('')}`);
  }
});

test('分主客場勝率與獨立窮舉一致（多組 pHome／pAway）', () => {
  const cases: Array<[number, number]> = [
    [0.7, 0.4],
    [0.55, 0.45],
    [0.9, 0.2],
    [0.65, 0.65],
    [0.8, 0.5],
    [0.5, 0.6],
  ];
  for (const [pHome, pAway] of cases) {
    const dp = seriesWinProbability(pHome, pAway, SERIES_HOME_PATTERN_2_2_1_1_1);
    const bf = bruteForce(pHome, pAway, SERIES_HOME_PATTERN_2_2_1_1_1);
    close(dp, bf, `pHome=${pHome} pAway=${pAway}：DP ${dp} vs 窮舉 ${bf}`);
    assert.ok(dp > 0 && dp < 1, `pHome=${pHome} pAway=${pAway} 應為 (0, 1) 內的機率`);
  }
});

test('主場優勢應提高系列賽勝率（同平均勝率下，主客分化＞均勻）', () => {
  // 平均單場勝率皆為 0.6：分化版（主 0.7／客 0.5）vs 均勻版（0.6／0.6）。
  // 2-2-1-1-1 下主場多一場，分化版應略高於 0.710208。
  const split = seriesWinProbability(0.7, 0.5);
  assert.ok(split > 0.710208, `主 0.7／客 0.5 應高於均勻 0.6 的 0.710208，實際 ${split}`);
  assert.ok(split < 0.75, `不應離譜地高，實際 ${split}`);
});

test('非法輸入應拋錯：勝率超出 [0, 1]、主客場安排長度不是 7', () => {
  assert.throws(() => seriesWinProbabilityUniform(-0.1), /0–1/);
  assert.throws(() => seriesWinProbabilityUniform(1.1), /0–1/);
  assert.throws(() => seriesWinProbabilityUniform(Number.NaN), /0–1/);
  assert.throws(() => seriesWinProbability(0.6, -0.2), /0–1/);
  assert.throws(() => seriesWinProbabilityUniform(0.6, [true, true]), /7/);
  assert.throws(
    () => seriesWinProbabilityUniform(0.6, [true, true, false, false, true, false, true, true]),
    /7/,
  );
});
