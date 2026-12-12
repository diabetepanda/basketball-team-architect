/**
 * 談判（階段 4）
 * ============================================================
 * - 玩家出價：年薪、年限、選項、用哪個例外 → 呼叫 salary.ts 的 validateOffer
 *   即時檢查合法性，違規以繁體中文寫明違反哪條規則（見 proposeOffer）。
 * - 續約談判：合約最後一季（yearsRemaining === 1）可談延長合約；
 *   簡化版士氣：球員要價受球隊戰績（勝率）與上場時間（預計分鐘 vs 目標分鐘）
 *   影響，戰績差或上場時間少 → 要價提高；報價達要價即接受，否則破裂。
 * - 談判破裂冷卻期：7 天內不得再與同一球員談判。
 *   天數在 BALANCE.salary.negotiationCooldownDays（階段 4 整合移入設定檔），
 *   本模組的 NEGOTIATION_COOLDOWN_DAYS 為其 re-export（供測試引用）。
 * - 賽季中 10 天合約簽約（7d 已移除雙向合約）。
 * - 談判狀態（冷卻期、10 天合約次數）存在模組層 WeakMap，不進 league 存檔。
 */
import { BALANCE } from '../config.ts';
import { teamNameZh } from './displayText.ts';
import type { Contract, League, Player, SerializedNegotiationState } from '../types.ts';
import {
  maxSalary,
  minimumSalaryForSeason,
  playerIsExpired,
  salaryCapForSeason,
  teamPayroll,
  validateOffer,
  type ExceptionKind,
  type Offer,
} from './salary.ts';
import { seasonIdForYear, upcomingSeasonLabel } from './schedule.ts';
import {
  addDaysISO,
  buildContract,
  contractCurrentSalary,
  contractSalaries,
  displayName,
  findContract,
  findPlayer,
  findTeam,
  lastSeasonRecord,
  markExceptionUsed,
  recordPersonnelMove,
  satisfactionOf,
  standardCountOf,
  syncPlayerContractSnapshot,
  targetMinutesOf,
  teamPlayers,
  yearsOfService,
} from './personnelUtil.ts';
import { birdRightsOnFreeAgent, expectedSalary, expectedSalaryForTeam, getFreeAgencyState, rosterPhaseForSeasonPhase, teamCapHoldsTotal } from './freeAgency.ts';
import { moraleRenewalMultiplier } from './morale.ts';

/** 談判破裂冷卻期（天），取自 BALANCE.salary.negotiationCooldownDays。 */
export const NEGOTIATION_COOLDOWN_DAYS = BALANCE.salary.negotiationCooldownDays;

/**
 * 談判視窗標題的賽季標籤（階段 6 前置修復，唯一來源）：
 * 標籤寫的是「這次談判的合約首年屬於哪個賽季」，即 schedule.ts 的
 * upcomingSeasonLabel——休賽期新簽合約首年為即將開始的賽季。
 * - 2028 年休賽期（換季前：currentSeason=2027、phase='offseason'）
 *   → '2028-29'；舊版回傳 seasonIdForYear(currentSeason)＝'2027-28'，
 *   差一格，即本修復的 bug。
 * - 2027 年休賽期（換季前：currentSeason=2026）→ '2027-28'。
 * - 換季後（currentSeason 已為新賽季、phase='preseason'）與例行賽期間
 *   → 當季標籤，不受影響（例：2027-28 例行賽 → '2027-28'）。
 * 談判視窗標題一律讀本函式，不得寫死年份，也不得自行以 currentSeason
 * 拼標籤。與合約年份標籤共用同一權威（schedule.seasonIdForYear，
 * salary.ts 的 contractYearLabels 內部亦呼叫它），兩處標籤不會再各說各話。
 */
export function negotiationSeasonLabel(league: League): string {
  return upcomingSeasonLabel(league);
}

/** 談判視窗標題的賽季標籤（純函式版：開季年 → 'YYYY-YY'）。 */
export function negotiationSeasonLabelForYear(seasonYear: number): string {
  return seasonIdForYear(seasonYear);
}

