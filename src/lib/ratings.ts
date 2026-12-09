/**
 * 能力值換算方法（階段 1，全部標「估算」）
 * ============================================================
 * 沒有任何官方能力值來源（2K 評分是商業機密、每年重算），所以用
 * 2025-26 真實場均數據 + 出賽／上場時間 + 年齡曲線換算。
 * 公式全部是線性分段映射，寫死在這裡，任何人用同一份 stats 都會算出同一組數字，
 * 可以重現、可以驗證、可以調。
 *
 * 換算總則：
 * - 每項能力 = 基準分 + 數據驅動加分，再夾在 [25, 99]。
 * - 樣本太小（gp < 20 或 mpg < 10）時，數據權重打 5 折，往位置平均靠攏，
 *   避免一名只打 3 場的球員因為一場爆發被算成 90 分。
 * - 防守、體能、心理沒有公開逐項數據，改用：位置先驗 + 抄截／阻攻 + 出賽穩定度
 *   + 年齡，明確標為「先驗估算」，不假裝是實測。
 * - Overall = 六大類加權平均（權重見 config），依位置不同。
 * - Potential = Overall + 年齡成長空間（19–24 歲 +4～+12，25–29 歲 +0～+3，30 歲以上 = Overall），
 *   再夾在 [Overall, 99]。這是「球探眼中的上限估計」，不是真值。
 */
import { BALANCE } from '../config.ts';
import type { Player, PlayerTendencies, Position, Ratings, SeasonStats } from '../types.ts';

const clamp = (v: number, lo = 25, hi = 99) => Math.max(lo, Math.min(hi, Math.round(v)));
/**
 * 數據可信度：出賽越多、上場越多，越相信數據。
 * 2026-12-07 修正（2K Top 100 校準時發現的真問題）：
 * 原公式只看 gp，導致只打 36 場但每場 29 分鐘的球星（如 Giannis）被打 8 折、
 * 只打 16 場的 Tatum 被打 6 折，Overall 直接少 6–12 分。
 * 但 36 場 × 29 分鐘 ≈ 1000 分鐘的上場樣本其實很大，場均數據已經可信。
 * 所以改以「總上場分鐘數」為準：mpg 高者設權重下限（mpg≥28 → ≥0.9；mpg≥20 → ≥0.8），
 * 低上場時間的小樣本（mpg<10）仍維持原折扣，避免一場爆發被高估。
 */
export function sampleWeight(s: SeasonStats): number {
  const gp = s.gp ?? 0, mpg = s.mpg ?? 0;
  let w: number;
  if (gp >= 60 && mpg >= 20) w = 1;
  else if (gp >= 30 && mpg >= 12) w = 0.8;
  else if (gp >= 10) w = 0.6;
  else w = 0.5;
  if (mpg >= 28) w = Math.max(w, 0.9);
  else if (mpg >= 20) w = Math.max(w, 0.8);
  return w;
}

/** 位置先驗：沒有數據時各項的起點（聯盟平均輪替水準） */
const PRIOR: Record<Position, Partial<Ratings>> = {
  PG:  { closeShot: 68, midRange: 68, threePoint: 66, freeThrow: 74, layup: 72, standingDunk: 45, drivingDunk: 55, postControl: 45, hands: 70, ballHandle: 76, speedWithBall: 76, passingAccuracy: 76, passingVision: 74, passingIQ: 74, interiorDefense: 55, perimeterDefense: 68, steal: 66, block: 45, helpDefenseIQ: 66, lateralQuickness: 74, offensiveRebound: 45, defensiveRebound: 58, speed: 78, acceleration: 78, strength: 55, vertical: 68, stamina: 76, hustle: 70, durability: 70, offensiveConsistency: 68, defensiveConsistency: 66, intangibles: 68 },
  SG:  { closeShot: 70, midRange: 70, threePoint: 68, freeThrow: 74, layup: 72, standingDunk: 55, drivingDunk: 65, postControl: 50, hands: 70, ballHandle: 70, speedWithBall: 72, passingAccuracy: 68, passingVision: 66, passingIQ: 68, interiorDefense: 58, perimeterDefense: 70, steal: 66, block: 50, helpDefenseIQ: 66, lateralQuickness: 74, offensiveRebound: 48, defensiveRebound: 60, speed: 78, acceleration: 78, strength: 60, vertical: 72, stamina: 76, hustle: 70, durability: 70, offensiveConsistency: 68, defensiveConsistency: 66, intangibles: 68 },
  SF:  { closeShot: 70, midRange: 68, threePoint: 66, freeThrow: 72, layup: 72, standingDunk: 62, drivingDunk: 68, postControl: 58, hands: 70, ballHandle: 66, speedWithBall: 68, passingAccuracy: 66, passingVision: 64, passingIQ: 66, interiorDefense: 62, perimeterDefense: 70, steal: 66, block: 55, helpDefenseIQ: 68, lateralQuickness: 72, offensiveRebound: 55, defensiveRebound: 64, speed: 76, acceleration: 76, strength: 66, vertical: 72, stamina: 76, hustle: 70, durability: 70, offensiveConsistency: 68, defensiveConsistency: 66, intangibles: 68 },
  PF:  { closeShot: 72, midRange: 66, threePoint: 60, freeThrow: 70, layup: 72, standingDunk: 68, drivingDunk: 66, postControl: 66, hands: 70, ballHandle: 58, speedWithBall: 58, passingAccuracy: 62, passingVision: 58, passingIQ: 62, interiorDefense: 68, perimeterDefense: 64, steal: 60, block: 62, helpDefenseIQ: 68, lateralQuickness: 66, offensiveRebound: 66, defensiveRebound: 70, speed: 70, acceleration: 70, strength: 74, vertical: 70, stamina: 74, hustle: 70, durability: 70, offensiveConsistency: 68, defensiveConsistency: 66, intangibles: 68 },
  C:   { closeShot: 74, midRange: 58, threePoint: 50, freeThrow: 66, layup: 72, standingDunk: 76, drivingDunk: 62, postControl: 70, hands: 68, ballHandle: 50, speedWithBall: 50, passingAccuracy: 58, passingVision: 55, passingIQ: 60, interiorDefense: 72, perimeterDefense: 55, steal: 55, block: 70, helpDefenseIQ: 68, lateralQuickness: 58, offensiveRebound: 70, defensiveRebound: 74, speed: 62, acceleration: 62, strength: 80, vertical: 68, stamina: 72, hustle: 70, durability: 70, offensiveConsistency: 68, defensiveConsistency: 66, intangibles: 68 },
};

