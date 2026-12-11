/**
 * 交易流程整合層（階段 5）
 * ============================================================
 * 把 trade.ts（合法性）＋tradeAi.ts（價值判斷）接進賽季流程：
 * - proposeTrade：統一交易入口（玩家提案／AI 對 AI 共用）；
 * - runScheduledAiTrades：賽季中／休賽期定期執行 AI 對 AI 交易；
 * - checkAiTradeProposal：AI 主動向玩家隊提案（附完整包裹、薪資變化、
 *   AI 接受理由方向），由 seasonFlow 自動暫停讓玩家決定；
 * - runDailyTradeDuties：每日流程工作（讓渡每日結算＋定期交易掃描＋
 *   AI 提案檢查），供 seasonFlow.advanceDay 與 runFullSeason 的 onDay 鉤子呼叫。
 *
 * 定位同步：tradeAi 的估價／交易區塊依賴 team.phase（contender／
 * competitive／rebuilding），但 buildLeagueFromRoster 之後戰績會變；
 * 本層每次掃描前以 aiBehavior.classifyTeamDynamic 綜合戰績／年齡／
 * 核心合約／選秀權重算定位（syncTeamPhases，含遲滯與原因字串）。
 *
 * 交易截止日：沿用 schedule.ts 的 tradeDeadline（2026-27 為 2027-02-08），
 * 截止日後到總冠軍賽結束前禁交易（isTradeDeadlineBlocked，見 trade.ts）；
 * 截止日當天仍可交易。流程層在 proposeTrade 與定期掃描入口皆擋下。
 */
import { BALANCE } from '../config.ts';
import type {
  League,
  Player,
  Team,
  TradeProposal,
  Transaction,
} from '../types.ts';
import { aiExtendCorePlayers } from './offseason.ts';
import { syncTeamPhases as syncPhasesImpl, type PhaseChange } from './aiBehavior.ts';
import { refreshDecisionEvents, syncInfoEventsFromLeague } from './events.ts';
import { createRng, hashSeed, type Rng } from './rng.ts';
import { playerCurrentSalary } from './salary.ts';
import {
  applyTrade,
  daysBetween,
  isTradeDeadlineBlocked,
  tradeDeadlineForYear,
  validateTrade,
} from './trade.ts';
import {
  evaluateCore,
  evaluateOffer,
  maybeProposeTradeToPlayer,
  runAiTrades,
  type AiTradeProposalToPlayer,
  type AiTradesResult,
} from './tradeAi.ts';
import { valuePlayerNeutral } from './valuation.ts';
import { resolveWaivers } from './waivers.ts';
import { contractCurrentSalary, findContract, findPlayer, findTeam, teamPlayers } from './personnelUtil.ts';

const TAI = BALANCE.tradeAi;

/** 各隊定位動態重算並寫回存檔（階段 9：戰績／年齡／核心合約／選秀權
 * ＋遲滯＋原因字串，見 aiBehavior.syncTeamPhases）；回傳本次切換清單。 */
export function syncTeamPhases(league: League, opts: { force?: boolean } = {}): PhaseChange[] {
  return syncPhasesImpl(league, opts);
}

// ------------------------------------------------------------------ 統一交易入口

export interface TradeFlowResult {
  decision: 'accepted' | 'countered' | 'rejected' | 'pendingPlayer';
  proposal: TradeProposal;
  transaction?: Transaction;
  counterProposal?: TradeProposal;
  reasons: string[];
  validation: { ok: boolean; violations: string[] };
}

/**
 * 統一交易入口（玩家與 AI 共用）：
 * - 提案方 proposal.fromTeamId、回應方 proposal.toTeamId。
 * - 回應方為 AI：玩家提案走 evaluateOffer（12% 門檻，可還價）；
 *   AI 對 AI 走雙方 evaluateCore（AI-AI 門檻 2%，見 tradeAi.ts），
 *   接受即執行。
 * - 回應方為玩家隊（AI 主動向玩家提案）：不代玩家決定，回傳
 *   decision 'pendingPlayer'，由呼叫端（seasonFlow）自動暫停等玩家決定；
 *   玩家決定接受時以 opts.acceptByPlayer=true 再次呼叫本函式執行。
 * 任何路徑皆先過 validateTrade（薪資配平、名單、交易限制、Stepien、
 * 交易截止日），不合法即拒絕；成交後 applyTrade 更新名單、薪資表、
 * 輪替（被換走者移出輪替）、選秀權歸屬、TPE，並寫進異動／歷史紀錄。
 */
