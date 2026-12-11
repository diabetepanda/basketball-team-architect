/**
 * 成長／老化（階段 7）
 * ============================================================
 * - 每年休賽期結算一次：applyOffseasonGrowth(league, rng)，由
 *   offseason.startOffseason 在合約到期處理前呼叫（成長後的能力值影響
 *   續約／自由球員的期望薪資）。同一賽季重複呼叫為空操作（以
 *   League.growthReports 是否已有本季報告為準）。
 * - 賽季中只做極小變動：applyInSeasonGrowthMicro（每月一次，幅度為休賽期
 *   基準 × BALANCE.growth.microMonthlyShare，Overall 變化截斷在
 *   ±microMaxOverallMonthly，不寫成長報告、不進 growthHistory）。
 * - 潛力上限：絕不超過。真實球員以 Player.potential 為準；新秀以轉入 Player
 *   的隱藏欄位 truePotentialCeiling 為準（沿用階段 6 資訊隱藏做法，潛力
 *   顯示一律用 Player.potential 估計值＋potentialRange 區間，真實上限絕不
 *   進玩家可見視圖）。成長越接近上限越慢（headroomScale）。
 * - 成長因素：年齡曲線（BALANCE.growth.ageBaseDelta）、成長曲線特質
 *   （earlyBloomer／lateBloomer／steady）、工作態度（high／lowWorkEthic）、
 *   上場時間（targetMinutes；G League 另計）、訓練重點與強度（見 training.ts，
 *   重點只改方向、不改總量）、傷病史／當前受傷、隨機波動（常態分布，
 *   bust 機率高：高順位新秀要有一定比例沒長起來；低順位／落選少數爆發）。
 * - 不同能力衰退速度不同（BALANCE.growth.declineSpeed）：速度／彈跳／
 *   爆發力最快；投籃／罰球／籃球智商最慢，老將甚至能小幅進步
 *   （declineSlowGainShare：衰退總量的一小部分回補給慢速項，總量不變）。
 * - Overall 更新一律錨定：新 Overall ＝舊 Overall ＋細項變化造成的公式變化
 *   量（沿用 ratings.ts 的 computeOverall 算變化量，不自創公式；不直接以
 *   公式值覆寫——2K 球員與生成球員的存值本就與公式值有落差，直接重算會
 *   讓他們第一次結算憑空跳 +8∼+17）。
 * - 決定性：全程只用傳入的 Rng，絕不用 Math.random；球員迭代順序固定為
 *   league.players 陣列順序。
 */
import { BALANCE } from '../config.ts';
import type { GrowthReason, GrowthReportEntry, GrowthSeasonReport, League, Player, ProspectTrait, RatingKey } from '../types.ts';
import { computeOverall } from './ratings.ts';
import { defaultRotation } from './rotation.ts';
import { RATING_KEYS } from './scouting.ts';
import { focusRatingKeys, staffBonusOf, trainingGrowthMultiplier } from './training.ts';
import type { Rng } from './rng.ts';

const G = BALANCE.growth;

/** 潛力上限（隱藏值）：新秀用轉入的真實上限，真實球員用球探估計 potential。 */
export function potentialCeilingOf(player: Player): number {
  return player.truePotentialCeiling ?? player.potential;
}

/** 球員的隱藏特質（新秀轉入者才有；老球員無特質視為 steady／無工作態度加成）。 */
export function traitsOf(player: Player): ProspectTrait[] {
  return player.hiddenTraits ?? [];
}

function hasTrait(player: Player, trait: ProspectTrait): boolean {
  return traitsOf(player).includes(trait);
}

/** 上場時間分層預設值（與 buildLeagueFromRoster 同一口徑）：輪替外球員適用。 */
export function tierMinutesOf(overall: number): number {
  return overall >= 85 ? 32 : overall >= 78 ? 26 : overall >= 70 ? 18 : 10;
}

/**
 * 成長結算前同步上場時間（階段 7 修正回合 7b）：
 * Player.targetMinutes 在建聯盟時按 Overall 分層寫死、之後永不更新——
 * 新秀 prospectToPlayer 寫 0、交易／簽約／角色變化皆不更新，導致新秀
 * 成長永遠 ×0.5（19 歲新秀單季均值 +1.99，26 分鐘時 +3.87，探針實測），
 * 是聯盟通縮的最大單一原因。結算前以各隊當下名單跑 defaultRotation
 * （模擬實際用的同一套輪替：先發 30–36、替補 8–22），輪替內者取輪替
 * 分鐘、輪替外者取 Overall 分層預設值；自由球員不動（無輪替）。
 * 只在 applyOffseasonGrowth 結算時呼叫，不影響賽季中其他模組讀取的值。
 */
