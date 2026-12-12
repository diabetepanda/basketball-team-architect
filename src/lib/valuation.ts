/**
 * 估價模組（階段 5：交易＋AI 估價＋反作弊）
 * ============================================================
 * 只做「價值判斷」，不管合法性（薪資配平、名單人數、交易限制等由 trade.ts 負責）。
 * 供三方共用：AI 對玩家、AI 對 AI、AI 主動提案——同一套數字，不因對手是誰而不同。
 *
 * 單位：抽象「價值點」，內部一致即可；另提供 valueToSalary 作等價換算參考
 * （1 價值點 ≈ $100,000，見 BALANCE.valuation.valuePointUsd）。
 * 錨點：75 分輪替球員能力價值約 100 點、狀元籤約 700 點、93+ 明星約 1350 點。
 *
 * 價值組成（valuePlayer）：
 *   能力價值 = 基礎能力值 × 明星加成 × 關鍵細項 × 年齡曲線 × 潛力加成 × 傷病風險
 *   合約價值 =（期望薪資 − 當季年薪）換算價值點 × 年限因子（見 valueContract）
 *   中立價值 = 能力價值 ＋ 合約價值（valuePlayerNeutral）
 *   對某隊價值 = 能力價值 × 位置需求 × 體系適配 × 定位偏好 × 個性偏好
 *              ＋ 合約價值 ＋ 薪資空間彈性加成（重建隊到期約）
 *
 * 簡化版（階段 7、8 再接上，見各函式註解）：
 * - 傷病風險：只用 durability 能力值、上季出賽場次（stats2025_26.gp）與當前受傷狀態
 *   作 proxy；階段 7 接真實傷病史／傷病模型。
 * - 體系適配：只用位置先驗＋多位置適應性；階段 8 接球隊戰術（tactics）適配。
 * - 球隊經理交易能力：TradeContext.gmSkill 已留接口，現階段不實作、不影響數值（階段 8）。
 *
 * 選秀權順位推算（expectedPickSlot）：當季已有戰績時以勝率排名（最差者第 1 順位），
 * 否則以隊內前 8 人平均 Overall 排名（最弱者第 1 順位）；trade.ts 的 pickSlotForTeam
 * 應直接引用本函式，兩邊才不會各算各的（trade.ts 尚未建立，先以此為準）。
 */
import { BALANCE } from '../config.ts';
import type { DraftPick, DraftPickProtection, League, Player, Position, Team } from '../types.ts';
import { expectedSalary } from './freeAgency.ts';
import { injuryHistoryDiscount } from './injuries.ts';
import { playerCurrentSalary, playerYearsRemaining } from './salary.ts';
import { contractCurrentSalary, findContract, teamPlayers } from './personnelUtil.ts';
import { pickPreferenceMult, tradePreferenceExtra } from './aiBehavior.ts';

// ------------------------------------------------------------------ 型別

/**
 * 估價上下文（評價方視角）。
 * - team：評價方球隊；不傳時退回中立價值（只有能力＋合約，無需求／偏好加成）。
 * - seasonYear：預設 league.currentSeason。
 * - gmSkill：球隊經理的交易能力（0–100），階段 8 才用；現階段不實作、不影響數值。
 */
export interface TradeContext {
  team?: Team;
  seasonYear?: number;
  gmSkill?: number;
}

/** 交易包資產：球員＋選秀權＋未簽約新秀簽約權＋TPE 額度（USD，可吸收的薪資額度）。 */
export interface TradeAssets {
  players?: Player[];
  picks?: DraftPick[];
  /** 未簽約新秀（以 draftRights 持有者身分計價，見 valueDraftRights）。 */
  rights?: Player[];
  tpeAmount?: number;
}

// ------------------------------------------------------------------ 內部工具

const V = BALANCE.valuation;

