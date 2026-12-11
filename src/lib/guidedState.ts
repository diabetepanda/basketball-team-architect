/**
 * 引導式休賽期共用狀態工具（階段 9B）：WeakMap 狀態同步／還原、
 * 確定性 RNG 派生、通知與歷史寫入。guided.ts 與 guidedNegotiation.ts 共用，
 * 避免循環 import。
 *
 * 鐵人原則：所有隨機結果先寫入 League.guidedOffseason（或聯盟本體）
 * 再回傳；rngCounter 進存檔，讀檔後計數延續，同一決策不會重抽。
 */
import type {
  GuidedNotification, GuidedOffseasonState, GuidedStepId, League,
} from '../types.ts';
import { createRng, hashSeed, type Rng } from './rng.ts';
import { exportOffseasonState, restoreOffseasonState } from './offseason.ts';
import { exportFreeAgencyState, restoreFreeAgencyState } from './freeAgency.ts';
import { exportNegotiationState, restoreNegotiationState } from './negotiation.ts';

export const GUIDED_STEPS: readonly GuidedStepId[] = [
  'seasonReview', 'retirement', 'staff', 'lottery', 'draft', 'options',
  'qualifyingOffers', 'freeAgency', 'summerLeague', 'trainingCamp',
  'preseason', 'opening',
] as const;

export const GUIDED_STEP_TITLES: Record<GuidedStepId, string> = {
  seasonReview: '賽季回顧',
  retirement: '退休與成長結算',
  staff: '職員異動',
  lottery: '樂透抽籤',
  draft: '選秀大會',
  options: '球隊／球員選項',
  qualifyingOffers: '資格報價與到期合約',
  freeAgency: '自由球員市場',
  summerLeague: '夏季聯賽',
  trainingCamp: '訓練營',
  preseason: '季前賽',
  opening: '開季檢查',
};

export const GUIDED_STEP_DESCRIPTIONS: Record<GuidedStepId, string> = {
  seasonReview: '回顧剛結束的賽季：冠軍、獎項與你的球隊表現。',
  retirement: '全聯盟成長／老化結算與退休名單（退休不可挽留）。',
  staff: '職員市場、續約／解雇／聘用，以及別隊挖角你的職員。',
  lottery: '逐一揭曉樂透順位（第 14 順位 → 狀元）。',
  draft: '逐順位選秀，可快轉到你的順位，也可能收到順位交易提案。',
  options: '逐項決定自家球隊選項；球員選項由球員依市場與士氣決定。',
  qualifyingOffers: '到期合約續約談判、資格報價（RFA）與放棄決定。',
  freeAgency: '7/1 開市談判，7/6 起正式簽約；逐日出價與競價。',
  summerLeague: '新秀與年輕球員的夏季聯賽數據，球探了解小幅增加。',
  trainingCamp: '設定先發、輪替、分鐘、角色與戰術，查看配合與化學反應。',
  preseason: '每隊 4–5 場季前賽真模擬（數據獨立，不進例行賽）。',
  opening: '名單與薪資合規檢查，補滿後正式開季。',
};

/** 取得進行中的 guided 狀態（無則 null）。 */
export function guidedStateOf(league: League): GuidedOffseasonState | null {
  return league.guidedOffseason ?? null;
}

/** 要求 guided 狀態存在，否則拋清楚錯誤。 */
export function requireGuidedState(league: League): GuidedOffseasonState {
  const g = league.guidedOffseason;
  if (!g) {
    throw new Error('尚未開始引導式休賽期：請先呼叫 startGuidedOffseason（或 createGuidedDynasty）');
  }
  return g;
}

/**
 * 派生下一個確定性 RNG：種子＝王朝種子＋休賽期年份＋計數器。
 * 計數器先遞增寫入狀態，呼叫端把結果寫回狀態後才回傳——讀檔不重抽。
 */
export function nextGuidedRng(league: League, label: string): Rng {
  const g = requireGuidedState(league);
  g.rngCounter += 1;
  const seed = league.dynasty?.seed ?? league.seed ?? 0;
  return createRng(hashSeed(`guided:${seed}:${g.seasonYear}:${label}:${g.rngCounter}`));
}

/** 不消耗計數器的派生 RNG（純函式估計偏移等，結果由輸入決定）。 */
export function derivedGuidedRng(league: League, label: string): Rng {
  const g = league.guidedOffseason;
  const seed = league.dynasty?.seed ?? league.seed ?? 0;
  return createRng(hashSeed(`guided:${seed}:${g?.seasonYear ?? league.currentSeason}:${label}`));
}

/** 把三個 WeakMap 狀態同步進 guided 狀態（進存檔）。 */
export function syncGuidedWeakMaps(league: League): void {
  const g = league.guidedOffseason;
  if (!g) return;
  g.offseasonState = exportOffseasonState(league);
  g.freeAgencyState = exportFreeAgencyState(league);
  g.negotiationState = exportNegotiationState(league);
}

/** 由 guided 狀態還原三個 WeakMap 狀態（讀檔後呼叫；冪等）。 */
export function restoreGuidedWeakMaps(league: League): void {
  const g = league.guidedOffseason;
  if (!g) return;
  restoreOffseasonState(league, g.offseasonState ?? null);
  restoreFreeAgencyState(league, g.freeAgencyState ?? null);
  restoreNegotiationState(league, g.negotiationState ?? null);
}

/** 加入玩家相關通知（同 id 去重）。 */
export function addGuidedNotification(
  league: League,
  n: Omit<GuidedNotification, 'read'> & { read?: boolean },
): GuidedNotification {
  const g = requireGuidedState(league);
  const existing = g.notifications.find((x) => x.id === n.id);
  if (existing) return existing;
  const full: GuidedNotification = { read: false, ...n };
  g.notifications.push(full);
  return full;
}

/** 寫入 guided 歷史（每關動作紀錄）。 */
export function recordGuidedHistory(
  league: League, step: GuidedStepId | 'dynasty', action: string, detail: string,
): void {
  const g = league.guidedOffseason;
  if (!g) return;
  g.history.push({
    seasonYear: g.seasonYear, step, action, detail,
    date: league.season.currentDate,
  });
  g.timing.updatedAt = new Date().toISOString();
}

/** 更新王朝 metadata 的 updatedAt／賽季／步驟（純資料同步）。 */
export function touchDynastyMeta(league: League): void {
  const meta = league.dynasty;
  if (!meta) return;
  meta.updatedAt = new Date().toISOString();
  meta.currentSeason = league.currentSeason;
  meta.userTeamId = league.userTeamId;
  meta.step = league.guidedOffseason ? league.guidedOffseason.currentStep : null;
  const history = (league.seasonHistory ?? []).at(-1);
  const rec = history?.teamRecords.find((r) => r.teamId === league.userTeamId);
  if (history && rec) {
    meta.record = { wins: rec.wins, losses: rec.losses, season: history.season };
  }
}
