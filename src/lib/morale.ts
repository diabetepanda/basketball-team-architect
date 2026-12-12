/**
 * 士氣與球隊化學反應（階段 8）
 * ============================================================
 * - 士氣（每位球員，League.playerMorale）：受上場時間、角色、球隊戰績、
 *   合約公平性、明星隊友關係影響。每月更新一次（updateMoraleMonthly）。
 * - 教練不合（PlayerMoraleState.coachConflict）：角色或上場時間長期不符
 *   預期、或戰術風格衝突時累積；不合 ≥demandThreshold（90）連續 demandMonths（4）個月、主力級且士氣低落 → 公開要求
 *   交易（League.tradeDemands＋history 紀錄）；球隊戰績差（勝率 <35%）
 *   且 ≥3 人不滿 → 休賽期開除總教練（fireCoachIfNeeded，AI 與玩家隊皆然，
 *   皆寫入 history／異動紀錄）。
 * - 化學反應（每隊，League.teamChemistry）：受陣容穩定度（一起打球的時間）、
 *   角色是否清楚、球星之間關係影響；大幅換血後下降、每月慢慢回升。
 * - 比賽影響：球隊平均士氣＋化學反應合計，每偏離中性點
 *   （BALANCE.morale.moraleNeutral／chemistry.chemistryNeutral）一分
 *   ±0.02pp，合計夾在 ±BALANCE.chemistry.simEffectCap（0.7pp）——小幅加減，
 *   絕不能比能力值更重要（見 simEffectForTeam）。
 * - 續約意願：士氣低者續約要價提高（見 moraleRenewalMultiplier，
 *   negotiation.ts 接入）。
 * - 全部狀態進存檔（League.playerMorale／teamChemistry／tradeDemands），
 *   亂數只用傳入的 Rng。
 */
import { BALANCE } from '../config.ts';
import type {
  HistoryRecord,
  League,
  Player,
  PlayerMoraleState,
  Team,
  TeamChemistryState,
  TradeDemand,
} from '../types.ts';
import { expectedSalary } from './freeAgency.ts';
import { findPlayer, findTeam, lastSeasonWinPct, teamPlayers } from './personnelUtil.ts';
import { defaultRotation } from './rotation.ts';
import { fireStaff, staffByRole } from './staff.ts';
import type { Rng } from './rng.ts';
import type { RotationPlan } from './sim.ts';

const M = BALANCE.morale;
const C = BALANCE.chemistry;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 預設士氣狀態（新球員／舊存檔補齊用）。 */
export function defaultPlayerMorale(playerId: string): PlayerMoraleState {
  return { playerId, morale: M.initial, coachConflict: 0, conflictMonths: 0, tradeRequested: false, reasons: [] };
}

/** 預設化學反應狀態（新球隊／舊存檔補齊用）。 */
export function defaultTeamChemistry(teamId: string): TeamChemistryState {
  return { teamId, score: C.initial, continuity: 1, turnoverPenalty: 0, reasons: [] };
}

/** 取得（不存在時建立）球員士氣狀態。 */
export function moraleOf(league: League, playerId: string): PlayerMoraleState {
  if (!league.playerMorale) league.playerMorale = {};
  let st = league.playerMorale[playerId];
  if (!st) {
    st = defaultPlayerMorale(playerId);
    league.playerMorale[playerId] = st;
  }
  return st;
}

/** 取得（不存在時建立）球隊化學反應狀態。 */
export function chemistryOf(league: League, teamId: string): TeamChemistryState {
  if (!league.teamChemistry) league.teamChemistry = {};
  let st = league.teamChemistry[teamId];
  if (!st) {
    st = defaultTeamChemistry(teamId);
    league.teamChemistry[teamId] = st;
  }
  return st;
}

/** 球員預期角色（依 Overall 分層，供角色不符判定用）。 */
export function expectedRoleOf(player: Player): 'starter' | 'rotation' | 'bench' {
  if (player.overall >= 78) return 'starter';
  if (player.overall >= 70) return 'rotation';
  return 'bench';
}

/** 球員實際角色（依輪替目標分鐘）。 */
export function actualRoleOf(player: Player, team: Team | undefined): 'starter' | 'rotation' | 'bench' {
  if (!team) return 'bench';
  if (team.rotation.starters.includes(player.id)) return 'starter';
  const mins = team.rotation.targetMinutes[player.id] ?? 0;
  return mins >= 15 ? 'rotation' : 'bench';
}

