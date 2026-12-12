/**
 * 傷病模組（階段 7）
 * ============================================================
 * - 受傷機率：每場每人抽一次（見 injuryProbability／rollInjury），因子為
 *   耐久度、上場時間、疲勞、背靠背、年齡、傷病傾向（DraftProspect.hiddenTraits
 *   的 injuryProne）、傷病史、訓練強度。全部係數在 BALANCE.injury，
 *   訓練強度係數以 training.ts 的 trainingInjuryCoefficient 為唯一來源。
 * - 嚴重程度：輕傷 1–7 天、中傷 2–6 週、重傷 180–330 天（整季或跨季，
 *   預計復出日在本季例行賽結束日之後即為賽季報銷 isSeasonEnding=true）。
 * - 復出：recoverInjury 按 expectedReturnOn 推進；復出時按復發率決定是否
 *   復發（同一部位再傷一次），重傷復出後套用永久下降（十字韌帶／阿基里斯腱
 *   的速度／彈跳下降最明顯，見 applyPermanentDecline）。
 * - 風險因子：injuryRiskFactor（供估價與自由球員行情用）與
 *   injurySalaryDiscount（期望薪資用）；傷病史越多、最近重傷越近，風險越高。
 * - 傷病特例（DPE）：applyDisabledPlayerException／useDpe／findDpe，
 *   金額 = min(受傷球員年薪 50%，全額中產 fullMLE)，每筆特例只能用一次。
 * - 帶傷上陣：decidePlayThroughInjury（玩家隊預設不硬上，AI 依情況決定）。
 * - 決定性：亂數只用傳入的 Rng，絕不用 Math.random；同一種子、同一輸入 →
 *   完全同一結果。比賽中的受傷判定另見 sim.ts（傷病亂數以 gameId＋日期
 *   派生獨立亂數流，不動主模擬亂數流，見該檔說明）。
 */
import { BALANCE } from '../config.ts';
import { teamNameZh } from './displayText.ts';
import type {
  DisabledPlayerException,
  Game,
  HistoryRecord,
  Injury,
  InjuryHistoryEntry,
  InjurySeverity,
  League,
  Player,
  RatingKey,
} from '../types.ts';
import { computeOverall } from './ratings.ts';
import type { Rng } from './rng.ts';
import { scheduleDatesForYear } from './schedule.ts';
import { addDaysISO, contractCurrentSalary, findContract, findPlayer, findTeam } from './personnelUtil.ts';
import { midLevelAmount, playerCurrentSalary } from './salary.ts';
import { trainingInjuryCoefficient } from './training.ts';
import { staffBonusBreakdown } from './staff.ts';

// ------------------------------------------------------------------ 型別

/** 受傷判定的上下文（每場每人一份）。 */
export interface InjuryRollContext {
  /** 比賽日期 YYYY-MM-DD（受傷起始日與復出日計算用） */
  date: string;
  /** 賽季開季年（預設由 date 推算） */
  seasonYear?: number;
  /** 本場目標上場時間（分鐘） */
  minutes: number;
  /** 球員疲勞值 0–100（Player.fatigue） */
  fatigue: number;
  /** 是否背靠背第二場 */
  isBackToBack: boolean;
  /** 年齡（預設讀 player.age） */
  age?: number;
  /** 傷病傾向（DraftProspect.hiddenTraits 的 injuryProne；球員物件帶
   * injuryProne 旗標時亦可由該欄位讀取，未傳時預設 false） */
  injuryProne?: boolean;
  /** 訓練強度（'light'|'normal'|'high'）；未傳時讀 player.trainingIntensity
   * （training.ts），皆無時為 'normal'。 */
  trainingIntensity?: 'light' | 'normal' | 'high';
  /** 測試用：強制指定嚴重程度（跳過機率抽籤） */
  forceSeverity?: InjurySeverity;
  /** 測試用：強制指定目錄名稱（須為該嚴重程度的目錄項目） */
  forceCatalogName?: string;
  /** 階段 8：訓練員加成（見 staff.ts staffBonusBreakdown）——
   * trainerInjuryFactor：受傷機率乘數（A+ 0.88、F 1.08）；
   * trainerRecoveryFactor：復原天數乘數（A+ 0.94、F 1.06）；
   * 未傳時為 1.0（中性，舊測試不受影響）。 */
  trainerInjuryFactor?: number;
  trainerRecoveryFactor?: number;
  /** 階段 9B 季前賽：整體傷病率乘數（預設 1＝例行賽口徑，不改平衡；
   * 季前賽傳 BALANCE.guided.preseasonInjuryRateMultiplier）。 */
  rateMultiplier?: number;
}

