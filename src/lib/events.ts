/**
 * 事件通知資料層（階段 9）
 * ============================================================
 * - 決策事件（DecisionEvent）：需要玩家決策／確認的事件佇列，進存檔。
 *   AI 交易提議（tradeFlow 產生時入列，payload 保存完整提案，讀檔不重抽）、
 *   合約即將到期（附球員要求薪資／年限與市場行情）、要求交易（整合
 *   tradeDemands）、要求更多上場時間（主力分鐘長期低於預期偵測）、
 *   自家球隊傷病通報（seasonFlow 整合既有 injury 暫停）。
 * - 設定（EventSettings）：哪些類型推進時自動暫停，預設全開、進存檔；
 *   關閉者不暫停，但事件仍進佇列與列表。
 * - 資訊事件（InfoEvent）：他隊重要交易／簽約（門檻 BALANCE.events）、
 *   紀錄打破（聯盟單季紀錄簿 leagueRecords）、獎項與里程碑、重大傷病、
 *   教練更換、要求交易。由 syncInfoEventsFromLeague 從 transactions／
 *   history／injuryNotices／tradeDemands 同步（sourceId 去重、冪等），
 *   不改既有寫入點；推進流程與校準在關鍵點呼叫同步。
 * - 篩選 API（listInfoEvents：類型／球隊／時間倒序）與首頁儀表板摘要
 *   （dashboardSummary）。
 * - 事件量控制：資訊事件只留最近 BALANCE.events.maxInfoEvents 筆、
 *   已解決決策事件只留最近 maxResolvedDecisionEvents 筆（待處理永不截斷）。
 */
import { BALANCE } from '../config.ts';
import type {
  DecisionEvent, DecisionEventKind, EventSettings, InfoEvent, InfoEventKind,
  InjurySeverity, League, LeagueRecordBook, TradeProposal,
} from '../types.ts';
import {
  contractCurrentSalary, displayName, findContract, findPlayer, findTeam,
  targetMinutesOf, teamPlayers,
} from './personnelUtil.ts';
import { expectedSalary } from './freeAgency.ts';
import { extensionDemand } from './negotiation.ts';
import { salaryCapForSeason, taxLineForSeason, teamPayroll } from './salary.ts';
import { chemistryOf, moraleOf } from './morale.ts';
import { defaultRotation } from './rotation.ts';
import { isAiPersonality, personalityForTeam, syncTeamPhases } from './aiBehavior.ts';
import { sanitizePlayerText, teamNameZh } from './displayText.ts';

const E = BALANCE.events;

export function defaultEventSettings(): EventSettings {
  return {
    pauseOnAiTradeProposal: true,
    pauseOnExpiringContract: true,
    pauseOnTradeDemand: true,
    pauseOnMinutesDemand: true,
    pauseOnInjury: true,
  };
}

export function defaultLeagueRecordBook(): LeagueRecordBook {
  return { ppg: null, rpg: null, apg: null, teamWins: null, settledThroughSeason: null };
}

/** 確保事件欄位存在且設定完整（舊存檔遷移與新遊戲共用；冪等）。 */
export function ensureEventState(league: League): void {
  if (!Array.isArray(league.decisionEvents)) league.decisionEvents = [];
  if (!Array.isArray(league.infoEvents)) league.infoEvents = [];
  league.eventSettings = { ...defaultEventSettings(), ...(league.eventSettings ?? {}) };
  if (!league.leagueRecords) league.leagueRecords = defaultLeagueRecordBook();
  if (!Array.isArray(league.coreExtensionLog)) league.coreExtensionLog = [];
  if (!league.minutesDemandWatch) league.minutesDemandWatch = {};
}