/** 10 天合約：每位球員每隊每季最多 2 張。 */
export const TEN_DAY_MAX_PER_SEASON = 2;

/** 10 天合約日薪分母（NBA 以 177 天計一季）。 */
const TEN_DAY_SEASON_DAYS = 177;

interface NegotiationState {
  /** 本狀態屬於哪個賽季（換季後 10 天合約計數重設，見 getState）。 */
  seasonYear: number;
  /** key = playerId，value = 冷卻到期日（YYYY-MM-DD，含當天仍在冷卻） */
  cooldownUntil: Map<string, string>;
  /** key = `${teamId}:${playerId}`，value = 本季已簽 10 天合約張數 */
  tenDayCounts: Map<string, number>;
  /** key = playerId，value = 續約談判破裂次數（要價隨破裂次數上升） */
  extensionFailures: Map<string, number>;
}

const states = new WeakMap<League, NegotiationState>();

function getState(league: League): NegotiationState {
  let s = states.get(league);
  // 跨季：10 天合約計數是「每季」上限，換季後重設；冷卻期以絕對日期判定、
  // 談判破裂次數為球員歷史，兩者保留（階段 4 整合修正）。
  if (!s || s.seasonYear !== league.currentSeason) {
    s = {
      seasonYear: league.currentSeason,
      cooldownUntil: s?.cooldownUntil ?? new Map(),
      tenDayCounts: new Map(),
      extensionFailures: s?.extensionFailures ?? new Map(),
    };
    states.set(league, s);
  }
  return s;
}

/** 該球員是否在談判冷卻期內（回傳到期日，否則 null）。 */
export function negotiationCooldownUntil(league: League, playerId: string): string | null {
  const until = getState(league).cooldownUntil.get(playerId);
  if (!until) return null;
  return league.season.currentDate <= until ? until : null;
}

function setCooldown(league: League, playerId: string): string {
  const until = addDaysISO(league.season.currentDate, NEGOTIATION_COOLDOWN_DAYS);
  getState(league).cooldownUntil.set(playerId, until);
  return until;
}

// ------------------------------------------------------------------ 玩家出價

export interface ProposeOfferInput {
  playerId: string;
  teamId: string;
  years: number;
  annualSalaries: number[];
  exception: ExceptionKind;
  playerOption?: boolean;
  teamOption?: boolean;
}

export interface ProposeOfferResult {
  ok: boolean;
  violations: string[];
  offer?: Offer;
}

/**
 * 玩家出價（自由球員市場內報價的前置檢查）：
 * 先做本模組的檢查（球員在市場內、冷卻期、cap hold、名單上限），
 * 再呼叫 validateOffer；違規全部以繁體中文回傳。
 * 通過檢查的報價本身不成交，須再經 freeAgency.submitOffer 登記
 * （submitOffer 會再驗一次，兩處共用同一批 validate 函式）。
 */
