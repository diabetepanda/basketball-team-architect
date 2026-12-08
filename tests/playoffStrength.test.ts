/** 2026-12-08 季後賽強度修正測試：球隊強度、受控對決勝率、季後賽得分。
 * 跑法：node --test tests/playoffStrength.test.ts
 * 同種子決定性（整季含季後賽兩次結果相同）已由 tests/determinism.test.ts
 * 「完整賽季決定性」覆蓋（同種子跑整季兩次摘要完全相同），本檔不再重複。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { simulateGame, teamStrength, playerStrengthComposite, type RotationPlan, type SimGameInput } from '../src/lib/sim.ts';
import { defaultRotation } from '../src/lib/rotation.ts';
import { BALANCE } from '../src/config.ts';
import type { Player } from '../src/types.ts';

const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const playersByTeam = new Map<string, Player[]>();
for (const p of data.players as Player[]) {
  if (!p.teamId) continue;
  if (!playersByTeam.has(p.teamId)) playersByTeam.set(p.teamId, []);
  playersByTeam.get(p.teamId)!.push(p);
}

/** 簡易輪替（與 tests/sim.test.ts 同款）：先發 32 分鐘、替補 16 分鐘，總和 240。 */
function makeRotation(teamPlayers: Player[]): RotationPlan {
  const byPos: Record<string, Player[]> = {};
  for (const p of teamPlayers) {
    (byPos[p.position] ??= []).push(p);
  }
  for (const list of Object.values(byPos)) {
    list.sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
  }
  const starters: string[] = [];
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) {
    if (byPos[pos]?.length) starters.push(byPos[pos][0].id);
  }
  const remaining = teamPlayers
    .filter((p) => !starters.includes(p.id))
    .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
  while (starters.length < 5) starters.push(remaining.shift()!.id);
  const benchOrder = remaining.slice(0, 5).map((p) => p.id);
  const targetMinutes: Record<string, number> = {};
  for (const id of starters) targetMinutes[id] = 32;
  for (const id of benchOrder) targetMinutes[id] = 16;
  return { starters, benchOrder, targetMinutes };
}

function makeGame(homeId: string, awayId: string, seed: number): SimGameInput {
  return {
    gameId: `PS-${homeId}-vs-${awayId}-${seed}`,
    date: '2026-10-21',
    season: 2026,
    home: { teamId: homeId, players: playersByTeam.get(homeId)!, rotation: makeRotation(playersByTeam.get(homeId)!), isBackToBack: false },
    away: { teamId: awayId, players: playersByTeam.get(awayId)!, rotation: makeRotation(playersByTeam.get(awayId)!), isBackToBack: false },
  };
}

/**
 * 真實預設輪替版對戰（與 §12.2 校準方法一致：PHI–BKN 受控對決以
 * defaultRotation 為準）。測試專用的簡易輪替（先發 32／替補 16 分鐘）
 * 會讓 PHI–BKN 勝率高出約 2–3 個百分點（slope 0.004 時 83.2% vs 80.8%），
 * 與校準錨點對不上，故勝率類測試一律用此版。
 */
function makeGameDefault(homeId: string, awayId: string, seed: number): SimGameInput {
  return {
    gameId: `PSD-${homeId}-vs-${awayId}-${seed}`,
    date: '2026-10-21',
    season: 2026,
    home: { teamId: homeId, players: playersByTeam.get(homeId)!, rotation: defaultRotation(playersByTeam.get(homeId)!), isBackToBack: false },
    away: { teamId: awayId, players: playersByTeam.get(awayId)!, rotation: defaultRotation(playersByTeam.get(awayId)!), isBackToBack: false },
  };
}

test('teamStrength：輪替前 8 人平均綜合能力；最強 PHI 明顯高於最弱 BKN', () => {
  const strength = (id: string): number => teamStrength(playersByTeam.get(id)!, makeRotation(playersByTeam.get(id)!));
  const phi = strength('PHI');
  const bkn = strength('BKN');
  assert.ok(phi > bkn, `PHI 強度 ${phi} 應高於 BKN ${bkn}`);
  assert.ok(phi - bkn > 4 && phi - bkn < 7, `PHI–BKN 強度差應約 5.3，實際 ${(phi - bkn).toFixed(2)}`);
  // 全聯盟強度落在合理區間（能力值 25–99 的平均，不應跑出區間外）
  for (const id of playersByTeam.keys()) {
    const s = strength(id);
    assert.ok(s >= 60 && s <= 85, `${id} 強度 ${s} 超出合理區間`);
  }
  // 綜合能力＝（投籃六項均值＋防守兩項均值）／2：以一名球員手算對照
  const p = playersByTeam.get('PHI')![0];
  const shooting = (p.ratings.threePoint + p.ratings.midRange + p.ratings.layup + p.ratings.closeShot + p.ratings.postControl + p.ratings.drivingDunk) / 6;
  const defense = (p.ratings.interiorDefense + p.ratings.perimeterDefense) / 2;
  assert.equal(playerStrengthComposite(p), (shooting + defense) / 2);
});

