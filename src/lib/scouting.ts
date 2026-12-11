/**
 * 球探評估模組（階段 6）
 * ============================================================
 * 核心規則：玩家與 AI 永遠看不到真實值，只能看到「估計值＋誤差範圍」。
 * - 每名新秀有一個生成時固定的球探偏差 scoutBias（正＝被高估、負＝被低估，
 *   夾 ±6）：所有評估都圍繞「真實值＋偏差」波動，偏差方向終身不變，
 *   所以會有撿到寶（被低估）與選錯人（被高估）。
 * - 誤差半寬取決於球探等級（現階段固定 C，階段 8 接職員系統）、新秀曝光度
 *   （大學明星高、海外／高中低）、時間（距選秀日越近越準）與是否被重點觀察。
 * - 每次評估另加少量抖動（以新秀 id＋觀察者＋月份為種子決定，同一月份內
 *   穩定、跨月微幅波動），但抖動永遠圍繞同一個偏差中心，不會換方向。
 * - AI 各隊有自己的偏差（以 teamId＋新秀 id 為種子決定，與玩家偏差獨立），
 *   同樣看不到真實值；AI 評估與玩家評估共用底層 estimateProspect。
 *
 * 資訊隱藏保證：
 * - 本模組唯一對外的「視圖」是 PublicProspectView／TeamProspectView：
 *   只含估計值、整數區間、Combine、統計、球探報告；絕不含 trueRatings、
 *   truePotentialCeiling、hiddenTraits、scoutBias、exposure 原始數字。
 * - 選秀前細項能力（32 項）與六大類一律只給「整數區間」，不給單一數字
 *   （階段 6 修正回合）：區間半寬＝球探誤差半寬 × 0.8（細項）且隨等級／
 *   曝光／時間／重點觀察／夏季聯賽而變，不是固定寬度；中心含未知偏差
 *   （真實值＋偏差×0.8＋抖動），無法由端點反推真實值。
 * - 選秀簽約後（signedRookieAbilityView）：當前能力照實顯示（已上場打球），
 *   潛力永遠是「估計值＋整數區間」——中心為 Player.potential（球探估計，
 *   非真實上限），區間來自選秀班生成時的球探誤差快照；AI 球隊新秀用同一函式。
 * - 排序只能用估計值：sortProspectsByEstimate 接受視圖陣列（非新秀陣列），
 *   本模組沒有任何匯出函式會用真實值排序。
 * - 區間端點為整數（四捨五入），且中心含未知偏差，無法由端點反推真實值。
 */
import { BALANCE } from '../config.ts';
import type { DraftProspect, League, Player, Position, Ratings, ScoutState, StaffGrade } from '../types.ts';
import { computeOverall, RATING_CATEGORIES, categoryAverages } from './ratings.ts';
import type { RatingCategory } from './ratings.ts';
import { createRng, hashSeed } from './rng.ts';
import { scoutGradeForDraft } from './staff.ts';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export const RATING_KEYS = [
  'closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk',
  'postControl', 'hands', 'ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision',
  'passingIQ', 'interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ',
  'lateralQuickness', 'offensiveRebound', 'defensiveRebound', 'speed', 'acceleration',
  'strength', 'vertical', 'stamina', 'hustle', 'durability', 'offensiveConsistency',
  'defensiveConsistency', 'intangibles',
] as const;