export function proposeTrade(
  league: League,
  proposal: TradeProposal,
  date: string,
  rng?: Rng,
  opts: { acceptByPlayer?: boolean } = {},
): TradeFlowResult {
  const validation = validateTrade(league, proposal, date);
  if (!validation.ok) {
    return {
      decision: 'rejected',
      proposal,
      reasons: validation.violations,
      validation: { ok: false, violations: validation.violations },
    };
  }
  const responder = findTeam(league, proposal.toTeamId);
  if (!responder) {
    return {
      decision: 'rejected',
      proposal,
      reasons: [`找不到交易球隊 ${proposal.toTeamId}`],
      validation: { ok: false, violations: [`找不到交易球隊 ${proposal.toTeamId}`] },
    };
  }
  const responderIsUser = proposal.toTeamId === league.userTeamId;
  if (responderIsUser) {
    if (!opts.acceptByPlayer) {
      return {
        decision: 'pendingPlayer',
        proposal,
        reasons: ['等玩家決定是否接受此交易'],
        validation: { ok: true, violations: [] },
      };
    }
    const res = applyTrade(league, proposal, date);
    if (!res.ok) {
      return {
        decision: 'rejected',
        proposal,
        reasons: res.violations,
        validation: { ok: true, violations: [] },
      };
    }
    return {
      decision: 'accepted',
      proposal,
      transaction: res.transaction,
      reasons: [],
      validation: { ok: true, violations: [] },
    };
  }
  // 回應方為 AI。
  const proposerIsUser = proposal.fromTeamId === league.userTeamId;
  if (proposerIsUser) {
    const ev = evaluateOffer(league, proposal, date, rng);
    if (ev.decision === 'accept') {
      const res = applyTrade(league, proposal, date);
      if (!res.ok) {
        return {
          decision: 'rejected',
          proposal,
          reasons: res.violations,
          validation: { ok: true, violations: [] },
        };
      }
      return {
        decision: 'accepted',
        proposal,
        transaction: res.transaction,
        reasons: [],
        validation: { ok: true, violations: [] },
      };
    }
    if (ev.decision === 'counter' && ev.counterProposal) {
      return {
        decision: 'countered',
        proposal,
        counterProposal: ev.counterProposal,
        reasons: ev.reasons,
        validation: { ok: true, violations: [] },
      };
    }
    return {
      decision: 'rejected',
      proposal,
      reasons: ev.reasons,
      validation: { ok: true, violations: [] },
    };
  }
  // AI 對 AI：雙方皆須通過 AI-AI 門檻，接受即執行（不還價）。
  const evalOpts = { record: false, allowCounter: false, acceptSurplusPct: TAI.aiTradeAiAcceptSurplusPct };
  const evFrom = evaluateCore(league, proposal, proposal.fromTeamId, date, evalOpts);
  if (evFrom.decision !== 'accept') {
    return {
      decision: 'rejected',
      proposal,
      reasons: evFrom.reasons,
      validation: { ok: true, violations: [] },
    };
  }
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
  if (evTo.decision !== 'accept') {
    return {
      decision: 'rejected',
      proposal,
      reasons: evTo.reasons,
      validation: { ok: true, violations: [] },
    };
  }
  const res = applyTrade(league, proposal, date);
  if (!res.ok) {
    return {
      decision: 'rejected',
      proposal,
      reasons: res.violations,
      validation: { ok: true, violations: [] },
    };
  }
  return {
    decision: 'accepted',
    proposal,
    transaction: res.transaction,
    reasons: [],
    validation: { ok: true, violations: [] },
  };
}

// ------------------------------------------------------------------ AI 主動提案（附完整資訊）

export type AiProposalReasonDirection = 'positionNeed' | 'winNow' | 'youngAssets' | 'picks' | 'value';

export interface AiProposalSalaryChange {
  incomingUsd: number;
  outgoingUsd: number;
  deltaUsd: number;
}

export interface AiTradeProposalPayload {
  proposal: TradeProposal;
  fromTeamId: string;
  explanation: string;
  /** AI 隊的接受理由方向（只給方向、不洩漏估價數字）。 */
  reasonDirection: AiProposalReasonDirection;
  reasonText: string;
  salaryChanges: {
    fromTeam: AiProposalSalaryChange;
    toTeam: AiProposalSalaryChange;
  };
}

function currentSalaryOf(league: League, player: Player): number {
  const c = findContract(league, player.id);
  if (c) return contractCurrentSalary(c);
  return playerCurrentSalary(player) ?? 0;
}

function salaryChangeFor(
  league: League,
  proposal: TradeProposal,
  teamId: string,
): AiProposalSalaryChange {
  const incomingIds = teamId === proposal.toTeamId ? (proposal.fromPlayers ?? []) : (proposal.toPlayers ?? []);
  const outgoingIds = teamId === proposal.toTeamId ? (proposal.toPlayers ?? []) : (proposal.fromPlayers ?? []);
  const incomingUsd = incomingIds.reduce((s, id) => s + currentSalaryOf(league, findPlayer(league, id) as Player), 0);
  const outgoingUsd = outgoingIds.reduce((s, id) => s + currentSalaryOf(league, findPlayer(league, id) as Player), 0);
  return { incomingUsd, outgoingUsd, deltaUsd: incomingUsd - outgoingUsd };
}

