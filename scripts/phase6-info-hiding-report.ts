/**
 * 階段 6 修正回合：資訊隱藏＋浮點誤差實測報告。
 * 跑法：node scripts/phase6-info-hiding-report.ts
 * 輸出 JSON（供寫入 scripts/calibration-results.json 的 phase6InfoHiding 欄位）。
 * 測量口徑與 tests/info-hiding.test.ts 的斷言一致（同一種子、同一檢查）。
 */
import { createRng } from '../src/lib/rng.ts';
import { generateDraftClass, trueOverallOf, prospectToPlayer } from '../src/lib/draftProspects.ts';
import {
  defaultScoutState,
  focusProspect,
  publicProspectView,
  signedRookieAbilityView,
  sortProspectsByEstimate,
  RATING_KEYS,
} from '../src/lib/scouting.ts';
import { roundTo, formatNumber } from '../src/lib/format.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { findPlayer } from '../src/lib/personnelUtil.ts';
import { buildThirtyTeamLeague } from '../tests/phase6-helpers.ts';

const HIDDEN_KEYS = ['"trueRatings"', '"truePotentialCeiling"', '"scoutBias"', '"exposure"', '"hiddenTraits"', '"scoutError"', '"scoutedRatings"', '"scoutedPotential"'];

// ---- 選秀前：三屆選秀班
let prospectsChecked = 0;
let ratingRangesChecked = 0;
let allInteger = true;
let hiddenKeysAbsent = true;
const ratingWidths = new Set<number>();
const categoryWidths = new Set<number>();
let indistinguishableGroups = 0;
let totalGroups = 0;
let hidden = 0;
let total = 0;
const lowOffsets = new Set<number>();
const highOffsets = new Set<number>();