export function proposeOffer(league: League, input: ProposeOfferInput): ProposeOfferResult {
  const player = findPlayer(league, input.playerId);
  if (!player) {
    return { ok: false, violations: [`找不到球員 ${input.playerId}`] };
  }
  const team = findTeam(league, input.teamId);
  if (!team) {
    return { ok: false, violations: [`找不到球隊 ${input.teamId}`] };
  }
  if (player.teamId !== null) {
    return { ok: false, violations: [`${displayName(player)}目前仍有球隊，不能以自由球員身分簽約`] };
  }
  const cooldown = negotiationCooldownUntil(league, input.playerId);
  if (cooldown) {
    return { ok: false, violations: [`與 ${displayName(player)}的談判仍在冷卻期內（至 ${cooldown}），請稍後再出價`] };
  }
  const offer: Offer = {
    playerId: input.playerId,
    teamId: input.teamId,
    years: input.years,
    annualSalaries: [...input.annualSalaries],
    exception: input.exception,
    playerOption: input.playerOption ?? false,
    teamOption: input.teamOption ?? false,
  };
  const violations: string[] = [];
  // cap hold（capSpace 例外）：自家未簽自由球員的保留額先扣掉
  const faState = getFreeAgencyState(league);
  if (faState && input.exception === 'capSpace') {
    const holds = teamCapHoldsTotal(faState, league, input.teamId, input.playerId);
    if (holds > 0) {
      const info = teamPayroll(team, teamPlayers(league, team.id), league.currentSeason);
      if (input.annualSalaries[0] > info.capSpace - holds) {
        violations.push(
          `薪資空間不足（含 cap hold）：剩餘空間 $${(info.capSpace - holds).toLocaleString('en-US')}（自家未簽自由球員保留額 $${holds.toLocaleString('en-US')}），報價首年 $${input.annualSalaries[0].toLocaleString('en-US')} 塞不進去`,
        );
      }
    }
  }
  const rosterPhase = rosterPhaseForSeasonPhase(league.season.phase);
  const validation = validateOffer(
    {
      team,
      players: teamPlayers(league, team.id),
      seasonYear: league.currentSeason,
      // 階段 4 第二輪修正整合：Bird 例外須傳入該隊對此球員的權利等級（前東家
      // 對照），否則 validateOffer 對自由球員的 Bird 報價直接擋下（fail closed）
      // ——freeAgency 的 submitOffer／signPlayerFromOffer 已傳入，本函式是
      // 玩家出價的前置檢查，漏傳會讓自家自由球員的合法 Bird 報價在前置檢查
      // 就被誤擋。市場尚未建立時 faState 為 undefined，傳入 undefined 即
      // 維持 fail closed（無市場登記可對照權利）。
      birdRights: faState ? birdRightsOnFreeAgent(faState, league, input.teamId, player) : undefined,
      // 階段 6 第二波：休賽期名單上限 21 人（選秀後球隊常帶 16–17 人），
      // 例行賽 15 人；見 salary.validateOffer 的說明。
      phase: rosterPhase,
    },
    offer,
  );
  violations.push(...validation.violations);
  const rosterLimit = rosterPhase === 'offseason' ? BALANCE.salary.rosterMaxOffseason : BALANCE.season.rosterMax;
  if (standardCountOf(team) + 1 > rosterLimit) {
    violations.push(`名單已滿 ${rosterLimit} 人，無法再簽標準合約`);
  }
  if (violations.length > 0) return { ok: false, violations };
  return { ok: true, violations: [], offer };
}

/** 供測試：重設模組狀態（測試間隔離用）。 */

// ------------------------------------------------------------------ 續約談判

export interface ExtensionDemand {
  /** 球員要求的均薪（要價）。 */
  askingAvg: number;
  /** 要求年限。 */
  askingYears: number;
  /** 影響要價的因素（繁中說明，供 UI 顯示）。 */
  factors: string[];
}

/**
 * 續約要價（簡化版士氣）：
 * 基準＝期望薪資；球隊戰績差（勝率 <40%）要價 ＋10%；
 * 上場時間不足（預計分鐘比目標少 10 分鐘以上）要價 ＋5%；
 * 球員滿意度低（satisfaction <50）要價 ＋5%；
 * 談判每破裂一次，要價再 ＋5%。
 * 因素全部列出，讓玩家知道為什麼貴。
 */
