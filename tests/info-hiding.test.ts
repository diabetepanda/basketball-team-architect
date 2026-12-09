/** 階段 6 修正回合：資訊隱藏與浮點誤差測試。跑法：node --test tests/info-hiding.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import { generateDraftClass, trueOverallOf, prospectToPlayer } from '../src/lib/draftProspects.ts';
import {
  defaultScoutState,
  focusProspect,
  publicProspectView,
  ratingRangeHalfWidth,
  signedRookieAbilityView,
  sortProspectsByEstimate,
  teamProspectView,
  RATING_KEYS,
  type PublicProspectView,
} from '../src/lib/scouting.ts';
import { RATING_CATEGORIES } from '../src/lib/ratings.ts';
import { formatNumber, roundTo } from '../src/lib/format.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { findPlayer } from '../src/lib/personnelUtil.ts';
import { mkPlayer } from './phase4-helpers.ts';
import { buildThirtyTeamLeague } from './phase6-helpers.ts';
import type { DraftProspect, Ratings } from '../src/types.ts';

/** 玩家可見物件絕對不能出現的鍵（帶引號檢查，避免 exposureLabel 這類合法標籤誤判）。 */
const HIDDEN_KEYS = ['"trueRatings"', '"truePotentialCeiling"', '"scoutBias"', '"exposure"', '"hiddenTraits"', '"scoutError"', '"scoutedRatings"', '"scoutedPotential"'];

/** 選秀前玩家視圖允許的鍵（白名單：多一個或少一個都是錯）。 */
const VIEW_KEYS = new Set([
  'id', 'name', 'nameZh', 'position', 'secondaryPositions', 'age', 'heightCm', 'weightKg',
  'wingspanCm', 'standingReachCm', 'source', 'sourceTeam', 'archetype', 'draftYear',
  'projectedPick', 'estimatedOverall', 'overallRange', 'estimatedPotential', 'potentialRange',
  'estimatedRatingRanges', 'estimatedCategoryRanges', 'combine', 'collegeStats', 'scoutReport',
  'exposureLabel', 'focused', 'gradeLabel',
]);

const SCOUT = { grade: 'C' as const, focusedProspectIds: [], daysToDraft: 0 };

test('選秀前：細項 32 項與六大類只顯示整數區間，不給單一數字', () => {
  const { prospects } = generateDraftClass(2027, createRng(2027));
  const views = prospects.map((p) => publicProspectView(p, defaultScoutState()));
  assert.equal(views.length, 70);
  for (const v of views) {
    // 舊欄位已移除：視圖上沒有任何單一數字細項能力
    assert.ok(!('estimatedRatings' in v), '視圖不應再有 estimatedRatings（單一數字）');
    // 32 項皆為整數區間
    assert.equal(Object.keys(v.estimatedRatingRanges).length, 32);
    for (const k of RATING_KEYS) {
      const [lo, hi] = v.estimatedRatingRanges[k];
      assert.ok(Number.isInteger(lo) && Number.isInteger(hi), `${k} 區間端點須為整數`);
      assert.ok(lo <= hi, `${k} 區間下端應 ≤ 上端`);
      assert.ok(lo >= 25 && hi <= 99, `${k} 區間應在 25–99 內`);
    }
    // 六大類皆為整數區間
    assert.equal(Object.keys(v.estimatedCategoryRanges).length, 6);
    for (const cat of Object.keys(RATING_CATEGORIES) as Array<keyof typeof RATING_CATEGORIES>) {
      const [lo, hi] = v.estimatedCategoryRanges[cat];
      assert.ok(Number.isInteger(lo) && Number.isInteger(hi), `${cat} 區間端點須為整數`);
      assert.ok(lo <= hi, `${cat} 區間下端應 ≤ 上端`);
    }
    // 白名單：鍵集合恰好等於允許集合（不多不少，提示框／匯出只能用這些欄位）
    assert.deepEqual(new Set(Object.keys(v)), VIEW_KEYS);
    // JSON 不含任何真實值鍵
    const json = JSON.stringify(v);
    for (const leaked of HIDDEN_KEYS) assert.ok(!json.includes(leaked), `視圖洩漏 ${leaked}`);
  }
  // AI 視圖同形（多一個 teamId），同樣無單一數字細項
  const tv = teamProspectView(prospects[0]!, 'T01', defaultScoutState());
  assert.ok(!('estimatedRatings' in tv));
  assert.equal(Object.keys(tv.estimatedRatingRanges).length, 32);
  assert.equal(tv.teamId, 'T01');
});