export function syncTargetMinutesFromRotation(league: League): void {
  const byId = new Map(league.players.map((p) => [p.id, p]));
  for (const team of league.teams ?? []) {
    const roster = team.rosterIds
      .map((id) => byId.get(id))
      .filter((p): p is Player => p !== undefined && !p.retired);
    if (roster.length === 0) continue;
    const plan = defaultRotation(roster);
    for (const p of roster) {
      const mins = plan.targetMinutes[p.id];
      p.targetMinutes = mins !== undefined ? mins : tierMinutesOf(p.overall);
    }
  }
}

/** 年齡基準變化（Overall 點數／季；取第一個 maxAge ≥ age 者）。 */
export function ageBaseDelta(age: number): number {
  for (const row of G.ageBaseDelta) {
    if (age <= row.maxAge) return row.delta;
  }
  return G.ageBaseDelta[G.ageBaseDelta.length - 1]!.delta;
}

/** 明星衰退減幅（Overall 越高衰退越慢；取第一個 minOverall ≤ overall 者）。 */
export function declineStarFactor(overall: number): number {
  for (const row of G.declineStarFactor) {
    if (overall >= row.minOverall) return row.factor;
  }
  return 1.0;
}

/** 上場時間因子（以 targetMinutes 計；G League 下放者另計）。 */
export function minutesFactorOf(player: Player): number {
  if (player.gLeagueAssigned) return G.gLeagueMinutesFactor;
  const minutes = player.targetMinutes ?? 0;
  for (const row of G.minutesFactor) {
    if (minutes >= row.minMinutes) return row.factor;
  }
  return 0.5;
}

/** 成長曲線特質因子（只乘在成長側；衰退期為 1）。 */
export function curveFactorOf(player: Player): number {
  const age = player.age;
  if (hasTrait(player, 'earlyBloomer')) {
    const c = G.curveFactors.earlyBloomer;
    if (age >= c.fastRange[0] && age <= c.fastRange[1]) return c.fastFactor;
    if (age >= c.slowRange[0] && age <= c.slowRange[1]) return c.slowFactor;
    return 1.0;
  }
  if (hasTrait(player, 'lateBloomer')) {
    const c = G.curveFactors.lateBloomer;
    if (age >= c.slowRange[0] && age <= c.slowRange[1]) return c.slowFactor;
    if (age >= c.fastRange[0] && age <= c.fastRange[1]) return c.fastFactor;
    return 1.0;
  }
  return 1.0;
}

/** 工作態度因子（只乘在成長側；低工作態度另使衰退加速，見 declineFactorOf）。 */
export function workEthicFactorOf(player: Player): number {
  if (hasTrait(player, 'highWorkEthic')) return G.workEthicFactor.high;
  if (hasTrait(player, 'lowWorkEthic')) return G.workEthicFactor.low;
  return 1.0;
}

/** 衰退側乘數（明星減幅 × 低工作態度加速 × 傷病傾向加速 × 傷病史）。 */
export function declineFactorOf(player: Player): number {
  let f = declineStarFactor(player.overall);
  if (hasTrait(player, 'lowWorkEthic')) f *= G.lowWorkEthicDeclineFactor;
  if (hasTrait(player, 'injuryProne')) f *= G.injuryProneDeclineFactor;
  const count = player.injuryHistoryCount ?? 0;
  f *= 1 + G.injuryHistoryDeclinePerCount * count;
  return f;
}

/** 是否當前受傷（health 或 injury 任一成立；注意真實名單的 injury/health
 * 常為 undefined——須同時排除 null 與 undefined，否則 `!== null` 會把
 * 全部健康球員誤判為受傷，成長全體被 ×0.75（rotation.ts 同類問題）。 */
export function isCurrentlyInjured(player: Player): boolean {
  return player.health === 'injured' || (player.injury !== null && player.injury !== undefined);
}

