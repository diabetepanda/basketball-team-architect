/**
 * AI 球隊行為（階段 9）
 * ============================================================
 * - 球隊定位動態化：classifyTeamDynamic 綜合戰績、輪替平均年齡、核心合約
 *   剩餘年限、未來首輪資產算出定位分數與原因字串（繁體中文）；遲滯
 *   （hysteresis）避免門檻邊緣亂跳，戰績大幅變化（bigSwing）可直接切換。
 *   syncTeamPhases 把定位＋原因＋分數寫回 Team（進存檔），回傳切換清單。
 * - 個性：assignAiPersonalities 開局以種子亂數加權生成（balanced 最多）；
 *   personalityForTeam 供舊存檔遷移以 (seed, teamId) 確定性補齊（冪等）。
 * - 行為差異（皆溫和、參數在 BALANCE.ai.behavior）：交易估價額外偏好與
 *   選秀權乘數（valuation.ts 接入）、交易接受門檻個性修正（只加不減，
 *   反作弊盈餘門檻不得放寬）、AI 對 AI 交易頻率（tradeFlow.ts 接入）、
 *   自由球員出價積極度／期望薪資上限／老將年限上限／位置缺口排序
 *   （offseason.ts 接入）、超稅續約門檻（爭冠隊願意進稅）、重建隊輪替
 *   分鐘（只影響 AI 隊，season.ts 接入）。
 * - 名單結構：rosterStructureViolations 檢查每隊控衛（PG）與長人（C）
 *   覆蓋（主／副位置皆算）；補滿流程以 missingStructurePositions 優先補缺。
 * 本模組只依賴 config／types／personnelUtil／rng／rotation，避免循環 import；
 * 核心提前續約的執行在 offseason.ts（需 negotiation），本模組只給候選判定。
 */
import { BALANCE } from '../config.ts';
import type { AiPersonality, League, Player, Position, Team, TeamPhase } from '../types.ts';
import { findContract, teamPlayers } from './personnelUtil.ts';
import { createRng, hashSeed, type Rng } from './rng.ts';
import type { RotationPlan } from './rotation.ts';

const A = BALANCE.ai;
const B = A.behavior;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export const PHASE_ZH: Record<TeamPhase, string> = {
  contender: '爭冠', competitive: '競爭', rebuilding: '重建',
};
export const PERSONALITY_ZH: Record<AiPersonality, string> = {
  conservative: '保守', aggressive: '激進', youthFirst: '偏好年輕',
  veteranFirst: '偏好老將', balanced: '均衡',
};

const PERSONALITIES: AiPersonality[] = [
  'conservative', 'aggressive', 'youthFirst', 'veteranFirst', 'balanced',
];

export function isAiPersonality(v: unknown): v is AiPersonality {
  return typeof v === 'string' && (PERSONALITIES as string[]).includes(v);
}

/** 依權重抽一個個性（rng 必須是種子亂數）。 */
export function rollAiPersonality(rng: Rng): AiPersonality {
  const weights = A.personalityWeights;
  const total = PERSONALITIES.reduce((s, p) => s + (weights[p] ?? 0), 0);
  let r = rng.next() * total;
  for (const p of PERSONALITIES) {
    r -= weights[p] ?? 0;
    if (r < 0) return p;
  }
  return 'balanced';
}

/** 開局為全聯盟生成個性：同一種子兩次開局結果相同（rng 依 teams 順序抽）。
 * 玩家隊也生成（顯示用；玩家隊行為不由 AI 驅動，不影響玩家決策）。 */
export function assignAiPersonalities(league: League, rng: Rng): void {
  for (const team of league.teams) team.aiPersonality = rollAiPersonality(rng);
}

/** 舊存檔遷移補齊：以 (league.seed, teamId) 確定性生成，冪等（重跑結果相同）。 */
export function personalityForTeam(seed: number, teamId: string): AiPersonality {
  return rollAiPersonality(createRng(hashSeed(`${seed}:personality:${teamId}`)));
}

// ------------------------------------------------------------------ 定位

