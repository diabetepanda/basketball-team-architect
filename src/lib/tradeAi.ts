/**
 * 交易 AI 模組（階段 5：交易＋AI 估價＋反作弊）
 * ============================================================
 * 只做「價值與意願判斷」，不管合法性——合法性一律先走 trade.ts 的
 * validateTrade（薪資配平、名單人數、交易限制、Stepien 規則等），
 * 本模組只在合法的前提下決定 AI 接受／拒絕／還價。
 *
 * 數值全部放 BALANCE.tradeAi（見 src/config.ts）。
 *
 * 判斷流程（evaluateOffer）：
 *  1. 交易疲勞暫停中 → 一律拒絕（不記錄，避免暫停被無限延長）。
 *  2. validateTrade 不通過 → 拒絕（原因不複製違規文字、不洩漏數字）。
 *  3. 不可觸碰／核心保護／名單結構／薪資垃圾／中立價值護欄 → 拒絕。
 *  4. 盈餘（對 AI 隊的價值差，見 surplusForProposal）≥ 接受門檻（12%＋疲勞加成）→ 接受。
 *  5. 盈餘只差一點（≥ −5%）→ 還價（還價必須比原報價更接近公平，差距縮小至少一半）。
 *  6. 其餘 → 拒絕。
 *
 * 價值計算（surplusForProposal）：
 * - 以 valuation.valuePlayer（對 AI 隊視角：位置需求 × 體系適配 × 定位偏好）計雙方包裹；
 * - 剛簽約／剛交易／剛選入的球員打折（×0.8／×0.9／×0.9）；
 * - 多收人頭時，以開季 15 人為規劃目標，多出的人頭遲早要裁，裁人的死錢
 *   （waivers.remainingGuaranteedSalary）換算成價值點先扣掉，被裁的換入球員
 *   價值也不計入；
 * - 另以 valuePlayerNeutral 計中立價值，設護欄（盈餘不得低於 −10%）：即使某隊
 *   因位置需求很想要某球員，也不能接受中立價值上明顯吃虧的交易。
 *
 * 交易疲勞（TradeFatigue，存在 League.tradeFatigue，可序列化進存檔）：
 * 每對球隊記提議次數與連續被拒次數；每次提議接受門檻 ＋3%，連續 5 次被拒後
 * 暫停談判 7 天；提議次數每 30 天衰減 1 次。接受一筆交易後疲勞歸零。
 *
 * AI 主動提案（maybeProposeTradeToPlayer）與 AI 對 AI 交易（runAiTrades）：
 * 前者走玩家面門檻（12%）；後者走較低的 AI-AI 門檻（aiTradeAiAcceptSurplusPct，
 * 2%——AI 之間沒有人類可佔便宜的對象，見 findAiTradeOpportunities 說明）；
 * 主動提案另有頻率上限（每隊每季最多 2 次、全聯盟每 30 天最多 1 次）與
 * 對玩家的公平上限（中立價值上玩家吃虧不得超過 25%）。
 */
import { BALANCE } from '../config.ts';
import type {
  AiTradeProposalLogEntry,
  DraftPick,
  League,
  Player,
  Position,
  Team,
  TradeFatigueRecord,
  TradeProposal,
  Transaction,
} from '../types.ts';
import {
  applyTrade,
  daysBetween,
  draftPickList,
  tradeDeadlineForYear,
  validateTrade,
} from './trade.ts';
import { valueContract, valueDraftRights, valuePick, valuePlayer, valuePlayerNeutral } from './valuation.ts';
import { playerYearsRemaining } from './salary.ts';
import { createRng, type Rng } from './rng.ts';
import { remainingGuaranteedSalary } from './waivers.ts';
import { displayName, findContract, findPlayer, findTeam, standardCountOf, teamPlayers } from './personnelUtil.ts';
import { staffBonusBreakdown } from './staff.ts';
import { PHASE_ZH, tradeFrequencyMult, tradeThresholdBonus } from './aiBehavior.ts';
import { pendingDecisionEvents, queueAiTradeProposalDecision } from './events.ts';

const TAI = BALANCE.tradeAi;
const V = BALANCE.valuation;

const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

// ------------------------------------------------------------------ 型別

/** AI 對一筆報價的回應。reasons 為中文、不含任何數字（不洩漏確切價值）。 */
export interface AiTradeEvaluation {
  decision: 'accept' | 'reject' | 'counter';
  reasons: string[];
  counterProposal?: TradeProposal;
  /** 對 AI 隊的盈餘比例（(收到的價值 − 送出的價值)／送出的價值）。 */
  surplusPct: number;
  /** 中立價值盈餘比例（valuePlayerNeutral 計）。 */
  neutralSurplusPct: number;
  /** 本次使用的接受門檻（含疲勞加成）。 */
  thresholdPct: number;
  valueIn: number;
  valueOut: number;
}

/** surplusForProposal 的回傳（供測試與找漏洞腳本用）。 */
export interface TradeSurplus {
  valueIn: number;
  valueOut: number;
  surplusPct: number;
  neutralIn: number;
  neutralOut: number;
  neutralSurplusPct: number;
  /** 多收人頭預計裁員的死錢（價值點）；0＝不須裁人。 */
  waiveCostPoints: number;
  waivedPlayerIds: string[];
}

/** findAiTradeOpportunities 的回傳：雙方皆接受的候選交易。 */
export interface AiTradeOpportunity {
  proposal: TradeProposal;
  surplusForFrom: number;
  surplusForTo: number;
}

/** runAiTrades 的回傳；validations 為執行前一刻對每筆成交交易做的
 * validateTrade 實際檢查（供 10 季連跑證明「成交交易 0 違規」，不是事後
 * 對已變動的狀態重驗）；details 為每筆成交交易在發現時的雙邊盈餘
 * （evaluateCore 算出的值，執行後狀態已變、事後重算會失真）。 */
export interface AiTradesResult {
  executed: TradeProposal[];
  transactions: Transaction[];
  validations: Array<{ proposal: TradeProposal; ok: boolean; violations: string[] }>;
  details: Array<{ proposal: TradeProposal; surplusForFrom: number; surplusForTo: number }>;
}

/** maybeProposeTradeToPlayer 的回傳：提案與給玩家的說明。 */
export interface AiTradeProposalToPlayer {
  proposal: TradeProposal;
  explanation: string;
  fromTeamId: string;
}

/** getTradeBlock 的回傳：每隊願意交易的球員。 */
export interface TradeBlockEntry {
  teamId: string;
  playerIds: string[];
}

// ------------------------------------------------------------------ 欄位正規化

/** 補齊 League 上的交易 AI 欄位（舊存檔相容；就地寫回）。 */
export function ensureTradeAiFields(league: League): League {
  if (!Array.isArray(league.tradeFatigue)) league.tradeFatigue = [];
  league.tradeFatigue = league.tradeFatigue.filter(
    (r) => r && typeof r.teamA === 'string' && typeof r.teamB === 'string'
      && typeof r.proposals === 'number' && typeof r.consecutiveRejections === 'number'
      && typeof r.lastDate === 'string',
  );
  for (const r of league.tradeFatigue) {
    if (typeof r.blockedUntil !== 'string') r.blockedUntil = null;
  }
  if (!Array.isArray(league.aiTradeProposalLog)) league.aiTradeProposalLog = [];
  league.aiTradeProposalLog = league.aiTradeProposalLog.filter(
    (e) => e && typeof e.date === 'string' && typeof e.fromTeamId === 'string'
      && typeof e.toTeamId === 'string' && typeof e.season === 'number',
  );
  return league;
}

// ------------------------------------------------------------------ 交易疲勞

function pairKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

function findFatigueRecord(
  league: League,
  teamA: string,
  teamB: string,
): TradeFatigueRecord | undefined {
  const [a, b] = pairKey(teamA, teamB);
  return league.tradeFatigue?.find((r) => r.teamA === a && r.teamB === b);
}

export interface FatigueInfo {
  /** 累計提議次數（未衰減）。 */
  proposals: number;
  /** 衰減後的有效提議次數（每過 fatigueDecayDaysPerProposal 天 −1）。 */
  effectiveProposals: number;
  consecutiveRejections: number;
  /** 接受門檻加成（有效提議次數 × fatiguePerProposalPct）。 */
  thresholdBonusPct: number;
  blockedUntil: string | null;
  blocked: boolean;
}