/**
 * 單一球員的目標 Overall 變化（浮點數，Overall 點數）與主因。
 * 純計算（不改球員），供測試與 applyPlayerGrowth 共用；bust／breakout／
 * 隨機波動皆在此消耗 rng，呼叫順序固定（bust → breakout → 常態波動）。
 */
export function computeGrowthDelta(
  player: Player,
  league: League,
  rng: Rng,
): { overallDelta: number; reason: GrowthReason; bust: boolean; breakout: boolean } {
  const ceiling = potentialCeilingOf(player);
  const headroom = ceiling - player.overall;
  const base = ageBaseDelta(player.age);
  const injured = isCurrentlyInjured(player);
  const injuryCount = player.injuryHistoryCount ?? 0;
  let reason: GrowthReason = 'age';
  let bust = false;
  let breakout = false;
  let delta: number;

  if (base >= 0) {
    // ---- 成長側 ----
    // 越接近上限越慢：headroom 0 → 不成長、1 → 1/headroomFullScale、≥headroomFullScale → 全速。
    const headroomScale = headroom <= 0 ? 0 : Math.min(1, headroom / G.headroomFullScale);
    // 系統性成長（不含隨機波動）：上限封頂只封這一部分——舊版把封頂套在
    // 「系統性＋隨機波動」的總和上（min(delta, max(0, headroom − 0.5))），
    // 到頂者正波動被砍、負波動全留，平均 −0.37／季（探針實測）；新版隨機
    // 波動對稱進出，超上限的部分由 applyPlayerGrowth 的整體夾取處理。
    let systematic = base * headroomScale;
    systematic *= curveFactorOf(player);
    systematic *= workEthicFactorOf(player);
    systematic *= minutesFactorOf(player);
    systematic *= trainingGrowthMultiplier(player);
    systematic *= staffBonusOf(league, player.teamId).coachGrowthBonus;
    if (hasTrait(player, 'injuryProne')) systematic *= G.injuryProneGrowthFactor;
    if (injured) systematic *= G.currentInjuryGrowthFactor;
    systematic -= G.injuryHistoryPerCount * injuryCount;
    // bust：年輕＋高潛力差者，每季 bustChance 機率幾乎不成長。
    if (player.age <= 24 && headroom >= G.bustHeadroom && rng.chance(G.bustChance)) {
      bust = true;
      systematic *= G.bustMultiplier;
    }
    // breakout：低順位／落選＋年輕＋高工作態度者，每季 breakoutChance 機率成長加倍。
    const lowPick = player.draftPick === null || player.draftPick >= 31;
    if (!bust && lowPick && player.age <= 25 && hasTrait(player, 'highWorkEthic') && rng.chance(G.breakoutChance)) {
      breakout = true;
      systematic *= G.breakoutMultiplier;
    }
    // 7d 落選翻身：落選者（draftPick null）＋年輕＋高工作態度者，另有獨立
    // 一輪 undraftedBreakoutChance 機率成長加倍（與一般 breakout 獨立擲骰；
    // 兩者皆中時只乘一次落選倍率，不疊乘）。落選 5 年後 ≥75 在 7c 為 0/155。
    if (!bust && !breakout && player.draftPick === null && player.age <= 25 && hasTrait(player, 'highWorkEthic') && rng.chance(G.undraftedBreakoutChance)) {
      breakout = true;
      systematic *= G.undraftedBreakoutMultiplier;
    }
    if (headroom <= 0.5) {
      // 已到上限者不再成長：系統性成長 ≈0，且不抽隨機波動——到頂者一季
      // 變化為 0（持平），不再因不對稱封頂逐季下漂。bust／breakout 皆不
      // 可能（bust 須 headroom ≥7；breakout 亦無意義），主因記為 age。
      delta = 0;
      reason = 'age';
    } else {
      systematic = Math.min(systematic, Math.max(0, headroom - 0.5));
      delta = systematic + rng.normal(0, G.growthRandomSd);
      // 成長側下限：成長期球員一季不掉超過 growthMinDelta。
      delta = Math.max(delta, G.growthMinDelta);
      if (bust) reason = 'bust';
      else if (breakout) reason = 'breakout';
      // 主因歸屬（2026-12-09）：只看「當前受傷」——當前受傷成長 ×0.6 是實質影響；
      // 傷病史每 1 次僅 −0.02 分（收斂後微調量級），不應僅因計數 ≥2 就把主因記為
      // 傷病，否則生涯累計 2 傷後球員永遠拿不到 training／minutes 主因。
      else if (injured) reason = 'injury';
      else if (minutesFactorOf(player) <= 0.6) reason = 'minutes';
      else if (player.trainingFocus && player.trainingFocus !== 'balanced') reason = 'training';
      else reason = 'age';
    }
  } else {
    // ---- 衰退側 ----
    delta = base * declineFactorOf(player);
    if (injured) delta -= G.currentInjuryExtraDecline;
    delta += rng.normal(0, G.growthRandomSd * 0.5);
    // 衰退不因隨機波動變成成長（老將不會一季回春）。
    delta = Math.min(delta, -0.1);
    // 主因歸屬同成長側：只看「當前受傷」（另 −0.5 分）；傷病史衰退加成僅
    // ×(1＋0.01×次數)，不單獨作為主因。
    reason = injured ? 'injury' : 'decline';
  }
  // 單季變化夾取（防極端值；正常範圍遠小於此）。
  delta = Math.max(-6, Math.min(5, delta));
  return { overallDelta: delta, reason, bust, breakout };
}