export interface TeamClassification {
  phase: TeamPhase;
  /** 定位分數（正＝偏爭冠、負＝偏重建；門檻見 BALANCE.ai.classification）。 */
  score: number;
  /** 不含遲滯的原始判定（分數直接對門檻）。 */
  rawPhase: TeamPhase;
  /** 是否因遲滯保留了前一定位（rawPhase 與 phase 不同時為 true）。 */
  heldByHysteresis: boolean;
  /** 繁體中文原因字串（給聯盟頁顯示）。 */
  reason: string;
  factors: {
    winPct: number | null;
    recordSource: 'current' | 'lastSeason' | 'none';
    top8AvgOverall: number | null;
    rotationAvgAge: number | null;
    coreAvgYearsRemaining: number | null;
    futureFirstRoundPicks: number | null;
    recordScore: number;
    strengthScore: number;
    ageScore: number;
    coreContractScore: number;
    pickScore: number;
  };
}

/** 最近一季（seasonHistory 最後一筆）該隊戰績；無紀錄回 null。 */
function lastSeasonRecordOf(league: League, teamId: string): { wins: number; losses: number } | null {
  const hist = league.seasonHistory ?? [];
  for (let i = hist.length - 1; i >= 0; i--) {
    const rec = hist[i]!.teamRecords.find((r) => r.teamId === teamId);
    if (rec) return { wins: rec.wins, losses: rec.losses };
  }
  return null;
}

/**
 * 綜合定位判定（純函式，不寫入 league）：
 * - 戰績：當季已打 ≥recordMinGames 場用當季，否則用上季 SeasonHistory；
 *   皆無（開局）時戰績項為 0，改以陣容強度為主項。
 * - 陣容強度：輪替前 8 人平均 Overall。
 * - 時間線：輪替前 10 人平均年齡（年長偏爭冠、年輕偏重建）。
 * - 核心合約：Overall 前 2 人平均剩餘年限（即將到期扣分）。
 * - 選秀權資產：未來 pickHorizonYears 年持有首輪數（符號依強弱方向，
 *   見 config 說明）；聯盟無選秀權資料時不計。
 * - 遲滯：opts.previousPhase 給定時，離開目前定位須跨過門檻＋margin；
 *   分數衝出 bigSwing 門檻可直接跨兩級（戰績大幅變化）。
 */
