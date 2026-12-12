/**
 * 階段 10 職員影響幅度對照實驗。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase10-staff-experiments.ts
 * → scripts/phase10-staff-experiments-results.json。
 *
 * 1. 職員對照（多種子）：MIL 全 A+／全 F／每職位單獨 F→A+，8 個種子各打
 *    一完整季，逐職位列平均勝場差（其餘 29 隊保持開局職員）。
 * 2. 戰術對照（600 場）：射手隊配合 vs 明顯不配合；非射手亂投三分 vs 均衡。
 * 3. 士氣／化學對照（600 場）：＋simEffectCap vs −simEffectCap。
 * 4. 長期量化：
 *    - 助理教練：受控 cohort——全聯盟助理 A+ vs F，同一批球員連做 5 次
 *      休賽期成長結算（年齡逐年 +1、同種子），比較初始 ≤24 歲 cohort 的
 *      Overall 總變化／人均變化。
 *    - 財務長：全聯盟財務長 A+ vs F，對全體在隊球員算 expectedSalaryForTeam
 *      總和差（單季期望薪資節省），另列 5 季名目合計（同 cohort 不變口徑）。
 *    - 球隊經理：固定提案集——MIL 與其他 29 隊的單換單提案（薪資比
 *      0.75–1.33、每隊取至多 20 筆），以 evaluateCore（record:false）評估
 *      MIL 接受率，經理 A+ vs F 對照（門檻 10% vs 14%）。
 *    - 球探：10 屆生成新秀（2028–2037，非真實名單），各等級 estimateProspect
 *      潛力估計 MAE（vs truePotentialCeiling）、Overall MAE，及「以估計潛力
 *      取前 14 名」的真實潛力均值（選秀命中口徑）。
 * 5. 職員薪資上限分析：全 A+／五職 A+＋總教練 C／總教練 A+＋其餘 B 的總薪資
 *    vs 上限；開局 30 隊職員薪資平均／最高（種子 1）。
 * A/B 長期回歸（影響全開 vs 關閉各 20 季）由 phase8-season-run.ts 以
 * PHASE8B_DISABLE_EFFECTS=1 跑，結果檔 phase8b-twenty-season-results.json
 * 與 phase8b-ab-off-twenty-season-results.json，彙整見 phase8b-tables 腳本。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { simulateGame, type RotationPlan } from '../src/lib/sim.ts';
import { salaryForGrade, teamStaffPayroll } from '../src/lib/staff.ts';
import { applyOffseasonGrowth } from '../src/lib/growth.ts';
import { expectedSalaryForTeam } from '../src/lib/freeAgency.ts';
import { evaluateCore, surplusForProposal } from '../src/lib/tradeAi.ts';
import { generateDraftClass } from '../src/lib/draftProspects.ts';
import { estimateProspect } from '../src/lib/scouting.ts';
import { computeOverall } from '../src/lib/ratings.ts';
import { baseRatings, mkPlayer } from '../tests/phase4-helpers.ts';
import type { League, Player, StaffGrade, StaffRole, Tactics, TradeProposal } from '../src/types.ts';

const round2 = (v: number) => Math.round(v * 100) / 100;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function loadRosterPlayers(): Player[] {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  return (data.players as Player[]).filter((p) => p.teamId);
}

function setStaffGrades(league: League, grade: StaffGrade, opts: { teamId?: string; onlyRole?: StaffRole } = {}): void {
  for (const s of league.staff ?? []) {
    if (opts.teamId && s.teamId !== opts.teamId) continue;
    if (opts.onlyRole && s.role !== opts.onlyRole) continue;
    for (const k of Object.keys(s.skills)) s.skills[k] = grade;
    s.potential = grade;
    s.salary = salaryForGrade(s.role, grade);
  }
}

// ------------------------------------------------------------------ 1. 職員多種子
function staffExperiment(): Record<string, unknown> {
  const teamId = 'MIL';
  const seeds = [11, 12, 13, 14, 15, 16, 17, 18];
  const roles: StaffRole[] = ['headCoach', 'assistantCoach', 'scout', 'cfo', 'generalManager', 'trainer'];
  const configs: Array<{ label: string; mutate: (l: League) => void }> = [
    { label: 'allF', mutate: (l) => setStaffGrades(l, 'F', { teamId }) },
    { label: 'allAplus', mutate: (l) => setStaffGrades(l, 'A+', { teamId }) },
    ...roles.map((role) => ({
      label: `${role}_Aplus_restF`,
      mutate: (l: League) => { setStaffGrades(l, 'F', { teamId }); setStaffGrades(l, 'A+', { teamId, onlyRole: role }); },
    })),
  ];
  const winsByConfig: Record<string, number[]> = {};
  for (const cfg of configs) {
    winsByConfig[cfg.label] = [];
    for (const seed of seeds) {
      const league = buildLeagueFromRoster(structuredClone(loadRosterPlayers()), { seed });
      cfg.mutate(league);
      const s = runFullSeason(league, createRng(seed));
      const row = s.standings.find((r) => r.teamId === teamId)!;
      winsByConfig[cfg.label]!.push(row.wins);
    }
    console.log(`職員對照 ${cfg.label}：勝場 ${winsByConfig[cfg.label]!.join('/')}（均 ${round2(mean(winsByConfig[cfg.label]!))}）`);
  }
  const allF = mean(winsByConfig.allF!);
  const perRole: Record<string, number> = {};
  for (const role of roles) perRole[role] = round2(mean(winsByConfig[`${role}_Aplus_restF`]!) - allF);
  return {
    team: teamId, seeds, winsByConfig,
    meanWins: Object.fromEntries(Object.entries(winsByConfig).map(([k, v]) => [k, round2(mean(v))])),
    gapWinsAllAplusVsAllF: round2(mean(winsByConfig.allAplus!) - allF),
    perRoleWinDeltaVsAllF: perRole,
    note: '8 種子平均；其餘 29 隊保持開局職員；同一名單，差異只來自 MIL 職員等級。',
  };
}

// ------------------------------------------------------------------ 2/3. 單場對照（600 場）
function mkShooterTeam(id: string, threeLevel: number): { players: Player[]; rotation: RotationPlan } {
  const players: Player[] = [];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  for (let i = 0; i < 10; i++) {
    const p = mkPlayer(`${id}-p${i}`, id, { overall: 78, position: positions[i % 5] });
    p.ratings = baseRatings(78);
    p.ratings.threePoint = threeLevel;
    p.ratings.postControl = 100 - threeLevel;
    p.ratings.closeShot = 100 - threeLevel;
    p.ratings.speed = 78;
    p.tendencies = { usage: 20, three: 0.4, midRange: 0.2, drive: 0.2, post: 0.1, pickAndRoll: 0.1 };
    players.push(p);
  }
  return {
    players,
    rotation: {
      starters: players.slice(0, 5).map((p) => p.id),
      benchOrder: players.slice(5).map((p) => p.id),
      targetMinutes: Object.fromEntries(players.map((p, i) => [p.id, i < 5 ? 36 : 12])),
    },
  };
}

function tacticsWith(over: Partial<Tactics> = {}): Tactics {
  return {
    pace: 50, threePointTendency: 50,
    playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
    defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
    roles: {},
    ...over,
  };
}

function playSeries(
  homeThree: number, homeTactics: Tactics, homeMoraleChemPct: number,
  awayThree: number, games: number, seedBase: number,
): { homeWins: number; winPct: number; homePpg: number; awayPpg: number; marginPpg: number } {
  const home = mkShooterTeam('H', homeThree);
  const away = mkShooterTeam('A', awayThree);
  let homeWins = 0; let homePts = 0; let awayPts = 0;
  for (let g = 0; g < games; g++) {
    const res = simulateGame({
      gameId: `g-${g}`, date: '2027-01-15', season: 2026,
      home: { teamId: 'H', players: home.players, rotation: home.rotation, isBackToBack: false, tactics: homeTactics, moraleChemPct: homeMoraleChemPct },
      away: { teamId: 'A', players: away.players, rotation: away.rotation, isBackToBack: false, tactics: tacticsWith({ threePointTendency: 50 }), moraleChemPct: 0 },
    }, createRng(seedBase + g * 7919), {});
    if ((res.game.homeScore ?? 0) > (res.game.awayScore ?? 0)) homeWins += 1;
    homePts += res.game.homeScore ?? 0;
    awayPts += res.game.awayScore ?? 0;
  }
  return {
    homeWins, winPct: round2((homeWins / games) * 100),
    homePpg: round2(homePts / games), awayPpg: round2(awayPts / games),
    marginPpg: round2((homePts - awayPts) / games),
  };
}

function simExperiments(): Record<string, unknown> {
  const games = 600;
  // 射手隊（三分 90、內線 10、速度 78）：配合＝三分傾向 85、節奏 78、低位 4
  // （內線目標 10×0.4＝4）；不配合只改三分傾向 15。
  const mixShooter = { pickAndRoll: 32, post: 4, drive: 32, motion: 32 };
  const matched = playSeries(90, tacticsWith({ threePointTendency: 85, pace: 78, playMix: mixShooter }), 0, 70, games, 1000);
  const mismatched = playSeries(90, tacticsWith({ threePointTendency: 15, pace: 78, playMix: mixShooter }), 0, 70, games, 1000);
  console.log(`戰術對照：配合 ${matched.homeWins}/${games}（${matched.winPct}%）vs 不配合 ${mismatched.homeWins}（${mismatched.winPct}%）`);
  // 非射手隊（三分 30、內線 70）：亂投三分（傾向 85）vs 均衡（傾向 35），低位 28（70×0.4）。
  const mixInside = { pickAndRoll: 24, post: 28, drive: 24, motion: 24 };
  const badThree = playSeries(30, tacticsWith({ threePointTendency: 85, pace: 78, playMix: mixInside }), 0, 70, games, 5000);
  const balanced = playSeries(30, tacticsWith({ threePointTendency: 35, pace: 78, playMix: mixInside }), 0, 70, games, 5000);
  console.log(`極端錯誤：非射手亂投三分 ${badThree.homeWins}/${games}（${badThree.winPct}%）vs 均衡 ${balanced.homeWins}（${balanced.winPct}%）`);
  const cap = BALANCE.chemistry.simEffectCap;
  const best = playSeries(70, tacticsWith({ threePointTendency: 50 }), cap, 70, games, 9000);
  const worst = playSeries(70, tacticsWith({ threePointTendency: 50 }), -cap, 70, games, 9000);
  console.log(`士氣／化學：最好（+${cap}）${best.homeWins}/${games}（${best.winPct}%）vs 最差（−${cap}）${worst.homeWins}（${worst.winPct}%）`);
  return {
    games,
    tacticsMatchedVsMismatched: {
      matched, mismatched,
      winGap: matched.homeWins - mismatched.homeWins,
      winPctGapPp: round2(matched.winPct - mismatched.winPct),
      ppgGap: round2(matched.homePpg - mismatched.homePpg),
    },
    noAlwaysBestExtreme: {
      badThree, balanced,
      winGap: badThree.homeWins - balanced.homeWins,
      winPctGapPp: round2(balanced.winPct - badThree.winPct),
      ppgGap: round2(balanced.homePpg - badThree.homePpg),
    },
    moraleChemBestVsWorst: {
      cap, best, worst,
      winGap: best.homeWins - worst.homeWins,
      winPctGapPp: round2(best.winPct - worst.winPct),
      ppgGap: round2(best.homePpg - worst.homePpg),
      marginGapPpg: round2(best.marginPpg - worst.marginPpg),
    },
  };
}

// ------------------------------------------------------------------ 4. 長期量化
function assistantGrowthExperiment(): Record<string, unknown> {
  const run = (grade: StaffGrade) => {
    const league = buildLeagueFromRoster(structuredClone(loadRosterPlayers()), { seed: 21 });
    league.season.currentDate = '2027-06-15'; // 在職滿 30 天、加成生效
    setStaffGrades(league, grade, { onlyRole: 'assistantCoach' });
    const cohort = league.players.filter((p) => p.teamId && p.age <= 24);
    const before = new Map(cohort.map((p) => [p.id, p.overall]));
    for (let i = 0; i < 5; i++) {
      league.currentSeason += 1;
      applyOffseasonGrowth(league, createRng(777));
      for (const p of league.players) p.age += 1;
    }
    const deltas = cohort.map((p) => p.overall - (before.get(p.id) ?? p.overall));
    return { n: cohort.length, totalDelta: deltas.reduce((a, b) => a + b, 0), meanDelta: round2(mean(deltas)) };
  };
  const aplus = run('A+');
  const f = run('F');
  console.log(`助理教練 cohort（≤24 歲 ${aplus.n} 人、5 次成長結算）：A+ 人均 ${aplus.meanDelta} vs F 人均 ${f.meanDelta}`);
  return {
    method: '全聯盟助理教練同等級、同一批球員連做 5 次休賽期成長結算（年齡逐年+1、同種子 777），比較初始 ≤24 歲 cohort Overall 變化。受潛力上限封頂，屬受控口徑。',
    cohortAgeMax: 24, settlements: 5, aplus, f,
    meanDeltaGap: round2(aplus.meanDelta - f.meanDelta),
    totalDeltaGap: aplus.totalDelta - f.totalDelta,
  };
}

function cfoExperiment(): Record<string, unknown> {
  const run = (grade: StaffGrade) => {
    const league = buildLeagueFromRoster(structuredClone(loadRosterPlayers()), { seed: 21 });
    league.season.currentDate = '2027-06-15'; // 在職滿 30 天、加成生效
    setStaffGrades(league, grade, { onlyRole: 'cfo' });
    let total = 0;
    for (const p of league.players.filter((x) => x.teamId)) {
      total += expectedSalaryForTeam(league, p, league.currentSeason);
    }
    return total;
  };
  const aplus = run('A+');
  const f = run('F');
  const perSeasonSaving = f - aplus;
  console.log(`財務長：全聯盟期望薪資總和 A+ $${(aplus / 1e6).toFixed(1)}M vs F $${(f / 1e6).toFixed(1)}M，單季差 $${(perSeasonSaving / 1e6).toFixed(1)}M`);
  return {
    method: '全聯盟財務長同等級，對全體在隊球員算 expectedSalaryForTeam 總和；5 季名目合計為同 cohort 不變口徑（實際簽約只涵蓋當年自由球員，屬上限口徑）。',
    leagueExpectedSalaryTotalAplusUsd: Math.round(aplus),
    leagueExpectedSalaryTotalFUsd: Math.round(f),
    perSeasonSavingUsd: Math.round(perSeasonSaving),
    perTeamPerSeasonSavingUsd: Math.round(perSeasonSaving / 30),
    fiveSeasonNominalSavingUsd: Math.round(perSeasonSaving * 5),
    savingPctOfF: round2((perSeasonSaving / f) * 100),
  };
}

function gmExperiment(): Record<string, unknown> {
  // 階段 10 GM 雙向口徑：
  // (a) 談判力：MIL 作為提案方（GM A+ vs F）向其他 29 隊提案，
  //     以被提案方 evaluateCore 評估接受率（對方 GM 保持開局等級）。
  // (b) 守門：其他隊向 MIL 提案，MIL GM A+ vs F 接受率（A+ 應較低）。
  // 固定提案集與階段 8 相同建法（單換單、薪資比 0.75–1.33、每隊至多 20 筆）。
  const build = (grade: StaffGrade) => {
    const league = buildLeagueFromRoster(structuredClone(loadRosterPlayers()), { seed: 21 });
    league.season.currentDate = '2027-01-15';
    setStaffGrades(league, grade, { teamId: 'MIL', onlyRole: 'generalManager' });
    return league;
  };
  const salaryOf = (league: League, playerId: string) =>
    (league.contracts ?? []).find((c) => c.playerId === playerId)?.salaryByYear?.[0] ?? 0;
  const base = build('C');
  const milPlayers = base.players.filter((p) => p.teamId === 'MIL');
  const outbound: TradeProposal[] = []; // MIL 提案給對方
  const inbound: TradeProposal[] = []; // 對方提案給 MIL
  for (const team of base.teams.filter((t) => t.id !== 'MIL')) {
    const theirs = base.players.filter((p) => p.teamId === team.id);
    let added = 0;
    for (const a of milPlayers) {
      for (const b of theirs) {
        const sa = salaryOf(base, a.id); const sb = salaryOf(base, b.id);
        if (sa <= 0 || sb <= 0) continue;
        const ratio = sb / sa;
        if (ratio < 0.75 || ratio > 1.33) continue;
        outbound.push({ fromTeamId: 'MIL', toTeamId: team.id, fromPlayers: [a.id], toPlayers: [b.id], fromPicks: [], toPicks: [] });
        inbound.push({ fromTeamId: team.id, toTeamId: 'MIL', fromPlayers: [b.id], toPlayers: [a.id], fromPicks: [], toPicks: [] });
        added += 1;
        if (added >= 20) break;
      }
      if (added >= 20) break;
    }
  }
  const date = '2027-01-15';
  const evalSet = (grade: StaffGrade, proposals: TradeProposal[], aiOf: (p: TradeProposal) => string) => {
    const league = build(grade);
    let accepts = 0; let counters = 0;
    for (const p of proposals) {
      const ev = evaluateCore(league, p, aiOf(p), date, { record: false, allowCounter: true });
      if (ev.decision === 'accept') accepts += 1;
      if (ev.decision === 'counter') counters += 1;
    }
    return {
      proposals: proposals.length, accepts, counters,
      acceptRatePct: proposals.length ? round2((accepts / proposals.length) * 100) : 0,
    };
  };
  const negotiatorAplus = evalSet('A+', outbound, (p) => p.toTeamId);
  const negotiatorF = evalSet('F', outbound, (p) => p.toTeamId);
  const gatekeeperAplus = evalSet('A+', inbound, () => 'MIL');
  const gatekeeperF = evalSet('F', inbound, () => 'MIL');
  // 邊緣提案子集（被提案方盈餘 0–25%，門檻差異真正起作用的區間）
  const marginalOut = outbound.filter((p) => {
    const pct = surplusForProposal(base, p, p.toTeamId, date).surplusPct;
    return pct >= -0.05 && pct <= 0.25;
  });
  const marginalIn = inbound.filter((p) => {
    const pct = surplusForProposal(base, p, 'MIL', date).surplusPct;
    return pct >= -0.05 && pct <= 0.25;
  });
  const marginalNegA = evalSet('A+', marginalOut, (p) => p.toTeamId);
  const marginalNegF = evalSet('F', marginalOut, (p) => p.toTeamId);
  const marginalGateA = evalSet('A+', marginalIn, () => 'MIL');
  const marginalGateF = evalSet('F', marginalIn, () => 'MIL');
  console.log(`GM 談判力（MIL 提案 ${outbound.length} 筆）：A+ 對方接受 ${negotiatorAplus.accepts}（${negotiatorAplus.acceptRatePct}%）vs F ${negotiatorF.accepts}（${negotiatorF.acceptRatePct}%）`);
  console.log(`GM 守門（對方提案 ${inbound.length} 筆）：A+ 接受 ${gatekeeperAplus.accepts}（${gatekeeperAplus.acceptRatePct}%）vs F ${gatekeeperF.accepts}（${gatekeeperF.acceptRatePct}%）`);
  console.log(`GM 邊緣子集：談判 ${marginalOut.length} 筆 A+ ${marginalNegA.acceptRatePct}% vs F ${marginalNegF.acceptRatePct}%；守門 ${marginalIn.length} 筆 A+ ${marginalGateA.acceptRatePct}% vs F ${marginalGateF.acceptRatePct}%`);
  return {
    method: '固定提案集（單換單、薪資比 0.75–1.33、每隊至多 20 筆，種子 21 開局名單），evaluateCore record:false。談判力：MIL GM 等級改變對方接受門檻（A+ −3pp／F +3pp）；守門：MIL GM 等級改變自家門檻（A+ +1.5pp／F −1.5pp）。合法性、硬性檢查、中立價值護欄、核心保護不放寬；玩家面門檻硬底 5%。',
    negotiator: {
      aplus: negotiatorAplus, f: negotiatorF,
      acceptRateGapPp: round2(negotiatorAplus.acceptRatePct - negotiatorF.acceptRatePct),
      marginalSubset: {
        aplus: marginalNegA, f: marginalNegF,
        acceptRateGapPp: round2(marginalNegA.acceptRatePct - marginalNegF.acceptRatePct),
      },
    },
    gatekeeper: {
      aplus: gatekeeperAplus, f: gatekeeperF,
      acceptRateGapPp: round2(gatekeeperAplus.acceptRatePct - gatekeeperF.acceptRatePct),
      marginalSubset: {
        aplus: marginalGateA, f: marginalGateF,
        acceptRateGapPp: round2(marginalGateA.acceptRatePct - marginalGateF.acceptRatePct),
      },
    },
  };
}

function scoutExperiment(): Record<string, unknown> {
  const grades: StaffGrade[] = ['F', 'D', 'C', 'B', 'A', 'A+'];
  const classes = [];
  for (let year = 2028; year <= 2037; year++) {
    classes.push(generateDraftClass(year, createRng(year * 31 + 7), { useReal2027: false }).prospects);
  }
  const byGrade: Record<string, unknown> = {};
  for (const grade of grades) {
    let potErr = 0; let ovrErr = 0; let n = 0; const top14True: number[] = [];
    for (const prospects of classes) {
      const ests = prospects.map((p) => ({
        p,
        est: estimateProspect(p, { bias: 0, seedKey: `exp:${p.id}`, grade, daysToDraft: 0, focused: false }),
      }));
      for (const { p, est } of ests) {
        potErr += Math.abs(est.potential - p.truePotentialCeiling);
        ovrErr += Math.abs(est.overall - computeOverall(p.position, p.trueRatings));
        n += 1;
      }
      const top14 = [...ests].sort((a, b) => b.est.potential - a.est.potential).slice(0, 14);
      top14True.push(mean(top14.map((x) => x.p.truePotentialCeiling)));
    }
    byGrade[grade] = {
      potentialMae: round2(potErr / n),
      overallMae: round2(ovrErr / n),
      top14ByEstimateMeanTruePotential: round2(mean(top14True)),
    };
  }
  // 真實前 14 潛力均值（oracle 上限）
  const oracle = mean(classes.map((ps) => mean([...ps].sort((a, b) => b.truePotentialCeiling - a.truePotentialCeiling).slice(0, 14).map((p) => p.truePotentialCeiling))));
  console.log(`球探 10 屆：潛力 MAE A+ ${(byGrade['A+'] as { potentialMae: number }).potentialMae} vs F ${(byGrade.F as { potentialMae: number }).potentialMae}；oracle 前14真實潛力均 ${round2(oracle)}`);
  return {
    method: '10 屆生成新秀（2028–2037，非真實名單、每屆 70 人），bias=0、選秀日、未重點觀察；MAE 為估計 vs 真實值平均絕對誤差；top14 為以估計潛力選前 14 名的真實潛力均值。',
    classes: classes.length, prospectsPerClass: classes[0]?.length ?? 0,
    byGrade, oracleTop14MeanTruePotential: round2(oracle),
  };
}

// ------------------------------------------------------------------ 5. 薪資上限分析
function staffCapAnalysis(): Record<string, unknown> {
  const roles: StaffRole[] = ['headCoach', 'assistantCoach', 'scout', 'cfo', 'generalManager', 'trainer'];
  const total = (gradeOf: (r: StaffRole) => StaffGrade) =>
    roles.reduce((s, r) => s + salaryForGrade(r, gradeOf(r)), 0);
  const league = buildLeagueFromRoster(structuredClone(loadRosterPlayers()), { seed: 1 });
  const payrolls = league.teams.map((t) => teamStaffPayroll(league, t.id));
  const out = {
    capUsd: BALANCE.staff.teamSalaryCap,
    allAplusUsd: total(() => 'A+'),
    fiveAplusCoachCUsd: total((r) => (r === 'headCoach' ? 'C' : 'A+')),
    coachAplusRestBUsd: total((r) => (r === 'headCoach' ? 'A+' : 'B')),
    openingPayrollMeanUsd: Math.round(mean(payrolls)),
    openingPayrollMaxUsd: Math.max(...payrolls),
    openingPayrollMinUsd: Math.min(...payrolls),
    openingOverCapTeams: payrolls.filter((p) => p > BALANCE.staff.teamSalaryCap).length,
  };
  console.log(`職員上限 $${out.capUsd / 1e6}M：全A+ $${out.allAplusUsd / 1e6}M、五A+教練C $${out.fiveAplusCoachCUsd / 1e6}M、教練A+其餘B $${out.coachAplusRestBUsd / 1e6}M、開局均 $${(out.openingPayrollMeanUsd / 1e6).toFixed(2)}M 最高 $${(out.openingPayrollMaxUsd / 1e6).toFixed(2)}M`);
  return out;
}

function main(): void {
  const t0 = performance.now();
  if (process.env.PHASE10_ONLY === 'staff') {
    console.log(JSON.stringify(staffExperiment(), null, 2));
    return;
  }
  if (process.env.PHASE10_ONLY === 'sim') {
    console.log(JSON.stringify(simExperiments(), null, 2));
    return;
  }
  const beforeRaw = JSON.parse(readFileSync('scripts/phase8b-experiments-results.json', 'utf8'));
  const before = { staffExperiment: beforeRaw.staffExperiment, generalManager: beforeRaw.longTerm?.generalManager, coefficients: beforeRaw.coefficients };
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    coefficients: {
      simEffectCap: BALANCE.chemistry.simEffectCap,
      moraleNeutral: BALANCE.morale.moraleNeutral,
      chemistryNeutral: BALANCE.chemistry.chemistryNeutral,
      coachExecutionPerScore: BALANCE.tactics.coachExecutionPerScore,
      coachExecutionMax: BALANCE.tactics.coachExecutionMax,
      assistantExecutionPerScore: BALANCE.tactics.assistantExecutionPerScore,
      assistantExecutionMax: BALANCE.tactics.assistantExecutionMax,
      gmSlackPerScore: BALANCE.staff.gmSlackPerScore,
      gmSlackMax: BALANCE.staff.gmSlackMax,
      gmProtectPerScore: BALANCE.staff.gmProtectPerScore,
      gmProtectMax: BALANCE.staff.gmProtectMax,
      gmThresholdFloorPct: BALANCE.staff.gmThresholdFloorPct,
      trainerInjuryPerScore: BALANCE.staff.trainerInjuryPerScore,
      trainerRecoveryPerScore: BALANCE.staff.trainerRecoveryPerScore,
      styleMismatchPenalty: BALANCE.tactics.styleMismatchPenalty,
      fitPenaltyPerGap: BALANCE.tactics.fitPenaltyPerGap,
      fitPenaltyMax: BALANCE.tactics.fitPenaltyMax,
      threeShareTendencyScale: BALANCE.tactics.threeShareTendencyScale,
      totalFgDeltaMax: BALANCE.tactics.totalFgDeltaMax,
      staffTeamSalaryCap: BALANCE.staff.teamSalaryCap,
      demand: {
        threshold: BALANCE.morale.demandThreshold,
        months: BALANCE.morale.demandMonths,
        minOverall: BALANCE.morale.demandMinOverall,
        maxMorale: BALANCE.morale.demandMaxMorale,
      },
    },
    beforePhase8b: before,
    staffExperiment: (() => { const r = staffExperiment() as { gapWinsAllAplusVsAllF: number; perRoleWinDeltaVsAllF: Record<string, number> }; const others = Object.entries(r.perRoleWinDeltaVsAllF).filter(([k]) => k !== 'headCoach').reduce((a, [, v]) => a + v, 0); return { ...r, targets: { gapTargetWins: '4–8', gapPass: r.gapWinsAllAplusVsAllF >= 4 && r.gapWinsAllAplusVsAllF <= 8, headCoachDelta: r.perRoleWinDeltaVsAllF.headCoach, otherFiveDeltaSum: Math.round(others * 100) / 100, headCoachLeOthersPass: (r.perRoleWinDeltaVsAllF.headCoach ?? 0) <= others } }; })(),
    simExperiments: simExperiments(),
    longTerm: {
      assistantCoachGrowth: assistantGrowthExperiment(),
      cfo: cfoExperiment(),
      generalManager: gmExperiment(),
      scout: scoutExperiment(),
    },
    staffCapAnalysis: staffCapAnalysis(),
    seconds: Math.round((performance.now() - t0) / 1000),
  };
  writeFileSync('scripts/phase10-staff-experiments-results.json', JSON.stringify(out, null, 2));
  console.log(`\n完成：scripts/phase10-staff-experiments-results.json（${out.seconds} 秒）`);
}

main();
