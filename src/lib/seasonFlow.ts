/**
 * 賽季流程狀態機（階段 3：賽季流程＋日期推進）
 * ============================================================
 * 寫回風格：與 season.ts 的純函式風格不同，本模組的推進函式
 * （advanceDay／advanceWeek／advanceToDate／advanceToNextEvent／
 * advanceToSeasonEnd）直接在 league 上寫回：currentDate、phase、
 * games（打完的比賽）、season.standings 與各隊 wins／losses 快取。
 * 原因是流程推進本身就是狀態轉換，呼叫端（UI／存檔層）推進後直接存檔即可；
 * 需要純函式行為時，先 structuredClone(league) 再推進。
 * 例行賽比賽本身仍由 season.ts 的 simulateDay 產生（不直接改 league，
 * 由本模組經 applySimulatedGames 寫回）；附加賽／季後賽比賽只由
 * 季後賽模組（經 PlayoffRunner 注入）產生，本模組絕不自行模擬。
 *
 * 階段（phase）判定：derivePhase(league) 以 currentDate＋賽程＋已存 phase
 * 推導，推進函式每走一天就同步一次 league.season.phase。例行賽期間
 * 完全由日期決定（開幕／交易截止日／明星賽週／季末）；例行賽結束後
 * 依附加賽／季後賽比賽的存在與狀態判斷（見 derivePhase 註解）。
 *
 * 季後賽接線（階段 3 已整合）：src/lib/playoffs.ts 由另一位同事平行撰寫，
 * 本模組不直接 import 它，改接受 PlayoffRunner 注入（見下方介面，
 * 對應 playoffs.ts 約定的 simulatePlayIn／simulateSeries／simulatePlayoffs，
 * 外加逐輪執行的 createBracket／runBracketRound）。
 * runner 為 null 時，推進到附加賽／季後賽階段即暫停並回報
 * waitingForPlayoffs，不會假裝打完。runPostseasonStage 在季後賽階段
 * 逐輪執行（每呼叫一次打一輪，輪間暫停 pauseReason='playoffRound'，
 * 讓玩家調輪替後再呼叫下一輪；runner 未提供逐輪介面時退回一次跑完整個 bracket）。
 *
 * 尚未實作的流程點（只做標記，不擋流程）：
 * - 交易截止日：推進到截止日前一天自動暫停（pauseReason='tradeDeadlineReminder'，
 *   預設開啟；設 stopOnTradeDeadlineReminder=false 可改回只提醒不暫停），
 *   讓玩家在截止日前調整；交易系統本身是階段 5，全階段顯示為鎖定。
 * - 頒獎典禮：獎項由 awards.ts 依本季數據評選（13 張票選單），總冠軍出爐後
 *   phase 進到 awards，由呼叫端在玩家確認後呼叫 enterOffseason 進入休賽期。
 * - 簡化版簽約已由階段 4 取代：自由球員簽約走 freeAgency.ts 的正式流程
 *   （報價、談判、cap hold、例外檢查），seasonFlow 的 signFreeAgent 動作
 *   不再是簡化版標籤；休賽期開放簽約，季後賽期間暫停。
 * - 休賽期步驟（offseasonSteps）：合約到期與自由球員兩步由 offseason.ts
 *   的進度決定狀態（未開始 locked／進行中 current／完成 done），
 *   選秀與成長老化仍是階段 6／7，維持 locked。
 * - 休賽期暫停點：玩家球隊有未決定的到期球員事項或 RFA 配對時，
 *   推進即暫停（pauseReason='offseasonExpiring'／'rfaMatch'），
 *   待玩家決定後再繼續；無待決事項時仍為 offseasonLocked。
 * - 下一季：須由整合層建立新 Season，本模組不開新季。
 */
import type { DecisionEvent, Game, League, Season } from '../types.ts';
import { addDays, applySimulatedGames, simulateDayDetailed } from './season.ts';
import { scheduleDatesForYear } from './schedule.ts';
import type { RotationPlan } from './sim.ts';
import type { Rng } from './rng.ts';
import { enforceOpeningDayRosters, getOffseasonPendingDecisions, getOffseasonProgress, type OpeningDayEnforcementResult } from './offseason.ts';
import { getDraftProgress } from './draft.ts';
import { runDailyTradeDuties, type AiTradeProposalPayload } from './tradeFlow.ts';
import { advanceInjuries, applyGameInjuries, severityZh, teamsPlayedOn, type GameInjury } from './injuries.ts';
import { updateChemistryMonthly, updateMoraleMonthly } from './morale.ts';
import { findPlayer } from './personnelUtil.ts';
import {
  pausingDecisionEvents, pauseEnabledFor, pendingDecisionEvents, queueInjuryDecision,
} from './events.ts';

export type SeasonPhase = Season['phase'];

// ------------------------------------------------------------------ 流程階段

export type FlowStageId =
  | 'preseason' | 'regular' | 'tradeDeadline' | 'allStar' | 'regularLate'
  | 'playIn' | 'playoffs' | 'finals' | 'awards' | 'offseason' | 'nextSeason';

export interface FlowStageDef {
  id: FlowStageId;
  /** 對應存檔的 Season.phase；regularLate／nextSeason 無專屬 phase，分別對 regular／preseason */
  phase: SeasonPhase;
  labelZh: string;
  description: string;
}

/** 流程依序：季前賽 → 例行賽 → 交易截止日 → 明星賽週末 → 例行賽後段 → 附加賽 → 季後賽 → 總冠軍賽 → 頒獎 → 休賽期 → 下一季 */
export const FLOW_STAGES: FlowStageDef[] = [
  { id: 'preseason', phase: 'preseason', labelZh: '季前賽', description: '開幕前準備期，只做標記，可略過。' },
  { id: 'regular', phase: 'regular', labelZh: '例行賽', description: '82 場例行賽上半季（開幕至明星賽週末前）。' },
  { id: 'tradeDeadline', phase: 'tradeDeadline', labelZh: '交易截止日', description: '交易截止日當天；當天仍可交易，截止日後到總冠軍賽結束前禁止交易（階段 5）。' },
  { id: 'allStar', phase: 'allStar', labelZh: '明星賽週末', description: '明星賽週空檔，無例行賽。' },
  { id: 'regularLate', phase: 'regular', labelZh: '例行賽後段', description: '明星賽週末之後的例行賽。' },
  { id: 'playIn', phase: 'playIn', labelZh: '附加賽', description: '例行賽結束後，各聯盟第 7–10 名打附加賽。' },
  { id: 'playoffs', phase: 'playoffs', labelZh: '季後賽', description: '分區季後賽（第一輪、分區準決賽、分區決賽）。' },
  { id: 'finals', phase: 'finals', labelZh: '總冠軍賽', description: '東西區冠軍爭總冠軍。' },
  { id: 'awards', phase: 'awards', labelZh: '頒獎典禮', description: '總冠軍出爐後頒發獎項；獎項由 awards.ts 依本季數據評選（MVP／ROY／DPOY 等 13 張票選單），等玩家確認後呼叫 enterOffseason 進入休賽期。' },
  { id: 'offseason', phase: 'offseason', labelZh: '休賽期', description: '合約到期與自由球員市場已開放（階段 4）；選秀大會與夏季聯賽已開放（階段 6）；成長老化（階段 7）尚未開放，見休賽期步驟。' },
  { id: 'nextSeason', phase: 'preseason', labelZh: '下一季', description: '開新一季：休賽期完成、開季檢查通過後換季（completeOffseasonAndRollover），由整合層建立新賽季。' },
];

const PHASE_TO_STAGE: Record<SeasonPhase, FlowStageId> = {
  preseason: 'preseason',
  regular: 'regular',
  tradeDeadline: 'tradeDeadline',
  allStar: 'allStar',
  playIn: 'playIn',
  playoffs: 'playoffs',
  finals: 'finals',
  awards: 'awards',
  offseason: 'offseason',
  // 休賽期子階段（draft／freeAgency／summerLeague）在流程上都屬於休賽期
  draft: 'offseason',
  freeAgency: 'offseason',
  summerLeague: 'offseason',
};

// ------------------------------------------------------------------ 輪次標籤