export function classifyTeamDynamic(
  league: League,
  team: Team,
  opts: { previousPhase?: TeamPhase | null } = {},
): TeamClassification {
  const C = A.classification;
  const roster = teamPlayers(league, team.id).slice().sort((a, b) => b.overall - a.overall);
  const top8 = roster.slice(0, 8);
  const top10 = roster.slice(0, 10);
  const top8Avg = top8.length ? top8.reduce((s, p) => s + p.overall, 0) / top8.length : null;
  const rotationAvgAge = top10.length ? top10.reduce((s, p) => s + p.age, 0) / top10.length : null;

  const games = team.wins + team.losses;
  let winPct: number | null = null;
  let recordSource: TeamClassification['factors']['recordSource'] = 'none';
  if (games >= C.recordMinGames) {
    winPct = team.wins / games;
    recordSource = 'current';
  } else {
    const last = lastSeasonRecordOf(league, team.id);
    if (last && last.wins + last.losses >= C.recordMinGames) {
      winPct = last.wins / (last.wins + last.losses);
      recordSource = 'lastSeason';
    }
  }
  const hasRecord = winPct != null;

  const recordScore = hasRecord ? (winPct! - 0.5) * C.recordWeight : 0;
  const strengthScore = top8Avg == null
    ? 0
    : hasRecord
      ? clamp((top8Avg - C.strengthCenter) * C.strengthWeightWithRecord, -C.strengthCapWithRecord, C.strengthCapWithRecord)
      : (top8Avg - C.strengthCenter) * C.strengthWeightNoRecord;
  const ageScore = rotationAvgAge == null
    ? 0
    : hasRecord
      ? clamp((rotationAvgAge - C.ageCenter) * C.ageWeightWithRecord, -C.ageCapWithRecord, C.ageCapWithRecord)
      : clamp((rotationAvgAge - C.ageCenter) * C.ageWeightNoRecord, -C.ageCapNoRecord, C.ageCapNoRecord);

  const cores = roster.slice(0, 2);
  const coreYears = cores.length
    ? cores.reduce((s, p) => s + (findContract(league, p.id)?.yearsRemaining ?? 0), 0) / cores.length
    : null;
  let coreContractScore = 0;
  if (coreYears != null && cores.length) {
    for (const row of C.coreContractBonus) {
      if (coreYears >= row.minYears) { coreContractScore = row.bonus; break; }
    }
  }

  const allPicks = league.draftPicks ?? league.picks ?? [];
  let futureFirsts: number | null = null;
  let pickScore = 0;
  if (allPicks.length) {
    const horizonEnd = league.currentSeason + C.pickHorizonYears;
    futureFirsts = allPicks.filter(
      (p) => p.round === 1
        && (p.currentTeamId ?? p.ownerTeamId) === team.id
        && (p.status == null || p.status === 'held')
        && p.season > league.currentSeason && p.season <= horizonEnd,
    ).length;
    const direction = hasRecord
      ? (winPct! >= 0.5 ? 1 : -1)
      : ((top8Avg ?? C.strengthCenter) >= C.strengthCenter ? 1 : -1);
    pickScore = clamp(
      (futureFirsts - C.pickBaselineCount) * C.pickWeight * direction,
      -C.pickCap, C.pickCap,
    );
  }

  const score = recordScore + strengthScore + ageScore + coreContractScore + pickScore;
  const rawPhase: TeamPhase = score >= C.contenderThreshold
    ? 'contender'
    : score <= C.rebuildingThreshold
      ? 'rebuilding'
      : 'competitive';

  const prev = opts.previousPhase ?? null;
  let phase = rawPhase;
  if (prev && prev !== rawPhase) {
    const bigSwing = score >= C.bigSwingContenderScore || score <= C.bigSwingRebuildingScore;
    if (!bigSwing) {
      // 修正回合：遲滯加大＋進入門檻加嚴＋一次只移一級（跨兩級須 bigSwing）。
      if (prev === 'contender') {
        phase = score >= C.contenderThreshold - C.hysteresisMargin ? 'contender' : 'competitive';
      } else if (prev === 'rebuilding') {
        phase = score <= C.rebuildingThreshold + C.hysteresisMargin ? 'rebuilding' : 'competitive';
      } else if (rawPhase === 'contender' && score < C.contenderThreshold + C.entryMargin) {
        phase = 'competitive';
      } else if (rawPhase === 'rebuilding' && score > C.rebuildingThreshold - C.entryMargin) {
        phase = 'competitive';
      }
    }
  }

  const parts: string[] = [];
  if (hasRecord) {
    const wins82 = Math.round(winPct! * 82);
    parts.push(`${recordSource === 'current' ? '本季' : '上季'}約 ${wins82} 勝（勝率 ${(winPct! * 100).toFixed(0)}%）`);
  } else if (top8Avg != null) {
    parts.push(`開局陣容強度（前 8 人平均 Overall ${top8Avg.toFixed(1)}）`);
  }
  if (rotationAvgAge != null) {
    parts.push(`輪替平均 ${rotationAvgAge.toFixed(1)} 歲${rotationAvgAge >= 29 ? '（窗口在現在）' : rotationAvgAge <= 25.5 ? '（時間線偏未來）' : ''}`);
  }
  if (coreYears != null && cores.length) {
    parts.push(coreYears <= 1 ? '核心合約即將到期' : `核心合約平均剩 ${coreYears.toFixed(1)} 年`);
  }
  if (futureFirsts != null) {
    parts.push(`未來 ${C.pickHorizonYears} 年持有 ${futureFirsts} 張首輪籤`);
  }
  const reason = `${PHASE_ZH[phase]}：${parts.join('、') || '資料不足，先以競爭隊看待'}`
    + (phase !== rawPhase ? `（分數 ${score.toFixed(1)} 在門檻邊緣，遲滯保留前一定位）` : `（定位分數 ${score.toFixed(1)}）`);

  return {
    phase,
    score,
    rawPhase,
    heldByHysteresis: phase !== rawPhase,
    reason,
    factors: {
      winPct, recordSource, top8AvgOverall: top8Avg, rotationAvgAge,
      coreAvgYearsRemaining: coreYears, futureFirstRoundPicks: futureFirsts,
      recordScore, strengthScore, ageScore, coreContractScore, pickScore,
    },
  };
}