test('選秀前：區間寬度隨球探誤差而變，不是固定寬度', () => {
  const { prospects } = generateDraftClass(2027, createRng(2027));
  const p = prospects[5]!;
  // 找一個中心遠離上下界的細項（避免夾取壓縮寬度），用它比較各種球探狀態
  const pickMidKey = (view: PublicProspectView): keyof Ratings => {
    for (const k of RATING_KEYS) {
      const [lo, hi] = view.estimatedRatingRanges[k];
      if (lo >= 40 && hi <= 90) return k;
    }
    throw new Error('找不到中心遠離邊界的細項');
  };
  const base = publicProspectView(p, { ...defaultScoutState(), daysToDraft: 0 });
  const key = pickMidKey(base);
  const width = (v: PublicProspectView) => v.estimatedRatingRanges[key][1] - v.estimatedRatingRanges[key][0];
  // 時間：選秀日（0 天）比季初（240 天）窄
  const early = publicProspectView(p, { ...defaultScoutState(), daysToDraft: 240 });
  const late = publicProspectView(p, { ...defaultScoutState(), daysToDraft: 0 });
  assert.ok(width(late) < width(early), `選秀日細項寬度 ${width(late)} 應小於季初 ${width(early)}`);
  // 重點觀察比不觀察窄
  const focusedState = focusProspect(defaultScoutState(), p.id);
  const focused = publicProspectView(p, { ...focusedState, daysToDraft: 0 });
  const unfocused = publicProspectView(p, { ...defaultScoutState(), daysToDraft: 0 });
  assert.ok(width(focused) < width(unfocused), `重點觀察寬度 ${width(focused)} 應小於未觀察 ${width(unfocused)}`);
  // 曝光：高曝光比低曝光窄（同一新秀、改曝光度複本）
  const lowExp: DraftProspect = { ...p, exposure: 0.15 };
  const highExp: DraftProspect = { ...p, exposure: 0.98 };
  const lowView = publicProspectView(lowExp, { ...defaultScoutState(), daysToDraft: 0 });
  const highView = publicProspectView(highExp, { ...defaultScoutState(), daysToDraft: 0 });
  assert.ok(width(highView) < width(lowView), `高曝光寬度 ${width(highView)} 應小於低曝光 ${width(lowView)}`);
  // 公式層：半寬隨誤差半寬單調變化
  assert.ok(ratingRangeHalfWidth(2) < ratingRangeHalfWidth(5));
  assert.ok(ratingRangeHalfWidth(5) < ratingRangeHalfWidth(8));
  // 全班：細項區間寬度有多種取值（非固定 ±N）
  const widths = new Set(viewsWidths(prospects, key));
  assert.ok(widths.size >= 3, `全班細項寬度應有多種，實測 ${[...widths]}`);
  // 六大類寬度同樣隨誤差而變
  const catWidth = (v: PublicProspectView) => v.estimatedCategoryRanges.scoring[1] - v.estimatedCategoryRanges.scoring[0];
  assert.ok(catWidth(late) < catWidth(early), '六大類寬度亦應隨時間縮小');
  assert.ok(catWidth(focused) < catWidth(unfocused), '六大類寬度亦應隨重點觀察縮小');

  function viewsWidths(ps: DraftProspect[], k: keyof Ratings): number[] {
    return ps.map((x) => {
      const v = publicProspectView(x, defaultScoutState());
      return v.estimatedRatingRanges[k][1] - v.estimatedRatingRanges[k][0];
    });
  }
});