/** 比賽中受傷事件（sim.ts 回傳、season.ts 收集、流程層套用到聯盟）。 */
export interface GameInjury {
  playerId: string;
  teamId: string;
  injury: Injury;
  /** 受傷後再打幾分鐘退場（見 BALANCE.injury.exitMinuteMin／Max） */
  exitMinute: number;
  /** 退場節次（1–4，延長賽為 5+；退場時由 sim.ts 回填） */
  quarter: number;
  /** 是否為帶傷上陣惡化（原為輕傷、硬上後升級為中傷） */
  worsened?: boolean;
}

/** 傷病目錄項目（見 BALANCE.injury.catalog）。 */
export interface InjuryCatalogEntry {
  bodyPart: string;
  name: string;
  severity: InjurySeverity;
  recoveryDaysMin: number;
  recoveryDaysMax: number;
  recurrenceRate: number;
  permanentDecline: Partial<Record<RatingKey, number>>;
}

// ------------------------------------------------------------------ 小工具

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** 日期所屬賽季的開季年（7 月–次年 6 月為同一賽季）。 */
export function seasonYearForDate(date: string): number {
  const [y, m] = date.split('-').map(Number);
  return (m as number) >= 7 ? (y as number) : (y as number) - 1;
}

/** 該賽季例行賽結束日（YYYY-MM-DD）。 */
export function seasonEndForYear(seasonYear: number): string {
  return scheduleDatesForYear(seasonYear).seasonEnd;
}

/** 傷病目錄（BALANCE.injury.catalog 的型別安全視圖）。 */
export function injuryCatalog(): InjuryCatalogEntry[] {
  return BALANCE.injury.catalog as unknown as InjuryCatalogEntry[];
}

function catalogBySeverity(severity: InjurySeverity): InjuryCatalogEntry[] {
  return injuryCatalog().filter((c) => c.severity === severity);
}

/** 球員傷病史（舊存檔缺失時視為空陣列，不動原物件）。 */
export function injuryHistoryOf(player: Player): InjuryHistoryEntry[] {
  return Array.isArray(player.injuryHistory) ? player.injuryHistory : [];
}

/**
 * 記一次新傷病事件（階段 7 收尾修正）：把新 Injury 掛為當前傷病，同時
 * injuryHistoryCount ＋1。計數規則：每一個新的 Injury 物件成為當前傷病時
 * 計 1 次——比賽新傷、帶傷上陣惡化（舊輕傷結案、新中傷取而代之）、復發
 * （同一部位再傷一次）皆各計 1 次；同一傷病在養傷期間不重複計。
 * 修法前已結案的舊傷（injuryHistory 陣列內）不追溯補計，計數自修法起累積；
 * 成長／退休／訓練讀此數時，未受過新傷者仍為 0（與修法前一致）。
 * 呼叫端一律走本函式掛傷病，不得直接寫 player.injury（否則計數漏記）。
 */
function recordNewInjury(player: Player, injury: Injury): void {
  player.injury = injury;
  player.health = 'injured';
  player.injuryHistoryCount = (player.injuryHistoryCount ?? 0) + 1;
}

function isInjuryProne(player: Player, ctx: InjuryRollContext): boolean {
  if (typeof ctx.injuryProne === 'boolean') return ctx.injuryProne;
  return (player as unknown as Record<string, unknown>).injuryProne === true;
}

/** 訓練強度係數（唯一來源：training.ts／BALANCE.training.intensityInjuryFactor；
 * 明確傳入 intensity 時以該檔為準，否則讀球員的 trainingIntensity）。 */
export function trainingFactorFor(
  player: Player,
  ctx: Pick<InjuryRollContext, 'trainingIntensity'>,
): number {
  if (ctx.trainingIntensity) {
    const f = (BALANCE.training as unknown as { intensityInjuryFactor: Record<string, number> })
      .intensityInjuryFactor?.[ctx.trainingIntensity];
    return typeof f === 'number' ? f : 1;
  }
  return trainingInjuryCoefficient(player);
}

// ------------------------------------------------------------------ 受傷機率

/**
 * 每場受傷機率（0–1）：基準 × 耐久 × 分鐘 × 疲勞 × 背靠背 × 年齡
 * × 傷病傾向 × 傷病史 × 訓練強度，夾在 [0, 0.25]。
 * 基準球員（耐久 75、30 分鐘、疲勞 30、非背靠背、27 歲、無傷病史、
 * 正常訓練）= BALANCE.injury.basePerGame（0.0085）。
 */