/** 位置先驗的公開別名（階段 6 選秀生成共用：新秀能力值以此為底，再加原型傾向與亂數） */
export const POSITION_PRIOR = PRIOR;

export function ratingsFromStats(pos: Position, s: SeasonStats, age: number): Ratings {
  const p = PRIOR[pos];
  const w = sampleWeight(s);
  // blend(prior, delta)：先驗分數 + 數據增量 × 樣本權重，再夾在 [25, 99]。
  // delta 是相對增量（可正可負），不是絕對分數。
  const blend = (prior: number, delta: number) => clamp(prior + delta * w);
  const ppg = s.ppg ?? 0, rpg = s.rpg ?? 0, apg = s.apg ?? 0;
  const spg = s.spg ?? 0, bpg = s.bpg ?? 0;
  const fg = s.fgPct ?? 0.45, tp = s.threePct ?? 0.33, ft = s.ftPct ?? 0.75;
  const mpg = s.mpg ?? 0, gp = s.gp ?? 0;
  // 2026-12-07 加入：每分鐘產量。只看場均會低估「上場時間少但效率極高」的球星
  // （例如 28.9 分鐘拿 27.6 分的 Giannis，ppg 和打滿 35 分鐘的球員差不多，但每分鐘產量高得多）。
  // 這是真實數據的訊號，不是為了湊 2K 數字：三項加成都設上下限，避免極端值暴衝。
  const ppm = mpg > 0 ? ppg / mpg : 0; // 每分鐘得分
  const rpm = mpg > 0 ? rpg / mpg : 0; // 每分鐘籃板
  const apm = mpg > 0 ? apg / mpg : 0; // 每分鐘助攻
  // 每分鐘產量只在總上場分鐘數足夠時才採信（gp×mpg ≥ 400 分鐘，約等於 15 場先發）。
  // 否則 3 場 8 分鐘拿 25 分會算出每分鐘 3.1 分的荒謬效率，把小樣本守門規則衝破。
  const totalMin = gp * mpg;
  const effGate = totalMin >= 400 ? 1 : 0;
  const effScore = clamp((ppm - 0.55) * 30, -4, 10) * effGate;
  const effReb = clamp((rpm - 0.22) * 40, -3, 6) * effGate;
  const effAst = clamp((apm - 0.15) * 30, -3, 8) * effGate;

  // 得分：ppg 是主驅動，命中率微調；三分看 threePct，罰球看 ftPct
  // 注意：scoring 回傳的是「相對先驗的增量」，不能先 clamp（小增量會被 25 下限吃掉），最後由 blend 統一 clamp。
  const scoring = (base: number, v: number) => base + v;
  return {
    closeShot: blend(p.closeShot!, scoring(0, (fg - 0.45) * 120 + Math.min(ppg, 30) * 0.55 + effScore)),
    midRange: blend(p.midRange!, scoring(0, (fg - 0.45) * 80 + Math.min(ppg, 30) * 0.4 + effScore)),
    threePoint: blend(p.threePoint!, scoring(0, (tp - 0.33) * 180 + Math.min(ppg, 30) * 0.25)),
    freeThrow: clamp(45 + ft * 55),
    layup: blend(p.layup!, scoring(0, (fg - 0.45) * 100 + Math.min(ppg, 30) * 0.5 + effScore)),
    standingDunk: blend(p.standingDunk!, scoring(0, Math.min(rpg, 12) * 1.2 + (pos === 'C' || pos === 'PF' ? 4 : -2))),
    drivingDunk: blend(p.drivingDunk!, scoring(0, Math.min(ppg, 30) * 0.6 + effScore)),
    postControl: blend(p.postControl!, scoring(0, (fg - 0.45) * 90 + Math.min(rpg, 12) * 0.8)),
    hands: blend(p.hands!, scoring(0, Math.min(apg, 10) * 0.8 + Math.min(rpg, 12) * 0.5)),
    // 組織：助攻主驅動
    ballHandle: blend(p.ballHandle!, scoring(0, Math.min(apg, 12) * 1.6 + Math.min(ppg, 30) * 0.3)),
    speedWithBall: blend(p.speedWithBall!, scoring(0, Math.min(apg, 12) * 1.0 + Math.min(ppg, 30) * 0.3)),
    passingAccuracy: blend(p.passingAccuracy!, scoring(0, Math.min(apg, 12) * 2.0 + effAst)),
    passingVision: blend(p.passingVision!, scoring(0, Math.min(apg, 12) * 2.2 + effAst)),
    passingIQ: blend(p.passingIQ!, scoring(0, Math.min(apg, 12) * 1.8 + effAst)),
    // 防守：抄截／阻攻是唯一公開防守數據，其餘用先驗＋出賽穩定度
    interiorDefense: blend(p.interiorDefense!, scoring(0, Math.min(bpg, 3) * 6 + Math.min(spg, 2.5) * 2)),
    perimeterDefense: blend(p.perimeterDefense!, scoring(0, Math.min(spg, 2.5) * 7 + Math.min(bpg, 3) * 2)),
    steal: clamp(45 + Math.min(spg, 2.5) * 16),
    block: clamp(40 + Math.min(bpg, 3.5) * 15),
    helpDefenseIQ: blend(p.helpDefenseIQ!, scoring(0, Math.min(spg + bpg, 4) * 3)),
    lateralQuickness: blend(p.lateralQuickness!, scoring(0, Math.min(spg, 2.5) * 3)),
    // 籃板：rpg 主驅動
    offensiveRebound: clamp(35 + Math.min(rpg, 14) * 4.2 + effReb),
    defensiveRebound: clamp(40 + Math.min(rpg, 14) * 3.8 + effReb),
    // 身體：沒有公開體測數據，用先驗＋年齡微調；durability 用出賽率
    speed: p.speed!, acceleration: p.acceleration!, strength: p.strength!, vertical: p.vertical!,
    stamina: clamp(55 + Math.min(mpg, 38) * 1.0),
    hustle: blend(p.hustle!, scoring(0, Math.min(rpg + spg, 12) * 1.0)),
    durability: clamp(45 + Math.min(gp, 82) * 0.55),
    // 心理：先驗為主，穩定出賽＋高上場時間微幅加分
    offensiveConsistency: blend(p.offensiveConsistency!, scoring(0, Math.min(gp, 82) * 0.08 + Math.min(mpg, 36) * 0.2)),
    defensiveConsistency: blend(p.defensiveConsistency!, scoring(0, Math.min(gp, 82) * 0.08)),
    intangibles: p.intangibles!,
  };
}