/** 季後賽輪次字串 → 繁體中文標籤；未知字串原樣回傳（季後賽模組的輪次命名以整合時為準） */
export function roundLabelZh(round: string | null): string {
  if (!round) return '季後賽';
  const key = round.toLowerCase().replace(/[\s_-]/g, '');
  switch (key) {
    case 'firstround': case 'round1': case 'r1': return '季後賽第一輪';
    case 'semifinals': case 'conferencesemifinals': case 'conferencesemis': case 'round2': case 'r2': return '分區準決賽';
    case 'conferencefinals': case 'round3': case 'r3': return '分區決賽';
    case 'finals': case 'final': case 'nbafinals': return '總冠軍賽';
    default: return round;
  }
}

function isFinalsRound(round: string | null): boolean {
  if (!round) return false;
  const key = round.toLowerCase().replace(/[\s_-]/g, '');
  return key === 'finals' || key === 'final' || key === 'nbafinals';
}

// ------------------------------------------------------------------ 階段推導

/**
 * 由 currentDate＋賽程＋已存 phase 推導目前階段。
 * 例行賽期間完全由日期決定；例行賽結束後：
 * - 有未打的附加賽 → playIn；有未打的季後賽 → playoffs（全為總冠軍賽則 finals）
 * - 季後賽全打完 → awards（已存 offseason 優先，代表玩家已看完頒獎進入休賽期）
 * - 附加賽打完、季後賽尚未產生 → playoffs（等季後賽模組）
 * - 附加賽／季後賽一場都還沒有 → playIn（下一站就是附加賽）
 */
export function derivePhase(league: League): SeasonPhase {
  const s = scheduleDatesForYear(league.currentSeason);
  const date = league.season.currentDate;
  const games = league.games;
  if (date < s.seasonStart) return 'preseason';
  if (date === s.tradeDeadline) return 'tradeDeadline';
  if (date >= s.allStarBreakStart && date <= s.allStarBreakEnd) return 'allStar';
  if (date <= s.seasonEnd) return 'regular';
  // 例行賽結束後
  const unplayedPlayIn = games.filter((g) => g.isPlayIn && g.status !== 'final');
  if (unplayedPlayIn.length > 0) return 'playIn';
  const unplayedPlayoff = games.filter((g) => g.isPlayoff && g.status !== 'final');
  if (unplayedPlayoff.length > 0) {
    return unplayedPlayoff.every((g) => isFinalsRound(g.playoffRound)) ? 'finals' : 'playoffs';
  }
  // 逐輪執行中（下一輪比賽尚未產生）：仍在季後賽，不可誤判為頒獎
  // （見 runPostseasonStage 的 inProgressBrackets；總冠軍賽打完後 complete=true，即走下方頒獎分支）
  const prog = inProgressBrackets.get(league);
  if (prog && !prog.complete) {
    return prog.roundIndex >= PLAYOFF_ROUNDS.length - 1 ? 'finals' : 'playoffs';
  }
  const stored = league.season.phase;
  if (stored === 'offseason' || stored === 'draft' || stored === 'freeAgency' || stored === 'summerLeague') return 'offseason';
  if (stored === 'awards') return 'awards';
  if (games.some((g) => g.isPlayoff)) return 'awards'; // 季後賽全打完
  if (games.some((g) => g.isPlayIn)) return 'playoffs'; // 附加賽打完，等季後賽
  return 'playIn'; // 季後賽程尚未產生，下一站是附加賽
}

/** 目前所在的流程階段（regular 依日期拆為例行賽／例行賽後段） */
export function currentStageId(league: League): FlowStageId {
  const phase = derivePhase(league);
  if (phase === 'regular') {
    return league.season.currentDate > scheduleDatesForYear(league.currentSeason).allStarBreakEnd ? 'regularLate' : 'regular';
  }
  return PHASE_TO_STAGE[phase];
}

function syncPhase(league: League): void {
  league.season.phase = derivePhase(league);
}

export interface FlowStageStatus {
  id: FlowStageId;
  labelZh: string;
  status: 'done' | 'current' | 'upcoming';
}

/** 全部流程階段＋狀態（done／current／upcoming），依 FLOW_STAGES 順序 */
export function getFlowStages(league: League): FlowStageStatus[] {
  const cur = currentStageId(league);
  const curIdx = FLOW_STAGES.findIndex((s) => s.id === cur);
  return FLOW_STAGES.map((s, i) => ({
    id: s.id,
    labelZh: s.labelZh,
    status: i < curIdx ? 'done' : i === curIdx ? 'current' : 'upcoming',
  }));
}

// ------------------------------------------------------------------ 下一個事件

export interface NextEvent {
  date: string; /** YYYY-MM-DD */
  name: string; /** 例：「明星賽週末 2027-02-12」中的事件名（不含日期） */
}

/**
 * 下一個事件（取日期最早者）。
 * strictlyAfter 為 true 時只取今天之後的事件（advanceToNextEvent 用）；
 * 為 false 時今天的事件也算（getPhaseInfo 用：今天就是交易截止日，下一件事就是它）。
 * 頒獎／休賽期沒有固定日期事件 → 回傳 null。
 */
export function getNextEvent(league: League, strictlyAfter = false): NextEvent | null {
  const s = scheduleDatesForYear(league.currentSeason);
  const date = league.season.currentDate;
  const after = (d: string): boolean => (strictlyAfter ? d > date : d >= date);
  const cands: NextEvent[] = [];
  if (after(s.seasonStart)) cands.push({ date: s.seasonStart, name: '例行賽開幕' });
  if (after(s.tradeDeadline)) cands.push({ date: s.tradeDeadline, name: '交易截止日' });
  if (after(s.allStarBreakStart)) cands.push({ date: s.allStarBreakStart, name: '明星賽週末' });
  if (after(s.seasonEnd)) cands.push({ date: s.seasonEnd, name: '例行賽最後一天' });
  const firstUnplayed = (pred: (g: Game) => boolean): Game | null => {
    const list = league.games.filter((g) => g.status !== 'final' && pred(g));
    if (list.length === 0) return null;
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return list[0];
  };
  const pi = firstUnplayed((g) => g.isPlayIn);
  if (pi && after(pi.date)) cands.push({ date: pi.date, name: '附加賽開打' });
  const po = firstUnplayed((g) => g.isPlayoff);
  if (po && after(po.date)) cands.push({ date: po.date, name: `${roundLabelZh(po.playoffRound)}開打` });
  if (cands.length === 0) return null;
  cands.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return cands[0];
}

/** 指定日期當天是否有里程碑事件（advance 函式用來填 reachedEvent） */
function milestoneOnDate(league: League, date: string): NextEvent | null {
  const s = scheduleDatesForYear(league.currentSeason);
  if (date === s.seasonStart) return { date, name: '例行賽開幕' };
  if (date === s.tradeDeadline) return { date, name: '交易截止日' };
  if (date === s.allStarBreakStart) return { date, name: '明星賽週末' };
  if (date === s.seasonEnd) return { date, name: '例行賽最後一天' };
  const pi = league.games.find((g) => g.isPlayIn && g.status !== 'final' && g.date === date);
  if (pi) return { date, name: '附加賽開打' };
  const po = league.games.find((g) => g.isPlayoff && g.status !== 'final' && g.date === date);
  if (po) return { date, name: `${roundLabelZh(po.playoffRound)}開打` };
  return null;
}

// ------------------------------------------------------------------ 各階段可做／不可做

export type FlowActionId =
  | 'editRegularRotation' | 'editPlayoffRotation' | 'editTactics'
  | 'signFreeAgent' | 'trade' | 'simulate'
  | 'viewStandings' | 'viewAwards' | 'viewOffseasonSteps';

export interface FlowAction {
  id: FlowActionId;
  labelZh: string;
  /** 不可做時的原因；可做時為 undefined */
  reason?: string;
}

const ACTION_LABELS: Record<FlowActionId, string> = {
  editRegularRotation: '調整例行賽輪替',
  editPlayoffRotation: '調整季後賽輪替',
  editTactics: '調整戰術',
  signFreeAgent: '簽自由球員',
  trade: '交易',
  simulate: '推進模擬',
  viewStandings: '查看排名',
  viewAwards: '查看頒獎',
  viewOffseasonSteps: '查看休賽期步驟',
};