export function injuryProbability(player: Player, ctx: InjuryRollContext): number {
  const cfg = BALANCE.injury;
  let p = cfg.basePerGame;
  const dur = player.ratings.durability;
  p *= clamp(1 + (75 - dur) * cfg.durabilityPerPoint, cfg.durabilityFactorMin, cfg.durabilityFactorMax);
  p *= clamp(ctx.minutes / cfg.minutesReference, cfg.minutesFactorMin, cfg.minutesFactorMax);
  // 真實名單匯入的球員可能沒有 fatigue 欄位（undefined）：視為 0（不疲勞），
  // 不可讓 NaN 汙染機率（NaN 會讓 rng.chance 永遠 false、整季零受傷）。
  const fatigue = typeof ctx.fatigue === 'number' && Number.isFinite(ctx.fatigue) ? ctx.fatigue : 0;
  p *= clamp(1 + (fatigue - cfg.fatigueReference) * cfg.fatiguePerPoint, cfg.fatigueFactorMin, cfg.fatigueFactorMax);
  if (ctx.isBackToBack) p *= cfg.backToBackFactor;
  const age = ctx.age ?? player.age;
  if (age <= cfg.ageYoungMax) p *= cfg.ageYoung;
  else if (age <= cfg.age30Max) p *= age <= 29 ? cfg.agePrime : cfg.age30;
  else if (age <= cfg.age33Max) p *= cfg.age33;
  else p *= cfg.age35;
  if (isInjuryProne(player, ctx)) p *= cfg.injuryProneFactor;
  const history = injuryHistoryOf(player);
  const majors = history.filter((h) => h.severity === 'major').length;
  const historyFactor = clamp(
    1 + history.length * cfg.historyPerInjury + majors * cfg.historyPerMajor,
    1,
    cfg.historyFactorMax,
  );
  p *= historyFactor;
  p *= trainingFactorFor(player, ctx);
  // 階段 8：訓練員加成（受傷機率乘數；未傳時為 1.0）。
  if (typeof ctx.trainerInjuryFactor === 'number') p *= ctx.trainerInjuryFactor;
  if (typeof ctx.rateMultiplier === 'number') p *= ctx.rateMultiplier;
  return clamp(p, 0, 0.25);
}

/** 嚴重程度抽籤（傷病傾向者或 33 歲以上者重傷機率 ＋bonus，由輕傷扣抵）。 */
export function rollSeverity(player: Player, ctx: InjuryRollContext, rng: Rng): InjurySeverity {
  const cfg = BALANCE.injury;
  if (ctx.forceSeverity) return ctx.forceSeverity;
  let minor = cfg.severityProb.minor;
  let major = cfg.severityProb.major;
  const moderate = cfg.severityProb.moderate;
  if (isInjuryProne(player, ctx) || (ctx.age ?? player.age) >= 33) {
    major += cfg.majorProbBonusProneOrOld;
    minor -= cfg.majorProbBonusProneOrOld;
  }
  const r = rng.next();
  if (r < minor) return 'minor';
  if (r < minor + moderate) return 'moderate';
  return 'major';
}

/** 由目錄項目建出 Injury 物件（復出日＝起始日＋恢復天數；重傷且復出日
 * 在本季例行賽結束日之後即為賽季報銷）。
 * id 決定性：由 playerId＋起始日＋部位＋名稱組成，不用模組級流水號——
 * 流水號會讓同一種子跑兩次的傷病 id 不同，破壞決定性測試。
 * 同一球員同一天不可能受兩次同一部位同一名稱的傷（受傷期間不再抽傷，
 * 復出至少隔 1 天），故此組合不會重複。 */
export function buildInjury(
  player: Player,
  entry: InjuryCatalogEntry,
  date: string,
  rng: Rng,
  seasonYear?: number,
  opts: { trainerRecoveryFactor?: number } = {},
): Injury {
  const year = seasonYear ?? seasonYearForDate(date);
  // 階段 8：訓練員復原加成——復原天數 × trainerRecoveryFactor（A+ 0.94、F 1.06）。
  const recoveryFactor = opts.trainerRecoveryFactor ?? 1;
  const recoveryDays = Math.max(1, Math.round(rng.nextInt(entry.recoveryDaysMin, entry.recoveryDaysMax) * recoveryFactor));
  const expectedReturnOn = addDaysISO(date, recoveryDays);
  const seasonEnd = seasonEndForYear(year);
  const severityZh = entry.severity === 'minor' ? '輕傷' : entry.severity === 'moderate' ? '中傷' : '重傷';
  return {
    id: `inj-${player.id}-${date}-${entry.bodyPart}-${entry.name}`,
    playerId: player.id,
    description: `${entry.bodyPart}${entry.name}（${severityZh}）`,
    severity: entry.severity,
    startedOn: date,
    expectedReturnOn,
    gamesMissed: 0,
    permanentEffect: { ...entry.permanentDecline },
    bodyPart: entry.bodyPart,
    injuryName: entry.name,
    recurrenceRate: entry.recurrenceRate,
    isSeasonEnding: entry.severity === 'major' && expectedReturnOn > seasonEnd,
  };
}