export interface MoraleUpdateResult {
  playerId: string;
  morale: number;
  coachConflict: number;
  tradeRequested: boolean;
  reasons: string[];
}

/**
 * 每月士氣更新（全聯盟或指定球隊）：
 * - 上場時間：實際目標分鐘與球員 targetMinutes 每差 5 分鐘 ∓2（每月上限 −4，只對 Overall ≥70）；
 * - 角色：預期先發卻坐板凳 −3（反之 ＋2）；
 * - 戰績：勝率每偏離 50% 十個百分點 ±2；
 * - 合約：年薪低於期望薪資 ×0.6 時每低 20% −2（每月上限 −4）；高於 ×1.3 時 ＋2；
 * - 明星隊友：隊上有 90+ 球星且戰績 ≥50% 時角色球員 ＋3；
 * - 教練不合：有「時間／角色不符」因素時每月 ＋5、無時每月 −5；
 *   不合 ≥90 連續 4 個月、Overall ≥80 且士氣 <45 → 要求交易（寫入 tradeDemands＋history；修正回合門檻）。
 * 士氣夾 [0, 100]；不合夾 [0, 100]。
 */
export function updateMoraleMonthly(
  league: League,
  opts: { teamId?: string } = {},
): MoraleUpdateResult[] {
  const out: MoraleUpdateResult[] = [];
  const teams = opts.teamId ? [findTeam(league, opts.teamId)].filter((t): t is Team => !!t) : league.teams;
  for (const team of teams) {
    const players = teamPlayers(league, team.id);
    // 戰績取最近一季（見 personnelUtil.lastSeasonWinPct）：月更新在例行賽
    // 期間跑時 wins 是當季即時戰績；休賽期季末更新跑在換季後、wins 已歸零，
    // 改讀上季紀錄才有戰績效果。
    const winPct = lastSeasonWinPct(league, team.id);
    const hasStar = players.some((p) => p.overall >= 90);
    for (const player of players) {
      const st = moraleOf(league, player.id);
      const reasons: string[] = [];
      let delta = 0;
      // 上場時間與角色：以「實際輪替」計。Team.rotation 可能是空的
      // （auto 輪替：buildLeagueFromRoster 初始 targetMinutes 為空、
      // 先發為空，實際輪替由 defaultRotation 現算——見 season.ts
      // resolveRotation）。直接讀 team.rotation.targetMinutes 會把全隊
      // 實際分鐘算成 0，全聯盟士氣一季崩到 0（2026-12-11 校準探針發現）。
      const rot = team.rotation;
      const hasTargets = rot.targetMinutes && Object.keys(rot.targetMinutes).length > 0;
      // 手動輪替（auto 為 false 且有目標分鐘）直接採用——不要求先發滿 5 人，
      // 否則小規模測試聯盟（3 人隊）永遠落到 defaultRotation、測試設定的
      // 目標分鐘被忽略。比賽模擬的 resolveRotation 另有「先發滿 5 人」要求
      // （打比賽需要完整輪替），此處不適用。
      const plan: RotationPlan = (!rot.auto && hasTargets)
        ? { starters: rot.starters, benchOrder: rot.benchOrder, targetMinutes: rot.targetMinutes }
        : defaultRotation(players);
      const rawActualMin = plan.targetMinutes[player.id];
      const actualMin = typeof rawActualMin === 'number' && Number.isFinite(rawActualMin)
        ? Math.round(rawActualMin) : 0;
      const rawTargetMin = player.targetMinutes;
      const targetMin = typeof rawTargetMin === 'number' && Number.isFinite(rawTargetMin)
        ? Math.round(rawTargetMin) : actualMin;
      const minGap = targetMin - actualMin;
      if (minGap >= 5 && player.overall >= M.minutesPenaltyMinOverall) {
        // 每月上限 −minutesMaxPenalty：深板凳球員的目標分鐘（依能力分層
        // 訂，如 70+ 者 18 分鐘）天然高於實際（第 11 人之後約 0 分鐘），
        // 不封頂會讓半個聯盟每月固定 −6～−8、士氣長期崩跌（2026-12-11 校準）。
        const d = -Math.min(M.minutesMaxPenalty, Math.floor(minGap / 5) * M.minutesPerGap);
        delta += d;
        reasons.push(`上場時間不足（目標 ${targetMin} 分鐘，實際 ${actualMin} 分鐘）`);
      } else if (minGap <= -5) {
        delta += Math.floor(-minGap / 5) * 1;
        reasons.push('上場時間超出預期');
      }
      // 角色
      const expected = expectedRoleOf(player);
      const actual = plan.starters.includes(player.id)
        ? 'starter'
        : (plan.targetMinutes[player.id] ?? 0) >= 15 ? 'rotation' : 'bench';
      if (expected === 'starter' && actual !== 'starter') {
        delta -= M.roleMismatch;
        reasons.push('預期先發卻不在先發陣容');
      } else if (expected === 'bench' && actual === 'starter') {
        delta += 2;
        reasons.push('超出預期的先發角色');
      }
      // 戰績
      const recordDelta = Math.round(((winPct - 0.5) / 0.1)) * M.recordPer10Pct;
      delta += recordDelta;
      if (winPct < 0.4) reasons.push(`球隊戰績不佳（勝率 ${Math.round(winPct * 100)}%）`);
      else if (winPct >= 0.6) reasons.push(`球隊戰績出色（勝率 ${Math.round(winPct * 100)}%）`);
      // 合約公平性
      // 2026-12-11 校準：期望薪資是無約束公允價（新秀級距／底薪球員的
      // 實際薪資天然低於它：全聯盟 40% 球員低於期望 ×0.8），故門檻
      // 從 0.8 放寬到 0.7、每 20% 罰分從 4 降到 2、每月上限 −4；
      // 另高於期望 ×1.3 者每月 ＋2（薪資優渥的正面感受），使全聯盟
      // 士氣漂移大致平衡、不至於一季崩到 0。
      const expectedPay = expectedSalary(player, league.currentSeason);
      const salary = currentSalaryOf(league, player);
      if (salary > 0 && salary < expectedPay * M.contractUnfairThreshold) {
        const shortPct = (expectedPay - salary) / expectedPay;
        const d = -Math.min(M.contractUnfairMaxPerMonth, Math.floor(shortPct / 0.2) * M.contractUnfairPer20Pct);
        delta += d;
        reasons.push(`薪資低於身價（年薪 $${Math.round(salary / 1e6)}M，期望約 $${Math.round(expectedPay / 1e6)}M）`);
      } else if (salary > 0 && salary > expectedPay * M.contractOverpayThreshold) {
        delta += M.contractOverpayBonus;
        reasons.push('薪資優於身價');
      }
      // 明星隊友
      if (hasStar && player.overall < 85 && winPct >= 0.5) {
        delta += M.starTeammateBonus;
        reasons.push('與明星隊友並肩作戰');
      }
      st.morale = clamp(st.morale + delta, 0, 100);
      // 均值回歸（2026-12-11 校準）：士氣是隨機遊走、負向因子（角色不符、
      // 合約、戰績）多於正向，長期會全聯盟漂向 0（第 3 季均 32.7）。每月
      // 向 reversionTarget 回拉 reversionRate，留住分布、不抹掉差異。
      st.morale = clamp(Math.round(st.morale + (M.reversionTarget - st.morale) * M.reversionRate), 0, 100);
      // 教練不合
      // 深板凳（<minutesPenaltyMinOverall）不累積不合：其目標分鐘天然高於
      // 實際，屬結構性落差而非教練不合（修正回合修漂移之一）。
      const mismatch = player.overall >= M.minutesPenaltyMinOverall
        && (minGap >= 10 || (expected === 'starter' && actual !== 'starter'));
      if (mismatch) {
        st.coachConflict = clamp(st.coachConflict + M.conflictMonthlyGain, 0, 100);
        reasons.push('與教練在角色／上場時間上有分歧');
      } else {
        st.coachConflict = clamp(st.coachConflict - M.conflictMonthlyDecay, 0, 100);
      }
      if (st.coachConflict >= M.demandThreshold) {
        st.conflictMonths += 1;
      } else {
        st.conflictMonths = 0;
      }
      // 撤回要求交易（修正回合）：狀況改善——無角色／時間不符、不合已
      // 降至 withdrawConflictMax 以下、士氣回升至 withdrawMinMorale 以上
      // ——自動撤回，寫 history「撤回要求交易」。
      if (st.tradeRequested && !mismatch && st.coachConflict <= M.withdrawConflictMax
        && st.morale >= M.withdrawMinMorale) {
        withdrawTradeDemand(league, player, team);
        reasons.push('狀況改善，撤回要求交易');
      }
      let demanded = false;
      // 要求交易門檻：不合 ≥demandThreshold 連續 demandMonths 個月，且為主力級球員（Overall
      // ≥demandMinOverall）、且士氣已低落（<demandMaxMorale）。無後兩項
      // 門檻時，深板凳球員也會公開要求交易，第 2 季即爆出 100 人（2026-12-11 校準）。
      if (!st.tradeRequested && st.coachConflict >= M.demandThreshold && st.conflictMonths >= M.demandMonths
        && player.overall >= M.demandMinOverall && st.morale < M.demandMaxMorale) {
        st.tradeRequested = true;
        demanded = true;
        recordTradeDemand(league, player, team, '與教練長期不合、角色與上場時間未獲滿足');
      }
      st.reasons = reasons.length > 0 ? reasons : ['狀況穩定'];
      out.push({ playerId: player.id, morale: st.morale, coachConflict: st.coachConflict, tradeRequested: demanded || st.tradeRequested, reasons: st.reasons });
    }
  }
  return out;
}

