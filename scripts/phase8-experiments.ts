/**
 * 階段 8 對照實驗：A+ vs F 職員、戰術配合 vs 不配合、士氣／化學最好 vs 最差。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase8-experiments.ts
 * → scripts/phase8-experiments-results.json。
 *
 * 1. 職員對照：同一凍結條件（同一名單、同一種子）下，指定一隊（MIL，
 *    中段球隊）的職員全 A+／全 F／每職位單獨 F→A+，各打一完整季，比該隊勝場。
 *    其餘 29 隊保持開局生成職員不變。
 * 2. 戰術對照：同一對戰組合、同一批種子，射手隊用配合戰術 vs 不配合戰術
 *    各打 300 場；非射手隊亂投三分 vs 均衡戰術各打 300 場。
 * 3. 士氣／化學對照：同一對戰組合、同一批種子，士氣／化學加成 ＋3pp vs −3pp
 *    各打 300 場（以 moraleChemPct 直接傳入 sim，比賽層影響上限）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { simulateGame, type RotationPlan } from '../src/lib/sim.ts';
import { salaryForGrade } from '../src/lib/staff.ts';
import { baseRatings, mkPlayer } from '../tests/phase4-helpers.ts';
import type { League, Player, StaffGrade, StaffRole, Tactics } from '../src/types.ts';

// ------------------------------------------------------------------ 共用小工具
function loadRosterPlayers(): Player[] {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  return (data.players as Player[]).filter((p) => p.teamId);
}

function setTeamStaffGrades(league: League, teamId: string, grade: StaffGrade, onlyRole?: StaffRole): void {
  for (const s of league.staff ?? []) {
    if (s.teamId !== teamId) continue;
    if (onlyRole && s.role !== onlyRole) continue;
    for (const k of Object.keys(s.skills)) s.skills[k] = grade;
    s.potential = grade;
    s.salary = salaryForGrade(s.role, grade);
  }
}

/** 一完整季：回傳指定隊伍的勝／敗（取 runFullSeason 摘要的 standings——
 * runFullSeason 內含換季，結束時 team.wins 已歸零，不可賽後讀 team.wins）。 */
function runOneSeason(teamId: string, mutate: (league: League) => void, seed: number): { wins: number; losses: number; champion: string } {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed });
  mutate(league);
  const s = runFullSeason(league, createRng(seed));
  const row = s.standings.find((r) => r.teamId === teamId)!;
  return { wins: row.wins, losses: row.losses, champion: s.champion };
}

// ------------------------------------------------------------------ 實驗 1：職員 A+ vs F
function staffExperiment(): Record<string, unknown> {
  const teamId = 'MIL';
  const seed = 11;
  const roles: StaffRole[] = ['headCoach', 'assistantCoach', 'scout', 'cfo', 'generalManager', 'trainer'];
  const results: Record<string, { wins: number; losses: number }> = {};
  const t0 = performance.now();

  const run = (label: string, mutate: (league: League) => void): void => {
    const r = runOneSeason(teamId, mutate, seed);
    results[label] = { wins: r.wins, losses: r.losses };
    console.log(`職員對照 ${label}：MIL ${r.wins} 勝 ${r.losses} 敗（${Math.round((performance.now() - t0) / 1000)} 秒）`);
  };

  run('allF', (league) => setTeamStaffGrades(league, teamId, 'F'));
  run('allAplus', (league) => setTeamStaffGrades(league, teamId, 'A+'));
  for (const role of roles) {
    run(`${role}_Aplus_restF`, (league) => {
      setTeamStaffGrades(league, teamId, 'F');
      setTeamStaffGrades(league, teamId, 'A+', role);
    });
  }
  const allF = results.allF!;
  const allA = results.allAplus!;
  const perRole: Record<string, number> = {};
  for (const role of roles) perRole[role] = (results[`${role}_Aplus_restF`]?.wins ?? 0) - allF.wins;
  return {
    team: teamId, seed,
    allF, allAplus: allA, gapWins: allA.wins - allF.wins,
    perRoleWinDeltaVsAllF: perRole,
    note: '其餘 29 隊保持開局職員；同一名單、同一種子，差異只來自 MIL 職員等級。',
  };
}