test('teamStrength：只取目標分鐘前 8 人（第 9、10 人不計入）', () => {
  const ps = playersByTeam.get('PHI')!;
  const rot = makeRotation(ps);
  // 與 teamStrength 同一套取法：依目標分鐘由高到低、同分鐘依 id 排序，取前 8 人
  const top8 = [...rot.starters, ...rot.benchOrder]
    .sort((a, b) => (rot.targetMinutes[b] ?? 0) - (rot.targetMinutes[a] ?? 0) || (a < b ? -1 : 1))
    .slice(0, 8);
  // 把第 9、10 人的能力值灌到 99，強度不應改變（他們不在前 8 人內）
  const boosted = ps.map((p) => {
    if (top8.includes(p.id)) return p;
    const ratings = { ...p.ratings };
    for (const k of ['threePoint', 'midRange', 'layup', 'closeShot', 'postControl', 'drivingDunk', 'interiorDefense', 'perimeterDefense'] as const) ratings[k] = 99;
    return { ...p, ratings };
  });
  assert.equal(teamStrength(boosted, rot), teamStrength(ps, rot), '第 9、10 人能力值不應影響強度');
});

test('strengthSlope 真正被讀取：設定為 0 時對決回到修正前水準（PHI 勝率約 67%）', () => {
  const sim = BALANCE.sim as unknown as Record<string, number>;
  const saved = sim.strengthSlope;
  try {
    sim.strengthSlope = 0;
    let wins = 0;
    const n = 200;
    for (let i = 0; i < n; i++) {
      const aHome = i % 2 === 0;
      const input = aHome ? makeGameDefault('PHI', 'BKN', 61000 + i) : makeGameDefault('BKN', 'PHI', 61000 + i);
      const { game } = simulateGame(input, createRng(61000 + i));
      const margin = aHome ? game.homeScore! - game.awayScore! : game.awayScore! - game.homeScore!;
      if (margin > 0) wins += 1;
    }
    const rate = wins / n;
    assert.ok(rate >= 0.58 && rate <= 0.76, `slope=0 時 PHI 勝率應約 67%，實際 ${(rate * 100).toFixed(1)}%`);
  } finally {
    sim.strengthSlope = saved;
  }
});

test('受控對決：最強 PHI 對最弱 BKN，600 場單場勝率 70–83%、平均分差 +7 至 +13 分', () => {
  let wins = 0;
  let sum = 0;
  let sumSq = 0;
  const n = 600;
  for (let i = 0; i < n; i++) {
    const aHome = i % 2 === 0;
    const input = aHome ? makeGameDefault('PHI', 'BKN', 60000 + i) : makeGameDefault('BKN', 'PHI', 60000 + i);
    const { game } = simulateGame(input, createRng(60000 + i));
    const margin = aHome ? game.homeScore! - game.awayScore! : game.awayScore! - game.homeScore!;
    if (margin > 0) wins += 1;
    sum += margin;
    sumSq += margin * margin;
  }
  const rate = wins / n;
  const mean = sum / n;
  // 目標 75–80%；slope 0.004 校準（見 config 註解）實測約 80.8%（1000 場），
  // 600 場標準誤約 1.8 個百分點，驗收帶放寬到 70–83%（約 ±3σ）
  assert.ok(rate >= 0.7 && rate <= 0.83, `PHI 勝率應在 70–83%（目標 75–80%，slope 0.004 校準約 80.8%），實際 ${(rate * 100).toFixed(1)}%`);
  assert.ok(mean >= 7 && mean <= 13, `PHI 平均分差應在 +7 至 +13 分（目標約 +10），實際 +${mean.toFixed(2)}`);
  const sd = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  assert.ok(sd >= 11 && sd <= 17, `分差標準差應約 14–15 分，實際 ${sd.toFixed(2)}`);
});

