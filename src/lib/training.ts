/**
 * 訓練設定邏輯（階段 7）
 * ============================================================
 * - 訓練重點（TrainingFocus）：投籃／組織／防守／籃板／體能／內線／全面。
 *   重點只改「成長方向」，不改總量上限：growth.ts 分配細項變化時把重點類
 *   能力的權重放大、其餘縮小，再正規化回同一總量（見 growth.ts）。
 * - 訓練強度（TrainingIntensity）：輕／正常／高三檔；成長乘數與受傷係數
 *   見 BALANCE.training（高強度成長較多、受傷係數較高）。
 * - 強度與受傷／疲勞的連動：本模組只提供係數函式
 *   （trainingInjuryCoefficient／trainingFatigueCoefficient）給傷病／疲勞
 *   模組用，實際受傷判定由傷病工作員接，本模組不判定受傷。
 * - AI 自動設定：依年齡／潛力／位置選重點，強度多為正常、年輕高潛力偶爾
 *   高強度、老將／傷病史多者輕強度。
 * - 階段 8 預留：Staff.coachGrowthBonus／trainerInjuryBonus 現階段固定 1.0
 *   中性（見 types.ts），本模組的 staffBonusOf 讀取該欄位、階段 8 接上後
 *   即生效；現階段回傳皆為 1.0。
 * - 決定性：AI 自動設定用的亂數只用傳入的 Rng，絕不用 Math.random。
 */
import { BALANCE } from '../config.ts';
import type { League, Player, RatingKey, Staff, TrainingFocus, TrainingIntensity } from '../types.ts';
import { RATING_CATEGORIES } from './ratings.ts';
import type { RatingCategory } from './ratings.ts';
import type { Rng } from './rng.ts';

/** 訓練重點 → 細項能力鍵（與 ratings.ts 的六大類對齊；'inside' 為內線類組合）。 */
export const TRAINING_FOCUS_RATINGS: Record<TrainingFocus, readonly RatingKey[]> = {
  shooting: ['closeShot', 'midRange', 'threePoint', 'freeThrow'],
  playmaking: ['ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision', 'passingIQ'],
  defense: ['interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ', 'lateralQuickness'],
  rebounding: ['offensiveRebound', 'defensiveRebound'],
  conditioning: ['speed', 'acceleration', 'strength', 'vertical', 'stamina', 'hustle'],
  inside: ['closeShot', 'postControl', 'standingDunk', 'drivingDunk', 'strength', 'offensiveRebound', 'defensiveRebound'],
  balanced: [],
};

/**
 * 訓練重點對應的細項能力鍵（防禦性讀取）：
 * 舊存檔的 trainingFocus 若仍為階段 7 以前的 RatingKey 值（理論上不應存在：
 * 舊版從未寫入非 null 值），回傳空陣列、視為 'balanced' 處理，不拋錯。
 */
export function focusRatingKeys(focus: TrainingFocus | string | null | undefined): readonly RatingKey[] {
  if (!focus) return [];
  return (TRAINING_FOCUS_RATINGS as Record<string, readonly RatingKey[]>)[focus] ?? [];
}

/** 訓練重點 → 六大類（AI 選重點時以「最弱一類」為依據的對照）。 */
export const TRAINING_FOCUS_CATEGORY: Record<Exclude<TrainingFocus, 'balanced'>, RatingCategory> = {
  shooting: 'scoring',
  playmaking: 'playmaking',
  defense: 'defense',
  rebounding: 'rebounding',
  conditioning: 'physical',
  inside: 'scoring',
};

export const TRAINING_FOCUSES: readonly TrainingFocus[] = BALANCE.training.focuses as unknown as readonly TrainingFocus[];
export const TRAINING_INTENSITIES: readonly TrainingIntensity[] = BALANCE.training.intensities as unknown as readonly TrainingIntensity[];

export function isTrainingFocus(v: unknown): v is TrainingFocus {
  return typeof v === 'string' && (TRAINING_FOCUSES as readonly string[]).includes(v);
}

