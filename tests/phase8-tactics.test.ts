/**
 * 階段 8 單元測試：戰術系統。
 * 跑法：node --test tests/phase8-tactics.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { autoTacticsForTeam, defaultTactics, setTeamTactics, tacticsFit, tacticsGameModifier, tacticsStyleOf, validateTactics } from '../src/lib/tactics.ts';
import { simulateGame, type RotationPlan } from '../src/lib/sim.ts';
import { mkLeague, mkPlayer, mkTeam, baseRatings } from './phase4-helpers.ts';
import type { Player, Tactics } from '../src/types.ts';

function mkShooterTeam(id: string, threeLevel: number, mins = 36): { players: Player[]; rotation: RotationPlan } {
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
  const rotation: RotationPlan = {
    starters: players.slice(0, 5).map((p) => p.id),
    benchOrder: players.slice(5).map((p) => p.id),
    targetMinutes: Object.fromEntries(players.map((p, i) => [p.id, i < 5 ? mins : (240 - mins * 5) / 5])),
  };
  return { players, rotation };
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

test('戰術驗證：比重加總須為 100、數值須在範圍內', () => {
  assert.deepEqual(validateTactics(defaultTactics()), []);
  const bad = tacticsWith({ playMix: { pickAndRoll: 40, post: 40, drive: 40, motion: 40 } });
  assert.ok(validateTactics(bad).some((s) => s.includes('加總')));
  const bad2 = tacticsWith({ pace: 150 });
  assert.ok(validateTactics(bad2).length > 0);
  const team = mkTeam('T1', []);
  assert.equal(setTeamTactics(team, bad).ok, false);
  assert.equal(team.tactics.playMix.pickAndRoll, 25, '非法戰術不得寫入');
  assert.equal(setTeamTactics(team, tacticsWith({ pace: 70 })).ok, true);
  assert.equal(team.tactics.pace, 70);
});

test('戰術風格判定：高三分＋快節奏為 fastThree、高低位為 post', () => {
  assert.equal(tacticsStyleOf(tacticsWith({ threePointTendency: 80, pace: 70 })), 'fastThree');
  assert.equal(tacticsStyleOf(tacticsWith({ playMix: { pickAndRoll: 20, post: 40, drive: 20, motion: 20 } })), 'post');
  assert.equal(tacticsStyleOf(defaultTactics()), 'balanced');
});

test('戰術配合：三分傾向與陣容三分能力落差大時配合度低、有說明', () => {
  const { players, rotation } = mkShooterTeam('T1', 90);
  const fit = tacticsFit(players, rotation.targetMinutes, tacticsWith({ threePointTendency: 85 }));
  assert.ok(fit.fit > 0.8, `配合應高，實際 ${fit.fit}`);
  const misfit = tacticsFit(players, rotation.targetMinutes, tacticsWith({ threePointTendency: 10 }));
  assert.ok(misfit.fit < fit.fit, '三分傾向 10 對 90 能力陣容應配合較差');
  assert.ok(misfit.notes.some((n) => n.includes('三分')));
});

test('戰術修正有上限：教練＋風格＋配合合計不超過 ±4pp', () => {
  const { players, rotation } = mkShooterTeam('T1', 40);
  const coach = {
    id: 'c1', teamId: 'T1', name: 'Coach', role: 'headCoach' as const, salary: 1,
    age: 50, contractYearsRemaining: 2, hiredOn: '2026-10-01', style: 'post' as const,
    skills: { offense: 'A+' as const, defense: 'A+' as const }, potential: 'A+' as const,
  };
  const mod = tacticsGameModifier(players, rotation.targetMinutes, tacticsWith({ threePointTendency: 95, pace: 95 }), coach);
  assert.ok(Math.abs(mod.fgDelta) <= BALANCE.tactics.totalFgDeltaMax + 1e-9, `fgDelta ${mod.fgDelta} 不得超過上限`);
  assert.ok(mod.threeShareDelta > 0, '三分傾向 95 時三分佔比應上升（效率則由配合懲罰打折）');
  assert.ok(mod.detail.fitPenalty < 0, '配合差應有負向懲罰');
});

test('AI 自動戰術：射手隊三分傾向高、內線隊低位比重大', () => {
  const shooters = mkShooterTeam('T1', 90).players;
  const bigs = mkShooterTeam('T2', 30).players;
  const t1 = mkTeam('T1', shooters);
  const t2 = mkTeam('T2', bigs);
  t1.rotation.targetMinutes = Object.fromEntries(shooters.map((p) => [p.id, 24]));
  t2.rotation.targetMinutes = Object.fromEntries(bigs.map((p) => [p.id, 24]));
  const league = mkLeague([t1, t2], [...shooters, ...bigs]);
  const a1 = autoTacticsForTeam(league, 'T1');
  const a2 = autoTacticsForTeam(league, 'T2');
  assert.ok(a1.threePointTendency > a2.threePointTendency, `射手隊三分傾向 ${a1.threePointTendency} 應高於內線隊 ${a2.threePointTendency}`);
  assert.ok(a2.playMix.post > a1.playMix.post, `內線隊低位比重 ${a2.playMix.post} 應高於射手隊 ${a1.playMix.post}`);
  assert.deepEqual(validateTactics(a1), []);
  assert.deepEqual(validateTactics(a2), []);
  assert.ok(a1.roles[shooters[0]!.id] !== undefined || Object.keys(a1.roles).length > 0, '應指派球員角色');
});

function playSeries(homeThree: number, homeTactics: Tactics, awayThree: number, games: number, seedBase: number): { homeWins: number; homePpg: number; homeThreeAtt: number } {
  const home = mkShooterTeam('H', homeThree);
  const away = mkShooterTeam('A', awayThree);
  let homeWins = 0;
  let homePts = 0;
  let homeThreeAtt = 0;
  for (let g = 0; g < games; g++) {
    const rng = createRng(seedBase + g * 7919);
    const res = simulateGame({
      gameId: `g-${g}`, date: '2027-01-15', season: 2026,
      home: { teamId: 'H', players: home.players, rotation: home.rotation, isBackToBack: false, tactics: homeTactics },
      away: { teamId: 'A', players: away.players, rotation: away.rotation, isBackToBack: false, tactics: tacticsWith({ threePointTendency: 50 }) },
    }, rng, {});
    if ((res.game.homeScore ?? 0) > (res.game.awayScore ?? 0)) homeWins += 1;
    homePts += res.game.homeScore ?? 0;
    homeThreeAtt += res.game.boxScore.filter((b) => home.players.some((p) => p.id === b.playerId)).reduce((s, b) => s + b.threeAtt, 0);
  }
  return { homeWins, homePpg: homePts / games, homeThreeAtt: homeThreeAtt / games };
}

test('戰術配合 vs 不配合有勝率差距：射手隊投三分贏、亂投三分輸', () => {
  // 射手隊（三分 90、內線 10、速度 78）：配合的戰術＝三分傾向 85、節奏 78、低位 36；
  // 不配合只改三分傾向為 15（其餘相同），同一對手、同一批種子、各 200 場。
  // 配合時總落差約 5 → 配合懲罰僅 0.4pp；不配合時三分落差 75 → 懲罰封頂 3pp，
  // 命中率差距約 2.6pp，應轉化為明確的勝率與得分差距。
  const matchedTactics = tacticsWith({
    threePointTendency: 85, pace: 78,
    playMix: { pickAndRoll: 21, post: 36, drive: 21, motion: 22 },
  });
  const mismatchedTactics = tacticsWith({
    threePointTendency: 15, pace: 78,
    playMix: { pickAndRoll: 21, post: 36, drive: 21, motion: 22 },
  });
  const matched = playSeries(90, matchedTactics, 70, 200, 1000);
  const mismatched = playSeries(90, mismatchedTactics, 70, 200, 1000);
  assert.ok(matched.homeWins > mismatched.homeWins, `配合 ${matched.homeWins} 勝應多於不配合 ${mismatched.homeWins} 勝（各 200 場）`);
  assert.ok(matched.homePpg > mismatched.homePpg, `配合場均 ${matched.homePpg.toFixed(1)} 分應高於不配合 ${mismatched.homePpg.toFixed(1)} 分`);
  assert.ok(matched.homeThreeAtt > mismatched.homeThreeAtt, '配合時三分出手應較多');
  // 沒有永遠最好的設定：非射手隊（三分 30、內線 70、速度 78）投大量三分應比均衡戰術更差。
  // 內線能力 70 → 低位比重目標 (100−70)×0.4＝12。
  const badThree = playSeries(30, tacticsWith({
    threePointTendency: 85, pace: 78,
    playMix: { pickAndRoll: 29, post: 12, drive: 29, motion: 30 },
  }), 70, 200, 5000);
  const balanced = playSeries(30, tacticsWith({
    threePointTendency: 35, pace: 78,
    playMix: { pickAndRoll: 29, post: 12, drive: 29, motion: 30 },
  }), 70, 200, 5000);
  assert.ok(badThree.homeWins <= balanced.homeWins, `非射手亂投三分 ${badThree.homeWins} 勝不得多於均衡戰術 ${balanced.homeWins} 勝`);
});