test('Doncic／Curry 單季三分出手統計：兩組 82 場樣本平均應在合理帶內（防飽和機制退化）', () => {
  // 機制：threeSaturation（threshold 0.45／damp 0.5）把高三分傾向的模擬邊際壓低；
  // 若飽和失效，Doncic 會回到約 13 顆／場（第 3 步水準）。本測試以兩組 82 場
  // （主客各半、隨機對手、真實 defaultRotation）量兩人場均三分出手，取兩組平均
  // （單組標準誤約 0.3，兩組平均約 0.21，帶寬 ±0.8 約 ±3.8σ）。
  // 注意：本測試不等於「單季最高 9–11 顆」的驗收目標——10 季校準 Doncic 均值
  // 10.78、單季最高 11.5，目標未達（見診斷報告 §9.4：任何只看佔比的飽和都會
  // 同時壓到 Curry，且會把 FG% 推過 48% 上限、聯盟三分出手再壓低；本測試只防
  // 大幅惡化，不為湊目標收緊帶寬）。
  const teamIds = [...playersByTeam.keys()].sort();
  const sample = (teamId: string, playerId: string, seedBase: number): number => {
    const pick = createRng(seedBase);
    let threeAtt = 0;
    let gp = 0;
    for (let i = 0; i < 82; i++) {
      let oi = pick.nextInt(0, teamIds.length - 1);
      while (teamIds[oi] === teamId) oi = pick.nextInt(0, teamIds.length - 1);
      const homeFirst = i % 2 === 0;
      const { game } = simulateGame(
        {
          gameId: `D3-${teamId}-${seedBase}-${i}`,
          date: '2026-10-21',
          season: 2026,
          home: { teamId: homeFirst ? teamId : teamIds[oi], players: playersByTeam.get(homeFirst ? teamId : teamIds[oi])!, rotation: defaultRotation(playersByTeam.get(homeFirst ? teamId : teamIds[oi])!), isBackToBack: false },
          away: { teamId: homeFirst ? teamIds[oi] : teamId, players: playersByTeam.get(homeFirst ? teamIds[oi] : teamId)!, rotation: defaultRotation(playersByTeam.get(homeFirst ? teamIds[oi] : teamId)!), isBackToBack: false },
        },
        createRng(seedBase + 1000 + i),
      );
      const row = game.boxScore.find((r) => r.playerId === playerId);
      if (row) {
        threeAtt += row.threeAtt;
        gp += 1;
      }
    }
    return threeAtt / Math.max(1, gp);
  };
  const doncic = (sample('LAL', 'LAL-luka-doncic', 910000) + sample('LAL', 'LAL-luka-doncic', 920000)) / 2;
  const curry = (sample('GSW', 'GSW-stephen-curry', 910500) + sample('GSW', 'GSW-stephen-curry', 920500)) / 2;
  assert.ok(doncic >= 9.5 && doncic <= 11.5, `Doncic 場均三分應在 9.5–11.5 顆（10 季校準均值 10.78），實際 ${doncic.toFixed(2)}`);
  assert.ok(curry >= 9.0 && curry <= 12.0, `Curry 場均三分應在 9.0–12.0 顆（真實 11.3），實際 ${curry.toFixed(2)}`);
});

test('季後賽得分低於例行賽：同一批對戰，postseason 開／關各 400 場，季後賽低 1–7 分、回合較少', () => {
  const run = (postseason: boolean): { pts: number; poss: number; fgPct: number } => {
    let pts = 0;
    let poss = 0;
    let fgm = 0;
    let fga = 0;
    const teamIds = [...playersByTeam.keys()].sort();
    const pick = createRng(777);
    const n = 400;
    for (let i = 0; i < n; i++) {
      const hi = pick.nextInt(0, teamIds.length - 1);
      let ai = pick.nextInt(0, teamIds.length - 1);
      while (ai === hi) ai = pick.nextInt(0, teamIds.length - 1);
      const { game } = simulateGame(makeGame(teamIds[hi], teamIds[ai], 90000 + i), createRng(90000 + i), { postseason });
      pts += (game.homeScore! + game.awayScore!) / 2;
      poss += (game.possessions!.home + game.possessions!.away) / 2;
      for (const row of game.boxScore) {
        fgm += row.fgMade;
        fga += row.fgAtt;
      }
    }
    return { pts: pts / n, poss: poss / n, fgPct: fgm / fga };
  };
  const reg = run(false);
  const po = run(true);
  const diff = po.pts - reg.pts;
  // 目標低 2–5 分；400 場差值標準誤約 0.9 分，驗收帶放寬到 −1 至 −7 分
  assert.ok(diff <= -1 && diff >= -7, `季後賽得分應比例行賽低 1–7 分（目標 2–5 分），實際 ${diff.toFixed(2)} 分（例行賽 ${reg.pts.toFixed(2)}／季後賽 ${po.pts.toFixed(2)}）`);
  assert.ok(po.poss < reg.poss, `季後賽回合應較少（${po.poss.toFixed(2)} vs ${reg.poss.toFixed(2)}）`);
  assert.ok(po.fgPct < reg.fgPct, `季後賽 FG% 應較低（${(po.fgPct * 100).toFixed(1)}% vs ${(reg.fgPct * 100).toFixed(1)}%）`);
});