export function extensionDemand(league: League, player: Player): ExtensionDemand {
  const factors: string[] = [];
  let multiplier = 1;
  const team = player.teamId ? findTeam(league, player.teamId) : undefined;
  if (team) {
    const played = team.wins + team.losses;
    // 階段 4b 第二輪：換季後現值歸零時讀最近一季 SeasonHistory（見 personnelUtil）。
    const record = played >= 20 ? { wins: team.wins, losses: team.losses } : lastSeasonRecord(league, team.id);
    if (record && record.wins / (record.wins + record.losses) < 0.4) {
      multiplier += 0.1;
      factors.push(`球隊戰績不佳（勝率 ${Math.round((record.wins / (record.wins + record.losses)) * 100)}%），要價 ＋10%`);
    }
  }
  const roster = team ? teamPlayers(league, team.id) : [];
  const rank = roster.filter((p) => p.overall > player.overall).length + 1;
  const projected = rank <= 5 ? 32 : rank <= 8 ? 24 : rank <= 11 ? 15 : 8;
  // 階段 4b：目標上場時間與滿意度缺失時用預設值（見 personnelUtil）；
  // 舊版直接拿 undefined 比較，條件靜默失效（要價因素少算，但不報錯）。
  if (targetMinutesOf(player) - projected >= 10) {
    multiplier += 0.05;
    factors.push(`上場時間不足（目標 ${targetMinutesOf(player)} 分鐘，預計僅 ${projected} 分鐘），要價 ＋5%`);
  }
  if (satisfactionOf(player) < 50) {
    multiplier += 0.05;
    factors.push(`球員滿意度低（${satisfactionOf(player)}），要價 ＋5%`);
  }
  const failures = getState(league).extensionFailures.get(player.id) ?? 0;
  if (failures > 0) {
    multiplier += 0.05 * failures;
    factors.push(`先前談判破裂 ${failures} 次，要價 ＋${5 * failures}%`);
  }
  // 階段 8：士氣影響續約意願——士氣低者要價提高（士氣 30 者 ＋10%）、
  // 士氣 ≥80 者要價 −3%（見 morale.ts moraleRenewalMultiplier）。
  const morale = typeof player.morale === 'number' ? player.morale : 70;
  const moraleMult = moraleRenewalMultiplier(morale);
  if (moraleMult !== 1) {
    multiplier *= moraleMult;
    factors.push(morale < 50
      ? `球員士氣低落（${Math.round(morale)}），要價 ＋${Math.round((moraleMult - 1) * 100)}%`
      : `球員士氣高昂（${Math.round(morale)}），要價 −${Math.round((1 - moraleMult) * 100)}%`);
  }
  // 階段 8：財務長折扣——期望薪資以該隊財務長折扣調整（A+ 便宜 3%）。
  // 階段 4c：要價不得超過頂薪——士氣加成後可能衝破 maxSalary（例：7–9 年資
  // 球星要價已是 30% 頂薪、再 ×1.1），續約報價隨即被 validateOffer 以頂薪
  // 違規擋下、明星永遠續不了約。頂薪是硬上限，超出的部分直接夾取（非降價，
  // 是合法上限），並列入因素說明。
  const cap = salaryCapForSeason(league.currentSeason);
  const max = maxSalary(yearsOfService(player, league.currentSeason), cap);
  let askingAvg = Math.round(expectedSalaryForTeam(league, player, league.currentSeason) * multiplier);
  if (askingAvg > max) {
    askingAvg = max;
    factors.push('要價已達頂薪上限');
  }
  const askingYears = player.overall >= 85 ? 4 : player.overall >= 78 ? 3 : 2;
  return { askingAvg, askingYears, factors };
}

export interface ExtensionResult {
  accepted: boolean;
  violations: string[];
  demand?: ExtensionDemand;
  cooldownUntil?: string | null;
  contract?: Contract;
  /**
   * 結構化談判原因（階段 4 修正回合）：
   * 接受／拒絕皆回傳。text 只做大概描述（例：報價低於要價、戰績不佳導致要價較高），
   * 不含 AI 確切數字；要價本身的數字仍在 demand.askingAvg（供 UI 顯示要價），
   * 不在原因文案裡重複。
   */
  decisionReason: DecisionReason;
}

/** 續約談判的結構化原因代碼。 */
export type ExtensionReasonCode =
  | 'accepted' // 報價達到要價，接受續約
  | 'belowAsking' // 報價低於要價，談判破裂
  | 'invalidOffer' // 報價不符合薪資規則
  | 'cooldown' // 談判仍在冷卻期內
  | 'notEligible'; // 合約未到最後一季／無合約可談

export interface DecisionReason {
  code: ExtensionReasonCode;
  /** 大概原因（繁體中文，不含確切數字）。 */
  text: string;
}