export interface PhaseChange {
  teamId: string;
  from: TeamPhase;
  to: TeamPhase;
  score: number;
  reason: string;
}

function daysBetweenIso(a: string, b: string): number {
  const pa = a.split('-').map(Number);
  const pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0]!, pb[1]! - 1, pb[2]!) - Date.UTC(pa[0]!, pa[1]! - 1, pa[2]!)) / 86400000);
}

/**
 * 目前是否在定位切換窗口（修正回合）：休賽期／季前等階段隨時可切；
 * 例行賽中只在交易截止日前 switchWindowDaysBeforeDeadline 天內可切。
 * date 未傳時用 league.season.currentDate。
 */
export function isPhaseSwitchWindow(league: League, date?: string): boolean {
  const phase = league.season?.phase;
  if (phase === 'offseason' || phase === 'preseason' || phase === 'draft'
    || phase === 'freeAgency' || phase === 'summerLeague' || phase === 'awards') return true;
  const today = date ?? league.season?.currentDate;
  if (!today) return true;
  const md = BALANCE.schedule.tradeDeadline.slice(5); // 例 '02-08'
  const deadline = `${league.currentSeason + 1}-${md}`;
  const daysToDeadline = daysBetweenIso(today, deadline);
  return daysToDeadline >= 0
    && daysToDeadline <= A.classification.switchWindowDaysBeforeDeadline;
}

/**
 * 把全聯盟定位同步寫回 Team（phase／phaseReason／phaseScore／
 * phaseUpdatedSeason／phaseSinceSeason），回傳本次切換清單（校準量測用）。
 * 遲滯以 team.phase 為前一定位；force 時忽略遲滯／窗口／最短維持
 * （開局／遷移首次評估）。
 * 修正回合：非 force 時，切換須同時滿足 (1) 在切換窗口內
 * （opts.window 明確傳入時以該值為準，否則依日期／階段判定）、
 * (2) 目前定位已維持至少 minPhaseSeasons 季
 * （phaseSinceSeason < currentSeason；bigSwing 且在窗口內可提前）。
 * 不滿足時只更新分數與原因（原因註明維持），定位不變。
 */
export function syncTeamPhases(
  league: League,
  opts: { force?: boolean; date?: string; window?: boolean } = {},
): PhaseChange[] {
  const changes: PhaseChange[] = [];
  const inWindow = opts.force ? true : (opts.window ?? isPhaseSwitchWindow(league, opts.date));
  for (const team of league.teams) {
    const prev = team.phase;
    const c = classifyTeamDynamic(league, team, {
      previousPhase: opts.force ? null : prev,
    });
    let next = c.phase;
    let holdNote = '';
    if (!opts.force && next !== prev) {
      const bigSwing = c.score >= A.classification.bigSwingContenderScore
        || c.score <= A.classification.bigSwingRebuildingScore;
      const heldSeasons = team.phaseSinceSeason == null
        ? Number.POSITIVE_INFINITY
        : league.currentSeason - team.phaseSinceSeason;
      if (!inWindow) {
        next = prev;
        holdNote = '（不在切換窗口，定位維持至交易截止日前或休賽期）';
      } else if (heldSeasons < A.classification.minPhaseSeasons && !bigSwing) {
        next = prev;
        holdNote = '（定位未滿最短維持一季，先維持）';
      }
    }
    team.phase = next;
    team.phaseReason = holdNote
      ? `${PHASE_ZH[next]}：${c.reason.replace(/^[^：]+：/, '')}${holdNote}`
      : c.reason;
    team.phaseScore = Math.round(c.score * 10) / 10;
    team.phaseUpdatedSeason = league.currentSeason;
    if (next !== prev || team.phaseSinceSeason == null) {
      if (next !== prev) {
        changes.push({ teamId: team.id, from: prev, to: next, score: c.score, reason: team.phaseReason });
      }
      team.phaseSinceSeason = league.currentSeason;
    }
  }
  return changes;
}

/** 各定位隊數（校準／儀表板用）。 */
export function phaseCounts(league: League): Record<TeamPhase, number> {
  const counts: Record<TeamPhase, number> = { contender: 0, competitive: 0, rebuilding: 0 };
  for (const t of league.teams) counts[t.phase] += 1;
  return counts;
}

// ------------------------------------------------------------------ 行為差異

