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
import { isSellCoreCandidate, syncTeamPhases as syncPhasesImpl, type PhaseChange } from './aiBehavior.ts';
import { ensureEventState, refreshDecisionEvents, syncInfoEventsFromLeague } from './events.ts';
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
import { valuePick, valuePlayer, valuePlayerNeutral } from './valuation.ts';
import { resolveWaivers } from './waivers.ts';
import { contractCurrentSalary, findContract, findPlayer, findTeam, teamPlayers } from './personnelUtil.ts';

const TAI = BALANCE.tradeAi;

/** 各隊定位動態重算並寫回存檔（階段 9：戰績／年齡／核心合約／選秀權
 * ＋遲滯＋原因字串，見 aiBehavior.syncTeamPhases）；回傳本次切換清單。 */
export function syncTeamPhases(
  league: League,
  opts: { force?: boolean; date?: string; window?: boolean } = {},
): PhaseChange[] {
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
  syncTeamPhases(league, { date });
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
  syncTeamPhases(league, { date });
  const r = rng ?? createRng(hashSeed(`${league.seed}:${date}`));
  return runAiTrades(league, date, r);
}


// ------------------------------------------------------------------ 重建賣出到期核心

export interface SellCoreResult {
  sold: Array<{ teamId: string; playerId: string; toTeamId: string; detail: string }>;
  attemptedCores: number;
}

/**
 * 重建隊主動賣出到期核心（階段 9 修正回合）：合約最後一季的老核心
 * 不續約就到期前交易換年輕球員／選秀權，不能白白離開。包裹搜尋以
 * 中立價值快篩（雙方中立盈餘皆不低於護欄），成交裁決走既有
 * proposeTrade AI-AI 路徑（validateTrade＋雙方 evaluateCore，含核心
 * 保護 40% 盈餘與反作弊門檻，不放寬）。買家限爭冠／競爭 AI 隊。
 * 結果寫入 coreExtensionLog（action sold／sellFailed，校準明細用）。
 */