/**
 * 續約談判（合約最後一季才能談，yearsRemaining === 1）：
 * - 報價均薪 ≥ 要價 → 接受，舊合約由新合約取代（新合約自下一季起算，
 *   yearsRemaining 設為年限＋1：本季最後一年＋延長年限；若在休賽期談，
 *   本季已結束，新合約年限即為報價年限）。
 * - 階段 4b：換季後真正到期的合約（yearsRemaining === 0 且 rollover 已寫入
 *   expired 標記）也可以談——舊版只認 yearsRemaining === 1，導致所有真正
 *   到期的核心球員續約必敗、只能流進自由球員市場，是明星留人率僅 31.7%
 *   的主因之一。匯入資料缺口的 0 年合約（無 expired 標記）仍不算到期、
 *   照樣拒絕，避免把缺口球員誤當到期處理。
 * - 報價均薪 < 要價 → 破裂，進入 7 天冷卻期，要價下次再談時提高。
 * - 報價本身須通過 validateOffer（以延長合約的例外檢查：Bird／capSpace 等）。
 */
export function negotiateExtension(
  league: League,
  playerId: string,
  offer: { years: number; annualSalaries: number[]; exception: ExceptionKind; playerOption?: boolean; teamOption?: boolean },
): ExtensionResult {
  const player = findPlayer(league, playerId);
  if (!player) return { accepted: false, violations: [`找不到球員 ${playerId}`], decisionReason: { code: 'notEligible', text: '找不到這名球員，無法談續約' } };
  if (!player.teamId) {
    return { accepted: false, violations: [`${displayName(player)}目前是自由球員，沒有合約可以延長`], decisionReason: { code: 'notEligible', text: '球員目前是自由球員，沒有合約可以延長' } };
  }
  const contract = findContract(league, playerId);
  if (!contract) {
    return { accepted: false, violations: [`${displayName(player)}沒有合約紀錄，無法談延長合約`], decisionReason: { code: 'notEligible', text: '球員沒有合約紀錄，無法談延長合約' } };
  }
  if (contract.yearsRemaining !== 1 && !(contract.yearsRemaining === 0 && playerIsExpired(player))) {
    return { accepted: false, violations: [`延長合約只能在合約最後一季談，${displayName(player)}的合約還剩 ${contract.yearsRemaining} 年`], decisionReason: { code: 'notEligible', text: '合約還沒到最後一季，不能談延長合約' } };
  }
  const cooldown = negotiationCooldownUntil(league, playerId);
  if (cooldown) {
    return { accepted: false, violations: [`與 ${displayName(player)}的談判仍在冷卻期內（至 ${cooldown}），請稍後再談`], cooldownUntil: cooldown, decisionReason: { code: 'cooldown', text: '談判仍在冷卻期內，請稍後再談' } };
  }
  const team = findTeam(league, player.teamId);
  if (!team) return { accepted: false, violations: [`找不到球隊 ${player.teamId}`], decisionReason: { code: 'notEligible', text: '找不到球員的球隊，無法談續約' } };
  const fullOffer: Offer = {
    playerId, teamId: team.id, years: offer.years,
    annualSalaries: [...offer.annualSalaries], exception: offer.exception,
    playerOption: offer.playerOption ?? false, teamOption: offer.teamOption ?? false,
  };
  const validation = validateOffer(
    { team, players: teamPlayers(league, team.id), seasonYear: league.currentSeason, phase: rosterPhaseForSeasonPhase(league.season.phase) },
    fullOffer,
  );
  if (!validation.ok) {
    return { accepted: false, violations: validation.violations, decisionReason: { code: 'invalidOffer', text: '報價不符合薪資規則，無法成交' } };
  }
  const demand = extensionDemand(league, player);
  const avg = Math.round(offer.annualSalaries.reduce((s, v) => s + v, 0) / offer.annualSalaries.length);
  if (avg < demand.askingAvg) {
    const state = getState(league);
    state.extensionFailures.set(playerId, (state.extensionFailures.get(playerId) ?? 0) + 1);
    const until = setCooldown(league, playerId);
    // 拒絕原因：報價低於要價；要價偏高的主因（戰績／上場時間／滿意度）取
    // demand.factors 首項——factors 本就是供 UI 顯示的說明；括號內的數字
    // （勝率、加價幅度）不在原因文案裡重複，只留主因名稱。
    const mainFactor = demand.factors[0]
      ? `（主因：${demand.factors[0].replace(/（[^）]*）/g, '').split('，')[0]}）`
      : '';
    return {
      accepted: false,
      violations: [`報價均薪 $${avg.toLocaleString('en-US')} 低於球員要價 $${demand.askingAvg.toLocaleString('en-US')}，談判破裂`],
      demand,
      cooldownUntil: until,
      decisionReason: { code: 'belowAsking', text: `報價低於要價，談判破裂${mainFactor}` },
    };
  }
  // 接受：舊合約由延長合約取代。新合約年薪＝延長年限的年薪；
  // 若在賽季中談（本季最後一年尚未打完），新合約自下一季起算，
  // 故 yearsRemaining 寫為延長年限＋1（本季 1 年＋延長 N 年），
  // annualSalaries 首年為本季剩餘合約年薪，之後為延長年薪。
  const inSeason = league.season.phase === 'regular' || league.season.phase === 'playoffs'
    || league.season.phase === 'playIn' || league.season.phase === 'finals';
  const currentSalaries = contractSalaries(contract);
  const newSalaries = inSeason
    ? [currentSalaries[0] ?? contractCurrentSalary(contract), ...offer.annualSalaries]
    : [...offer.annualSalaries];
  const newContract = buildContract({
    id: `contract-${playerId}-ext-${league.currentSeason}`,
    playerId,
    teamId: team.id,
    type: offer.exception === 'bird' ? 'bird' : 'standard',
    annualSalaries: newSalaries,
    playerOption: offer.playerOption ?? false,
    teamOption: offer.teamOption ?? false,
    exception: offer.exception,
    birdRights: offer.exception === 'bird' ? 'full' : 'none',
    birdYears: player.yearsInTeam,
    signedOn: league.season.currentDate,
    // 階段 5 整合：續約的交易限制以此判定（見 trade.ts extensionTradeBlockMonths）：
    // extensionDate＝續約日，extensionRaisePct＝（延長首年年薪 − 本季年薪）／本季年薪。
    // 加薪 ≥20% 者續約後 6 個月內不得交易。之前 negotiateExtension 未寫這兩個
    // 欄位，6 個月規則在真實流程中永遠觸發不了。
    extensionDate: league.season.currentDate,
    extensionRaisePct: (() => {
      const current = contractCurrentSalary(contract);
      const first = offer.annualSalaries[0] ?? current;
      return current > 0 ? (first - current) / current : 0;
    })(),
  });
  const contracts = league.contracts ?? [];
  const idx = contracts.findIndex((c) => c.id === contract.id);
  if (idx >= 0) contracts[idx] = newContract;
  else contracts.push(newContract);
  league.contracts = contracts;
  syncPlayerContractSnapshot(player, newContract);
  recordPersonnelMove(league, {
    type: 'extension',
    teamIds: [team.id],
    playerIds: [playerId],
    description: `${team.id} 與 ${displayName(player)}續約 ${offer.years} 年、均薪 $${avg.toLocaleString('en-US')}`,
  });
  return { accepted: true, violations: [], demand, contract: newContract, decisionReason: { code: 'accepted', text: '報價達到要價，球員接受續約' } };
}