/**
 * 受傷判定：已受傷者不重複受傷（帶傷上陣惡化走 maybeWorsenPlayThrough）；
 * 機率未命中回傳 null；命中時依嚴重程度抽目錄項目、建出 Injury。
 * forceSeverity／forceCatalogName 只供測試強制指定。
 */
export function rollInjury(player: Player, ctx: InjuryRollContext, rng: Rng): Injury | null {
  if (player.injury !== null && player.injury !== undefined) return null;
  if (player.health === 'injured') return null;
  if (!ctx.forceSeverity && !rng.chance(injuryProbability(player, ctx))) return null;
  const severity = rollSeverity(player, ctx, rng);
  let pool = catalogBySeverity(severity);
  if (ctx.forceCatalogName) {
    const forced = pool.find((c) => c.name === ctx.forceCatalogName);
    if (forced) pool = [forced];
  }
  if (pool.length === 0) return null;
  const entry = rng.pick(pool);
  return buildInjury(player, entry, ctx.date, rng, ctx.seasonYear, {
    trainerRecoveryFactor: ctx.trainerRecoveryFactor,
  });
}

// ------------------------------------------------------------------ 復出與永久下降

/**
 * 重傷復出後的永久下降：把 injury.permanentEffect 的能力值 −N 套用到
 * ratings（下限 25），Overall 以「錨定」更新（舊 Overall ＋公式變化量），
 * 回傳實際套用的下降量。
 * 輕傷／中傷的 permanentEffect 多為空物件或 −1，本函式照樣套用。
 * 錨定（階段 7 修正回合 7b）：舊版直接以 computeOverall 重算 Overall——
 * 存值與公式值本就有落差（Fox 存值 80、公式值 90；全聯盟 42 人公式−存值
 * ≤ −5、92 人 ≥ ＋5），一次輕傷復出就能讓 Overall 憑空跳 ±7 以上，
 * 與成長結算的錨定原則矛盾；改為只加公式變化量。
 */
export function applyPermanentDecline(
  player: Player,
  injury: Injury,
  /** 階段 8：訓練員永久下降機率乘數（A+ 0.90、F 1.10）——下降量向零截斷
   * 縮放（例：−4 × 0.9 → −3、−1 × 0.9 → 0），未傳時為 1.0。 */
  trainerDeclineFactor?: number,
): Partial<Record<RatingKey, number>> {
  const beforeFormula = computeOverall(player.position, player.ratings);
  const applied: Partial<Record<RatingKey, number>> = {};
  for (const [key, delta] of Object.entries(injury.permanentEffect ?? {})) {
    if (typeof delta !== 'number' || delta === 0) continue;
    const k = key as RatingKey;
    // 訓練員加成：下降量向零截斷縮放（好訓練員讓永久傷害變小）。
    const scaled = trainerDeclineFactor !== undefined ? Math.trunc(delta * trainerDeclineFactor) : delta;
    if (scaled === 0) continue;
    const before = player.ratings[k];
    const after = clamp(before + scaled, 25, 99);
    player.ratings[k] = after;
    applied[k] = after - before;
  }
  if (Object.keys(applied).length > 0) {
    const afterFormula = computeOverall(player.position, player.ratings);
    player.overall = Math.max(25, Math.min(99, Math.round(player.overall + (afterFormula - beforeFormula))));
  }
  return applied;
}

export interface RecoveryResult {
  /** 是否復出（回到健康狀態） */
  recovered: boolean;
  /** 是否復發（復出日當天同一部位再傷一次，injury 已換成新傷） */
  recurred: boolean;
  /** 本次復出套用的永久下降（未復出時為空物件） */
  appliedDecline: Partial<Record<RatingKey, number>>;
}

/**
 * 按恢復時間推進：未到復出日回傳未復出；到了復出日先抽復發——
 * 命中時以同一目錄項目再建一次新傷（起始日＝當天，gamesMissed 歸零），
 * 舊傷的缺席場數先記入 injuryHistory；未復發時套用永久下降、
 * 把舊傷記入 injuryHistory、清除 injury、health 回 healthy。
 */