function categoryAvg(r: Ratings, keys: (keyof Ratings)[]): number {
  return keys.reduce((a, k) => a + r[k], 0) / keys.length;
}

/**
 * 六大類能力分組（階段 6 修正回合：資訊隱藏的選秀前視圖與簽約後視圖共用）。
 * keys 與 computeOverall 的加權分組完全一致；label 為介面顯示用中文名。
 */
export const RATING_CATEGORIES = {
  scoring: { label: '得分', keys: ['closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk', 'postControl'] },
  playmaking: { label: '組織', keys: ['ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision', 'passingIQ'] },
  defense: { label: '防守', keys: ['interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ', 'lateralQuickness'] },
  rebounding: { label: '籃板', keys: ['offensiveRebound', 'defensiveRebound'] },
  physical: { label: '身體', keys: ['speed', 'acceleration', 'strength', 'vertical', 'stamina'] },
  mental: { label: '心理', keys: ['offensiveConsistency', 'defensiveConsistency', 'intangibles'] },
} as const satisfies Record<string, { label: string; keys: readonly (keyof Ratings)[] }>;

export type RatingCategory = keyof typeof RATING_CATEGORIES;

/** 六大類平均（四捨五入為整數；簽約後視圖「照實顯示」當前能力用）。 */
export function categoryAverages(r: Ratings): Record<RatingCategory, number> {
  const out = {} as Record<RatingCategory, number>;
  for (const [cat, def] of Object.entries(RATING_CATEGORIES) as Array<[RatingCategory, { keys: readonly (keyof Ratings)[] }]>) {
    out[cat] = Math.round(categoryAvg(r, [...def.keys]));
  }
  return out;
}

