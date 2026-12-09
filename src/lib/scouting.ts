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
 * - 排序只能用估計值：sortProspectsByEstimate 接受視圖陣列（非新秀陣列），
 *   本模組沒有任何匯出函式會用真實值排序。
 * - 區間端點為整數（四捨五入），且中心含未知偏差，無法由端點反推真實值。
 */
import { BALANCE } from '../config.ts';
import type { DraftProspect, Position, Ratings, ScoutState, StaffGrade } from '../types.ts';
import { computeOverall } from './ratings.ts';
import { createRng, hashSeed } from './rng.ts';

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
  /** 估計細項能力值（每項＝真實值＋偏差×0.8＋抖動，整數）。 */
  estimatedRatings: Ratings;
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
  const s = BALANCE.draft.scout;
  const base = s.baseHalfWidthByGrade[grade] ?? s.baseHalfWidthByGrade.C;
  const exposureFactor = s.exposureFactorLow - (s.exposureFactorLow - s.exposureFactorHigh) * clamp(exposure, 0, 1);
  const timeRatio = clamp(daysToDraft / s.daysToDraftFull, 0, 1);
  const timeFactor = 1 + (s.timeFactorMax - 1) * timeRatio;
  const focusFactor = focused ? s.focusFactor : 1;
  return base * exposureFactor * timeFactor * focusFactor;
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

function toPublicView(
  prospect: DraftProspect,
  est: ProspectEstimate,
  focused: boolean,
): PublicProspectView {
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
    estimatedRatings: est.ratings,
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