/** 交易估價的定位／個性額外偏好（adj 加項，夾 ±preferenceExtraCap）。
 * valuation.preferenceMultiplier 在既有定位偏好之上再加此項。 */
export function tradePreferenceExtra(player: Player, team: Team): number {
  let extra = 0;
  if (team.phase === 'contender') {
    if (player.overall >= B.contenderWinNowMinOverall) extra += B.contenderWinNowBonus;
    if (player.age <= B.contenderYoungMaxAge) extra += B.contenderYoungPenalty;
  } else if (team.phase === 'rebuilding') {
    if (player.age <= B.rebuildingYoungMaxAge) extra += B.rebuildingYoungBonus;
    if (player.age >= B.rebuildingVeteranMinAge) extra += B.rebuildingVeteranPenalty;
  }
  switch (team.aiPersonality) {
    case 'aggressive':
      if (player.overall >= 85) extra += B.personalityAggressiveStarBonus;
      break;
    case 'conservative':
      if (player.overall >= 90) extra += B.personalityConservativeStarPenalty;
      if (player.age <= 25) extra += B.personalityConservativeYoungBonus;
      break;
    case 'youthFirst':
      if (player.age <= 25) extra += B.personalityYouthBonus;
      if (player.age >= 32) extra += B.personalityYouthVeteranPenalty;
      break;
    case 'veteranFirst':
      if (player.age >= 30) extra += B.personalityVeteranBonus;
      if (player.age <= 23) extra += B.personalityVeteranYoungPenalty;
      break;
    default:
      break;
  }
  return clamp(extra, -B.preferenceExtraCap, B.preferenceExtraCap);
}

/** 選秀權估價額外乘數（定位×個性，夾 [pickMultMin, pickMultMax]）。 */
export function pickPreferenceMult(team: Team): number {
  const phase = B.pickPhaseMult[team.phase] ?? 1;
  const personality = B.pickPersonalityMult[team.aiPersonality] ?? 1;
  return clamp(phase * personality, B.pickMultMin, B.pickMultMax);
}

/** 交易接受門檻個性修正（百分點，只加不減：反作弊門檻不得放寬）。 */
export function tradeThresholdBonus(team: Team): number {
  return Math.max(0, B.thresholdBonusByPersonality[team.aiPersonality] ?? 0);
}

/** AI 對 AI 交易頻率乘數（雙方個性平均，夾 [0.3, 2]）。 */
export function tradeFrequencyMult(a: Team, b: Team): number {
  const ma = B.tradeFrequencyMultByPersonality[a.aiPersonality] ?? 1;
  const mb = B.tradeFrequencyMultByPersonality[b.aiPersonality] ?? 1;
  return clamp((ma + mb) / 2, 0.3, 2);
}

/** 自由球員首年出價目標乘數（定位×個性；仍受期望薪資上限夾取）。 */
export function offerAskingMult(team: Team): number {
  const phase = B.offerAskingMultByPhase[team.phase] ?? 1;
  const personality = B.offerAskingMultByPersonality[team.aiPersonality] ?? 1;
  return phase * personality;
}

/** 出價上限：首年不得超過期望薪資的此倍數（防爛合約；底線溢價除外）。 */
export function maxOfferVsExpected(team: Team): number {
  const base = B.maxOfferVsExpectedByPhase[team.phase] ?? 1.08;
  return base + (B.personalityOfferCapAdj[team.aiPersonality] ?? 0);
}

/** 依定位／年齡調整自由球員合約年限（修正回合收緊）：
 * 重建隊 ≥29 歲只簽 1 年、≥27 歲至多 2 年（清長期大合約）；
 * 競爭隊 ≥30 歲至多 2 年；爭冠隊 ≥32 歲至多 3 年。 */
export function offerYearsFor(team: Team, player: Player, askingYears: number): number {
  if (team.phase === 'rebuilding') {
    if (player.age >= B.rebuildingVeteranAge) return Math.min(askingYears, B.rebuildingVeteranMaxYears);
    if (player.age >= B.rebuildingMidAge) return Math.min(askingYears, B.rebuildingMidMaxYears);
  } else if (team.phase === 'competitive') {
    if (player.age >= B.competitiveMidAge) return Math.min(askingYears, B.competitiveVeteranMaxYears);
  } else if (team.phase === 'contender') {
    if (player.age >= B.contenderVeteranAge) return Math.min(askingYears, B.contenderVeteranMaxYears);
  }
  return askingYears;
}