function action(id: FlowActionId, reason?: string): FlowAction {
  return reason ? { id, labelZh: ACTION_LABELS[id], reason } : { id, labelZh: ACTION_LABELS[id] };
}

const TRADE_LOCKED = '此階段不開放交易（交易截止日已過或季後賽／頒獎期間）';
const AWARDS_NOT_READY = '賽季尚未結束，獎項未定';
const OFFSEASON_NOT_STARTED = '休賽期尚未開始';

/**
 * 各階段可做／不可做操作（階段 3 流程規則）：
 * - 例行賽輪替只在季前賽～例行賽後段可改；附加賽起鎖定。
 * - 季後賽輪替只在附加賽～總冠軍賽可改；其餘階段（例行賽尚未結束／季後賽已結束）不可改。
 * - 交易全階段鎖定（階段 5 才開）；戰術、推進模擬、查看排名全階段可做。
 * - 自由球員簽約走階段 4 正式流程（freeAgency.ts）：季前賽～例行賽後段可簽約；
 *   季後賽期間暫停，休賽期改走自由球員市場。
 * - 頒獎、休賽期步驟分別在頒獎／休賽期階段才可查看。
 */
export function actionsForStage(stage: FlowStageId): { allowed: FlowAction[]; blocked: FlowAction[] } {
  switch (stage) {
    case 'preseason':
    case 'regular':
    case 'tradeDeadline':
    case 'allStar':
    case 'regularLate':
      return {
        allowed: [
          action('editRegularRotation'),
          action('editTactics'),
          action('signFreeAgent'),
          action('trade'),
          action('simulate'),
          action('viewStandings'),
        ],
        blocked: [
          action('editPlayoffRotation', '季後賽尚未開打'),
          action('viewAwards', AWARDS_NOT_READY),
          action('viewOffseasonSteps', OFFSEASON_NOT_STARTED),
        ],
      };
    case 'playIn':
    case 'playoffs':
    case 'finals':
      return {
        allowed: [
          action('editPlayoffRotation'),
          action('editTactics'),
          action('simulate'),
          action('viewStandings'),
        ],
        blocked: [
          action('editRegularRotation', '例行賽已結束，例行賽輪替已鎖定'),
          action('signFreeAgent', '季後賽期間暫停簽約；自由球員市場於休賽期開放（階段 4）'),
          action('trade', TRADE_LOCKED),
          action('viewAwards', AWARDS_NOT_READY),
          action('viewOffseasonSteps', OFFSEASON_NOT_STARTED),
        ],
      };
    case 'awards':
    case 'nextSeason':
      return {
        allowed: [
          action('editTactics'),
          action('simulate'),
          action('viewStandings'),
          action('viewAwards'),
          action('viewOffseasonSteps'),
        ],
        blocked: [
          action('editRegularRotation', '例行賽已結束，例行賽輪替已鎖定'),
          action('editPlayoffRotation', '季後賽已結束，季後賽輪替已鎖定'),
          action('signFreeAgent', '自由球員市場（階段 4）尚未開放'),
          action('trade', TRADE_LOCKED),
        ],
      };
    case 'offseason':
      // 休賽期：自由球員市場開放（階段 4），可簽自由球員；交易亦開放（階段 5）
      return {
        allowed: [
          action('editTactics'),
          action('signFreeAgent'),
          action('trade'),
          action('simulate'),
          action('viewStandings'),
          action('viewAwards'),
          action('viewOffseasonSteps'),
        ],
        blocked: [
          action('editRegularRotation', '例行賽已結束，例行賽輪替已鎖定'),
          action('editPlayoffRotation', '季後賽已結束，季後賽輪替已鎖定'),
        ],
      };
  }
}

export interface PhaseInfo {
  date: string;
  phase: SeasonPhase;
  stageId: FlowStageId;
  labelZh: string;
  nextEvent: NextEvent | null;
  allowedActions: FlowAction[];
  blockedActions: FlowAction[];
}

/** 狀態查詢：目前日期、所在階段（繁中標籤）、下一個事件、可做／不可做操作 */
export function getPhaseInfo(league: League): PhaseInfo {
  const stageId = currentStageId(league);
  const { allowed, blocked } = actionsForStage(stageId);
  return {
    date: league.season.currentDate,
    phase: derivePhase(league),
    stageId,
    labelZh: FLOW_STAGES.find((s) => s.id === stageId)!.labelZh,
    nextEvent: getNextEvent(league),
    allowedActions: allowed,
    blockedActions: blocked,
  };
}

// ------------------------------------------------------------------ 休賽期步驟

export interface OffseasonStep {
  id: string;
  name: string;
  /** 所屬實作階段（階段 4／6／7） */
  stage: number;
  status: 'done' | 'current' | 'locked';
  note: string;
}

/**
 * 休賽期步驟（依序）：合約到期 → 選秀前 → 選秀大會 → 夏季聯賽 → 自由球員 →
 * 成長老化結算。
 * 階段 4 已開放合約到期與自由球員：狀態由 offseason.ts 的進度決定
 * （未開始 locked／進行中 current／完成 done）；階段 6 已開放選秀前／
 * 選秀大會／夏季聯賽（狀態由 draft.ts 的 getDraftProgress 決定）；
 * 成長老化（階段 7）仍維持 locked。
 * 未開始過休賽期流程的聯盟維持舊行為：階段 4 步驟 locked、選秀步驟 locked。
 */
export function offseasonSteps(league: League): OffseasonStep[] {
  const steps: Array<{ id: string; name: string; stage: number }> = [
    { id: 'contractsExpire', name: '合約到期', stage: 4 },
    { id: 'preDraft', name: '選秀前', stage: 6 },
    { id: 'draft', name: '選秀大會', stage: 6 },
    { id: 'summerLeague', name: '夏季聯賽', stage: 6 },
    { id: 'freeAgency', name: '自由球員', stage: 4 },
    { id: 'growthAging', name: '成長老化結算', stage: 7 },
  ];
  const progress = getOffseasonProgress(league);
  const draft = getDraftProgress(league);
  return steps.map((s) => {
    if (s.stage === 7) {
      return { ...s, status: 'locked' as const, note: `尚未開放（階段 ${s.stage}）` };
    }
    if (s.id === 'preDraft') {
      if (draft.stage === 'none') {
        return { ...s, status: 'locked' as const, note: '尚未開始（階段 6 已開放；例行賽結束後生成選秀班）' };
      }
      if (draft.stage === 'preDraft') {
        return { ...s, status: 'current' as const, note: `選秀班已生成（${draft.draftYear} 屆），待樂透抽籤` };
      }
      return { ...s, status: 'done' as const, note: `選秀班已生成（${draft.draftYear} 屆）` };
    }
    if (s.id === 'draft') {
      if (draft.stage === 'none' || draft.stage === 'preDraft') {
        return { ...s, status: 'locked' as const, note: draft.stage === 'none' ? '尚未開始（階段 6 已開放；例行賽結束後生成選秀班）' : '待樂透抽籤後開始' };
      }
      if (draft.stage === 'lottery') {
        return { ...s, status: 'current' as const, note: `樂透已抽出（${draft.draftYear} 屆），待選秀大會開始` };
      }
      if (draft.stage === 'draft') {
        return { ...s, status: 'current' as const, note: `選秀進行中：第 ${draft.currentPick} 順位（${draft.currentTeamId ?? ''}），已選 ${draft.picksDone}/${draft.picksTotal}` };
      }
      return { ...s, status: 'done' as const, note: `選秀大會已完成（${draft.draftYear} 屆）` };
    }
    if (s.id === 'summerLeague') {
      if (draft.stage === 'summerLeague') {
        return { ...s, status: 'current' as const, note: `夏季聯賽進行中（${draft.draftYear} 屆）` };
      }
      if (draft.stage === 'done') {
        return { ...s, status: 'done' as const, note: `夏季聯賽已完成（${draft.draftYear} 屆）` };
      }
      return { ...s, status: 'locked' as const, note: '待選秀大會完成後開始' };
    }
    if (!progress.started) {
      return { ...s, status: 'locked' as const, note: '尚未開始（階段 4 已開放）' };
    }
    if (s.id === 'contractsExpire') {
      return progress.contractsDone
        ? { ...s, status: 'done' as const, note: '合約到期已處理完畢' }
        : { ...s, status: 'current' as const, note: '合約到期處理中：請決定自家到期球員去留' };
    }
    // freeAgency
    if (progress.freeAgencyDone) {
      return { ...s, status: 'done' as const, note: '自由球員市場已結束' };
    }
    return progress.contractsDone
      ? { ...s, status: 'current' as const, note: '自由球員市場進行中' }
      : { ...s, status: 'locked' as const, note: '請先完成合約到期處理' };
  });
}

