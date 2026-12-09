/** 階段 6 第二波單元測試：選秀大會。跑法：node --test tests/draft.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { generateDraftClass } from '../src/lib/draftProspects.ts';
import { teamProspectView } from '../src/lib/scouting.ts';
import { drawLottery, buildDraftOrder, buildDraftSlots } from '../src/lib/lottery.ts';
import { settleDraftPicksForSeason } from '../src/lib/trade.ts';
import {
  createDraftState,
  currentPick,
  aiPickForTeam,
  aiPickScoreBreakdown,
  makePick,
  autoPickCurrent,
  fastForwardToNextUserPick,
  runDraftToEnd,
  applyDraftDayTrade,
  runDraftPhase,
  getDraftProgress,
  teamViewsForDraft,
} from '../src/lib/draft.ts';
import type { TeamProspectView } from '../src/lib/scouting.ts';
import { findPlayer } from '../src/lib/personnelUtil.ts';
import { standardCountOf } from '../src/lib/personnelUtil.ts';
import { buildThirtyTeamLeague } from './phase6-helpers.ts';

/** 手動走到選秀開始前（不跑完整 runDraftPhase，供互動式測試用）。 */
function buildDraftReadyLeague(seed = 21) {
  const { league } = buildThirtyTeamLeague();
  const draftYear = 2027;
  const cls = generateDraftClass(draftYear, createRng(seed));
  league.prospects = cls.prospects;
  league.draftClassMeta = { year: draftYear, classStrength: cls.classStrength, label: cls.classLabel };
  league.draftScoutState = { grade: 'C', focusedProspectIds: [], daysToDraft: 30 };
  const lottery = drawLottery(league, createRng(seed));
  league.draftLottery = lottery;
  const order = buildDraftOrder(league, lottery, createRng(seed));
  settleDraftPicksForSeason(league, draftYear, { draftOrder: order.slotByTeam, draftOpen: true });
  const { slots } = buildDraftSlots(league, draftYear, order);
  const state = createDraftState(draftYear, '2027-06-25', slots);
  league.draftState = state;
  return { league, state, lottery, order };
}

test('狀態機：逐順位進行、makePick 前進、forfeited 順位跳過', () => {
  const { league, state } = buildDraftReadyLeague();
  assert.equal(state.status, 'inProgress');
  assert.equal(state.nextPickIndex, 0);
  const first = currentPick(state)!;
  assert.equal(first.pick, 1);
  // 沒收一張後面的順位（第 3 順位），選到時應跳過不產結果
  state.slots[2]!.forfeited = true;
  const views = teamViewsForDraft(league, first.holderTeamId);
  const pickId = aiPickForTeam(league, league.teams.find((t) => t.id === first.holderTeamId)!, views, new Set(), createRng(1))!;
  const r1 = makePick(league, state, pickId);
  assert.ok(r1);
  assert.equal(r1.pick, 1);
  assert.equal(state.nextPickIndex, 1);
  assert.equal(state.results.length, 1);
  const r2 = autoPickCurrent(league, state, createRng(2));
  assert.ok(r2);
  assert.equal(r2.pick, 2);
  // 第 3 順位已沒收：autoPickCurrent 直接跳到第 4 順位
  const r3 = autoPickCurrent(league, state, createRng(3));
  assert.ok(r3);
  assert.equal(r3.pick, 4);
  assert.equal(state.results.length, 3);
  // 選秀結果只含估計值（無真實值／潛力上限／隱藏欄位）
  const json = JSON.stringify(state.results);
  for (const leaked of ['trueRatings', 'truePotentialCeiling', 'scoutBias', 'exposure', 'hiddenTraits']) {
    assert.ok(!json.includes(leaked), `結果洩漏 ${leaked}`);
  }
  assert.ok(r1.estimatedOverall > 0 && r1.overallRange[0] <= r1.estimatedOverall && r1.estimatedOverall <= r1.overallRange[1]);
});

test('快轉到下一個玩家順位：AI 順位自動選完、輪到玩家時停下', () => {
  const { league, state } = buildDraftReadyLeague();
  const userTeamId = 'T01';
  const userSlotIdx = state.slots.findIndex((s) => s.holderTeamId === userTeamId);
  assert.ok(userSlotIdx > 0, '玩家隊應有順位且不在第 1 順位');
  const { picks, stoppedAtUserPick } = fastForwardToNextUserPick(league, state, createRng(5), userTeamId);
  assert.equal(stoppedAtUserPick, true);
  assert.equal(picks.length, userSlotIdx);
  assert.equal(currentPick(state)!.holderTeamId, userTeamId);
  // 玩家選完後繼續快轉：下一輪到玩家順位前又停下（或選完）
  const views = teamViewsForDraft(league, userTeamId);
  const pickId = aiPickForTeam(league, league.teams.find((t) => t.id === userTeamId)!, views, new Set(state.results.map((r) => r.prospectId)), createRng(6))!;
  makePick(league, state, pickId);
  assert.equal(state.results.at(-1)!.teamId, userTeamId);
  runDraftToEnd(league, state, createRng(7));
  assert.equal(state.status, 'done');
  assert.equal(state.results.length, 60);
});