/** 玩家可見的新秀視圖（唯一允許交給 UI 層的形狀）。 */
export interface PublicProspectView {
  id: string;
  name: string; nameZh: string | null;
  position: Position; secondaryPositions: Position[];
  age: number; heightCm: number; weightKg: number; wingspanCm: number | null; standingReachCm: number | null;
  source: DraftProspect['source']; sourceTeam: string; archetype: DraftProspect['archetype'];
  draftYear: number; projectedPick: number | null;
  /** 估計 Overall（整數）與整數區間；中心＝真實值＋固定偏差＋少量抖動。 */
  estimatedOverall: number; overallRange: [number, number];
  /** 估計潛力上限（整數）與整數區間。 */
  estimatedPotential: number; potentialRange: [number, number];
  /**
   * 估計細項能力值（階段 6 修正回合：只給整數區間，不給單一數字）：
   * 每項區間中心＝真實值＋偏差×0.8＋抖動，半寬＝球探誤差半寬 × 0.8
   * （見 ratingRangeHalfWidth），隨等級／曝光／時間／重點觀察／夏季聯賽而變。
   */
  estimatedRatingRanges: Record<keyof Ratings, [number, number]>;
  /**
   * 六大類估計區間（由細項區間推導：下端＝細項下端平均、上端＝細項上端平均，
   * 四捨五入為整數；寬度同樣隨球探誤差而變）。
   */
  estimatedCategoryRanges: Record<RatingCategory, [number, number]>;
  combine: DraftProspect['combine'];
  collegeStats: DraftProspect['collegeStats'];
  scoutReport: DraftProspect['scoutReport'];
  /** 曝光度只顯示三檔，不顯示原始數字。 */
  exposureLabel: 'high' | 'medium' | 'low';
  focused: boolean;
  /** 依估計 Overall 的分級（A ≥78、B ≥72、C ≥66、D ≥60、F 其餘），衍生值、不洩漏真實值。 */
  gradeLabel: string;
}

/** AI 球隊自己的新秀視圖：與玩家視圖同形（估計值不同），另標 teamId。 */
export interface TeamProspectView extends PublicProspectView {
  teamId: string;
}

/** 預設球探狀態：C 級、無重點觀察、距選秀日 BALANCE.draft.scout.daysToDraftFull 天。 */
export function defaultScoutState(): ScoutState {
  return {
    grade: BALANCE.draft.scout.grade as StaffGrade,
    focusedProspectIds: [],
    daysToDraft: BALANCE.draft.scout.daysToDraftFull,
  };
}

/**
 * 誤差半寬（OVR 點數，未四捨五入）：
 * base(等級) × 曝光乘數(1.6→0.8) × 時間乘數(1.5→1.0) × 重點觀察(0.55)。
 */
export function estimateHalfWidth(
  grade: StaffGrade,
  exposure: number,
  daysToDraft: number,
  focused: boolean,
): number {
  return halfWidthBreakdown(grade, exposure, daysToDraft, focused).current;
}


export interface HalfWidthBreakdown {
  grade: StaffGrade;
  /** 該等級的基礎半寬（曝光充足、選秀日當天、非重點觀察時的半寬）。 */
  base: number;
  /** 曝光乘數（低曝光 1.6 → 高曝光 0.8）。 */
  exposureFactor: number;
  /** 時間乘數（距選秀越遠越大，最高 1.5；選秀日為 1.0）。 */
  timeFactor: number;
  /** 重點觀察乘數（重點觀察 0.55，否則 1）。 */
  focusFactor: number;
  focused: boolean;
  /** 夏季聯賽縮小乘數（打完夏季聯賽 0.8，否則 1）。 */
  summerLeagueFactor: number;
  /** 目前半寬＝base × 曝光 × 時間 × 重點觀察 × 夏季聯賽。 */
  current: number;
  /** 繁體中文原因字串，供介面顯示（說明目前值為何不等於基礎值）。 */
  reason: string;
}

/**
 * 誤差半寬拆解（階段 9）：供介面顯示「目前值」與「基礎值」的關係，
 * 避免拿目前值跟基礎值直接比造成誤導（例：C 級 base 5.0，低曝光＋
 * 距選秀遠時目前值可達 5.0×1.2×1.5＝9.0；F 級 base 8.0，目前值最高
 * 8.0×1.6×1.5＝19.2——皆為設計公式的正常結果，非 bug）。
 * 不回傳曝光原始數字、真實值或偏差（資訊隱藏不變）。
 */