/** AI 隊接受此交易的理由方向（只給方向、不洩漏估價數字）。 */
export function proposalReasonDirection(
  league: League,
  proposal: TradeProposal,
  aiTeamId: string,
): AiProposalReasonDirection {
  const aiTeam = findTeam(league, aiTeamId);
  if (!aiTeam) return 'value';
  const inIds = aiTeamId === proposal.toTeamId ? (proposal.fromPlayers ?? []) : (proposal.toPlayers ?? []);
  const outIds = aiTeamId === proposal.toTeamId ? (proposal.toPlayers ?? []) : (proposal.fromPlayers ?? []);
  const inPicks = aiTeamId === proposal.toTeamId ? (proposal.fromPicks ?? []) : (proposal.toPicks ?? []);
  const outPicks = aiTeamId === proposal.toTeamId ? (proposal.toPicks ?? []) : (proposal.fromPicks ?? []);
  if (inPicks.length > outPicks.length) return 'picks';
  const inPlayers = inIds.map((id) => findPlayer(league, id)).filter((p): p is Player => !!p);
  const outPlayers = outIds.map((id) => findPlayer(league, id)).filter((p): p is Player => !!p);
  if (inPlayers.length > 0 && outPlayers.length > 0) {
    const inAge = inPlayers.reduce((s, p) => s + p.age, 0) / inPlayers.length;
    const outAge = outPlayers.reduce((s, p) => s + p.age, 0) / outPlayers.length;
    if (inAge + 2 <= outAge) return 'youngAssets';
    const inMax = Math.max(...inPlayers.map((p) => p.overall));
    const outMax = Math.max(...outPlayers.map((p) => p.overall));
    if (aiTeam.phase === 'contender' && inMax > outMax) return 'winNow';
    // 位置需求：換入球員的位置，AI 隊輪替前兩人平均 Overall ≤77。
    const outSet = new Set(outIds);
    for (const p of inPlayers) {
      const positions = [p.position, ...(p.secondaryPositions ?? [])];
      for (const pos of positions) {
        const atPos = teamPlayers(league, aiTeamId)
          .filter((q) => !outSet.has(q.id) && (q.position === pos || q.secondaryPositions?.includes(pos)))
          .sort((a, b) => b.overall - a.overall)
          .slice(0, 2);
        if (atPos.length > 0) {
          const avg = atPos.reduce((s, q) => s + q.overall, 0) / atPos.length;
          if (avg <= 77) return 'positionNeed';
        }
      }
    }
  }
  return 'value';
}

const REASON_TEXT: Record<AiProposalReasonDirection, string> = {
  positionNeed: '補強陣容較弱的位置',
  winNow: '提升即戰力、衝擊戰績',
  youngAssets: '換取年輕資產、著眼未來',
  picks: '累積選秀權',
  value: '雙方價值接近的交換',
};

/** AI 主動向玩家隊提案：附完整包裹（proposal 本身）、雙方薪資變化與
 * AI 接受理由方向；由呼叫端自動暫停讓玩家決定。截止日後不提案。 */
export function checkAiTradeProposal(
  league: League,
  date: string,
  rng?: Rng,
): AiTradeProposalPayload | null {
  if (isTradeDeadlineBlocked(league, date)) return null;
  syncTeamPhases(league);
  const base: AiTradeProposalToPlayer | null = maybeProposeTradeToPlayer(league, league.userTeamId, date, rng);
  if (!base) return null;
  const direction = proposalReasonDirection(league, base.proposal, base.fromTeamId);
  return {
    proposal: base.proposal,
    fromTeamId: base.fromTeamId,
    explanation: base.explanation,
    reasonDirection: direction,
    reasonText: REASON_TEXT[direction],
    salaryChanges: {
      fromTeam: salaryChangeFor(league, base.proposal, base.proposal.fromTeamId),
      toTeam: salaryChangeFor(league, base.proposal, base.proposal.toTeamId),
    },
  };
}

// ------------------------------------------------------------------ 定期 AI 交易

const lastAiTradeRun = new WeakMap<League, { date: string; season: number }>();