export function aiSellExpiringCores(league: League, date: string): SellCoreResult {
  ensureEventState(league);
  const result: SellCoreResult = { sold: [], attemptedCores: 0 };
  if (isTradeDeadlineBlocked(league, date)) return result;
  syncTeamPhases(league, { date });
  const B = BALANCE.ai.behavior;
  const log = league.coreExtensionLog!;
  // 中立價值快取（包裹搜尋效能：同一球員／選秀權只算一次）
  const neutralCache = new Map<string, number>();
  const neutralOf = (player: Player): number => {
    let v = neutralCache.get(player.id);
    if (v === undefined) {
      v = valuePlayerNeutral(player, league);
      neutralCache.set(player.id, v);
    }
    return v;
  };
  const teamValueCache = new Map<string, number>();
  const valueToTeam = (player: Player, team: Team): number => {
    const key = `${player.id}|${team.id}`;
    let v = teamValueCache.get(key);
    if (v === undefined) {
      v = valuePlayer(player, league, { team });
      teamValueCache.set(key, v);
    }
    return v;
  };
  const pickValueCache = new Map<string, number>();
  const pickNeutralOf = (pickId: string, pick: Parameters<typeof valuePick>[0]): number => {
    let v = pickValueCache.get(pickId);
    if (v === undefined) {
      v = valuePick(pick, league, {});
      pickValueCache.set(pickId, v);
    }
    return v;
  };
  const pickTeamValueCache = new Map<string, number>();
  const pickValueToTeam = (
    pickId: string, pick: Parameters<typeof valuePick>[0], team: Team,
  ): number => {
    const key = `${pickId}|${team.id}`;
    let v = pickTeamValueCache.get(key);
    if (v === undefined) {
      v = valuePick(pick, league, { team });
      pickTeamValueCache.set(key, v);
    }
    return v;
  };
  const picksOf = (teamId: string, round: 1 | 2) => (league.draftPicks ?? league.picks ?? [])
    .filter((pk) => (pk.currentTeamId ?? pk.ownerTeamId) === teamId
      && pk.round === round && (pk.status == null || pk.status === 'held')
      && pk.tradeable !== false && pk.season > league.currentSeason)
    .sort((a, b) => a.season - b.season || (a.id < b.id ? -1 : 1));

  for (const team of league.teams) {
    if (team.id === league.userTeamId || team.phase !== 'rebuilding') continue;
    for (const core of teamPlayers(league, team.id)) {
      if (!isSellCoreCandidate(league, team, core)) continue;
      if (log.some((e) => e.playerId === core.id && e.season === league.currentSeason
        && e.action === 'sold')) continue;
      // 賣出重試節流：未成交者只在 1–2 月（截止日前）再試一次，
      // 每季最多兩輪搜尋，避免每月重跑昂貴的包裹評估。
      const sellFailures = log.filter((e) => e.playerId === core.id
        && e.season === league.currentSeason && e.action === 'sellFailed').length;
      const month = Number(date.slice(5, 7));
      if (sellFailures >= 2) continue;
      if (sellFailures >= 1 && month !== 1 && month !== 2) continue;
      result.attemptedCores += 1;
      const coreValue = neutralOf(core);
      const sellerFillers = teamPlayers(league, team.id)
        .filter((q) => q.id !== core.id && q.overall <= 76 && !q.isUntouchable)
        .sort((a, b) => a.overall - b.overall)
        .slice(0, 2);
      interface Pkg { proposal: TradeProposal; ratio: number; score: number }
      const packages: Pkg[] = [];
      // 買家優先序：爭冠隊優先，其次競爭隊；同定位以核心位置缺口大者先
      // （位置需求視角差是賣家盈餘達核心保護門檻的關鍵）。
      const corePosNeed = (t: Team): number => {
        const atPos = teamPlayers(league, t.id)
          .filter((x) => x.position === core.position
            || (x.secondaryPositions ?? []).includes(core.position))
          .sort((a, b) => b.overall - a.overall).slice(0, 2);
        return atPos.length
          ? atPos.reduce((sum, x) => sum + x.overall, 0) / atPos.length : 0;
      };
      const buyers = league.teams
        .filter((t) => t.id !== team.id && t.id !== league.userTeamId && t.phase !== 'rebuilding')
        .sort((a, b) => (a.phase === b.phase
          ? corePosNeed(a) - corePosNeed(b) || (a.id < b.id ? -1 : 1)
          : a.phase === 'contender' ? -1 : 1))
        .slice(0, 14);
      for (const buyer of buyers) {
        const roster = teamPlayers(league, buyer.id).filter((q) => !q.isUntouchable);
        const singles = roster
          .filter((q) => q.age <= 31 && q.overall >= 70);
        const returnSets: Player[][] = singles.map((q) => [q]);
        // 年輕球員＋薪資填充的雙人包裹（名單人數由 validateTrade 把關）
        const young = roster.filter((q) => q.age <= 25 && q.overall >= 70)
          .sort((a, b) => b.overall - a.overall).slice(0, 3);
        const fillers = roster.filter((q) => q.overall >= 68 && q.overall <= 80)
          .sort((a, b) => currentSalaryOf(league, b) - currentSalaryOf(league, a)).slice(0, 3);
        for (const y of young) {
          for (const f of fillers) {
            if (f.id !== y.id) returnSets.push([y, f]);
          }
        }
        const pickOptions: Array<string[]> = [[]];
        const second = picksOf(buyer.id, 2)[0];
        const first = picksOf(buyer.id, 1)[0];
        if (second) pickOptions.push([second.id]);
        if (first) pickOptions.push([first.id]);
        const pickById = new Map((league.draftPicks ?? league.picks ?? []).map((pk) => [pk.id, pk]));
        for (const ret of returnSets) {
          for (const sellerExtra of [[], ...sellerFillers.map((f) => [f])] as Player[][]) {
            const outValue = coreValue
              + sellerExtra.reduce((sum, q) => sum + neutralOf(q), 0);
            for (const pickIds of pickOptions) {
              const inValue = ret.reduce((sum, q) => sum + neutralOf(q), 0)
                + pickIds.reduce((sum, id) => sum + pickNeutralOf(id, pickById.get(id)!), 0);
              const ratio = inValue / Math.max(1, outValue);
              // 中立護欄快篩：賣家不低於 -10%、買家不低於 -10%（ratio ≤ 1/0.9）
              if (ratio < 0.9 || ratio > 1.11) continue;
              // 雙方視角盈餘快篩排序：到期核心放人門檻為
              // expiringCoreReleaseSurplusPct（階段 10，舊 40% 使賣出
              // 20 季 0 次）；以雙方盈餘距門檻的較小者排序，
              // 先評估最有機會成交的包裹。
              const sellerIn = ret.reduce((sum, q) => sum + valueToTeam(q, team), 0)
                + pickIds.reduce(
                  (sum, id) => sum + pickValueToTeam(id, pickById.get(id)!, team), 0,
                );
              const sellerOut = valueToTeam(core, team)
                + sellerExtra.reduce((sum, q) => sum + valueToTeam(q, team), 0);
              const buyerIn = valueToTeam(core, buyer)
                + sellerExtra.reduce((sum, q) => sum + valueToTeam(q, buyer), 0);
              const buyerOut = ret.reduce((sum, q) => sum + valueToTeam(q, buyer), 0)
                + pickIds.reduce(
                  (sum, id) => sum + pickValueToTeam(id, pickById.get(id)!, buyer), 0,
                );
              const sellerSurplus = (sellerIn - sellerOut) / Math.max(1, sellerOut);
              const buyerSurplus = (buyerIn - buyerOut) / Math.max(1, buyerOut);
              const youngBonus = ret.reduce(
                (sum, q) => sum + (q.age <= 25 ? 0.02 : q.age <= 27 ? 0.01 : 0), 0,
              ) + pickIds.length * 0.02;
              const score = Math.min(
                sellerSurplus - BALANCE.tradeAi.expiringCoreReleaseSurplusPct,
                buyerSurplus - 0.02,
              ) + youngBonus;
              packages.push({
                proposal: {
                  fromTeamId: team.id, toTeamId: buyer.id,
                  fromPlayers: [core.id, ...sellerExtra.map((q) => q.id)],
                  toPlayers: ret.map((q) => q.id),
                  fromPicks: [], toPicks: pickIds,
                },
                ratio, score,
              });
            }
          }
        }
      }
      packages.sort((a, b) => b.score - a.score);
      let soldDetail: string | null = null;
      let soldTo: string | null = null;
      let evaluations = 0;
      for (const pkg of packages) {
        if (evaluations >= B.sellCoreMaxEvaluations) break;
        evaluations += 1;
        const res = proposeTrade(league, pkg.proposal, date);
        if (res.decision === 'accepted') {
          soldTo = pkg.proposal.toTeamId;
          const retNames = pkg.proposal.toPlayers
            .map((id) => findPlayer(league, id)?.name ?? id).join('、');
          const pickText = (pkg.proposal.toPicks ?? []).length
            ? `＋選秀權 ${(pkg.proposal.toPicks ?? []).join('、')}` : '';
          soldDetail = `賣至 ${soldTo}，換回 ${retNames}${pickText}`;
          break;
        }
      }
      if (soldDetail && soldTo) {
        log.push({
          playerId: core.id, teamId: team.id, season: league.currentSeason,
          date, ok: true, action: 'sold', detail: soldDetail,
        });
        result.sold.push({ teamId: team.id, playerId: core.id, toTeamId: soldTo, detail: soldDetail });
        syncInfoEventsFromLeague(league);
      } else {
        log.push({
          playerId: core.id, teamId: team.id, season: league.currentSeason,
          date, ok: false, action: 'sellFailed',
          detail: `到期前賣出未成交（評估 ${evaluations} 組包裹，皆未過既有交易門檻）`,
        });
      }
    }
  }
  return result;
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
  let trades: AiTradesResult | null = null;
  let proposal: AiTradeProposalPayload | null = null;
  if (opts.enableAiTrades) {
    trades = runScheduledAiTrades(league, date, rng);
    proposal = checkAiTradeProposal(league, date, rng);
  }
  // 每月檢查點：定位同步＋核心提前續約＋重建賣出到期核心（例行賽）。
  if (date.endsWith('-01')) {
    syncTeamPhases(league, { date });
    if (league.season.phase === 'regular') {
      aiExtendCorePlayers(league, date);
      if (opts.enableAiTrades) aiSellExpiringCores(league, date);
    }
  }
  // 修正回合事件即時化：決策事件每日刷新（合約到期／要求交易／上場
  // 時間當天入列並由 advanceDay 暫停，不等每月檢查點；冪等且已優化
  // 重複計算），資訊事件每日同步（交易／簽約／傷病／獎項當天進列表）。
  // 不受 enableAiTrades 影響——純推進也要即時通知。
  refreshDecisionEvents(league, date);
  syncInfoEventsFromLeague(league);
  return { trades, proposal, waiverCleared };
}

/** 供連跑腳本／測試用的中立價值（交易公平性統計用，不進流程判斷）。 */
export function neutralValueOfPlayer(league: League, playerId: string): number {
  const p = findPlayer(league, playerId);
  return p ? valuePlayerNeutral(p, league) : 0;
}