/** 球員當季年薪（無合約時為 0）。 */
export function currentSalaryOf(league: League, player: Player): number {
  const c = (league.contracts ?? []).find((x) => x.playerId === player.id);
  if (!c) return 0;
  return c.salaryByYear?.[0] ?? c.annualSalaries?.[0] ?? 0;
}

/** 記錄要求交易（寫入 tradeDemands＋history，供 UI 通知用）。 */
export function recordTradeDemand(league: League, player: Player, team: Team, reason: string): TradeDemand {
  if (!league.tradeDemands) league.tradeDemands = [];
  const demand: TradeDemand = {
    id: `demand-${player.id}-${league.season.currentDate}`,
    playerId: player.id,
    teamId: team.id,
    date: league.season.currentDate,
    season: league.currentSeason,
    reason,
    resolved: false,
  };
  league.tradeDemands.push(demand);
  const rec: HistoryRecord = {
    id: `hist-demand-${player.id}-${league.season.currentDate}`,
    season: league.currentSeason,
    date: league.season.currentDate,
    kind: 'trade',
    title: `${player.nameZh ?? player.name} 公開要求交易`,
    detail: `${player.nameZh ?? player.name}（${team.nameZh}）因${reason}公開要求交易。`,
    teamId: team.id,
    playerId: player.id,
  };
  league.history.push(rec);
  return demand;
}

