/**
 * 階段 7 收尾：傷病率逐季上升的診斷探針。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7-injury-diagnosis.ts
 * 問題：正式 10 季每隊每季受傷人次由 2026 年 6.3 升至 2035 年 11.4，
 * 缺席 10+ 場由 11.2% 升至 24.2%。
 * 本探針確認三個假說：
 * (a) 傷病史回饋乘數是否無上限累積（injuries.ts：historyFactor 夾在
 *     1–historyFactorMax；每季傷病史只增不減，晚季多數球員逼近上限）；
 * (b) 生成球員（階段 4 補位自由球員、階段 6 選秀落選者）的 durability
 *     分布是否明顯低於真實名單；
 * (c) 老將比例上升是否也推高（年齡因子 35+ 為 1.5、33–34 為 1.3）。
 * 方法：以標準情境（30 分鐘、疲勞 30、非背靠背、正常訓練）對 2026
 * 開季名單與 2036 開季名單（scripts/phase7-economy-probe-final-league.json，
 * 10 季連跑終態）逐人算 injuryProbability，拆解各因子均值；再以修改
 * BALANCE.injury 的反事實重算 2036 均值，選修法幅度。
 * 只讀探針：不改任何原始檔，結果寫入 scripts/phase7-injury-diagnosis-results.json。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { deserializeLeague } from '../src/lib/rollover.ts';
import { injuryProbability } from '../src/lib/injuries.ts';
import { generateReplacementFreeAgents } from '../src/lib/freeAgency.ts';
import { generateDraftClass } from '../src/lib/draftProspects.ts';
import type { Player } from '../src/types.ts';

const CTX = { date: '2027-01-15', minutes: 30, fatigue: 30, isBackToBack: false } as const;

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** 與 injuries.ts 相同的因子拆解（標準情境、正常訓練）。 */
function factorsOf(p: Player): {
  p: number;
  durabilityFactor: number;
  ageFactor: number;
  historyFactor: number;
  proneFactor: number;
} {
  const cfg = BALANCE.injury;
  const dur = p.ratings.durability;
  const durabilityFactor = clamp(1 + (75 - dur) * cfg.durabilityPerPoint, cfg.durabilityFactorMin, cfg.durabilityFactorMax);
  const age = p.age;
  const ageFactor = age <= cfg.ageYoungMax ? cfg.ageYoung : age <= cfg.age30Max ? (age <= 29 ? cfg.agePrime : cfg.age30) : age <= cfg.age33Max ? cfg.age33 : cfg.age35;
  const history = Array.isArray(p.injuryHistory) ? p.injuryHistory : [];
  const majors = history.filter((h) => h.severity === 'major').length;
  const historyFactor = clamp(1 + history.length * cfg.historyPerInjury + majors * cfg.historyPerMajor, 1, cfg.historyFactorMax);
  const proneFactor = (p as unknown as { injuryProne?: boolean }).injuryProne === true ? cfg.injuryProneFactor : 1;
  const minutesFactor = clamp(30 / cfg.minutesReference, cfg.minutesFactorMin, cfg.minutesFactorMax);
  const fatigueFactor = clamp(1 + (30 - cfg.fatigueReference) * cfg.fatiguePerPoint, cfg.fatigueFactorMin, cfg.fatigueFactorMax);
  const pInjury = cfg.basePerGame * durabilityFactor * minutesFactor * fatigueFactor * ageFactor * proneFactor * historyFactor;
  return { p: pInjury, durabilityFactor, ageFactor, historyFactor, proneFactor };
}

function summarize(label: string, players: Player[]): Record<string, unknown> {
  const fs = players.map(factorsOf);
  const durs = players.map((p) => p.ratings.durability);
  return {
    label,
    n: players.length,
    meanProbPerGamePct: round3(mean(fs.map((f) => f.p)) * 100),
    meanDurabilityFactor: round3(mean(fs.map((f) => f.durabilityFactor))),
    meanAgeFactor: round3(mean(fs.map((f) => f.ageFactor))),
    meanHistoryFactor: round3(mean(fs.map((f) => f.historyFactor))),
    meanProneFactor: round3(mean(fs.map((f) => f.proneFactor))),
    durabilityMean: round1(mean(durs)),
    durabilityPctLe60: round1((durs.filter((d) => d <= 60).length / durs.length) * 100),
    durabilityPctLe65: round1((durs.filter((d) => d <= 65).length / durs.length) * 100),
    ageMean: round1(mean(players.map((p) => p.age))),
    agePct35plus: round1((players.filter((p) => p.age >= 35).length / players.length) * 100),
    agePct30plus: round1((players.filter((p) => p.age >= 30).length / players.length) * 100),
  };
}