test('AI 選人差異：同一屆、同一順位情境下各隊選擇不同（偏差＋需求＋個性）', () => {
  const { league } = buildThirtyTeamLeague();
  const cls = generateDraftClass(2027, createRng(31));
  league.prospects = cls.prospects;
  league.draftScoutState = { grade: 'C', focusedProspectIds: [], daysToDraft: 30 };
  // 模擬第 15 順位情境：前 14 人已被選走，各隊依自家視圖選
  const taken = new Set(cls.prospects.slice(0, 14).map((p) => p.id));
  const picks = new Map<string, string>();
  for (const team of league.teams) {
    const views = teamViewsForDraft(league, team.id);
    const id = aiPickForTeam(league, team, views, taken, createRng(100 + Number(team.id.slice(1))))!;
    picks.set(team.id, id);
  }
  const distinct = new Set(picks.values());
  // 30 隊在同一情境下應選出至少 5 名不同球員（偏差 sd 3、需求與個性各異）
  assert.ok(distinct.size >= 5, `30 隊只選出 ${distinct.size} 名不同球員：${[...distinct].join(', ')}`);
  // 驗證 AI 只用視圖選人：同一隊對同一新秀的視圖估計值即為選人依據
  const views = teamViewsForDraft(league, 'T01');
  const chosen = views.find((v) => v.id === picks.get('T01'))!;
  assert.ok(chosen.estimatedOverall >= 60, `選中者估計 Overall ${chosen.estimatedOverall}`);
});

test('AI 選人：價值為主、需求＋個性合計微調受夾取（前 5 順位 ±1）', () => {
  const { league } = buildThirtyTeamLeague();
  const team = league.teams.find((t) => t.id === 'T01')!;
  team.phase = 'rebuilding';
  team.aiPersonality = 'balanced';
  // 需求對照：SG 前二平均 95（堆疊，需求 −1）、PG 前二平均 60（缺口，需求 ＋1.5）
  const sg = league.players.find((p) => p.id === 'T01-P2')!;
  const pg = league.players.find((p) => p.id === 'T01-P1')!;
  sg.overall = 95;
  pg.overall = 60;
  // A（SG）：價值 81（76／86 重建 0.5／0.5），需求 −1；B（PG）：價值 76（70／82），需求 ＋1.5。
  // 舊公式：A 81−2＝79、B 76＋5＝81，需求翻轉 5 分價值差、B 勝；
  // 新公式第 1 順位：A 81−1＝80、B 76＋1（＋1.5 夾為 ±1）＝77，價值勝者 A 勝。
  const viewA = {
    id: 'cand-A', position: 'SG', secondaryPositions: [], age: 19,
    estimatedOverall: 76, estimatedPotential: 86, overallRange: [71, 81],
  } as unknown as TeamProspectView;
  const viewB = {
    id: 'cand-B', position: 'PG', secondaryPositions: [], age: 19,
    estimatedOverall: 70, estimatedPotential: 82, overallRange: [65, 75],
  } as unknown as TeamProspectView;
  const aTop1 = aiPickScoreBreakdown(league, team, viewA, { pick: 1 });
  const bTop1 = aiPickScoreBreakdown(league, team, viewB, { pick: 1 });
  const bTop6 = aiPickScoreBreakdown(league, team, viewB, { pick: 6 });
  assert.equal(aTop1.value, 81);
  assert.equal(bTop1.value, 76);
  assert.equal(aTop1.needBonus, -1);
  assert.equal(bTop1.needBonus, 1.5);
  assert.equal(aTop1.adjustment, -1);
  assert.equal(bTop1.adjustment, 1, '前 5 順位微調夾在 ±1');
  assert.equal(bTop6.adjustment, 1.5, '第 6 順位微調夾在 ±2，＋1.5 不受夾');
  assert.equal(aTop1.scoreBeforeJitter, 80);
  assert.equal(bTop1.scoreBeforeJitter, 77);
  // 行為：狀元情境下 10 個種子皆選價值較高的 A（分差 3 分，抖動 sd 0.5 幾乎翻不轉）
  for (let seed = 1; seed <= 10; seed++) {
    const picked = aiPickForTeam(league, team, [viewA, viewB], new Set(), createRng(seed), { pick: 1 });
    assert.equal(picked, 'cand-A', `種子 ${seed} 狀元選了 ${picked}`);
  }
});

test('選秀日交易：換順位後持有者同步、之後選人歸新持有者', () => {
  const { league, state } = buildDraftReadyLeague();
  const slot1 = state.slots[0]!;
  const slot2 = state.slots[1]!;
  const holder1 = slot1.holderTeamId;
  const holder2 = slot2.holderTeamId;
  assert.notEqual(holder1, holder2);
  // 兩隊互換第 1、2 順位選秀權（當年選秀權互換）
  const proposal = {
    fromTeamId: holder1,
    toTeamId: holder2,
    fromPlayers: [],
    toPlayers: [],
    fromPicks: [slot1.pickId!],
    toPicks: [slot2.pickId!],
  };
  const res = applyDraftDayTrade(league, state, proposal, '2027-06-25');
  assert.equal(res.ok, true, res.violations.join('; '));
  assert.equal(state.slots[0]!.holderTeamId, holder2);
  assert.equal(state.slots[1]!.holderTeamId, holder1);
  // 選第 1 順位：歸新持有者
  const r = autoPickCurrent(league, state, createRng(9));
  assert.equal(r!.teamId, holder2);
});