/**
 * 整數分配（最大餘數法）：把總量 total（可正可負，浮點數）按權重分配為
 * 整數，總和＝round(total)。權重為 0 者分不到；權重總和為 0 時均分。
 */
export function distributeInteger(
  total: number,
  weights: ReadonlyArray<number>,
): number[] {
  const n = weights.length;
  const rounded = Math.round(total);
  const sign = rounded < 0 ? -1 : 1;
  const absTotal = Math.abs(rounded);
  const wSum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  const raws = weights.map((w) => (wSum > 0 ? (absTotal * Math.max(0, w)) / wSum : absTotal / n));
  const floors = raws.map((r) => Math.floor(r));
  let assigned = floors.reduce((s, v) => s + v, 0);
  const order = raws.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  let k = 0;
  while (assigned < absTotal && k < order.length) {
    floors[order[k]!.i] += 1;
    assigned += 1;
    k += 1;
  }
  return floors.map((v) => v * sign);
}

/** 訓練重點的細項權重乘數（重點類放大、其餘縮小；balanced／null 全為 1；
 * 舊存檔的 RatingKey 值由 focusRatingKeys 退回 balanced）。 */
function focusWeightOf(player: Player, key: RatingKey): number {
  const focus = player.trainingFocus;
  if (!focus || focus === 'balanced') return 1.0;
  const focusKeys = focusRatingKeys(focus);
  if (focusKeys.length === 0) return 1.0;
  return focusKeys.includes(key) ? G.focusBoost : G.focusOther;
}

/** 特質的細項權重乘數（highMotor／highBbiqGrowth／lowBbiqGrowth）。 */
function traitWeightOf(player: Player, key: RatingKey): number {
  let w = 1.0;
  if (hasTrait(player, 'highMotor') && (G.motorKeys as readonly string[]).includes(key)) w *= G.motorBoost;
  if (hasTrait(player, 'highBbiqGrowth') && (G.bbiqKeys as readonly string[]).includes(key)) w *= G.bbiqBoost;
  if (hasTrait(player, 'lowBbiqGrowth') && (G.bbiqKeys as readonly string[]).includes(key)) w *= G.bbiqLowFactor;
  return w;
}

/**
 * 把目標 Overall 變化分配為各細項能力的整數變化。
 * - 成長：權重 ∝ 該項距上限的空間（上限＝潛力上限＋growthHeadroomBonus），弱項長得快。
 * - 衰退：權重＝declineSpeed（速度／彈跳最快、投籃／球商最慢）；慢速項另有
 *   回補（declineSlowGainShare），老將投籃與球商小幅進步，總量不變。
 * - 訓練重點：重點類權重放大、其餘縮小，再正規化回同一總量（只改方向）。
 */