export function halfWidthBreakdown(
  grade: StaffGrade,
  exposure: number,
  daysToDraft: number,
  focused: boolean,
  summerLeagueShrink = 1,
): HalfWidthBreakdown {
  const s = BALANCE.draft.scout;
  const base = s.baseHalfWidthByGrade[grade] ?? s.baseHalfWidthByGrade.C;
  const exposureFactor = s.exposureFactorLow - (s.exposureFactorLow - s.exposureFactorHigh) * clamp(exposure, 0, 1);
  const timeRatio = clamp(daysToDraft / s.daysToDraftFull, 0, 1);
  const timeFactor = 1 + (s.timeFactorMax - 1) * timeRatio;
  const focusFactor = focused ? s.focusFactor : 1;
  const current = base * exposureFactor * timeFactor * focusFactor * summerLeagueShrink;
  const parts = [`${grade} 級基礎半寬 ${base.toFixed(1)}`];
  parts.push(exposureFactor > 1.05
    ? `曝光不足 ×${exposureFactor.toFixed(2)}`
    : exposureFactor < 0.95
      ? `曝光充足 ×${exposureFactor.toFixed(2)}`
      : `曝光中等 ×${exposureFactor.toFixed(2)}`);
  if (timeFactor > 1.01) parts.push(`距選秀尚遠 ×${timeFactor.toFixed(2)}`);
  if (focused) parts.push(`重點觀察 ×${focusFactor.toFixed(2)}`);
  if (summerLeagueShrink !== 1) parts.push(`夏季聯賽後 ×${summerLeagueShrink.toFixed(2)}`);
  const reason = `${parts.join('、')} ＝ 目前半寬 ${current.toFixed(1)}`
    + (current > base + 0.05 ? '（比基礎值大是曝光／時間因素，越接近選秀、曝光越高會自動縮小）' : '');
  return {
    grade, base, exposureFactor, timeFactor, focusFactor, focused,
    summerLeagueFactor: summerLeagueShrink, current, reason,
  };
}

export interface EstimateOptions {
  /** 此觀察者對該新秀的固定偏差（玩家用 prospect.scoutBias；AI 用 teamBiasFor）。 */
  bias: number;
  /** 抖動種子鍵（玩家：`player:${prospectId}`；AI：`team:${teamId}:${prospectId}`）。 */
  seedKey: string;
  grade: StaffGrade;
  daysToDraft: number;
  focused: boolean;
}

export interface ProspectEstimate {
  overall: number;
  overallRange: [number, number];
  potential: number;
  potentialRange: [number, number];
  ratings: Ratings;
  /** 本次評估的誤差半寬（未四捨五入；生成快照的 scoutError 即此值）。 */
  halfWidth: number;
}

/**
 * 底層估計（玩家與 AI 共用）：
 * 中心＝真實值＋固定偏差；點估計＝中心＋抖動（抖動種子含月份桶，
 * 同一月份內穩定、跨月微幅波動，永遠圍繞同一偏差中心）；
 * 區間＝點估計 ± 半寬（四捨五入為整數）。
 * 此函式回傳估計值（不含真實值）；trueRatings 只在函式內部讀取、不回傳。
 */
export function estimateProspect(prospect: DraftProspect, opts: EstimateOptions): ProspectEstimate {
  const trueOverall = computeOverall(prospect.position, prospect.trueRatings);
  // 階段 6 第二波：打完夏季聯賽者誤差半寬 × summerLeagueShrink（0.8），
  // 多看 5 場比賽、評估更準；未打者為 1（不縮小）。
  const shrink = prospect.summerLeagueShrink ?? 1;
  const halfWidth = estimateHalfWidth(opts.grade, prospect.exposure, opts.daysToDraft, opts.focused) * shrink;
  const monthBucket = Math.max(0, Math.floor(opts.daysToDraft / 30));
  const rng = createRng(hashSeed(`${opts.seedKey}|${monthBucket}`));
  const jitterSd = halfWidth * 0.25;

  const overallPoint = clamp(Math.round(trueOverall + opts.bias + rng.normal(0, jitterSd)), 40, 99);
  const hwInt = Math.max(1, Math.round(halfWidth));
  const overallRange: [number, number] = [
    Math.max(40, overallPoint - hwInt),
    Math.min(99, overallPoint + hwInt),
  ];

  const potentialPoint = clamp(
    Math.round(prospect.truePotentialCeiling + opts.bias * 1.1 + rng.normal(0, halfWidth * 0.3)),
    40, 99,
  );
  const hwPotInt = Math.max(1, Math.round(halfWidth * 1.2));
  const potentialRange: [number, number] = [
    Math.max(40, potentialPoint - hwPotInt),
    Math.min(99, potentialPoint + hwPotInt),
  ];

  const ratings = {} as Ratings;
  for (const k of RATING_KEYS) {
    ratings[k] = clamp(Math.round(prospect.trueRatings[k] + opts.bias * 0.8 + rng.normal(0, halfWidth * 0.35)), 25, 99);
  }
  return { overall: overallPoint, overallRange, potential: potentialPoint, potentialRange, ratings, halfWidth };
}