/**
 * 化學反應更新（每月一次，全聯盟）：
 * 目標值＝targetBase ＋ 穩定度加成（留隊比例每 10% ＋stabilityPer10Pct）
 * ＋ 角色清楚度（＋5，
 * 先發五人角色皆明確時）＋ 球星關係（兩名 85+ 且士氣皆 ≥60 時 ＋5；
 * 任一球星要求交易時 −10）− 換血殘留懲罰；每月向目標值移動 1/3，
 * 換血懲罰每月回升 2 點。化學反應夾 [0, 100]。
 */
export function updateChemistryMonthly(league: League): Array<{ teamId: string; score: number; reasons: string[] }> {
  const out: Array<{ teamId: string; score: number; reasons: string[] }> = [];
  for (const team of league.teams) {
    const st = chemistryOf(league, team.id);
    const players = teamPlayers(league, team.id);
    const reasons: string[] = [];
    let target = C.targetBase;
    target += Math.round(st.continuity * 10) * C.stabilityPer10Pct;
    if (st.continuity >= 0.8) reasons.push(`陣容穩定（留隊比例 ${Math.round(st.continuity * 100)}%）`);
    else if (st.continuity < 0.6) reasons.push(`陣容變動大（留隊比例僅 ${Math.round(st.continuity * 100)}%）`);
    const starters = team.rotation.starters.map((id) => findPlayer(league, id)).filter((p): p is Player => !!p);
    const rolesDefined = starters.length === 5 && starters.every((p) => (team.tactics.roles[p.id] ?? 'role') !== 'role');
    if (rolesDefined) {
      target += C.roleClarityBonus;
      reasons.push('先發五人角色分工明確');
    }
    const stars = players.filter((p) => p.overall >= 85);
    const starDemanded = stars.some((p) => moraleOf(league, p.id).tradeRequested);
    if (stars.length >= 2 && stars.every((p) => moraleOf(league, p.id).morale >= 60)) {
      target += C.starRelationBonus;
      reasons.push('球星之間關係良好');
    }
    if (starDemanded) {
      target -= C.starRelationPenalty;
      reasons.push('有球星要求交易，球隊氣氛受影響');
    }
    target -= st.turnoverPenalty;
    if (st.turnoverPenalty > 0) {
      reasons.push(`大幅換血後磨合中（殘留影響 −${st.turnoverPenalty}）`);
      st.turnoverPenalty = Math.max(0, st.turnoverPenalty - C.turnoverRecoveryPerMonth);
    }
    st.score = clamp(Math.round(st.score + (target - st.score) / 3), 0, 100);
    st.reasons = reasons.length > 0 ? reasons : ['狀況穩定'];
    out.push({ teamId: team.id, score: st.score, reasons: st.reasons });
  }
  return out;
}