/**
 * Overall 校準（2026-12-07 實測後加入）：
 * 各單項能力值是可信的（Jokic closeShot 99、SGA ballHandle 96），但六大類平均後
 * 會被「與該位置無關的弱項」（例如後衛的 standingDunk、中鋒的 threePoint 先驗）
 * 往中間拉，導致全聯盟最高只有 79、明星與先發分不開。
 * 所以 Overall 在加權平均後再做一次線性校準：raw 57→55、68→75、74→86、79→95，
 * 讓分布接近真實 2K  spread（巨星 93–96、先發 80–88、輪替 70–79、板凳末端 55–68）。
 * 校準只動 Overall，不動任何單項能力值；公式與錨點寫死在這裡，可重現。
 */
/**
 * Overall 校準（2026-12-08 第三次校準，取代舊線性公式）：
 * 舊公式 55 + (raw-57)*1.82 把角色球員普遍推上 85+（Kessler 92、Sexton 85、Pritchard 86），
 * 與 2K 公開評分對不上。新公式是分位數對照：以 442 名同時有我方 raw 值與 2K Overall 的球員為錨點，
 * 取 2K 各區間切點對應的 raw 值作轉折點，分段線性對照（見下表），使估算值的分布貼近 2K 的分布。
 * 錨點（raw → Overall）：55→60、57→66、66.9→76、73.5→85、76.8→93、80.1→98。
 * 注意：單調對照修不了個別球員的偏差（Kessler 的 raw 本來就高，對照後仍約 92）；
 * 球隊名單球員的 Overall 直接採用 2K 值（標「2K」），本公式只用於無 2K 值的估算球員（自由球員／G League 池等）。
 */
const CALIBRATION_ANCHORS: Array<[number, number]> = [
  [55, 60], [57, 66], [66.9, 76], [73.5, 85], [76.8, 93], [80.1, 98],
];
export function calibrateOverall(raw: number): number {
  const pts = CALIBRATION_ANCHORS;
  if (raw <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (raw <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      return clamp(Math.round(y0 + ((raw - x0) / (x1 - x0)) * (y1 - y0)), 55, 98);
    }
  }
  return 98;
}

export function computeOverall(pos: Position, r: Ratings): number {
  const w = BALANCE.ratings.overallWeights[pos];
  const raw =
    w.scoring * categoryAvg(r, [...RATING_CATEGORIES.scoring.keys]) +
    w.playmaking * categoryAvg(r, [...RATING_CATEGORIES.playmaking.keys]) +
    w.defense * categoryAvg(r, [...RATING_CATEGORIES.defense.keys]) +
    w.rebounding * categoryAvg(r, [...RATING_CATEGORIES.rebounding.keys]) +
    w.physical * categoryAvg(r, [...RATING_CATEGORIES.physical.keys]) +
    w.mental * categoryAvg(r, [...RATING_CATEGORIES.mental.keys]);
  return calibrateOverall(raw);
}

export function estimatePotential(overall: number, age: number): number {
  let headroom = 0;
  if (age <= 21) headroom = 12;
  else if (age <= 24) headroom = 7;
  else if (age <= 29) headroom = 3;
  else headroom = 0;
  return clamp(Math.max(overall, overall + headroom), overall, 99);
}

/** 完整流程：stats → ratings → overall → potential */
export function buildPlayerRatings(pos: Position, stats: SeasonStats, age: number) {
  const ratings = ratingsFromStats(pos, stats, age);
  const overall = computeOverall(pos, ratings);
  return { ratings, overall, potential: estimatePotential(overall, age) };
}