// ------------------------------------------------------------------ 日期推進

export type PauseReason =
  | 'playIn' // 附加賽開打前暫停（讓玩家調輪替）
  | 'playoffRound' // 季後賽每輪開打前暫停（讓玩家調輪替）
  | 'tradeDeadlineReminder' // 交易截止日前一天自動暫停（預設；stopOnTradeDeadlineReminder=false 時只提醒不暫停）
  | 'aiTradeProposal' // AI 主動向玩家隊提案：自動暫停讓玩家決定（階段 5）
  | 'seasonEnd' // 例行賽結束
  | 'waitingForPlayoffs' // 例行賽結束、季後賽程尚未產生（等待季後賽模組接線）
  | 'awards' // 頒獎階段：等待玩家確認後呼叫 enterOffseason 進入休賽期
  | 'offseasonExpiring' // 休賽期：玩家球隊有未決定的到期球員事項
  | 'rfaMatch' // 休賽期：玩家球隊的 RFA 收到別隊報價單，待決定配對與否
  | 'injury' // 階段 7：玩家球隊有人受傷（比賽中受傷或復發），自動暫停通知
  | 'decisionEvent' // 階段 9：新的需決策事件（合約到期／要求交易／要求上場時間等，依 eventSettings）
  | 'offseasonLocked'; // 已進入休賽期：自動推進在此停止，請由休賽期流程繼續（階段 4）

export interface AdvanceOptions {
  /** 推進中呼叫；回傳 true 即停止（stoppedEarly），每天推進前檢查一次 */
  shouldStop?: () => boolean;
  /**
   * 預設 true：推進到交易截止日前一天自動暫停（pauseReason='tradeDeadlineReminder'，
   * 當天比賽已打完、狀態停在當天結束，之後繼續推進即可）；
   * 設為 false 時只提醒（reminder='tradeDeadlineTomorrow'）、比賽照打不暫停。
   */
  stopOnTradeDeadlineReminder?: boolean;
  /**
   * 階段 5：開啟 AI 交易流程（預設 false，現有測試與 UI 流程不受影響）：
   * 每日讓渡結算（無論是否開啟都跑——季中 UI 裁員進讓渡名單者亦須結算，
   * 無讓渡條目時為空操作）＋定期 AI 對 AI 交易掃描＋AI 主動向玩家隊提案
   * （有提案時自動暫停，pauseReason='aiTradeProposal'，提案附於
   * AdvanceResult.aiTradeProposal）。連跑腳本與交易開啟的 UI 流程傳 true。
   */
  enableAiTrades?: boolean;
  /**
   * 階段 7：玩家球隊有人受傷時自動暫停（pauseReason='injury'，預設 true）；
   * 設為 false 時只把傷病寫入球員與通知列表、不暫停（連跑腳本用）。
   */
  pauseOnInjury?: boolean;
}

export interface AdvanceResult {
  /** 本次推進打完的比賽（已寫回 league.games） */
  played: Game[];
  /** 是否因 shouldStop 回呼而提早停止 */
  stoppedEarly: boolean;
  /** 推進結束時所在的日期（YYYY-MM-DD；正常完成時＝推進到的日期，暫停時＝停下的日期） */
  pausedAt: string;
  /** 暫停原因；null＝正常完成請求的推進範圍、未暫停 */
  pauseReason: PauseReason | null;
  /** 暫停原因的中文說明；未暫停時為 null */
  pauseDetail: string | null;
  /** 交易截止日提醒：推進到截止日前一天時為 'tradeDeadlineTomorrow'，其餘為 null（提醒本身不暫停比賽；暫停由 stopOnTradeDeadlineReminder 預設開啟，見 pauseReason） */
  reminder: 'tradeDeadlineTomorrow' | null;
  /** 本次推進到達（或剛停在其前）的里程碑事件；沒有時為 null */
  reachedEvent: NextEvent | null;
  /** 推進後的階段 */
  phase: SeasonPhase;
  /** 階段 5：本日 AI 主動向玩家隊的提案（無提案時為 null；有提案時
   * pauseReason='aiTradeProposal'，流程自動暫停等玩家決定）。 */
  aiTradeProposal: AiTradeProposalPayload | null;
  /** 階段 5：本日定期掃描執行的 AI 對 AI 交易筆數（未到掃描間隔時為 0）。 */
  aiTradesExecuted: number;
  /** 階段 5 修正回合：本日為開幕日（例行賽第一天）時，開季強制裁員的結果
   * （超編球隊裁回 15 人；非開幕日或名單已合法時為 null）。 */
  openingDayTrim?: OpeningDayEnforcementResult | null;
  /** 階段 9：本次推進新建的待處理決策事件（無新事件時為空陣列）。
   * 是否暫停依 league.eventSettings；關閉暫停的類型仍會出現在此清單。 */
  decisionEvents: DecisionEvent[];
}

interface BoundaryHit {
  pauseReason: PauseReason;
  pauseDetail: string;
}

/**
 * 附加賽／季後賽開打前的暫停檢查。
 * - 有未打的附加賽／季後賽比賽且日期已到（<= currentDate）：直接暫停（請先執行季後賽步驟）。
 * - 下一天（nextDate）就是某輪第一場，且該輪尚無已打比賽：暫停，讓玩家先調輪替。
 * 回傳 null＝沒有暫停點，可繼續推進。
 */
function checkPostseasonBoundary(league: League, currentDate: string, nextDate: string): BoundaryHit | null {
  const unplayed = (pred: (g: Game) => boolean): Game[] =>
    league.games.filter((g) => g.status !== 'final' && pred(g));
  const overduePlayIn = unplayed((g) => g.isPlayIn).filter((g) => g.date <= currentDate);
  if (overduePlayIn.length > 0) {
    return {
      pauseReason: 'playIn',
      pauseDetail: `附加賽有 ${overduePlayIn.length} 場未打（日期已到 ${overduePlayIn[0].date}），請先執行季後賽步驟`,
    };
  }
  const overduePlayoff = unplayed((g) => g.isPlayoff).filter((g) => g.date <= currentDate);
  if (overduePlayoff.length > 0) {
    return {
      pauseReason: 'playoffRound',
      pauseDetail: `${roundLabelZh(overduePlayoff[0].playoffRound)}有 ${overduePlayoff.length} 場未打（日期已到 ${overduePlayoff[0].date}），請先執行季後賽步驟`,
    };
  }
  const piNext = unplayed((g) => g.isPlayIn).filter((g) => g.date === nextDate);
  if (piNext.length > 0) {
    return {
      pauseReason: 'playIn',
      pauseDetail: `附加賽將於 ${nextDate} 開打（${piNext.length} 場），先暫停讓玩家調整季後賽輪替`,
    };
  }
  const poNext = unplayed((g) => g.isPlayoff).filter((g) => g.date === nextDate);
  const rounds = [...new Set(poNext.map((g) => g.playoffRound))];
  for (const round of rounds) {
    const started = league.games.some(
      (g) => g.isPlayoff && g.playoffRound === round && g.status === 'final',
    );
    if (!started) {
      return {
        pauseReason: 'playoffRound',
        pauseDetail: `${roundLabelZh(round)}將於 ${nextDate} 開打，先暫停讓玩家調整季後賽輪替`,
      };
    }
  }
  return null;
}