/** 該決策事件類型目前是否設定為推進時暫停。 */
export function pauseEnabledFor(league: League, kind: DecisionEventKind): boolean {
  const s = { ...defaultEventSettings(), ...(league.eventSettings ?? {}) };
  switch (kind) {
    case 'aiTradeProposal': return s.pauseOnAiTradeProposal;
    case 'expiringContract': return s.pauseOnExpiringContract;
    case 'tradeDemand': return s.pauseOnTradeDemand;
    case 'minutesDemand': return s.pauseOnMinutesDemand;
    case 'injury': return s.pauseOnInjury;
  }
}

function trimDecisionEvents(league: League): void {
  const all = league.decisionEvents ?? [];
  const pending = all.filter((e) => e.status === 'pending');
  const done = all.filter((e) => e.status !== 'pending')
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, E.maxResolvedDecisionEvents);
  league.decisionEvents = [...pending, ...done]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function trimInfoEvents(league: League): void {
  const all = (league.infoEvents ?? [])
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  league.infoEvents = all.slice(0, E.maxInfoEvents);
}

/** 加入決策事件（同 id 已存在時不重複加入，回傳既有者；冪等）。 */
export function addDecisionEvent(
  league: League,
  event: Omit<DecisionEvent, 'status'> & { status?: DecisionEvent['status'] },
): DecisionEvent {
  ensureEventState(league);
  const existing = league.decisionEvents!.find((e) => e.id === event.id);
  if (existing) return existing;
  const full: DecisionEvent = { status: 'pending', ...event };
  league.decisionEvents!.push(full);
  trimDecisionEvents(league);
  return full;
}

/** 加入資訊事件（同 sourceId 已存在時跳過；冪等）。 */
export function addInfoEvent(league: League, event: InfoEvent): InfoEvent | null {
  ensureEventState(league);
  if (league.infoEvents!.some((e) => e.sourceId === event.sourceId)) return null;
  if (!event.teamIds?.length && event.teamId) event.teamIds = [event.teamId];
  league.infoEvents!.push(event);
  trimInfoEvents(league);
  return event;
}

