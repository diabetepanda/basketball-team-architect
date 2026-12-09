/** 階段 6 單元測試：球探評估與資訊隱藏。跑法：node --test tests/scouting.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { generateDraftClass, trueOverallOf } from '../src/lib/draftProspects.ts';
import {
  defaultScoutState,
  estimateHalfWidth,
  estimateProspect,
  exposureLabelOf,
  focusProspect,
  gradeLabelOf,
  publicProspectView,
  RATING_KEYS,
  sortProspectsByEstimate,
  teamBiasFor,
  teamProspectView,
  unfocusProspect,
  type PublicProspectView,
} from '../src/lib/scouting.ts';
import type { DraftProspect, ScoutState } from '../src/types.ts';

function class2027() {
  return generateDraftClass(2027, createRng(2027)).prospects;
}

/** 遞迴收集物件所有 key（含巢狀）。 */
function allKeys(v: unknown, out = new Set<string>()): Set<string> {
  if (v && typeof v === 'object') {
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      out.add(k);
      allKeys(val, out);
    }
  }
  return out;
}

test('誤差半寬：等級越好越小、曝光越高越小、越接近選秀越小、重點觀察更小', () => {
  // 等級
  assert.ok(estimateHalfWidth('A', 0.7, 0, false) < estimateHalfWidth('C', 0.7, 0, false));
  assert.ok(estimateHalfWidth('C', 0.7, 0, false) < estimateHalfWidth('F', 0.7, 0, false));
  // C 級、曝光 0.7、選秀日：5.0 × (1.6−0.8×0.7) × 1.0 ＝ 5.2
  assert.ok(Math.abs(estimateHalfWidth('C', 0.7, 0, false) - 5.2) < 1e-9);
  // 曝光
  assert.ok(estimateHalfWidth('C', 1.0, 0, false) < estimateHalfWidth('C', 0.2, 0, false));
  // 時間
  assert.ok(estimateHalfWidth('C', 0.7, 0, false) < estimateHalfWidth('C', 0.7, 240, false));
  assert.ok(estimateHalfWidth('C', 0.7, 30, false) < estimateHalfWidth('C', 0.7, 200, false));
  // 重點觀察：×0.55
  assert.equal(
    estimateHalfWidth('C', 0.7, 100, true),
    estimateHalfWidth('C', 0.7, 100, false) * BALANCE.draft.scout.focusFactor,
  );
});

test('系統性偏差：同一新秀多次評估方向一致；全班有高估也有低估', () => {
  const prospects = class2027();
  // 強制偏差 ±5 的複本：三個時間點的估計皆在偏差方向
  const base = prospects[0];
  for (const bias of [5, -5]) {
    const p: DraftProspect = { ...base, scoutBias: bias };
    const diffs = [240, 120, 30].map((days) => {
      const est = estimateProspect(p, {
        bias, seedKey: `player:${p.id}`, grade: 'C', daysToDraft: days, focused: false,
      });
      return est.overall - trueOverallOf(p);
    });
    for (const d of diffs) {
      assert.ok(Math.sign(d) === Math.sign(bias), `bias ${bias} diff ${d}`);
      assert.ok(Math.abs(d) >= 2, `|diff| ${d} 應 ≥2（偏差 5、抖動 sd 約 1）`);
    }
  }
  // 全班：高估（bias ≥2）與低估（bias ≤−2）人數皆 >0
  const over = prospects.filter((p) => p.scoutBias >= 2).length;
  const under = prospects.filter((p) => p.scoutBias <= -2).length;
  assert.ok(over > 0, '應有被高估者');
  assert.ok(under > 0, '應有被低估者');
  assert.ok(over + under < prospects.length, '應有大致準確者');
});