export function isTrainingIntensity(v: unknown): v is TrainingIntensity {
  return typeof v === 'string' && (TRAINING_INTENSITIES as readonly string[]).includes(v);
}

/** 設定訓練重點（驗證輸入；非法值回傳錯誤、不改球員）。 */
export function setTrainingFocus(
  player: Player,
  focus: unknown,
): { ok: boolean; violations: string[] } {
  if (!isTrainingFocus(focus)) {
    return { ok: false, violations: [`無效的訓練重點：${String(focus)}（須為 ${TRAINING_FOCUSES.join('／')}）`] };
  }
  player.trainingFocus = focus;
  return { ok: true, violations: [] };
}

/** 設定訓練強度（驗證輸入；非法值回傳錯誤、不改球員）。 */
export function setTrainingIntensity(
  player: Player,
  intensity: unknown,
): { ok: boolean; violations: string[] } {
  if (!isTrainingIntensity(intensity)) {
    return { ok: false, violations: [`無效的訓練強度：${String(intensity)}（須為 ${TRAINING_INTENSITIES.join('／')}）`] };
  }
  player.trainingIntensity = intensity;
  return { ok: true, violations: [] };
}

/** 訓練強度成長乘數（乘在成長側；衰退期不乘）。缺失視為 'normal'。 */
export function trainingGrowthMultiplier(player: Player): number {
  const intensity = player.trainingIntensity ?? 'normal';
  return BALANCE.training.intensityGrowthFactor[intensity] ?? 1.0;
}

/**
 * 訓練強度受傷係數（供傷病模組用：受傷機率 × 此係數）。
 * 高強度 1.4、正常 1.0、輕 0.8。實際受傷判定由傷病工作員接。
 */
export function trainingInjuryCoefficient(player: Player): number {
  const intensity = player.trainingIntensity ?? 'normal';
  return BALANCE.training.intensityInjuryFactor[intensity] ?? 1.0;
}

/** 訓練強度疲勞係數（供疲勞模組參考；階段 7 只提供數字，不接疲勞結算）。 */
export function trainingFatigueCoefficient(player: Player): number {
  const intensity = player.trainingIntensity ?? 'normal';
  return BALANCE.training.intensityFatigueFactor[intensity] ?? 1.0;
}

/**
 * 職員加成（階段 8 預留接口）：
 * 讀取該隊主教練的 coachGrowthBonus（成長乘數）與訓練員的
 * trainerInjuryBonus（受傷乘數，值越小受傷越少）；現階段兩欄位固定 1.0
 * 中性（見 types.ts Staff），回傳皆為 1.0；階段 8 接職員系統後即生效。
 * 無職員／無該角色時回傳 1.0。
 */
export function staffBonusOf(
  league: League,
  teamId: string | null,
): { coachGrowthBonus: number; trainerInjuryBonus: number } {
  if (!teamId) return { coachGrowthBonus: 1.0, trainerInjuryBonus: 1.0 };
  const staff: Staff[] = (league.staff ?? []).filter((s) => s.teamId === teamId);
  const coach = staff.find((s) => s.role === 'headCoach');
  const trainer = staff.find((s) => s.role === 'trainer');
  return {
    coachGrowthBonus: coach?.coachGrowthBonus ?? 1.0,
    trainerInjuryBonus: trainer?.trainerInjuryBonus ?? 1.0,
  };
}

/** 六大類平均（AI 選重點用；與 ratings.ts categoryAverages 同算法，本地算避免循環以外的依賴）。 */
function categoryAveragesOf(player: Player): Record<RatingCategory, number> {
  const out = {} as Record<RatingCategory, number>;
  for (const [cat, def] of Object.entries(RATING_CATEGORIES) as Array<[RatingCategory, { keys: readonly RatingKey[] }]>) {
    out[cat] = def.keys.reduce((s, k) => s + player.ratings[k], 0) / def.keys.length;
  }
  return out;
}