/** 曝光度三檔（視圖用）：≥0.7 high、≥0.4 medium、其餘 low。 */
export function exposureLabelOf(exposure: number): 'high' | 'medium' | 'low' {
  if (exposure >= 0.7) return 'high';
  if (exposure >= 0.4) return 'medium';
  return 'low';
}

/** 依估計 Overall 的分級（視圖用衍生值）。 */
export function gradeLabelOf(estimatedOverall: number): string {
  if (estimatedOverall >= 78) return 'A';
  if (estimatedOverall >= 72) return 'B';
  if (estimatedOverall >= 66) return 'C';
  if (estimatedOverall >= 60) return 'D';
  return 'F';
}

/**
 * 細項能力區間的半寬（整數）：球探誤差半寬 × 0.8，至少 1。
 * 隨等級／曝光／時間／重點觀察／夏季聯賽而變——同一新秀在不同球探狀態下
 * 區間寬度不同，不是固定寬度，故無法由寬度反推真實值。
 */
export function ratingRangeHalfWidth(halfWidth: number): number {
  return Math.max(1, Math.round(halfWidth * 0.8));
}

/**
 * 由球探快照推導簽約後潛力區間（prospectToPlayer 用）：
 * 中心＝scoutedPotential（球探估計），半寬＝scoutError × 1.2（與
 * estimateProspect 的潛力區間同一公式），夾 [40, 99]。
 */
export function potentialRangeFromScoutSnapshot(
  scoutedPotential: number,
  scoutError: number,
): [number, number] {
  const hw = Math.max(1, Math.round(scoutError * 1.2));
  return [
    clamp(scoutedPotential - hw, 40, 99),
    clamp(scoutedPotential + hw, 40, 99),
  ];
}

/** 預設潛力區間（球員無 stored potentialRange 時，例：舊存檔／老球員）：C 級基準半寬 × 1.2。 */
export function defaultPotentialRange(estimatedPotential: number): [number, number] {
  const hw = Math.max(1, Math.round(BALANCE.draft.scout.baseHalfWidthByGrade.C * 1.2));
  return [
    clamp(estimatedPotential - hw, 40, 99),
    clamp(estimatedPotential + hw, 40, 99),
  ];
}