// ------------------------------------------------------------------ 10 天合約

export interface TenDayResult {
  ok: boolean;
  violations: string[];
  contract?: Contract;
}

/**
 * 賽季中 10 天合約：薪資 ＝ 底薪 × 10/177，每位球員每隊每季最多 2 張，
 * 佔標準名單 1 人（須有名單空間）。合約到期後球員回到自由球員池
 * （到期清理見 waivers.expireTenDayContracts）。
 */
export function signTenDayContract(
  league: League,
  teamId: string,
  playerId: string,
): TenDayResult {
  const player = findPlayer(league, playerId);
  if (!player) return { ok: false, violations: [`找不到球員 ${playerId}`] };
  const team = findTeam(league, teamId);
  if (!team) return { ok: false, violations: [`找不到球隊 ${teamId}`] };
  if (player.teamId !== null) {
    return { ok: false, violations: [`${displayName(player)}目前仍有球隊，不能簽 10 天合約`] };
  }
  const state = getState(league);
  const key = `${teamId}:${playerId}`;
  const used = state.tenDayCounts.get(key) ?? 0;
  if (used >= TEN_DAY_MAX_PER_SEASON) {
    return { ok: false, violations: [`${displayName(player)}本季已在${teamNameZh(league, teamId)}簽過 ${TEN_DAY_MAX_PER_SEASON} 張 10 天合約，不能再簽`] };
  }
  if (standardCountOf(team) >= BALANCE.season.rosterMax) {
    return { ok: false, violations: [`名單已滿 ${BALANCE.season.rosterMax} 人，無法簽 10 天合約`] };
  }
  const yos = yearsOfService(player, league.currentSeason);
  // 階段 5 修正回合：底薪按當季表（minimumSalaryForSeason，隨薪資帽成長）。
  // 舊版用 minimumSalary(yos)（2026 年表），2027 年以後 10 天約會少算約 7%/年。
  const amount = Math.round((minimumSalaryForSeason(yos, league.currentSeason) / TEN_DAY_SEASON_DAYS) * 10);
  const contract = buildContract({
    id: `contract-${playerId}-tenday-${league.currentSeason}-${used + 1}`,
    playerId,
    teamId,
    type: 'tenDay',
    annualSalaries: [amount],
    exception: 'minimum',
    signedOn: league.season.currentDate,
  });
  if (!league.contracts) league.contracts = [];
  league.contracts.push(contract);
  player.teamId = teamId;
  player.pool = undefined;
  team.rosterIds.push(playerId);
  syncPlayerContractSnapshot(player, contract);
  state.tenDayCounts.set(key, used + 1);
  recordPersonnelMove(league, {
    type: 'signing',
    teamIds: [teamId],
    playerIds: [playerId],
    description: `${teamNameZh(league, teamId)}以 10 天合約簽下 ${displayName(player)}（$${amount.toLocaleString('en-US')}，本季第 ${used + 1} 張）`,
  });
  return { ok: true, violations: [], contract };
}