test('漏洞：區間端點推不出真實值（同一區間、多個真實值；端點偏移量多種）', () => {
  // 三屆選秀班，逐項檢查：同一顯示區間對應多個不同真實值＝無法區分。
  // 口徑：逐（新秀、細項）計——顯示區間與另一名真實值不同的新秀完全相同者，
  // 視為「躲在人群裡」，其真實值無法由區間推出。實測約 52%。
  let indistinguishableGroups = 0;
  let totalGroups = 0;
  let hidden = 0;
  let total = 0;
  const lowOffsets = new Set<number>();
  const highOffsets = new Set<number>();
  for (const seed of [2027, 2028, 2029]) {
    const { prospects } = generateDraftClass(2027, createRng(seed));
    for (const k of RATING_KEYS) {
      const byRange = new Map<string, Set<number>>();
      for (const p of prospects) {
        const v = publicProspectView(p, defaultScoutState());
        const [lo, hi] = v.estimatedRatingRanges[k];
        const key = `${lo},${hi}`;
        const set = byRange.get(key) ?? new Set<number>();
        set.add(p.trueRatings[k]);
        byRange.set(key, set);
        lowOffsets.add(lo - p.trueRatings[k]);
        highOffsets.add(hi - p.trueRatings[k]);
      }
      for (const set of byRange.values()) {
        totalGroups += 1;
        if (set.size >= 2) indistinguishableGroups += 1;
      }
      for (const p of prospects) {
        total += 1;
        const v = publicProspectView(p, defaultScoutState());
        const [lo, hi] = v.estimatedRatingRanges[k];
        if (byRange.get(`${lo},${hi}`)!.size >= 2) hidden += 1;
      }
    }
  }
  assert.ok(totalGroups > 0);
  assert.ok(indistinguishableGroups >= 1000, `不可區分分組僅 ${indistinguishableGroups} 組（應 ≥1000）`);
  assert.ok(
    hidden / total > 0.45,
    `躲在人群裡的顯示僅 ${hidden}/${total}（${((hidden / total) * 100).toFixed(1)}%，應 >45%）`,
  );
  // 端點與真實值的偏移量有多種取值（不是「真實值 ± 固定數」）
  assert.ok(lowOffsets.size >= 5, `下端偏移量僅 ${lowOffsets.size} 種`);
  assert.ok(highOffsets.size >= 5, `上端偏移量僅 ${highOffsets.size} 種`);
  // 哨兵：真實能力全 70、偏差 ＋6 的新秀，細項區間中心明顯高於真實值
  const { prospects } = generateDraftClass(2027, createRng(2027));
  const base = prospects.find((x) => x.projectedPick === 30)!;
  const uniform70 = Object.fromEntries(RATING_KEYS.map((k) => [k, 70])) as Ratings;
  const sentinel: DraftProspect = { ...base, scoutBias: 6, exposure: 1, trueRatings: uniform70 };
  const view = publicProspectView(sentinel, { ...defaultScoutState(), daysToDraft: 0 });
  for (const k of RATING_KEYS) {
    const [lo, hi] = view.estimatedRatingRanges[k];
    const center = (lo + hi) / 2;
    assert.ok(center > 70, `${k} 高估哨兵區間中心 ${center} 應高於真實值 70`);
  }
});

test('漏洞：排序穩定、同估計值不洩漏真實順位', () => {
  const { prospects } = generateDraftClass(2027, createRng(2027));
  const views = prospects.map((p) => publicProspectView(p, defaultScoutState()));
  // 多次排序結果完全一致
  const once = sortProspectsByEstimate(views).map((v) => v.id);
  const twice = sortProspectsByEstimate(views).map((v) => v.id);
  assert.deepEqual(twice, once, '重複排序應完全一致');
  // 輸入順序打亂也不影響結果（排序只看估計值＋id）
  const shuffled = [...views].reverse();
  const fromShuffled = sortProspectsByEstimate(shuffled).map((v) => v.id);
  assert.deepEqual(fromShuffled, once, '輸入順序不應影響排序結果');
  // 同估計 Overall＋同估計潛力：以 id 為決勝（與真實值無關）
  const a: PublicProspectView = { ...views[0]!, id: 'draft-2027-aaa', estimatedOverall: 70, estimatedPotential: 80 };
  const b: PublicProspectView = { ...views[1]!, id: 'draft-2027-bbb', estimatedOverall: 70, estimatedPotential: 80 };
  assert.deepEqual(sortProspectsByEstimate([b, a]).map((v) => v.id), ['draft-2027-aaa', 'draft-2027-bbb']);
  assert.deepEqual(sortProspectsByEstimate([a, b]).map((v) => v.id), ['draft-2027-aaa', 'draft-2027-bbb']);
  // 排序輸出 JSON 不含真實值鍵
  const json = JSON.stringify(sortProspectsByEstimate(views));
  for (const leaked of HIDDEN_KEYS) assert.ok(!json.includes(leaked), `排序輸出洩漏 ${leaked}`);
});