// ------------------------------------------------------------------ 出手傾向（階段 2 修正）
/**
 * 出手傾向（2026-12-08 改以 2025-26 真實出手數據為主，見 shooting-attempts-2025-26.json）
 * =================================================================================
 * 背景：舊版 sim.ts 直接拿 threePct 換算的 threePoint 能力值當出手權重，導致
 * Walker Kessler（三分命中率高達 75%，5 場小樣本）整季投 420 顆三分——命中率是
 * 「準不準」，不是「投多少」，絕不能拿命中率當出手量。第一版修正改以位置先驗＋
 * ppg 硬上限推算，Kessler 降到約 7 顆／季，但後衛頂端仍偏高（Doncic 12.2 顆／場，
 * 真實約 10.8 顆／場），因為沒有真實出手次數。
 *
 * 實測路徑（有 BRef FGA／3PA／USG% 者，tendencySource = 'measured'）：
 * - usage：真實 USG% 為主，夾在 [8, 40]；小樣本以總出手次數向公式估算值縮估。
 * - 三分佔比：實測 3PA／FGA 為主，向先驗縮估：three = w×實測 + (1−w)×先驗，
 *   w = 總出手次數／(總出手次數 + 200)，總出手次數 = FGA × 出賽場次（BRef 場次）。
 *   例：Doncic 1459 次 → w 0.88；Kessler 37 次 → w 0.16；Duren 805 次 0 顆三分 → w 0.80。
 *   先驗 = 位置先驗 × skillAdj，threePoint 能力值超過 75 以 75 計（小樣本 99 分不可信）。
 *   估算路徑的長人三分改以同類型實測球員平均推算（2026-12-08 步驟 0，ppg 硬上限已刪除），
 *   有實測數據者本來就不用——Lopez 實測 4.2 顆／場、佔比 0.58，自會回到約 250 顆／季；
 *   Duren 實測 0.0，自會回到低量。
 * - 中距離／切入／低位／擋拆：BRef 無此拆分，維持位置先驗 × 能力值微調，
 *   再按比例縮放到加總 (1 − 三分佔比)。
 *
 * 估算路徑（無數據者、新秀／整季報銷、G League 來源，tendencySource = 'estimated'）：
 * ppg 推算 usage、位置先驗；C 的三分佔比改以同類型實測球員平均推算（2026-12-08 步驟 0，
 * 見 peerThreeShare：同位置＋threePoint 能力值相近的實測球員三分傾向平均；無同類型數據時
 * 退回位置先驗）。舊版 ppg 硬上限（ppg <15 → 0.01、15–18 → 0.10、≥18 → 0.30）已刪除，
 * 連同 threeBase／threePerRating／threeRatingFloor／bigThreeCap* 六鍵一併移出 BALANCE.tendencies。
 *
 * 小樣本量測修正（2026-12-08 第 5 步，見 career-attempts-2026-12-08.json）：
 * 該季小樣本（gp<20 或總 FGA<150）的球員，單季測得的三分佔比不可信，改以生涯三分佔比為主：
 * three = wCareer×生涯佔比 + (1−wCareer)×先驗，wCareer = 生涯總 FGA／(生涯總 FGA＋200)，
 * 與實測路徑共用 shrinkK=200；usage 不動（仍以該季 USG%／公式值計）。
 * 無 2025-26 數據者只有生涯總出手 ≥150 才套用生涯佔比（usage 維持公式估算），此時
 * tendencySource 改為 'measured'；不足 150 者與無生涯數據者維持估算路徑。
 * G League 來源者一律不採用生涯數據（沿用 useMeasured=false 規則）。
 * 例：Kessler 0.068→0.046（生涯佔比 0.0470、wCareer 0.875）、Tatum 0.469→0.404、
 * Garland 0.494→0.408、Trae Young 0.480→0.412、JJJ 0.321→0.350（生涯佔比 0.3492，
 * 舊生涯值誤取 0.4424 已更正）、Harper Jr. 0.531→0.565（舊值誤用父輩數據 0.1516，
 * 本人 0.7024）、Nance Jr. 0.376→0.239（舊值誤用父輩數據 0.0047，本人 0.2326）、
 * Bamba 0.027→0.366（生涯佔比 0.3978）；樣本充足者（Doncic、Curry、SGA 等）零更動。
 *
 * 注意：BRef 是真實世界的 2025-26，名單是虛構時間線的季中快照，兩邊場次／得分
 * 會有出入（見 shooting-attempts-2025-26-notes.md）；本函式只取「率」類數據
 * （3PA／FGA、USG%），不取水準類數據。
 */
export interface AttemptData {
  /** 每場平均出手次數（BRef per-game） */
  fga: number; fg3a: number; fta: number;
  /** 進階表 USG%（0–100），沒有為 null */
  usgPct: number | null;
  /** BRef 該季出賽場次（縮估權重用） */
  gp: number | null;
}

/** 是否採用實測路徑（assemble.ts／enrichPlayer 以同一條件決定 tendencySource） */
export function usesMeasuredAttempts(attempts: AttemptData | null | undefined, useMeasured = true): boolean {
  return useMeasured && !!attempts && attempts.fga > 0;
}

/**
 * 生涯出手數據（BRef 生涯每場表 tfoot 生涯列，見 career-attempts-2026-12-08.json）。
 * 只取三分佔比（careerFg3aTot／careerFgaTot）與生涯總出手次數；不取水準類數據。
 */
export interface CareerAttemptData {
  /** 生涯總出手次數（FGA 總數） */
  careerFgaTot: number;
  /** 生涯三分佔比（3PA／FGA）；生涯 0 出手者為 null，視同無生涯數據 */
  careerThreeShare: number | null;
}

/**
 * 小樣本定義（2026-12-08 修正第 5 步）：該季 gp<20 或該季總 FGA（fga×gp）<150，
 * 以 shooting-attempts 檔為準。該季樣本這麼小的球員，單季測得的三分佔比不可信
 * （Kessler 5 場 0.216、JJJ 3 場 0.307），須以生涯值為主。
 */