export function recoverInjury(player: Player, date: string, rng: Rng, opts: { trainerDeclineFactor?: number } = {}): RecoveryResult {
  const empty: RecoveryResult = { recovered: false, recurred: false, appliedDecline: {} };
  const injury = player.injury;
  if (!injury) return empty;
  if (injury.expectedReturnOn !== null && date < injury.expectedReturnOn) return empty;
  const history = injuryHistoryOf(player);
  const entry: InjuryHistoryEntry = {
    bodyPart: injury.bodyPart,
    injuryName: injury.injuryName,
    severity: injury.severity,
    gamesMissed: injury.gamesMissed,
    permanentDecline: {},
    seasonYear: seasonYearForDate(injury.startedOn),
    date: injury.startedOn,
  };
  if (rng.chance(injury.recurrenceRate)) {
    // 復發：舊傷結案（永久下降不套用——人還沒真正復出），新傷同一部位。
    if (!Array.isArray(player.injuryHistory)) player.injuryHistory = [];
    player.injuryHistory.push(entry);
    const catalogEntry = injuryCatalog().find(
      (c) => c.name === injury.injuryName && c.severity === injury.severity,
    ) ?? injuryCatalog().find((c) => c.severity === injury.severity);
    if (!catalogEntry) {
      player.injury = null;
      player.health = 'healthy';
      return { recovered: true, recurred: false, appliedDecline: {} };
    }
    const next = buildInjury(player, catalogEntry, date, rng);
    next.gamesMissed = 0;
    recordNewInjury(player, next);
    return { recovered: false, recurred: true, appliedDecline: {} };
  }
  const appliedDecline = applyPermanentDecline(player, injury, opts.trainerDeclineFactor);
  entry.permanentDecline = appliedDecline;
  if (!Array.isArray(player.injuryHistory)) player.injuryHistory = [];
  player.injuryHistory.push(entry);
  player.injury = null;
  player.health = 'healthy';
  return { recovered: true, recurred: false, appliedDecline };
}

// ------------------------------------------------------------------ 風險因子（估價／行情用）

/**
 * 傷病史折扣（只看歷史，不看當前傷病）：每 1 次舊傷輕傷 ×0.99、
 * 中傷 ×0.96、重傷 ×0.88，下限 0.5。無傷病史者為 1.0（舊測試與舊
 * 經濟數字不受影響）。
 */
export function injuryHistoryDiscount(player: Player): number {
  let f = 1;
  for (const h of injuryHistoryOf(player)) {
    if (h.severity === 'major') f *= 0.88;
    else if (h.severity === 'moderate') f *= 0.96;
    else f *= 0.99;
  }
  return Math.max(0.5, f);
}

/**
 * 期望薪資用的傷病折扣：傷病史折扣 × 當前受傷折扣（輕傷 0.97、
 * 中傷 0.90、重傷 0.75；健康者為 1.0）。
 */
export function injurySalaryDiscount(player: Player): number {
  let f = injuryHistoryDiscount(player);
  const cur = player.injury;
  if (cur) {
    if (cur.severity === 'major') f *= 0.75;
    else if (cur.severity === 'moderate') f *= 0.9;
    else f *= 0.97;
  }
  return Math.max(0.5, f);
}

// ------------------------------------------------------------------ 帶傷上陣（季後賽）

export interface PlayThroughContext {
  /** 是否季後賽（例行賽不帶傷上陣） */
  isPlayoff: boolean;
  /** 系列賽戰況（由呼叫端傳入；附加賽單場淘汰戰視為 elimination） */
  seriesWins?: number;
  seriesLosses?: number;
  /** 是否為淘汰賽（輸了就出局） */
  isEliminationGame?: boolean;
  /** 第幾場（系列賽場次，1–7） */
  gameNumber?: number;
}

/** 帶傷上陣的能力打折與分鐘上限（見 BALANCE.injury.playThrough）。 */
export function playThroughPenalty(): { ratingPenalty: number; minutesCap: number } {
  const pt = BALANCE.injury.playThrough;
  return { ratingPenalty: pt.ratingPenalty, minutesCap: pt.minutesCap };
}

/**
 * 帶傷上陣決策（供 UI 呼叫，也供 AI 自動決定）：
 * - 只有輕傷能硬上（中傷／重傷一律 false）；非季後賽一律 false。
 * - playerChoice 有傳時以玩家決定為準（true＝硬上、false＝不硬上）；
 *   玩家隊未明確決定時預設不硬上（isUserTeam=true 且無 playerChoice → false）。
 * - AI：球星（Overall 高）＋淘汰賽／系列賽落後／後段場次越可能硬上，
 *   角色球員較少；以 rng 抽籤（同一種子同一輸入結果相同）。
 */
