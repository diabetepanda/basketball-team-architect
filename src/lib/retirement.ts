/**
 * 退休判定（階段 7）
 * ============================================================
 * - 每年休賽期判定一次：processRetirements(league, rng)，由
 *   offseason.startOffseason 在成長結算後、合約到期處理前呼叫（退休者
 *   直接離隊、不再參與續約／自由球員市場）。同一賽季重複呼叫為空操作
 *   （模組層 WeakMap 記錄已判定的賽季）。
 * - 機率：BALANCE.retirement 查表（年齡／能力）＋無合約加成＋傷病史加成，
 *   球星保護（85+ 機率 ×0.3，強制條款除外）、年輕保護（30 歲以下且 70+ 不退休，
 *   唯一例外是生涯重傷 ≥2 次者，見 retirementReasonOf／severeInjury*），
 *   夾在 [0, maxProbability]；40+ 且 overall < 75 強制退休（機率視為 1，
 *   真實球星不能 40 歲還打主力）。退休原因寫入異動紀錄與歷史紀錄的描述。
 * - 退休處理：從球隊名單與輪替移除、合約移除、teamId 置 null、retired=true、
 *   retiredSeason=當季；寫入 League.history（kind 'retirement'）與異動紀錄
 *   （Transaction type 'retirement'，見 personnelUtil.recordPersonnelMove）。
 * - 名人堂只記錄生涯數據（沿用 seasonHistory），評選不做。
 * - 決定性：全程只用傳入的 Rng，絕不用 Math.random；球員迭代順序固定為
 *   league.players 陣列順序。
 */
import { BALANCE } from '../config.ts';
import type { League, Player } from '../types.ts';
import { displayName, findTeam, recordPersonnelMove } from './personnelUtil.ts';
import type { Rng } from './rng.ts';

const R = BALANCE.retirement;

/** 生涯重傷次數（injuryHistory 的 severity === 'major' 者；舊存檔缺失視為 0）。 */
export function majorInjuryCount(player: Player): number {
  return (player.injuryHistory ?? []).filter((e) => e.severity === 'major').length;
}

/**
 * 退休原因（供異動紀錄與歷史紀錄寫明；階段 7 修正回合 7b 新增——
 * 舊版只寫「宣布退休」，年輕球員退休時無從分辨是年齡、能力還是傷病）。
 * 階段 7 第二輪修正（7c）：長期無合約離開聯盟者原因寫「離開聯盟（海外）」，
 * 與一般退休區分（機制相同：retired=true、離開名單／市場）。
 */
export function retirementReasonOf(player: Player): string {
  if (
    !player.teamId &&
    !player.draftRights &&
    (player.unsignedSeasons ?? 0) >= R.unsignedExitMinSeasons &&
    player.overall < R.unsignedExitBelowOverall
  ) {
    return '長期無合約，離開聯盟（海外）';
  }
  if (
    player.age < R.youngAge &&
    player.overall >= R.youngOverall &&
    majorInjuryCount(player) >= R.severeInjuryMajorCount
  ) {
    return '重傷後退化（生涯 2 次以上重傷）';
  }
  if (player.age >= R.forceAge && player.overall < R.forceOverall) return '年滿 40 歲且能力低於輪替水準';
  if (!player.teamId && player.overall < R.rotationLevel) return '無合約且低於輪替水準';
  if (player.age >= 36) return '年齡偏大、能力下滑';
  return '能力下滑';
}

/** 退休機率（0–1；強制條款回傳 1）。純計算，不改球員。 */
export function retirementProbability(player: Player): number {
  if (player.retired) return 0;
  // 長期無合約離開聯盟（階段 7 第二輪修正 7c）：連續多季無約的低能力
  // 自由球員離開聯盟（去海外），不適用年輕保護——連續多季無約本身就是
  // 沒人要的證據。簽約權持有者不計（見 processRetirements 的計數規則）。
  if (
    !player.teamId &&
    !player.draftRights &&
    (player.unsignedSeasons ?? 0) >= R.unsignedExitMinSeasons &&
    player.overall < R.unsignedExitBelowOverall
  ) {
    const seasons = player.unsignedSeasons ?? 0;
    if (seasons >= R.unsignedExitForceSeasons && player.overall < R.unsignedExitForceOverall) return 1;
    const p = R.unsignedExitBase + R.unsignedExitPerExtraSeason * (seasons - R.unsignedExitMinSeasons);
    return Math.max(0, Math.min(R.maxProbability, p));
  }
  // 年輕保護（階段 7 修正回合 7b）：30 歲以下且 Overall ≥70 者不退休；
  // 唯一例外是生涯重傷 ≥ severeInjuryMajorCount 次者（重傷導致嚴重退化），
  // 以 severeInjuryYoungProbability 退休（球星保護另計）。
  if (player.age < R.youngAge && player.overall >= R.youngOverall) {
    if (majorInjuryCount(player) >= R.severeInjuryMajorCount) {
      let p = R.severeInjuryYoungProbability;
      if (player.overall >= R.starOverall) p *= R.starFactor;
      return Math.max(0, Math.min(R.maxProbability, p));
    }
    return 0;
  }
  // 強制退休：40+ 且 overall < 75（不受球星保護影響）。
  if (player.age >= R.forceAge && player.overall < R.forceOverall) return 1;
  let p = 0;
  for (const row of R.probabilityTable) {
    if (player.age >= row.minAge && player.overall < row.maxOverall) {
      p = row.probability;
      break;
    }
  }
  // 無合約（自由球員）加成：低於輪替水準者更容易退休。
  // 24 歲以下不適用（發展期，未簽約不代表要退休；見 config 註解）。
  if (!player.teamId && player.age >= R.freeAgentYoungAge) {
    if (player.overall < R.rotationLevel) p += R.freeAgentBelowRotationBonus;
    if (player.overall < R.freeAgentLowOverall) p += R.freeAgentLowBonus;
  }
  // 傷病史加成。
  p += R.injuryHistoryPerCount * (player.injuryHistoryCount ?? 0);
  // 球星保護：85+ 者機率 ×0.3。
  if (player.overall >= R.starOverall) p *= R.starFactor;
  // 40+ 年齡下限：球星保護後仍不得低於年齡下限（高齡球星終須退休）。
  if (player.age >= R.oldAgeFloorAge) {
    p = Math.max(p, Math.min(R.oldAgeFloorCap, (player.age - R.oldAgeFloorAge + 1) * R.oldAgeFloorPerYear));
  }
  return Math.max(0, Math.min(R.maxProbability, p));
}