function main(): void {
  // ---- 2026 開季名單（真實名單，無傷病史）----
  const raw2026 = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf-8')) as { players: Player[] };
  const roster2026 = raw2026.players.filter((p) => p.teamId !== null) as Player[];

  // ---- 2036 開季名單（10 季連跑終態，含傷病史）----
  const finalJson = readFileSync('scripts/phase7-economy-probe-final-league.json', 'utf-8');
  const league2036 = deserializeLeague(finalJson);
  const roster2036 = league2036.players.filter((p) => p.teamId !== null && !p.retired);
  const originOf = (p: Player): 'real' | 'generatedFA' | 'drafted' | 'other' => {
    if (p.id.startsWith('gen-fa-')) return 'generatedFA';
    if (typeof p.draftYear === 'number' && p.draftYear >= 2027) return 'drafted';
    if ((p as unknown as { generated?: boolean }).generated === true) return 'generatedFA';
    return 'real';
  };
  const byOrigin: Record<string, Player[]> = { real: [], generatedFA: [], drafted: [], other: [] };
  for (const p of roster2036) byOrigin[originOf(p)]!.push(p);

  const cohorts: Record<string, unknown> = {
    roster2026: summarize('2026 開季名單（真實，傷病史 0）', roster2026),
    roster2036: summarize('2036 開季名單（10 季後）', roster2036),
  };
  for (const [k, v] of Object.entries(byOrigin)) {
    if (v.length > 0) cohorts[`roster2036_${k}`] = summarize(`2036 名單：${k}`, v);
  }

  // ---- 傷病史分布（2036 名單）----
  const histLens = roster2036.map((p) => (p.injuryHistory ?? []).length);
  const histMajors = roster2036.map((p) => (p.injuryHistory ?? []).filter((h) => h.severity === 'major').length);
  const histFactors = roster2036.map((p) => factorsOf(p).historyFactor);
  const historyDist: Record<string, unknown> = {
    meanHistoryCount: round1(mean(histLens)),
    meanMajorCount: round1(mean(histMajors)),
    pctWithHistory: round1((histLens.filter((n) => n > 0).length / histLens.length) * 100),
    pctHistoryGe3: round1((histLens.filter((n) => n >= 3).length / histLens.length) * 100),
    pctHistoryGe5: round1((histLens.filter((n) => n >= 5).length / histLens.length) * 100),
    pctAtCap2: round1((histFactors.filter((f) => f >= 2).length / histFactors.length) * 100),
    meanHistoryFactor: round3(mean(histFactors)),
    maxHistoryCount: Math.max(...histLens),
  };

  // ---- 生成球員 durability：新鮮生成（非終態篩選後）----
  const genFAs: Player[] = [];
  for (let b = 0; b < 10; b++) {
    const rng = createRng(9000 + b);
    const league = deserializeLeague(finalJson);
    const before = league.players.length;
    const fresh = generateReplacementFreeAgents(league, rng, { count: 60, seasonYear: 2036 });
    void before;
    genFAs.push(...fresh);
  }
  const genFaDur = genFAs.map((p) => p.ratings.durability);
  const freshGenFA = {
    n: genFAs.length,
    durabilityMean: round1(mean(genFaDur)),
    durabilityPctLe60: round1((genFaDur.filter((d) => d <= 60).length / genFaDur.length) * 100),
    durabilityPctLe65: round1((genFaDur.filter((d) => d <= 65).length / genFaDur.length) * 100),
  };
  const draftClasses: number[] = [];
  for (let b = 0; b < 5; b++) {
    const rng = createRng(7000 + b);
    const cls = generateDraftClass(2037, rng, { classStrength: 1.0, useReal2027: false });
    for (const pr of [...cls.prospects]) draftClasses.push(pr.trueRatings.durability);
  }
  const freshDraft = {
    n: draftClasses.length,
    durabilityMean: round1(mean(draftClasses)),
    durabilityPctLe60: round1((draftClasses.filter((d) => d <= 60).length / draftClasses.length) * 100),
    durabilityPctLe65: round1((draftClasses.filter((d) => d <= 65).length / draftClasses.length) * 100),
  };

  // ---- 反事實：改 BALANCE.injury 後重算 2036 均值（只動探針內的 BALANCE 物件）----
  const baseMean = mean(roster2036.map((p) => injuryProbability(p, { ...CTX })));
  const counterfactuals: Record<string, number> = {};
  const saved = {
    historyFactorMax: BALANCE.injury.historyFactorMax,
    historyPerInjury: BALANCE.injury.historyPerInjury,
    historyPerMajor: BALANCE.injury.historyPerMajor,
    age35: BALANCE.injury.age35,
    age33: BALANCE.injury.age33,
    basePerGame: BALANCE.injury.basePerGame,
  };
  const trial = (label: string, mutate: () => void): void => {
    mutate();
    counterfactuals[label] = round3((mean(roster2036.map((p) => injuryProbability(p, { ...CTX }))) / baseMean) * 100);
    BALANCE.injury.historyFactorMax = saved.historyFactorMax;
    BALANCE.injury.historyPerInjury = saved.historyPerInjury;
    BALANCE.injury.historyPerMajor = saved.historyPerMajor;
    BALANCE.injury.age35 = saved.age35;
    BALANCE.injury.age33 = saved.age33;
    BALANCE.injury.basePerGame = saved.basePerGame;
  };
  trial('historyFactorMax 2.0→1.5', () => { BALANCE.injury.historyFactorMax = 1.5; });
  trial('historyPerInjury 0.12→0.08、historyPerMajor 0.25→0.15', () => {
    BALANCE.injury.historyPerInjury = 0.08;
    BALANCE.injury.historyPerMajor = 0.15;
  });
  trial('historyFactorMax 1.5＋perInjury 0.08／perMajor 0.15', () => {
    BALANCE.injury.historyFactorMax = 1.5;
    BALANCE.injury.historyPerInjury = 0.08;
    BALANCE.injury.historyPerMajor = 0.15;
  });
  trial('historyFactorMax 1.4＋perInjury 0.06／perMajor 0.12', () => {
    BALANCE.injury.historyFactorMax = 1.4;
    BALANCE.injury.historyPerInjury = 0.06;
    BALANCE.injury.historyPerMajor = 0.12;
  });
  trial('age35 1.5→1.35、age33 1.3→1.2', () => {
    BALANCE.injury.age35 = 1.35;
    BALANCE.injury.age33 = 1.2;
  });
  trial('history 1.5＋0.08／0.15＋age35 1.35／age33 1.2', () => {
    BALANCE.injury.historyFactorMax = 1.5;
    BALANCE.injury.historyPerInjury = 0.08;
    BALANCE.injury.historyPerMajor = 0.15;
    BALANCE.injury.age35 = 1.35;
    BALANCE.injury.age33 = 1.2;
  });
  trial('history 1.4＋0.06／0.12＋age35 1.35／age33 1.2', () => {
    BALANCE.injury.historyFactorMax = 1.4;
    BALANCE.injury.historyPerInjury = 0.06;
    BALANCE.injury.historyPerMajor = 0.12;
    BALANCE.injury.age35 = 1.35;
    BALANCE.injury.age33 = 1.2;
  });

  // 2026 均值對照（反事實不應壓低首季：首季傷病史為 0，history／age 改動對首季的影響）
  const base2026 = mean(roster2026.map((p) => injuryProbability(p, { ...CTX })));
  const firstSeasonEffect: Record<string, number> = {};
  const trial2026 = (label: string, mutate: () => void): void => {
    mutate();
    firstSeasonEffect[label] = round3((mean(roster2026.map((p) => injuryProbability(p, { ...CTX }))) / base2026) * 100);
    BALANCE.injury.historyFactorMax = saved.historyFactorMax;
    BALANCE.injury.historyPerInjury = saved.historyPerInjury;
    BALANCE.injury.historyPerMajor = saved.historyPerMajor;
    BALANCE.injury.age35 = saved.age35;
    BALANCE.injury.age33 = saved.age33;
    BALANCE.injury.basePerGame = saved.basePerGame;
  };
  trial2026('history 1.5＋0.08／0.15＋age35 1.35／age33 1.2', () => {
    BALANCE.injury.historyFactorMax = 1.5;
    BALANCE.injury.historyPerInjury = 0.08;
    BALANCE.injury.historyPerMajor = 0.15;
    BALANCE.injury.age35 = 1.35;
    BALANCE.injury.age33 = 1.2;
  });
  trial2026('history 1.4＋0.06／0.12＋age35 1.35／age33 1.2', () => {
    BALANCE.injury.historyFactorMax = 1.4;
    BALANCE.injury.historyPerInjury = 0.06;
    BALANCE.injury.historyPerMajor = 0.12;
    BALANCE.injury.age35 = 1.35;
    BALANCE.injury.age33 = 1.2;
  });

  const out = {
    generatedAt: new Date().toISOString(),
    method: '標準情境（30 分鐘、疲勞 30、非背靠背、正常訓練）逐人算 injuryProbability；2036 終態取自 scripts/phase7-economy-probe-final-league.json。',
    baseline10Season: { incidentsPerTeam2026: 6.3, incidentsPerTeam2035: 11.4, avgPerTeam: 9.7, missed10PlusPctAvg: 20.9 },
    cohorts,
    historyDist2036: historyDist,
    freshGenerated: { replacementFreeAgents: freshGenFA, draftClass: freshDraft },
    counterfactual2036MeanProbPctOfBase: counterfactuals,
    firstSeasonEffectPctOfBase: firstSeasonEffect,
  };
  writeFileSync('scripts/phase7-injury-diagnosis-results.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

main();