/** 查詢兩隊之間的交易疲勞（asOfDate 預設取 league.season.currentDate）。 */
export function fatigueFor(
  league: League,
  teamA: string,
  teamB: string,
  asOfDate: string = league.season.currentDate,
): FatigueInfo {
  ensureTradeAiFields(league);
  const rec = findFatigueRecord(league, teamA, teamB);
  if (!rec) {
    return {
      proposals: 0, effectiveProposals: 0, consecutiveRejections: 0,
      thresholdBonusPct: 0, blockedUntil: null, blocked: false,
    };
  }
  const daysSince = Math.max(0, daysBetween(rec.lastDate, asOfDate));
  const decayed = Math.floor(daysSince / TAI.fatigueDecayDaysPerProposal);
  const effective = Math.max(0, rec.proposals - decayed);
  return {
    proposals: rec.proposals,
    effectiveProposals: effective,
    consecutiveRejections: rec.consecutiveRejections,
    thresholdBonusPct: effective * TAI.fatiguePerProposalPct,
    blockedUntil: rec.blockedUntil,
    blocked: rec.blockedUntil !== null && asOfDate <= rec.blockedUntil,
  };
}

/**
 * 寫入一次提議結果（供 evaluateOffer 自動呼叫，測試亦可直接呼叫）。
 * - 任何提議：proposals＋1、lastDate 更新。
 * - 被拒：consecutiveRejections＋1；達 fatigueBlockAfterRejections 次時，
 *   blockedUntil＝date＋fatigueBlockDays 天（暫停談判）。
 * - 還價：不計入連續被拒（還在談），但提議次數照算。
 * - 接受：疲勞歸零（成交後重新開始）。
 */
export function recordProposal(
  league: League,
  teamA: string,
  teamB: string,
  date: string,
  outcome: 'accepted' | 'rejected' | 'countered',
): TradeFatigueRecord {
  ensureTradeAiFields(league);
  const [a, b] = pairKey(teamA, teamB);
  let rec = findFatigueRecord(league, a, b);
  if (!rec) {
    rec = {
      teamA: a, teamB: b, proposals: 0,
      consecutiveRejections: 0, lastDate: date, blockedUntil: null,
    };
    league.tradeFatigue?.push(rec);
  }
  rec.proposals += 1;
  rec.lastDate = date;
  if (outcome === 'accepted') {
    rec.proposals = 0;
    rec.consecutiveRejections = 0;
    rec.blockedUntil = null;
  } else if (outcome === 'rejected') {
    rec.consecutiveRejections += 1;
    if (rec.consecutiveRejections >= TAI.fatigueBlockAfterRejections) {
      rec.blockedUntil = addDays(date, TAI.fatigueBlockDays);
    }
  }
  return rec;
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ 核心球員

/** 某隊的核心球員 id：Team.cores 指定者優先；未指定時為 Overall 前 2 名且年齡 < coreMaxAge 者。 */
export function corePlayerIds(team: Team, league: League): string[] {
  if (Array.isArray(team.cores) && team.cores.length > 0) {
    const roster = new Set(team.rosterIds);
    return team.cores.filter((id) => roster.has(id));
  }
  return teamPlayers(league, team.id)
    .filter((p) => p.age < TAI.coreMaxAge)
    .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, 2)
    .map((p) => p.id);
}

export function isCorePlayer(team: Team, league: League, playerId: string): boolean {
  return corePlayerIds(team, league).includes(playerId);
}

// ------------------------------------------------------------------ 估價（折價／死錢／盈餘）

/** 球員合約剩餘年限（正規合約優先，否則讀快照；皆無時為 1）。 */
function yearsRemainingOf(league: League, player: Player): number {
  const c = findContract(league, player.id);
  if (c) return Math.max(0, c.yearsRemaining);
  return playerYearsRemaining(player) ?? 1;
}

/**
 * 交易限制折價：剛簽約者 ×0.8、剛交易來者 ×0.9、剛選入者（選秀當季）×0.9。
 * 剛簽約者本來就受 validateTrade 的交易限制擋下大半時間，此處折的是
 * 「解禁後仍在限制期尾巴／剛能交易」的轉手價值（不好再轉手）。
 */
export function restrictionDiscount(player: Player, league: League, date: string): number {
  const c = findContract(league, player.id);
  let f = 1;
  if (c?.signedDate) {
    const d = daysBetween(c.signedDate, date);
    if (d >= 0 && d <= TAI.recentlySignedDays) f = Math.min(f, TAI.recentlySignedDiscount);
  }
  if (c?.acquiredViaTradeDate) {
    const d = daysBetween(c.acquiredViaTradeDate, date);
    if (d >= 0 && d <= TAI.recentlyTradedDays) f = Math.min(f, TAI.recentlyTradedDiscount);
  }
  if (typeof player.draftYear === 'number' && player.draftYear === league.currentSeason) {
    f = Math.min(f, TAI.recentlyDraftedDiscount);
  }
  return f;
}

/** 球員對某隊的價值（含交易限制折價）。 */
function adjustedPlayerValue(player: Player, league: League, team: Team, date: string): number {
  return valuePlayer(player, league, { team }) * restrictionDiscount(player, league, date);
}

interface PackageAssets {
  players: Player[];
  picks: DraftPick[];
  /** 未簽約新秀簽約權（階段 6 第二波，見 valuation.ts valueDraftRights）。 */
  rights: Player[];
}

/** 交易包對某隊的價值（球員含折價＋選秀權＋簽約權；TPE 不計入——TPE 是吸收機制，
 * 不是轉讓的資產，薪資面的好處已由 validateTrade 的配平規則處理）。 */
function packageValue(assets: PackageAssets, team: Team, league: League, date: string): number {
  let total = 0;
  for (const p of assets.players) total += adjustedPlayerValue(p, league, team, date);
  for (const pk of assets.picks) total += valuePick(pk, league, { team });
  for (const r of assets.rights) total += valueDraftRights(r, league, { team });
  return total;
}

/** 交易包的中立價值（不帶任何球隊偏好，供反作弊護欄與找漏洞腳本的裁判用）。 */
function neutralPackageValue(assets: PackageAssets, league: League): number {
  let total = 0;
  for (const p of assets.players) total += valuePlayerNeutral(p, league);
  for (const pk of assets.picks) total += valuePick(pk, league, {});
  for (const r of assets.rights) total += valueDraftRights(r, league, {});
  return total;
}

function resolveAssets(
  league: League,
  playerIds: string[],
  pickIds: string[],
  rightsIds: string[] = [],
): PackageAssets {
  const players: Player[] = [];
  for (const id of playerIds) {
    const p = findPlayer(league, id);
    if (p) players.push(p);
  }
  const byId = new Map(draftPickList(league).map((p) => [p.id, p]));
  const picks: DraftPick[] = [];
  for (const id of pickIds) {
    const pk = byId.get(id);
    if (pk) picks.push(pk);
  }
  const rights: Player[] = [];
  for (const id of rightsIds) {
    const p = findPlayer(league, id);
    if (p) rights.push(p);
  }
  return { players, picks, rights };
}

/** 從 AI 隊視角拆解提案：in＝AI 收到的，out＝AI 送出的。 */
function orientedAssets(
  league: League,
  proposal: TradeProposal,
  aiTeamId: string,
): { inAssets: PackageAssets; outAssets: PackageAssets } {
  if (aiTeamId === proposal.toTeamId) {
    return {
      inAssets: resolveAssets(league, proposal.fromPlayers ?? [], proposal.fromPicks ?? [], proposal.fromRights ?? []),
      outAssets: resolveAssets(league, proposal.toPlayers ?? [], proposal.toPicks ?? [], proposal.toRights ?? []),
    };
  }
  return {
    inAssets: resolveAssets(league, proposal.toPlayers ?? [], proposal.toPicks ?? [], proposal.toRights ?? []),
    outAssets: resolveAssets(league, proposal.fromPlayers ?? [], proposal.fromPicks ?? [], proposal.fromRights ?? []),
  };
}