/**
 * 推進一天。直接在 league 上寫回（見檔案開頭說明）。
 * 暫停點（依序檢查）：shouldStop → 休賽期 → 頒獎階段 → 季後賽程未產生 →
 * 附加賽／季後賽輪次開打前 →（交易截止日前一天，預設自動暫停）→ 例行賽最後一天。
 */
export function advanceDay(league: League, rng: Rng, opts: AdvanceOptions = {}): AdvanceResult {
  const finish = (over: Partial<AdvanceResult>): AdvanceResult => ({
    played: [],
    stoppedEarly: false,
    pausedAt: league.season.currentDate,
    pauseReason: null,
    pauseDetail: null,
    reminder: null,
    reachedEvent: null,
    phase: derivePhase(league),
    aiTradeProposal: null,
    aiTradesExecuted: 0,
    decisionEvents: [],
    ...over,
  });

  // 階段 9：推進前先記下既有待處理決策事件——只有「本次新建」且設定為
  // 暫停的事件才會讓推進停下；玩家已看過、選擇繼續的舊事件不重複擋路。
  const preExistingPendingIds = new Set(pendingDecisionEvents(league).map((e) => e.id));

  // 1. 停止回呼（每天推進前檢查）
  if (opts.shouldStop?.()) {
    return finish({ stoppedEarly: true });
  }

  const s = scheduleDatesForYear(league.currentSeason);
  const currentDate = league.season.currentDate;
  const phase = derivePhase(league);

  // 2. 休賽期：有玩家待決事項時暫停（到期球員／RFA 配對），否則不再推進
  if (phase === 'offseason') {
    const pending = getOffseasonPendingDecisions(league);
    if (pending.length > 0) {
      const hasRfa = pending.some((d) => d.kind === 'rfaMatch');
      return finish({
        pauseReason: hasRfa ? 'rfaMatch' : 'offseasonExpiring',
        pauseDetail: `休賽期待決定（${pending.length} 項）：\n${pending.map((d) => `- ${d.description}`).join('\n')}`,
      });
    }
    return finish({
      pauseReason: 'offseasonLocked',
      pauseDetail: '已進入休賽期；請由休賽期流程繼續（合約到期 → 自由球員市場 → 補滿名單 → 開季檢查），完成後即可換季',
    });
  }

  // 3. 頒獎階段：等待玩家確認後呼叫 enterOffseason，不再自動推進
  if (phase === 'awards') {
    return finish({
      pauseReason: 'awards',
      pauseDetail: '頒獎階段：請玩家確認獎項後呼叫 enterOffseason 進入休賽期',
    });
  }

  // 4. 例行賽結束後、季後賽程尚未產生：等季後賽模組接線（不推進空日子）
  if (currentDate > s.seasonEnd) {
    const unplayedPost = league.games.filter(
      (g) => (g.isPlayIn || g.isPlayoff) && g.status !== 'final',
    );
    const anyPlayoff = league.games.some((g) => g.isPlayoff);
    // 逐輪執行中、下一輪尚未產生比賽：暫停在輪間，等季後賽步驟（不是等待接線）。
    // 注意：輪間已有打完的季後賽（anyPlayoff 為 true），故此檢查必須在
    // waitingForPlayoffs 之前、且不以 !anyPlayoff 為條件。
    const prog = inProgressBrackets.get(league);
    if (prog && !prog.complete && unplayedPost.length === 0) {
      return finish({
        pauseReason: 'playoffRound',
        pauseDetail: `${roundLabelZh(PLAYOFF_ROUNDS[prog.roundIndex])}尚未開打，請先執行季後賽步驟`,
      });
    }
    if (unplayedPost.length === 0 && !anyPlayoff) {
      return finish({
        pauseReason: 'waitingForPlayoffs',
        pauseDetail: '例行賽已結束，附加賽／季後賽賽程尚未產生，等待季後賽模組接線',
      });
    }
  }

  const nextDate = addDays(currentDate, 1);

  // 5. 附加賽／季後賽輪次開打前：暫停，讓玩家調整季後賽輪替（不推進、不打比賽）
  const boundary = checkPostseasonBoundary(league, currentDate, nextDate);
  if (boundary) {
    return finish({ pauseReason: boundary.pauseReason, pauseDetail: boundary.pauseDetail });
  }

  // 6. 交易截止日提醒＋自動暫停：推進到截止日前一天時提醒（reminder），
  // 預設同時暫停（stopOnTradeDeadlineReminder 預設 true）；當天比賽已打完才停
  let reminder: AdvanceResult['reminder'] = null;
  if (nextDate === addDays(s.tradeDeadline, -1)) {
    reminder = 'tradeDeadlineTomorrow';
  }

  // 7. 推進一天：例行賽期間打當日比賽並寫回；季前賽／空檔日只移動日期
  // 7a. 開季強制裁員（階段 5 修正回合）：開幕日（例行賽第一天）開打前，
  // 每隊標準名單須為 14–15 人——休賽期／季前交易用 21 人上限
  // 把球隊推到 16–17 人、或開局資料本身超編（MIL／LAC 16 人），
  // 若無開季檢查會帶著 16 人打完整季。超編者在此裁回 15 人（走讓渡並立即
  // 結算）；名單已合法時為空操作。本函式只裁員、不動 phase。
  let openingDayTrim: OpeningDayEnforcementResult | null = null;
  if (nextDate === s.seasonStart) {
    openingDayTrim = enforceOpeningDayRosters(league, { date: nextDate, autoUserTeam: true });
  }
  let played: Game[] = [];
  let dayInjuries: GameInjury[] = [];
  if (nextDate >= s.seasonStart && nextDate <= s.seasonEnd) {
    // 階段 7：用詳細版（帶當日比賽傷病清單），供下方 7a2 套用。
    const day = simulateDayDetailed(league, nextDate, rng);
    played = day.played;
    dayInjuries = day.injuries;
  }
  applySimulatedGames(league, played, nextDate);
  syncPhase(league);

  // 7a2. 階段 7 傷病：把本日比賽傷病套用到聯盟球員（玩家隊傷病另見 7d 暫停），
  // 再做每日推進（復出／復發／缺席場數計數；gamesToday 供缺席計數用）。
  const injuryApply = applyGameInjuries(league, dayInjuries, nextDate);
  advanceInjuries(league, nextDate, rng, { gamesToday: teamsPlayedOn(played, nextDate) });

  // 7a3. 階段 8：每月 1 日更新士氣與化學反應（上場時間／角色／戰績／合約
  // 皆以當下狀態計；要求交易與教練不合累積亦在此觸發，見 morale.ts）。
  if (nextDate.endsWith('-01') && nextDate >= s.seasonStart && nextDate <= s.seasonEnd) {
    updateMoraleMonthly(league);
    updateChemistryMonthly(league);
  }

  // 7b. 每日交易流程工作（階段 5）：讓渡每日結算（無讓渡條目時為空操作）
  // ＋定期 AI 交易掃描＋AI 主動向玩家隊提案（opts.enableAiTrades 時）。
  // 在當天比賽寫回後執行——交易／認領會影響之後幾天的比賽名單。
  const duties = runDailyTradeDuties(league, nextDate, rng, { enableAiTrades: opts.enableAiTrades });
  const aiTradesExecuted = duties.trades?.executed.length ?? 0;

  // 階段 9：自家球隊傷病整合進決策佇列（附傷勢與預估回歸日；是否暫停
  // 依 opts.pauseOnInjury／eventSettings，事件本身永遠入列）。
  for (const gi of injuryApply.userTeamInjuries) {
    queueInjuryDecision(league, {
      date: nextDate,
      season: league.currentSeason,
      teamId: league.userTeamId,
      playerId: gi.playerId,
      injuryName: gi.injury.injuryName,
      severity: gi.injury.severity,
      expectedReturnOn: gi.injury.expectedReturnOn,
    });
  }
  const newDecisionEvents = pendingDecisionEvents(league)
    .filter((e) => !preExistingPendingIds.has(e.id));
  const newPausingEvents = newDecisionEvents.filter((e) => pauseEnabledFor(league, e.kind));

  const result = finish({
    played,
    reminder,
    reachedEvent: milestoneOnDate(league, nextDate),
    aiTradeProposal: duties.proposal,
    aiTradesExecuted,
    openingDayTrim,
    decisionEvents: newDecisionEvents,
  });

  // 7c. AI 主動提案：自動暫停讓玩家決定（優先於截止日提醒與賽季結束暫停——
  // 提案已寫入提案紀錄、30 天內不會重提，若被其他暫停蓋掉玩家就看不到；
  // 截止日提醒仍保留在 result.reminder，賽季結束則在玩家決定後下一日
  // 以 waitingForPlayoffs 暫停接住）。
  if (duties.proposal && pauseEnabledFor(league, 'aiTradeProposal')) {
    const extra = reminder ? '（提醒：明天是交易截止日）' : '';
    return {
      ...result,
      pauseReason: 'aiTradeProposal',
      pauseDetail: `${duties.proposal.fromTeamId} 向你提議交易：${duties.proposal.explanation}（${duties.proposal.reasonText}）${extra}`,
    };
  }

  // 7d. 階段 7：玩家球隊本日有人受傷 → 自動暫停並通知（預設開啟；
  // pauseOnInjury=false 時只寫入不暫停）。通知含傷病名稱與預計復出日。
  // 優先順序在 AI 提案之後、交易截止日提醒之前：受傷是當天發生的事，
  // 截止日提醒仍保留在 result.reminder。
  if (injuryApply.userTeamInjuries.length > 0 && (opts.pauseOnInjury ?? pauseEnabledFor(league, 'injury'))) {
    const lines = injuryApply.userTeamInjuries.map((gi) => {
      const p = findPlayer(league, gi.playerId);
      const expected = gi.injury.expectedReturnOn ?? '整季報銷';
      return `- ${p?.name ?? gi.playerId}：${gi.injury.injuryName}（${severityZh(gi.injury.severity)}），預計 ${expected} 復出`;
    });
    return {
      ...result,
      pauseReason: 'injury',
      pauseDetail: `你的球隊有人受傷：\n${lines.join('\n')}`,
    };
  }

  // 7e. 階段 9：其他新建的需決策事件（合約即將到期／要求交易／要求更多
  // 上場時間）依 eventSettings 暫停；設定關閉者不暫停、事件仍在佇列。
  const otherPausing = newPausingEvents.filter(
    (e) => e.kind !== 'aiTradeProposal' && e.kind !== 'injury',
  );
  if (otherPausing.length > 0) {
    return {
      ...result,
      pauseReason: 'decisionEvent',
      pauseDetail: otherPausing.map((e) => `- ${e.title}：${e.detail}`).join('\n'),
    };
  }

  // 8. 交易截止日自動暫停（預設開啟）：比賽照打，但推進到此為止
  if (reminder && (opts.stopOnTradeDeadlineReminder ?? true)) {
    return {
      ...result,
      pauseReason: 'tradeDeadlineReminder',
      pauseDetail: `明天（${s.tradeDeadline}）是交易截止日`,
    };
  }

  // 9. 賽季結束：例行賽最後一天打完即暫停
  if (nextDate === s.seasonEnd) {
    return {
      ...result,
      pauseReason: 'seasonEnd',
      pauseDetail: '例行賽結束（82 場打完），下一站是附加賽',
    };
  }

  return result;
}

