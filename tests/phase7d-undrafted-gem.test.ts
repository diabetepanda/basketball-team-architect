/**
 * 階段 7 第三輪修正（7d）：落選秀翻身。
 * 7c 實測落選 5 年後 ≥75 為 0/155。7d 加入兩條很小但真實的翻身管道：
 * 1. gem 尾巴（見 draft.ts 步驟 11）：落選新秀轉自由球員時，8% 機率
 *    真實上限 ＋8（封頂 96）；球探在選秀時看到的 scoutedPotential 不變，
 *    故選秀 AI 不會因此提前選走他。
 * 2. 落選 breakout（見 growth.ts）：落選者＋年輕＋高工作態度者，另有
 *    獨立一輪 10% 機率成長加倍（與一般 breakout 獨立擲骰）。
 * 本檔驗證：gem 發生率約 8%、上限只可能不變或 ＋8（封頂）、落選者
 * breakout 率約為一般低順位的兩倍（兩輪獨立擲骰）、gem 球員 5 年成長
 * 後有人站上 75+（大樣本下翻身率 > 0）。
 * 跑法：node --test tests/phase7d-undrafted-gem.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { applyPlayerGrowth, computeGrowthDelta } from '../src/lib/growth.ts';
import { buildThirtyTeamLeague } from './phase6-helpers.ts';
import { mkPlayer } from './phase4-helpers.ts';
import type { League, Player } from '../src/types.ts';

function fakeLeague(): League {
  return {
    id: 'probe', name: 'probe', currentSeason: 2027,
    season: { id: '2027-28', year: 2027, currentDate: '2027-10-01', phase: 'offseason', standings: {}, championTeamId: null, awards: [] },
    teams: [], players: [], prospects: [], picks: [], staff: [], games: [],
    transactions: [], history: [], userTeamId: '', seed: 1,
    createdAt: '', updatedAt: '', version: 1,
  } as unknown as League;
}

function growthPlayer(over: Partial<Player>): Player {
  const p = mkPlayer('px', null, { overall: 70, age: 22 });
  p.draftPick = null;
  p.truePotentialCeiling = 80;
  p.hiddenTraits = ['highWorkEthic'];
  p.targetMinutes = 30;
  p.trainingFocus = 'balanced';
  p.trainingIntensity = 'normal';
  p.injuryHistoryCount = 0;
  Object.assign(p, over);
  return p;
}

describe('7d：落選秀 gem 尾巴（draft.ts 步驟 11）', () => {
  it('多屆選秀：落選者上限只可能不變或 ＋8（封頂 96），gem 發生率約 8%', () => {
    let undraftedN = 0;
    let gems = 0;
    const gemPlayers: Player[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const { league } = buildThirtyTeamLeague();
      for (const p of league.players) p.draftYear = 2026;
      const out = runDraftPhase(league, createRng(2027 + seed));
      assert.equal(out.undraftedProspects.length, 10, `種子 ${seed} 落選者應為 10 人`);
      const byName = new Map(out.undraftedProspects.map((pr) => [pr.name, pr]));
      for (const player of league.players.filter((p) => p.isUndraftedRookie)) {
        const prospect = byName.get(player.name)!;
        assert.ok(prospect, `落選球員 ${player.name} 應有對應新秀`);
        const before = prospect.truePotentialCeiling;
        const after = player.truePotentialCeiling!;
        assert.ok(
          after === before || after === Math.min(before + BALANCE.draft.undraftedGemCeilingBonus, BALANCE.draft.ceilingMax),
          `${player.name} 上限應不變或 ＋${BALANCE.draft.undraftedGemCeilingBonus}（封頂），實際 ${before} → ${after}`,
        );
        assert.equal(player.draftPick, null, '落選者 draftPick 應為 null');
        assert.equal(player.potential, prospect.scoutedPotential, '球探看到的潛力估計不應因 gem 改變');
        undraftedN += 1;
        if (after > before) { gems += 1; gemPlayers.push(player); }
      }
    }
    assert.equal(undraftedN, 120, '12 屆 × 10 名落選者＝120 人');
    assert.ok(gems > 0, `gem 應發生（8% × 120 人預期約 10 人），實際 ${gems} 人`);
    assert.ok(gems < 30, `gem 發生率應約 8%（< 25%），實際 ${gems}/120＝${Math.round((gems / 120) * 100)}%`);
    assert.ok(gemPlayers.length === gems, 'gem 球員收集應與計數一致');
  });

  it('gem 球員 5 年成長後有人站上 75+（翻身率 > 0）', () => {
    // 與上一測試同種子重跑 12 屆，收集 gem 球員、給 30 分鐘連長 5 年。
    const gemPlayers: Player[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const { league } = buildThirtyTeamLeague();
      for (const p of league.players) p.draftYear = 2026;
      const out = runDraftPhase(league, createRng(2027 + seed));
      const byName = new Map(out.undraftedProspects.map((pr) => [pr.name, pr]));
      for (const player of league.players.filter((p) => p.isUndraftedRookie)) {
        const prospect = byName.get(player.name)!;
        if (player.truePotentialCeiling! > prospect.truePotentialCeiling) gemPlayers.push(player);
      }
    }
    assert.ok(gemPlayers.length > 0, '應先有 gem 球員');
    const league = fakeLeague();
    let reached75 = 0;
    for (const [i, player] of gemPlayers.entries()) {
      player.targetMinutes = 30;
      player.trainingFocus = 'balanced';
      player.trainingIntensity = 'normal';
      const rng = createRng(31000 + i);
      for (let y = 0; y < 5; y++) {
        applyPlayerGrowth(player, league, rng);
        player.age += 1;
      }
      if (player.overall >= 75) reached75 += 1;
    }
    assert.ok(reached75 > 0, `gem 球員 5 年後應有人站上 75+（翻身率 > 0），實際 ${reached75}/${gemPlayers.length} 人`);
  });
});

describe('7d：落選 breakout（growth.ts）', () => {
  it('落選者 breakout 率約為一般低順位的兩倍（兩輪獨立擲骰）', () => {
    const league = fakeLeague();
    const N = 2000;
    let undraftedBreakouts = 0;
    for (let i = 0; i < N; i++) {
      const r = computeGrowthDelta(growthPlayer({}), league, createRng(1000 + i));
      if (r.breakout) undraftedBreakouts += 1;
    }
    const undraftedRate = undraftedBreakouts / N;
    let round2Breakouts = 0;
    for (let i = 0; i < N; i++) {
      const r = computeGrowthDelta(growthPlayer({ draftPick: 35 }), league, createRng(1000 + i));
      if (r.breakout) round2Breakouts += 1;
    }
    const round2Rate = round2Breakouts / N;
    // 落選：1−(1−0.10)(1−0.10)＝19%；次輪：10%。抽樣誤差（N=2000）約 ±1.8pp（2σ）。
    assert.ok(undraftedRate >= 0.14 && undraftedRate <= 0.24, `落選 breakout 率應約 19%，實際 ${(undraftedRate * 100).toFixed(1)}%`);
    assert.ok(round2Rate >= 0.06 && round2Rate <= 0.14, `次輪 breakout 率應約 10%，實際 ${(round2Rate * 100).toFixed(1)}%`);
    assert.ok(undraftedRate > round2Rate, '落選 breakout 率應高於次輪');
  });

  it('無高工作態度者不觸發 breakout；高順位者不觸發 breakout', () => {
    const league = fakeLeague();
    const N = 500;
    let lowEthicBreakouts = 0;
    for (let i = 0; i < N; i++) {
      const r = computeGrowthDelta(growthPlayer({ hiddenTraits: ['lowWorkEthic'] }), league, createRng(2000 + i));
      if (r.breakout) lowEthicBreakouts += 1;
    }
    assert.equal(lowEthicBreakouts, 0, '低工作態度者不應 breakout');
    let highPickBreakouts = 0;
    for (let i = 0; i < N; i++) {
      const r = computeGrowthDelta(growthPlayer({ draftPick: 3 }), league, createRng(3000 + i));
      if (r.breakout) highPickBreakouts += 1;
    }
    assert.equal(highPickBreakouts, 0, '前 5 順位者不應 breakout');
  });
});