export function pendingDecisionEvents(league: League): DecisionEvent[] {
  return (league.decisionEvents ?? [])
    .filter((e) => e.status === 'pending')
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** 待處理且設定為暫停的決策事件（推進流程停下來的依據）。 */
export function pausingDecisionEvents(league: League): DecisionEvent[] {
  return pendingDecisionEvents(league).filter((e) => pauseEnabledFor(league, e.kind));
}

/** 標記決策事件已處理（接受／拒絕／確認後由介面或邏輯呼叫）。 */
export function resolveDecisionEvent(
  league: League,
  eventId: string,
  status: 'resolved' | 'dismissed',
  date: string,
): boolean {
  ensureEventState(league);
  const ev = league.decisionEvents!.find((e) => e.id === eventId);
  if (!ev || ev.status !== 'pending') return false;
  ev.status = status;
  ev.resolvedDate = date;
  trimDecisionEvents(league);
  return true;
}

// ------------------------------------------------------------------ 決策事件產生

export interface AiTradeProposalDecisionInput {
  date: string;
  season: number;
  fromTeamId: string;
  toTeamId: string;
  proposal: TradeProposal;
  explanation: string;
  reasonDirection: string;
}

/** AI 向玩家提案入列（payload 保存完整提案，讀檔後原樣回傳、不重抽）。 */
export function queueAiTradeProposalDecision(
  league: League,
  input: AiTradeProposalDecisionInput,
): DecisionEvent {
  const from = findTeam(league, input.fromTeamId);
  const id = `decision:aiTradeProposal:${input.season}:${input.date}:${input.fromTeamId}`
    + `:${input.proposal.fromPlayers.join(',')}>${input.proposal.toPlayers.join(',')}`;
  return addDecisionEvent(league, {
    id,
    kind: 'aiTradeProposal',
    date: input.date,
    season: input.season,
    teamId: input.toTeamId,
    playerId: input.proposal.toPlayers[0] ?? null,
    title: `${from?.nameZh ?? teamNameZh(league, input.fromTeamId)}向你提出交易`,
    detail: sanitizePlayerText(league, input.explanation),
    proposal: structuredClone(input.proposal),
    explanation: input.explanation,
    reasonDirection: input.reasonDirection,
  });
}

export interface InjuryDecisionInput {
  date: string;
  season: number;
  teamId: string;
  playerId: string;
  injuryName: string;
  severity: InjurySeverity;
  expectedReturnOn: string | null;
}

/** 自家球隊傷病通報入列（整合既有 injury 暫停）。 */
export function queueInjuryDecision(league: League, input: InjuryDecisionInput): DecisionEvent {
  const player = findPlayer(league, input.playerId);
  const severityZh = input.severity === 'major' ? '重傷' : input.severity === 'moderate' ? '中傷' : '輕傷';
  return addDecisionEvent(league, {
    id: `decision:injury:${input.season}:${input.date}:${input.playerId}:${input.injuryName}`,
    kind: 'injury',
    date: input.date,
    season: input.season,
    teamId: input.teamId,
    playerId: input.playerId,
    title: `${player ? displayName(player) : '未知球員'} 受傷（${severityZh}）`,
    detail: `${input.injuryName}，預估回歸日：${input.expectedReturnOn ?? '未定'}。`,
    injuryName: input.injuryName,
    severity: input.severity,
    expectedReturnOn: input.expectedReturnOn,
  });
}

/**
 * 決策事件刷新（冪等；修正回合起 tradeFlow 每日呼叫，事件發生當天入列）：
 * - 合約即將到期：玩家隊 Overall ≥ 門檻、合約剩 1 年者，每季每人一筆，
 *   附球員要求（extensionDemand）與市場行情（expectedSalary）。
 * - 要求交易：玩家隊未解決的 tradeDemands 入列。
 * - 要求更多上場時間：玩家隊主力目標分鐘與實際輪替分鐘差距達門檻，
 *   連續檢查點累計達次數才入列（差距消失即重置計數）。
 * 回傳本次新建的事件。
 */
export function refreshDecisionEvents(league: League, date: string): DecisionEvent[] {
  ensureEventState(league);
  const created: DecisionEvent[] = [];
  const userTeam = findTeam(league, league.userTeamId);
  if (!userTeam) return created;
  const season = league.currentSeason;
  const roster = teamPlayers(league, userTeam.id);

  for (const player of roster) {
    if (player.overall < E.expiringDecisionMinOverall) continue;
    const contract = findContract(league, player.id);
    if (!contract || contract.yearsRemaining !== 1) continue;
    // 每日刷新效能：本季已產生過者直接跳過，不重算要價。
    if (league.decisionEvents!.some(
      (e) => e.id === `decision:expiringContract:${season}:${player.id}`,
    )) continue;
    const demand = extensionDemand(league, player);
    const marketAvg = Math.round(expectedSalary(player, season + 1));
    const before = league.decisionEvents!.length;
    const ev = addDecisionEvent(league, {
      id: `decision:expiringContract:${season}:${player.id}`,
      kind: 'expiringContract',
      date,
      season,
      teamId: userTeam.id,
      playerId: player.id,
      title: `${displayName(player)} 合約即將到期`,
      detail: `球員要求約 $${(demand.askingAvg / 1e6).toFixed(1)}M／年 × ${demand.askingYears} 年；`
        + `市場行情約 $${(marketAvg / 1e6).toFixed(1)}M／年。`,
      askingAvg: Math.round(demand.askingAvg),
      askingYears: demand.askingYears,
      marketAvg,
    });
    if (league.decisionEvents!.length > before) created.push(ev);
  }

  for (const demand of league.tradeDemands ?? []) {
    if (demand.resolved || demand.teamId !== userTeam.id) continue;
    const player = findPlayer(league, demand.playerId);
    const before = league.decisionEvents!.length;
    const ev = addDecisionEvent(league, {
      id: `decision:tradeDemand:${demand.id}`,
      kind: 'tradeDemand',
      date: demand.date,
      season: demand.season,
      teamId: demand.teamId,
      playerId: demand.playerId,
      title: `${player ? displayName(player) : '未知球員'} 要求交易`,
      detail: sanitizePlayerText(league, demand.reason),
    });
    if (league.decisionEvents!.length > before) created.push(ev);
  }

  // 要求更多上場時間：實際輪替分鐘取手動輪替（有效時）或預設輪替推估。
  const manual = userTeam.rotation;
  const actualMinutes: Record<string, number> =
    manual && manual.starters?.length === 5 && Object.keys(manual.targetMinutes ?? {}).length
      ? manual.targetMinutes
      : defaultRotation(roster).targetMinutes;
  const watch = league.minutesDemandWatch!;
  // 階段 10：舊存檔的 pending minutesDemand 事件可能缺 actualMinutes
  // （介面顯示「約 ? 分鐘」），刷新時以目前輪替回填數字與 detail。
  for (const ev of league.decisionEvents!) {
    if (ev.kind !== 'minutesDemand' || ev.status !== 'pending' || !ev.playerId) continue;
    if (typeof ev.actualMinutes === 'number' && Number.isFinite(ev.actualMinutes)
      && typeof ev.targetMinutes === 'number' && Number.isFinite(ev.targetMinutes)) continue;
    const player = roster.find((p) => p.id === ev.playerId);
    if (!player) continue;
    const rawActual = actualMinutes[player.id];
    const actual = typeof rawActual === 'number' && Number.isFinite(rawActual)
      ? Math.round(rawActual) : 0;
    ev.targetMinutes = Math.round(targetMinutesOf(player));
    ev.actualMinutes = actual;
    ev.detail = `預期約 ${ev.targetMinutes} 分鐘，實際輪替約 ${actual} 分鐘`
      + (actual === 0 ? '（未排進輪替）' : '') + '。';
  }
  for (const player of roster) {
    if (player.overall < E.minutesDemandMinOverall) continue;
    const target = Math.round(targetMinutesOf(player));
    const rawActual = actualMinutes[player.id];
    const actual = typeof rawActual === 'number' && Number.isFinite(rawActual)
      ? rawActual : 0;
    const gap = target - actual;
    const prev = watch[player.id];
    if (gap < E.minutesDemandGap) {
      if (prev) delete watch[player.id];
      continue;
    }
    // 修正回合：每日刷新下，連續檢查以至少間隔 minutesDemandCheckIntervalDays
    // 天計一次，維持原每月檢查點的時間尺度（同日／短期內不重複計數）。
    if (prev && prev.season === season) {
      const gapDays = Math.round(
        (Date.parse(date) - Date.parse(prev.lastCheckDate)) / 86400000,
      );
      if (gapDays < E.minutesDemandCheckIntervalDays) continue;
    }
    const count = prev && prev.season === season ? prev.count + 1 : 1;
    watch[player.id] = { season, count, lastCheckDate: date };
    if (count < E.minutesDemandConsecutiveChecks) continue;
    const before = league.decisionEvents!.length;
    const ev = addDecisionEvent(league, {
      id: `decision:minutesDemand:${season}:${player.id}`,
      kind: 'minutesDemand',
      date,
      season,
      teamId: userTeam.id,
      playerId: player.id,
      title: `${displayName(player)} 要求更多上場時間`,
      detail: `預期約 ${target} 分鐘，實際輪替約 ${Math.round(actual)} 分鐘`
        + (Math.round(actual) === 0 ? '（未排進輪替）' : '')
        + `，差距已持續 ${count} 個檢查點。`,
      targetMinutes: target,
      actualMinutes: Math.round(actual),
    });
    if (league.decisionEvents!.length > before) created.push(ev);
  }
  return created;
}

// ------------------------------------------------------------------ 資訊事件同步

function isImportantMove(
  playerById: Map<string, { overall: number }>,
  contractByPlayer: Map<string, Parameters<typeof contractCurrentSalary>[0]>,
  playerIds: string[],
): boolean {
  return playerIds.some((id) => {
    const p = playerById.get(id);
    if (!p) return false;
    if (p.overall >= E.importantOverall) return true;
    const c = contractByPlayer.get(id);
    return !!c && contractCurrentSalary(c) >= E.importantSalaryUsd;
  });
}

/**
 * 從既有紀錄同步資訊事件（冪等、sourceId 去重）：
 * - 他隊重要交易／簽約／續約（transactions；涉入玩家隊者不列，決策事件已涵蓋）。
 * - 獎項／冠軍／里程碑／紀錄／退休（history；personnel 的 signing／milestone
 *   與交易 history 與 transactions 重複，跳過；教練開除 history 歸 coachChange）。
 * - 重大傷病（injuryNotices 的重傷；自家球隊傷病走決策事件）。
 * - 要求交易（tradeDemands，他隊）。
 * - 紀錄打破（settleLeagueRecords 另行結算）。
 * 回傳本次新建筆數。
 */
export function syncInfoEventsFromLeague(league: League): number {
  ensureEventState(league);
  // 最後小修：舊存檔已寫死的事件／歷史文字可能含獎項代碼、球員 id、球隊代碼，
  // 同步前就地清洗成中文顯示名（冪等；新產生的文字在來源端已是中文）。
  for (const ev of league.infoEvents ?? []) {
    ev.title = sanitizePlayerText(league, ev.title);
    ev.detail = sanitizePlayerText(league, ev.detail);
  }
  for (const ev of league.decisionEvents ?? []) {
    ev.title = sanitizePlayerText(league, ev.title);
    ev.detail = sanitizePlayerText(league, ev.detail);
  }
  for (const h of league.history ?? []) {
    h.title = sanitizePlayerText(league, h.title);
    h.detail = sanitizePlayerText(league, h.detail);
  }
  for (const txn of league.transactions ?? []) {
    txn.description = sanitizePlayerText(league, txn.description);
    if (txn.aiEvaluation) txn.aiEvaluation = sanitizePlayerText(league, txn.aiEvaluation);
  }
  let created = 0;
  // 修正回合每日同步效能：sourceId 集合與球員／合約索引只建一次，
  // 避免每日掃描時逐筆線性查找（addInfoEvent 仍做最終去重）。
  const knownSources = new Set((league.infoEvents ?? []).map((e) => e.sourceId));
  const playerById = new Map(league.players.map((pl) => [pl.id, pl]));
  const contractByPlayer = new Map(
    (league.contracts ?? []).map((c) => [c.playerId, c]),
  );
  const push = (ev: InfoEvent) => {
    if (knownSources.has(ev.sourceId)) return;
    if (addInfoEvent(league, ev)) { created += 1; knownSources.add(ev.sourceId); }
  };
  // 資訊事件已達保留上限時，比最舊保留事件還舊的來源即使加入也會被
  // 截斷移除，直接跳過，避免每日同步把全部歷史紀錄重複加入再截掉。
  const retained = league.infoEvents ?? [];
  const cutoffDate = retained.length >= E.maxInfoEvents
    ? retained.reduce((min, e) => (e.date < min ? e.date : min), retained[0]!.date)
    : null;
  const beforeCutoff = (date: string) => cutoffDate != null && date < cutoffDate;

  for (const txn of league.transactions ?? []) {
    if (beforeCutoff(txn.date)) continue;
    if (txn.type !== 'trade' && txn.type !== 'signing' && txn.type !== 'extension') continue;
    if (txn.teamIds.includes(league.userTeamId)) continue;
    if (knownSources.has(txn.id)) continue;
    if (!isImportantMove(playerById, contractByPlayer, txn.playerIds)) continue;
    push({
      id: `info:${txn.id}`,
      kind: txn.type,
      date: txn.date,
      season: txn.season,
      teamId: txn.teamIds[0] ?? null,
      teamIds: [...txn.teamIds],
      playerId: txn.playerIds[0] ?? null,
      title: txn.description,
      detail: txn.aiEvaluation ?? '',
      sourceId: txn.id,
    });
  }

  for (const h of league.history ?? []) {
    if (beforeCutoff(h.date)) continue;
    if (h.title.includes('開除總教練') || h.title.includes('聘任總教練')) {
      push({
        id: `info:${h.id}`, kind: 'coachChange', date: h.date, season: h.season,
        teamId: h.teamId, playerId: h.playerId, title: h.title, detail: h.detail, sourceId: h.id,
      });
      continue;
    }
    if (h.kind === 'championship' || h.kind === 'award' || h.kind === 'record'
      || h.kind === 'milestone' || h.kind === 'retirement') {
      // personnelUtil 的簽約／續約 history（kind signing／milestone 且 id 含 personnel）
      // 與 transactions 重複，跳過；真正的里程碑紀錄保留。
      if (h.id.includes('-personnel-')) continue;
      push({
        id: `info:${h.id}`,
        kind: h.kind === 'championship' ? 'championship'
          : h.kind === 'award' ? 'award'
            : h.kind === 'record' ? 'record'
              : h.kind === 'retirement' ? 'retirement' : 'milestone',
        date: h.date, season: h.season, teamId: h.teamId, playerId: h.playerId,
        title: h.title, detail: h.detail, sourceId: h.id,
      });
    }
  }

  for (const notice of league.injuryNotices ?? []) {
    if (beforeCutoff(notice.date)) continue;
    if (E.majorInjuryOnly && notice.severity !== 'major') continue;
    if (notice.teamId === league.userTeamId) continue;
    const player = findPlayer(league, notice.playerId);
    push({
      id: `info:${notice.id}`,
      kind: 'injury',
      date: notice.date,
      season: league.currentSeason,
      teamId: notice.teamId,
      playerId: notice.playerId,
      title: `${player ? displayName(player) : '未知球員'} 重傷（${notice.injuryName}）`,
      detail: `預估回歸日：${notice.expectedReturnOn ?? '未定'}。`,
      sourceId: notice.id,
    });
  }

  for (const demand of league.tradeDemands ?? []) {
    if (beforeCutoff(demand.date)) continue;
    if (demand.teamId === league.userTeamId) continue;
    const player = findPlayer(league, demand.playerId);
    push({
      id: `info:demand:${demand.id}`,
      kind: 'tradeDemand',
      date: demand.date,
      season: demand.season,
      teamId: demand.teamId,
      playerId: demand.playerId,
      title: `${player ? displayName(player) : '未知球員'} 要求交易`,
      detail: sanitizePlayerText(league, demand.reason),
      sourceId: `demand:${demand.id}`,
    });
  }

  created += settleLeagueRecords(league);
  trimInfoEvents(league);
  return created;
}

/**
 * 聯盟單季紀錄結算：逐季（seasonHistory）比較場均得分／籃板／助攻
 * （例行賽出賽 ≥40 場者）與球隊勝場的歷史最佳；首季只建立基準，
 * 之後打破紀錄才發資訊事件。冪等（settledThroughSeason 擋重複結算）。
 * 回傳新建紀錄事件筆數。
 */
export function settleLeagueRecords(league: League): number {
  ensureEventState(league);
  const book = league.leagueRecords!;
  const seasons = (league.seasonHistory ?? []).slice().sort((a, b) => a.season - b.season);
  let created = 0;
  const labels = { ppg: '單季場均得分', rpg: '單季場均籃板', apg: '單季場均助攻', teamWins: '單季球隊勝場' } as const;
  for (const sh of seasons) {
    if (book.settledThroughSeason != null && sh.season <= book.settledThroughSeason) continue;
    const isFirst = book.settledThroughSeason == null;
    const leaders: Record<keyof typeof labels, { value: number; teamId: string | null; playerId: string | null }> = {
      ppg: { value: 0, teamId: null, playerId: null },
      rpg: { value: 0, teamId: null, playerId: null },
      apg: { value: 0, teamId: null, playerId: null },
      teamWins: { value: 0, teamId: null, playerId: null },
    };
    for (const ps of sh.playerSeasons) {
      const line = ps.regular;
      if (!line || line.gp < 40) continue;
      const ppg = line.points / line.gp;
      const rpg = line.rebounds / line.gp;
      const apg = line.assists / line.gp;
      if (ppg > leaders.ppg.value) leaders.ppg = { value: ppg, teamId: ps.teamId, playerId: ps.playerId };
      if (rpg > leaders.rpg.value) leaders.rpg = { value: rpg, teamId: ps.teamId, playerId: ps.playerId };
      if (apg > leaders.apg.value) leaders.apg = { value: apg, teamId: ps.teamId, playerId: ps.playerId };
    }
    for (const rec of sh.teamRecords) {
      if (rec.wins > leaders.teamWins.value) {
        leaders.teamWins = { value: rec.wins, teamId: rec.teamId, playerId: null };
      }
    }
    for (const key of Object.keys(labels) as Array<keyof typeof labels>) {
      const leader = leaders[key];
      if (leader.value <= 0) continue;
      const prev = book[key];
      if (!prev || leader.value > prev.value) {
        if (prev && !isFirst) {
          const player = leader.playerId ? findPlayer(league, leader.playerId) : null;
          const team = leader.teamId ? findTeam(league, leader.teamId) : null;
          const who = player ? displayName(player) : (team?.name ?? leader.teamId ?? '');
          const fmt = key === 'teamWins' ? `${leader.value} 勝` : leader.value.toFixed(1);
          const prevFmt = key === 'teamWins' ? `${prev.value} 勝` : prev.value.toFixed(1);
          if (addInfoEvent(league, {
            id: `info:record:${key}:${sh.season}`,
            kind: 'record',
            date: `${sh.season + 1}-06-30`,
            season: sh.season,
            teamId: leader.teamId,
            playerId: leader.playerId,
            title: `${who} 打破${labels[key]}紀錄（${fmt}）`,
            detail: `原紀錄 ${prevFmt}（${prev.season} 季）。`,
            sourceId: `record:${key}:${sh.season}`,
          })) created += 1;
        }
        book[key] = { season: sh.season, teamId: leader.teamId, playerId: leader.playerId, value: leader.value };
      }
    }
    book.settledThroughSeason = sh.season;
  }
  return created;
}

// ------------------------------------------------------------------ 篩選與儀表板

export interface InfoEventFilter {
  kinds?: InfoEventKind[];
  teamId?: string;
  limit?: number;
}

/** 資訊事件篩選：依類型／球隊，時間倒序（同日以 id 倒序穩定排序）。 */
export function listInfoEvents(league: League, filter: InfoEventFilter = {}): InfoEvent[] {
  let list = (league.infoEvents ?? []).slice();
  if (filter.kinds?.length) list = list.filter((e) => filter.kinds!.includes(e.kind));
  if (filter.teamId) {
    // 修正回合：交易對方隊也要查得到（teamIds 含雙方；舊存檔只有 teamId）。
    list = list.filter(
      (e) => e.teamId === filter.teamId || (e.teamIds ?? []).includes(filter.teamId!),
    );
  }
  list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1));
  return filter.limit != null ? list.slice(0, filter.limit) : list;
}