/** 交易後某隊的假想名單（標準名單，依 rosterIds；不動真實狀態）。 */
function rosterAfterTrade(league: League, proposal: TradeProposal): Map<string, Player[]> {
  const byTeam = new Map<string, Player[]>();
  for (const t of league.teams) {
    byTeam.set(t.id, teamPlayers(league, t.id).filter((p) => t.rosterIds.includes(p.id)));
  }
  const move = (ids: string[], fromId: string, toId: string): void => {
    const from = byTeam.get(fromId) ?? [];
    const to = byTeam.get(toId) ?? [];
    for (const id of ids) {
      const idx = from.findIndex((p) => p.id === id);
      if (idx === -1) continue;
      const [p] = from.splice(idx, 1);
      if (p) to.push(p);
    }
    byTeam.set(fromId, from);
    byTeam.set(toId, to);
  };
  move(proposal.fromPlayers ?? [], proposal.fromTeamId, proposal.toTeamId);
  move(proposal.toPlayers ?? [], proposal.toTeamId, proposal.fromTeamId);
  return byTeam;
}

/** 某位置是否有人覆蓋（先發位置或副位置皆算）。 */
function coversPosition(roster: Player[], pos: Position): boolean {
  return roster.some((p) => p.position === pos || p.secondaryPositions?.includes(pos));
}

export interface WaivePlan {
  waivedIncomingIds: string[];
  waivedExistingIds: string[];
  deadMoneyUsd: number;
  costPoints: number;
}

/**
 * 多收人頭的裁員計畫：AI 以開季 15 人為規劃目標，交易後超過 15 人時，
 * 多出的人頭遲早要裁——按「死錢最便宜者先裁」（現實中球隊裁的也是底薪球員，
 * 不是剛換來的千萬年薪球員；同死錢時裁價值較低者），任一位置的唯一覆蓋者
 * 盡量不裁；死錢（剩餘保障薪資）換算成價值點。
 * 例行賽 validateTrade 已擋超過 15 人的交易，本計畫主要在休賽期生效。
 */