test('選秀後：簽約新秀視圖當前能力照實顯示、潛力只給估計值加範圍', () => {
  const { league } = buildThirtyTeamLeague();
  const out = runDraftPhase(league, createRng(2028));
  const drafted = out.draftedProspects;
  assert.ok(drafted.length >= 55, `選中人數 ${drafted.length} 應 ≥55`);
  let checked = 0;
  let aiChecked = 0;
  for (const p of drafted) {
    const player = findPlayer(league, `p-${p.id}`);
    if (!player) continue;
    const view = signedRookieAbilityView(player);
    // 潛力：中心＝Player.potential（球探估計），區間含中心；來源為選秀班快照
    assert.equal(view.estimatedPotential, player.potential);
    assert.ok(view.potentialRange[0] <= view.estimatedPotential && view.estimatedPotential <= view.potentialRange[1]);
    assert.equal(view.potentialSource, 'stored');
    // 潛力區間絕不是真實上限：全班沒有任何一人的區間上下端同時等於真實上限
    assert.ok(!(view.potentialRange[0] === p.truePotentialCeiling && view.potentialRange[1] === p.truePotentialCeiling));
    // 當前能力照實顯示：細項＝球員物件真實值、Overall＝真實 Overall
    assert.equal(view.overall, player.overall);
    assert.equal(view.overall, trueOverallOf(p));
    for (const k of RATING_KEYS) assert.equal(view.ratings[k], player.ratings[k]);
    // 六大類＝真實細項平均（四捨五入）
    const scoringKeys = RATING_CATEGORIES.scoring.keys;
    const mean = scoringKeys.reduce((s, k) => s + player.ratings[k], 0) / scoringKeys.length;
    assert.equal(view.categoryRatings.scoring, Math.round(mean));
    // JSON 不含真實潛力
    const json = JSON.stringify(view);
    assert.ok(!json.includes('"truePotentialCeiling"'), '簽約後視圖洩漏真實潛力');
    assert.ok(!json.includes('"trueRatings"'), '簽約後視圖洩漏 trueRatings 鍵');
    checked += 1;
    if (player.teamId !== league.userTeamId) aiChecked += 1;
  }
  assert.ok(checked >= 55, `簽約新秀檢查僅 ${checked} 人`);
  assert.ok(aiChecked >= 50, `AI 球隊新秀檢查僅 ${aiChecked} 人（AI 新秀須用同一函式）`);
  // 潛力估計與真實上限的偏移量有多種取值（不是固定公式可反推）
  const potOffsets = new Set(drafted.map((p) => {
    const player = findPlayer(league, `p-${p.id}`)!;
    return signedRookieAbilityView(player).estimatedPotential - p.truePotentialCeiling;
  }));
  assert.ok(potOffsets.size >= 5, `潛力估計偏移量僅 ${potOffsets.size} 種`);
  // 落選新秀（自由球員池）同樣：潛力只給估計＋範圍
  const undrafted = league.players.filter((pl) => pl.isUndraftedRookie);
  assert.ok(undrafted.length >= 5, `落選新秀僅 ${undrafted.length} 人`);
  for (const pl of undrafted) {
    const view = signedRookieAbilityView(pl);
    assert.equal(view.estimatedPotential, pl.potential);
    assert.equal(view.potentialSource, 'stored');
    assert.ok(!JSON.stringify(view).includes('"truePotentialCeiling"'));
  }
  // 夏季聯賽場均為 1 位小數乾淨值（浮點誤差不應出現在夏季聯賽數據）
  for (const line of out.result.summerLeague) {
    for (const v of [line.ppg, line.rpg, line.apg]) {
      assert.ok(roundTo(v, 1) === v, `夏季聯賽場均 ${v} 不是 1 位小數乾淨值`);
    }
  }
});