export interface DashboardSummary {
  date: string;
  season: number;
  userTeamId: string;
  wins: number;
  losses: number;
  /** 分區排名（1 起；同勝場以負場少者優先）。 */
  conferenceRank: number;
  conference: 'East' | 'West';
  payrollUsd: number;
  salaryCapUsd: number;
  taxLineUsd: number;
  overTaxLine: boolean;
  capSpaceUsd: number;
  /** 玩家隊平均士氣（0–100）。 */
  moraleAvg: number;
  /** 玩家隊化學反應分數。 */
  chemistryScore: number;
  phase: string;
  phaseReason: string;
  pendingDecisionCount: number;
  pendingDecisions: DecisionEvent[];
  recentInfoEvents: InfoEvent[];
}

/** 首頁儀表板摘要：最近重要事件、待處理決策、玩家球隊戰績／排名／薪資／士氣／化學。 */
export function dashboardSummary(league: League): DashboardSummary {
  ensureEventState(league);
  const userTeam = findTeam(league, league.userTeamId)!;
  const conf = league.teams
    .filter((t) => t.conference === userTeam.conference)
    .slice()
    .sort((a, b) => b.wins - a.wins || a.losses - b.losses || (a.id < b.id ? -1 : 1));
  const payroll = teamPayroll(userTeam, teamPlayers(league, userTeam.id), league.currentSeason).payroll;
  const cap = salaryCapForSeason(league.currentSeason);
  const taxLine = taxLineForSeason(league.currentSeason);
  const roster = teamPlayers(league, userTeam.id);
  const moraleAvg = roster.length
    ? roster.reduce((s, p) => s + moraleOf(league, p.id).morale, 0) / roster.length
    : 0;
  const pending = pendingDecisionEvents(league);
  return {
    date: league.season.currentDate,
    season: league.currentSeason,
    userTeamId: userTeam.id,
    wins: userTeam.wins,
    losses: userTeam.losses,
    conferenceRank: conf.findIndex((t) => t.id === userTeam.id) + 1,
    conference: userTeam.conference,
    payrollUsd: payroll,
    salaryCapUsd: cap,
    taxLineUsd: taxLine,
    overTaxLine: payroll > taxLine,
    capSpaceUsd: cap - payroll,
    moraleAvg: Math.round(moraleAvg * 10) / 10,
    chemistryScore: chemistryOf(league, userTeam.id).score,
    phase: userTeam.phase,
    phaseReason: userTeam.phaseReason ?? '',
    pendingDecisionCount: pending.length,
    pendingDecisions: pending,
    recentInfoEvents: listInfoEvents(league, { limit: E.dashboardRecentCount }),
  };
}