/** 查表：取第一個 maxAge／maxAvg ≥ 目標的 factor；無符合者取最後一項。 */
function lookupTable<T extends { factor: number }>(
  table: readonly T[],
  key: 'maxAge' | 'maxAvg',
  value: number,
): number {
  for (const row of table) {
    if (value <= (row as unknown as Record<string, number>)[key]) return row.factor;
  }
  return table[table.length - 1]?.factor ?? 1;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** 位置關鍵細項（決定「能力值含金量」：同 Overall，關鍵項高者更值錢）。 */
const KEY_RATINGS_BY_POSITION: Record<Position, Array<keyof Player['ratings']>> = {
  PG: ['ballHandle', 'passingVision', 'passingAccuracy', 'threePoint'],
  SG: ['threePoint', 'midRange', 'perimeterDefense', 'ballHandle'],
  SF: ['threePoint', 'perimeterDefense', 'lateralQuickness', 'drivingDunk'],
  PF: ['defensiveRebound', 'interiorDefense', 'midRange', 'threePoint'],
  C: ['defensiveRebound', 'interiorDefense', 'block', 'closeShot'],
};

/** 球隊定位（team.phase）；Team 缺失該欄位時以 'competitive' 補齊。 */
function archetypeOf(team: Team | undefined): 'contender' | 'competitive' | 'rebuilding' {
  if (!team) return 'competitive';
  return team.phase === 'contender' || team.phase === 'rebuilding' ? team.phase : 'competitive';
}

/** 球隊個性（team.aiPersonality）；缺失時以 'balanced' 補齊。 */
function personalityOf(team: Team | undefined): string {
  if (!team || typeof team.aiPersonality !== 'string') return 'balanced';
  return team.aiPersonality;
}

/** 球員當季年薪與剩餘年限：正規合約（league.contracts）優先，否則讀球員快照；皆無 → null。 */
function contractTerms(
  player: Player,
  league: League,
): { salary: number; yearsRemaining: number } | null {
  const c = findContract(league, player.id);
  if (c) {
    return {
      salary: contractCurrentSalary(c),
      yearsRemaining: Math.max(1, c.yearsRemaining),
    };
  }
  const salary = playerCurrentSalary(player);
  if (salary === null) return null;
  const years = playerYearsRemaining(player);
  return { salary, yearsRemaining: years === null || years <= 0 ? 1 : years };
}

// ------------------------------------------------------------------ 能力價值

/** 年齡係數：查 BALANCE.valuation.ageCurve；36 歲以上每年再遞減，下限 ageFloor。 */
export function ageFactor(age: number): number {
  let f = lookupTable(V.ageCurve, 'maxAge', age);
  if (age > 35) {
    f *= Math.pow(V.ageDeclinePerYearOver35, age - 35);
  }
  return Math.max(V.ageFloor, f);
}

/** 傷病風險係數（階段 7，接真實傷病模型）：
 * durability 能力值＋上季出賽場次（stats2025_26.gp）＋當前受傷狀態，
 * 再 × 傷病史折扣（injuries.ts injuryHistoryDiscount：每 1 次舊傷輕傷
 * ×0.99、中傷 ×0.96、重傷 ×0.88，下限 0.5）；年齡造成的衰退已由
 * 年齡曲線處理，此處不再重複扣。無傷病史者折扣為 1.0，舊測試與舊
 * 經濟數字不受影響。 */
export function injuryRiskFactor(player: Player): number {
  const inj = V.injury;
  let f = 1;
  const dur = player.ratings.durability;
  if (dur < inj.durabilityLow) f *= inj.durabilityPoorFactor;
  else if (dur < inj.durabilityMid) f *= inj.durabilityLowFactor;
  else if (dur < inj.durabilityHigh) f *= inj.durabilityMidFactor;
  const gp = player.stats2025_26?.gp;
  if (typeof gp === 'number') {
    if (gp < inj.gamesPlayedLow) f *= inj.gamesPlayedLowFactor;
    else if (gp < inj.gamesPlayedMid) f *= inj.gamesPlayedMidFactor;
  }
  if (player.health === 'injured' || player.injury != null) f *= inj.currentInjuryFactor;
  f *= injuryHistoryDiscount(player);
  return f;
}

/** 能力價值（不含合約、不含任何球隊偏好）：基礎能力值 × 明星加成 × 關鍵細項
 * × 年齡曲線 × 潛力加成 × 傷病風險。valuePlayerNeutral 與 valuePlayer 共用。 */
export function talentValue(player: Player): number {
  const ovr = player.overall;
  const base = V.talentScale
    * Math.pow(Math.max(0, ovr - V.talentFloor) / V.talentDivisor, V.talentExponent);
  let star = 1;
  if (ovr >= 85) star *= V.starBonus85;
  if (ovr >= 90) star *= V.starBonus90;
  if (ovr >= 93) star *= V.starBonus93;
  const keys = KEY_RATINGS_BY_POSITION[player.position] ?? [];
  const keyAvg = keys.length > 0
    ? keys.reduce((s, k) => s + player.ratings[k], 0) / keys.length
    : ovr;
  const keyAdj = 1 + V.keyRatingWeight * clamp((keyAvg - ovr) / 10, -1, 1);
  const upside = 1 + Math.min(
    V.upsideMax,
    Math.max(0, player.potential - ovr) * V.upsidePerPotentialPoint,
  );
  return base * star * keyAdj * ageFactor(player.age) * upside * injuryRiskFactor(player);
}

// ------------------------------------------------------------------ 合約價值

/**
 * 合約價值（價值點）：比較當季年薪與「同能力球員的期望薪資」
 * （沿用 freeAgency.expectedSalary 的 Overall 分層＋年齡係數邏輯）：
 * 便宜好用為正、高薪低能為負（薪資垃圾）；剩餘年限越長影響越大
 * （年限因子＝1＋0.35×(年限−1)，上限 2.2）；到期約（剩 1 年）因子為 1，影響最小。
 * 無合約（自由球員）回傳 0——沒有薪資包袱，也沒有便宜約紅利。
 * 夾取在能力價值的 [−6 倍，＋2 倍]，避免一紙合約把總價值撐爆。
 */
export function valueContract(
  player: Player,
  league: League,
  seasonYear: number = league.currentSeason,
): number {
  const terms = contractTerms(player, league);
  if (!terms) return 0;
  const expected = expectedSalary(player, seasonYear);
  const surplus = expected - terms.salary;
  const yearsFactor = Math.min(
    V.contractYearsFactorMax,
    1 + V.contractYearsPerYear * (terms.yearsRemaining - 1),
  );
  const raw = (surplus / V.valuePointUsd) * yearsFactor;
  const talent = talentValue(player);
  return clamp(raw, -V.contractClampNegative * talent, V.contractClampPositive * talent);
}

// ------------------------------------------------------------------ 中立價值

/**
 * 中立價值（不帶任何球隊偏好）：能力價值 ＋ 合約價值。
 * 供自動找漏洞腳本當裁判用；與 valuePlayer 共用同一套能力／合約評價，
 * 只差在不套位置需求、體系適配與定位／個性偏好。
 */
export function valuePlayerNeutral(player: Player, league: League): number {
  return talentValue(player) + valueContract(player, league);
}

// ------------------------------------------------------------------ 球隊視角調整

/** 位置需求乘數：看評價方球隊在該位置的深度（前二平均 Overall 查表；目標球員本人不計入）。 */
export function positionNeedMultiplier(
  player: Player,
  team: Team,
  league: League,
): number {
  // 效能（階段 9B 修正回合）：走 teamPlayers 索引而非掃全聯盟球員
  // （含累積退休者）；名單內球員與 teamId 指向本隊者一致，結果不變。
  const roster = teamPlayers(league, team.id).filter(
    (p) => p.id !== player.id
      && (p.position === player.position || p.secondaryPositions?.includes(player.position)),
  );
  const positions = [player.position, ...(player.secondaryPositions ?? [])];
  let best = 1;
  for (const pos of positions) {
    const atPos = roster.filter((p) => p.position === pos || p.secondaryPositions?.includes(pos));
    const sorted = atPos.map((p) => p.overall).sort((a, b) => b - a).slice(0, 2);
    const avg = sorted.length === 0 ? 0 : sorted.reduce((s, o) => s + o, 0) / sorted.length;
    const f = lookupTable(V.needByTop2Avg, 'maxAvg', avg);
    if (f > best) best = f;
  }
  return best;
}

/** 體系適配乘數（簡化版，階段 8 接戰術適配）：位置先驗＋多位置適應性。 */
export function systemFitMultiplier(player: Player): number {
  const prior = V.positionPrior[player.position] ?? 1;
  const extra = Math.min(
    V.versatilityMax,
    (player.secondaryPositions?.length ?? 0) * V.versatilityPerSecondaryPosition,
  );
  return prior * (1 + extra);
}

/** 定位＋個性偏好乘數（只改變「對該隊的價值」）：爭冠隊重即戰力、重建隊重年輕與選秀權。 */
export function preferenceMultiplier(player: Player, team: Team | undefined): number {
  if (!team) return 1;
  const archetype = archetypeOf(team);
  const personality = personalityOf(team);
  const ovr = player.overall;
  const age = player.age;
  let adj = 0;
  if (archetype === 'contender') {
    if (ovr >= 85) adj += V.contenderStarBonus;
    else if (ovr >= 80) adj += V.contenderStarterBonus;
  } else if (archetype === 'rebuilding') {
    if (age <= 25) adj += V.rebuildingYoungBonus;
    else if (age <= 27) adj += V.rebuildingPrimeBonus;
    if (age >= 32) adj += V.rebuildingVeteranPenalty;
  } else if (ovr >= 78 && ovr <= 84 && age >= 25 && age <= 30) {
    adj += V.competitiveSweetSpotBonus;
  }
  if (personality === 'aggressive') {
    if (ovr >= 90) adj += V.personalityStarBonus;
  } else if (personality === 'conservative') {
    if (ovr >= 90) adj += V.personalityStarPenalty;
  } else if (personality === 'youthFirst') {
    if (age <= 25) adj += V.personalityYouthBonus;
    else if (age >= 32) adj += V.personalityYouthPenalty;
  } else if (personality === 'veteranFirst') {
    if (age >= 30) adj += V.personalityVeteranBonus;
    else if (age <= 24) adj += V.personalityVeteranPenalty;
  }
  // 階段 9：定位／個性行為差異的額外小幅偏好（BALANCE.ai.behavior，夾 ±0.06）。
  adj += tradePreferenceExtra(player, team);
  return clamp(1 + adj, V.preferenceMultMin, V.preferenceMultMax);
}

/**
 * 球員對某隊的價值（價值點）：中立價值為底，能力價值部分再乘以
 * 位置需求 × 體系適配 × 定位／個性偏好；合約價值不隨偏好改變
 * （薪水就是薪水）；重建隊對到期約另有薪資空間彈性加成。
 * ctx.team 不傳時退回中立價值。
 */
export function valuePlayer(player: Player, league: League, ctx: TradeContext = {}): number {
  const talent = talentValue(player);
  const contract = valueContract(player, league, ctx.seasonYear ?? league.currentSeason);
  const team = ctx.team;
  if (!team) return talent + contract;
  const adjusted = talent
    * positionNeedMultiplier(player, team, league)
    * systemFitMultiplier(player)
    * preferenceMultiplier(player, team);
  let flex = 0;
  if (archetypeOf(team) === 'rebuilding') {
    const terms = contractTerms(player, league);
    if (terms && terms.yearsRemaining <= 1) flex = V.capFlexExpiringBonus;
  }
  return adjusted + contract + flex;
}

// ------------------------------------------------------------------ 選秀權價值

/** 隊內前 8 人平均 Overall（選秀順位推算的戰力 proxy；與 sim.teamStrength 的
 * 投籃＋防守複合不同，此處只須排戰力順序，用 Overall 平均已足夠且不依賴模擬模組）。 */
function rosterStrength(league: League, teamId: string): number {
  const roster = teamPlayers(league, teamId)
    .map((p) => p.overall)
    .sort((a, b) => b - a)
    .slice(0, 8);
  if (roster.length === 0) return 75;
  return roster.reduce((s, o) => s + o, 0) / roster.length;
}

/**
 * 預期選秀順位（1–30）：原球隊的預期戰績越差，順位越高。
 * 當季已有戰績時以勝率排名（最差者第 1 順位）；尚未開打時以後 8 人平均 Overall
 * 排名（最弱者第 1 順位）；同勝率／同戰力時以球隊 id 排序，保證確定性。
 * trade.ts 的 pickSlotForTeam 應直接引用本函式（見本檔開頭說明）。
 */
export function expectedPickSlot(league: League, teamId: string): number {
  const teams = league.teams;
  const played = teams.some((t) => (t.wins + t.losses) > 0);
  // 效能（階段 9B 修正回合）：戰力／勝率各隊只算一次再排序——舊版在排序
  // 比較器內重算 rosterStrength（每次掃全聯盟球員），是 AI 交易估價最熱
  // 的路徑且隨退休球員累積逐年變慢。預計算值與舊版逐項相同，排序結果不變。
  const strength = new Map(teams.map((t) => [t.id, rosterStrength(league, t.id)]));
  const pct = new Map(teams.map((t) => [t.id, t.wins / Math.max(1, t.wins + t.losses)]));
  const ranked = [...teams].sort((a, b) => {
    if (played) {
      const pctA = pct.get(a.id)!;
      const pctB = pct.get(b.id)!;
      if (pctA !== pctB) return pctA - pctB;
    } else {
      const sA = strength.get(a.id)!;
      const sB = strength.get(b.id)!;
      if (sA !== sB) return sA - sB;
    }
    const sA = strength.get(a.id)!;
    const sB = strength.get(b.id)!;
    if (sA !== sB) return sA - sB;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const idx = ranked.findIndex((t) => t.id === teamId);
  return idx === -1 ? 15 : idx + 1;
}

/** 保護條款折扣係數（1 = 無保護）：top-N protected，N 越小保護越強、折扣越大。
 * 接受物件型（DraftPickProtection，topN）與舊字串型（'top-4 protected'／'lottery protected'）兩種寫法。 */
export function protectionFactor(protection: DraftPickProtection | string | null): number {
  if (!protection) return 1;
  if (typeof protection === 'object') {
    // 區間保護／分段受讓：移交機率取決於順位分布，無法以 topN 一概而論，
    // 按未知條件計（與無法解析的字串相同；結算正確性不受影響）。
    if (protection.range || protection.conveyRanges) return V.pickProtectionUnknown;
    const n = protection.topN;
    if (!Number.isFinite(n)) return V.pickProtectionUnknown;
    const clamped = clamp(n, 1, 14);
    return 1 - V.pickProtectionBase * ((15 - clamped) / 14);
  }
  const lowered = protection.toLowerCase();
  let n: number | null = null;
  const m = lowered.match(/top[-\s]?(\d+)/);
  if (m) n = parseInt(m[1] as string, 10);
  else if (lowered.includes('lottery')) n = 14;
  if (n === null || !Number.isFinite(n)) return V.pickProtectionUnknown;
  const clamped = clamp(n, 1, 14);
  return 1 - V.pickProtectionBase * ((15 - clamped) / 14);
}

/**
 * 選秀權價值（價值點）= f(順位、輪次、年份折現、保護條款）
 * 再 × 評價方球隊的定位／個性乘數（重建隊更愛籤、爭冠隊折價；不傳 team 時為中立價值）。
 * 順位：選秀順位已定時（league.draftState 有該選秀權的順位，且為同一選秀年），
 * 用實際順位；否則以原球隊（originalTeamId）預期順位推算。
 * 實際順位優先是選秀日交易的必要修正：舊版一律用預期順位，選秀日當天狀元籤
 * 會被低估為原隊戰績排名順位（探針實測：第 1 順位籤 332 點、第 2 順位籤 375 點，
 * 皆為當年籤、已 ×0.85 年份折現），玩家拿第 2 順位籤直換狀元籤，AI 會誤判為
 * 自己賺 12.8% 而接受——實際順位價值為 595 vs 445 點，玩家白拿狀元。
 * 修正後直換盈餘為 −25.3%，AI 拒絕（見 tests/draft-exploits.test.ts 選秀日交易測試）。
 */
export function valuePick(pick: DraftPick, league: League, ctx: TradeContext = {}): number {
  const draftSlot = (league.draftState?.slots ?? []).find(
    (s) => s.pickId === pick.id && league.draftState?.year === pick.season,
  );
  // draftState.slots 的 pick 為實際總順位（1–60，首輪 1–30、次輪 31–60）。
  const slot = draftSlot
    ? draftSlot.pick
    : pick.round === 1
      ? expectedPickSlot(league, pick.originalTeamId)
      : 30 + expectedPickSlot(league, pick.originalTeamId);
  return pickValueBySlot(slot, pick.season, league, ctx) * protectionFactor(pick.protection);
}

/**
 * 指定順位選秀權的價值（價值點，階段 6 第二波：由 valuePick 抽出，
 * 供簽約權估價共用同一條順位曲線）。
 * slot 為 1–60 的實際順位（首輪 1–30、次輪 31–60）；seasonYear 為
 * 選秀權所屬年份（年份折現用）；不含保護折扣（簽約權無保護）。
 */
export function pickValueBySlot(
  slot: number,
  seasonYear: number,
  league: League,
  ctx: TradeContext = {},
): number {
  const clamped = Math.min(60, Math.max(1, Math.floor(slot)));
  let base: number;
  if (clamped <= 30) {
    base = V.pickRound1Top * Math.pow(clamped, -V.pickRound1Decay);
  } else {
    base = Math.max(
      V.pickRound2Min,
      V.pickRound2Top * Math.pow((61 - clamped) / 30, V.pickRound2Pow),
    );
  }
  const nowYear = ctx.seasonYear ?? league.currentSeason;
  const yearsAhead = Math.max(0, seasonYear - nowYear);
  const discounted = base * Math.pow(V.pickYearDiscount, yearsAhead);
  const team = ctx.team;
  if (!team) return discounted;
  const pickMult = clamp(
    (V.pickArchetypeMult[archetypeOf(team)] ?? 1)
      * (V.pickPersonalityMult[personalityOf(team)] ?? 1)
      // 階段 9：定位／個性選秀權行為乘數（爭冠折價願送籤、重建溢價想收籤）。
      * pickPreferenceMult(team),
    V.preferenceMultMin,
    V.preferenceMultMax,
  );
  return discounted * pickMult;
}

/**
 * 未簽約新秀簽約權的價值（價值點，階段 6 第二波）：
 * 沿用選秀權估價邏輯，以該新秀的實際選中順位（player.draftPick）計；
 * 未選中（draftPick 為 null）或無順位者價值為 0。簽約權無保護、無年份折現
 * （權利在當下，順位即為實際順位，不以預期順位推算）。
 */
export function valueDraftRights(player: Player, league: League, ctx: TradeContext = {}): number {
  if (typeof player.draftPick !== 'number' || player.draftPick < 1 || player.draftPick > 60) return 0;
  const seasonYear = player.draftYear ?? league.currentSeason;
  return pickValueBySlot(player.draftPick, seasonYear, league, { ...ctx, seasonYear });
}

// ------------------------------------------------------------------ 交易包／換算

/**
 * 交易包總價值（價值點）：球員價值（對該隊）＋選秀權價值（對該隊）
 * ＋簽約權價值（對該隊，階段 6 第二波）＋TPE 額度價值。
 * TPE 視為小額正價值（可吸收球員的選擇權）：每 $1M 額度 2 點，上限 30 點。
 */
export function valuePackage(
  assets: TradeAssets,
  team: Team,
  league: League,
  ctx: TradeContext = {},
): number {
  const merged: TradeContext = { ...ctx, team };
  let total = 0;
  for (const p of assets.players ?? []) total += valuePlayer(p, league, merged);
  for (const pk of assets.picks ?? []) total += valuePick(pk, league, merged);
  for (const r of assets.rights ?? []) total += valueDraftRights(r, league, merged);
  const tpe = Math.max(0, assets.tpeAmount ?? 0);
  total += Math.min(V.tpeMaxPoints, (tpe / 1_000_000) * V.tpePointsPerMillion);
  return total;
}

/** 價值點 → 等價薪資（USD，僅供參考換算；交易判斷一律用價值點比較）。 */
export function valueToSalary(value: number): number {
  return Math.round(value * V.valuePointUsd);
}