export function decidePlayThroughInjury(
  player: Player,
  ctx: PlayThroughContext,
  rng: Rng,
  opts: { playerChoice?: boolean; isUserTeam?: boolean } = {},
): boolean {
  if (opts.playerChoice !== undefined) return opts.playerChoice;
  if (!ctx.isPlayoff) return false;
  if (!player.injury || player.injury.severity !== 'minor') return false;
  if (opts.isUserTeam) return false; // 玩家隊預設不硬上，等玩家明確決定
  let chance = 0.1;
  if (player.overall >= 88) chance += 0.35;
  else if (player.overall >= 82) chance += 0.2;
  else if (player.overall < 78) chance -= 0.05;
  if (ctx.isEliminationGame) chance += 0.25;
  if (typeof ctx.seriesWins === 'number' && typeof ctx.seriesLosses === 'number') {
    if (ctx.seriesLosses > ctx.seriesWins) chance += 0.2;
  }
  if ((ctx.gameNumber ?? 1) >= 5) chance += 0.15;
  return rng.chance(clamp(chance, 0.05, 0.85));
}

/**
 * 帶傷上陣惡化判定：輕傷硬上的球員每場以 worsenProbPerGame 機率惡化
 * 為同一部位的中傷（復出日重算、當場退場）；未惡化回傳 null。
 */
export function maybeWorsenPlayThrough(
  player: Player,
  date: string,
  rng: Rng,
): Injury | null {
  const cur = player.injury;
  if (!cur || cur.severity !== 'minor') return null;
  if (!rng.chance(BALANCE.injury.playThrough.worsenProbPerGame)) return null;
  const pool = catalogBySeverity('moderate').filter((c) => c.bodyPart === cur.bodyPart);
  const entry = pool.length > 0 ? rng.pick(pool) : rng.pick(catalogBySeverity('moderate'));
  const next = buildInjury(player, entry, date, rng);
  return next;
}

// ------------------------------------------------------------------ 流程層：套用比賽傷病、每日推進

/** 傷病嚴重程度中文（通知／歷史用）。 */
export function severityZh(severity: InjurySeverity): string {
  return severity === 'minor' ? '輕傷' : severity === 'moderate' ? '中傷' : '重傷';
}

export interface ApplyInjuriesResult {
  /** 本次套用的傷病人次 */
  applied: GameInjury[];
  /** 其中屬於玩家球隊者（流程層據此暫停，見 seasonFlow.ts） */
  userTeamInjuries: GameInjury[];
}

/**
 * 把比賽產生的傷病套用到聯盟球員身上（比賽模組只回傳、不直接改聯盟）：
 * - 球員掛上 injury、health='injured'；已受傷者跳過（不覆蓋舊傷）。
 * - 玩家球隊的傷病列入 userTeamInjuries（流程層暫停通知用）。
 * - 其他球隊的中傷以上寫入 League.history（kind 'injury'）與
 *   League.injuryNotices（資訊事件列表，只留最近 50 筆）。
 */
export function applyGameInjuries(
  league: League,
  injuries: GameInjury[],
  date: string,
): ApplyInjuriesResult {
  const applied: GameInjury[] = [];
  const userTeamInjuries: GameInjury[] = [];
  if (!Array.isArray(league.disabledPlayerExceptions)) league.disabledPlayerExceptions = [];
  if (!Array.isArray(league.injuryNotices)) league.injuryNotices = [];
  for (const gi of injuries) {
    const player = findPlayer(league, gi.playerId);
    if (!player) continue;
    if (player.injury || player.health === 'injured') {
      // 帶傷上陣惡化（worsened）：舊輕傷結案記入傷病史，新中傷取而代之；
      // 其餘重複套用一律跳過（不覆蓋舊傷）。
      if (!gi.worsened || !player.injury) continue;
      const old = player.injury;
      if (!Array.isArray(player.injuryHistory)) player.injuryHistory = [];
      player.injuryHistory.push({
        bodyPart: old.bodyPart,
        injuryName: old.injuryName,
        severity: old.severity,
        gamesMissed: old.gamesMissed,
        permanentDecline: {},
        seasonYear: seasonYearForDate(old.startedOn),
        date: old.startedOn,
      });
    }
    recordNewInjury(player, gi.injury);
    applied.push(gi);
    if (player.teamId === league.userTeamId) {
      userTeamInjuries.push(gi);
    } else if (gi.injury.severity !== 'minor') {
      const expected = gi.injury.expectedReturnOn ?? '整季報銷';
      const title = `${player.nameZh ?? player.name} ${gi.injury.injuryName}（${severityZh(gi.injury.severity)}）`;
      league.history.push({
        id: `hist-${league.currentSeason}-inj-${league.history.length + 1}`,
        season: league.currentSeason,
        date,
        kind: 'injury',
        title,
        detail: `${player.nameZh ?? player.name}（${teamNameZh(league, player.teamId)}）${gi.injury.injuryName}，預計 ${expected} 復出`,
        teamId: player.teamId,
        playerId: player.id,
      } as HistoryRecord);
      league.injuryNotices.push({
        id: `notice-inj-${date}-${gi.playerId}`,
        date,
        teamId: player.teamId ?? '',
        playerId: player.id,
        injuryName: gi.injury.injuryName,
        severity: gi.injury.severity,
        expectedReturnOn: gi.injury.expectedReturnOn,
      });
    }
  }
  // 通知只留最近 50 筆（舊的先刪）。
  if (league.injuryNotices.length > 50) {
    league.injuryNotices = league.injuryNotices.slice(league.injuryNotices.length - 50);
  }
  return { applied, userTeamInjuries };
}

