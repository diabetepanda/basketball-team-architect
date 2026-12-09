/**
 * 傷病模組測試（階段 7）
 * ============================================================
 * 覆蓋任務書第 10 項全部案例：
 * - 受傷機率隨耐久度／上場時間／疲勞／背靠背／年齡／傷病傾向／傷病史／訓練強度變化
 * - 輕／中／重傷恢復時間範圍
 * - 重傷永久下降（十字韌帶／阿基里斯腱速度彈跳下降明顯）
 * - 傷病史提高之後受傷機率
 * - 傷病特例金額與使用限制（超過額度簽約被擋、同一特例用兩次被擋、非賽季報銷不能申請）
 * - 帶傷上陣（能力打折、時間受限、惡化機率較高）
 * - 比賽中受傷退場且之後缺席
 * - 決定性（同一種子同一輸入，傷病結果相同；全程只用 rng.ts）
 * - 主控缺陣：失誤變多、節奏變慢從模擬中自然出現（無特例）
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import {
  advanceInjuries,
  applyDisabledPlayerException,
  applyGameInjuries,
  applyPermanentDecline,
  buildInjury,
  decidePlayThroughInjury,
  dpeAmountForPlayer,
  findDpe,
  injuryCatalog,
  injuryHistoryDiscount,
  injuryProbability,
  injurySalaryDiscount,
  maybeWorsenPlayThrough,
  recoverInjury,
  rollInjury,
  rollSeverity,
  useDpe,
  type GameInjury,
} from '../src/lib/injuries.ts';
import { injuryRiskFactor } from '../src/lib/valuation.ts';
import { expectedSalary } from '../src/lib/freeAgency.ts';
import { defaultRotation, applyMinutesCap, rotationWithoutInjured } from '../src/lib/rotation.ts';
import { simulateGame } from '../src/lib/sim.ts';
import { validateOffer, midLevelAmount } from '../src/lib/salary.ts';
import { applyTrade, validateTrade } from '../src/lib/trade.ts';
import { mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';
import { computeOverall } from '../src/lib/ratings.ts';
import { serializeLeague, deserializeLeague } from '../src/lib/rollover.ts';
import type { Injury, Player } from '../src/types.ts';

const DATE = '2026-10-21';

function baseCtx(over: Record<string, unknown> = {}) {
  return {
    date: DATE, minutes: 30, fatigue: 30, isBackToBack: false,
    ...over,
  } as Parameters<typeof injuryProbability>[1];
}

function historyEntry(severity: 'minor' | 'moderate' | 'major', gamesMissed = 10) {
  return {
    bodyPart: '膝蓋', injuryName: severity === 'major' ? '膝蓋十字韌帶撕裂' : '膝蓋挫傷',
    severity, gamesMissed, permanentDecline: {}, seasonYear: 2025, date: '2025-11-01',
  };
}

describe('injuryProbability：機率隨風險因子變化', () => {
  it('耐久度越低機率越高', () => {
    const low = mkPlayer('p-low', 'T1', { overall: 75 });
    low.ratings.durability = 50;
    const high = mkPlayer('p-high', 'T1', { overall: 75 });
    high.ratings.durability = 90;
    assert.ok(injuryProbability(low, baseCtx()) > injuryProbability(high, baseCtx()));
  });

  it('上場時間越長、疲勞越高、背靠背機率越高', () => {
    const p = mkPlayer('p', 'T1', { overall: 75 });
    assert.ok(injuryProbability(p, baseCtx({ minutes: 40 })) > injuryProbability(p, baseCtx({ minutes: 15 })));
    assert.ok(injuryProbability(p, baseCtx({ fatigue: 90 })) > injuryProbability(p, baseCtx({ fatigue: 0 })));
    assert.ok(injuryProbability(p, baseCtx({ isBackToBack: true })) > injuryProbability(p, baseCtx({ isBackToBack: false })));
  });

  it('年齡越大、傷病傾向者機率越高', () => {
    const young = mkPlayer('p-y', 'T1', { overall: 75, age: 22 });
    const old = mkPlayer('p-o', 'T1', { overall: 75, age: 38 });
    assert.ok(injuryProbability(old, baseCtx()) > injuryProbability(young, baseCtx()));
    const p = mkPlayer('p', 'T1', { overall: 75 });
    assert.ok(injuryProbability(p, baseCtx({ injuryProne: true })) > injuryProbability(p, baseCtx({ injuryProne: false })));
  });

  it('傷病史越多機率越高（重傷史加權更重）', () => {
    const clean = mkPlayer('p-clean', 'T1', { overall: 75 });
    const oneMinor = mkPlayer('p-minor', 'T1', { overall: 75 });
    oneMinor.injuryHistory = [historyEntry('minor')];
    const threeMajor = mkPlayer('p-major', 'T1', { overall: 75 });
    threeMajor.injuryHistory = [historyEntry('major'), historyEntry('major'), historyEntry('major')];
    const pc = injuryProbability(clean, baseCtx());
    const pm = injuryProbability(oneMinor, baseCtx());
    const pj = injuryProbability(threeMajor, baseCtx());
    assert.ok(pm > pc);
    assert.ok(pj > pm);
  });

  it('傷病史因子有上限（階段 7 收尾：上限 1.4，舊傷再多也不超過）', () => {
    const p = mkPlayer('p-history-cap', 'T1', { overall: 75 });
    p.ratings.durability = 75;
    p.injuryHistory = Array.from({ length: 30 }, () => historyEntry('minor'));
    // 其餘因子皆為 1（27 歲 prime、30 分鐘、疲勞 30、非背靠背、正常訓練），
    // 機率應等於基線 × 上限；舊值上限 2.0 時此值為基線 × 2.0。
    const got = injuryProbability(p, baseCtx());
    const want = BALANCE.injury.basePerGame * BALANCE.injury.historyFactorMax;
    assert.ok(Math.abs(got - want) < 1e-12, `30 次舊傷者機率應為基線 × ${BALANCE.injury.historyFactorMax}＝${want}，實際 ${got}`);
  });

  it('訓練強度越高機率越高（light < normal < high）', () => {
    const p = mkPlayer('p', 'T1', { overall: 75 });
    const light = injuryProbability(p, baseCtx({ trainingIntensity: 'light' }));
    const normal = injuryProbability(p, baseCtx({ trainingIntensity: 'normal' }));
    const high = injuryProbability(p, baseCtx({ trainingIntensity: 'high' }));
    assert.ok(light < normal && normal < high);
  });

  it('基準球員機率等於設定檔基線 0.0085', () => {
    const p = mkPlayer('p', 'T1', { overall: 75 });
    p.ratings.durability = 75;
    assert.equal(injuryProbability(p, baseCtx()), BALANCE.injury.basePerGame);
  });
});

describe('恢復時間範圍', () => {
  it('嚴重程度分布約為輕傷 55%／中傷 30%／重傷 15%（統計檢定）', () => {
    const counts = { minor: 0, moderate: 0, major: 0 };
    const rng = createRng(1);
    const N = 10000;
    for (let i = 0; i < N; i++) {
      const p = mkPlayer('p', 'T1', { overall: 75 });
      counts[rollSeverity(p, baseCtx(), rng)]++;
    }
    assert.ok(counts.minor / N > 0.52 && counts.minor / N < 0.58, `輕傷率應約 0.55，實際 ${counts.minor / N}`);
    assert.ok(counts.moderate / N > 0.27 && counts.moderate / N < 0.33, `中傷率應約 0.30，實際 ${counts.moderate / N}`);
    assert.ok(counts.major / N > 0.13 && counts.major / N < 0.17, `重傷率應約 0.15，實際 ${counts.major / N}`);
  });

  it('輕傷 1–7 天、中傷 14–42 天、重傷 180–330 天', () => {
    const rng = createRng(42);
    for (const severity of ['minor', 'moderate', 'major'] as const) {
      const p = mkPlayer(`p-${severity}`, 'T1', { overall: 75 });
      const injury = rollInjury(p, baseCtx({ forceSeverity: severity }), rng);
      assert.ok(injury, `${severity} 應抽出傷病`);
      const entry = injuryCatalog().find((c) => c.name === injury!.injuryName)!;
      const days = (new Date(injury!.expectedReturnOn!) as unknown as number) - (new Date(DATE) as unknown as number);
      const daysNum = days / 86400000;
      assert.ok(
        daysNum >= entry.recoveryDaysMin && daysNum <= entry.recoveryDaysMax,
        `${severity} 恢復 ${daysNum} 天應在 [${entry.recoveryDaysMin}, ${entry.recoveryDaysMax}] 內`,
      );
    }
  });

  it('重傷預計復出日在季末之後即為賽季報銷', () => {
    const p = mkPlayer('p', 'T1', { overall: 75 });
    const injury = rollInjury(p, baseCtx({ forceSeverity: 'major', forceCatalogName: '膝蓋十字韌帶撕裂' }), createRng(7));
    assert.ok(injury);
    assert.equal(injury!.isSeasonEnding, true);
    assert.ok(injury!.expectedReturnOn! > '2027-04-01');
  });

  it('輕傷不會是賽季報銷', () => {
    const p = mkPlayer('p', 'T1', { overall: 75 });
    const injury = rollInjury(p, baseCtx({ forceSeverity: 'minor' }), createRng(7));
    assert.ok(injury);
    assert.equal(injury!.isSeasonEnding, false);
  });
});

describe('重傷永久下降', () => {
  function recoveredDecline(catalogName: string): { speed: number; vertical: number; overallBefore: number; overallAfter: number } {
    const p = mkPlayer('p', 'T1', { overall: 80 });
    p.ratings.speed = 80;
    p.ratings.vertical = 80;
    const injury = rollInjury(
      p,
      baseCtx({ forceSeverity: 'major', forceCatalogName: catalogName }),
      createRng(11),
    );
    assert.ok(injury, catalogName);
    // 關掉復發，單測永久下降
    injury!.recurrenceRate = 0;
    p.injury = injury!;
    p.health = 'injured';
    // 以公式重算的 Overall 為基準（mkPlayer 的 overall 是寫死值，
    // 與 computeOverall 的公式值可能差 1 點；比較須用同一口徑）。
    const overallBefore = computeOverall(p.position, p.ratings);
    p.overall = overallBefore;
    const result = recoverInjury(p, injury!.expectedReturnOn!, createRng(3));
    assert.equal(result.recovered, true);
    return {
      speed: p.ratings.speed - 80,
      vertical: p.ratings.vertical - 80,
      overallBefore,
      overallAfter: p.overall,
    };
  }

  it('十字韌帶撕裂：速度 −4、彈跳 −4', () => {
    const d = recoveredDecline('膝蓋十字韌帶撕裂');
    assert.equal(d.speed, -4);
    assert.equal(d.vertical, -4);
    // 4 項能力各降 3–4 點，Overall 只微降（32 項加權平均，四捨五入後可能不變）
    assert.ok(d.overallAfter <= d.overallBefore);
  });

  it('阿基里斯腱斷裂：速度 −5、彈跳 −5（比十字韌帶更重）', () => {
    const d = recoveredDecline('阿基里斯腱斷裂');
    assert.equal(d.speed, -5);
    assert.equal(d.vertical, -5);
    assert.ok(d.overallAfter <= d.overallBefore);
  });

  it('輕傷復出幾乎無永久下降', () => {
    const p = mkPlayer('p', 'T1', { overall: 80 });
    const injury = rollInjury(p, baseCtx({ forceSeverity: 'minor', forceCatalogName: '腳踝扭傷' }), createRng(11));
    assert.ok(injury);
    injury!.recurrenceRate = 0;
    p.injury = injury!;
    p.health = 'injured';
    const before = { ...p.ratings };
    const result = recoverInjury(p, injury!.expectedReturnOn!, createRng(3));
    assert.equal(result.recovered, true);
    assert.deepEqual(result.appliedDecline, {});
    assert.equal(p.ratings.speed, before.speed);
  });

  it('復發：復出日當天有機率同一部位再傷一次', () => {
    const p = mkPlayer('p', 'T1', { overall: 80 });
    const injury = rollInjury(p, baseCtx({ forceSeverity: 'minor', forceCatalogName: '腳踝扭傷' }), createRng(11));
    assert.ok(injury);
    injury!.recurrenceRate = 1; // 強制復發
    p.injury = injury!;
    p.health = 'injured';
    const result = recoverInjury(p, injury!.expectedReturnOn!, createRng(3));
    assert.equal(result.recurred, true);
    assert.equal(result.recovered, false);
    assert.ok(p.injury);
    assert.equal(p.injury!.injuryName, '腳踝扭傷');
    assert.equal(p.health, 'injured');
  });

  it('applyPermanentDecline 能力值下限 25', () => {
    const p = mkPlayer('p', 'T1', { overall: 75 });
    p.ratings.speed = 26;
    const fake: Injury = {
      id: 'x', playerId: p.id, description: 'x', severity: 'major',
      startedOn: DATE, expectedReturnOn: '2027-06-01', gamesMissed: 0,
      permanentEffect: { speed: -5 }, bodyPart: '阿基里斯腱',
      injuryName: '阿基里斯腱斷裂', recurrenceRate: 0, isSeasonEnding: true,
    };
    const applied = applyPermanentDecline(p, fake);
    assert.equal(p.ratings.speed, 25);
    assert.equal(applied.speed, -1);
  });
});

describe('估價與行情反映傷病風險', () => {
  it('重傷史球員估價打折、期望薪資打折；無傷病史者不變', () => {
    const clean = mkPlayer('p-clean', 'T1', { overall: 85 });
    const hurt = mkPlayer('p-hurt', 'T1', { overall: 85 });
    hurt.injuryHistory = [historyEntry('major', 60), historyEntry('major', 55)];
    assert.ok(injuryRiskFactor(hurt) < injuryRiskFactor(clean));
    assert.equal(injuryHistoryDiscount(clean), 1);
    assert.ok(injurySalaryDiscount(hurt) < 1);
    assert.ok(expectedSalary(hurt, 2026) < expectedSalary(clean, 2026));
  });

  it('當前重傷者期望薪資再打折', () => {
    const p = mkPlayer('p', 'T1', { overall: 85 });
    const base = expectedSalary(p, 2026);
    const injury = rollInjury(p, baseCtx({ forceSeverity: 'major', forceCatalogName: '阿基里斯腱斷裂' }), createRng(5));
    assert.ok(injury);
    p.injury = injury!;
    p.health = 'injured';
    assert.ok(expectedSalary(p, 2026) < base);
  });
});

describe('傷病特例（DPE）', () => {
  function dpeLeague(): { league: ReturnType<typeof mkLeague>; star: Player; team: ReturnType<typeof mkTeam> } {
    const star = mkPlayer('star', 'T1', { overall: 88, age: 28 });
    const team = mkTeam('T1', [star]);
    const league = mkLeague([team], [star], { userTeamId: 'T1', currentDate: '2026-11-01' });
    mkContract(league, star, 'T1', [20_000_000], { yearsRemaining: 3 });
    return { league, star, team };
  }

  it('金額＝min(年薪 50%，全額中產 fullMLE)', () => {
    const { league, star } = dpeLeague();
    // 年薪 20M 的 50%＝10M，全額中產 2026 約 15.04M → 取 10M
    assert.equal(dpeAmountForPlayer(league, star, 2026), 10_000_000);
    const rich = mkPlayer('rich', 'T1', { overall: 95 });
    const team2 = mkTeam('T2', [rich]);
    const league2 = mkLeague([team2], [rich], { userTeamId: 'T2', currentDate: '2026-11-01' });
    mkContract(league2, rich, 'T2', [40_000_000], { yearsRemaining: 3 });
    // 年薪 40M 的 50%＝20M > 全額中產 → 取全額中產
    assert.equal(dpeAmountForPlayer(league2, rich, 2026), midLevelAmount('fullMLE', 2026));
  });

  it('賽季報銷才能申請；申請成功後特例在清單內', () => {
    const { league, star } = dpeLeague();
    const injury = rollInjury(star, baseCtx({ forceSeverity: 'major', forceCatalogName: '阿基里斯腱斷裂' }), createRng(5));
    assert.ok(injury);
    star.injury = injury!;
    star.health = 'injured';
    const res = applyDisabledPlayerException(league, 'T1', 'star', '2026-11-01');
    assert.equal(res.ok, true);
    assert.ok(res.dpe);
    assert.equal(res.dpe!.amount, 10_000_000);
    assert.equal(findDpe(league, res.dpe!.id)?.used, false);
  });

  it('非賽季報銷不能申請', () => {
    const { league, star } = dpeLeague();
    const injury = rollInjury(star, baseCtx({ forceSeverity: 'minor' }), createRng(5));
    assert.ok(injury);
    star.injury = injury!;
    star.health = 'injured';
    const res = applyDisabledPlayerException(league, 'T1', 'star', '2026-11-01');
    assert.equal(res.ok, false);
    assert.match(res.violations.join(''), /賽季報銷|並非賽季報銷/);
  });

  it('超過額度簽約被擋（validateOffer）', () => {
    const { league, star } = dpeLeague();
    const injury = rollInjury(star, baseCtx({ forceSeverity: 'major', forceCatalogName: '阿基里斯腱斷裂' }), createRng(5));
    star.injury = injury!;
    star.health = 'injured';
    const res = applyDisabledPlayerException(league, 'T1', 'star', '2026-11-01');
    assert.equal(res.ok, true);
    const dpe = res.dpe!;
    const over = validateOffer(
      { team: league.teams[0]!, players: league.players, seasonYear: 2026, dpe: { id: dpe.id, amount: dpe.amount } },
      { playerId: 'fa', teamId: 'T1', years: 1, annualSalaries: [11_000_000], exception: 'dpe', dpeId: dpe.id },
    );
    assert.equal(over.ok, false);
    assert.match(over.violations.join(''), /額度不足/);
    const within = validateOffer(
      { team: league.teams[0]!, players: league.players, seasonYear: 2026, dpe: { id: dpe.id, amount: dpe.amount } },
      { playerId: 'fa', teamId: 'T1', years: 1, annualSalaries: [9_000_000], exception: 'dpe', dpeId: dpe.id },
    );
    assert.equal(within.ok, true);
  });

  it('同一特例用兩次被擋', () => {
    const { league, star } = dpeLeague();
    const injury = rollInjury(star, baseCtx({ forceSeverity: 'major', forceCatalogName: '阿基里斯腱斷裂' }), createRng(5));
    star.injury = injury!;
    star.health = 'injured';
    const res = applyDisabledPlayerException(league, 'T1', 'star', '2026-11-01');
    assert.equal(res.ok, true);
    const first = useDpe(league, res.dpe!.id, '2026-11-02');
    assert.equal(first.ok, true);
    const second = useDpe(league, res.dpe!.id, '2026-11-03');
    assert.equal(second.ok, false);
    assert.match(second.violations.join(''), /只能用一次/);
  });

  it('同一球員已有未使用特例時不能重複申請', () => {
    const { league, star } = dpeLeague();
    const injury = rollInjury(star, baseCtx({ forceSeverity: 'major', forceCatalogName: '阿基里斯腱斷裂' }), createRng(5));
    star.injury = injury!;
    star.health = 'injured';
    const first = applyDisabledPlayerException(league, 'T1', 'star', '2026-11-01');
    assert.equal(first.ok, true);
    const second = applyDisabledPlayerException(league, 'T1', 'star', '2026-11-02');
    assert.equal(second.ok, false);
  });

  it('用 DPE 交易換入薪資不超過額度的球員可通過、超過被擋', () => {
    // T1：14 人（含賽季報銷球星 20M）＋DPE 10M；T2：15 人（含 5M 球員）
    const star = mkPlayer('star', 'T1', { overall: 88, age: 28 });
    const t1Players: Player[] = [star];
    for (let i = 0; i < 13; i++) t1Players.push(mkPlayer(`T1-f${i}`, 'T1', { overall: 70, age: 25 }));
    const cheap = mkPlayer('cheap', 'T2', { overall: 76, age: 26 });
    const t2Players: Player[] = [cheap];
    for (let i = 0; i < 14; i++) t2Players.push(mkPlayer(`T2-f${i}`, 'T2', { overall: 70, age: 25 }));
    const t1 = mkTeam('T1', t1Players);
    const t2 = mkTeam('T2', t2Players);
    const league = mkLeague([t1, t2], [...t1Players, ...t2Players], {
      userTeamId: 'T1', currentDate: '2026-12-01', phase: 'regular',
    });
    mkContract(league, star, 'T1', [20_000_000], { yearsRemaining: 3 });
    for (const p of t1Players.slice(1)) mkContract(league, p, 'T1', [1_270_000], { yearsRemaining: 2 });
    mkContract(league, cheap, 'T2', [5_000_000], { yearsRemaining: 2 });
    for (const p of t2Players.slice(1)) mkContract(league, p, 'T2', [1_270_000], { yearsRemaining: 2 });
    const injury = rollInjury(star, baseCtx({ forceSeverity: 'major', forceCatalogName: '阿基里斯腱斷裂' }), createRng(5));
    star.injury = injury!;
    star.health = 'injured';
    const dpe = applyDisabledPlayerException(league, 'T1', 'star', '2026-12-01');
    assert.equal(dpe.ok, true);
    const okTrade = validateTrade(league, {
      fromTeamId: 'T1', toTeamId: 'T2',
      fromPlayers: [], toPlayers: ['cheap'], fromPicks: [], toPicks: [],
      fromDpeId: dpe.dpe!.id,
    }, '2026-12-01');
    assert.equal(okTrade.ok, true, okTrade.violations.join('；'));
    const done = applyTrade(league, {
      fromTeamId: 'T1', toTeamId: 'T2',
      fromPlayers: [], toPlayers: ['cheap'], fromPicks: [], toPicks: [],
      fromDpeId: dpe.dpe!.id,
    }, '2026-12-01');
    assert.equal(done.ok, true, done.violations.join('；'));
    assert.equal(findDpe(league, dpe.dpe!.id)?.used, true);
    // 同一特例再用一次：交易驗證應擋下
    const again = validateTrade(league, {
      fromTeamId: 'T1', toTeamId: 'T2',
      fromPlayers: [], toPlayers: ['cheap'], fromPicks: [], toPicks: [],
      fromDpeId: dpe.dpe!.id,
    }, '2026-12-01');
    assert.equal(again.ok, false);
  });
});

describe('帶傷上陣', () => {
  function minorInjured(overall = 85): Player {
    const p = mkPlayer('p', 'T1', { overall, age: 28 });
    const injury = rollInjury(p, baseCtx({ forceSeverity: 'minor' }), createRng(5));
    assert.ok(injury);
    p.injury = injury!;
    p.health = 'injured';
    return p;
  }

  it('玩家明確決定優先：true 硬上、false 不硬上', () => {
    const p = minorInjured();
    assert.equal(
      decidePlayThroughInjury(p, { isPlayoff: true }, createRng(1), { playerChoice: true }),
      true,
    );
    assert.equal(
      decidePlayThroughInjury(p, { isPlayoff: true }, createRng(1), { playerChoice: false }),
      false,
    );
  });

  it('玩家隊未明確決定時預設不硬上；非季後賽無明確決定時不硬上', () => {
    const p = minorInjured();
    assert.equal(
      decidePlayThroughInjury(p, { isPlayoff: true, isEliminationGame: true }, createRng(1), { isUserTeam: true }),
      false,
    );
    const p2 = minorInjured();
    assert.equal(decidePlayThroughInjury(p2, { isPlayoff: false }, createRng(1)), false);
  });

  it('中傷／重傷的 AI 決策一律不硬上（明確決定仍優先，由 UI 層不提供中傷選項來擋）', () => {
    const p2 = mkPlayer('p2', 'T1', { overall: 90 });
    const injury2 = rollInjury(p2, baseCtx({ forceSeverity: 'moderate' }), createRng(5));
    p2.injury = injury2!;
    p2.health = 'injured';
    assert.equal(decidePlayThroughInjury(p2, { isPlayoff: true, isEliminationGame: true }, createRng(1)), false);
    const p3 = mkPlayer('p3', 'T1', { overall: 90 });
    const injury3 = rollInjury(p3, baseCtx({ forceSeverity: 'major', forceCatalogName: '阿基里斯腱斷裂' }), createRng(5));
    p3.injury = injury3!;
    p3.health = 'injured';
    assert.equal(decidePlayThroughInjury(p3, { isPlayoff: true, isEliminationGame: true }, createRng(1)), false);
  });

  it('AI：球星＋淘汰賽比角色球員＋非淘汰賽更可能硬上', () => {
    const star = minorInjured(90);
    const role = minorInjured(74);
    let starCount = 0;
    let roleCount = 0;
    const N = 300;
    for (let i = 0; i < N; i++) {
      if (decidePlayThroughInjury(star, { isPlayoff: true, isEliminationGame: true, seriesWins: 2, seriesLosses: 3, gameNumber: 6 }, createRng(10000 + i))) starCount++;
      if (decidePlayThroughInjury(role, { isPlayoff: true, seriesWins: 3, seriesLosses: 1, gameNumber: 2 }, createRng(10000 + i))) roleCount++;
    }
    assert.ok(starCount > N * 0.5, `球星淘汰賽硬上率應 >50%，實際 ${starCount}/${N}`);
    assert.ok(roleCount < starCount, `角色球員硬上率（${roleCount}）應低於球星（${starCount}）`);
  });

  it('帶傷上陣惡化機率約 20%（統計檢定）', () => {
    const p = minorInjured();
    let worsened = 0;
    const N = 500;
    for (let i = 0; i < N; i++) {
      if (maybeWorsenPlayThrough(p, DATE, createRng(20000 + i))) worsened++;
    }
    const rate = worsened / N;
    assert.ok(rate > 0.14 && rate < 0.26, `惡化率應約 0.2，實際 ${rate}`);
  });

  it('惡化後為同一部位的中傷', () => {
    const p = minorInjured();
    const bodyPart = p.injury!.bodyPart;
    let found: Injury | null = null;
    for (let i = 0; i < 200 && !found; i++) {
      found = maybeWorsenPlayThrough(p, DATE, createRng(30000 + i));
    }
    assert.ok(found);
    assert.equal(found!.severity, 'moderate');
    assert.equal(found!.bodyPart, bodyPart);
  });

  it('帶傷上陣分鐘上限：applyMinutesCap 把硬上者夾到 20 分鐘，總和仍為 240', () => {
    const players: Player[] = [];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    for (let i = 0; i < 10; i++) {
      players.push(mkPlayer(`p${i}`, 'T1', { overall: 78, position: positions[i % 5] }));
    }
    const plan = defaultRotation(players);
    const starId = plan.starters[0]!;
    assert.ok(plan.targetMinutes[starId]! > 20);
    const capped = applyMinutesCap(plan, { [starId]: 20 }, players);
    assert.equal(capped.targetMinutes[starId], 20);
    const sum = Object.values(capped.targetMinutes).reduce((a, b) => a + b, 0);
    assert.equal(sum, 240);
  });
});

describe('比賽中受傷與遞補', () => {
  function twoTeams(): { home: Player[]; away: Player[] } {
    const home: Player[] = [];
    const away: Player[] = [];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    for (let i = 0; i < 10; i++) {
      const p = mkPlayer(`H${i}`, 'H', { overall: 78, position: positions[i % 5], age: 27 });
      p.ratings.durability = 40;
      p.fatigue = 80;
      home.push(p);
      const q = mkPlayer(`A${i}`, 'A', { overall: 76, position: positions[i % 5], age: 27 });
      q.ratings.durability = 40;
      q.fatigue = 80;
      away.push(q);
    }
    return { home, away };
  }

  it('比賽中受傷退場：上場分鐘遠低於目標分鐘', () => {
    const { home, away } = twoTeams();
    const homeRot = defaultRotation(home);
    const awayRot = defaultRotation(away);
    // probe-g2（2026-10-21）：H1 背部椎間盤突出（中傷）、第 7 分鐘退場
    const result = simulateGame(
      {
        gameId: 'probe-g2', date: DATE, season: 2026,
        home: { teamId: 'H', players: structuredClone(home), rotation: homeRot, isBackToBack: true },
        away: { teamId: 'A', players: structuredClone(away), rotation: awayRot, isBackToBack: true },
      },
      createRng(1),
      { injuries: true },
    );
    assert.ok(result.injuries.length >= 1, '本場應至少有一人受傷');
    const inj = result.injuries[0]!;
    const row = result.game.boxScore.find((b) => b.playerId === inj.playerId);
    assert.ok(row, '受傷者應有 box score 列（有上場才記傷病）');
    const target = (inj.teamId === 'H' ? homeRot : awayRot).targetMinutes[inj.playerId]!;
    assert.ok(row!.minutes < target, `受傷者上場 ${row!.minutes} 分鐘應小於目標 ${target} 分鐘`);
    assert.equal(inj.playerId, 'H1');
    assert.equal(inj.injury.injuryName, '背部椎間盤突出');
    assert.equal(inj.injury.severity, 'moderate');
  });

  it('受傷者之後比賽缺席：applyGameInjuries 後輪替排除受傷者', () => {
    const { home, away } = twoTeams();
    const league = mkLeague(
      [mkTeam('H', home), mkTeam('A', away)],
      [...home, ...away],
      { userTeamId: 'A', currentDate: DATE },
    );
    const homeRot = defaultRotation(home);
    const awayRot = defaultRotation(away);
    const result = simulateGame(
      {
        gameId: 'probe-g2', date: DATE, season: 2026,
        home: { teamId: 'H', players: structuredClone(home), rotation: homeRot, isBackToBack: true },
        away: { teamId: 'A', players: structuredClone(away), rotation: awayRot, isBackToBack: true },
      },
      createRng(1),
      { injuries: true },
    );
    assert.ok(result.injuries.length >= 1);
    const applied = applyGameInjuries(league, result.injuries, DATE);
    assert.equal(applied.applied.length, result.injuries.length);
    for (const gi of result.injuries) {
      const p = league.players.find((x) => x.id === gi.playerId)!;
      assert.equal(p.health, 'injured');
      assert.ok(p.injury);
      const nextRot = defaultRotation(league.players.filter((x) => x.teamId === gi.teamId));
      assert.ok(
        ![...nextRot.starters, ...nextRot.benchOrder].includes(gi.playerId),
        `受傷者 ${gi.playerId} 不應出現在下一場輪替`,
      );
    }
    // 其他球隊的中傷以上寫入歷史與通知（玩家隊自己的傷病走 seasonFlow
    // 的 injury 暫停，不進此表）；輕傷不寫歷史。
    const notable = result.injuries.filter(
      (gi) => gi.teamId !== league.userTeamId && gi.injury.severity !== 'minor',
    );
    assert.ok(notable.length >= 1, '本場應至少有一筆他隊中傷以上');
    assert.equal(league.history.length, notable.length);
    assert.ok(league.history.every((h) => h.kind === 'injury'));
    assert.equal(league.injuryNotices!.length, notable.length);
    assert.equal(league.injuryNotices![0]!.playerId, notable[0]!.playerId);
  });

  it('rotationWithoutInjured：主力缺陣時替補遞補先發、總和仍為 240', () => {
    const players: Player[] = [];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    for (let i = 0; i < 15; i++) {
      players.push(mkPlayer(`p${i}`, 'T1', { overall: 80 - i, position: positions[i % 5] }));
    }
    const plan = defaultRotation(players);
    const starId = plan.starters[0]!;
    const injured = structuredClone(players);
    const star = injured.find((p) => p.id === starId)!;
    star.health = 'injured';
    star.injury = {
      id: 'inj-x', playerId: starId, description: 'x', severity: 'moderate',
      startedOn: DATE, expectedReturnOn: '2026-11-20', gamesMissed: 0, permanentEffect: {},
      bodyPart: '腿筋', injuryName: '腿筋拉傷', recurrenceRate: 0.1, isSeasonEnding: false,
    };
    const next = rotationWithoutInjured(plan, injured);
    assert.ok(!next.starters.includes(starId));
    assert.ok(!next.benchOrder.includes(starId));
    assert.equal(next.starters.length, 5);
    const sum = Object.values(next.targetMinutes).reduce((a, b) => a + b, 0);
    assert.equal(sum, 240);
  });

  it('rotationWithoutInjured：帶傷上陣者不在底層輪替時仍須被擠進去（非靜默排除）', () => {
    // 2026-12-09 真 bug：底層輪替由 defaultRotation 產生（排除所有受傷者），
    // 先發／替補皆已滿額、無缺可補，includeIds 的硬上者整場 0 分鐘。
    const players: Player[] = [];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    for (let i = 0; i < 15; i++) {
      players.push(mkPlayer(`p${i}`, 'T1', { overall: 80 - i, position: positions[i % 5] }));
    }
    // 受傷球星（Overall 95，全隊最高）不在底層輪替內。
    const star = mkPlayer('star', 'T1', { overall: 95, position: 'C' });
    star.health = 'injured';
    star.injury = {
      id: 'inj-star', playerId: 'star', description: 'x', severity: 'minor',
      startedOn: DATE, expectedReturnOn: '2026-11-20', gamesMissed: 0, permanentEffect: {},
      bodyPart: '腳踝', injuryName: '腳踝扭傷', recurrenceRate: 0.1, isSeasonEnding: false,
    };
    const all = [...players, star];
    const rawPlan = defaultRotation(all);
    assert.ok(!rawPlan.starters.includes('star'), '底層輪替（defaultRotation）本來就不含受傷球星');
    assert.ok(!rawPlan.benchOrder.includes('star'));
    // 季後賽底層輪替的替補為 3 人（playoffRotation 已裁到 rotationSize−5），
    // 此處比照裁掉，讓 benchSize=3 的語意與正式路徑一致。
    const plan = { ...rawPlan, benchOrder: rawPlan.benchOrder.slice(0, 3) };
    const next = rotationWithoutInjured(plan, all, ['star'], { benchSize: 3 });
    assert.ok(next.starters.includes('star'), 'Overall 最高的硬上者應被擠進先發');
    assert.equal(next.starters.length, 5);
    assert.equal(next.benchOrder.length, 3);
    assert.equal(new Set([...next.starters, ...next.benchOrder]).size, 8);
    const sum = Object.values(next.targetMinutes).reduce((a, b) => a + b, 0);
    assert.equal(sum, 240);
    // 被擠掉者為最弱先發／最弱替補，其餘健康球員皆仍在輪替內。
    assert.ok(!next.starters.includes(plan.starters[4]!) || next.benchOrder.includes(plan.starters[4]!));
  });

  it('rotationWithoutInjured：帶傷上陣者 Overall 低於先發時擠進替補', () => {
    const players: Player[] = [];
    const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    for (let i = 0; i < 15; i++) {
      players.push(mkPlayer(`p${i}`, 'T1', { overall: 85 - i, position: positions[i % 5] }));
    }
    const role = mkPlayer('role', 'T1', { overall: 74, position: 'SG' });
    role.health = 'injured';
    role.injury = {
      id: 'inj-role', playerId: 'role', description: 'x', severity: 'minor',
      startedOn: DATE, expectedReturnOn: '2026-11-20', gamesMissed: 0, permanentEffect: {},
      bodyPart: '腳踝', injuryName: '腳踝扭傷', recurrenceRate: 0.1, isSeasonEnding: false,
    };
    const all = [...players, role];
    const rawPlan = defaultRotation(all);
    const plan = { ...rawPlan, benchOrder: rawPlan.benchOrder.slice(0, 3) };
    const next = rotationWithoutInjured(plan, all, ['role'], { benchSize: 3 });
    assert.ok(!next.starters.includes('role'), 'Overall 低於先發者不應進先發');
    assert.ok(next.benchOrder.includes('role'), '硬上者應被擠進替補');
    assert.equal(next.starters.length, 5);
    assert.equal(next.benchOrder.length, 3);
    const sum = Object.values(next.targetMinutes).reduce((a, b) => a + b, 0);
    assert.equal(sum, 240);
  });

  it('每日推進：復出日到了就復出、缺席場數累計', () => {
    const p = mkPlayer('p', 'T1', { overall: 78 });
    const injury = rollInjury(p, baseCtx({ forceSeverity: 'minor', forceCatalogName: '腳踝扭傷' }), createRng(5));
    assert.ok(injury);
    injury!.recurrenceRate = 0;
    p.injury = injury!;
    p.health = 'injured';
    const league = mkLeague([mkTeam('T1', [p])], [p], { userTeamId: 'T1', currentDate: DATE });
    // 受傷當天球隊有比賽：當天不計缺席（打了一部分）
    const r0 = advanceInjuries(league, DATE, createRng(1), { gamesToday: new Set(['T1']) });
    assert.equal(r0.stillInjured, 1);
    assert.equal(p.injury!.gamesMissed, 0);
    // 隔天球隊有比賽：缺席 ＋1
    const r1 = advanceInjuries(league, '2026-10-22', createRng(1), { gamesToday: new Set(['T1']) });
    assert.equal(p.injury!.gamesMissed, 1);
    assert.equal(r1.stillInjured, 1);
    // 復出日：復出
    const r2 = advanceInjuries(league, injury!.expectedReturnOn!, createRng(1), { gamesToday: new Set(['T1']) });
    assert.equal(r2.recovered.length, 1);
    assert.equal(p.health, 'healthy');
    assert.equal(p.injury, null);
    assert.equal(p.injuryHistory!.length, 1);
    assert.equal(p.injuryHistory![0]!.injuryName, '腳踝扭傷');
  });
});

describe('injuryHistoryCount：受傷時遞增、讀檔後保留（階段 7 收尾）', () => {
  function leagueWithPlayer(count?: number): { league: ReturnType<typeof mkLeague>; player: Player } {
    const p = mkPlayer('P1', 'T1', { overall: 85, position: 'PG', age: 28 });
    if (count !== undefined) p.injuryHistoryCount = count;
    const league = mkLeague(
      [mkTeam('T1', [p])],
      [p],
      { userTeamId: 'T1', currentDate: DATE },
    );
    return { league, player: p };
  }

  function gameInjury(playerId: string, date: string): GameInjury {
    return {
      playerId, teamId: 'T1',
      injury: {
        id: `inj-${playerId}-${date}`, playerId, description: '膝蓋十字韌帶撕裂（重傷）',
        severity: 'major', startedOn: date, expectedReturnOn: '2027-06-01',
        gamesMissed: 0, permanentEffect: {}, bodyPart: '膝蓋',
        injuryName: '膝蓋十字韌帶撕裂', recurrenceRate: 0.1, isSeasonEnding: true,
      },
      exitMinute: 5, quarter: 1,
    };
  }

  it('比賽新傷掛上時 injuryHistoryCount ＋1（缺失視為 0）；重複套用同一傷病不重複計', () => {
    const { league, player } = leagueWithPlayer();
    assert.equal(player.injuryHistoryCount, undefined);
    const applied = applyGameInjuries(league, [gameInjury('P1', DATE)], DATE);
    assert.equal(applied.applied.length, 1);
    assert.equal(player.injuryHistoryCount, 1);
    // 養傷期間再次套用同一傷病應被跳過（不覆蓋舊傷），計數不變。
    const again = applyGameInjuries(league, [gameInjury('P1', DATE)], DATE);
    assert.equal(again.applied.length, 0);
    assert.equal(player.injuryHistoryCount, 1);
  });

  it('傷癒後再次受傷計數再 ＋1；存檔讀檔後保留', () => {
    const { league: lg, player } = leagueWithPlayer();
    applyGameInjuries(lg, [gameInjury('P1', DATE)], DATE);
    assert.equal(player.injuryHistoryCount, 1);
    // 傷癒（清掉當前傷病，模擬復出），再受一次新傷。
    player.injury = null;
    player.health = 'healthy';
    applyGameInjuries(lg, [gameInjury('P1', '2026-12-01')], '2026-12-01');
    assert.equal(player.injuryHistoryCount, 2);
    // 讀檔後保留（舊存檔缺失時視為 0，見 types.ts 註解）。
    const restored = deserializeLeague(serializeLeague(lg));
    const restoredPlayer = restored.players.find((x) => x.id === 'P1')!;
    assert.equal(restoredPlayer.injuryHistoryCount, 2);
  });
});

describe('決定性', () => {
  it('同一種子同一輸入，rollInjury 結果完全相同', () => {
    const mk = () => {
      const p = mkPlayer('p', 'T1', { overall: 75 });
      p.ratings.durability = 60;
      return p;
    };
    const a = rollInjury(mk(), baseCtx(), createRng(99));
    const b = rollInjury(mk(), baseCtx(), createRng(99));
    assert.deepEqual(a, b);
  });

  it('同一種子同一輸入，simulateGame 傷病結果完全相同', () => {
    const build = () => {
      const home: Player[] = [];
      const away: Player[] = [];
      const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
      for (let i = 0; i < 10; i++) {
        const p = mkPlayer(`H${i}`, 'H', { overall: 78, position: positions[i % 5] });
        p.ratings.durability = 40;
        p.fatigue = 80;
        home.push(p);
        const q = mkPlayer(`A${i}`, 'A', { overall: 76, position: positions[i % 5] });
        q.ratings.durability = 40;
        q.fatigue = 80;
        away.push(q);
      }
      return { home, away };
    };
    const run = () => {
      const { home, away } = build();
      return simulateGame(
        {
          gameId: 'probe-g2', date: DATE, season: 2026,
          home: { teamId: 'H', players: home, rotation: defaultRotation(home), isBackToBack: true },
          away: { teamId: 'A', players: away, rotation: defaultRotation(away), isBackToBack: true },
        },
        createRng(7),
        { injuries: true },
      );
    };
    const a = run();
    const b = run();
    // id 含模組級流水號（跨次呼叫遞增，見 injuries.ts injuryCounter），
    // 比較時排除 id；其餘內容（傷病名稱、嚴重程度、退場分鐘）須完全相同。
    const strip = (list: GameInjury[]) =>
      list.map(({ injury, ...rest }) => ({ ...rest, injury: { ...injury, id: '' } }));
    assert.deepEqual(strip(a.injuries), strip(b.injuries));
    assert.deepEqual(a.game, b.game);
  });

  it('不同種子可能產生不同傷病（傷病亂數確實在動）', () => {
    // forceSeverity 跳過機率判定、只抽目錄項目：30 個種子應抽出至少兩種不同傷病
    const seen = new Set<string>();
    for (let s = 0; s < 30; s++) {
      const p = mkPlayer('p', 'T1', { overall: 75 });
      const injury = rollInjury(p, baseCtx({ forceSeverity: 'minor' }), createRng(s));
      if (injury) seen.add(injury.injuryName);
    }
    assert.ok(seen.size >= 2, '30 個種子應抽出至少兩種不同傷病');
  });
});

describe('主控缺陣：失誤變多、節奏變慢（自然出現，無特例）', () => {
  it('主控缺陣 300 場平均：失誤上升、回合數下降', () => {
    const build = (): { home: Player[]; away: Player[] } => {
      const home: Player[] = [];
      const away: Player[] = [];
      const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
      for (let i = 0; i < 10; i++) {
        const p = mkPlayer(`H${i}`, 'H', { overall: 78, position: positions[i % 5], age: 27 });
        home.push(p);
        away.push(mkPlayer(`A${i}`, 'A', { overall: 76, position: positions[i % 5], age: 27 }));
      }
      // 真主控 H0：控球 95、速度 95；遞補者控球 55、速度 60
      home[0]!.ratings.ballHandle = 95;
      home[0]!.ratings.passingVision = 95;
      home[0]!.ratings.speed = 95;
      home[0]!.ratings.speedWithBall = 95;
      for (let i = 1; i < 10; i++) {
        home[i]!.ratings.ballHandle = 55;
        home[i]!.ratings.speed = 60;
      }
      return { home, away };
    };
    const N = 300;
    let withTO = 0;
    let withPoss = 0;
    let withoutTO = 0;
    let withoutPoss = 0;
    for (let s = 0; s < N; s++) {
      const { home, away } = build();
      const awayRot = defaultRotation(away);
      const baseRot = defaultRotation(home);
      const r1 = simulateGame(
        {
          gameId: `pg-${s}`, date: DATE, season: 2026,
          home: { teamId: 'H', players: structuredClone(home), rotation: baseRot, isBackToBack: false },
          away: { teamId: 'A', players: structuredClone(away), rotation: awayRot, isBackToBack: false },
        },
        createRng(1000 + s),
        {},
      );
      withTO += r1.game.boxScore.filter((b) => b.playerId.startsWith('H')).reduce((a, b) => a + b.turnovers, 0);
      withPoss += r1.game.possessions.home;
      const injured = structuredClone(home);
      injured[0]!.health = 'injured';
      injured[0]!.injury = {
        id: 'inj-x', playerId: 'H0', description: 'x', severity: 'minor',
        startedOn: '2026-10-20', expectedReturnOn: '2026-10-25', gamesMissed: 0, permanentEffect: {},
        bodyPart: '腳踝', injuryName: '腳踝扭傷', recurrenceRate: 0.05, isSeasonEnding: false,
      };
      const noPgRot = rotationWithoutInjured(baseRot, injured);
      const r2 = simulateGame(
        {
          gameId: `pg-${s}`, date: DATE, season: 2026,
          home: { teamId: 'H', players: injured, rotation: noPgRot, isBackToBack: false },
          away: { teamId: 'A', players: structuredClone(away), rotation: awayRot, isBackToBack: false },
        },
        createRng(1000 + s),
        {},
      );
      withoutTO += r2.game.boxScore.filter((b) => b.playerId.startsWith('H')).reduce((a, b) => a + b.turnovers, 0);
      withoutPoss += r2.game.possessions.home;
    }
    const avgWithTO = withTO / N;
    const avgWithoutTO = withoutTO / N;
    const avgWithPoss = withPoss / N;
    const avgWithoutPoss = withoutPoss / N;
    assert.ok(
      avgWithoutTO > avgWithTO,
      `主控缺陣失誤應上升：有主控 ${avgWithTO.toFixed(2)}、缺陣 ${avgWithoutTO.toFixed(2)}`,
    );
    assert.ok(
      avgWithoutPoss < avgWithPoss,
      `主控缺陣回合數應下降：有主控 ${avgWithPoss.toFixed(2)}、缺陣 ${avgWithoutPoss.toFixed(2)}`,
    );
  }, { timeout: 120_000 });
});

describe('buildInjury：目錄與賽季報銷判定', () => {
  it('目錄覆蓋三種嚴重程度，恢復天數在範圍內', () => {
    const rng = createRng(123);
    for (const entry of injuryCatalog()) {
      const p = mkPlayer('p', 'T1', { overall: 75 });
      const injury = buildInjury(p, entry, DATE, rng);
      assert.equal(injury.severity, entry.severity);
      assert.equal(injury.bodyPart, entry.bodyPart);
      assert.equal(injury.injuryName, entry.name);
      assert.equal(injury.recurrenceRate, entry.recurrenceRate);
      const days = (new Date(injury.expectedReturnOn!) as unknown as number) - (new Date(DATE) as unknown as number);
      const daysNum = days / 86400000;
      assert.ok(daysNum >= entry.recoveryDaysMin && daysNum <= entry.recoveryDaysMax);
    }
  });
});