test('玩家可見視圖：不含任何隱藏欄位與真實值', () => {
  const prospects = class2027();
  const state = defaultScoutState();
  const hiddenKeys = ['trueRatings', 'truePotentialCeiling', 'hiddenTraits', 'scoutBias', 'exposure', 'scoutError', 'dataSource'];
  // 估計值是帶雜訊的數字，個別會偶爾等於真實值（約 12% 機率），那不是洩漏；
  // 保證的是：視圖不含真實值欄位、且大多數估計值偏離真實值。
  let estEqualTrue = 0;
  let potEqualCeiling = 0;
  // 區間端點與真實值的差應有多種取值（不是「真實值 ± 固定數」的可反推關係）
  const lowOffsets = new Set<number>();
  for (const p of prospects) {
    const view = publicProspectView(p, state);
    const keys = allKeys(view);
    for (const k of hiddenKeys) assert.ok(!keys.has(k), `視圖不應含 ${k}`);
    const trueOvr = trueOverallOf(p);
    if (view.estimatedOverall === trueOvr) estEqualTrue++;
    if (view.estimatedPotential === p.truePotentialCeiling) potEqualCeiling++;
    lowOffsets.add(view.overallRange[0] - trueOvr);
    // 區間端點為整數
    assert.ok(Number.isInteger(view.overallRange[0]) && Number.isInteger(view.overallRange[1]));
    assert.ok(Number.isInteger(view.potentialRange[0]) && Number.isInteger(view.potentialRange[1]));
    // 衍生分級只依估計值
    assert.equal(view.gradeLabel, gradeLabelOf(view.estimatedOverall));
    assert.equal(view.exposureLabel, exposureLabelOf(p.exposure));
    // 結構：視圖 JSON 不含隱藏欄位名
    const json = JSON.stringify(view);
    for (const k of hiddenKeys) assert.ok(!json.includes(`"${k}"`), `JSON 不應含 "${k}"`);
  }
  assert.ok(estEqualTrue / prospects.length < 0.35, `估計值等於真實值比例 ${estEqualTrue}/${prospects.length} 應 <35%`);
  assert.ok(potEqualCeiling / prospects.length < 0.35, `估計潛力等於上限比例 ${potEqualCeiling}/${prospects.length} 應 <35%`);
  assert.ok(lowOffsets.size > 1, `區間下端與真實值的差應有多種，實測 ${[...lowOffsets]}`);
  // 全班區間寬度有多種（非固定 ±N）
  const widths = new Set(prospects.map((p) => {
    const v = publicProspectView(p, state);
    return v.overallRange[1] - v.overallRange[0];
  }));
  assert.ok(widths.size > 1, `區間寬度應有多種，實測 ${[...widths]}`);
});

test('哨兵值檢查：視圖字串不出現真實 OVR／潛力上限的欄位編碼', () => {
  // 構造哨兵新秀：真實能力值全 70（Overall ＝ 80，可算出）、潛力上限 88、
  // 偏差強制 ＋6、曝光 1、選秀日當天；視圖不得以任何欄位名洩漏真實值，
  // 且估計值須明顯偏離真實值（偏差 ＋6、抖動 sd 約 1）。
  const prospects = class2027();
  const base = prospects.find((p) => p.projectedPick === 30)!;
  const uniform70 = Object.fromEntries(
    RATING_KEYS.map((k) => [k, 70]),
  ) as DraftProspect['trueRatings'];
  const sentinel: DraftProspect = {
    ...base, scoutBias: 6, truePotentialCeiling: 88, exposure: 1, trueRatings: uniform70,
  };
  const trueOvr = trueOverallOf(sentinel);
  assert.equal(trueOvr, 80);
  const view = publicProspectView(sentinel, { ...defaultScoutState(), daysToDraft: 0 });
  const json = JSON.stringify(view);
  assert.ok(!json.includes('"trueRatings"'));
  assert.ok(!json.includes('"truePotentialCeiling"'));
  assert.ok(!json.includes('"hiddenTraits"'));
  assert.ok(!json.includes('"scoutBias"'));
  // 估計值明顯高於真實值（偏差 ＋6，抖動 sd 約 1）
  assert.ok(view.estimatedOverall - trueOvr >= 3, `est ${view.estimatedOverall} vs true ${trueOvr}`);
  assert.ok(view.estimatedPotential - 88 >= 3, `estPot ${view.estimatedPotential} vs ceiling 88`);
  // 區間不是「真實值 ± 固定數」（此哨兵的半寬為 4，點估計約 86，區間約 [82, 90]）
  assert.ok(!(view.overallRange[0] === trueOvr - 5 && view.overallRange[1] === trueOvr + 5));
  assert.ok(view.overallRange[0] > trueOvr, '高估哨兵的區間下端應高於真實值');
});

test('排序只用估計值：真實順序與估計順序相反時仍以估計值為準', () => {
  const prospects = class2027();
  // 合成對照組：強者真實能力全 60（Overall 69）、弱者全 55（Overall 60），差距 9 分；
  // 強制反向偏差：強者被低估 −6、弱者被高估 ＋6 → 估計值反轉（約 63 vs 66）。
  const uniform = (v: number) =>
    Object.fromEntries(RATING_KEYS.map((k) => [k, v])) as DraftProspect['trueRatings'];
  const strong: DraftProspect = { ...prospects[0], trueRatings: uniform(60), scoutBias: -6, exposure: 1 };
  const weak: DraftProspect = { ...prospects[1], trueRatings: uniform(55), scoutBias: 6, exposure: 1 };
  assert.equal(trueOverallOf(strong), 69);
  assert.equal(trueOverallOf(weak), 60);
  assert.ok(trueOverallOf(strong) > trueOverallOf(weak));
  const state = { ...defaultScoutState(), daysToDraft: 0 };
  const strongView = publicProspectView(strong, state);
  const weakView = publicProspectView(weak, state);
  assert.ok(weakView.estimatedOverall > strongView.estimatedOverall,
    `弱者估計 ${weakView.estimatedOverall} 應高於強者估計 ${strongView.estimatedOverall}`);
  const sorted = sortProspectsByEstimate([strongView, weakView]);
  assert.equal(sorted[0].id, weakView.id, '排序應以估計值為準');
  // 全班排序：估計值遞減
  const views = prospects.map((p) => publicProspectView(p, defaultScoutState()));
  const sortedAll = sortProspectsByEstimate(views);
  for (let i = 1; i < sortedAll.length; i++) {
    assert.ok(sortedAll[i - 1].estimatedOverall >= sortedAll[i].estimatedOverall);
  }
  // 排序不動原陣列
  assert.notEqual(sortedAll, views);
});