export function distributeRatingDeltas(
  player: Player,
  overallDelta: number,
): Partial<Record<RatingKey, number>> {
  const ceiling = potentialCeilingOf(player);
  const totalPoints = overallDelta * G.ratingPointsPerOverall * RATING_KEYS.length;
  if (Math.abs(totalPoints) < 0.5) return {};
  const out: Partial<Record<RatingKey, number>> = {};
  if (overallDelta > 0) {
    const weights = RATING_KEYS.map((k) => {
      const headroom = Math.max(0.5, ceiling + G.growthHeadroomBonus - player.ratings[k]);
      return headroom * focusWeightOf(player, k) * traitWeightOf(player, k);
    });
    const deltas = distributeInteger(totalPoints, weights);
    RATING_KEYS.forEach((k, i) => {
      if (deltas[i] !== 0) out[k] = deltas[i]!;
    });
  } else {
    const speed = G.declineSpeed as Record<string, number>;
    const focusKeys = focusRatingKeys(player.trainingFocus);
    // 衰退期訓練重點：重點類衰退減速（×0.6）、其餘微加速（×1.05），總量不變。
    const weights = RATING_KEYS.map((k) => {
      const focusMult = focusKeys.length === 0 ? 1.0 : focusKeys.includes(k) ? 0.6 : 1.05;
      return (speed[k] ?? 1.0) * focusMult * traitWeightOf(player, k);
    });
    const deltas = distributeInteger(totalPoints, weights);
    // 慢速項回補：衰退總量的一小部分以正成長分給投籃／罰球／球商，其餘放大衰退補回總量。
    const slowKeys = G.declineSlowGainKeys as readonly RatingKey[];
    const gainTotal = Math.round(Math.abs(totalPoints) * G.declineSlowGainShare);
    if (gainTotal > 0) {
      const perKey = Math.floor(gainTotal / slowKeys.length);
      const slowGain: Partial<Record<RatingKey, number>> = {};
      for (const k of slowKeys) slowGain[k] = perKey;
      const nonSlowIdx = RATING_KEYS.map((k, i) => ({ k, i })).filter(({ k }) => !slowKeys.includes(k));
      // 非慢速項總量須再多衰退 gainTotal（補回慢速項的正成長），按原權重比例放大。
      const extra = distributeInteger(-gainTotal, nonSlowIdx.map(({ i }) => Math.abs(deltas[i] ?? 0)));
      nonSlowIdx.forEach(({ i }, j) => {
        deltas[i] = (deltas[i] ?? 0) + (extra[j] ?? 0);
      });
      RATING_KEYS.forEach((k, i) => {
        const v = (deltas[i] ?? 0) + (slowGain[k] ?? 0);
        if (v !== 0) out[k] = v;
      });
    } else {
      RATING_KEYS.forEach((k, i) => {
        if (deltas[i] !== 0) out[k] = deltas[i]!;
      });
    }
  }
  return out;
}

/** 套用細項變化（夾 [25, 99]），回傳套用後的實際變化（夾取後）。 */
function applyRatingDeltas(
  player: Player,
  deltas: Partial<Record<RatingKey, number>>,
): Partial<Record<RatingKey, number>> {
  const applied: Partial<Record<RatingKey, number>> = {};
  for (const k of RATING_KEYS) {
    const d = deltas[k] ?? 0;
    if (d === 0) continue;
    const before = player.ratings[k];
    const after = Math.max(25, Math.min(99, before + d));
    player.ratings[k] = after;
    if (after - before !== 0) applied[k] = after - before;
  }
  return applied;
}

/**
 * 單一球員成長結算（改球員 ratings／overall／growthHistory）。
 * - Overall 更新一律錨定：新 Overall ＝舊 Overall ＋公式變化量（不直接以
 *   公式值覆寫）。真實球員的 2K 值與公式值本來就差 ±10 分，生成自由球員
 *   更是以目標 Overall ±8 隨機建細項、公式值比存值高約 8 分——直接重算會
 *   讓這些球員第一次結算就憑空跳 +8∼+17（2026-12-09 完整探針第 2–3 季
 *   實測）；錨定後成長只反映本季細項變化，存值與公式值的既有落差原樣保留。
 * - 迭代縮放：calibrateOverall 分段斜率 1.0–1.45，加上成長權重集中在低細項，
 *   固定換算（ratingPointsPerOverall）只是一階近似，實際公式變化會偏離目標；
 *   以公式變化量為準做二分搜尋縮放細項倍率，最多 10 輪，誤差 ≤0.6 即收，
 *   使單季 Overall 變化貼近 computeGrowthDelta 的目標值（不超過潛力上限
 *   的硬護欄仍在）。
 * 回傳報告條目（|overallDelta| < reportMinAbsDelta 者回傳 null，但球員本身
 * 仍有結算——小幅變化照樣寫入 ratings 與 growthHistory）。
 */