function toPublicView(
  prospect: DraftProspect,
  est: ProspectEstimate,
  focused: boolean,
): PublicProspectView {
  const ratingHw = ratingRangeHalfWidth(est.halfWidth);
  const estimatedRatingRanges = {} as Record<keyof Ratings, [number, number]>;
  for (const k of RATING_KEYS) {
    const center = est.ratings[k];
    estimatedRatingRanges[k] = [
      Math.max(25, center - ratingHw),
      Math.min(99, center + ratingHw),
    ];
  }
  const estimatedCategoryRanges = {} as Record<RatingCategory, [number, number]>;
  for (const [cat, def] of Object.entries(RATING_CATEGORIES) as Array<[RatingCategory, { keys: readonly (keyof Ratings)[] }]>) {
    const los = def.keys.map((k) => estimatedRatingRanges[k][0]);
    const his = def.keys.map((k) => estimatedRatingRanges[k][1]);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    estimatedCategoryRanges[cat] = [Math.round(mean(los)), Math.round(mean(his))];
  }
  return {
    id: prospect.id,
    name: prospect.name,
    nameZh: prospect.nameZh,
    position: prospect.position,
    secondaryPositions: [...prospect.secondaryPositions],
    age: prospect.age,
    heightCm: prospect.heightCm,
    weightKg: prospect.weightKg,
    wingspanCm: prospect.wingspanCm,
    standingReachCm: prospect.standingReachCm,
    source: prospect.source,
    sourceTeam: prospect.sourceTeam,
    archetype: prospect.archetype,
    draftYear: prospect.draftYear,
    projectedPick: prospect.projectedPick,
    estimatedOverall: est.overall,
    overallRange: est.overallRange,
    estimatedPotential: est.potential,
    potentialRange: est.potentialRange,
    estimatedRatingRanges,
    estimatedCategoryRanges,
    combine: { ...prospect.combine },
    collegeStats: prospect.collegeStats ? { ...prospect.collegeStats } : null,
    scoutReport: {
      strengths: [...prospect.scoutReport.strengths],
      weaknesses: [...prospect.scoutReport.weaknesses],
      riskTags: [...prospect.scoutReport.riskTags],
    },
    exposureLabel: exposureLabelOf(prospect.exposure),
    focused,
    gradeLabel: gradeLabelOf(est.overall),
  };
}

/**
 * 玩家可見視圖：以新秀固定的 scoutBias 為中心評估。
 * 回傳物件不含任何真實值／潛力上限／隱藏特質／球探偏差／曝光度原始數字。
 */
export function publicProspectView(prospect: DraftProspect, scoutState: ScoutState): PublicProspectView {
  const focused = scoutState.focusedProspectIds.includes(prospect.id);
  const est = estimateProspect(prospect, {
    bias: prospect.scoutBias,
    seedKey: `player:${prospect.id}`,
    grade: scoutState.grade,
    daysToDraft: scoutState.daysToDraft,
    focused,
  });
  return toPublicView(prospect, est, focused);
}

/**
 * 某隊對某新秀的固定球探偏差（以 teamId＋新秀 id 為種子決定，與玩家偏差獨立、
 * 終身不變；同一隊對同一新秀的評估永遠圍繞同一偏差中心）。
 */
export function teamBiasFor(teamId: string, prospectId: string): number {
  const s = BALANCE.draft.scout;
  const rng = createRng(hashSeed(`scout-bias:${teamId}:${prospectId}`));
  return Math.round(clamp(rng.normal(0, s.teamBiasSd), -s.biasMax, s.biasMax) * 10) / 10;
}

/**
 * AI 球隊可見視圖：該隊自己的偏差與抖動（與玩家視圖不同），同樣不含真實值。
 * AI 沒有重點觀察名單（focused 一律 false）；等級現階段與玩家同為 C。
 */
export function teamProspectView(
  prospect: DraftProspect,
  teamId: string,
  scoutState: ScoutState,
): TeamProspectView {
  const est = estimateProspect(prospect, {
    bias: teamBiasFor(teamId, prospect.id),
    seedKey: `team:${teamId}:${prospect.id}`,
    grade: scoutState.grade,
    daysToDraft: scoutState.daysToDraft,
    focused: false,
  });
  return { ...toPublicView(prospect, est, false), teamId };
}

/**
 * 階段 8：聯盟感知視圖——球探等級取自該隊自家球探（staff.ts），
 * 選秀前 30 天鎖定快照時用快照等級（見 staff.ts scoutGradeForDraft）；
 * 無職員時退回 scoutState.grade（預設 C）。AI 各隊亦同（各用自家球探）。
 */
export function teamProspectViewForLeague(
  league: League,
  prospect: DraftProspect,
  teamId: string,
  scoutState: ScoutState,
): TeamProspectView {
  return teamProspectView(prospect, teamId, {
    ...scoutState,
    grade: scoutGradeForDraft(league, teamId),
  });
}