export interface AdvanceInjuriesResult {
  /** 本日復出的球員 id */
  recovered: string[];
  /** 本日復發的球員 id */
  recurred: string[];
  /** 推進後仍在受傷狀態的人數 */
  stillInjured: number;
}

/**
 * 每日傷病推進（流程層每天呼叫一次）：
 * - 先處理復出（到了 expectedReturnOn 者跑 recoverInjury，含復發抽籤）。
 * - 再計缺席場數：仍受傷、且所屬球隊今天有比賽、且不是今天剛受傷者，
 *   gamesMissed ＋1（今天剛受傷者本場打了一部分，不計缺席）。
 */
export function advanceInjuries(
  league: League,
  date: string,
  rng: Rng,
  opts: { gamesToday?: Set<string> } = {},
): AdvanceInjuriesResult {
  const recovered: string[] = [];
  const recurred: string[] = [];
  // 階段 8：各隊訓練員永久下降加成（復出時套用；以當日為準）。
  const declineByTeam = new Map<string, number>();
  for (const player of league.players) {
    if (!player.injury) continue;
    const before = player.injury;
    let declineFactor: number | undefined;
    if (player.teamId) {
      if (!declineByTeam.has(player.teamId)) {
        declineByTeam.set(player.teamId, staffBonusBreakdown(league, player.teamId, date).trainerDeclineFactor);
      }
      declineFactor = declineByTeam.get(player.teamId);
    }
    const result = recoverInjury(player, date, rng, { trainerDeclineFactor: declineFactor });
    if (result.recovered) recovered.push(player.id);
    else if (result.recurred) recurred.push(player.id);
    else if (player.injury) {
      // 仍受傷：今天有比賽且不是今天剛受傷者，缺席場數 ＋1。
      if (
        before.startedOn < date
        && player.teamId
        && opts.gamesToday?.has(player.teamId)
      ) {
        player.injury.gamesMissed += 1;
      }
    }
  }
  const stillInjured = league.players.filter((p) => p.injury).length;
  return { recovered, recurred, stillInjured };
}

// ------------------------------------------------------------------ 傷病特例（DPE）

function dpeList(league: League): DisabledPlayerException[] {
  if (!Array.isArray(league.disabledPlayerExceptions)) league.disabledPlayerExceptions = [];
  return league.disabledPlayerExceptions;
}

/** 某球員的傷病特例（未使用優先；皆已使用時回傳最近一筆）。 */
export function findDpe(league: League, dpeId: string): DisabledPlayerException | undefined {
  return dpeList(league).find((d) => d.id === dpeId);
}

export function dpeForPlayer(
  league: League,
  playerId: string,
): DisabledPlayerException | undefined {
  const list = dpeList(league).filter((d) => d.playerId === playerId);
  return list.find((d) => !d.used) ?? list.at(-1);
}

/** 球員年薪（合約優先、快照次之；皆無回傳 null）。 */
export function playerSalaryForDpe(league: League, player: Player): number | null {
  const c = findContract(league, player.id);
  if (c) return contractCurrentSalary(c);
  return playerCurrentSalary(player);
}

/**
 * DPE 金額 = min(受傷球員年薪 × dpeSalaryPct，全額中產 fullMLE)。
 * 年薪不明時回傳 null（無法計算，申請應被擋下）。
 */
export function dpeAmountForPlayer(
  league: League,
  player: Player,
  seasonYear: number,
): number | null {
  const salary = playerSalaryForDpe(league, player);
  if (salary === null) return null;
  return Math.min(
    Math.floor(salary * BALANCE.injury.dpeSalaryPct),
    midLevelAmount('fullMLE', seasonYear),
  );
}