// ------------------------------------------------------------------ 實驗 2／3：單場模擬對照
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
): { homeWins: number; homePpg: number; awayPpg: number } {
  const home = mkShooterTeam('H', homeThree);
  const away = mkShooterTeam('A', awayThree);
  let homeWins = 0;
  let homePts = 0;
  let awayPts = 0;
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
  return { homeWins, homePpg: Math.round((homePts / games) * 10) / 10, awayPpg: Math.round((awayPts / games) * 10) / 10 };
}

function simExperiments(): Record<string, unknown> {
  const games = 300;
  // 戰術：射手隊配合（三分 85、節奏 78、低位 36）vs 不配合（只改三分傾向 15）。
  const matchedTactics = tacticsWith({ threePointTendency: 85, pace: 78, playMix: { pickAndRoll: 21, post: 36, drive: 21, motion: 22 } });
  const mismatchedTactics = tacticsWith({ threePointTendency: 15, pace: 78, playMix: { pickAndRoll: 21, post: 36, drive: 21, motion: 22 } });
  const matched = playSeries(90, matchedTactics, 0, 70, games, 1000);
  const mismatched = playSeries(90, mismatchedTactics, 0, 70, games, 1000);
  console.log(`戰術對照：配合 ${matched.homeWins}/${games} 勝（場均 ${matched.homePpg} 分）｜不配合 ${mismatched.homeWins}/${games} 勝（場均 ${mismatched.homePpg} 分）`);
  // 沒有永遠最好的設定：非射手隊亂投三分 vs 均衡。
  const badThree = playSeries(30, tacticsWith({ threePointTendency: 85, pace: 78, playMix: { pickAndRoll: 29, post: 12, drive: 29, motion: 30 } }), 0, 70, games, 5000);
  const balanced = playSeries(30, tacticsWith({ threePointTendency: 35, pace: 78, playMix: { pickAndRoll: 29, post: 12, drive: 29, motion: 30 } }), 0, 70, games, 5000);
  console.log(`無最好設定：非射手亂投三分 ${badThree.homeWins}/${games} 勝｜均衡戰術 ${balanced.homeWins}/${games} 勝`);
  // 士氣／化學：＋3pp vs −3pp（上限值），同一對戰組合。
  const best = playSeries(70, tacticsWith({ threePointTendency: 50 }), 0.03, 70, games, 9000);
  const worst = playSeries(70, tacticsWith({ threePointTendency: 50 }), -0.03, 70, games, 9000);
  console.log(`士氣／化學對照：最好（＋3pp）${best.homeWins}/${games} 勝（場均 ${best.homePpg} 分）｜最差（−3pp）${worst.homeWins}/${games} 勝（場均 ${worst.homePpg} 分）`);
  return {
    games,
    tacticsMatchedVsMismatched: { matched, mismatched, winGap: matched.homeWins - mismatched.homeWins, ppgGap: Math.round((matched.homePpg - mismatched.homePpg) * 10) / 10 },
    noAlwaysBest: { badThree, balanced, winGap: badThree.homeWins - balanced.homeWins },
    moraleChemBestVsWorst: { best, worst, winGap: best.homeWins - worst.homeWins, ppgGap: Math.round((best.homePpg - worst.homePpg) * 10) / 10 },
  };
}

function main(): void {
  const t0 = performance.now();
  const staff = staffExperiment();
  const sims = simExperiments();
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    staffExperiment: staff,
    simExperiments: sims,
    seconds: Math.round((performance.now() - t0) / 1000),
  };
  writeFileSync('scripts/phase8-experiments-results.json', JSON.stringify(out, null, 2));
  console.log(`\n完成：結果已寫入 scripts/phase8-experiments-results.json（${out.seconds} 秒）`);
  console.log(`職員對照：MIL 全 A+ ${JSON.stringify((staff as { allAplus: unknown }).allAplus)} vs 全 F ${JSON.stringify((staff as { allF: unknown }).allF)}，差距 ${(staff as { gapWins: number }).gapWins} 勝`);
}

main();