/** 前 5 順位（bust 永久下修只對此生效，見 applyPlayerGrowth）。 */
function isTopFivePick(player: Player): boolean {
  return player.draftPick != null && player.draftPick <= 5;
}

export function applyPlayerGrowth(
  player: Player,
  league: League,
  rng: Rng,
): GrowthReportEntry | null {
  if (player.retired) return null;
  const beforeOverall = player.overall;
  const beforeRatings = { ...player.ratings };
  const beforeFormula = computeOverall(player.position, beforeRatings);
  const { overallDelta: target, reason: computedReason, bust } = computeGrowthDelta(player, league, rng);
  let reason = computedReason;
  if (bust && isTopFivePick(player)) {
    // 階段 7 第二輪修正（7c）：bust 永久下修隱藏潛力上限（見 config 註解）。
    // 只扣當季成長不夠——7b 前 5 順位 bust 0/23。顯示用的 potential 不動。
    // 第二版限定：下修只對前 5 順位生效——水貨是「高期望落空」，中後段
    // 順位球員沒長起來是常態，不該永久截斷天花板；第一版不分順位下修，
    // 10 季連跑 15 順位以後 steal 由 7.0% 跌到 3.5%、85+ 由 58 掉到 37。
    const newCeiling = Math.max(
      25,
      Math.min(
        potentialCeilingOf(player) - G.bustCeilingCut,
        player.overall + G.bustCeilingCapAboveOverall,
      ),
    );
    player.truePotentialCeiling = newCeiling;
  }
  const ceiling = potentialCeilingOf(player);
  // 幅度控制：calibrateOverall 分段斜率 1.0–1.45，加上成長權重集中在低細項
  // （低權重類別吸掉點數），固定換算會讓公式變化大幅偏離目標（實測：目標
  // +2.6 曾跑出實際 +8 或 0）。改用二分搜尋：固定同一組細項增量方向，
  // 只縮放倍率 m（fd(m) 隨 m 單調），找公式變化最貼近目標的 m，最多 10 輪、
  // 誤差 ≤0.6 即收；m 上限 4，仍達不到目標時接受偏小（安全方向）。
  const baseDeltas = distributeRatingDeltas(player, target);
  const scaledDeltas = (m: number): Partial<Record<RatingKey, number>> => {
    const out: Partial<Record<RatingKey, number>> = {};
    // 單一能力單季上限（階段 7 修正回合 7b）：縮放後每項夾在
    // ±maxSingleRatingDeltaPerSeason。無上限時二分搜尋放大倍率（最高 ×4）
    // 會讓單一能力一季 +9–14（籃板）或 −13（老將速度）；夾取後總量可能
    // 略低於目標（安全方向），二分搜尋以夾取後的公式變化為準選倍率。
    const cap = G.maxSingleRatingDeltaPerSeason;
    for (const k of Object.keys(baseDeltas) as RatingKey[]) {
      const v = Math.round(baseDeltas[k]! * m);
      const c = Math.max(-cap, Math.min(cap, v));
      if (c !== 0) out[k] = c;
    }
    return out;
  };
  const formulaDeltaAt = (m: number): number => {
    player.ratings = { ...beforeRatings };
    applyRatingDeltas(player, scaledDeltas(m));
    return computeOverall(player.position, player.ratings) - beforeFormula;
  };
  let bestM = 1;
  let formulaDelta = formulaDeltaAt(1);
  if (Math.abs(formulaDelta - target) > 0.6 && target !== 0) {
    let lo = 0;
    let hi = 4;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      const fd = formulaDeltaAt(mid);
      if (Math.abs(fd - target) < Math.abs(formulaDelta - target)) {
        bestM = mid;
        formulaDelta = fd;
      }
      if (Math.abs(fd - target) <= 0.6) break;
      if ((target > 0 && fd < target) || (target < 0 && fd > target)) lo = mid;
      else hi = mid;
    }
  }
  const deltas = scaledDeltas(bestM);
  player.ratings = { ...beforeRatings };
  applyRatingDeltas(player, deltas);
  // 錨定更新（見上方說明）：只加公式變化量，不直接重算覆寫；夾在 [25, 上限]。
  // 目標增量已在 computeGrowthDelta 以 headroom − 0.5 封頂，公式變化 ≈ 目標，
  // 故新值至多超過上限約 0.6，夾取即足夠，不需再逐點下修細項。
  player.overall = Math.max(25, Math.min(ceiling, Math.round(beforeOverall + formulaDelta)));
  const actualDelta = player.overall - beforeOverall;
  // 訓練主因覆核（階段 7 修正回合 7b）：舊版只要 trainingFocus ≠ balanced
  // 就記 training——AI 自動設定永遠不給 balanced，幾乎所有巔峰期球員的主因
  // 都是 training（Fox 29 歲掉 7 分主因寫「訓練」即屬此類誤標，訓練重點在
  // 成長側只改分配方向、總量經正規化不變，不應為淨退步背書）。改為：只有
  // 變化最大的前 3 項能力中至少 2 項屬於訓練重點類，才保留 training，否則
  // 降為 age。衰退側主因本來就是 decline／injury，不受影響。
  const topChanges = (Object.entries(player.ratings) as Array<[RatingKey, number]>)
    .map(([k, v]) => [k, v - beforeRatings[k]] as [RatingKey, number])
    .filter(([, d]) => d !== 0)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 3);
  if (reason === 'training') {
    const focusKeys = focusRatingKeys(player.trainingFocus);
    const focusHits = topChanges.filter(([k]) => focusKeys.includes(k)).length;
    if (focusHits < 2) reason = 'age';
  }
  // growthHistory：只存 Overall 變化與主因，只留最近 reportHistoryKeep 季。
  const history = player.growthHistory ?? [];
  history.push({ season: league.currentSeason, overallDelta: actualDelta, reason });
  player.growthHistory = history.slice(-G.reportHistoryKeep);
  if (Math.abs(actualDelta) < G.reportMinAbsDelta) return null;
  return { playerId: player.id, overallDelta: actualDelta, topChanges, reason };
}