test('runDraftPhase 全流程：60 順位、簽約、夏季聯賽、落選者進自由市場、歸檔', () => {
  const { league } = buildThirtyTeamLeague();
  // 階段 7：夏季聯賽只放符合資格者——合成名單球員須標為第二年球員才有資格
  // （舊版「年齡 ≤24」會放進所有人；新版見 isSummerLeagueEligible）。
  for (const p of league.players) p.draftYear = 2026;
  const out = runDraftPhase(league, createRng(2027));
  const { result } = out;
  assert.equal(result.year, 2027);
  assert.equal(result.results.length, 60);
  assert.equal(out.signedRound1, 30);
  assert.equal(out.signedRound2 + out.rightsHeld, 30);
  assert.ok(out.aiDraftDayTrades >= 0 && out.aiDraftDayTrades <= BALANCE.draft.aiDraftDayTradesMax);
  // 夏季聯賽：每隊 5 場、75 場比賽、有球員數據
  assert.equal(result.summerLeague.length > 0, true);
  assert.ok(result.summerLeague.every((l) => l.games >= 1 && l.games <= 5));
  // 落選者（10 人）進自由球員市場、標示落選新秀
  const undrafted = league.players.filter((p) => p.isUndraftedRookie);
  assert.equal(undrafted.length, 10);
  assert.ok(undrafted.every((p) => p.teamId === null && p.pool === 'freeAgent'));
  assert.equal(out.undraftedProspects.length, 10);
  // 首輪新秀皆有 4 年新秀合約在身、已進名單
  for (const r of result.results.filter((x) => x.round === 1)) {
    const player = findPlayer(league, `p-${r.prospectId}`)!;
    assert.ok(player);
    const contract = league.contracts.find((c) => c.playerId === player.id)!;
    assert.ok(contract);
    assert.equal(contract.type, 'rookieScale');
    assert.equal(contract.yearsRemaining, 4);
    assert.equal(player.draftRights, null);
  }
  // 歸檔：draftHistory 有本屆、prospects 已清空、階段回到休賽期
  assert.equal(league.draftHistory?.length, 1);
  assert.equal(league.draftHistory![0]!.year, 2027);
  assert.equal(league.prospects.length, 0);
  assert.equal(league.season.phase, 'offseason');
  assert.equal(league.draftState?.status, 'done');
  // 名單上限：AI 隊不超過休賽期 21 人
  for (const team of league.teams) {
    assert.ok(standardCountOf(team) <= BALANCE.salary.rosterMaxOffseason, `${team.id} 名單 ${standardCountOf(team)} 人`);
  }
  // 進度查詢：done
  const progress = getDraftProgress(league);
  assert.equal(progress.stage, 'done');
  assert.equal(progress.picksDone, 60);
  // 冪等：再跑一次回傳既有結果、不重複簽約
  const again = runDraftPhase(league, createRng(2027));
  assert.equal(again.result, result);
  assert.equal(league.draftHistory?.length, 1);
});

test('runDraftPhase：選秀結果與簽約權顯示不含真實值', () => {
  const { league } = buildThirtyTeamLeague();
  const out = runDraftPhase(league, createRng(2028));
  const json = JSON.stringify(out.result);
  // 以帶引號的完整鍵名檢查（避免 exposureLabel 這類合法標籤被子字串誤判）
  for (const leaked of ['"trueRatings"', '"truePotentialCeiling"', '"scoutBias"', '"exposure"', '"hiddenTraits"', '"scoutedRatings"', '"scoutError"']) {
    assert.ok(!json.includes(leaked), `歸檔選秀結果洩漏 ${leaked}`);
  }
  // 選秀結果的球員物件（Player.potential）為球探估計值（scoutedPotential），
  // 其來源即為估計值而非真實上限（估計值偶與真實上限同值屬巧合，故斷言來源）
  const drafted = out.draftedProspects;
  for (const p of drafted) {
    const player = findPlayer(league, `p-${p.id}`);
    if (!player) continue;
    assert.equal(player.potential, p.scoutedPotential);
  }
  // 球探視圖（玩家可見）不含真實值
  const probe = out.draftedProspects[0]!;
  const view = teamProspectView(probe, 'T01', league.draftScoutState ?? { grade: 'C', focusedProspectIds: [], daysToDraft: 0 });
  const viewJson = JSON.stringify(view);
  for (const leaked of ['"trueRatings"', '"truePotentialCeiling"', '"scoutBias"', '"exposure"', '"hiddenTraits"']) {
    assert.ok(!viewJson.includes(leaked), `球探視圖洩漏 ${leaked}`);
  }
});