/** 單一球員退休處理（改球員與球隊名單、寫歷史與異動紀錄；原因寫入描述）。 */
export function retirePlayer(league: League, player: Player, reason?: string): void {
  const teamId = player.teamId;
  if (teamId) {
    const team = findTeam(league, teamId);
    if (team) {
      team.rosterIds = team.rosterIds.filter((id) => id !== player.id);
      team.rotation.starters = team.rotation.starters.filter((id) => id !== player.id);
      team.rotation.benchOrder = team.rotation.benchOrder.filter((id) => id !== player.id);
      delete team.rotation.targetMinutes[player.id];
    }
  }
  if (league.contracts) {
    league.contracts = league.contracts.filter((c) => c.playerId !== player.id);
  }
  player.teamId = null;
  player.pool = undefined;
  player.retired = true;
  player.retiredSeason = league.currentSeason;
  player.health = 'healthy';
  player.injury = null;
  const name = displayName(player);
  const retirementReason = reason ?? retirementReasonOf(player);
  recordPersonnelMove(league, {
    type: 'retirement',
    teamIds: teamId ? [teamId] : [],
    playerIds: [player.id],
    description: `${name}（${player.age} 歲、Overall ${player.overall}）宣布退休，原因：${retirementReason}`,
  });
}

// 模組層已判定賽季（WeakMap；同一賽季重複呼叫為空操作）。
// 階段 9B：另寫入 League 上的 retirementSettledSeason 進存檔——
// 引導式休賽期讀檔後不得重抽退休判定（WeakMap 讀檔即消失）。
const retiredSeasons = new WeakMap<League, number>();

export interface RetirementResult {
  season: number;
  retired: Array<{ playerId: string; teamId: string | null; age: number; overall: number; probability: number; reason: string }>;
}

/**
 * 每年休賽期退休判定（全聯盟）：機率判定者退休。
 * 回傳本季退休名單；同一賽季重複呼叫回傳空名單（不重複判定）。
 */
export function processRetirements(league: League, rng: Rng): RetirementResult {
  const season = league.currentSeason;
  const rec = league as unknown as Record<string, unknown>;
  if (retiredSeasons.get(league) === season || rec.retirementSettledSeason === season) {
    retiredSeasons.set(league, season);
    return { season, retired: [] };
  }
  retiredSeasons.set(league, season);
  rec.retirementSettledSeason = season;
  const retired: RetirementResult['retired'] = [];
  // 階段 7 第二輪修正（7c）：結算連續未簽約季數（本季判定前先更新，
  // 判定即以新值計）。有合約者歸 0；無合約且無簽約權者 ＋1（簽約權持有者
  // 不計——未簽約是球隊保留決定）；已退休者不動。退休判定在合約到期處理
  // 之前（見 offseason.startOffseason），到期球員當時仍掛隊、不會誤算。
  for (const player of league.players) {
    if (player.retired) continue;
    if (player.teamId) player.unsignedSeasons = 0;
    else if (!player.draftRights) player.unsignedSeasons = (player.unsignedSeasons ?? 0) + 1;
  }
  for (const player of league.players) {
    if (player.retired) continue;
    const p = retirementProbability(player);
    if (p <= 0) continue;
    if (p >= 1 || rng.chance(p)) {
      const teamId = player.teamId;
      const age = player.age;
      const overall = player.overall;
      const reason = retirementReasonOf(player);
      retirePlayer(league, player, reason);
      retired.push({ playerId: player.id, teamId, age, overall, probability: p, reason });
    }
  }
  return { season, retired };
}

/** 供測試：重設模組狀態（測試間隔離用）。 */
export function __clearRetirementStateForTests(league: League): void {
  retiredSeasons.delete(league);
}