/**
 * 休賽期化學反應結算（換季時呼叫一次）：
 * continuity＝留隊球員（上季名單仍在隊上者）佔新名單比例；
 * 單季換入 ≥turnoverStars 名先發級球員（Overall ≥78）時設換血懲罰。
 * 須在換季前（舊名單尚在）呼叫，見 rollover.ts。
 */
export function settleChemistryForRollover(
  league: League,
  prevRosters: Map<string, Set<string>>,
): void {
  for (const team of league.teams) {
    const st = chemistryOf(league, team.id);
    const prev = prevRosters.get(team.id) ?? new Set<string>();
    const current = teamPlayers(league, team.id);
    const staying = current.filter((p) => prev.has(p.id)).length;
    st.continuity = current.length > 0 ? staying / current.length : 1;
    const prevIds = prev;
    const newcomers = current.filter((p) => !prevIds.has(p.id) && p.overall >= 78);
    if (newcomers.length >= C.turnoverStars) {
      st.turnoverPenalty = C.turnoverPenalty;
    }
  }
}

export interface SimEffectBreakdown {
  avgMorale: number;
  chemistry: number;
  moraleNeutral: number;
  chemistryNeutral: number;
  /** (avgMorale − moraleNeutral) × moralePerPoint（未夾上限）。 */
  moraleEffect: number;
  /** (chemistry − chemistryNeutral) × chemistryPerPoint（未夾上限）。 */
  chemistryEffect: number;
  /** 合計夾在 ±simEffectCap 後的實際比賽修正（命中率小數）。 */
  total: number;
  simEffectCap: number;
}

/**
 * 球隊比賽士氣／化學反應修正明細（供 sim.ts 與介面顯示用）：
 * total = clamp((平均士氣 − moraleNeutral) × moralePerPoint
 *   ＋ (化學反應 − chemistryNeutral) × chemistryPerPoint, ±simEffectCap)。
 */
export function simEffectBreakdown(league: League, teamId: string): SimEffectBreakdown {
  const players = teamPlayers(league, teamId);
  const avgMorale = players.length === 0
    ? M.moraleNeutral
    : players.reduce((s, p) => s + moraleOf(league, p.id).morale, 0) / players.length;
  const chem = chemistryOf(league, teamId).score;
  const moraleEffect = (avgMorale - M.moraleNeutral) * C.moralePerPoint;
  const chemistryEffect = (chem - C.chemistryNeutral) * C.chemistryPerPoint;
  return {
    avgMorale, chemistry: chem,
    moraleNeutral: M.moraleNeutral, chemistryNeutral: C.chemistryNeutral,
    moraleEffect, chemistryEffect,
    total: players.length === 0 ? 0 : clamp(moraleEffect + chemistryEffect, -C.simEffectCap, C.simEffectCap),
    simEffectCap: C.simEffectCap,
  };
}