/**
 * 每年休賽期成長結算（全聯盟）：每位球員結算一次，產出本季成長報告
 * （寫入 League.growthReports，按季存）。同一賽季重複呼叫回傳既有報告、
 * 不重複結算（休賽期流程重入時的安全護欄）。
 */
export function applyOffseasonGrowth(league: League, rng: Rng): GrowthSeasonReport {
  const season = league.currentSeason;
  if (!league.growthReports) league.growthReports = [];
  const existing = league.growthReports.find((r) => r.season === season);
  if (existing) return existing;
  // 結算前先同步上場時間（見 syncTargetMinutesFromRotation）：新秀與角色
  // 變化者的 targetMinutes 否則永遠停在建聯盟／選秀當時的值。
  syncTargetMinutesFromRotation(league);
  const entries: GrowthReportEntry[] = [];
  for (const player of league.players) {
    const entry = applyPlayerGrowth(player, league, rng);
    if (entry) entries.push(entry);
  }
  const report: GrowthSeasonReport = { season, entries };
  league.growthReports.push(report);
  league.growthReports.sort((a, b) => a.season - b.season);
  return report;
}

/**
 * 賽季中微幅變動（每月一次）：幅度為休賽期基準 × microMonthlyShare，
 * Overall 變化截斷在 ±microMaxOverallMonthly；不寫成長報告、不進
 * growthHistory（避免存檔膨脹）。供 UI／流程在每月推進時呼叫；
 * 未接線進 season.ts（避免擾動階段 2–6 已校準的賽季模擬）。
 */
export function applyInSeasonGrowthMicro(league: League, rng: Rng, months = 1): void {
  for (const player of league.players) {
    if (player.retired) continue;
    const base = ageBaseDelta(player.age);
    let delta = base * G.microMonthlyShare * months;
    delta = Math.max(-G.microMaxOverallMonthly, Math.min(G.microMaxOverallMonthly, delta));
    if (Math.abs(delta) < 0.05) continue;
    const beforeOverall = player.overall;
    const beforeFormula = computeOverall(player.position, player.ratings);
    const deltas = distributeRatingDeltas(player, delta);
    applyRatingDeltas(player, deltas);
    const afterFormula = computeOverall(player.position, player.ratings);
    // 與休賽期結算同一口徑：一律錨定，只加公式變化量（見 applyPlayerGrowth 說明）。
    player.overall = Math.max(25, Math.min(potentialCeilingOf(player), Math.round(beforeOverall + (afterFormula - beforeFormula))));
  }
}