test('AI 球隊視圖：各隊偏差不同、與玩家視圖不同、看不到真實值', () => {
  const prospects = class2027();
  const state = defaultScoutState();
  // 同一隊同一新秀偏差固定
  assert.equal(teamBiasFor('LAL', prospects[0].id), teamBiasFor('LAL', prospects[0].id));
  // 不同隊偏差多數不同
  let diffTeams = 0;
  for (const p of prospects.slice(0, 20)) {
    if (teamBiasFor('LAL', p.id) !== teamBiasFor('BOS', p.id)) diffTeams++;
  }
  assert.ok(diffTeams > 10, `兩隊偏差應多數不同，實測 ${diffTeams}/20`);
  // AI 視圖與玩家視圖至少在部分新秀上有差異
  let diffViews = 0;
  for (const p of prospects) {
    const pv = publicProspectView(p, state);
    const tv = teamProspectView(p, 'LAL', state);
    if (pv.estimatedOverall !== tv.estimatedOverall) diffViews++;
    assert.equal(tv.teamId, 'LAL');
    assert.ok(!allKeys(tv).has('trueRatings'));
    assert.ok(!allKeys(tv).has('scoutBias'));
  }
  assert.ok(diffViews > 0, 'AI 視圖應與玩家視圖有差異');
  // AI 視圖同樣可排序（共用視圖型別）
  const teamViews: PublicProspectView[] = prospects.map((p) => teamProspectView(p, 'LAL', state));
  const sorted = sortProspectsByEstimate(teamViews);
  assert.ok(sorted[0].estimatedOverall >= sorted[sorted.length - 1].estimatedOverall);
});

test('重點觀察：名額上限 10、被觀察者誤差更小、可取消', () => {
  const prospects = class2027();
  let state: ScoutState = defaultScoutState();
  for (let i = 0; i < 12; i++) {
    state = focusProspect(state, prospects[i].id);
  }
  assert.equal(state.focusedProspectIds.length, BALANCE.draft.scout.focusSlots);
  // 重點觀察者視圖標 focused、且誤差半寬更小
  const focusedId = state.focusedProspectIds[0];
  const p = prospects.find((x) => x.id === focusedId)!;
  const focusedView = publicProspectView(p, state);
  assert.equal(focusedView.focused, true);
  const unfocusedView = publicProspectView(p, unfocusProspect(state, focusedId));
  assert.equal(unfocusedView.focused, false);
  const focusedWidth = focusedView.overallRange[1] - focusedView.overallRange[0];
  const unfocusedWidth = unfocusedView.overallRange[1] - unfocusedView.overallRange[0];
  assert.ok(focusedWidth < unfocusedWidth, `重點觀察區間 ${focusedWidth} 應小於 ${unfocusedWidth}`);
  // 取消後可再加入新人
  state = unfocusProspect(state, focusedId);
  assert.equal(state.focusedProspectIds.length, 9);
  state = focusProspect(state, prospects[11].id);
  assert.equal(state.focusedProspectIds.length, 10);
  assert.ok(state.focusedProspectIds.includes(prospects[11].id));
  // 重複 focus 不重複加入
  const len = state.focusedProspectIds.length;
  state = focusProspect(state, prospects[11].id);
  assert.equal(state.focusedProspectIds.length, len);
});

test('時間效應：越接近選秀，同一新秀的估計區間越窄', () => {
  const prospects = class2027();
  const p = prospects[5];
  const early = publicProspectView(p, { ...defaultScoutState(), daysToDraft: 240 });
  const late = publicProspectView(p, { ...defaultScoutState(), daysToDraft: 0 });
  const earlyWidth = early.overallRange[1] - early.overallRange[0];
  const lateWidth = late.overallRange[1] - late.overallRange[0];
  assert.ok(lateWidth < earlyWidth, `選秀日區間 ${lateWidth} 應小於季初 ${earlyWidth}`);
});