/**
 * 舊存檔遷移（階段 9，比照 normalizeLeaguePhase8 模式；冪等）：
 * - 事件欄位／設定／紀錄簿缺失時補預設值，事件量截斷至上限。
 * - 個性缺失或不合法時以 (league.seed, teamId) 確定性補齊（重跑結果相同）。
 * - 定位原因缺失時同步一次定位（遲滯以存檔既有 phase 為前一定位）；
 *   已有原因字串者不重算，確保新存檔 round-trip 穩定。
 */
export function normalizeLeaguePhase9(league: League): void {
  ensureEventState(league);
  let needsPhaseSync = false;
  for (const team of league.teams) {
    if (!isAiPersonality(team.aiPersonality)) {
      team.aiPersonality = personalityForTeam(league.seed ?? 0, team.id);
    }
    if (team.phase !== 'contender' && team.phase !== 'competitive' && team.phase !== 'rebuilding') {
      team.phase = 'competitive';
      needsPhaseSync = true;
    }
    if (!team.phaseReason || team.phaseScore == null || team.phaseSinceSeason == null) {
      needsPhaseSync = true;
    }
  }
  // 修正回合：舊存檔資訊事件補 teamIds（篩選交易對方隊用）。
  for (const ev of league.infoEvents ?? []) {
    if (!ev.teamIds?.length && ev.teamId) ev.teamIds = [ev.teamId];
  }
  // 遷移首次評估不受切換窗口／最短維持限制（同開局 force）。
  if (needsPhaseSync) syncTeamPhases(league, { force: true });
  trimDecisionEvents(league);
  trimInfoEvents(league);
}