/**
 * 定期執行 AI 對 AI 交易（賽季中每 7 天掃一次，交易截止日前 14 天內
 * 改為每 2 天掃一次；休賽期亦每 7 天掃一次）：
 * - 賽季階段（regular／playIn／playoffs／finals）以外、或截止日已過者不掃；
 * - 每次掃描前同步各隊定位（按當下戰績）；
 * - 每次掃描的隊伍對抽樣以日期為種子（同一天重複呼叫結果相同，
 *   不同天抽不同對；見 tradeAi.ts findAiTradeOpportunities）。
 * 未到掃描間隔或不該掃時回傳 null（不是錯誤）。
 */
export function runScheduledAiTrades(
  league: League,
  date: string,
  rng?: Rng,
): AiTradesResult | null {
  const phase = league.season.phase;
  const inSeason = phase === 'regular' || phase === 'playIn' || phase === 'playoffs' || phase === 'finals';
  // 休賽期窗口：'offseason'（UI 流程的休賽期階段）與 'preseason'
  // （腳本流程：runFullSeason 換季後、下一季開幕前的休賽期，見 offseason.ts
  // runOffseasonAuto 說明；actionsForStage 亦開放季前交易）。
  const inOffseason = phase === 'offseason' || phase === 'preseason';
  if (!inSeason && !inOffseason) return null;
  if (inSeason && isTradeDeadlineBlocked(league, date)) return null;
  const deadline = tradeDeadlineForYear(league.currentSeason);
  const daysToDeadline = daysBetween(date, deadline);
  const interval = inSeason && daysToDeadline >= 0 && daysToDeadline <= TAI.aiTradeDeadlineBoostDays
    ? TAI.aiTradeDeadlineScanIntervalDays
    : TAI.aiTradeScanIntervalDays;
  const last = lastAiTradeRun.get(league);
  if (last && last.season === league.currentSeason && daysBetween(last.date, date) < interval) return null;
  lastAiTradeRun.set(league, { date, season: league.currentSeason });
  syncTeamPhases(league);
  const r = rng ?? createRng(hashSeed(`${league.seed}:${date}`));
  return runAiTrades(league, date, r);
}

// ------------------------------------------------------------------ 每日流程工作

export interface DailyTradeDutiesResult {
  /** 本日定期掃描執行的 AI 交易（未到掃描間隔時為 null）。 */
  trades: AiTradesResult | null;
  /** 本日 AI 主動向玩家隊的提案（無提案時為 null）。 */
  proposal: AiTradeProposalPayload | null;
  /** 本日讓渡期滿結算、進入自由球員市場的球員 id（無人期滿時為空陣列）。 */
  waiverCleared: string[];
}

/**
 * 每日交易相關流程工作（供 seasonFlow.advanceDay 與 runFullSeason 的
 * onDay 鉤子呼叫）：
 * 1. 讓渡每日結算（resolveWaivers：期內先跑 AI 認領、期滿者進自由球員
 *    市場）：無論是否開啟 AI 交易都跑——季中 UI 裁員進讓渡名單者亦須結算；
 *    無讓渡條目時為空操作。
 * 2. 定期 AI 交易掃描（opts.enableAiTrades 時）：按間隔執行 runAiTrades。
 * 3. AI 主動向玩家隊提案（opts.enableAiTrades 時）：頻率上限由
 *    maybeProposeTradeToPlayer 內部控制（BALANCE.ai.proposal）。
 * 4. 每月 1 日檢查點（階段 9）：同步定位、AI 核心提前續約、刷新決策
 *    事件（合約到期／要求交易／要求上場時間）、同步資訊事件。
 * date 須由呼叫端明確傳入（runFullSeason 的 onDay 在整段模擬完才寫回
 * currentDate，流程內不得以 league.season.currentDate 當作今天）。
 */
export function runDailyTradeDuties(
  league: League,
  date: string,
  rng?: Rng,
  opts: { enableAiTrades?: boolean } = {},
): DailyTradeDutiesResult {
  const waiverCleared = resolveWaivers(league, { date, autoUserTeam: true });
  if (!opts.enableAiTrades) {
    return { trades: null, proposal: null, waiverCleared };
  }
  const trades = runScheduledAiTrades(league, date, rng);
  const proposal = checkAiTradeProposal(league, date, rng);
  if (trades && trades.executed.length > 0) syncInfoEventsFromLeague(league);
  // 每月檢查點：定位同步＋核心提前續約（例行賽）＋決策／資訊事件刷新。
  if (date.endsWith('-01')) {
    syncTeamPhases(league);
    if (league.season.phase === 'regular') aiExtendCorePlayers(league, date);
    refreshDecisionEvents(league, date);
    syncInfoEventsFromLeague(league);
  }
  return { trades, proposal, waiverCleared };
}

/** 供連跑腳本／測試用的中立價值（交易公平性統計用，不進流程判斷）。 */
export function neutralValueOfPlayer(league: League, playerId: string): number {
  const p = findPlayer(league, playerId);
  return p ? valuePlayerNeutral(p, league) : 0;
}
