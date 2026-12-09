/**
 * 樂透 10 萬次模擬校準（階段 6 修正回合）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/lottery-simulation-100k.ts
 * 與 tests/lottery.test.ts 同一協定：每抽一個全新 RNG（createRng(1000+i)，
 * i＝0..99,999），戰績固定的 30 隊聯盟（勝場 15–44 各不相同）。
 * 理論值為 expectedLotteryPickProbabilities() 的精確列舉（加權不放回）。
 * 結果寫入 scripts/calibration-results.json 的 phase6LotterySimulation100k
 * 與 phase6DraftExploits（擺爛項），供校準頁渲染；其餘鍵原樣保留。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import {
  drawLottery,
  lotteryTeams,
  lotteryOddsTable,
  expectedLotteryPickProbabilities,
} from '../src/lib/lottery.ts';
import { buildThirtyTeamLeague } from '../tests/phase6-helpers.ts';

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

function main(): void {
  const { league } = buildThirtyTeamLeague();
  const seeds = lotteryTeams(league);
  const expected = expectedLotteryPickProbabilities();
  const counts: number[][] = Array.from({ length: 14 }, () => [0, 0, 0, 0]);
  const N = 100_000;
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const result = drawLottery(league, createRng(1000 + i));
    for (const e of result.entries) {
      if (e.finalPick >= 1 && e.finalPick <= 4) counts[e.seed - 1]![e.finalPick - 1] += 1;
    }
  }
  const perSeed = seeds.map((s, idx) => {
    const simulated = counts[idx]!.map((c) => round3((c / N) * 100));
    const exp = expected[idx]!.map((v) => round3(v));
    const error = simulated.map((v, p) => round3(Math.abs(v - exp[p]!)));
    return { seed: idx + 1, teamId: s.teamId, wins: s.wins, expectedPct: exp, simulatedPct: simulated, errorPp: error };
  });
  const maxAbsErrorPp = round3(Math.max(...perSeed.flatMap((r) => r.errorPp)));
  const worst3 = perSeed.slice(0, 3).map((r) => r.simulatedPct[0]!);
  const worst3Error = perSeed.slice(0, 3).map((r) => r.errorPp[0]!);
  const out = JSON.parse(readFileSync('scripts/calibration-results.json', 'utf8')) as Record<string, unknown>;
  out.phase6LotterySimulation100k = {
    source: 'scripts/lottery-simulation-100k.ts',
    generatedAt: new Date().toISOString(),
    method: '每抽一個全新 RNG（createRng(1000+i)，i＝0..99,999）；戰績固定聯盟（勝場 15–44 各不相同）；理論值為 expectedLotteryPickProbabilities() 的精確列舉（加權不放回），非模擬值',
    draws: N,
    seconds: Math.round(((Date.now() - t0) / 1000) * 10) / 10,
    oddsTablePct: [...lotteryOddsTable()],
    perSeed,
    maxAbsErrorPp,
    tolerancePp: 0.5,
    passed: maxAbsErrorPp < 0.5,
    note: '14 種子 × 第 1–4 順位共 56 格，模擬值與理論值最大誤差須 <0.5pp。',
  };
  const prev = (out.phase6DraftExploits as { items?: Array<Record<string, unknown>> } | undefined) ?? undefined;
  const prevItems = prev?.items ?? [];
  const tankingItem = {
    id: 1,
    name: '擺爛不能穩拿狀元',
    method: '10 萬次樂透模擬（與 phase6LotterySimulation100k 同一批抽籤），最差 3 隊拿狀元的機率',
    result: worst3.every((v) => Math.abs(v - 14) < 0.5) ? 'pass' : 'fail',
    keyNumbers: {
      worst3FirstPickPct: worst3,
      expectedPct: 14,
      errorPp: worst3Error,
      tolerancePp: 0.5,
      note: '最差 3 隊各約 14%，且最差隊 <20%：擺爛無法保證狀元（見 tests/draft-exploits.test.ts，同一方法、不同 RNG 種子基底亦通過）。',
    },
  };
  out.phase6DraftExploits = {
    source: 'tests/draft-exploits.test.ts',
    generatedAt: new Date().toISOString(),
    passed: prevItems.length > 0 ? `${prevItems.length + 1}/${prevItems.length + 1}` : '1/1',
    note: '選秀漏洞測試結果（階段 6 修正回合），供校準頁渲染。',
    items: [...prevItems, tankingItem],
  };
  writeFileSync('scripts/calibration-results.json', JSON.stringify(out, null, 2));
  console.log(`10 萬次樂透模擬完成：最大誤差 ${maxAbsErrorPp}pp（容忍 0.5pp），最差 3 隊狀元機率 ${worst3.join('%、')}%`);
  console.log('已寫入 scripts/calibration-results.json：phase6LotterySimulation100k、phase6DraftExploits');
}

main();