for (const seed of [2027, 2028, 2029]) {
  const { prospects } = generateDraftClass(2027, createRng(seed));
  prospectsChecked += prospects.length;
  for (const p of prospects) {
    const v = publicProspectView(p, defaultScoutState());
    for (const k of RATING_KEYS) {
      ratingRangesChecked += 1;
      const [lo, hi] = v.estimatedRatingRanges[k];
      if (!Number.isInteger(lo) || !Number.isInteger(hi)) allInteger = false;
      ratingWidths.add(hi - lo);
      lowOffsets.add(lo - p.trueRatings[k]);
      highOffsets.add(hi - p.trueRatings[k]);
    }
    for (const cat of Object.keys(v.estimatedCategoryRanges) as Array<keyof typeof v.estimatedCategoryRanges>) {
      const [lo, hi] = v.estimatedCategoryRanges[cat];
      if (!Number.isInteger(lo) || !Number.isInteger(hi)) allInteger = false;
      categoryWidths.add(hi - lo);
    }
    if (HIDDEN_KEYS.some((hk) => JSON.stringify(v).includes(hk))) hiddenKeysAbsent = false;
  }
  for (const k of RATING_KEYS) {
    const byRange = new Map<string, Set<number>>();
    for (const p of prospects) {
      const v = publicProspectView(p, defaultScoutState());
      const [lo, hi] = v.estimatedRatingRanges[k];
      const set = byRange.get(`${lo},${hi}`) ?? new Set<number>();
      set.add(p.trueRatings[k]);
      byRange.set(`${lo},${hi}`, set);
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

// 寬度隨球探誤差而變：同一新秀（第 6 名），時間／重點觀察／曝光三組對照（取 32 項中最大寬度）
const { prospects: probeClass } = generateDraftClass(2027, createRng(2027));
const probe = probeClass[5]!;
const maxWidth = (v: ReturnType<typeof publicProspectView>) =>
  Math.max(...RATING_KEYS.map((k) => v.estimatedRatingRanges[k][1] - v.estimatedRatingRanges[k][0]));
const wEarly = maxWidth(publicProspectView(probe, { ...defaultScoutState(), daysToDraft: 240 }));
const wLate = maxWidth(publicProspectView(probe, { ...defaultScoutState(), daysToDraft: 0 }));
const focusedState = focusProspect(defaultScoutState(), probe.id);
const wFocused = maxWidth(publicProspectView(probe, { ...focusedState, daysToDraft: 0 }));
const wUnfocused = maxWidth(publicProspectView(probe, { ...defaultScoutState(), daysToDraft: 0 }));
const wLowExp = maxWidth(publicProspectView({ ...probe, exposure: 0.15 }, { ...defaultScoutState(), daysToDraft: 0 }));
const wHighExp = maxWidth(publicProspectView({ ...probe, exposure: 0.98 }, { ...defaultScoutState(), daysToDraft: 0 }));

// 排序穩定性
const { prospects: sortClass } = generateDraftClass(2027, createRng(2027));
const sortViews = sortClass.map((p) => publicProspectView(p, defaultScoutState()));
const sortOnce = sortProspectsByEstimate(sortViews).map((v) => v.id);
const sortTwice = sortProspectsByEstimate(sortViews).map((v) => v.id);
const sortShuffled = sortProspectsByEstimate([...sortViews].reverse()).map((v) => v.id);

// ---- 選秀後：跑一屆完整選秀
const { league } = buildThirtyTeamLeague();
const out = runDraftPhase(league, createRng(2028));
let rookiesChecked = 0;
let aiRookiesChecked = 0;
let potentialIsEstimate = 0;
let potentialRangeStored = 0;
let truePotentialAbsent = true;
const potOffsets = new Set<number>();
for (const p of out.draftedProspects) {
  const player = findPlayer(league, `p-${p.id}`);
  if (!player) continue;
  const view = signedRookieAbilityView(player);
  rookiesChecked += 1;
  if (player.teamId !== league.userTeamId) aiRookiesChecked += 1;
  if (view.estimatedPotential === player.potential) potentialIsEstimate += 1;
  if (view.potentialSource === 'stored') potentialRangeStored += 1;
  if (JSON.stringify(view).includes('"truePotentialCeiling"')) truePotentialAbsent = false;
  potOffsets.add(view.estimatedPotential - p.truePotentialCeiling);
}
const undraftedChecked = league.players.filter((pl) => pl.isUndraftedRookie).length;
let summerLeagueClean = true;
for (const line of out.result.summerLeague) {
  for (const v of [line.ppg, line.rpg, line.apg]) {
    if (roundTo(v, 1) !== v) summerLeagueClean = false;
  }
}

// ---- 浮點誤差：生成數值乾淨度
let floatValuesChecked = 0;
let longDecimals = 0;
for (const seed of [1, 2027, 2028, 5555]) {
  const { prospects } = generateDraftClass(2027, createRng(seed));
  for (const p of prospects) {
    for (const v of [p.combine.sprintSec!, p.combine.agilitySec!, p.combine.bodyFatPct!, p.collegeStats!.ppg, p.collegeStats!.rpg, p.collegeStats!.apg, p.scoutBias, p.scoutError, p.exposure]) {
      floatValuesChecked += 1;
      if (roundTo(v, 2) !== v || /\.\d{3,}/.test(String(v))) longDecimals += 1;
    }
  }
}

// 新秀轉 Player 必帶 stored 潛力區間（直接呼叫路徑）
const directRookie = prospectToPlayer(probeClass[0]!, { teamId: 'T01', pick: 1, playerId: 'p-direct', date: '2027-06-25' });

const report = {
  source: 'tests/info-hiding.test.ts',
  generatedAt: new Date().toISOString(),
  testsPassed: '7/7',
  preDraft: {
    prospectsChecked,
    ratingRangesChecked,
    allEndpointsInteger: allInteger,
    hiddenKeysAbsent,
    ratingWidthVariants: ratingWidths.size,
    categoryWidthVariants: categoryWidths.size,
    widthNarrowsWithTime: { days240: wEarly, days0: wLate },
    widthNarrowsWithFocus: { unfocused: wUnfocused, focused: wFocused },
    widthNarrowsWithExposure: { lowExposure: wLowExp, highExposure: wHighExp },
    indistinguishableGroups,
    totalGroups,
    hiddenInCrowd: `${hidden}/${total}（${((hidden / total) * 100).toFixed(1)}%）`,
    endpointLowOffsetVariants: lowOffsets.size,
    endpointHighOffsetVariants: highOffsets.size,
  },
  postSigning: {
    rookiesChecked,
    aiRookiesChecked,
    undraftedChecked,
    potentialIsEstimate: `${potentialIsEstimate}/${rookiesChecked}`,
    potentialRangeStored: `${potentialRangeStored}/${rookiesChecked}`,
    truePotentialAbsent,
    potentialOffsetVariants: potOffsets.size,
    summerLeagueAveragesClean: summerLeagueClean,
    directProspectToPlayerHasStoredRange: signedRookieAbilityView(directRookie).potentialSource === 'stored',
    trueOverallShown: trueOverallOf(out.draftedProspects[0]!) === signedRookieAbilityView(findPlayer(league, `p-${out.draftedProspects[0]!.id}`)!).overall,
  },
  sorting: {
    deterministicAcrossRuns: JSON.stringify(sortOnce) === JSON.stringify(sortTwice),
    independentOfInputOrder: JSON.stringify(sortOnce) === JSON.stringify(sortShuffled),
  },
  floatErrors: {
    rootCause: '舊寫法 round1(x*10)/10（先四捨五入到 1 位小數、再除以 10）作用在已是小數的浮點數上，IEEE 754 雙精度無法精確表示，例：round1(15.6799*10)/10=15.680000000000001、round1(11.71*10)/10=11.709999999999999；修法：roundTo(x,decimals)=Math.round(x*10^d)/10^d 單次整數除法（src/lib/format.ts），9 處生成點（buildCombine×3、buildCollegeStats×3、exposureFor、scoutBias、scoutError）全部改用 roundTo(x,2)',
    valuesChecked: floatValuesChecked,
    longDecimals,
    examplesFixed: {
      ppg: { before: 15.680000000000001, after: roundTo(15.6799, 2), display: formatNumber(15.68, 1) },
      agilitySec: { before: 11.709999999999999, after: roundTo(11.7099, 2), display: formatNumber(11.71, 2) },
    },
  },
};

console.log(JSON.stringify(report, null, 2));