interface LoopOutcome {
  played: Game[];
  stoppedEarly: boolean;
  pauseReason: PauseReason | null;
  pauseDetail: string | null;
  reminder: AdvanceResult['reminder'];
  aiTradeProposal: AiTradeProposalPayload | null;
  aiTradesExecuted: number;
  openingDayTrim?: OpeningDayEnforcementResult | null;
  decisionEvents?: DecisionEvent[];
}

/** 共用推進迴圈：每天呼叫 advanceDay，直到 shouldContinue 為 false、shouldStop 或暫停點 */
function advanceLoop(
  league: League,
  rng: Rng,
  opts: AdvanceOptions,
  shouldContinue: () => boolean,
): LoopOutcome {
  const played: Game[] = [];
  let stoppedEarly = false;
  let pauseReason: PauseReason | null = null;
  let pauseDetail: string | null = null;
  let reminder: AdvanceResult['reminder'] = null;
  let aiTradeProposal: AiTradeProposalPayload | null = null;
  let aiTradesExecuted = 0;
  let openingDayTrim: OpeningDayEnforcementResult | null = null;
  const decisionEvents: DecisionEvent[] = [];
  while (shouldContinue()) {
    const r = advanceDay(league, rng, opts);
    played.push(...r.played);
    if (r.reminder) reminder = r.reminder;
    aiTradesExecuted += r.aiTradesExecuted;
    if (r.aiTradeProposal) aiTradeProposal = r.aiTradeProposal;
    if (r.openingDayTrim) openingDayTrim = r.openingDayTrim;
    decisionEvents.push(...(r.decisionEvents ?? []));
    if (r.stoppedEarly) {
      stoppedEarly = true;
      break;
    }
    if (r.pauseReason) {
      pauseReason = r.pauseReason;
      pauseDetail = r.pauseDetail;
      break;
    }
  }
  return { played, stoppedEarly, pauseReason, pauseDetail, reminder, aiTradeProposal, aiTradesExecuted, openingDayTrim, decisionEvents };
}

function packResult(league: League, outcome: LoopOutcome, reachedEvent: NextEvent | null): AdvanceResult {
  return {
    played: outcome.played,
    stoppedEarly: outcome.stoppedEarly,
    pausedAt: league.season.currentDate,
    pauseReason: outcome.pauseReason,
    pauseDetail: outcome.pauseDetail,
    reminder: outcome.reminder,
    reachedEvent,
    phase: derivePhase(league),
    aiTradeProposal: outcome.aiTradeProposal,
    aiTradesExecuted: outcome.aiTradesExecuted,
    openingDayTrim: outcome.openingDayTrim ?? null,
    decisionEvents: outcome.decisionEvents ?? [],
  };
}

/** 推進一週（最多 7 天，遇到暫停點或 shouldStop 即停） */
export function advanceWeek(league: League, rng: Rng, opts: AdvanceOptions = {}): AdvanceResult {
  let days = 0;
  const outcome = advanceLoop(league, rng, opts, () => days++ < 7);
  return packResult(league, outcome, milestoneOnDate(league, league.season.currentDate));
}

/** 推進到指定日期（含當天比賽；目標日期已過則不推進） */
export function advanceToDate(
  league: League,
  targetDate: string,
  rng: Rng,
  opts: AdvanceOptions = {},
): AdvanceResult {
  const outcome = advanceLoop(league, rng, opts, () => league.season.currentDate < targetDate);
  return packResult(league, outcome, milestoneOnDate(league, league.season.currentDate));
}

/**
 * 推進到下一個事件（開幕／交易截止日／明星賽週末／例行賽最後一天／
 * 附加賽開打／季後賽輪次開打）。停在事件當天，或停在事件前的暫停點
 * （交易截止日前一天自動暫停、例行賽結束、附加賽／季後賽輪次開打前）。
 * 沒有下一個事件時（頒獎／休賽期／季後賽程未產生）直接回報對應的暫停原因。
 */
export function advanceToNextEvent(league: League, rng: Rng, opts: AdvanceOptions = {}): AdvanceResult {
  const target = getNextEvent(league, true); // 嚴格在今天之後的下一個事件
  if (!target) {
    const phase = derivePhase(league);
    if (phase === 'offseason') {
      return packResult(
        league,
        { played: [], stoppedEarly: false, pauseReason: 'offseasonLocked', pauseDetail: '已進入休賽期；請由休賽期流程繼續（合約到期 → 自由球員市場 → 補滿名單 → 開季檢查），完成後即可換季', reminder: null, aiTradeProposal: null, aiTradesExecuted: 0 },
        null,
      );
    }
    if (phase === 'awards') {
      return packResult(
        league,
        { played: [], stoppedEarly: false, pauseReason: 'awards', pauseDetail: '頒獎階段：請玩家確認獎項後呼叫 enterOffseason 進入休賽期', reminder: null, aiTradeProposal: null, aiTradesExecuted: 0 },
        null,
      );
    }
    return packResult(
      league,
      { played: [], stoppedEarly: false, pauseReason: 'waitingForPlayoffs', pauseDetail: '沒有下一個事件：季後賽賽程尚未產生，等待季後賽模組接線', reminder: null, aiTradeProposal: null, aiTradesExecuted: 0 },
      null,
    );
  }
  const outcome = advanceLoop(league, rng, opts, () => league.season.currentDate < target.date);
  // reachedEvent＝本次推進瞄準的事件（停在其當天，或停在它前一個暫停點時亦回報該事件）
  return packResult(league, outcome, outcome.stoppedEarly ? null : target);
}