export function isSmallSample(attempts: AttemptData | null | undefined): boolean {
  if (!attempts || !(attempts.fga > 0)) return false;
  const gp = attempts.gp ?? 0;
  return gp < 20 || attempts.fga * gp < 150;
}

/**
 * 是否以生涯三分佔比取代／補足該季測得值（2026-12-08 修正第 5 步）：
 * - 有該季數據但小樣本：有生涯數據（share 非 null 且總出手 >0）即取代。
 * - 無 2025-26 數據（attempts 為 null 或 fga 為 null）：只有生涯總出手 ≥150 才套用；
 *   生涯樣本也不足者維持估算路徑。
 * - G League 來源一律不採用（useMeasured=false 時回傳 false，沿用既有規則）。
 * usage 不受影響（仍以該季 USG%／公式值計）；其餘四項出手比例的算法也不變。
 */
export function usesCareerThreeShare(
  attempts: AttemptData | null | undefined,
  career: CareerAttemptData | null | undefined,
  useMeasured = true,
): boolean {
  if (!useMeasured || !career || career.careerThreeShare == null || !(career.careerFgaTot > 0)) return false;
  if (!attempts || !(attempts.fga > 0)) return career.careerFgaTot >= 150;
  return isSmallSample(attempts);
}
export interface TendencyTeamContext {
  /** 同隊輪替球員依目標分鐘加權的預期總得分；未提供時以聯盟平均 112 估算 */
  teamPpg?: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** 能力值微調因子：50 分 → 0.7、75 分 → 1.0、99 分 → 1.3（見 BALANCE.tendencies） */
function skillAdj(skill: number): number {
  const t = BALANCE.tendencies;
  return Math.max(t.skillAdjLow, Math.min(t.skillAdjHigh, 0.7 + 0.6 * (skill - 50) / 50));
}

/**
 * 同類型球員三分佔比平均（2026-12-08 步驟 0，取代 C 估算路徑的 ppg 硬上限）：
 * 同位置＋threePoint 能力值相近的實測球員（tendencySource = 'measured'）三分傾向平均。
 * 能力值帶寬 ±10 起，逐級放寬到 ±15／±20／±30／全位置，直到帶內 ≥3 人；
 * 全位置實測者不足 3 人時用該位置全部實測者平均；該位置完全無實測者回傳 null
 * （呼叫端退回位置先驗）。平均數會被空間型長人拉高（C 的 tp≈50 帶內 n=60、平均 0.142、
 * 中位數 0.083），見設計文件 §9.8 續續續；估算路徑的球員皆為深板凳／雙向，模擬影響極小。
 */
export interface PeerThreeShare {
  /** 同類型實測球員三分傾向平均（0–1，已四捨五入到千分位） */
  share: number;
  /** 帶內實測球員數 */
  peers: number;
  /** 實際使用的能力值帶寬 */
  band: number;
}

export function peerThreeShare(
  players: ReadonlyArray<{
    position: Position;
    ratings: Pick<Ratings, 'threePoint'>;
    tendencies?: Pick<PlayerTendencies, 'three'> | null;
    tendencySource?: 'measured' | 'estimated';
  }>,
  position: Position,
  threePoint: number,
): PeerThreeShare | null {
  const measured = players.filter((p) => p.tendencySource === 'measured' && p.tendencies != null);
  for (const band of [10, 15, 20, 30, Number.POSITIVE_INFINITY]) {
    const inBand = measured.filter(
      (p) => p.position === position && Math.abs(p.ratings.threePoint - threePoint) <= band,
    );
    if (inBand.length >= 3) {
      const mean = inBand.reduce((s, p) => s + p.tendencies!.three, 0) / inBand.length;
      return { share: Math.round(mean * 1000) / 1000, peers: inBand.length, band };
    }
  }
  const all = measured.filter((p) => p.position === position);
  if (all.length === 0) return null;
  const mean = all.reduce((s, p) => s + p.tendencies!.three, 0) / all.length;
  return { share: Math.round(mean * 1000) / 1000, peers: all.length, band: Number.POSITIVE_INFINITY };
}

export function computeTendencies(
  position: Position,
  stats: SeasonStats,
  ratings: Ratings,
  teamContext?: TendencyTeamContext,
  attempts?: AttemptData | null,
  useMeasured = true,
  career?: CareerAttemptData | null,
  peerThree?: number | null,
): PlayerTendencies {
  const t = BALANCE.tendencies;
  const ppg = stats.ppg ?? 0;
  const hasStats = (stats.gp ?? 0) > 0 || ppg > 0 || (stats.mpg ?? 0) > 0;
  const measured = usesMeasuredAttempts(attempts, useMeasured);
  // 生涯三分佔比取代／補足（2026-12-08 修正第 5 步）：只動三分佔比的量測來源，usage 與其餘四項不動
  const useCareer = usesCareerThreeShare(attempts, career, useMeasured);

  // ---- usage（公式估算值，先算出來；實測路徑再向真實 USG% 縮估） ----
  let formulaUsage: number;
  if (hasStats && ppg > 0) {
    const teamPpg = teamContext?.teamPpg && teamContext.teamPpg > 0 ? teamContext.teamPpg : t.defaultTeamPpg;
    formulaUsage = t.usageBase + t.usagePerShare * (ppg / teamPpg);
  } else {
    // 無數據：以 Overall 估算（ratings 是位置先驗換算的，Overall 亦同）
    const overall = computeOverall(position, ratings);
    formulaUsage = 8 + (overall - 60) * t.usageNoStatsPerOverall;
  }
  formulaUsage = Math.max(t.usageMin, Math.min(t.usageMax, formulaUsage));
  if (!hasStats) formulaUsage = Math.min(formulaUsage, t.usageNoStatsMax);

  // 縮估權重（實測路徑）：總出手次數越多，實測佔比越高
  const totalFga = measured ? (attempts!.fga * (attempts!.gp ?? stats.gp ?? 0)) : 0;
  const w = measured ? totalFga / (totalFga + t.shrinkK) : 0;

  let usage: number;
  if (measured && attempts!.usgPct != null) {
    usage = w * attempts!.usgPct + (1 - w) * formulaUsage;
    usage = Math.max(t.usageMeasuredMin, Math.min(t.usageMeasuredMax, usage));
  } else {
    usage = formulaUsage;
  }
  usage = Math.round(usage * 10) / 10;

  // ---- 出手比例 ----
  const prior = t.prior[position];
  const driveSkill = (ratings.layup + ratings.drivingDunk) / 2;
  const postSkill = (ratings.postControl + ratings.closeShot) / 2;
  const pnrSkill = (ratings.layup + ratings.ballHandle) / 2;
  // 先驗三分佔比：位置先驗 × 能力微調；threePoint 超過 75 以 75 計（小樣本 99 分不可信）
  const priorThree = prior.three * skillAdj(Math.min(ratings.threePoint, t.threeRatingCap));
  let three: number;
  if (useCareer) {
    // 生涯路徑（2026-12-08 修正第 5 步）：三分佔比以生涯值為主，向先驗縮估，
    // 權重與實測路徑共用同一 shrinkK=200：wCareer = 生涯總 FGA／(生涯總 FGA＋200)。
    // 例：Kessler 生涯 1404 次 → w 0.875，0.875×0.0470＋0.125×先驗 ≈ 0.046；
    // Tatum 生涯 11134 次 → w 0.982，≈ 0.404。usage 仍走上面實測／公式分支，不動。
    const wCareer = career!.careerFgaTot / (career!.careerFgaTot + t.shrinkK);
    three = wCareer * career!.careerThreeShare! + (1 - wCareer) * priorThree;
  } else if (measured) {
    // 實測路徑：三分佔比 = 實測 3PA／FGA 向先驗縮估；長人 ppg 硬上限不用
    const measuredThree = attempts!.fg3a / attempts!.fga;
    three = w * measuredThree + (1 - w) * priorThree;
  } else {
    // 估算路徑（2026-12-08 步驟 0）：位置先驗 × 能力微調；C 另以同類型實測球員平均取代
    // （assemble.ts 兩遍計算時傳入 peerThree；無同類型數據時退回位置先驗）。
    // 舊版 C 公式（threeBase + (threePoint−40) × threePerRating 再依 ppg 硬上限 0.01／0.10／0.30）
    // 已刪除：ppg 硬上限是用得分水準猜出手率，低得分長人一律壓到 0.01、高得分長人才放寬，
    // 與球員真實三分出手率無關；命中率公式本身也會把高命中率長人（如 threePoint 99 的 Kessler）
    // 推到 0.65 的荒謬佔比。球員真實三分出手率應由同類型實測球員的平均推算。
    three = priorThree;
    if (position === 'C' && peerThree != null) {
      three = peerThree;
    }
  }
  three = clamp01(three);

  // 其餘四項：位置先驗 × 能力微調，再按比例縮放到加總 (1 − 三分佔比)
  const othersRaw = {
    midRange: prior.midRange * skillAdj(ratings.midRange),
    drive: prior.drive * skillAdj(driveSkill),
    post: prior.post * skillAdj(postSkill),
    pickAndRoll: prior.pickAndRoll * skillAdj(pnrSkill),
  };
  const othersTotal = othersRaw.midRange + othersRaw.drive + othersRaw.post + othersRaw.pickAndRoll;
  const scale = othersTotal > 0 ? (1 - three) / othersTotal : 0;

  // 四捨五入到千分位，把餘差補進最大項，保證五項精確加總為 1
  const keys = ['three', 'midRange', 'drive', 'post', 'pickAndRoll'] as const;
  const raw: Record<(typeof keys)[number], number> = {
    three,
    midRange: othersRaw.midRange * scale,
    drive: othersRaw.drive * scale,
    post: othersRaw.post * scale,
    pickAndRoll: othersRaw.pickAndRoll * scale,
  };
  const out = {} as Record<(typeof keys)[number], number>;
  let sum = 0;
  let maxKey: (typeof keys)[number] = 'drive';
  for (const k of keys) {
    out[k] = Math.round(clamp01(raw[k]) * 1000) / 1000;
    sum += out[k];
    if (out[k] > out[maxKey]) maxKey = k;
  }
  out[maxKey] = Math.round((out[maxKey] + (1 - sum)) * 1000) / 1000;
  // FGA 佔比（僅實測路徑）：出手挑選用的權重，見 types.ts PlayerTendencies.fgaRate。
  // 數學上 usage_fga ∝ FGA／MP（USG% 公式裡的 FTA／失誤項與分母約掉，只剩全隊常數），
  // 故直接以 FGA／MP 計算，不必另補失誤數據；歸一到 usage 尺度（平均 20）。
  // 注意：這不是傾向數據的改動，是新增的獨立欄位；五項傾向值本身未動。
  let fgaRate: number | undefined;
  if (measured && attempts!.fga > 0 && (stats.mpg ?? 0) > 0) {
    fgaRate = Math.round(((attempts!.fga / stats.mpg) / t.fgaPerMinLeagueAvg * 20) * 10) / 10;
  }
  return { usage, ...out, ...(fgaRate != null ? { fgaRate } : {}) };
}

/**
 * 同隊輪替預期總得分（usage 的分母）：輪替球員 2025-26 ppg 依目標分鐘加權，
 * ppg × targetMinutes/mpg，比率夾在 [0.3, 1.2]（無 mpg 者取 0.7）；
 * 全隊無數據時回傳聯盟平均 112。sim.ts 與 assemble.ts 共用，避免兩邊公式分叉。
 */
export function estimateTeamPpg(
  playersById: Map<string, { stats2025_26?: SeasonStats | null }>,
  rotation: { starters: string[]; benchOrder: string[]; targetMinutes: Record<string, number> },
): number {
  let teamPpg = 0;
  for (const id of [...rotation.starters, ...rotation.benchOrder]) {
    const p = playersById.get(id);
    if (!p) continue;
    const s = p.stats2025_26 ?? {};
    const ppg = s.ppg ?? 0;
    if (ppg <= 0) continue;
    const mpg = s.mpg ?? 0;
    const ratio = mpg > 0
      ? Math.max(0.3, Math.min(1.2, (rotation.targetMinutes[id] ?? 0) / mpg))
      : 0.7;
    teamPpg += ppg * ratio;
  }
  return teamPpg < 60 ? BALANCE.tendencies.defaultTeamPpg : teamPpg;
}

// 匯入時用：把 raw 球員補齊 ratings/overall/potential（有手填 ratings 就直接用手填的）
// 2026-12-08：同時補算出手傾向（舊資料無 tendencies 時的相容路徑；teamContext 有同隊
// 輪替得分時 usage 更準，沒給就用聯盟平均 112 估算）
export function enrichPlayer(raw: {
  position: Position; age: number;
  stats2025_26?: SeasonStats | null; ratings?: Partial<Ratings> | null;
  teamContext?: TendencyTeamContext;
  attempts?: AttemptData | null; useMeasured?: boolean;
  career?: CareerAttemptData | null;
  /** 同類型實測球員三分佔比平均（僅 C 估算路徑用，見 peerThreeShare／computeTendencies） */
  peerThree?: number | null;
}): { ratings: Ratings; overall: number; potential: number; tendencies: PlayerTendencies; tendencySource: 'measured' | 'estimated' } {
  const base = (() => {
    if (raw.ratings && Object.keys(raw.ratings).length >= 1) {
      const baseRatings = ratingsFromStats(raw.position, raw.stats2025_26 ?? {}, raw.age);
      const merged = { ...baseRatings, ...raw.ratings } as Ratings;
      const overall = computeOverall(raw.position, merged);
      return { ratings: merged, overall, potential: estimatePotential(overall, raw.age) };
    }
    return buildPlayerRatings(raw.position, raw.stats2025_26 ?? {}, raw.age);
  })();
  const useMeasured = raw.useMeasured ?? true;
  return {
    ...base,
    tendencies: computeTendencies(raw.position, raw.stats2025_26 ?? {}, base.ratings, raw.teamContext, raw.attempts ?? null, useMeasured, raw.career ?? null, raw.peerThree ?? null),
    tendencySource: usesMeasuredAttempts(raw.attempts ?? null, useMeasured) || usesCareerThreeShare(raw.attempts ?? null, raw.career ?? null, useMeasured) ? 'measured' : 'estimated',
  };
}
export type { Player };