/** 供測試：重設模組狀態（測試間隔離用）。 */
/** 階段 9B：由外部（guided 談判談崩）設定冷卻到期日。 */
export function setNegotiationCooldown(league: League, playerId: string, untilDate: string): void {
  getState(league).cooldownUntil.set(playerId, untilDate);
}

/** 階段 9B：記錄一次談判破裂（要價隨破裂次數上升，同 negotiateExtension）。 */
export function recordNegotiationFailure(league: League, playerId: string): number {
  const state = getState(league);
  const n = (state.extensionFailures.get(playerId) ?? 0) + 1;
  state.extensionFailures.set(playerId, n);
  return n;
}

/** 階段 9B：談判狀態序列化（guided 同步進 League 存檔）。 */
export function exportNegotiationState(league: League): SerializedNegotiationState | null {
  const s = states.get(league);
  if (!s) return null;
  return {
    seasonYear: s.seasonYear,
    cooldownUntil: Object.fromEntries(s.cooldownUntil),
    tenDayCounts: Object.fromEntries(s.tenDayCounts),
    extensionFailures: Object.fromEntries(s.extensionFailures),
  };
}

/** 階段 9B：由存檔還原談判狀態（覆寫 WeakMap）。 */
export function restoreNegotiationState(league: League, data: SerializedNegotiationState | null): void {
  if (!data) { states.delete(league); return; }
  states.set(league, {
    seasonYear: data.seasonYear,
    cooldownUntil: new Map(Object.entries(data.cooldownUntil ?? {})),
    tenDayCounts: new Map(Object.entries(data.tenDayCounts ?? {})),
    extensionFailures: new Map(Object.entries(data.extensionFailures ?? {})),
  });
}

export function __clearNegotiationStateForTests(league: League): void {
  states.delete(league);
}
