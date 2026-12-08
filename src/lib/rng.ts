/**
 * 可設種子的亂數（階段 2）
 * ============================================================
 * 模擬全程只用這裡的亂數，絕不用 Math.random，否則同種子跑兩次結果會不同。
 * 演算法：mulberry32（小、快、品質夠模擬用）。seed 為 32 位整數；
 * 字串種子先經 hashSeed 轉整數。同一 seed、同一呼叫順序 → 完全同一串數字。
 */
export interface Rng {
  /** [0, 1) 均勻亂數 */
  next(): number;
  /** [min, max] 均勻整數（含兩端） */
  nextInt(min: number, max: number): number;
  /** [min, max) 均勻實數 */
  nextFloat(min: number, max: number): number;
  /** 常態分布亂數（Box–Muller），mean ± sd */
  normal(mean: number, sd: number): number;
  /** 從陣列隨機挑一個 */
  pick<T>(arr: readonly T[]): T;
  /** Fisher–Yates 洗牌（不動原陣列，回傳新陣列） */
  shuffle<T>(arr: readonly T[]): T[];
  /** 機率 p 發生（p 為 0–1） */
  chance(p: number): boolean;
}

export function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Box–Muller 快取
  let spare: number | null = null;
  const normal = (mean: number, sd: number): number => {
    if (spare !== null) {
      const v = spare;
      spare = null;
      return mean + v * sd;
    }
    let u = 0, v = 0;
    while (u === 0) u = next();
    v = next();
    const mag = Math.sqrt(-2 * Math.log(u));
    spare = mag * Math.sin(2 * Math.PI * v);
    return mean + mag * Math.cos(2 * Math.PI * v) * sd;
  };
  return {
    next,
    nextInt: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    nextFloat: (min: number, max: number) => min + next() * (max - min),
    normal,
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    shuffle: <T>(arr: readonly T[]): T[] => {
      const out = [...arr];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    chance: (p: number) => next() < p,
  };
}