/** 階段 8：玩家視圖（聯盟感知版）——玩家隊球探等級決定誤差半寬。 */
export function publicProspectViewForLeague(
  league: League,
  prospect: DraftProspect,
  scoutState: ScoutState,
): PublicProspectView {
  return publicProspectView(prospect, {
    ...scoutState,
    grade: scoutGradeForDraft(league, league.userTeamId),
  });
}

/**
 * 簽約後新秀能力視圖（階段 6 修正回合：球員視窗／交易頁／陣容頁統一用此函式）。
 * - 當前能力（ratings／overall／六大類）：照實顯示——新秀已簽約上場打球，
 *   球員視窗看到的就是球員物件上的真實細項能力值（整數）。
 * - 潛力（estimatedPotential／potentialRange）：永遠是「估計值＋整數區間」，
 *   絕不顯示真實潛力上限——中心為 Player.potential（球探估計），區間為
 *   Player.potentialRange（選秀班生成時的球探誤差快照；缺欄位時用預設區間）。
 * - AI 球隊的新秀也是 Player 物件，用同一函式，同一保證。
 * - 回傳物件不含任何真實潛力欄位（Player 本身就不存真實潛力上限；
 *   新秀的真實上限只活在 DraftProspect 上，選秀歸檔後即清空）。
 */
export interface SignedRookieAbilityView {
  playerId: string;
  /** 當前細項能力（照實顯示，整數）。 */
  ratings: Ratings;
  /** 當前 Overall（照實顯示）。 */
  overall: number;
  /** 六大類當前能力平均（照實顯示，四捨五入為整數）。 */
  categoryRatings: Record<RatingCategory, number>;
  /** 潛力上限估計值（＝Player.potential，球探估計，非真值）。 */
  estimatedPotential: number;
  /** 潛力估計的整數區間（中心＝estimatedPotential）。 */
  potentialRange: [number, number];
  /** 潛力區間來源：stored＝選秀班生成時的球探快照；default＝舊存檔／老球員的預設半寬。 */
  potentialSource: 'stored' | 'default';
}

export function signedRookieAbilityView(player: Player): SignedRookieAbilityView {
  const stored = player.potentialRange;
  return {
    playerId: player.id,
    ratings: { ...player.ratings },
    overall: player.overall,
    categoryRatings: categoryAverages(player.ratings),
    estimatedPotential: player.potential,
    potentialRange: stored ?? defaultPotentialRange(player.potential),
    potentialSource: stored ? 'stored' : 'default',
  };
}

/**
 * 唯一允許的排序：只用估計值（先估計 Overall、再估計潛力、同分按 id 穩定排序）。
 * 接受視圖陣列（不接受 DraftProspect 陣列），從介面上杜絕以真實值排序。
 */
export function sortProspectsByEstimate(views: readonly PublicProspectView[]): PublicProspectView[] {
  return [...views].sort(
    (a, b) =>
      b.estimatedOverall - a.estimatedOverall ||
      b.estimatedPotential - a.estimatedPotential ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * 重點觀察：把新秀加入球探重點名單（上限 BALANCE.draft.scout.focusSlots；
 * 已滿時回傳原狀態，不踢掉舊人——由呼叫端先 unfocus 再 focus）。
 * 回傳新狀態（不動原物件）。
 */
export function focusProspect(scoutState: ScoutState, prospectId: string): ScoutState {
  if (scoutState.focusedProspectIds.includes(prospectId)) return scoutState;
  if (scoutState.focusedProspectIds.length >= BALANCE.draft.scout.focusSlots) return scoutState;
  return { ...scoutState, focusedProspectIds: [...scoutState.focusedProspectIds, prospectId] };
}

export function unfocusProspect(scoutState: ScoutState, prospectId: string): ScoutState {
  if (!scoutState.focusedProspectIds.includes(prospectId)) return scoutState;
  return { ...scoutState, focusedProspectIds: scoutState.focusedProspectIds.filter((id) => id !== prospectId) };
}