/**
 * 推進到下一個需決策事件（階段 9）：逐日推進，直到出現新的、設定為
 * 暫停的決策事件（AI 提案／傷病／合約到期／要求交易／要求上場時間）
 * 才停下；若先遇到其他暫停點（交易截止日提醒、賽季結束、季後賽輪次等）
 * 則停在該處回報。已有待處理的暫停事件時不推進、直接回報該事件。
 */
export function advanceToNextDecisionEvent(
  league: League,
  rng: Rng,
  opts: AdvanceOptions = {},
): AdvanceResult {
  const already = pausingDecisionEvents(league);
  if (already.length > 0) {
    return packResult(league, {
      played: [], stoppedEarly: false,
      pauseReason: 'decisionEvent',
      pauseDetail: already.map((e) => `- ${e.title}：${e.detail}`).join('\n'),
      reminder: null, aiTradeProposal: null, aiTradesExecuted: 0,
      decisionEvents: already,
    }, null);
  }
  const outcome = advanceLoop(league, rng, opts, () => true);
  return packResult(league, outcome, milestoneOnDate(league, league.season.currentDate));
}

/** 推進到例行賽最後一天並打完當天比賽，停下回報 seasonEnd（已過季末則直接回報）。
 * 注意：預設會先在交易截止日前一天自動暫停（pauseReason='tradeDeadlineReminder'），
 * 須再次呼叫才能繼續推到季末；不想中途停時傳 { stopOnTradeDeadlineReminder: false }。 */
export function advanceToSeasonEnd(league: League, rng: Rng, opts: AdvanceOptions = {}): AdvanceResult {
  const end = scheduleDatesForYear(league.currentSeason).seasonEnd;
  const outcome = advanceLoop(league, rng, opts, () => league.season.currentDate < end);
  if (!outcome.stoppedEarly && !outcome.pauseReason && league.season.currentDate >= end) {
    outcome.pauseReason = 'seasonEnd';
    outcome.pauseDetail = '例行賽結束（82 場打完），下一站是附加賽';
  }
  const reachedEvent =
    league.season.currentDate >= end ? { date: end, name: '例行賽最後一天' } : null;
  return packResult(league, outcome, reachedEvent);
}

/** 頒獎 → 休賽期：由呼叫端在玩家確認獎項後呼叫（獎項由 awards.ts 評選，見 FLOW_STAGES awards 階段說明）。只能在頒獎階段呼叫。 */
export function enterOffseason(league: League): void {
  if (derivePhase(league) !== 'awards') {
    throw new Error(`只能在頒獎階段進入休賽期，目前階段為「${getPhaseInfo(league).labelZh}」`);
  }
  league.season.phase = 'offseason';
}

// ------------------------------------------------------------------ 季後賽執行介面（PlayoffRunner 注入）

/**
 * 季後賽模組接線介面（any-safe 最小介面，對應 playoffs.ts 約定的 export）：
 * - simulatePlayIn(league, rng) → runPlayIn
 * - simulateSeries(league, homeTeamId, awayTeamId, round, rng, opts?) → runSeries
 * - simulatePlayoffs(league, rng) → runPlayoffs
 * 本模組不直接 import playoffs.ts；整合時由呼叫端把 playoffs.ts 的三個
 * 函式包成 PlayoffRunner 傳進來（adapter 約 10 行）。runner 為 null 時，
 * runPostseasonStage 回報 waitingForRunner，不執行任何比賽。
 */
export interface PlayInResult {
  qualifiedTeamIds?: string[];
  eliminatedTeamIds?: string[];
  /** 本步產生的比賽（已打完，status='final'） */
  games?: Game[];
  /** 階段 7：本步產生的傷病（只回傳；runPostseasonStage 以
   * injuries.ts applyGameInjuries 套用到聯盟）。 */
  injuries?: GameInjury[];
}

export interface PlayoffSeries {
  round: string;
  homeTeamId: string;
  awayTeamId: string;
  winnerTeamId?: string | null;
  homeWins?: number;
  awayWins?: number;
  /** 本系列產生的比賽（已打完，status='final'） */
  games?: Game[];
  /** 階段 7：本系列產生的傷病（只回傳；runPostseasonStage 套用到聯盟）。 */
  injuries?: GameInjury[];
}

export interface PlayoffBracket {
  championTeamId?: string | null;
  series?: PlayoffSeries[];
  /** 整個季後賽產生的比賽（已打完，status='final'） */
  games?: Game[];
}

/** 季後賽輪次順序（逐輪執行用；與 playoffs.ts 的 PLAYOFF_ROUNDS 一致） */
export const PLAYOFF_ROUNDS = ['firstRound', 'conferenceSemis', 'conferenceFinals', 'finals'] as const;

/**
 * 進行中的季後賽狀態（逐輪執行用，見 runPostseasonStage）：
 * - playInResult：附加賽結果（runPlayIn 的回傳值原樣保存，供 createBracket
 *   決定第 7／8 種子；直接打季後賽、未經附加賽步驟時為 undefined）。
 * - bracketState：runner.createBracket 回傳的不透明狀態（本模組不解讀，
 *   只負責在輪次之間保存並傳回 runner.runBracketRound）。
 * - roundIndex：下一輪在 PLAYOFF_ROUNDS 中的下標；complete：總冠軍賽是否打完。
 * 狀態存在模組層 WeakMap（以 league 物件為 key），不進 league 存檔：
 * 存檔／讀檔中途跨季後賽輪次時狀態會遺失（讀檔後須重建對戰表），
 * 列為已知限制，階段 4 存檔持久化時再把狀態寫進 league。
 */
interface InProgressBracket {
  playInResult?: PlayInResult;
  bracketState: unknown;
  roundIndex: number;
  complete: boolean;
}

const inProgressBrackets = new WeakMap<League, InProgressBracket>();

export interface PlayoffRunner {
  runPlayIn(league: League, rng: Rng, opts?: Record<string, unknown>): PlayInResult;
  runSeries(
    league: League,
    homeTeamId: string,
    awayTeamId: string,
    round: string,
    rng: Rng,
    opts?: Record<string, unknown>,
  ): PlayoffSeries;
  runPlayoffs(league: League, rng: Rng): PlayoffBracket;
  /**
   * 逐輪執行（可選，見 playoffs.ts createBracket／runBracketRound）：
   * createBracket 只排種子、不打比賽；runBracketRound 打一輪（回傳本輪系列賽）。
   * 兩者皆提供時，runPostseasonStage 每呼叫一次只打一輪，輪間暫停
   * （pauseReason='playoffRound'），讓玩家調輪替後再呼叫下一輪；
   * 只提供 runPlayoffs 時退回舊行為：一次跑完整個 bracket。
   * createBracket 的第二個參數為本模組保存的附加賽結果（PlayInResult 原樣），
   * 真正的 adapter（見 runSeason.ts playoffsRunner）負責把它轉成季後賽模組的形狀。
   */
  createBracket?(league: League, playInResult: PlayInResult | undefined, rng: Rng): unknown;
  runBracketRound?(
    league: League,
    bracketState: unknown,
    round: string,
    rng: Rng,
    opts?: Record<string, unknown>,
  ): PlayoffSeries[];
}

export interface PostseasonStepResult {
  executed: boolean;
  /** 執行前的流程階段 */
  stage: FlowStageId;
  /** runner 為 null、等待季後賽模組接線 */
  waitingForRunner: boolean;
  detail: string;
  /** 本步產生的比賽（已寫回 league.games） */
  games: Game[];
  /** 執行後的階段 */
  phase: SeasonPhase;
  /** 逐輪執行時：非最後一輪打完後為 'playoffRound'（輪間暫停，等玩家調輪替）；
   * 最後一輪打完或整包執行時為 null */
  pauseReason?: PauseReason | null;
  /** 逐輪執行時：本步打完的輪次（'firstRound' 等）；整包執行時為 undefined */
  round?: string | null;
  /** 逐輪執行時：總冠軍賽是否已打完 */
  bracketComplete?: boolean;
}