/** 超稅隊續約門檻 Overall（爭冠隊願意進稅，門檻較低）。 */
export function taxRenewalMinOverall(team: Team): number {
  return B.taxRenewalMinOverallByPhase[team.phase] ?? BALANCE.salary.taxAwareRenewalMinOverall;
}

/** 該隊某位置前二平均 Overall（主／副位置皆算；無人回 0）。 */
export function positionTop2Avg(league: League, team: Team, position: Position): number {
  const atPos = teamPlayers(league, team.id)
    .filter((p) => p.position === position || (p.secondaryPositions ?? []).includes(position))
    .sort((a, b) => b.overall - a.overall)
    .slice(0, 2);
  if (!atPos.length) return 0;
  return atPos.reduce((s, p) => s + p.overall, 0) / atPos.length;
}

/** 位置缺口加權（Overall 點數）：缺口越大加權越高（出價排序用）。 */
export function positionNeedBonus(league: League, team: Team, position: Position): number {
  const avg = positionTop2Avg(league, team, position);
  for (const row of B.positionNeedBonusByTop2Avg) {
    if (avg <= row.maxAvg) return row.bonus;
  }
  return 0;
}

/**
 * 自由球員出價目標排序分數（Overall 點數）：能力＋位置缺口＋年齡偏好。
 * 只影響「先對誰出價」的順序（每隊每天報價張數有限），不影響金額；
 * 金額另由 offerAskingMult／maxOfferVsExpected 控制。
 */
export function freeAgentTargetScore(league: League, team: Team, player: Player): number {
  let score = player.overall + positionNeedBonus(league, team, player.position);
  // 年齡偏好：重建／偏好年輕給年輕人加分，爭冠／偏好老將給即戰力老將小加分。
  let ageBonus = 0;
  if (team.phase === 'rebuilding' || team.aiPersonality === 'youthFirst') {
    if (player.age <= 25) ageBonus += 1;
    if (player.age >= 32) ageBonus -= 1.5;
  }
  if (team.phase === 'contender' || team.aiPersonality === 'veteranFirst') {
    if (player.age >= 28 && player.age <= 33 && player.overall >= 78) ageBonus += 0.5;
  }
  if (team.aiPersonality === 'aggressive' && player.overall >= 85) ageBonus += 0.5;
  score += clamp(ageBonus, -B.offerAgePreferenceCap, B.offerAgePreferenceCap);
  return score;
}

/**
 * 重建隊輪替分鐘調整（只影響 AI 隊）：年輕人多打、老將少打，
 * 總和維持原計畫總分鐘（240）。玩家隊與非重建隊原樣回傳。
 */
export function adjustRotationForAiPhase(
  plan: RotationPlan,
  players: Player[],
  team: Team,
  isUserTeam: boolean,
): RotationPlan {
  if (isUserTeam || team.phase !== 'rebuilding') return plan;
  const R = B.rebuildingRotation;
  const byId = new Map(players.map((p) => [p.id, p]));
  const target: Record<string, number> = { ...plan.targetMinutes };
  const ids = Object.keys(target);
  if (!ids.length) return plan;
  const total = ids.reduce((s, id) => s + (target[id] ?? 0), 0);
  for (const id of ids) {
    const p = byId.get(id);
    if (!p) continue;
    if (p.age <= R.youngAge) target[id] = Math.min(R.maxMinutes, (target[id] ?? 0) + R.youngMinutesBonus);
    else if (p.age >= R.veteranAge) target[id] = Math.max(0, (target[id] ?? 0) - R.veteranMinutesPenalty);
  }
  // 總和校正回 total：優先從老將扣、往年輕人補，避免抵銷調整方向。
  let diff = total - ids.reduce((s, id) => s + (target[id] ?? 0), 0);
  const sorted = ids.slice().sort((a, b) => (byId.get(b)?.age ?? 0) - (byId.get(a)?.age ?? 0));
  let guard = 0;
  while (Math.abs(diff) > 0.01 && guard < 500) {
    guard += 1;
    let moved = false;
    for (const id of diff > 0 ? sorted.slice().reverse() : sorted) {
      if (Math.abs(diff) <= 0.01) break;
      const step = Math.sign(diff) * Math.min(1, Math.abs(diff));
      const next = (target[id] ?? 0) + step;
      if (next < 0 || next > R.maxMinutes) continue;
      target[id] = next;
      diff -= step;
      moved = true;
    }
    if (!moved) break;
  }
  return { ...plan, targetMinutes: target };
}