/**
 * AI 為一名球員選訓練重點（確定性規則，不用亂數）：
 * - 32 歲以上老將：體能（維持身體）或投籃（老將投籃保值），以後衛／側翼投籃、長人內線區分。
 * - 其餘：六大類中最弱的一類（同分取位置最相關者：後衛組織／側翼投籃／長人內線為決勝）。
 * - 'inside' 只給 PF／C（長人內線）；PG 永遠不選 'inside'／'rebounding' 為最弱補強
 *   （改選次弱類，避免後衛練籃板）。
 */
export function autoTrainingFocusFor(player: Player): TrainingFocus {
  const avgs = categoryAveragesOf(player);
  if (player.age >= 32) {
    if (player.position === 'PG' || player.position === 'SG' || player.position === 'SF') return 'shooting';
    return 'inside';
  }
  const order: RatingCategory[] = (['scoring', 'playmaking', 'defense', 'rebounding', 'physical', 'mental'] as const)
    .sort((a, b) => avgs[a] - avgs[b]);
  const weakest = order[0]!;
  const focusByCategory: Record<RatingCategory, TrainingFocus> = {
    scoring: 'shooting',
    playmaking: 'playmaking',
    defense: 'defense',
    rebounding: 'rebounding',
    physical: 'conditioning',
    mental: 'shooting',
  };
  let focus = focusByCategory[weakest];
  // 後衛不練籃板／內線：改選次弱類。
  if ((player.position === 'PG' || player.position === 'SG') && (focus === 'rebounding')) {
    focus = focusByCategory[order[1]!];
  }
  if (player.position === 'PG' && focus === 'shooting' && weakest === 'scoring') return 'shooting';
  // 長人最弱為得分時練內線而非投籃。
  if ((player.position === 'PF' || player.position === 'C') && weakest === 'scoring') return 'inside';
  return focus;
}

/**
 * AI 為一名球員選訓練強度（須用亂數決定年輕高潛力的偶爾高強度）：
 * - 老將（≥32 歲）或傷病史 ≥2 次：輕強度。
 * - 年輕（≤24 歲）高潛力（潛力 − 現值 ≥ BALANCE.training.aiHighPotentialGap）：
 *   aiHighIntensityChanceYoung 機率採高強度，其餘正常。
 * - 其餘：正常強度。
 */
export function autoTrainingIntensityFor(player: Player, rng: Rng): TrainingIntensity {
  const t = BALANCE.training;
  const injuryCount = player.injuryHistoryCount ?? 0;
  if (player.age >= t.aiLightIntensityAge || injuryCount >= t.aiLightIntensityInjuryCount) return 'light';
  const ceiling = player.truePotentialCeiling ?? player.potential;
  if (player.age <= 24 && ceiling - player.overall >= t.aiHighPotentialGap) {
    return rng.chance(t.aiHighIntensityChanceYoung) ? 'high' : 'normal';
  }
  return 'normal';
}

/** AI 球隊自動設定訓練（全聯盟或指定球隊）：重點＋強度皆依上述規則寫入球員。 */
export function autoSetTraining(
  league: League,
  rng: Rng,
  opts: { teamId?: string; onlyAiTeams?: boolean } = {},
): Array<{ playerId: string; focus: TrainingFocus; intensity: TrainingIntensity }> {
  const out: Array<{ playerId: string; focus: TrainingFocus; intensity: TrainingIntensity }> = [];
  for (const player of league.players) {
    if (player.retired) continue;
    if (opts.teamId && player.teamId !== opts.teamId) continue;
    if (opts.onlyAiTeams && player.teamId === league.userTeamId) continue;
    // 自由球員無球隊訓練，跳過（不寫入）。
    if (!player.teamId) continue;
    const focus = autoTrainingFocusFor(player);
    const intensity = autoTrainingIntensityFor(player, rng);
    player.trainingFocus = focus;
    player.trainingIntensity = intensity;
    out.push({ playerId: player.id, focus, intensity });
  }
  return out;
}