/** 季後賽步驟選項：每輪前玩家手動改的輪替（key = teamId），傳給 runner */
export interface PostseasonStepOptions {
  rotationOverrides?: Record<string, RotationPlan>;
  /** 階段 7：帶傷上陣決定（playerId → true 硬上／false 不硬上；玩家隊
   * 由 UI 傳入明確決定；未傳入者走 decidePlayThroughInjury——玩家隊
   * 預設不硬上、AI 依情況自動決定）。 */
  playThroughDecisions?: Record<string, boolean>;
}

/**
 * 階段 7：季後賽步驟的傷病收尾（runPostseasonStage 每步呼叫一次）：
 * 把本步傷病套用到聯盟（applyGameInjuries），再對本步各比賽日逐日推進
 * （advanceInjuries：復出／復發／缺席場數計數）。輪間空檔日的推進由
 * 下一步開打前、或 runFullSeason 的輪間推進處理；本函式只推本步比賽日，
 * 不猜下一輪開打日。
 */
function applyPostseasonStepInjuries(
  league: League,
  injuries: GameInjury[],
  games: Game[],
  rng: Rng,
): void {
  if (injuries.length === 0 && games.length === 0) return;
  const lastDate = games.length > 0
    ? games.map((g) => g.date).sort().at(-1)!
    : league.season.currentDate;
  if (injuries.length > 0) applyGameInjuries(league, injuries, lastDate);
  const dates = [...new Set(games.map((g) => g.date))].sort();
  for (const d of dates) {
    advanceInjuries(league, d, rng, { gamesToday: teamsPlayedOn(games, d) });
  }
}

/**
 * 執行目前階段的季後賽步驟（由 UI 在暫停點讓玩家調完輪替後呼叫）：
 * - 附加賽階段 → runner.runPlayIn（附加賽結果保存起來，供季後賽建表用）。
 * - 季後賽／總冠軍賽階段：
 *   - runner 提供 createBracket＋runBracketRound 時逐輪執行：每呼叫一次只打一輪，
 *     寫回本輪比賽後回報 pauseReason='playoffRound'（非最後一輪），
 *     玩家調完輪替（以 opts.rotationOverrides 傳入）再呼叫下一輪；
 *     總冠軍賽打完後寫入 season.championTeamId、phase 進到 awards。
 *   - 只提供 runPlayoffs 時退回舊行為：一次跑完整個 bracket。
 * - runner 為 null → 不執行，回報 waitingForRunner。
 * - 其他階段 → 不執行（例行賽期間不需要季後賽步驟）。
 * 產生的比賽經 applySimulatedGames 寫回（currentDate 推到最後一場比賽日，
 * standings 以例行賽重算），phase 同步。
 */
export function runPostseasonStage(
  league: League,
  rng: Rng,
  runner: PlayoffRunner | null,
  opts: PostseasonStepOptions = {},
): PostseasonStepResult {
  const stage = currentStageId(league);
  const base = {
    stage,
    waitingForRunner: false,
    games: [] as Game[],
    phase: derivePhase(league),
  };

  if (stage === 'playIn') {
    if (!runner) {
      return {
        ...base,
        executed: false,
        waitingForRunner: true,
        detail: '等待季後賽模組接線：附加賽尚未執行（PlayoffRunner 為 null）',
      };
    }
    const result = runner.runPlayIn(league, rng, {
      playThroughDecisions: opts.playThroughDecisions,
    });
    const games = result.games ?? [];
    // 保存附加賽結果：季後賽建表時以此決定第 7／8 種子（見 inProgressBrackets）
    inProgressBrackets.set(league, {
      playInResult: result,
      bracketState: null,
      roundIndex: 0,
      complete: false,
    });
    const lastDate =
      games.length > 0
        ? games.map((g) => g.date).sort().at(-1)!
        : league.season.currentDate;
    applySimulatedGames(league, games, lastDate);
    // 階段 7：附加賽傷病套用到聯盟、再逐日推進（附加賽各比賽日）。
    applyPostseasonStepInjuries(league, result.injuries ?? [], games, rng);
    syncPhase(league);
    return {
      ...base,
      executed: true,
      detail: `附加賽已執行（${games.length} 場）`,
      games,
      phase: derivePhase(league),
    };
  }

  if (stage === 'playoffs' || stage === 'finals') {
    if (!runner) {
      return {
        ...base,
        executed: false,
        waitingForRunner: true,
        detail: '等待季後賽模組接線：季後賽尚未執行（PlayoffRunner 為 null）',
      };
    }

    // ---- 逐輪執行（runner 提供 createBracket＋runBracketRound）----
    if (runner.createBracket && runner.runBracketRound) {
      let prog = inProgressBrackets.get(league);
      if (!prog || prog.bracketState === null) {
        const bracketState = runner.createBracket(league, prog?.playInResult, rng);
        prog = {
          playInResult: prog?.playInResult,
          bracketState,
          roundIndex: 0,
          complete: false,
        };
        inProgressBrackets.set(league, prog);
      }
      if (prog.complete) {
        return {
          ...base,
          executed: false,
          detail: '季後賽已打完（總冠軍已出爐），不需要再執行季後賽步驟',
          bracketComplete: true,
        };
      }
      const round = PLAYOFF_ROUNDS[prog.roundIndex];
      const series = runner.runBracketRound(league, prog.bracketState, round, rng, {
        rotationOverrides: opts.rotationOverrides,
        playThroughDecisions: opts.playThroughDecisions,
      });
      const games = series.flatMap((s) => s.games ?? []);
      prog.roundIndex += 1;
      const isFinalRound = round === 'finals';
      if (isFinalRound) {
        prog.complete = true;
        const finals = series[0];
        if (finals?.winnerTeamId) league.season.championTeamId = finals.winnerTeamId;
      }
      const lastDate =
        games.length > 0
          ? games.map((g) => g.date).sort().at(-1)!
          : league.season.currentDate;
      applySimulatedGames(league, games, lastDate);
      // 階段 7：本輪傷病套用到聯盟、再逐日推進（本輪各比賽日）。
      applyPostseasonStepInjuries(
        league,
        series.flatMap((s) => s.injuries ?? []),
        games,
        rng,
      );
      syncPhase(league);
      return {
        ...base,
        executed: true,
        detail: isFinalRound
          ? `總冠軍賽已執行（${games.length} 場），總冠軍：${league.season.championTeamId ?? '未定'}`
          : `${roundLabelZh(round)}已執行（${games.length} 場），下一輪開打前暫停，請調整輪替`,
        games,
        phase: derivePhase(league),
        pauseReason: isFinalRound ? null : 'playoffRound',
        round,
        bracketComplete: prog.complete,
      };
    }

    // ---- 整包執行（舊行為：一次跑完整個 bracket）----
    const bracket = runner.runPlayoffs(league, rng);
    const games = bracket.games ?? [];
    if (bracket.championTeamId) league.season.championTeamId = bracket.championTeamId;
    const lastDate =
      games.length > 0
        ? games.map((g) => g.date).sort().at(-1)!
        : league.season.currentDate;
    applySimulatedGames(league, games, lastDate);
    // 階段 7：整包季後賽傷病套用到聯盟、再逐日推進（各比賽日）。
    applyPostseasonStepInjuries(
      league,
      (bracket.series ?? []).flatMap((s) => s.injuries ?? []),
      games,
      rng,
    );
    syncPhase(league);
    return {
      ...base,
      executed: true,
      detail: `季後賽已執行（${games.length} 場），總冠軍：${bracket.championTeamId ?? '未定'}`,
      games,
      phase: derivePhase(league),
    };
  }

  return {
    ...base,
    executed: false,
    detail: `目前階段為「${FLOW_STAGES.find((s) => s.id === stage)!.labelZh}」，不需要執行季後賽步驟`,
  };
}