// ------------------------------------------------------------------ 名單結構

/** 該隊缺少覆蓋的必要位置（PG／C，主／副位置皆算覆蓋）。 */
export function missingStructurePositions(league: League, team: Team): Position[] {
  const roster = teamPlayers(league, team.id);
  return A.rosterStructure.requiredPositions.filter(
    (pos) => !roster.some((p) => p.position === pos || (p.secondaryPositions ?? []).includes(pos)),
  ) as Position[];
}

export interface RosterStructureViolation {
  teamId: string;
  missing: Position[];
}

/** 全聯盟名單結構違規清單（校準量測應為 0；自由球員池無該位置球員時
 * 補滿流程無法憑空造人，此時違規會如實列出，見設計文件）。 */
export function rosterStructureViolations(league: League): RosterStructureViolation[] {
  return league.teams
    .map((team) => ({ teamId: team.id, missing: missingStructurePositions(league, team) }))
    .filter((v) => v.missing.length > 0);
}

/** 核心提前續約候選判定（執行在 offseason.aiExtendCorePlayers）：
 * 合約最後一季、Overall 達門檻且為隊內前 N 人；重建隊只續年輕核心。 */
export function isCoreExtensionCandidate(league: League, team: Team, player: Player): boolean {
  const minOverall = B.coreExtensionMinOverallByPhase[team.phase] ?? B.coreExtensionMinOverall;
  if (player.overall < minOverall) return false;
  const contract = findContract(league, player.id);
  if (!contract || contract.yearsRemaining !== 1) return false;
  const top = teamPlayers(league, team.id).slice().sort((a, b) => b.overall - a.overall)
    .slice(0, B.coreExtensionTopN);
  if (!top.some((p) => p.id === player.id)) return false;
  if (team.phase === 'rebuilding' && player.age >= B.rebuildingCoreExtensionMaxAge) return false;
  return true;
}

/**
 * 重建隊到期核心賣出候選（修正回合）：合約最後一季、Overall 達門檻、
 * 隊內前 N 人，且（年齡達賣出線或已不符提前續約候選）——不續約就賣，
 * 不能白白到期離開。執行在 tradeFlow.aiSellExpiringCores。
 */
export function isSellCoreCandidate(league: League, team: Team, player: Player): boolean {
  if (team.phase !== 'rebuilding') return false;
  if (player.overall < B.sellCoreMinOverall) return false;
  const contract = findContract(league, player.id);
  if (!contract || contract.yearsRemaining !== 1) return false;
  const top = teamPlayers(league, team.id).slice().sort((a, b) => b.overall - a.overall)
    .slice(0, B.coreExtensionTopN);
  if (!top.some((p) => p.id === player.id)) return false;
  return player.age >= B.sellCoreMinAge || !isCoreExtensionCandidate(league, team, player);
}

export type CoreRetentionSkip = 'skippedAge' | 'skippedAsking' | 'skippedMorale' | null;

/**
 * 核心續約例外判定（修正回合）：年齡衰退風險高／要價遠超市場價值／
 * 球員士氣過低不願留時跳過提前續約（回傳原因代碼），其餘一律優先續約。
 * askingVsExpected＝extensionDemand.askingAvg／期望薪資（呼叫端計算）。
 */
export function coreRetentionSkip(
  team: Team,
  player: Player,
  askingVsExpected: number,
): CoreRetentionSkip {
  if (team.phase !== 'rebuilding'
    && player.age >= B.coreDeclineAge && player.overall < B.coreDeclineMinOverall) {
    return 'skippedAge';
  }
  if (askingVsExpected > B.coreMaxAskingVsExpected) return 'skippedAsking';
  if (typeof player.morale === 'number' && player.morale < B.coreMinMorale) return 'skippedMorale';
  return null;
}