export function incomingWaiveCost(
  league: League,
  aiTeam: Team,
  proposal: TradeProposal,
  date: string,
): WaivePlan {
  const zero: WaivePlan = { waivedIncomingIds: [], waivedExistingIds: [], deadMoneyUsd: 0, costPoints: 0 };
  // 快速通道：先以人數計——交易後標準名單不超過 15 人時無須裁員，
  // 不必建出全聯盟 30 隊的交易後名單（rosterAfterTrade 每次掃全部球員，
  // 是 AI 交易掃描的效能熱點；1 換 1 交易永遠走此路徑，只有多收人頭
  // 致超 15 人時才走下方的完整裁員規劃）。
  const incomingIds = aiTeam.id === proposal.toTeamId ? (proposal.fromPlayers ?? []) : (proposal.toPlayers ?? []);
  const outgoingIds = aiTeam.id === proposal.toTeamId ? (proposal.toPlayers ?? []) : (proposal.fromPlayers ?? []);
  const isStandard = (id: string): boolean => {
    const p = findPlayer(league, id);
    return !!p;
  };
  const afterCount = standardCountOf(aiTeam)
    - outgoingIds.filter(isStandard).length
    + incomingIds.filter(isStandard).length;
  if (afterCount <= BALANCE.salary.rosterMaxRegular) return zero;
  const after = rosterAfterTrade(league, proposal).get(aiTeam.id) ?? [];
  const excess = after.length - BALANCE.salary.rosterMaxRegular;
  const plan: WaivePlan = { waivedIncomingIds: [], waivedExistingIds: [], deadMoneyUsd: 0, costPoints: 0 };
  if (excess <= 0) return plan;
  const incomingSet = new Set(incomingIds);
  const deadMoneyOf = (p: Player): number => {
    const c = findContract(league, p.id);
    return c ? remainingGuaranteedSalary(c, date, league.currentSeason) : 0;
  };
  // 候選順序：死錢便宜者先、同死錢價值低者先；任一位置的唯一覆蓋者盡量不裁
  // （除非別無選擇）。
  const ordered = [...after].sort(
    (a, b) => deadMoneyOf(a) - deadMoneyOf(b)
      || valuePlayerNeutral(a, league) - valuePlayerNeutral(b, league)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const remaining = [...after];
  const isSoleCover = (p: Player, roster: Player[]): boolean =>
    POSITIONS.some(
      (pos) => (p.position === pos || p.secondaryPositions?.includes(pos))
        && !roster.some((q) => q.id !== p.id && (q.position === pos || q.secondaryPositions?.includes(pos))),
    );
  let need = excess;
  for (const pass of [0, 1]) {
    for (const p of ordered) {
      if (need <= 0) break;
      if (!remaining.some((q) => q.id === p.id)) continue;
      if (pass === 0 && isSoleCover(p, remaining)) continue;
      remaining.splice(remaining.findIndex((q) => q.id === p.id), 1);
      if (incomingSet.has(p.id)) plan.waivedIncomingIds.push(p.id);
      else plan.waivedExistingIds.push(p.id);
      plan.deadMoneyUsd += deadMoneyOf(p);
      need -= 1;
    }
    if (need <= 0) break;
  }
  plan.costPoints = plan.deadMoneyUsd / V.valuePointUsd;
  return plan;
}

/**
 * 雙方包裹對 AI 隊的盈餘（含折價、裁員死錢成本；另附中立價值盈餘）。
 * surplusPct＝(valueIn − valueOut)／valueOut（valueOut 為 0 時以 1 計，避免除以零）。
 */
export function surplusForProposal(
  league: League,
  proposal: TradeProposal,
  aiTeamId: string,
  date: string,
): TradeSurplus {
  ensureTradeAiFields(league);
  const aiTeam = findTeam(league, aiTeamId);
  const { inAssets, outAssets } = orientedAssets(league, proposal, aiTeamId);
  let valueIn = aiTeam ? packageValue(inAssets, aiTeam, league, date) : neutralPackageValue(inAssets, league);
  const valueOut = aiTeam ? packageValue(outAssets, aiTeam, league, date) : neutralPackageValue(outAssets, league);
  let waiveCostPoints = 0;
  let waivedPlayerIds: string[] = [];
  if (aiTeam) {
    const plan = incomingWaiveCost(league, aiTeam, proposal, date);
    waiveCostPoints = plan.costPoints;
    waivedPlayerIds = [...plan.waivedIncomingIds, ...plan.waivedExistingIds];
    // 被裁的換入球員價值不計入（球隊拿不到），死錢成本另扣。
    for (const id of plan.waivedIncomingIds) {
      const p = findPlayer(league, id);
      if (p) valueIn -= adjustedPlayerValue(p, league, aiTeam, date);
    }
    valueIn -= waiveCostPoints;
  }
  const neutralIn = neutralPackageValue(inAssets, league);
  const neutralOut = neutralPackageValue(outAssets, league);
  const denom = Math.max(1, valueOut);
  const neutralDenom = Math.max(1, neutralOut);
  return {
    valueIn,
    valueOut,
    surplusPct: (valueIn - valueOut) / denom,
    neutralIn,
    neutralOut,
    neutralSurplusPct: (neutralIn - neutralOut) / neutralDenom,
    waiveCostPoints,
    waivedPlayerIds,
  };
}

// ------------------------------------------------------------------ 硬性檢查（不含盈餘門檻）

interface HardChecks {
  /** 拒絕原因（中文、不含數字）；空陣列＝全部通過。 */
  reasons: string[];
  /** 換入的薪資垃圾球員（合約價值很負且多年約）。 */
  dumpPlayers: Player[];
}

/** 核心／不可觸碰／名單結構／薪資垃圾／中立護欄檢查（合法性已由呼叫端先驗過）。 */
function hardChecks(
  league: League,
  proposal: TradeProposal,
  aiTeamId: string,
  date: string,
  surplus: TradeSurplus,
): HardChecks {
  const reasons: string[] = [];
  const aiTeam = findTeam(league, aiTeamId);
  if (!aiTeam) return { reasons: ['找不到球隊'], dumpPlayers: [] };
  const { inAssets, outAssets } = orientedAssets(league, proposal, aiTeamId);

  // 不可觸碰：AI 隊被要求送出的球員中有標示者，直接拒絕。
  if (outAssets.players.some((p) => p.isUntouchable)) {
    reasons.push('報價裡有我們標示不可觸碰的球員');
  }

  // 核心保護：除非重建隊且盈餘 ≥ coreReleaseSurplusPct，否則核心不交易。
  // 階段 10：送出的核心全為到期約（剩 ≤1 年）時改用
  // expiringCoreReleaseSurplusPct——不賣就白白離開，40% 門檻使
  // 重建賣到期核心 20 季 0 次；玩家面盈餘門檻與中立護欄不放寬。
  const cores = corePlayerIds(aiTeam, league);
  const givingCore = outAssets.players.filter((p) => cores.includes(p.id));
  if (givingCore.length > 0) {
    const rebuilding = aiTeam.phase === 'rebuilding';
    const allExpiring = givingCore.every((p) => yearsRemainingOf(league, p) <= 1);
    const releaseThreshold = allExpiring
      ? TAI.expiringCoreReleaseSurplusPct : TAI.coreReleaseSurplusPct;
    if (!(rebuilding && surplus.surplusPct >= releaseThreshold)) {
      reasons.push('核心球員是非賣品');
    }
  }

  // 名單結構：換完（扣除預計裁員）後任一位置不得為空，尤其不能沒有中鋒。
  const after = rosterAfterTrade(league, proposal).get(aiTeamId) ?? [];
  const waived = new Set(surplus.waivedPlayerIds);
  const kept = after.filter((p) => !waived.has(p.id));
  if (!coversPosition(kept, 'C')) {
    reasons.push('換完我們就沒有中鋒了');
  } else if (POSITIONS.some((pos) => !coversPosition(kept, pos))) {
    reasons.push('換完陣容位置會失衡');
  }

  // 薪資垃圾：吃下高薪低能多年約者，須拿到選秀權或年輕球員補償。
  const dumpPlayers = inAssets.players.filter((p) => {
    const cv = valueContract(p, league);
    return cv <= TAI.dumpContractValueThreshold && yearsRemainingOf(league, p) >= TAI.dumpMinYearsRemaining;
  });
  if (dumpPlayers.length > 0) {
    const debt = dumpPlayers.reduce((s, p) => s + Math.abs(valueContract(p, league)), 0);
    const picksValue = inAssets.picks.reduce((s, pk) => s + valuePick(pk, league, { team: aiTeam }), 0);
    const youngValue = inAssets.players
      .filter((p) => !dumpPlayers.includes(p) && p.age <= 25)
      .reduce((s, p) => s + adjustedPlayerValue(p, league, aiTeam, date), 0);
    if (picksValue + youngValue < debt * TAI.dumpCompensationRatio) {
      reasons.push('這份合約太沉重，需要選秀權或年輕球員補償');
    }
  }

  // 中立價值護欄：中立價值上也不能明顯吃虧。
  if (surplus.neutralSurplusPct < TAI.neutralFloorPct) {
    reasons.push('以中立價值來看也不划算');
  }

  return { reasons, dumpPlayers };
}

// ------------------------------------------------------------------ 核心評估

export interface EvaluateOpts {
  record: boolean;
  allowCounter: boolean;
  /** 覆寫接受門檻（預設 TAI.acceptSurplusPct 12%）；AI 對 AI 交易傳
   * TAI.aiTradeAiAcceptSurplusPct（見 config.ts 說明）。 */
  acceptSurplusPct?: number;
}

/** 核心評估（供 tradeFlow.ts 的 AI 對 AI 路徑用；玩家面請走 evaluateOffer）。
 * 內部函式，但匯出以利整合層共用同一套判斷。 */
export function evaluateCore(
  league: League,
  proposal: TradeProposal,
  aiTeamId: string,
  date: string,
  opts: EvaluateOpts,
): AiTradeEvaluation {
  ensureTradeAiFields(league);
  const aiTeam = findTeam(league, aiTeamId);
  const otherTeamId = aiTeamId === proposal.toTeamId ? proposal.fromTeamId : proposal.toTeamId;
  const fatigue = fatigueFor(league, proposal.fromTeamId, proposal.toTeamId, date);
  // 階段 10：球隊經理雙向作用（舊版只看被提案方經理且方向相反——
  // A+ 經理讓自家門檻降低、玩家自家經理無作用，實測接受率差 0.34pp）。
  // 新版：提案方經理談判力降低對方門檻（A+ −3pp／F ＋3pp），被提案方
  // 經理守門提高自家門檻（A+ ＋1.5pp／F −1.5pp）；合計不低於
  // gmThresholdFloorPct 硬底。threshold 只在步驟 4（合法性檢查
  // validateTrade 與硬性檢查 hardChecks 之後）使用，經理加成絕不
  // 放寬規則、中立價值護欄或核心保護，不能變成交易漏洞。
  const aiGm = staffBonusBreakdown(league, aiTeamId, date);
  const proposerGm = staffBonusBreakdown(league, otherTeamId, date);
  // 階段 9：保守個性要求較高盈餘（只加不減，反作弊門檻不得因定位／個性放寬）。
  const personalityBonus = aiTeam ? tradeThresholdBonus(aiTeam) : 0;
  const baseThreshold = opts.acceptSurplusPct ?? TAI.acceptSurplusPct;
  const threshold = Math.max(
    // 硬底只約束經理造成的下調，不抬高 AI 對 AI 的低門檻（2%）。
    Math.min(baseThreshold, BALANCE.staff.gmThresholdFloorPct),
    baseThreshold + fatigue.thresholdBonusPct
      - proposerGm.gmThresholdSlack + aiGm.gmProtectiveness + personalityBonus,
  );
  const finish = (ev: AiTradeEvaluation): AiTradeEvaluation => {
    if (opts.record) {
      const outcome = ev.decision === 'accept' ? 'accepted' : ev.decision === 'counter' ? 'countered' : 'rejected';
      recordProposal(league, proposal.fromTeamId, proposal.toTeamId, date, outcome);
    }
    return ev;
  };
  const reject = (reasons: string[], surplus: TradeSurplus): AiTradeEvaluation =>
    finish({
      decision: 'reject', reasons,
      surplusPct: surplus.surplusPct, neutralSurplusPct: surplus.neutralSurplusPct,
      thresholdPct: threshold, valueIn: surplus.valueIn, valueOut: surplus.valueOut,
    });

  if (!aiTeam || !findTeam(league, otherTeamId)) {
    return {
      decision: 'reject', reasons: ['找不到交易球隊'],
      surplusPct: -1, neutralSurplusPct: -1, thresholdPct: threshold, valueIn: 0, valueOut: 0,
    };
  }

  // 1. 疲勞暫停中：一律拒絕，不記錄（暫停期不因再提議而延長）。
  if (fatigue.blocked) {
    return {
      decision: 'reject', reasons: ['我們最近談得太頻繁，先休息一陣子再談'],
      surplusPct: 0, neutralSurplusPct: 0, thresholdPct: threshold, valueIn: 0, valueOut: 0,
    };
  }

  // 2. 合法性：不合法直接拒絕（原因不複製違規文字、不洩漏數字；不合法的
  // 提議不計入交易疲勞——根本沒進入談判）。
  const validation = validateTrade(league, proposal, date);
  if (!validation.ok) {
    return {
      decision: 'reject', reasons: ['這筆交易不符合聯盟規則，無法進行'],
      surplusPct: -1, neutralSurplusPct: -1, thresholdPct: threshold, valueIn: 0, valueOut: 0,
    };
  }

  const surplus = surplusForProposal(league, proposal, aiTeamId, date);

  // 3. 硬性檢查：不可觸碰／核心／結構／薪資垃圾／中立護欄。
  const hard = hardChecks(league, proposal, aiTeamId, date, surplus);
  if (hard.reasons.length > 0) return reject(hard.reasons, surplus);

  // 4. 盈餘門檻。
  if (surplus.surplusPct >= threshold) {
    return finish({
      decision: 'accept', reasons: ['這筆交易對我們划算'],
      surplusPct: surplus.surplusPct, neutralSurplusPct: surplus.neutralSurplusPct,
      thresholdPct: threshold, valueIn: surplus.valueIn, valueOut: surplus.valueOut,
    });
  }

  // 5. 只差一點：還價（差距縮小至少一半）；太遠或還價無解則拒絕。
  if (opts.allowCounter && surplus.surplusPct >= TAI.counterCloseThresholdPct) {
    const counter = buildCounter(league, proposal, aiTeamId, date, threshold, surplus);
    if (counter) {
      return finish({
        decision: 'counter', reasons: ['價值還差一點，我們這樣改如何'],
        counterProposal: counter,
        surplusPct: surplus.surplusPct, neutralSurplusPct: surplus.neutralSurplusPct,
        thresholdPct: threshold, valueIn: surplus.valueIn, valueOut: surplus.valueOut,
      });
    }
    return reject(['價值還差一點'], surplus);
  }
  return reject(
    [surplus.surplusPct >= TAI.counterCloseThresholdPct ? '價值還差一點' : '價值差距太大了'],
    surplus,
  );
}

/**
 * AI 收到玩家報價時的回應（AI 隊＝proposal.toTeamId）。
 * 先 validateTrade，再算價值差；只接受對自己有明確盈餘的交易。
 */
export function evaluateOffer(
  league: League,
  proposal: TradeProposal,
  date: string,
  rng?: Rng,
): AiTradeEvaluation {
  void rng;
  return evaluateCore(league, proposal, proposal.toTeamId, date, { record: true, allowCounter: true });
}

// ------------------------------------------------------------------ 還價

/** 該隊最早持有的選秀權（指定輪次、未在提案中、狀態 held；年份早者先）。 */
function earliestHeldPick(
  league: League,
  teamId: string,
  round: 1 | 2,
  excludeIds: Set<string>,
): DraftPick | undefined {
  return draftPickList(league)
    .filter((p) => p.currentTeamId === teamId && p.status === 'held' && p.round === round && !excludeIds.has(p.id))
    .sort((a, b) => a.season - b.season || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
}

/** 玩家隊名單中價值最低的非不可觸碰球員（未在提案中者；還價加碼用）。 */
function cheapestExtraPlayer(
  league: League,
  teamId: string,
  excludeIds: Set<string>,
): Player | undefined {
  return teamPlayers(league, teamId)
    .filter((p) => !excludeIds.has(p.id) && !p.isUntouchable)
    .sort((a, b) => valuePlayerNeutral(a, league) - valuePlayerNeutral(b, league)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
}

/**
 * 還價：依序嘗試加碼（對方加首輪籤／次輪籤、AI 少送一人、對方加一名球員、
 * AI 少送最高價值者並請對方加籤），第一個「通過全部硬性檢查、且差距比原報價
 * 縮小至少一半」的候選即為還價；無解時回傳 null（呼叫端改為拒絕）。
 */
function buildCounter(
  league: League,
  proposal: TradeProposal,
  aiTeamId: string,
  date: string,
  threshold: number,
  original: TradeSurplus,
): TradeProposal | null {
  const playerTeamId = aiTeamId === proposal.toTeamId ? proposal.fromTeamId : proposal.toTeamId;
  const originalShortfall = threshold - original.surplusPct;
  const usedPickIds = new Set([...(proposal.fromPicks ?? []), ...(proposal.toPicks ?? [])]);
  const usedPlayerIds = new Set([...(proposal.fromPlayers ?? []), ...(proposal.toPlayers ?? [])]);
  const aiTeam = findTeam(league, aiTeamId) as Team;
  const { outAssets } = orientedAssets(league, proposal, aiTeamId);

  const clone = (): TradeProposal => ({
    fromTeamId: proposal.fromTeamId,
    toTeamId: proposal.toTeamId,
    fromPlayers: [...(proposal.fromPlayers ?? [])],
    toPlayers: [...(proposal.toPlayers ?? [])],
    fromPicks: [...(proposal.fromPicks ?? [])],
    toPicks: [...(proposal.toPicks ?? [])],
    fromTpeId: proposal.fromTpeId ?? null,
    toTpeId: proposal.toTpeId ?? null,
  });

  const candidates: TradeProposal[] = [];
  // 候選 1：對方加一張次輪籤（最小的加碼，先試）。
  const r2 = earliestHeldPick(league, playerTeamId, 2, usedPickIds);
  if (r2) {
    const c = clone();
    if (playerTeamId === proposal.fromTeamId) c.fromPicks.push(r2.id);
    else c.toPicks.push(r2.id);
    candidates.push(c);
  }
  // 候選 2：AI 少送一名價值最低的球員（須還剩至少一人送出）。
  if (outAssets.players.length >= 2) {
    const cheapest = [...outAssets.players].sort(
      (a, b) => adjustedPlayerValue(a, league, aiTeam, date) - adjustedPlayerValue(b, league, aiTeam, date),
    )[0] as Player;
    const c = clone();
    if (aiTeamId === proposal.toTeamId) c.toPlayers = c.toPlayers.filter((id) => id !== cheapest.id);
    else c.fromPlayers = c.fromPlayers.filter((id) => id !== cheapest.id);
    candidates.push(c);
  }
  // 候選 3：對方加一名價值最低的球員。
  const extra = cheapestExtraPlayer(league, playerTeamId, usedPlayerIds);
  if (extra) {
    const c = clone();
    if (playerTeamId === proposal.fromTeamId) c.fromPlayers.push(extra.id);
    else c.toPlayers.push(extra.id);
    candidates.push(c);
  }
  // 候選 4：對方加一張首輪籤。
  const r1 = earliestHeldPick(league, playerTeamId, 1, usedPickIds);
  if (r1) {
    const c = clone();
    if (playerTeamId === proposal.fromTeamId) c.fromPicks.push(r1.id);
    else c.toPicks.push(r1.id);
    candidates.push(c);
  }
  // 候選 5：AI 少送最高價值者，對方加一張首輪籤。
  if (outAssets.players.length >= 1 && r1) {
    const priciest = [...outAssets.players].sort(
      (a, b) => adjustedPlayerValue(b, league, aiTeam, date) - adjustedPlayerValue(a, league, aiTeam, date),
    )[0] as Player;
    const c = clone();
    if (aiTeamId === proposal.toTeamId) c.toPlayers = c.toPlayers.filter((id) => id !== priciest.id);
    else c.fromPlayers = c.fromPlayers.filter((id) => id !== priciest.id);
    if (playerTeamId === proposal.fromTeamId) c.fromPicks.push(r1.id);
    else c.toPicks.push(r1.id);
    candidates.push(c);
  }

  for (const cand of candidates) {
    if (!validateTrade(league, cand, date).ok) continue;
    const s = surplusForProposal(league, cand, aiTeamId, date);
    // 差距縮小至少一半（shortfall 至少減半）。
    if (threshold - s.surplusPct > originalShortfall / 2) continue;
    const hard = hardChecks(league, cand, aiTeamId, date, s);
    if (hard.reasons.length > 0) continue;
    if (s.neutralSurplusPct < TAI.neutralFloorPct) continue;
    return cand;
  }
  return null;
}

// ------------------------------------------------------------------ 交易區塊

/** 該隊交易區塊的球員 id：掛上交易名單者優先；其餘為非核心的老將、合約到期者、重建隊球員。
 * 只列標準名單球員。 */
export function tradeBlockPlayerIds(team: Team, league: League): string[] {
  const cores = new Set(corePlayerIds(team, league));
  return teamPlayers(league, team.id)
    .filter((p) => {
      if (p.onTradeBlock) return true;
      if (cores.has(p.id)) return false;
      if (p.age >= 32) return true;
      if (yearsRemainingOf(league, p) <= 1) return true;
      if (team.phase === 'rebuilding') return true;
      return false;
    })
    .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((p) => p.id);
}

/** 每隊願意交易的球員（大概即可：非核心、老將重建隊、合約到期者；onTradeBlock 者優先列入）。 */
export function getTradeBlock(league: League): TradeBlockEntry[] {
  ensureTradeAiFields(league);
  return league.teams.map((t) => ({ teamId: t.id, playerIds: tradeBlockPlayerIds(t, league) }));
}

// ------------------------------------------------------------------ AI 主動提案

/**
 * AI 偶爾向玩家提交易（賽季中）。頻率上限（BALANCE.ai.proposal）：全聯盟
 * 每季最多 4 次、兩次間隔至少 21 天、同一隊每季最多 2 次。提案須符合
 * 提案隊定位與需求（重建隊不收高齡老將、爭冠隊只收即戰力，候選排序依
 * 定位）、通過 validateTrade、對 AI 有盈餘（玩家面 12% 門檻不放寬）、
 * 且對玩家不至於明顯吃虧（中立價值上玩家吃虧 ≤25%）。
 * 提案產生即寫入決策事件佇列（進存檔）；已有待處理提案時原樣回傳、
 * 不重抽（讀檔後亦然）。觸發時回傳提案與說明，由呼叫端自動暫停讓玩家決定。
 */
export function maybeProposeTradeToPlayer(
  league: League,
  playerTeamId: string,
  date: string,
  rng?: Rng,
): AiTradeProposalToPlayer | null {
  ensureTradeAiFields(league);
  // 已有待處理提案：原樣回傳存檔中的提案，不重抽。
  const pendingProposal = pendingDecisionEvents(league)
    .find((e) => e.kind === 'aiTradeProposal' && e.proposal);
  if (pendingProposal?.proposal) {
    // 同日已提案過：呼叫端當下已拿到提案，不再重複回傳；之後的日子
    // （含讀檔後）原樣回傳待處理提案，不重抽新提案。
    if (pendingProposal.date >= date) return null;
    return {
      proposal: structuredClone(pendingProposal.proposal),
      explanation: pendingProposal.explanation ?? pendingProposal.detail,
      fromTeamId: pendingProposal.proposal.fromTeamId,
    };
  }
  const r = rng ?? createRng(league.seed);
  const log = league.aiTradeProposalLog ?? [];
  const P = BALANCE.ai.proposal;
  // 頻率上限：全聯盟每季次數與兩次間隔。
  if (log.filter((e) => e.season === league.currentSeason).length >= P.maxPerSeason) return null;
  if (log.some((e) => daysBetween(e.date, date) >= 0 && daysBetween(e.date, date) < P.minIntervalDays)) {
    return null;
  }
  const playerTeam = findTeam(league, playerTeamId);
  if (!playerTeam) return null;
  const playerCandidates = [
    ...tradeBlockPlayerIds(playerTeam, league),
    ...teamPlayers(league, playerTeamId)
      .filter((p) => !isCorePlayer(playerTeam, league, p.id) && p.overall >= 72 && !p.isUntouchable)
      .map((p) => p.id),
  ];
  const seen = new Set<string>();
  const playerIds = playerCandidates.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const aiTeams = r.shuffle(league.teams.filter((t) => t.id !== playerTeamId));
  // 快篩（階段 5 整合）：29 隊 × 區塊 × 玩家候選人的全組合直接走
  // validateTrade＋evaluateCore 太貴（實測數秒）；先以快取價值篩掉
  // AI 盈餘不足 12% 或中立護欄／玩家公平不過的組合（快篩為上界，無漏判），
  // 只有倖存者才走完整評估。
  const cache = new TradeScanCache(league, date);
  for (const aiTeam of aiTeams) {
    const seasonCount = log.filter(
      (e) => e.fromTeamId === aiTeam.id && e.season === league.currentSeason,
    ).length;
    if (seasonCount >= P.maxPerTeamPerSeason) continue;
    // 候選排序依定位：重建隊先賣老將、爭冠隊先送年輕球員／籌碼換即戰力。
    const aiBlock = tradeBlockPlayerIds(aiTeam, league)
      .map((id) => findPlayer(league, id)).filter((p): p is Player => !!p)
      .sort((a, b) => aiTeam.phase === 'rebuilding'
        ? b.age - a.age || b.overall - a.overall
        : aiTeam.phase === 'contender'
          ? a.age - b.age || b.overall - a.overall
          : b.overall - a.overall)
      .map((p) => p.id);
    const targetIds = playerIds
      .map((id) => findPlayer(league, id)).filter((p): p is Player => !!p)
      .sort((a, b) => aiTeam.phase === 'rebuilding'
        ? a.age - b.age || b.overall - a.overall
        : b.overall - a.overall)
      .map((p) => p.id);
    for (const aiPlayerId of aiBlock) {
      const aiPlayer = findPlayer(league, aiPlayerId);
      if (!aiPlayer) continue;
      for (const plPlayerId of targetIds) {
        const plPlayer = findPlayer(league, plPlayerId);
        if (!plPlayer) continue;
        // 定位需求硬篩：重建隊不收高齡老將、爭冠隊只收即戰力。
        if (aiTeam.phase === 'rebuilding' && plPlayer.age >= 33) continue;
        if (aiTeam.phase === 'contender' && plPlayer.overall < 75) continue;
        const s = screenSwap(cache, aiPlayer, plPlayer, [], [], aiTeam, playerTeam);
        if (s.surplusA < TAI.acceptSurplusPct || s.neutralA < TAI.neutralFloorPct) continue;
        if (s.neutralB < -TAI.playerFairnessMaxPct) continue;
        const proposal: TradeProposal = {
          fromTeamId: aiTeam.id,
          toTeamId: playerTeamId,
          fromPlayers: [aiPlayer.id],
          toPlayers: [plPlayer.id],
          fromPicks: [],
          toPicks: [],
        };
        if (!validateTrade(league, proposal, date).ok) continue;
        const ev = evaluateCore(league, proposal, aiTeam.id, date, { record: false, allowCounter: false });
        if (ev.decision !== 'accept') continue;
        // 對玩家公平：中立價值上玩家吃虧不得超過 25%。
        const neutralIn = valuePlayerNeutral(aiPlayer, league);
        const neutralOut = valuePlayerNeutral(plPlayer, league);
        if (neutralIn < neutralOut * (1 - TAI.playerFairnessMaxPct)) continue;
        const entry: AiTradeProposalLogEntry = {
          date, fromTeamId: aiTeam.id, toTeamId: playerTeamId, season: league.currentSeason,
        };
        league.aiTradeProposalLog?.push(entry);
        const explanation = `${aiTeam.nameZh}（${PHASE_ZH[aiTeam.phase]}）想用${displayName(aiPlayer)}換你的${displayName(plPlayer)}，你覺得如何？`;
        const reasonDirection = aiTeam.phase === 'rebuilding'
          ? '重建隊出售老將、換取年輕資產'
          : aiTeam.phase === 'contender'
            ? '爭冠隊以年輕球員／籌碼換即戰力'
            : '競爭隊補強陣容缺口';
        queueAiTradeProposalDecision(league, {
          date, season: league.currentSeason,
          fromTeamId: aiTeam.id, toTeamId: playerTeamId,
          proposal, explanation, reasonDirection,
        });
        return { proposal, explanation, fromTeamId: aiTeam.id };
      }
    }
  }
  return null;
}

// ------------------------------------------------------------------ AI 之間的交易

// ------------------------------------------------------------------ AI 對 AI 交易掃描

/** 一次 AI 交易掃描內的估價快取（階段 5 整合）。
 * valuePlayer／valuePick 每次呼叫都要掃聯盟球員／算戰績排名，全對掃描
 * 重複呼叫上萬次是 100 秒的原因；掃描內聯盟狀態不變，同一 (球員, 球隊)
 * 的價值可快取。快取只做「必要條件快篩」：通過快篩的提案仍須走完整的
 * validateTrade＋evaluateCore（裁員死錢、核心保護、疲勞皆以完整評估為準；
 * 快篩只看盈餘與中立護欄，且裁員成本只會讓真實盈餘更低——快篩過、真實
 * 不過者由完整評估擋下；快篩不過、真實會過者不存在，因為快篩用的盈餘
 * 是真實盈餘的上界）。 */
class TradeScanCache {
  private playerValue = new Map<string, number>();
  private neutralPlayerValueCache = new Map<string, number>();
  private pickValueCache = new Map<string, number>();
  private neutralPickValueCache = new Map<string, number>();
  private tradeablePickLists = new Map<string, DraftPick[]>();
  private league: League;
  private date: string;

  constructor(league: League, date: string) {
    this.league = league;
    this.date = date;
  }

  playerValueToTeam(player: Player, team: Team): number {
    const key = `${player.id}|${team.id}`;
    let v = this.playerValue.get(key);
    if (v === undefined) {
      v = adjustedPlayerValue(player, this.league, team, this.date);
      this.playerValue.set(key, v);
    }
    return v;
  }

  neutralPlayerValue(player: Player): number {
    let v = this.neutralPlayerValueCache.get(player.id);
    if (v === undefined) {
      v = valuePlayerNeutral(player, this.league);
      this.neutralPlayerValueCache.set(player.id, v);
    }
    return v;
  }

  pickValueToTeam(pick: DraftPick, team: Team): number {
    const key = `${pick.id}|${team.id}`;
    let v = this.pickValueCache.get(key);
    if (v === undefined) {
      v = valuePick(pick, this.league, { team });
      this.pickValueCache.set(key, v);
    }
    return v;
  }

  neutralPickValue(pick: DraftPick): number {
    let v = this.neutralPickValueCache.get(pick.id);
    if (v === undefined) {
      v = valuePick(pick, this.league, {});
      this.neutralPickValueCache.set(pick.id, v);
    }
    return v;
  }

  /** 該隊可無條件交易的持有選秀權（年份早者先；有條件持有者排除，
   * validateTrade 亦會擋下 tradeable===false 的選秀權）。 */
  tradeablePicks(teamId: string, round: 1 | 2): DraftPick[] {
    const key = `${teamId}|${round}`;
    let list = this.tradeablePickLists.get(key);
    if (!list) {
      list = draftPickList(this.league)
        .filter((p) => p.currentTeamId === teamId && p.status === 'held' && p.round === round && p.tradeable !== false)
        .sort((a, b) => a.season - b.season || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      this.tradeablePickLists.set(key, list);
    }
    return list;
  }
}

/**
 * 該隊的 AI 交易候選球員（階段 5 整合）：交易區塊優先，不足時以非核心的
 * 標準名單球員（Overall 高者先）補齊到上限。補齊是必要的：互利交易多半是
 * 「年輕球員換老將」的位置／時間線互換——年輕角色球員既非老將、亦非合約
 * 到期者，不在交易區塊內，只看區塊永遠找不到互利組合。
 */
export function aiTradeCandidateIds(team: Team, league: League, maxCount: number): string[] {
  const block = tradeBlockPlayerIds(team, league);
  if (block.length >= maxCount) return block.slice(0, maxCount);
  const cores = new Set(corePlayerIds(team, league));
  const seen = new Set(block);
  const fill = teamPlayers(league, team.id)
    .filter((p) => !seen.has(p.id) && !cores.has(p.id) && !p.isUntouchable)
    // 階段 9：補齊排序依定位——重建隊先放老將上桌、爭冠隊先放年輕籌碼。
    .sort((a, b) => team.phase === 'rebuilding'
      ? b.age - a.age || b.overall - a.overall
      : team.phase === 'contender'
        ? a.age - b.age || b.overall - a.overall
        : b.overall - a.overall || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((p) => p.id);
  return [...block, ...fill].slice(0, maxCount);
}

/**
 * 快篩一組 1 換 1（可各附一張選秀權）的雙邊盈餘與中立盈餘。
 * teamA 收 bPlayer＋bPicks、送 aPlayer＋aPicks；teamB 相反。
 * 與 surplusForProposal 同式（不計裁員死錢——死錢只會讓真實盈餘更低，
 * 快篩為上界，無漏判）；通過快篩者仍須走完整評估。
 */
function screenSwap(
  cache: TradeScanCache,
  aPlayer: Player, bPlayer: Player,
  aPicks: DraftPick[], bPicks: DraftPick[],
  teamA: Team, teamB: Team,
): { surplusA: number; neutralA: number; surplusB: number; neutralB: number } {
  const side = (inPlayers: Player[], inPicks: DraftPick[], outPlayers: Player[], outPicks: DraftPick[], team: Team) => {
    let valueIn = 0;
    let valueOut = 0;
    let neutralIn = 0;
    let neutralOut = 0;
    for (const p of inPlayers) {
      valueIn += cache.playerValueToTeam(p, team);
      neutralIn += cache.neutralPlayerValue(p);
    }
    for (const p of outPlayers) {
      valueOut += cache.playerValueToTeam(p, team);
      neutralOut += cache.neutralPlayerValue(p);
    }
    for (const pk of inPicks) {
      valueIn += cache.pickValueToTeam(pk, team);
      neutralIn += cache.neutralPickValue(pk);
    }
    for (const pk of outPicks) {
      valueOut += cache.pickValueToTeam(pk, team);
      neutralOut += cache.neutralPickValue(pk);
    }
    return {
      surplusPct: (valueIn - valueOut) / Math.max(1, valueOut),
      neutralSurplusPct: (neutralIn - neutralOut) / Math.max(1, neutralOut),
    };
  };
  const a = side([bPlayer], bPicks, [aPlayer], aPicks, teamA);
  const b = side([aPlayer], aPicks, [bPlayer], bPicks, teamB);
  return { surplusA: a.surplusPct, neutralA: a.neutralSurplusPct, surplusB: b.surplusPct, neutralB: b.neutralSurplusPct };
}

/**
 * 找出 AI 對 AI 的交易機會（供測試與 runAiTrades 用；不執行、不記錄疲勞）。
 *
 * 做法（階段 5 整合，2026-12-09 實測舊版全聯盟掃描 102 秒、0 機會）：
 * - 隊伍對抽樣：每次掃描只掃 aiTradeMaxPairsPerScan 對（rng 洗牌後取前 N；
 *   全對 406 對掃一次太貴，覆蓋率靠每 7 天一次的定期掃描累積）。
 * - 候選人放寬：每隊最多 aiTradeCandidatesPerTeam 人（交易區塊＋非核心補齊）。
 * - 必要條件快篩（TradeScanCache）：先以快取價值算雙邊盈餘與中立盈餘，
 *   只有雙邊盈餘 ≥ AI-AI 門檻（aiTradeAiAcceptSurplusPct，2%）且中立盈餘
 *   ≥ neutralFloorPct（−10%）的組合才走完整評估——完整評估（validateTrade
 *   ＋雙方 evaluateCore，含核心保護、裁員死錢、疲勞加成）仍為最終裁決。
 * - 補差價：基礎 1 換 1 快篩不過時，試雙方各加一張次輪／首輪（最早可交易者）。
 *
 * AI-AI 門檻 2%（非玩家面的 12%）：AI 之間沒有人類可佔便宜的對象，門檻
 * 可低——真實交易多為位置互補／時間線互換的近似等價交易；中立護欄仍擋下
 * 明顯吃虧的交易。玩家面門檻維持 12%（見 evaluateOffer），反作弊不變。
 */
export function findAiTradeOpportunities(
  league: League,
  date: string,
  rng?: Rng,
): AiTradeOpportunity[] {
  ensureTradeAiFields(league);
  const r = rng ?? createRng(league.seed);
  const out: AiTradeOpportunity[] = [];
  const aiTeams = league.teams.filter((t) => t.id !== league.userTeamId);
  const pairs: Array<[Team, Team]> = [];
  for (let i = 0; i < aiTeams.length; i++) {
    for (let j = i + 1; j < aiTeams.length; j++) {
      pairs.push([aiTeams[i] as Team, aiTeams[j] as Team]);
    }
  }
  const shuffledPairs = r.shuffle(pairs).slice(0, TAI.aiTradeMaxPairsPerScan);
  const MAX_OPPORTUNITIES = 20;
  const threshold = TAI.aiTradeAiAcceptSurplusPct;
  const cache = new TradeScanCache(league, date);

  const tryProposal = (proposal: TradeProposal): AiTradeOpportunity | null => {
    if (!validateTrade(league, proposal, date).ok) return null;
    const evalOpts = { record: false, allowCounter: false, acceptSurplusPct: threshold };
    const evFrom = evaluateCore(league, proposal, proposal.fromTeamId, date, evalOpts);
    if (evFrom.decision !== 'accept') return null;
    const flipped: TradeProposal = {
      fromTeamId: proposal.toTeamId,
      toTeamId: proposal.fromTeamId,
      fromPlayers: [...(proposal.toPlayers ?? [])],
      toPlayers: [...(proposal.fromPlayers ?? [])],
      fromPicks: [...(proposal.toPicks ?? [])],
      toPicks: [...(proposal.fromPicks ?? [])],
      fromTpeId: proposal.toTpeId ?? null,
      toTpeId: proposal.fromTpeId ?? null,
    };
    const evTo = evaluateCore(league, flipped, proposal.toTeamId, date, evalOpts);
    if (evTo.decision !== 'accept') return null;
    return {
      proposal,
      surplusForFrom: evFrom.surplusPct,
      surplusForTo: evTo.surplusPct,
    };
  };

  for (const [teamA, teamB] of shuffledPairs) {
    if (out.length >= MAX_OPPORTUNITIES) break;
    const candA = aiTradeCandidateIds(teamA, league, TAI.aiTradeCandidatesPerTeam)
      .map((id) => findPlayer(league, id)).filter((p): p is Player => !!p);
    const candB = aiTradeCandidateIds(teamB, league, TAI.aiTradeCandidatesPerTeam)
      .map((id) => findPlayer(league, id)).filter((p): p is Player => !!p);
    // 補差價用的最早可交易選秀權（各隊首輪／次輪各一張；用過的在組合內排除）。
    const sweetA2 = cache.tradeablePicks(teamA.id, 2)[0];
    const sweetA1 = cache.tradeablePicks(teamA.id, 1)[0];
    const sweetB2 = cache.tradeablePicks(teamB.id, 2)[0];
    const sweetB1 = cache.tradeablePicks(teamB.id, 1)[0];
    for (const pa of candA) {
      for (const pb of candB) {
        if (out.length >= MAX_OPPORTUNITIES) break;
        // 基礎 1 換 1 快篩（A 隊收 pb、送 pa；B 隊相反）。
        const s = screenSwap(cache, pa, pb, [], [], teamA, teamB);
        const thresholdA = threshold + tradeThresholdBonus(teamA);
        const thresholdB = threshold + tradeThresholdBonus(teamB);
        if (s.surplusA >= thresholdA && s.neutralA >= TAI.neutralFloorPct
          && s.surplusB >= thresholdB && s.neutralB >= TAI.neutralFloorPct) {
          const found = tryProposal({
            fromTeamId: teamA.id, toTeamId: teamB.id,
            fromPlayers: [pa.id], toPlayers: [pb.id], fromPicks: [], toPicks: [],
          });
          if (found) { out.push(found); continue; }
        }
        // 補差價快篩：一方加一張選秀權（先試次輪、再試首輪，雙方皆可加）。
        const sweeteners: Array<{ giver: Team; pick: DraftPick }> = [];
        if (sweetA2) sweeteners.push({ giver: teamA, pick: sweetA2 });
        if (sweetA1) sweeteners.push({ giver: teamA, pick: sweetA1 });
        if (sweetB2) sweeteners.push({ giver: teamB, pick: sweetB2 });
        if (sweetB1) sweeteners.push({ giver: teamB, pick: sweetB1 });
        for (const { giver, pick } of sweeteners) {
          if (out.length >= MAX_OPPORTUNITIES) break;
          const s2 = screenSwap(
            cache, pa, pb,
            giver === teamA ? [pick] : [], giver === teamB ? [pick] : [],
            teamA, teamB,
          );
          if (s2.surplusA < threshold + tradeThresholdBonus(teamA) || s2.neutralA < TAI.neutralFloorPct) continue;
          if (s2.surplusB < threshold + tradeThresholdBonus(teamB) || s2.neutralB < TAI.neutralFloorPct) continue;
          const found2 = tryProposal({
            fromTeamId: teamA.id, toTeamId: teamB.id,
            fromPlayers: [pa.id], toPlayers: [pb.id],
            fromPicks: giver === teamA ? [pick.id] : [],
            toPicks: giver === teamB ? [pick.id] : [],
          });
          if (found2) { out.push(found2); break; }
        }
      }
    }
  }
  return out;
}

/**
 * 執行 AI 對 AI 的交易：掃描各隊需求，產生並執行交易（須通過 validateTrade
 * 與 AI-AI 盈餘門檻 aiTradeAiAcceptSurplusPct，見 findAiTradeOpportunities）。
 * 交易截止日前提高頻率（見 BALANCE.tradeAi）。
 * 每筆交易由 applyTrade 寫進異動／歷史紀錄。opts.chance 可覆寫執行機率
 * （測試用 1 強制執行）；預設依截止日距離取基礎／加成機率。
 * 回傳含 validations：執行前一刻對每筆成交交易做的 validateTrade 實際檢查。
 */
export function runAiTrades(
  league: League,
  date: string,
  rng?: Rng,
  opts: { maxTrades?: number; chance?: number; includeUserTeam?: boolean } = {},
): AiTradesResult {
  ensureTradeAiFields(league);
  const r = rng ?? createRng(league.seed);
  const maxTrades = opts.maxTrades ?? TAI.aiTradeMaxPerRun;
  const deadline = tradeDeadlineForYear(league.currentSeason);
  const daysToDeadline = daysBetween(date, deadline);
  const chance = opts.chance
    ?? (daysToDeadline >= 0 && daysToDeadline <= TAI.aiTradeDeadlineBoostDays
      ? TAI.aiTradeDeadlineChance
      : TAI.aiTradeBaseChance);
  const executed: TradeProposal[] = [];
  const transactions: Transaction[] = [];
  const validations: AiTradesResult['validations'] = [];
  const details: AiTradesResult['details'] = [];
  const evalOpts = { record: false, allowCounter: false, acceptSurplusPct: TAI.aiTradeAiAcceptSurplusPct };
  const opportunities = findAiTradeOpportunities(league, date, r);
  for (const opp of opportunities) {
    if (executed.length >= maxTrades) break;
    if (!opts.includeUserTeam
      && (opp.proposal.fromTeamId === league.userTeamId || opp.proposal.toTeamId === league.userTeamId)) {
      continue;
    }
    // 階段 9：個性影響交易頻率（激進隊較常成交、保守隊較少）；opts.chance
    // 明確覆寫時（測試）不套乘數。門檻本身不因個性放寬（見 evaluateCore）。
    const fromTeam = findTeam(league, opp.proposal.fromTeamId);
    const toTeam = findTeam(league, opp.proposal.toTeamId);
    const effectiveChance = opts.chance != null || !fromTeam || !toTeam
      ? chance
      : Math.min(1, chance * tradeFrequencyMult(fromTeam, toTeam));
    if (!r.chance(effectiveChance)) continue;
    // 狀態可能已被前一筆交易改變：執行前重新驗證合法性與雙方盈餘。
    const preValidation = validateTrade(league, opp.proposal, date);
    if (!preValidation.ok) continue;
    const evFrom = evaluateCore(league, opp.proposal, opp.proposal.fromTeamId, date, evalOpts);
    const flipped: TradeProposal = {
      fromTeamId: opp.proposal.toTeamId,
      toTeamId: opp.proposal.fromTeamId,
      fromPlayers: [...(opp.proposal.toPlayers ?? [])],
      toPlayers: [...(opp.proposal.fromPlayers ?? [])],
      fromPicks: [...(opp.proposal.toPicks ?? [])],
      toPicks: [...(opp.proposal.fromPicks ?? [])],
      fromTpeId: opp.proposal.toTpeId ?? null,
      toTpeId: opp.proposal.fromTpeId ?? null,
    };
    const evTo = evaluateCore(league, flipped, opp.proposal.toTeamId, date, evalOpts);
    if (evFrom.decision !== 'accept' || evTo.decision !== 'accept') continue;
    const res = applyTrade(league, opp.proposal, date);
    if (!res.ok || !res.transaction) continue;
    executed.push(opp.proposal);
    transactions.push(res.transaction);
    validations.push({ proposal: opp.proposal, ok: preValidation.ok, violations: preValidation.violations });
    details.push({ proposal: opp.proposal, surplusForFrom: opp.surplusForFrom, surplusForTo: opp.surplusForTo });
    recordProposal(league, opp.proposal.fromTeamId, opp.proposal.toTeamId, date, 'accepted');
  }
  return { executed, transactions, validations, details };
}