/** 球隊比賽士氣／化學反應修正（供 sim.ts 用）：見 simEffectBreakdown。 */
export function simEffectForTeam(league: League, teamId: string): number {
  return simEffectBreakdown(league, teamId).total;
}

/**
 * 續約要價士氣乘數（供 negotiation.ts 用）：
 * 士氣 <50 時每低 10 分要價 ＋5%；士氣 ≥80 時要價 −3%。
 */
export function moraleRenewalMultiplier(morale: number): number {
  if (morale < 50) return 1 + (Math.floor((50 - morale) / 10) * M.renewalPer10Below50);
  if (morale >= M.renewalHighMorale) return 1 - M.renewalDiscountHigh;
  return 1;
}

/**
 * 教練開除檢查（休賽期呼叫，全聯盟）：
 * 戰績勝率 <fireWinPct 且不合 ≥fireConflictThreshold 的球員達
 * fireUnhappyCount 人時，開除總教練（付剩餘合約死錢）、寫入 history。
 * 玩家隊亦然（規則一致，通知由 history 呈現）。
 */
export function fireCoachIfNeeded(league: League, rng: Rng): Array<{ teamId: string; coachId: string; coachName: string; unhappy: number }> {
  void rng;
  const out: Array<{ teamId: string; coachId: string; coachName: string; unhappy: number }> = [];
  for (const team of league.teams) {
    // 勝率取最近一季（見 personnelUtil.lastSeasonWinPct）：休賽期流程跑在
    // 換季後的新賽季、team.wins 已歸零，直接讀 wins 會讓勝率恆為 0.5、
    // 戰績差的教練永遠不被開除（2026-12-11 校準發現）。
    const winPct = lastSeasonWinPct(league, team.id);
    if (winPct >= M.fireWinPct) continue;
    const players = teamPlayers(league, team.id);
    const unhappy = players.filter((p) => moraleOf(league, p.id).coachConflict >= M.fireConflictThreshold).length;
    if (unhappy < M.fireUnhappyCount) continue;
    const coach = staffByRole(league, team.id, 'headCoach');
    if (!coach) continue;
    fireStaff(league, team.id, coach.id, league.season.currentDate);
    league.history.push({
      id: `hist-firecoach-${team.id}-${league.season.currentDate}`,
      season: league.currentSeason,
      date: league.season.currentDate,
      kind: 'trade',
      title: `${team.nameZh}開除總教練 ${coach.name}`,
      detail: `${team.nameZh}戰績不佳（勝率 ${Math.round(winPct * 100)}%），且有 ${unhappy} 名球員與教練嚴重不合，球隊決定開除總教練 ${coach.name}。`,
      teamId: team.id,
      playerId: null,
    });
    out.push({ teamId: team.id, coachId: coach.id, coachName: coach.name, unhappy });
  }
  return out;
}

/** 撤回要求交易（狀況改善時由 updateMoraleMonthly 自動呼叫；寫 history）。 */
export function withdrawTradeDemand(league: League, player: Player, team: Team): void {
  for (const d of league.tradeDemands ?? []) {
    if (d.playerId === player.id && !d.resolved) d.resolved = true;
  }
  const st = league.playerMorale?.[player.id];
  if (st) {
    st.tradeRequested = false;
    st.conflictMonths = 0;
  }
  league.history.push({
    id: `hist-withdraw-${player.id}-${league.season.currentDate}`,
    season: league.currentSeason,
    date: league.season.currentDate,
    kind: 'trade',
    title: `${player.nameZh ?? player.name} 撤回要求交易`,
    detail: `${player.nameZh ?? player.name}（${team.nameZh}）因上場時間／角色／戰績改善、與教練不合下降且士氣回升，撤回要求交易。`,
    teamId: team.id,
    playerId: player.id,
  });
}

/** 解決要求交易（球員被交易／續約／不合緩解後呼叫）。 */
export function resolveTradeDemand(league: League, playerId: string): void {
  for (const d of league.tradeDemands ?? []) {
    if (d.playerId === playerId && !d.resolved) d.resolved = true;
  }
  const st = league.playerMorale?.[playerId];
  if (st) {
    st.tradeRequested = false;
    st.coachConflict = Math.min(st.coachConflict, 40);
    st.conflictMonths = 0;
  }
}