test('選秀後：無潛力區間者（老球員／舊存檔）用預設區間，仍不顯示真實潛力', () => {
  const vet = mkPlayer('vet-1', 'T1', { overall: 85, age: 30 });
  assert.equal(vet.potentialRange, undefined);
  const view = signedRookieAbilityView(vet);
  assert.equal(view.potentialSource, 'default');
  assert.equal(view.estimatedPotential, vet.potential);
  // 預設半寬＝C 級基準 5.0 × 1.2＝6（與 scouting.ts 同一公式）
  assert.deepEqual(view.potentialRange, [
    Math.max(40, vet.potential - 6),
    Math.min(99, vet.potential + 6),
  ]);
  assert.ok(!JSON.stringify(view).includes('"truePotentialCeiling"'));
  // prospectToPlayer 產出的新秀必帶 stored 區間
  const { prospects } = generateDraftClass(2027, createRng(2027));
  const rookie = prospectToPlayer(prospects[0]!, { teamId: 'T01', pick: 1, playerId: 'p-test', date: '2027-06-25' });
  assert.ok(rookie.potentialRange);
  const rview = signedRookieAbilityView(rookie);
  assert.equal(rview.potentialSource, 'stored');
  assert.equal(rview.estimatedPotential, prospects[0]!.scoutedPotential);
});

test('浮點誤差：生成數值皆為乾淨小數、顯示格式化統一', () => {
  // 根因驗證：舊寫法 round1(x*10)/10 會產出長小數，新寫法 roundTo(x,2) 不會
  assert.equal(roundTo(15.6799, 2), 15.68);
  assert.equal(JSON.stringify(roundTo(15.6799, 2)), '15.68');
  assert.equal(roundTo(11.7099, 2), 11.71);
  assert.equal(JSON.stringify(roundTo(11.7099, 2)), '11.71');
  // 顯示格式化：固定小數位、乾淨字串
  assert.equal(formatNumber(15.68, 1), '15.7');
  assert.equal(formatNumber(11.71, 2), '11.71');
  assert.equal(formatNumber(0.456, 3), '0.456');
  assert.equal(formatNumber(392 / 25, 1), '15.7'); // 原始比率（排行榜用）顯示時再格式化
  assert.equal(formatNumber(1234 / 82, 1), '15.0');
  // 生成數據：多個種子，體測／學院統計／球探偏差皆為 2 位小數乾淨值
  for (const seed of [1, 2027, 2028, 5555]) {
    const { prospects } = generateDraftClass(2027, createRng(seed));
    for (const p of prospects) {
      for (const v of [p.combine.sprintSec!, p.combine.agilitySec!, p.combine.bodyFatPct!]) {
        assert.equal(roundTo(v, 2), v, `體測值 ${v} 不是 2 位小數乾淨值`);
        assert.ok(!/\.\d{3,}/.test(String(v)), `體測值字串 ${v} 含長小數`);
      }
      const s = p.collegeStats!;
      for (const v of [s.ppg, s.rpg, s.apg]) {
        assert.equal(roundTo(v, 2), v, `學院場均 ${v} 不是 2 位小數乾淨值`);
        assert.ok(!/\.\d{3,}/.test(String(v)), `學院場均字串 ${v} 含長小數`);
      }
      assert.equal(roundTo(p.scoutBias, 2), p.scoutBias, `球探偏差 ${p.scoutBias} 不是 2 位小數乾淨值`);
      assert.equal(roundTo(p.scoutError, 2), p.scoutError, `球探誤差 ${p.scoutError} 不是 2 位小數乾淨值`);
      assert.equal(roundTo(p.exposure, 2), p.exposure, `曝光度 ${p.exposure} 不是 2 位小數乾淨值`);
    }
  }
  // 視圖區間端點皆為整數（小數點不洩漏）
  const { prospects } = generateDraftClass(2027, createRng(2027));
  for (const p of prospects) {
    const v = publicProspectView(p, SCOUT);
    for (const k of RATING_KEYS) {
      assert.ok(Number.isInteger(v.estimatedRatingRanges[k][0]));
      assert.ok(Number.isInteger(v.estimatedRatingRanges[k][1]));
    }
  }
  void BALANCE;
});