/** 該傷病是否為賽季報銷（expectedReturnOn 為 null 或在本季例行賽結束日之後）。 */
export function isSeasonEndingInjury(injury: Injury, seasonYear: number): boolean {
  if (injury.isSeasonEnding) return true;
  if (injury.expectedReturnOn === null) return true;
  return injury.expectedReturnOn > seasonEndForYear(seasonYear);
}

export interface ApplyDpeResult {
  ok: boolean;
  violations: string[];
  dpe?: DisabledPlayerException;
}

/**
 * 申請傷病特例：球員須在該隊名單內、目前重傷且預計缺席到賽季結束、
 * 且該球員尚無未使用的特例。金額見 dpeAmountForPlayer，
 * 到期日＝申請日＋dpeExpiryDays。
 */
export function applyDisabledPlayerException(
  league: League,
  teamId: string,
  playerId: string,
  date: string,
): ApplyDpeResult {
  const team = findTeam(league, teamId);
  if (!team) return { ok: false, violations: [`找不到球隊 ${teamId}`] };
  const player = findPlayer(league, playerId);
  if (!player) return { ok: false, violations: [`找不到球員 ${playerId}`] };
  if (player.teamId !== teamId) {
    return { ok: false, violations: [`${player.nameZh ?? player.name} 不在${teamNameZh(league, teamId)}隊上，不能由該隊申請傷病特例`] };
  }
  const injury = player.injury;
  if (!injury) {
    return { ok: false, violations: [`${player.name} 目前沒有受傷，不能申請傷病特例`] };
  }
  const seasonYear = seasonYearForDate(date);
  if (!isSeasonEndingInjury(injury, seasonYear)) {
    return {
      ok: false,
      violations: [
        `${player.name} 的傷病（${injury.injuryName}，預計 ${injury.expectedReturnOn ?? '未定'} 復出）並非賽季報銷，`
        + '只有預計缺席到賽季結束的傷病才能申請傷病特例',
      ],
    };
  }
  const existing = dpeForPlayer(league, playerId);
  if (existing && !existing.used) {
    return { ok: false, violations: [`${player.name} 已有一筆未使用的傷病特例（${existing.id}），不能重複申請`] };
  }
  const amount = dpeAmountForPlayer(league, player, seasonYear);
  if (amount === null) {
    return { ok: false, violations: [`無法確認 ${player.name} 的年薪，傷病特例金額算不出來`] };
  }
  const dpe: DisabledPlayerException = {
    id: `DPE-${teamId}-${playerId}-${date}`,
    teamId,
    playerId,
    injuryId: injury.id,
    amount,
    createdDate: date,
    expiryDate: addDaysISO(date, BALANCE.injury.dpeExpiryDays),
    used: false,
  };
  dpeList(league).push(dpe);
  return { ok: true, violations: [], dpe };
}

/**
 * 使用傷病特例（簽約／交易成交時呼叫）：未使用且未過期才能用，
 * 用掉即標 used=true（每筆特例只能用一次；部分消耗不支援，
 * 用掉就是整筆額度一次用完）。
 */
export function useDpe(
  league: League,
  dpeId: string,
  date: string,
): { ok: boolean; violations: string[]; dpe?: DisabledPlayerException } {
  const dpe = findDpe(league, dpeId);
  if (!dpe) return { ok: false, violations: [`找不到傷病特例 ${dpeId}`] };
  if (dpe.used) return { ok: false, violations: [`傷病特例 ${dpeId} 已經使用過了，每筆特例只能用一次`] };
  if (date > dpe.expiryDate) {
    return { ok: false, violations: [`傷病特例 ${dpeId} 已於 ${dpe.expiryDate} 到期，不能再使用`] };
  }
  dpe.used = true;
  return { ok: true, violations: [], dpe };
}

/** 移除已過期的傷病特例（到期日 < date 者；回傳移除清單）。 */
export function removeExpiredDpes(league: League, date: string): DisabledPlayerException[] {
  const removed: DisabledPlayerException[] = [];
  const kept: DisabledPlayerException[] = [];
  for (const d of dpeList(league)) {
    if (d.expiryDate < date) removed.push(d);
    else kept.push(d);
  }
  league.disabledPlayerExceptions = kept;
  return removed;
}

// ------------------------------------------------------------------ 供其他模組用的小匯出（避免重複實作）

/** 某隊當天是否有比賽（供 advanceInjuries 的 gamesToday 計算用）。 */
export function teamsPlayedOn(games: Game[], date: string): Set<string> {
  const out = new Set<string>();
  for (const g of games) {
    if (g.date !== date || g.status !== 'final') continue;
    out.add(g.homeTeamId);
    out.add(g.awayTeamId);
  }
  return out;
}
