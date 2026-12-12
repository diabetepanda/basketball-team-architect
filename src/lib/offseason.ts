/**
 * 休賽期流程（階段 4）
 * ============================================================
 * 順序（見 phase4-design.md §7）：
 * 1. 合約到期處理：球員選項 → 球隊選項 → 資格報價（RFA）→ 續約／放棄。
 *    - 處理對象：換季前 yearsRemaining === 1 的合約（本季剛打完最後一年），
 *      以及換季後殘留的 expiredContracts（yearsRemaining === 0 且列在
 *      league.expiredContracts 者；runFullSeason 腳本路徑不經休賽期處理
 *      就直接換季，殘留者在此補處理）。
 *    - 選項在 yearsRemaining === 2 的合約上（選項年是下個賽季，決定點
 *      就是現在這個休賽期）：球員／球隊決定執行或放棄，放棄即成自由球員。
 *    - 玩家球隊的待決事項不自動決定，列入 pending decisions，推進時暫停
 *      （見 getOffseasonPendingDecisions；seasonFlow.ts 據此暫停）。
 *    - AI 球隊自動處理（同一批 validate 函式，與玩家同一條路）。
 * 2. 自由球員市場：每日 AI 球隊出價 → 推進一天（球員陸續決定）；
 *    玩家球隊的 RFA 被別隊開報價單時暫停，等玩家決定配對與否。
 * 3. 補滿名單：AI 球隊補到 14 人、守住最低薪資線（補不上時差額補發，見 distributeShortfall）；
 *    無選秀前每年生成一批補位自由球員（見 freeAgency.generateReplacementFreeAgents）。
 * 4. 開季檢查：全部球隊名單 14–15 人、無待決事項，
 *    才能推進到下一季（見 canAdvanceToNextSeason）。
 *
 * 定位（classifyTeam，階段 9）：綜合戰績、輪替年齡、核心合約與選秀權
 * 資產動態判定（爭冠／競爭／重建，含遲滯與原因字串），影響 AI 行為。
 *
 * 注意：本模組在換季「前」（offseason phase）執行；換季本身仍由
 * rollover.ts 的 rolloverSeason 執行（整合層在休賽期完成後呼叫）。
 * 狀態存在模組層 WeakMap，不進 league 存檔。
 */
import { BALANCE } from '../config.ts';
import { teamNameZh } from './displayText.ts';
import type { Contract, League, Player, SerializedOffseasonState, Team } from '../types.ts';
import type { Rng } from './rng.ts';
import { createRng, hashSeed } from './rng.ts';
import { rolloverSeason } from './rollover.ts';
// 階段 7：休賽期成長結算＋退休判定（在合約到期處理前：成長後的能力值影響
// 續約／自由球員期望薪資；退休者直接離隊、不再參與到期處理）。
import { applyOffseasonGrowth } from './growth.ts';
import { processRetirements } from './retirement.ts';
import { autoSetTraining } from './training.ts';
import {
  checkRosterLimits,
  exceptionUsed,
  maxSalary,
  midLevelAmount,
  minimumSalaryForSeason,
  minSalaryLineForSeason,
  salaryCapForSeason,
  taxLineForSeason,
  teamPayroll,
  type ExceptionKind,
  type Offer,
} from './salary.ts';
import {
  contractBirdRights,
  contractCurrentSalary,
  displayName,
  findContract,
  findPlayer,
  findTeam,
  lastSeasonRecord,
  recordPersonnelMove,
  standardCountOf,
  syncPlayerContractSnapshot,
  teamPlayers,
  yearsOfService,
} from './personnelUtil.ts';
import {
  advanceFreeAgencyDay,
  closeFreeAgencyMarket,
  createFreeAgencyState,
  expectedSalary,
  expectedYears,
  freeAgencyPhase,
  generateReplacementFreeAgents,
  getFreeAgencyState,
  issueQualifyingOffer,
  listUnsignedFreeAgents,
  pendingRfaMatches,
  renounceBirdRights,
  resolveRfaMatch,
  signPlayerFromOffer,
  submitOffer,
  teamCapHoldsTotal,
  addFreeAgentToMarket,
  type FreeAgencyState,
} from './freeAgency.ts';
import { extensionDemand, negotiateExtension } from './negotiation.ts';
import {
  aiClaimWaivers, payrollBelowFloor, remainingGuaranteedSalary, resolveWaivers,
  settleWaiversAfterCut, trimTeamToRegularLimits, waivePlayer, waiverStatus,
} from './waivers.ts';
import { addDays } from './season.ts';
import { upcomingSeasonYear } from './schedule.ts';
// 階段 6 第二波：新秀合約第 3、4 年球隊選項（rookieContracts.ts 不 import 本檔，無循環）。
import { rookieOptionDue, aiDecideRookieOption, applyRookieOptionPickup, processHeldDraftRights } from './rookieContracts.ts';
import { runOffseasonStaff } from './staff.ts';
import { fireCoachIfNeeded, updateChemistryMonthly, updateMoraleMonthly } from './morale.ts';
import {
  classifyTeamDynamic, coreRetentionSkip, freeAgentTargetScore, isCoreExtensionCandidate,
  maxOfferVsExpected, missingStructurePositions, offerAskingMult,
  offerYearsFor, syncTeamPhases, taxRenewalMinOverall,
} from './aiBehavior.ts';
import { ensureEventState, syncInfoEventsFromLeague } from './events.ts';

// ------------------------------------------------------------------ 定位

export type TeamPosition = 'contender' | 'competitive' | 'rebuilding';

/**
 * 球隊定位（階段 9 動態化，見 aiBehavior.classifyTeamDynamic）：綜合戰績
 * （當季 ≥20 場用當季、否則上季 SeasonHistory、開局無戰績用陣容強度）、
 * 輪替平均年齡、核心合約剩餘年限、未來首輪資產判定爭冠／競爭／重建，
 * 並以 team.phase 為前一定位套遲滯，避免門檻邊緣亂跳。
 * 本函式不寫入；syncTeamPhases 負責把定位＋原因字串寫回 Team 進存檔。
 */
export function classifyTeam(league: League, team: Team): TeamPosition {
  return classifyTeamDynamic(league, team, { previousPhase: team.phase }).phase;
}

export { classifyTeamDynamic, syncTeamPhases };

// ------------------------------------------------------------------ 休賽期狀態

export interface PendingDecision {
  kind: 'playerOption' | 'teamOption' | 'expiring' | 'rfaMatch';
  playerId: string;
  teamId: string;
  description: string;
}

export interface OffseasonState {
  /** 本狀態屬於哪個賽季（換季後重建，見 getOrCreateState；否則跨季會沿用舊季結果）。 */
  seasonYear: number;
  started: boolean;
  contractsDone: boolean;
  freeAgencyDone: boolean;
  generatedCount: number;
  pending: PendingDecision[];
  /** 已釋出成為自由球員者（合約到期處理＋玩家後續決定），供建立市場時帶入（保留 prevTeamId／QO 資訊）。 */
  released: Array<{ playerId: string; prevTeamId: string | null; prevSalary: number | null; isRfa: boolean; qualifyingOffer: number | null; renounced?: boolean }>;
  expiringResult: ProcessExpiringResult | null;
  log: string[];
  /**
   * 成長結算前（季末）的 Overall 快照（階段 7 收尾，見 startOffseason）：
   * 續約門檻（超稅隊球星門檻、重建隊球星認定）以季末 Overall 為準——
   * 明星留人指標本身即以季末 Overall ≥85 定義，門檻若用成長後 Overall，
   * 季末 85 分、成長後掉到 83–84 的球星會被誤當非球星放走（診斷探針：
   * 10 季離隊明星 46 人中有 8 人屬此類）。首次呼叫 startOffseason 時寫入，
   * 同季重入不覆寫（否則會拍到成長後的數值）。
   */
  preGrowthOverall: Map<string, number> | null;
}

const states = new WeakMap<League, OffseasonState>();

export function getOffseasonState(league: League): OffseasonState | undefined {
  return states.get(league);
}

function getOrCreateState(league: League): OffseasonState {
  let s = states.get(league);
  // 跨季重建：同一條聯盟連跑多季時，舊季的 started／expiringResult／released
  // 必須丟棄，否則下一季的 beginOffseason 會直接回傳舊季結果、
  // 到期合約永遠不處理（階段 4 整合修正；WeakMap 本身不進存檔，見設計文件）。
  if (!s || s.seasonYear !== league.currentSeason) {
    s = { seasonYear: league.currentSeason, started: false, contractsDone: false, freeAgencyDone: false, generatedCount: 0, pending: [], released: [], expiringResult: null, log: [], preGrowthOverall: null };
    states.set(league, s);
  }
  return s;
}

/** 玩家球隊尚未決定的事項（推進暫停點的依據；seasonFlow.ts 據此暫停）。 */
export function getOffseasonPendingDecisions(league: League): PendingDecision[] {
  const s = states.get(league);
  const out: PendingDecision[] = [...(s?.pending ?? [])];
  // RFA 被別隊開報價單、原球隊是玩家球隊且未決定配對 → 追加暫停點
  const fa = getFreeAgencyState(league);
  if (fa) {
    for (const rfa of pendingRfaMatches(fa)) {
      if (rfa.originalTeamId === league.userTeamId && !out.some((d) => d.kind === 'rfaMatch' && d.playerId === rfa.playerId)) {
        const player = findPlayer(league, rfa.playerId);
        out.push({
          kind: 'rfaMatch',
          playerId: rfa.playerId,
          teamId: rfa.originalTeamId,
          description: `${player ? displayName(player) : '未知球員'}收到別隊報價單（${teamNameZh(league, rfa.offerSheet?.teamId)}），請決定是否配對（${rfa.matchDeadlineDay} 天內）`,
        });
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ 合約到期處理

export interface ExpiringDecision {
  playerId: string;
  teamId: string;
  action: 'optIn' | 'optOut' | 'teamPickUp' | 'teamDecline' | 'qualifyingOffer' | 'reSign' | 'renounce';
  detail: string;
}

export interface ProcessExpiringResult {
  decisions: ExpiringDecision[];
  newFreeAgents: Array<{ playerId: string; prevTeamId: string | null; prevSalary: number | null; isRfa: boolean; qualifyingOffer: number | null; renounced?: boolean }>;
  pending: PendingDecision[];
}

/** RFA 資格（簡化）：年資 ≤3 年且前東家發資格報價者。 */
export function isRfaEligible(player: Player, seasonYear: number): boolean {
  return yearsOfService(player, seasonYear) <= 3;
}

function playerOptsOut(
  league: League, player: Player, contract: Contract, moraleAware = false,
): boolean {
  // 球員跳出：市場價值高於目前年薪 5% 以上就跳出（去市場拿更大的約）。
  // 階段 9B 引導式玩家隊球員選項另看士氣：士氣低落（<50）門檻降至
  // 市場 ≥ 年薪 98% 即跳出想換環境；士氣高昂（≥80）門檻升至 110% 才跳。
  const market = expectedSalary(player, league.currentSeason);
  const morale = typeof player.morale === 'number' ? player.morale : 70;
  const threshold = moraleAware ? (morale < 50 ? 0.98 : morale >= 80 ? 1.1 : 1.05) : 1.05;
  return market > contractCurrentSalary(contract) * threshold;
}

function teamPicksUpOption(league: League, player: Player, contract: Contract): boolean {
  // 球隊執行選項：球員市場價值 ≥ 年薪 90% 就執行（物有所值）。
  const market = expectedSalary(player, league.currentSeason);
  return market >= contractCurrentSalary(contract) * 0.9;
}

/** 球員離隊時從球隊名單移除。 */
function detachFromTeam(team: { rosterIds: string[] } | undefined, playerId: string): void {
  if (!team) return;
  team.rosterIds = team.rosterIds.filter((id) => id !== playerId);
}

function releaseToFreeAgency(
  league: League,
  player: Player,
  contract: Contract | undefined,
  result: ProcessExpiringResult,
  detail: string,
  action: ExpiringDecision['action'] = 'renounce',
): void {
  const teamId = player.teamId;
  if (teamId) {
    detachFromTeam(findTeam(league, teamId), player.id);
  }
  if (contract && league.contracts) {
    league.contracts = league.contracts.filter((c) => c.id !== contract.id);
  }
  const prevSalary = contract ? contractCurrentSalary(contract) : null;
  player.teamId = null;
  player.pool = 'freeAgent';
  // 合約快照一併清除：否則球員快照仍留著舊合約，capHoldAmount／teamPayroll
  // 的退回路徑可能讀到已不存在的合約（見 waivers.detachPlayer 的同款處理）。
  syncPlayerContractSnapshot(player, null);
  // 階段 4b：母隊主動放棄（到期不續約／球隊選項未執行）者，Bird 權利一併放棄——
  // 舊版 AI 從不放棄權利，每名放走的自由球員都以「前年薪 ×150%」佔住母隊
  // 薪資空間，聯盟每季數十億 cap hold 讓多數球隊無法用空間簽人、市場
  // 只能靠每隊一張中產成交，是薪資通縮與市場後段停擺的殘留漏口。
  // 跳出球員選項者（球員自己選擇離開）母隊仍保留權利。
  const renounced = action === 'renounce' || action === 'teamDecline';
  result.newFreeAgents.push({ playerId: player.id, prevTeamId: teamId, prevSalary, isRfa: false, qualifyingOffer: null, renounced });
  result.decisions.push({ playerId: player.id, teamId: teamId ?? '', action, detail });
}

/**
 * 合約到期處理（順序：球員選項 → 球隊選項 → 資格報價 RFA → 續約／放棄）：
 * - yearsRemaining === 2 且有選項者：決定選項年（下個賽季）去留。
 * - yearsRemaining === 1 或殘留 expiredContracts（yearsRemaining === 0）者：
 *   本季剛打完最後一年。AI 球隊：先試續約（核心球員，Overall ≥78、年齡 <32、
 *   且報價通過 validateOffer），談不成則 RFA 資格者發 QO，其餘放棄；
 *   玩家球隊：全部列入 pending，等玩家逐項決定（不自動處理）。
 * - 續約報價走 negotiateExtension（同一條談判路徑）；續約用的例外：
 *   有 Bird 資格者用 Bird，否則用 capSpace（須有空間）。
 */
export function processExpiringContracts(
  league: League,
  rng: Rng,
  opts: {
    autoUserTeam?: boolean;
    /** 階段 9B 引導式拆關：'options' 只處理選項（新秀選項＋球員／球隊選項）、
     * 'expiring' 只處理到期（續約／QO／放棄）；預設 'all' 為舊行為。 */
    scope?: 'all' | 'options' | 'expiring';
    /** 階段 9B：玩家隊球員選項由球員依市場決定（不列 pending），結果回傳通知。 */
    autoPlayerOptions?: boolean;
  } = {},
): ProcessExpiringResult {
  const scope = opts.scope ?? 'all';
  const state = getOrCreateState(league);
  const result: ProcessExpiringResult = { decisions: [], newFreeAgents: [], pending: [] };
  const expiredIds = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
  const userTeamId = league.userTeamId;
  // 階段 9：到期處理前先同步全聯盟定位（戰績／年齡／核心合約／選秀權＋遲滯），
  // 續約門檻與稅線意願依最新定位判定，原因字串一併寫回存檔。
  syncTeamPhases(league);
  void rng; // 目前 AI 到期決定皆為確定性規則，rng 保留供日後隨機決勝用。

  for (const contract of [...(league.contracts ?? [])]) {
    const player = findPlayer(league, contract.playerId);
    if (!player || !player.teamId || player.retired) continue;
    const teamId = player.teamId;
    const isUserTeam = teamId === userTeamId && !opts.autoUserTeam;
    const years = contract.yearsRemaining;

    // ---- 新秀合約球隊選項（階段 6 第二波；須在通用選項分支之前）----
    // 第 3 年選項（yearsRemaining===2）與第 4 年選項（yearsRemaining===1）皆在此處理；
    // 通用分支只認 yearsRemaining===2，第 4 年選項若落到到期分支會被誤當到期合約續約／放棄。
    const rookieDue = rookieOptionDue(contract);
    if (rookieDue && scope !== 'expiring') {
      const yearLabel = rookieDue === 'year3' ? '3' : '4';
      if (isUserTeam) {
        const pending: PendingDecision = {
          kind: 'teamOption', playerId: player.id, teamId,
          description: `${displayName(player)}的新秀合約第 ${yearLabel} 年球隊選項：執行（留隊打選項年，年薪 $${contractCurrentSalary(contract).toLocaleString('en-US')}）或放棄（成為自由球員）`,
        };
        result.pending.push(pending);
        state.pending.push(pending);
        continue;
      }
      if (aiDecideRookieOption(league, player, contract)) {
        applyRookieOptionPickup(league, contract, rookieDue);
        result.decisions.push({ playerId: player.id, teamId, action: 'teamPickUp', detail: `球隊執行新秀合約第 ${yearLabel} 年選項，留隊` });
      } else {
        releaseToFreeAgency(league, player, contract, result, `${displayName(player)}的新秀合約第 ${yearLabel} 年球隊選項未被執行，成為自由球員`, 'teamDecline');
      }
      continue;
    }

    // 新秀選項在 scope='expiring' 時跳過（已於 options 關處理；第 4 年選項
    // yearsRemaining===1 不得落入到期分支誤處理）。
    if (rookieDue && scope === 'expiring') continue;
    // ---- 選項（yearsRemaining === 2，選項年是下個賽季）----
    if (years === 2 && (contract.playerOption || contract.teamOption)) {
      if (scope === 'expiring') continue;
      if (contract.playerOption) {
        if (isUserTeam && !opts.autoPlayerOptions) {
          const pending: PendingDecision = {
            kind: 'playerOption', playerId: player.id, teamId,
            description: `${displayName(player)}的球員選項：執行（留隊打最後一年，年薪 $${contractCurrentSalary(contract).toLocaleString('en-US')}）或跳出成為自由球員`,
          };
          result.pending.push(pending);
          state.pending.push(pending);
          continue;
        }
        if (playerOptsOut(league, player, contract, isUserTeam && opts.autoPlayerOptions === true)) {
          releaseToFreeAgency(league, player, contract, result, `${displayName(player)}跳出球員選項，成為自由球員`, 'optOut');
        } else {
          // 選項已執行＝選項年轉保障年（階段 9B 修正回合第二輪）：不寫入
          // optionExercised 時 remainingGuaranteedSalary 把選項年算 $0，
          // 開季裁員會把選項年大約球星排在替補前面裁掉（見 waivers trim）。
          contract.optionExercised = true;
          result.decisions.push({ playerId: player.id, teamId, action: 'optIn', detail: '球員執行選項，留隊' });
        }
        continue;
      }
      if (contract.teamOption) {
        if (isUserTeam) {
          const pending: PendingDecision = {
            kind: 'teamOption', playerId: player.id, teamId,
            description: `${displayName(player)}的球隊選項：執行（留隊打最後一年，年薪 $${contractCurrentSalary(contract).toLocaleString('en-US')}）或放棄（成為自由球員）`,
          };
          result.pending.push(pending);
          state.pending.push(pending);
          continue;
        }
        if (teamPicksUpOption(league, player, contract)) {
          contract.optionExercised = true;
          result.decisions.push({ playerId: player.id, teamId, action: 'teamPickUp', detail: '球隊執行選項，留隊' });
        } else {
          releaseToFreeAgency(league, player, contract, result, `${displayName(player)}的球隊選項未被執行，成為自由球員`, 'teamDecline');
        }
        continue;
      }
    }

    // ---- 到期（yearsRemaining === 1，或殘留的 expiredContracts）----
    if (scope === 'options') continue;
    const isExpiring = years === 1 || (years === 0 && expiredIds.has(player.id));
    if (!isExpiring) continue;
    if (isUserTeam) {
      const pending: PendingDecision = {
        kind: 'expiring', playerId: player.id, teamId,
        description: `${displayName(player)}合約到期（上季年薪 $${contractCurrentSalary(contract).toLocaleString('en-US')}）：續約、發資格報價（RFA）或放棄`,
      };
      result.pending.push(pending);
      state.pending.push(pending);
      continue;
    }
    // AI 續約（階段 4b 重寫）：
    // 爭冠／中段隊：核心球員（Overall ≥78）用 Bird 權利留人，就算會超過稅線
    // 也一樣——Bird 續約本來就是超帽／超稅也能用的例外，超稅限制只擋
    // capSpace／全額中產／空間中產，不擋 Bird。重建隊只留年輕核心，
    // 年長者放走（去市場找爭冠隊）。
    // 階段 7 但書（見 config taxAwareRenewalMinOverall）：球隊「已經」超稅
    // 時，只留 Overall ≥85 的球星；78–84 的中段球員放走（進市場由有空間
    // 的球隊按要價簽走）。舊版無差別全留，是超稅隊數居高不下的主因之一
    // （探針：2028 休賽期超稅隊 Bird 續約 31 張、首年合計 $909.9M；
    // 真實 NBA 2025-26 季中 14 隊超稅、截止日避稅後只剩 7 隊完稅）。
    // 判定用續約前薪資（含該球員到期年年薪；續約價≈要價≈舊薪，近似足夠）。
    // 階段 7 收尾（見 config rebuildingStarRenewalMaxAge／
    // OffseasonState.preGrowthOverall；診斷探針 scripts/phase7-star-retention-
    // probe-results.json：10 季離隊明星 46 人中 38 人是重建隊 28 歲以上球星、
    // 8 人是超稅隊季末 85 分、成長後掉到 83–84 被門檻擋掉）：
    // (1) 門檻看的 Overall 是季末（成長結算前）Overall——明星留人指標本身
    // 即以季末 Overall ≥85 定義，成長後的一季衰退不應把季末球星降級為非球星；
    // (2) 重建隊球星留到 29 歲（年齡 < 30）：28–29 歲正值巔峰，放走等於白白
    // 流失當打球星；30 歲以上仍放走，非球星仍維持 28 歲線。
    // 「價值大於合約」的判斷不在這裡比舊合約：續約價就是球員要價（期望薪資），
    // 新合約等於價值本身，不存在「用舊高薪續約」的問題；舊版拿期望薪資比
    // 舊合約（頂薪球星期望／真實僅約 0.82、老將僅 0.5）當續約門檻，
    // 加上 negotiateExtension 只認 yearsRemaining === 1、真正到期的核心
    // 續約必敗，兩者合起來把明星留人率壓到 31.7%。
    // 傷病折扣不列為續約門檻：探針顯示離隊與留人明星的傷病史折扣幾無差異
    // （均值 0.84 vs 0.85、重傷史占比 41% vs 40%），傷病只經由成長衰退
    // 間接影響 Overall，不再疊加懲罰。
    const teamObj = findTeam(league, teamId)!;
    const position = classifyTeam(league, teamObj);
    const teamPayrollNow = teamPayroll(teamObj, teamPlayers(league, teamId), league.currentSeason).payroll;
    const teamOverTax = teamPayrollNow > taxLineForSeason(league.currentSeason);
    // 季末 Overall（成長結算前；直接呼叫本函式的測試／舊流程無快照時退回現值）。
    const seasonEndOverall = state.preGrowthOverall?.get(player.id) ?? player.overall;
    const isStar = seasonEndOverall >= BALANCE.salary.taxAwareRenewalMinOverall;
    // 階段 9：爭冠隊願意進稅留中段核心（超稅續約門檻 82，見 BALANCE.ai.behavior）；
    // 競爭／重建維持 85。重建隊球星年齡線仍以 isStar（85）認定，不放寬。
    const taxStar = seasonEndOverall >= taxRenewalMinOverall(teamObj);
    // 修正回合：爭冠／競爭隊核心（季末 Overall ≥85）優先續約、不受稅線
    // 門檻擋下（願意進稅留核心）；稅線門檻只擋中段球員。重建隊維持
    // 年齡線（老核心應已在到期前賣出換資產，見 tradeFlow 賣出流程）。
    // 階段 9B 修正回合（續）：季末 85+ 核心一律嘗試續約，不受重建隊
    // 年齡線與稅線門檻擋下——診斷顯示離隊核心多為重建隊 32–35 歲球星
    // （含 90 分級）被年齡線擋下後白白流失；留人後仍可交易換資產。
    // 中段球員（78–84）維持原門檻。
    const isCoreStar = isStar;
    // 階段 10 核心自由離隊：85+ 核心不再無條件續約。依理由擲骰
    // （BALANCE.ai.behavior.coreLetGo）：重建時間線不合／高齡衰退／
    // 超稅薪資壓力／球員想離開（士氣低、要求交易）。放走者進自由
    // 市場，逐人原因寫入 coreExtensionLog（action='letGo'）供校準表。
    let letGoCore = false;
    if (isCoreStar) {
      const LG = BALANCE.ai.behavior.coreLetGo;
      const reasons: string[] = [];
      let prob = LG.base;
      if (position === 'rebuilding' && player.age >= 31) {
        prob += LG.rebuildingAge31;
        reasons.push(`重建隊時間線不合（${player.age} 歲核心與重建期錯位）`);
      }
      if (position === 'rebuilding' && player.age >= 34) {
        prob += LG.rebuildingAge34;
        reasons.push('重建隊不留高齡核心大約');
      }
      if (player.age >= 35) {
        prob += LG.age35;
        reasons.push(`老化衰退風險（${player.age} 歲）`);
      }
      if (teamOverTax && player.age >= 32) {
        prob += LG.overTaxAge32;
        reasons.push('超稅隊薪資壓力，不再以大約留老核心');
      }
      const moraleNow = league.playerMorale?.[player.id]?.morale ?? player.morale;
      if (typeof moraleNow === 'number' && moraleNow < LG.lowMoraleThreshold) {
        prob += LG.lowMorale;
        reasons.push(`球員士氣低（${Math.round(moraleNow)}），留隊意願低`);
      }
      if ((league.tradeDemands ?? []).some(
        (d) => d.playerId === player.id && !d.resolved)) {
        prob += LG.tradeDemand;
        reasons.push('球員曾要求交易，想離開');
      }
      prob = Math.min(LG.max, prob);
      if (rng.chance(prob)) {
        letGoCore = true;
        if (!Array.isArray(league.coreExtensionLog)) league.coreExtensionLog = [];
        league.coreExtensionLog.push({
          playerId: player.id, teamId, season: league.currentSeason,
          date: league.season.currentDate, ok: false, action: 'letGo',
          detail: reasons.length > 0 ? reasons.join('；') : '球隊選擇不續約核心，改走年輕化／薪資彈性',
        });
      }
    }
    const tryRenew = !letGoCore &&
      player.overall >= 78 &&
      (isCoreStar || position !== 'rebuilding' || player.age < 28) &&
      !(teamOverTax && !taxStar && !isCoreStar);
    if (tryRenew) {
      // 例外以 yearsInTeam 等級為準（同 aiExtendCorePlayers 說明）。
      const exception: ExceptionKind = player.yearsInTeam >= 3 ? 'bird'
        : player.yearsInTeam === 2 ? 'earlyBird'
          : player.yearsInTeam === 1 ? 'nonBird' : 'capSpace';
      const ask = extensionDemand(league, player).askingAvg;
      const yearsWant = offerYearsFor(teamObj, player, expectedYears(player));
      // 階段 4c：年薪曲線用固定加薪 Math.floor(首年 × 5%)——舊版
      // Math.round(ask × (1 + 0.05i)) 在 0.05×首年小數 ≥0.5 時四捨五入多出 $1、
      // 剛好超過 5% 加薪上限（非 Bird 續約以 capSpace 續時即被擋；4b 第二輪
      // 已在 aiTeamsMakeOffers 修過同款 bug，此處與 resolveUserExpiringDecision
      // 漏網）。舊要價 $31.2M 恰為整數未觸發，新校準要價 $48,003,651 才暴露。
      const step = Math.floor(ask * BALANCE.salary.maxRaiseNonBird);
      const salaries = Array.from({ length: yearsWant }, (_, i) => ask + step * i);
      let ext = negotiateExtension(league, player.id, { years: yearsWant, annualSalaries: salaries, exception });
      // 修正回合：例外不合用（Early/Non-Bird 上限不足等）時改走 capSpace
      // 再試一次，避免核心因例外選擇錯誤白白流失。
      if (!ext.accepted && exception !== 'capSpace' && exception !== 'bird') {
        ext = negotiateExtension(league, player.id, { years: yearsWant, annualSalaries: salaries, exception: 'capSpace' });
      }
      if (ext.accepted) {
        result.decisions.push({ playerId: player.id, teamId, action: 'reSign', detail: `續約 ${yearsWant} 年、均薪 $${ask.toLocaleString('en-US')}` });
        continue;
      }
    }
    // RFA 資格者發 QO（發 QO 不代表留隊，球員仍進市場等報價單）
    if (isRfaEligible(player, league.currentSeason)) {
      detachFromTeam(findTeam(league, teamId), player.id);
      if (league.contracts) league.contracts = league.contracts.filter((c) => c.id !== contract.id);
      const prevSalary = contractCurrentSalary(contract);
      const qo = Math.max(minimumSalaryForSeason(yearsOfService(player, league.currentSeason), league.currentSeason), Math.round(prevSalary * 1.25));
      player.teamId = null;
      player.pool = 'freeAgent';
      syncPlayerContractSnapshot(player, null);
      result.newFreeAgents.push({ playerId: player.id, prevTeamId: teamId, prevSalary, isRfa: true, qualifyingOffer: qo });
      result.decisions.push({ playerId: player.id, teamId, action: 'qualifyingOffer', detail: `發出資格報價 $${qo.toLocaleString('en-US')}，成為受限自由球員` });
      continue;
    }
    releaseToFreeAgency(league, player, contract, result, `${displayName(player)}合約到期，未獲續約，成為自由球員`);
  }

  if (scope === 'all') {
    state.contractsDone = result.pending.length === 0;
    state.expiringResult = result;
  } else {
    // 引導式拆關：兩關結果合併保存，pending 以累計狀態為準。
    state.contractsDone = state.pending.length === 0;
    if (state.expiringResult) {
      state.expiringResult.decisions.push(...result.decisions);
      state.expiringResult.newFreeAgents.push(...result.newFreeAgents);
      state.expiringResult.pending = [...state.pending];
    } else {
      state.expiringResult = result;
    }
  }
  for (const f of result.newFreeAgents) {
    if (!state.released.some((r) => r.playerId === f.playerId)) state.released.push({ ...f });
  }
  state.log.push(`合約到期處理：${result.decisions.length} 項自動決定，${result.pending.length} 項待玩家決定，${result.newFreeAgents.length} 人成為自由球員`);
  return result;
}

/** 玩家決定自家到期球員的去留（處理一項 pending）：續約／發 QO／放棄／選項執行與否。 */
export function resolveUserExpiringDecision(
  league: League,
  decision: PendingDecision,
  choice: 'optIn' | 'optOut' | 'teamPickUp' | 'teamDecline' | 'reSign' | 'qualifyingOffer' | 'renounce',
  opts: { years?: number; annualSalaries?: number[]; exception?: ExceptionKind; rng?: Rng } = {},
): { ok: boolean; violations: string[]; detail: string } {
  const state = getOrCreateState(league);
  const player = findPlayer(league, decision.playerId);
  const contract = findContract(league, decision.playerId);
  if (!player) return { ok: false, violations: ['找不到球員'], detail: '' };
  const prevTeamId = player.teamId;
  const prevSalary = contract ? contractCurrentSalary(contract) : null;
  const rng = opts.rng ?? createRng(hashSeed(player.id));
  const removePending = (): void => {
    state.pending = state.pending.filter((d) => !(d.playerId === decision.playerId && d.kind === decision.kind));
    state.contractsDone = state.pending.length === 0;
  };
  /** 放棄後把球員送進自由球員市場（市場已建立時；否則下次建市場時由 pool 掃入）。 */
  const sendToMarket = (): void => {
    addFreeAgentToMarket(getFreeAgencyState(league), league, player.id, prevTeamId, rng, prevSalary);
  };
  /**
   * 放棄 Bird 權利後立刻清 cap hold（階段 4 修正回合）：
   * - 市場已建立：登記已存在，須呼叫 renounceBirdRights 把 prevTeamId 置 null，
   *   否則 teamCapHoldsTotal 繼續扣著這名球員的 hold；
   * - 市場未建立：以 renounced=true 記入 state.released，建市場時
   *   createFreeAgencyState 依此把登記的 prevTeamId 視為 null（見 freeAgency.entryFor）。
   * 兩條路缺一條，hold 都會殘留。
   */
  const renounceAndClearHold = (renounced: boolean): void => {
    if (!renounced) return;
    const fa = getFreeAgencyState(league);
    if (fa) renounceBirdRights(fa, league, player.id);
  };
  /** 記錄釋出（供建立市場時帶入 prevTeamId／QO 資訊，避免 pool 掃入時遺失）。 */
  const noteReleased = (isRfa: boolean, qualifyingOffer: number | null, renounced = false): void => {
    if (!state.released.some((r) => r.playerId === player.id)) {
      state.released.push({ playerId: player.id, prevTeamId, prevSalary, isRfa, qualifyingOffer, renounced });
    } else if (renounced) {
      // 已有紀錄時補上放棄標記（否則建市場時仍以 prevTeamId 計 cap hold）。
      const rec = state.released.find((r) => r.playerId === player.id)!;
      rec.renounced = true;
    }
  };

  if (decision.kind === 'playerOption') {
    if (!contract) return { ok: false, violations: ['找不到合約'], detail: '' };
    if (choice === 'optOut') {
      const tmp: ProcessExpiringResult = { decisions: [], newFreeAgents: [], pending: [] };
      releaseToFreeAgency(league, player, contract, tmp, `${displayName(player)}跳出球員選項`, 'optOut');
      sendToMarket();
      noteReleased(false, null);
      removePending();
      return { ok: true, violations: [], detail: `${displayName(player)}跳出選項，成為自由球員` };
    }
    contract.optionExercised = true;
    removePending();
    return { ok: true, violations: [], detail: `${displayName(player)}執行球員選項，留隊` };
  }
  if (decision.kind === 'teamOption') {
    if (!contract) return { ok: false, violations: ['找不到合約'], detail: '' };
    if (choice === 'teamDecline') {
      const tmp: ProcessExpiringResult = { decisions: [], newFreeAgents: [], pending: [] };
      releaseToFreeAgency(league, player, contract, tmp, `${displayName(player)}的球隊選項未被執行`, 'teamDecline');
      sendToMarket();
      renounceAndClearHold(true);
      noteReleased(false, null, true);
      removePending();
      return { ok: true, violations: [], detail: `${displayName(player)}的球隊選項未被執行，成為自由球員` };
    }
    // 階段 6 第二波：新秀合約選項執行時，推進選項年／改為保障年（一般合約無此欄位，rookieOptionDue 回傳 null，不動）。
    const due = rookieOptionDue(contract);
    if (due) applyRookieOptionPickup(league, contract, due);
    else contract.optionExercised = true;
    removePending();
    return { ok: true, violations: [], detail: `${displayName(player)}的球隊選項已執行，留隊` };
  }
  // expiring：續約／QO／放棄
  if (!contract) return { ok: false, violations: ['找不到合約'], detail: '' };
  if (choice === 'renounce') {
    const tmp: ProcessExpiringResult = { decisions: [], newFreeAgents: [], pending: [] };
    releaseToFreeAgency(league, player, contract, tmp, `${displayName(player)}合約到期，未獲續約`);
    sendToMarket();
    renounceAndClearHold(true);
    noteReleased(false, null, true);
    removePending();
    return { ok: true, violations: [], detail: `${displayName(player)}合約到期未續約，成為自由球員` };
  }
  if (choice === 'qualifyingOffer') {
    if (!isRfaEligible(player, league.currentSeason)) {
      return { ok: false, violations: [`${displayName(player)}年資超過 3 年，不具 RFA 資格，不能發資格報價`], detail: '' };
    }
    const teamId = player.teamId;
    const team = teamId ? findTeam(league, teamId) : undefined;
    detachFromTeam(team, player.id);
    if (league.contracts) league.contracts = league.contracts.filter((c) => c.id !== contract.id);
    player.teamId = null;
    player.pool = 'freeAgent';
    syncPlayerContractSnapshot(player, null);
    // 市場尚未建立時就地建立（掃入 pool 內自由球員），再登記為 RFA。
    let fa = getFreeAgencyState(league);
    if (!fa) fa = createFreeAgencyState(league, { rng });
    sendToMarket();
    const issued = issueQualifyingOffer(fa, league, player.id);
    if (!issued.ok) return { ok: false, violations: issued.violations, detail: '' };
    noteReleased(true, issued.qualifyingOffer ?? null);
    removePending();
    return { ok: true, violations: [], detail: `${displayName(player)}收到資格報價 $${(issued.qualifyingOffer ?? 0).toLocaleString('en-US')}，成為受限自由球員` };
  }
  if (choice === 'reSign') {
    const years = opts.years ?? expectedYears(player);
    const ask = extensionDemand(league, player).askingAvg;
    // 階段 4c：固定加薪寫法（見 processExpiringContracts 的同款修正）——
    // Math.round(ask × (1 + 0.05i)) 會因四捨五入多出 $1 而超過 5% 加薪上限。
    const step = Math.floor(ask * BALANCE.salary.maxRaiseNonBird);
    const salaries = opts.annualSalaries ?? Array.from({ length: years }, (_, i) => ask + step * i);
    const exception = opts.exception ?? 'bird';
    const ext = negotiateExtension(league, player.id, { years, annualSalaries: salaries, exception });
    if (!ext.accepted) {
      return { ok: false, violations: ext.violations, detail: '' };
    }
    removePending();
    return { ok: true, violations: [], detail: `${displayName(player)}續約 ${years} 年` };
  }
  return { ok: false, violations: [`未知的選擇 ${choice}`], detail: '' };
}

// ------------------------------------------------------------------ AI 自由球員出價

/** AI 球隊當日出價（玩家球隊不出價，由玩家手動操作）：
 * - 爭冠隊：優先搶 Overall ≥75 的自由球員，願意用 Bird／中產／空間；
 * - 中段隊：目標 Overall 70–82，量入為出；
 * - 重建隊：目標 Overall ≥60，有空間就用空間搶最好的人（不再拒簽 25 歲以上球員）。
 * 出價要用球隊真正有的錢：空間夠要價按要價開，空間不夠要價就把空間全部開出去，
 * 沒空間用全額／縮水中產（視稅線），最後才開底薪（見階段 4b 診斷）。
 * 每隊每天最多 BALANCE.freeAgency.maxOffersPerTeamPerDay 張報價；
 * 所有報價走 submitOffer（同一批 validate 函式）。 */
export function aiTeamsMakeOffers(
  state: FreeAgencyState,
  league: League,
  rng: Rng,
  opts: { autoUserTeam?: boolean } = {},
): Array<{ teamId: string; playerId: string; ok: boolean; violations: string[] }> {
  const results: Array<{ teamId: string; playerId: string; ok: boolean; violations: string[] }> = [];
  const unsigned = listUnsignedFreeAgents(state, league);
  if (unsigned.length === 0) return results;
  // 階段 9：出價前同步定位（每日一次），出價排序／積極度／年限依定位與個性。
  syncTeamPhases(league);
  // 階段 4b 第三輪：未成交的報價是承諾，佔用球隊額度。舊版各隊第 1 天就把
  // 全部空間開給最高要價的球員（同一筆錢同時開給五個人），球星先決定把錢
  // 拿走，中段球員決定日時所有報價都已失效（空間被佔／中產被用），只能
  // 無限重試、市場結束領底薪（追蹤：第 3 季市場未簽 490 人，OVR 78–84
  // 有 30 張報價者仍簽不下來，出價成功率卻是 100%）。現改為：每隊的有效
  // 空間扣掉「尚未決定球員的未成交報價首年」；中產／空間中產有未成交
  // 報價在外時視同已用，不再對別人開同一例外。球員一決定（簽約或被拒後
  // 轉隊），佔用即釋放，空間回到池子裡。
  const reservedSpace = new Map<string, number>();
  const reservedException = new Map<string, Set<ExceptionKind>>();
  for (const [playerId, offers] of Object.entries(state.offers)) {
    const entry = state.players[playerId];
    if (!entry || entry.decided) continue;
    for (const o of offers) {
      if (o.exception === 'capSpace') {
        reservedSpace.set(o.teamId, (reservedSpace.get(o.teamId) ?? 0) + (o.annualSalaries[0] ?? 0));
      } else if (o.exception === 'fullMLE' || o.exception === 'taxpayerMLE' || o.exception === 'room') {
        let set = reservedException.get(o.teamId);
        if (!set) { set = new Set(); reservedException.set(o.teamId, set); }
        set.add(o.exception);
      }
    }
  }
  for (const team of league.teams) {
    // 玩家球隊平時不由 AI 出價（等玩家自己操作）；自動模式（autoUserTeam）
    // 把玩家球隊也當 AI 球隊處理（階段 4 整合，供 runOffseasonAuto／腳本用）。
    if (team.id === league.userTeamId && !opts.autoUserTeam) continue;
    const position = classifyTeam(league, team);
    const rosterCount = standardCountOf(team);
    // 階段 6 第二波修正：市場在休賽期開，上限是休賽期 21 人，不是例行賽 15 人。
    // 舊版用 15 人，選秀後球隊帶著 16–17 人進市場就整隊被跳過、連自家明星
    // 都出不了價（同 validateOffer 的誤擋，見 salary.ts 說明）；開季前
    // completeMarketTail 的 trimRostersToRegularLimit 會再裁回 15 人。
    if (rosterCount >= BALANCE.salary.rosterMaxOffseason) continue;
    const payrollInfo = teamPayroll(team, teamPlayers(league, team.id), league.currentSeason);
    const holds = teamCapHoldsTotal(state, league, team.id);
    // 階段 4b 第三輪：有效空間扣掉未成交報價已佔用的額度（見本函式開頭）。
    let effectiveSpace = payrollInfo.capSpace - holds - (reservedSpace.get(team.id) ?? 0);
    const minOverall = position === 'contender' ? 75 : position === 'competitive' ? 70 : 60;
    // 階段 4b：重建隊不再一刀切拒簽 25 歲以上球員——有薪資空間的隊伍
    // 本來就是老將球星唯一的買家；舊版 maxAge＝25 把所有有空間的重建隊
    // 排除在外，球星只能等爭冠隊的中產（永遠不夠），是 78/90 未簽約的
    // 原因之一。重建隊仍以 Overall 門檻（≥60）與要價排序節流。
    // 階段 6b：同一隊每天分兩輪出價——先對「新球員」（尚無本隊報價者）出價，
    // 再用剩餘空間升級舊報價。舊版單輪按 Overall 排序、舊報價排在前面，
    // 每天先把全部有效空間花在升級舊報價（例：2030 休賽期 PHX 第 4 天，
    // Curry $81M 釋放後立即被 Coward $14M→$55.9M、Garland 底薪→$39.1M
    // 兩張升級吃光，新球員 Monk 只拿到 $5.4M 底薪），新球員永遠輪不到
    // 溢價。升級不佔當日 5 張額度（見下），但只用第一輪剩下的空間。
    let made = 0;
    const hasOwnOffer = (playerId: string): boolean =>
      (state.offers[playerId] ?? []).some((o) => o.teamId === team.id);
    const consider = ({ player, entry }: { player: Player; entry: FAPlayerEntry }): void => {
      if (player.overall < minOverall) return;
      // 階段 4b 第三輪：同一隊對同一球員只能有一張在外報價，但可以「升級」——
      // 舊版第 1 天開的低價報價（例：空間只剩 $3M 時開的 $3M）會佔位 30 天，
      // 之後空間釋放也加不了價，中段球員永遠只有一張低價報價、簽不下來
      // （追蹤：第 3 季市場未簽 476 人，OVR 75–77 要價已降到 $7.7M 仍有
      // 0–30 張報價卻無人簽下）。新版：先算出按目前額度應開的新報價，
      // 若首年比舊報價高就取代舊報價，否則維持舊報價不動。
      const ownOld = (state.offers[player.id] ?? []).find((o) => o.teamId === team.id);
      // 例外選擇（階段 4b 重寫）：出價要用球隊真正有的錢，不能只靠底薪補人。
      // - 自家自由球員：Bird（有資格者），否則走下面的空間邏輯。
      // - 有薪資空間：空間夠要價 → capSpace 按要價開；空間不夠要價但仍可觀
      //   → capSpace 把空間全部開出去（舊版此時直接跳到底薪，$31M 空間的
      //   球隊對 $41M 球星開底薪，滿意度直接歸零）。
      // - 沒空間：稅線下用全額中產（取空間與全額中產較大者開價——本專案的
      //   validateOffer 以稅線為界簡化，未禁帽下球隊用全額中產），超稅用縮水中產。
      // - 以上皆無（空間與中產皆低於底薪水準）才開底薪。
      // room 例外在本專案 validateOffer 下要求「已有薪資空間者不得用」，
      // 且有空間時 capSpace 已能開得比 room 高，故 AI 不另選 room。
      const taxLine = taxLineForSeason(league.currentSeason);
      const fullMle = midLevelAmount('fullMLE', league.currentSeason);
      const taxpayerMle = midLevelAmount('taxpayerMLE', league.currentSeason);
      const roomMle = midLevelAmount('room', league.currentSeason);
      const overTax = payrollInfo.payroll >= taxLine;
      let exception: ExceptionKind | undefined;
      let firstYear = 0;
      // 階段 7：超稅隊不以 Bird 續留中段自家自由球員（見 config
      // taxAwareRenewalMinOverall）——只留 Overall ≥85 的球星；78–84 者
      // 走下面的空間／中產階梯（超稅隊實質只剩縮水中產，球員多半不接受、
      // 轉由有空間的球隊按要價簽走），與 processExpiringContracts 的續約
      // 門檻同一條線。玩家隊不受限（本函式本就不替玩家隊出價）。
      // 修正回合：爭冠／競爭隊 85+ 核心不受稅線 Bird 門檻擋下。
      const overTaxNoBirdRenewal =
        overTax && player.overall < taxRenewalMinOverall(team)
        && !(team.phase !== 'rebuilding' && player.overall >= 85);
      if (entry.prevTeamId === team.id && !overTaxNoBirdRenewal) {
        const rights = contractBirdRights(findContract(league, player.id) ?? null, player);
        if (rights !== 'none') {
          exception = rights === 'full' ? 'bird' : rights === 'early' ? 'earlyBird' : 'nonBird';
          // 階段 9：出價積極度依定位／個性（爭冠小幅溢價搶人、重建不溢價），
          // 且受期望薪資上限封頂（防爛合約，見 BALANCE.ai.behavior）。
          firstYear = Math.min(
            Math.round(entry.askingSalary * offerAskingMult(team)),
            Math.round(expectedSalary(player, league.currentSeason) * maxOfferVsExpected(team)),
            maxSalary(yearsOfService(player, league.currentSeason), salaryCapForSeason(league.currentSeason)),
          );
        }
      }
      // 階段 7：底線溢價是否生效（首年高於要價 ×1.3）——生效者只簽 1 年
      // （見 config floorPremiumDealYears），在下面年限夾取時套用。
      let usedFloorPremium = false;
      if (exception === undefined) {
        // 階段 4b 第二輪：舊版出價前不檢查例外是否已用——每隊每季只有一張
        // 全額／縮水中產，簽下第一人後就用掉，之後 27 天所有中產報價在
        // submitOffer 時全數被擋，市場後段實質停擺（追蹤：第 3 季市場
        // 未簽 427 人，1789 張全額中產＋1261 張縮水中產報價被擋）。
        // 新階梯：先查例外是否已用，用完就往下一檔掉（空間 → 中產 →
        // 剩餘空間 → 空間中產 → 底薪），絕不對已用完的例外出價。
        // 計算新報價時，排除「自己給這名球員的舊報價」佔用的額度（舊報價若被
        // 取代，其佔用即釋放；不排除會讓新報價永遠算不出比舊報價高的價錢）。
        const spaceAvail = effectiveSpace + (ownOld?.exception === 'capSpace' ? (ownOld.annualSalaries[0] ?? 0) : 0);
        const reservedByOthers = (k: ExceptionKind) => reservedException.get(team.id)?.has(k) === true && ownOld?.exception !== k;
        // 階段 10 例外順序：本季用過薪資空間簽約者不得再用全額／縮水中產。
        const capSpaceUsed = (team.exceptionsUsed as Record<string, unknown> | undefined)?.capSpace === true;
        const fullMleFree = !capSpaceUsed && !exceptionUsed(team, 'fullMLE') && !reservedByOthers('fullMLE');
        const taxMleFree = !capSpaceUsed && !exceptionUsed(team, 'taxpayerMLE') && !reservedByOthers('taxpayerMLE');
        const roomFree = payrollInfo.exceptionsAvailable.includes('room') && !reservedByOthers('room');
        if (spaceAvail >= entry.askingSalary) {
          exception = 'capSpace';
          // 階段 4c：底線溢價（見 BALANCE.salary.floorPremiumPct）——低於最低
          // 薪資線且有空間的球隊，可開到要價 × 溢價係數（以可用空間、頂薪為上限）。
          // 只按要價開價時，薪水項與爭冠隊打平、爭冠權重決勝，重建隊永遠搶不
          // 到中段球員，實質薪資逐年崩跌、缺口全靠補發（4b：10 季補發 $5.69B）。
          // 溢價須搭配 scoreOffer 薪水項解封頂（freeAgency.ts）才有效。
          // 注意：底線缺口只決定「是否溢價」，不限制報價金額——底線是下限不是
          // 上限，簽下後薪資超過底線正是目的。已達底線的球隊不溢價，按要價開價。
          const floorGap = Math.max(
            0,
            minSalaryLineForSeason(league.currentSeason)
              - payrollInfo.payroll
              - (reservedSpace.get(team.id) ?? 0),
          );
          // 階段 6b：底線溢價＝要價 ×1.3＋底線缺口分攤（缺口 ÷ 待補名額）。
          // 只給 1.3 倍時，低要價中段球員的溢價仍低於全額中產、搶不贏中產隊
          // （見 config 註解）；缺口分攤讓缺口越大的球隊加碼越多，簽下人後
          // 缺口與名額同步縮小、加碼自然遞減。仍以可用空間與頂薪為上限。
          const floorGapShare = floorGap > 0
            ? Math.round(floorGap / Math.max(1, BALANCE.salary.rosterMaxRegular - standardCountOf(team)))
            : 0;
          firstYear = floorGap > 0
            ? Math.min(
                Math.round(entry.askingSalary * BALANCE.salary.floorPremiumPct) + floorGapShare,
                spaceAvail,
                maxSalary(yearsOfService(player, league.currentSeason), salaryCapForSeason(league.currentSeason)),
              )
            : Math.min(
                Math.round(entry.askingSalary * offerAskingMult(team)),
                spaceAvail,
                Math.round(expectedSalary(player, league.currentSeason) * maxOfferVsExpected(team)),
                maxSalary(yearsOfService(player, league.currentSeason), salaryCapForSeason(league.currentSeason)),
              );
          usedFloorPremium =
            floorGap > 0 &&
            firstYear > Math.round(entry.askingSalary * BALANCE.salary.floorPremiumPct);
        } else if (spaceAvail > 0 && spaceAvail >= fullMle) {
          exception = 'capSpace';
          firstYear = spaceAvail;
        } else if (!overTax && fullMleFree) {
          exception = 'fullMLE';
          firstYear = Math.min(entry.askingSalary, fullMle);
        } else if (spaceAvail > 0) {
          exception = 'capSpace';
          firstYear = spaceAvail;
        } else if (overTax && taxMleFree) {
          exception = 'taxpayerMLE';
          firstYear = Math.min(entry.askingSalary, taxpayerMle);
        } else if (roomFree) {
          exception = 'room';
          firstYear = Math.min(entry.askingSalary, roomMle);
        } else {
          exception = 'minimum';
          firstYear = minimumSalaryForSeason(yearsOfService(player, league.currentSeason), league.currentSeason);
        }
      }
      if (exception === 'capSpace' && firstYear < minimumSalaryForSeason(0, league.currentSeason)) {
        exception = 'minimum';
        firstYear = minimumSalaryForSeason(yearsOfService(player, league.currentSeason), league.currentSeason);
      }
      if (exception === 'minimum') {
        firstYear = minimumSalaryForSeason(yearsOfService(player, league.currentSeason), league.currentSeason);
      }
      // 階段 6b：新球員的底薪羞辱價直接跳過——球隊明明有空間（空間 − hold ≥
      // 要價），只是被未成交報價佔住，開底薪永遠簽不下來又佔用當日額度；
      // 等球星報價有結果、空間釋放後再回頭以溢價出價。真沒空間的球隊
      // （空間 − hold < 要價）不受影響，仍按階梯出價；舊報價升級也不跳過。
      if (!ownOld && exception === 'minimum' && payrollInfo.capSpace - holds >= entry.askingSalary) return;
      // 階段 9 出價上限（防爛合約）：非底線溢價報價首年不得超過期望薪資
      // ×maxOfferVsExpected（定位／個性微調）。底線溢價（守最低薪資線的
      // 1 年約）與補滿溢價是既有校準機制，不在此封頂（見設計文件）。
      if (!usedFloorPremium && exception !== 'minimum') {
        const capUsd = Math.round(
          expectedSalary(player, league.currentSeason) * maxOfferVsExpected(team),
        );
        if (firstYear > capUsd) firstYear = Math.max(capUsd, minimumSalaryForSeason(yearsOfService(player, league.currentSeason), league.currentSeason));
      }
      // 年限夾取（真實 CBA 中產／底薪細分上限，與 validateOffer 一致）：
      // 全額中產 4 年、縮水中產 2 年、空間中產 3 年、底薪 2 年、其餘沿用要價年限。
      // 階段 7：底線溢價報價只簽 1 年（見 config floorPremiumDealYears）。
      const years = Math.min(
        // 階段 9：重建隊不簽長約老將（年限上限依定位／年齡）。
        offerYearsFor(team, player, entry.askingYears),
        exception === 'fullMLE' ? 4 : exception === 'taxpayerMLE' ? 2 : exception === 'room' ? 3 : exception === 'minimum' ? 2 : entry.askingYears,
        usedFloorPremium ? BALANCE.salary.floorPremiumDealYears : entry.askingYears,
      );
      if (firstYear <= 0) return;
      // 新報價沒有比舊報價好（首年相同或更低），維持舊報價，不佔用當日額度。
      if (ownOld && firstYear <= (ownOld.annualSalaries[0] ?? 0)) return;
      // 年薪曲線：每年固定加薪 Math.floor(首年 × 5%)，保證不超過加薪上限
      // （舊版 Math.round(首年 × (1 + 0.05i)) 在 0.05×首年小數 ≥0.5 時四捨
      // 五入多出 $1、剛好超過 5% 上限，第 3 季追蹤有上千張報價因此被擋）。
      const step = Math.floor(firstYear * BALANCE.salary.maxRaiseNonBird);
      const salaries = Array.from({ length: Math.max(1, years) }, (_, i) => firstYear + step * i);
      const offer: Offer = { playerId: player.id, teamId: team.id, years: salaries.length, annualSalaries: salaries, exception };
      // 升級：先撤下舊報價再提交新報價；提交失敗時恢復舊報價（submitOffer
      // 驗證失敗不寫入，見 freeAgency.submitOffer）。
      if (ownOld) {
        state.offers[player.id] = (state.offers[player.id] ?? []).filter((o) => o !== ownOld);
      }
      const r = submitOffer(state, league, offer);
      if (!r.ok && ownOld) {
        (state.offers[player.id] ??= []).push(ownOld);
      }
      results.push({ teamId: team.id, playerId: player.id, ok: r.ok, violations: r.violations });
      if (r.ok) {
        // 階段 4b 第三輪：升級（取代舊報價）不佔用當日出價額度——升級只是修訂
        // 已有的報價；舊版升級也算一張，球隊每天 2 張額度全花在反覆加價上，
        // 新球員永遠輪不到出價（追蹤：OVR 79 球員 30 天 0 張報價）。
        if (!ownOld) made += 1;
        // 同一天內後續出價也要看到這張報價佔用的額度（否則兩張報價共用同一筆錢）；
        // 升級時以「新價減舊價」計淨佔用，舊報價若是中產、改走他種例外時釋放之。
        if (offer.exception === 'capSpace') {
          effectiveSpace -= (offer.annualSalaries[0] ?? 0) - (ownOld?.exception === 'capSpace' ? (ownOld.annualSalaries[0] ?? 0) : 0);
        } else {
          if (ownOld?.exception === 'capSpace') effectiveSpace += ownOld.annualSalaries[0] ?? 0;
          if (offer.exception === 'fullMLE' || offer.exception === 'taxpayerMLE' || offer.exception === 'room') {
            let set = reservedException.get(team.id);
            if (!set) { set = new Set(); reservedException.set(team.id, set); }
            set.add(offer.exception);
          }
        }
        if (ownOld && (ownOld.exception === 'fullMLE' || ownOld.exception === 'taxpayerMLE' || ownOld.exception === 'room') && ownOld.exception !== offer.exception) {
          reservedException.get(team.id)?.delete(ownOld.exception);
        }
      }
      void rng; // 保留：日後 AI 出價順序／隨機決勝用。
    };
    // 階段 9：出價目標依陣容位置缺口＋年齡偏好排序（補位置缺口優先），
    // 只改先後順序、不改金額公式。
    // 效能（階段 9B 修正回合）：分數預計算一次再排序——舊版在比較器內
    // 重算 freeAgentTargetScore（每次掃名單算位置缺口），30 隊 × 30 天
    // 是自由市場最熱路徑。分數值與舊版相同，排序結果不變。
    const targetScores = new Map(
      unsigned.map((item) => [item.player.id, freeAgentTargetScore(league, team, item.player)]),
    );
    const ordered = unsigned.slice().sort((a, b) =>
      targetScores.get(b.player.id)! - targetScores.get(a.player.id)!
      || b.player.overall - a.player.overall
      || (a.player.id < b.player.id ? -1 : 1));
    // 第一輪：新球員（尚無本隊報價者），每天最多 5 張新報價。
    for (const item of ordered) {
      if (made >= BALANCE.freeAgency.maxOffersPerTeamPerDay) break;
      if (hasOwnOffer(item.player.id)) continue;
      consider(item);
    }
    // 第二輪：升級舊報價，只用第一輪剩下的空間，不佔當日額度。
    for (const item of ordered) {
      if (!hasOwnOffer(item.player.id)) continue;
      consider(item);
    }
  }
  return results;
}

// ------------------------------------------------------------------ 自由球員市場驅動

export interface RunFreeAgencyResult {
  daysRun: number;
  signed: number;
  remaining: number;
  stoppedForUserDecision: boolean;
}

/**
 * 跑自由球員市場：每天「AI 出價 → 推進一天」。
 * 玩家球隊的 RFA 收到報價單時停止（等玩家決定配對與否）；
 * 市場無人未簽或跑滿天數時結束。
 */
export function runFreeAgency(
  league: League,
  rng: Rng,
  opts: { days?: number; difficulty?: 'normal' | 'hard'; autoUserTeam?: boolean } = {},
): RunFreeAgencyResult {
  const state = getOrCreateState(league);
  const fa = createFreeAgencyState(league, { rng, difficulty: opts.difficulty ?? 'normal' });
  const maxDays = opts.days ?? 30;
  // 階段 4b 第三輪：重試決定日以市場總天數為上限（見 freeAgencyState.maxDays）；
  // 狀態可能由 resumeOffseason 以預設天數建立，此處以本次市場天數覆寫。
  fa.maxDays = maxDays;
  let daysRun = 0;
  let stoppedForUserDecision = false;
  for (let d = 0; d < maxDays; d++) {
    if (freeAgencyPhase(fa) === 'closed') break;
    // maxDays 是市場總天數、不是每次呼叫的天數：resume 時 dayIndex 已到 30 天
    // 就不再多跑 30 天（否則每次 resume 都推進一個月、RFA 截止日全被跳過——
    // 階段 4 整合修正）。
    if (fa.dayIndex >= maxDays) break;
    aiTeamsMakeOffers(fa, league, rng, { autoUserTeam: opts.autoUserTeam });
    advanceFreeAgencyDay(fa, league, rng);
    daysRun += 1;
    const pendingRfa = pendingRfaMatches(fa).some((r) => r.originalTeamId === league.userTeamId);
    if (pendingRfa) {
      stoppedForUserDecision = true;
      break;
    }
  }
  // 收尾（階段 4 整合修正）：最後一天才開出的 RFA 報價單（截止日為 30 天後＋2 天）
  // 在主迴圈結束時仍未決——主迴圈的暫停檢查只在每天結束時跑，最後一天的
  // 報價單來不及觸發暫停。非玩家球隊的報價單依規則推進到截止日、逾期視為
  // 放棄配對（advanceFreeAgencyDay 處理）；玩家球隊的報價單未決時改停等，
  // 等玩家／自動流程以 resolveRfaMatch 決定，絕不自行推進到逾期。
  const pendingUserRfa = (): boolean =>
    pendingRfaMatches(fa).some((r) => r.originalTeamId === league.userTeamId);
  let guard = 0;
  while (!pendingUserRfa() && pendingRfaMatches(fa).length > 0 && guard < 5) {
    advanceFreeAgencyDay(fa, league, rng);
    daysRun += 1;
    guard += 1;
  }
  if (pendingUserRfa()) stoppedForUserDecision = true;
  const remaining = listUnsignedFreeAgents(fa, league).length;
  // 階段 4 第二輪修正：freeAgencyDone 一旦為 true 就不再翻回 false——
  // 市場已被 endFreeAgencyMarket 提前關閉後，若又呼叫 resumeOffseason，
  // runFreeAgency 會因 phase 已 closed 而立即跳出（daysRun=0、remaining>0），
  // 舊版公式會把已完成的狀態覆寫回 false，步驟顯示倒退回「進行中」。
  state.freeAgencyDone = state.freeAgencyDone || remaining === 0 || daysRun >= maxDays;
  // 修正回合：市場簽約／續約當天同步進資訊事件列表（不等每月檢查點）。
  syncInfoEventsFromLeague(league);
  return { daysRun, signed: Object.values(fa.players).filter((e) => e.decided).length, remaining, stoppedForUserDecision };
}


// ------------------------------------------------------------------ 核心提前續約（階段 9）

export interface CoreExtensionResult {
  attempted: number;
  signed: Array<{ teamId: string; playerId: string; years: number; askingAvg: number }>;
}

/**
 * AI 核心提前續約（階段 9）：合約最後一季（yearsRemaining===1，談判規則
 * 允許的提前續約時點）的賽季中，每月檢查點由 tradeFlow 呼叫——AI 隊
 * 優先續約核心（Overall ≥ BALANCE.ai.behavior.coreExtensionMinOverall
 * 且隊內前 N 人；重建隊只續年輕核心），按球員要價（extensionDemand）
 * 談判，不等休賽期到期才處理，降低核心被放走的機率。
 * 同一球員同一季只嘗試一次（coreExtensionLog 冪等，避免談判破裂冷卻
 * 被每月重複觸發）。玩家隊不自動續約（玩家自己決定，決策事件會提醒）。
 */
/** 續約例外選擇（修正回合）：以 yearsInTeam 推斷的 Bird 等級為準
 * （與 salary.validateOffer 的判定一致）；合約上攜帶的 birdRights
 * 可能高於在隊年數（交易帶入），照合約選例外會被驗證擋下、
 * 核心白白流失。 */
function extensionExceptionFor(player: Player): ExceptionKind {
  if (player.yearsInTeam >= 3) return 'bird';
  if (player.yearsInTeam === 2) return 'earlyBird';
  if (player.yearsInTeam === 1) return 'nonBird';
  return 'capSpace';
}

export function aiExtendCorePlayers(league: League, date: string): CoreExtensionResult {
  ensureEventState(league);
  syncTeamPhases(league, { date });
  const result: CoreExtensionResult = { attempted: 0, signed: [] };
  const log = league.coreExtensionLog!;
  const B = BALANCE.ai.behavior;
  for (const team of league.teams) {
    if (team.id === league.userTeamId) continue;
    for (const player of teamPlayers(league, team.id)) {
      if (!isCoreExtensionCandidate(league, team, player)) continue;
      const seasonLog = log.filter(
        (e) => e.playerId === player.id && e.season === league.currentSeason,
      );
      if (seasonLog.some((e) => e.ok)) continue;
      const demand = extensionDemand(league, player);
      const expected = expectedSalary(player, league.currentSeason + 1);
      const skip = coreRetentionSkip(team, player, expected > 0 ? demand.askingAvg / expected : 1);
      if (skip) {
        // 例外原因只記一次（校準明細用），不反覆嘗試。
        if (!seasonLog.some((e) => e.action === skip)) {
          log.push({
            playerId: player.id, teamId: team.id, season: league.currentSeason,
            date, ok: false, action: skip,
            detail: skip === 'skippedAge'
              ? `${player.age} 歲衰退風險高，不提前續約`
              : skip === 'skippedAsking'
                ? `要價遠超市場價值（要價／期望薪資 ${(demand.askingAvg / Math.max(1, expected)).toFixed(2)}），不提前續約`
                : `士氣 ${Math.round(player.morale ?? 0)} 過低，球員不願留隊`,
          });
        }
        continue;
      }
      // 失敗可重試：每季最多次數、兩次間隔至少 coreExtensionRetryDays 天
      // （例外不合用／空間不足可能因交易而改變；談判冷卻 7 天亦在此間隔內）。
      const attempts = seasonLog.filter((e) => e.action === 'extended' || e.action === 'rejected'
        || e.action == null);
      if (attempts.length >= B.coreExtensionMaxAttemptsPerSeason) continue;
      const lastAttempt = attempts[attempts.length - 1];
      if (lastAttempt && date < addDays(lastAttempt.date, B.coreExtensionRetryDays)) continue;
      const contract = findContract(league, player.id)!;
      void contract;
      // 提前續約年限下限：重建年輕核心簽 3 年（基石）、其餘至少 2 年；
      // 1 年延長在換季後又變到期合約，等於沒續（修正回合實測教訓）。
      const years = team.phase === 'rebuilding'
        ? Math.min(demand.askingYears, 3)
        : Math.max(2, offerYearsFor(team, player, demand.askingYears));
      // 爭冠／競爭隊小幅溢價均薪，確保達到要價（要價隨士氣／戰績浮動）。
      const premium = team.phase === 'contender' ? 1.03 : team.phase === 'competitive' ? 1.01 : 1.0;
      const ask = Math.round(demand.askingAvg * premium);
      const step = Math.floor(ask * BALANCE.salary.maxRaiseNonBird);
      const salaries = Array.from({ length: years }, (_, i) => ask + step * i);
      const exception = extensionExceptionFor(player);
      result.attempted += 1;
      let ext = negotiateExtension(league, player.id, { years, annualSalaries: salaries, exception });
      if (!ext.accepted && exception !== 'capSpace' && exception !== 'bird') {
        ext = negotiateExtension(league, player.id, { years, annualSalaries: salaries, exception: 'capSpace' });
      }
      log.push({
        playerId: player.id, teamId: team.id, season: league.currentSeason,
        date, ok: ext.accepted,
        action: ext.accepted ? 'extended' : 'rejected',
        detail: ext.accepted
          ? `提前續約 ${years} 年、均薪約 $${ask.toLocaleString('en-US')}`
          : `續約被拒：${ext.decisionReason.text}（${ext.violations[0] ?? ''}）`,
      });
      if (ext.accepted) {
        result.signed.push({ teamId: team.id, playerId: player.id, years, askingAvg: ask });
      }
    }
  }
  return result;
}

// ------------------------------------------------------------------ AI 補滿名單／守住最低薪資線

export interface FillRostersResult {
  signed: Array<{ teamId: string; playerId: string }>;
  stillShort: Array<{ teamId: string; standardCount: number; issues: string[] }>;
  floorFixed: Array<{ teamId: string; payroll: number; floor: number }>;
  /** 守底線裁員換人（階段 9B 修正回合第二輪）：名單滿 15 人仍低於底線時
   * 裁掉最便宜的非核心球員騰出名額簽溢價約，被裁者進讓渡名單。 */
  waived: Array<{ teamId: string; playerId: string; deadMoneyTotal: number }>;
}

/**
 * AI 球隊補滿名單＋守住最低薪資線。
 * 順序（階段 9B 修正回合第二輪重排）：先守底線（溢價簽約用掉名額與缺口）、
 * 再補人數到 14 人（底薪）、最後再守一次底線。舊版先以底薪補到 14 人，
 * 低薪隊的名額被底薪約塞滿、缺口只剩 1 個名額可簽溢價約，池子又常已見底，
 * 缺口只能補發（2042 開季 MIA：10 人、缺口 $107.1M、市場池剩 4 人，
 * 底薪補滿後補發 $55.1M）。
 * 守底線三個補強：
 * (1) 市場池見底時擴大候選池至聯盟無合約球員（G League／落選者等，
 *     排除退休／簽約權／讓渡中／已有合約者），登記進市場走同一條驗證簽約
 *     （與 guidedFillUserRosterMinimum 同口徑）；
 * (2) 名單滿 15 人仍低於底線時，裁掉最便宜的非核心球員（Overall <78、
 *     剩餘保障最少者；死錢照計入薪資）騰出名額簽溢價約，每隊每輪至多
 *     3 次（2039 開季 OKC：15 人、缺口 $3.8M，舊版直接 break 補發）；
 * (3) 呼叫端在裁員／讓渡結算後再跑一輪本函式（completeMarketTail／
 *     guided settleOpening），讓裁員造成的缺口也有機會簽人補上。
 */
export function aiFillRosters(league: League, rng: Rng, opts: { autoUserTeam?: boolean } = {}): FillRostersResult {
  const fa = getFreeAgencyState(league);
  const signed: FillRostersResult['signed'] = [];
  const stillShort: FillRostersResult['stillShort'] = [];
  const floorFixed: FillRostersResult['floorFixed'] = [];
  const waived: FillRostersResult['waived'] = [];
  if (!fa) return { signed, stillShort, floorFixed, waived };

  // 市場外無合約池登記（池子見底才用）：取 Overall 最高 40 人登記進市場，
  // 之後走同一條 submitOffer＋signPlayerFromOffer 驗證。rng 供登記決定日
  // （呼叫端傳入的種子 rng，決定性不變）。
  const registerExpandedPool = (): number => {
    const rostered = new Set(league.teams.flatMap((t) => t.rosterIds));
    const candidates = league.players
      .filter((p) => p.teamId === null && !p.draftRights && !p.retired
        && !rostered.has(p.id) && !findContract(league, p.id) && !fa.players[p.id]
        && !waiverStatus(league, p.id).onWaivers)
      .sort((a, b) => b.overall - a.overall || a.age - b.age || (a.id < b.id ? -1 : 1))
      .slice(0, 40);
    for (const p of candidates) {
      addFreeAgentToMarket(fa, league, p.id, null, rng, null, true);
    }
    return candidates.length;
  };

  for (const team of league.teams) {
    // 玩家球隊平時由玩家自己補人；自動模式（autoUserTeam）才由 AI 代補。
    if (team.id === league.userTeamId && !opts.autoUserTeam) continue;
    const signedThisPass = new Set<string>();
    let waiveBudget = 3;

    // ---- 守住最低薪資線（階段 4b 重寫＋9B 第二輪補強）----
    const floorPass = (): void => {
      let floorInfo = payrollBelowFloor(league, team.id);
      while (floorInfo.below) {
        const gap = floorInfo.floor - floorInfo.payroll;
        const count = standardCountOf(team);
        if (count > BALANCE.salary.rosterMaxRegular) break; // 超編先由裁員處理，呼叫端第二輪再補
        if (count >= BALANCE.salary.rosterMaxRegular) {
          // 滿 15 人仍低於底線：裁最便宜的非核心球員騰名額（死錢照計，
          // 被裁者進讓渡名單、期滿進市場；本輪剛簽的人不裁，避免 churn）。
          if (waiveBudget <= 0) break;
          if (listUnsignedFreeAgents(fa, league).length === 0 && registerExpandedPool() === 0) break;
          const cut = teamPlayers(league, team.id)
            .filter((p) => p.overall < 78 && !signedThisPass.has(p.id))
            .map((p) => {
              const c = findContract(league, p.id);
              return {
                player: p,
                guaranteed: c ? remainingGuaranteedSalary(c, league.season.currentDate, league.currentSeason) : 0,
                salary: c ? contractCurrentSalary(c) : 0,
              };
            })
            .sort((a, b) => a.guaranteed - b.guaranteed || a.player.overall - b.player.overall
              || b.salary - a.salary)[0];
          if (!cut) break;
          const r = waivePlayer(league, cut.player.id, { viaWaivers: true, date: league.season.currentDate });
          if (!r.ok) break;
          waived.push({ teamId: team.id, playerId: cut.player.id, deadMoneyTotal: r.deadMoneyTotal });
          waiveBudget -= 1;
          floorInfo = payrollBelowFloor(league, team.id);
          continue;
        }
        const payrollInfo = teamPayroll(team, teamPlayers(league, team.id), league.currentSeason);
        const holds = teamCapHoldsTotal(fa, league, team.id);
        const space = payrollInfo.capSpace - holds;
        const overTax = payrollInfo.payroll >= taxLineForSeason(league.currentSeason);
        const missingPos = missingStructurePositions(league, team);
        let unsigned = listUnsignedFreeAgents(fa, league);
        if (unsigned.length === 0 && registerExpandedPool() > 0) {
          unsigned = listUnsignedFreeAgents(fa, league);
        }
        unsigned = unsigned.sort((a, b) => {
          const cover = (player: Player) => missingPos.some(
            (pos) => player.position === pos || (player.secondaryPositions ?? []).includes(pos)) ? 0 : 1;
          return cover(a.player) - cover(b.player)
            || b.player.overall - a.player.overall || b.entry.askingSalary - a.entry.askingSalary;
        });
        let signedOne = false;
        for (const { player, entry } of unsigned) {
          let exception: ExceptionKind;
          let firstYear: number;
          // 階段 4b 第二輪：先查例外是否已用，用完就往下一檔掉
          // （空間 → 中產 → 空間中產 → 底薪），絕不對已用完的例外出價。
          if (space >= Math.min(entry.askingSalary, gap)) {
            exception = 'capSpace';
            // 階段 7 經濟調校 v3：補滿階段可溢價簽約——缺口按剩餘名額均攤
            // （gap／剩餘名額），球隊為守住底線願意多付錢。單張上限取
            // max(期望薪資 × fillPremiumCapExpectedMultiplier，全額中產），
            // 超過上限的部分不硬簽（見 config 註解）；1 年約不產生棘輪。
            const spotsLeft = Math.max(1, BALANCE.salary.rosterMaxRegular - standardCountOf(team));
            const gapShare = Math.floor(gap / spotsLeft);
            const fillCap = Math.max(
              Math.round(expectedSalary(player, league.currentSeason) * BALANCE.salary.fillPremiumCapExpectedMultiplier),
              midLevelAmount('fullMLE', league.currentSeason),
            );
            firstYear = Math.min(Math.max(entry.askingSalary, gapShare), fillCap, gap, space);
          } else if (!overTax && !exceptionUsed(team, 'fullMLE')
            && (team.exceptionsUsed as Record<string, unknown> | undefined)?.capSpace !== true) {
            exception = 'fullMLE';
            firstYear = Math.min(entry.askingSalary, gap, midLevelAmount('fullMLE', league.currentSeason));
          } else if (space > 0) {
            exception = 'capSpace';
            firstYear = Math.min(space, gap);
          } else if (overTax && !exceptionUsed(team, 'taxpayerMLE')
            && (team.exceptionsUsed as Record<string, unknown> | undefined)?.capSpace !== true) {
            exception = 'taxpayerMLE';
            firstYear = Math.min(entry.askingSalary, gap, midLevelAmount('taxpayerMLE', league.currentSeason));
          } else if (payrollInfo.exceptionsAvailable.includes('room')) {
            exception = 'room';
            firstYear = Math.min(entry.askingSalary, gap, midLevelAmount('room', league.currentSeason));
          } else {
            exception = 'minimum';
            firstYear = minimumSalaryForSeason(yearsOfService(player, league.currentSeason), league.currentSeason);
          }
          // 缺口小於底薪時以底薪簽（小幅超線合法）：舊版 firstYear＝缺口
          // 低於底薪下限直接跳過，缺口 $0.76M 永遠補不上只能補發。
          const minSal = minimumSalaryForSeason(
            yearsOfService(player, league.currentSeason), league.currentSeason);
          if (firstYear < minSal) {
            firstYear = minSal;
            if (exception === 'capSpace' && space < minSal) exception = 'minimum';
          }
          const offer: Offer = {
            playerId: player.id, teamId: team.id, years: 1,
            annualSalaries: [firstYear], exception,
          };
          const r = submitOffer(fa, league, offer);
          if (!r.ok) continue;
          const s = signPlayerFromOffer(fa, league, player.id, offer);
          if (!s.ok) continue;
          signed.push({ teamId: team.id, playerId: player.id });
          signedThisPass.add(player.id);
          signedOne = true;
          break;
        }
        if (!signedOne) break;
        floorInfo = payrollBelowFloor(league, team.id);
      }
    };

    // ---- 補人數到例行賽下限 14 人（底薪；缺 PG/C 覆蓋且未滿 15 人時續補）----
    const fillPass = (): void => {
      const tried = new Set<string>();
      while (standardCountOf(team) < BALANCE.salary.rosterMinRegular
        || (missingStructurePositions(league, team).length > 0
          && standardCountOf(team) < BALANCE.salary.rosterMaxRegular)) {
        const missing = missingStructurePositions(league, team);
        const coversMissing = (player: Player) => missing.length > 0
          && missing.some((pos) => player.position === pos || (player.secondaryPositions ?? []).includes(pos));
        let unsigned = listUnsignedFreeAgents(fa, league)
          .filter(({ player }) => !tried.has(player.id));
        if (unsigned.length === 0 && registerExpandedPool() > 0) {
          unsigned = listUnsignedFreeAgents(fa, league)
            .filter(({ player }) => !tried.has(player.id));
        }
        unsigned = unsigned.sort((a, b) =>
          (coversMissing(a.player) ? 0 : 1) - (coversMissing(b.player) ? 0 : 1) ||
          (a.player.age <= 30 ? 0 : 1) - (b.player.age <= 30 ? 0 : 1) ||
          a.player.age - b.player.age,
        );
        if (unsigned.length === 0) break;
        // 已達 14 人、只為補結構缺口而簽時，池中無覆蓋者即停（不亂簽湊數）。
        if (standardCountOf(team) >= BALANCE.salary.rosterMinRegular
          && missing.length > 0 && !unsigned.some(({ player }) => coversMissing(player))) break;
        const { player } = unsigned[0];
        const offer: Offer = {
          playerId: player.id,
          teamId: team.id,
          years: 1,
          annualSalaries: [minimumSalaryForSeason(yearsOfService(player, league.currentSeason), league.currentSeason)],
          exception: 'minimum',
        };
        const r = submitOffer(fa, league, offer);
        if (!r.ok) {
          tried.add(player.id);
          continue;
        }
        const s = signPlayerFromOffer(fa, league, player.id, offer);
        if (!s.ok) {
          tried.add(player.id);
          continue;
        }
        signed.push({ teamId: team.id, playerId: player.id });
        signedThisPass.add(player.id);
      }
    };

    floorPass();
    fillPass();
    floorPass();
    const after = payrollBelowFloor(league, team.id);
    if (!after.below) floorFixed.push({ teamId: team.id, payroll: after.payroll, floor: after.floor });
    const check = checkRosterLimits(standardCountOf(team), 'regular');
    if (!check.ok) stillShort.push({ teamId: team.id, standardCount: standardCountOf(team), issues: check.issues });
  }
  return { signed, stillShort, floorFixed, waived };
}

export interface ShortfallDistributionResult {
  distributed: Array<{ teamId: string; total: number; entries: Array<{ playerId: string; amount: number }> }>;
  stillBelow: Array<{ teamId: string; payroll: number; floor: number }>;
}

/**
 * 最低薪資線差額補發（階段 4b，真實 NBA 規則）：
 * 開季前仍低於最低薪資線的球隊，差額按現有標準合約球員的年薪比例補發
 * 給自家球員，寫成球隊薪資表上的補發項目（Team.shortfallDistribution），
 * 計入 teamPayroll 的總薪資——補發後開季時低於底線的隊伍為 0。
 * 無標準合約球員可分時（理論上不應發生：名單至少 14 人）列入 stillBelow。
 */
export function distributeShortfall(league: League): ShortfallDistributionResult {
  const distributed: ShortfallDistributionResult['distributed'] = [];
  const stillBelow: ShortfallDistributionResult['stillBelow'] = [];
  for (const team of league.teams) {
    const info = payrollBelowFloor(league, team.id);
    if (!info.below) continue;
    const shortfall = info.floor - info.payroll;
    const salaries = teamPlayers(league, team.id)
      .map((p) => {
        const c = findContract(league, p.id);
        return { playerId: p.id, salary: c ? contractCurrentSalary(c) : 0 };
      })
      .filter((s) => s.salary > 0);
    const totalSalary = salaries.reduce((sum, s) => sum + s.salary, 0);
    if (salaries.length === 0 || totalSalary <= 0) {
      stillBelow.push({ teamId: team.id, payroll: info.payroll, floor: info.floor });
      continue;
    }
    let remaining = shortfall;
    const entries = salaries.map((s, idx) => {
      const amount = idx === salaries.length - 1
        ? remaining
        : Math.floor((shortfall * s.salary) / totalSalary);
      remaining -= amount;
      return { playerId: s.playerId, amount };
    });
    team.shortfallDistribution = { seasonYear: league.currentSeason, total: shortfall, entries };
    recordPersonnelMove(league, {
      type: 'signing',
      teamIds: [team.id],
      playerIds: entries.map((e) => e.playerId),
      description: `${team.id} 總薪資低於最低薪資線 $${shortfall.toLocaleString('en-US')}，差額按年薪比例補發給隊上 ${entries.length} 名球員（最低薪資線差額補發）`,
    });
    distributed.push({ teamId: team.id, total: shortfall, entries });
  }
  return { distributed, stillBelow };
}

export interface TrimRostersResult {
  waived: Array<{ teamId: string; playerId: string; deadMoneyTotal: number }>;
}

/**
 * 開季前裁員（訓練營裁員，階段 4 整合新增）：
 * 休賽期名單上限為 21 人（訓練營），例行賽上限為 15 人；自由球員市場與補滿
 * 後球隊可能超過 15 人，須在開季檢查前裁到 15 人，否則開季檢查永遠不通過。
 * 裁員順序：先裁剩餘保障薪資最少者（死錢最少），再裁 Overall 最低者；
 * 同 Overall 者先裁年薪較高者。玩家球隊平時由玩家自己裁（開季檢查會列出），
 * 自動模式（autoUserTeam）才由 AI 代裁。階段 5 整合：裁員走讓渡名單
 * （viaWaivers: true，2 天讓渡期），不再直接釋出——舊版 viaWaivers: false
 * 的理由是「自動流程無逐日推進、無人處理認領」，現 completeMarketTail
 * 在裁員後即以認領日（＋2 天）跑 aiClaimWaivers、再以結算日（＋3 天）
 * 跑 resolveWaivers（見下方），認領數由連跑腳本統計。
 * 階段 5 修正回合：裁員邏輯抽到 waivers.trimTeamToRegularLimits 共用
 * （本函式僅保留「逐隊呼叫＋玩家球隊跳過」的外殼）。
 */
export function trimRostersToRegularLimit(
  league: League,
  opts: { autoUserTeam?: boolean } = {},
): TrimRostersResult {
  const waived: TrimRostersResult['waived'] = [];
  const date = league.season.currentDate;
  for (const team of league.teams) {
    if (team.id === league.userTeamId && !opts.autoUserTeam) continue;
    const trimmed = trimTeamToRegularLimits(league, team, date);
    waived.push(...trimmed.waived);
  }
  return { waived };
}

export interface OpeningDayEnforcementResult {
  /** 本次裁掉的球員（走讓渡；已立即結算，見 settleWaiversAfterCut）。 */
  waived: Array<{ teamId: string; playerId: string; deadMoneyTotal: number }>;
  /** 讓渡結算中被認領的球員。 */
  claims: Array<{ playerId: string; claimedByTeamId: string }>;
  /** 讓渡期滿無人認領、進入自由球員市場的球員。 */
  cleared: string[];
  /** 裁員後仍超編的球隊（理論上不應發生：裁員失敗時才列入）。 */
  stillOver: Array<{ teamId: string; standardCount: number; issues: string[] }>;
  /** 標準名單低於 14 人的球隊（裁員修不了，須由補滿流程處理；列出供呼叫端檢查）。 */
  belowMin: Array<{ teamId: string; standardCount: number }>;
}

/**
 * 開季強制裁員（階段 5 修正回合）：
 * 進入例行賽時，每隊標準名單須為 14–15 人。休賽期／季前交易
 * 用 21 人上限合法地把球隊推到 16–17 人，之後若無裁員或開季檢查，球隊會
 * 帶著 16 人開季、例行賽規則反而把他鎖死在 16 人；開局資料本身亦超編
 * （MIL／LAC 標準 16 人，見 options-audit-2026-12-08.md）。
 * 本函式在開季第一天前把超編球隊裁回 15 人，沿用既有裁員
 * 邏輯（死錢最少、價值最低者先裁，走讓渡名單），並立即結算讓渡
 * （認領日＋2 天、結算日＋3 天，與 completeMarketTail 同一寫法），避免被裁
 * 球員在無逐日推進的流程裡一直停在讓渡名單上。
 * 適用全部球隊（含玩家球隊：UI 流程的開季檢查已先擋下玩家超編，故玩家隊
 * 在此通常為空操作；腳本流程以此接住開局資料超編）。冪等：名單已合法時
 * 不做任何事，可重複呼叫（中途停止後再次呼叫 runFullSeason 繼續推進時亦然）。
 * 本函式只裁員、不動 phase（上一輪整合修掉的「換季後階段殘留」教訓：
 * 開季檢查不得順手改階段）。
 */
export function enforceOpeningDayRosters(
  league: League,
  opts: { date?: string; autoUserTeam?: boolean } = {},
): OpeningDayEnforcementResult {
  const date = opts.date ?? league.season.currentDate;
  const waived: OpeningDayEnforcementResult['waived'] = [];
  for (const team of league.teams) {
    const trimmed = trimTeamToRegularLimits(league, team, date);
    waived.push(...trimmed.waived);
  }
  const { claims, cleared } = settleWaiversAfterCut(league, date, { autoUserTeam: opts.autoUserTeam });
  const stillOver: OpeningDayEnforcementResult['stillOver'] = [];
  const belowMin: OpeningDayEnforcementResult['belowMin'] = [];
  for (const team of league.teams) {
    const sc = standardCountOf(team);
    if (sc > BALANCE.salary.rosterMaxRegular) {
      const check = checkRosterLimits(sc, 'regular');
      stillOver.push({ teamId: team.id, standardCount: sc, issues: check.issues });
    }
    if (sc < BALANCE.salary.rosterMinRegular) {
      belowMin.push({ teamId: team.id, standardCount: sc });
    }
  }
  return { waived, claims, cleared, stillOver, belowMin };
}

// ------------------------------------------------------------------ 開季檢查

export interface AdvanceGateResult {
  ok: boolean;
  issues: string[];
}

/**
 * 推進到下一季的檢查：全部球隊標準名單 14–15 人，
 * 且無玩家待決事項（到期球員、RFA 配對）。有問題即擋下並列出原因。
 */
export function canAdvanceToNextSeason(league: League): AdvanceGateResult {
  const issues: string[] = [];
  for (const team of league.teams) {
    const check = checkRosterLimits(standardCountOf(team), 'regular');
    for (const issue of check.issues) {
      issues.push(`${team.id}：${issue}`);
    }
  }
  for (const d of getOffseasonPendingDecisions(league)) {
    issues.push(`待決定：${d.description}`);
  }
  return { ok: issues.length === 0, issues };
}

// ------------------------------------------------------------------ 完整休賽期驅動

export interface BeginOffseasonOptions {
  difficulty?: 'normal' | 'hard';
  freeAgencyDays?: number;
  generateCount?: number;
  autoUserTeam?: boolean;
}

export interface BeginOffseasonResult {
  expiring: ProcessExpiringResult;
  freeAgency: RunFreeAgencyResult;
  fill: FillRostersResult;
  /** 階段 5 整合：開季前裁員（走讓渡名單）與其中被認領者
   * （resumeOffseason 的 completeMarketTail 回傳；之前 beginOffseason
   * 只挑部分欄位回傳，trim／claims 被丟掉，連跑腳本量不到裁員與認領）。 */
  trim: TrimRostersResult;
  claims: Array<{ playerId: string; claimedByTeamId: string }>;
  shortfall: ShortfallDistributionResult;
  gate: AdvanceGateResult;
  /** 玩家有待決事項時為 true：自由球員市場尚未跑，待玩家決定後呼叫 resumeOffseason 繼續。 */
  waitingForUser: boolean;
}

export interface StartOffseasonResult {
  expiring: ProcessExpiringResult;
  generatedCount: number;
  waitingForUser: boolean;
}

/**
 * 休賽期第一段：合約到期處理 → 生成補位自由球員。
 * 玩家有待決事項時停下（waitingForUser=true），等玩家逐項決定
 * （resolveUserExpiringDecision）後再呼叫 resumeOffseason。
 * 重複呼叫時不重複處理（已處理過即回傳既有結果）。
 */
export function startOffseason(
  league: League,
  rng: Rng,
  opts: BeginOffseasonOptions = {},
): StartOffseasonResult {
  const state = getOrCreateState(league);
  state.started = true;
  // 階段 7 收尾：先拍季末 Overall 快照（續約門檻用，見 OffseasonState
  // preGrowthOverall 說明），再結算成長——順序不可顛倒。
  if (!state.preGrowthOverall) {
    state.preGrowthOverall = new Map(league.players.map((p) => [p.id, p.overall]));
  }
  // 階段 7：成長結算＋退休判定（在合約到期處理前）。
  // AI 球隊先自動設定訓練（玩家球隊保留手動設定），再結算成長（能力值影響
  // 後續續約／自由球員期望薪資），最後判定退休（退休者直接離隊、不再參與
  // 到期處理）。三者皆為冪等（同一賽季重複呼叫不重複結算／判定）。
  const trained = autoSetTraining(league, rng, { onlyAiTeams: true });
  const growth = applyOffseasonGrowth(league, rng);
  const retirements = processRetirements(league, rng);
  if (trained.length > 0 || growth.entries.length > 0 || retirements.retired.length > 0) {
    state.log.push(
      `成長結算：${growth.entries.length} 人 Overall 變化 ≥1（AI 訓練設定 ${trained.length} 人）；退休 ${retirements.retired.length} 人`,
    );
  }
  // 階段 8：職員休賽期流程（市場刷新 → AI 聘用／解雇 → 職員老化）＋
  // 教練開除檢查（戰績差＋多人不滿）＋季末士氣／化學反應更新。
  // 以 league 上的 phase8StaffSeason 守冪等（同季重入 startOffseason 不重跑）。
  const phase8Rec = league as unknown as Record<string, unknown>;
  if (phase8Rec.phase8StaffSeason !== league.currentSeason) {
    phase8Rec.phase8StaffSeason = league.currentSeason;
    // 階段 8：換季化學反應結算用——先拍下休賽期開始前的舊名單。
    phase8Rec.phase8PrevRosters = Object.fromEntries(
      league.teams.map((t) => [t.id, [...t.rosterIds]]),
    );
    const staffSummary = runOffseasonStaff(league, rng, league.season.currentDate);
    const firedCoaches = fireCoachIfNeeded(league, rng);
    const moraleUpdates = updateMoraleMonthly(league);
    updateChemistryMonthly(league);
    const demands = moraleUpdates.filter((u) => u.tradeRequested).length;
    state.log.push(
      `職員：市場 ${staffSummary.market} 人、AI 開除 ${staffSummary.fired} 人／聘用 ${staffSummary.hired} 人、能力升 ${staffSummary.promoted} 級／降 ${staffSummary.demoted} 級；`
      + `教練開除 ${firedCoaches.length} 人；要求交易新增 ${demands} 人`,
    );
  }
  let expiring = state.expiringResult;
  if (!expiring) {
    expiring = processExpiringContracts(league, rng, { autoUserTeam: opts.autoUserTeam });
  }
  // 階段 6 第二波：重新評估持有中的新秀簽約權（到期失效／Overall ≥60 且有
  // 名單空間者簽下）。在市場建立前處理：簽下者直接進名單、不進自由市場；
  // 未簽下者不進自由球員市場（見 freeAgency.ts 的排除）。seasonYear 與
  // onlyBeforeDraftYear 皆用即將開始的賽季年（upcomingSeasonYear，兩種
  // 換季流程皆正確）：剛選完那屆的保留決定本季不再推翻，從下一季起重評。
  const upcomingYear = upcomingSeasonYear(league);
  const rightsResult = processHeldDraftRights(league, upcomingYear, {
    date: league.season.currentDate,
    onlyBeforeDraftYear: upcomingYear,
  });
  if (rightsResult.signed.length > 0 || rightsResult.expired.length > 0) {
    state.log.push(`簽約權重評：簽下 ${rightsResult.signed.length} 人、到期失效 ${rightsResult.expired.length} 人`);
  }
  let generatedCount = state.generatedCount;
  if (generatedCount === 0) {
    // 階段 4b：每年生成約一屆選秀的人數（預設 60 人，見 BALANCE.salary）。
    const generated = generateReplacementFreeAgents(league, rng, { count: opts.generateCount ?? BALANCE.salary.replacementFreeAgentsPerSeason });
    generatedCount = generated.length;
    state.generatedCount = generatedCount;
  }
  return { expiring, generatedCount, waitingForUser: state.pending.length > 0 };
}

export interface ResumeOffseasonResult {
  freeAgency: RunFreeAgencyResult;
  fill: FillRostersResult;
  trim: TrimRostersResult;
  /** 階段 5 整合：開季前裁員走讓渡後，AI 在認領日認領的球員清單。 */
  claims: Array<{ playerId: string; claimedByTeamId: string }>;
  shortfall: ShortfallDistributionResult;
  gate: AdvanceGateResult;
  waitingForUser: boolean;
}

/**
 * 市場結束後的共用收尾（階段 4 第二輪修正）：
 * AI 補滿名單 → 開季前裁員 → 最低薪資線差額補發 → 開季檢查，
 * 並把休賽期狀態標為自由球員完成（freeAgencyDone=true）。
 * resumeOffseason（跑滿天數）與 endFreeAgencyMarket（提前結束）走同一條收尾，
 * 避免兩條路徑結果不一致（舊版提前結束沒有邏輯層入口，UI 須自行拼裝
 * aiFillRosters＋trim＋shortfall＋手動翻 freeAgencyDone，狀態機缺口即在此）。
 */
function completeMarketTail(
  league: League,
  rng: Rng,
  opts: BeginOffseasonOptions,
): { fill: FillRostersResult; trim: TrimRostersResult; claims: Array<{ playerId: string; claimedByTeamId: string }>; shortfall: ShortfallDistributionResult; gate: AdvanceGateResult } {
  const fill = aiFillRosters(league, rng, { autoUserTeam: opts.autoUserTeam });
  // 開季前裁員：自由球員市場後球隊可能超過例行賽 15 人上限（訓練營上限 21 人），
  // 須裁到 15 人開季檢查才會通過。
  const trim = trimRostersToRegularLimit(league, { autoUserTeam: opts.autoUserTeam });
  // 讓渡結算（階段 5 整合）：裁員走讓渡名單（2 天期），須在期滿前讓 AI 認領——
  // 認領日＝裁員日＋2 天（claimDeadline 當天，aiClaimWaivers 仍可認領），
  // 結算日＝裁員日＋3 天（resolveWaivers 內部的 aiClaimWaivers 已認領不到，
  // 因截止日已過；故認領須顯式先跑，不可只跑 resolveWaivers）。
  // 認領走的球員直接入隊（不進自由球員市場），其餘期滿進市場。
  const claimDate = addDays(league.season.currentDate, 2);
  const settleDate = addDays(league.season.currentDate, 3);
  const claims = aiClaimWaivers(league, { date: claimDate, autoUserTeam: opts.autoUserTeam });
  resolveWaivers(league, { date: settleDate, autoUserTeam: opts.autoUserTeam });
  // 階段 9B 修正回合第二輪：裁員／讓渡結算後再補一輪——裁員可能使球隊
  // 跌破最低薪資線（或名單掉到 14 人以下），被裁者期滿進市場後池子也
  // 變大，此時溢價簽約還補得上就不必補發。第二輪若再裁員換人，
  // 其讓渡一併結算（認領日＋2／結算日＋3，同上）。
  const fill2 = aiFillRosters(league, rng, { autoUserTeam: opts.autoUserTeam });
  fill.signed.push(...fill2.signed);
  fill.waived.push(...fill2.waived);
  fill.floorFixed.push(...fill2.floorFixed);
  fill.stillShort = fill2.stillShort;
  if (fill2.waived.length > 0) {
    claims.push(...aiClaimWaivers(league, { date: claimDate, autoUserTeam: opts.autoUserTeam }));
    resolveWaivers(league, { date: settleDate, autoUserTeam: opts.autoUserTeam });
  }
  // 最低薪資線差額補發（階段 4b）：補滿＋裁員後仍低於底線的球隊，差額按真實規則
  // 補發給自家球員；停等時不補（名單未定，玩家決定後再次 resume 時再補）。
  const shortfall = distributeShortfall(league);
  // 階段 9：休賽期收尾同步定位與資訊事件（重要簽約／續約／教練更換入列）。
  syncTeamPhases(league);
  syncInfoEventsFromLeague(league);
  getOrCreateState(league).freeAgencyDone = true;
  const gate = canAdvanceToNextSeason(league);
  return { fill, trim, claims, shortfall, gate };
}

export interface EndFreeAgencyResult {
  freeAgency: { daysRun: number; signed: number; remaining: number };
  fill: FillRostersResult;
  trim: TrimRostersResult;
  /** 階段 5 整合：開季前裁員走讓渡後，AI 在認領日認領的球員清單。 */
  claims: Array<{ playerId: string; claimedByTeamId: string }>;
  shortfall: ShortfallDistributionResult;
  gate: AdvanceGateResult;
  /** 玩家球隊的 RFA 報價單未決時為 true：市場不關閉，等玩家決定後再呼叫本函式。 */
  waitingForUser: boolean;
}

/**
 * 結束自由球員市場（階段 4 第二輪修正，UI「結束市場，AI 補滿名單」按鈕的
 * 邏輯層入口）：呼叫一次即完成「市場結束、AI 補滿、跳到下一步」，
 * 不需再推進一天：
 * 1. 關閉市場狀態（freeAgencyPhase 即回傳 'closed'，之後推進一天不再復活市場）；
 * 2. AI 補滿名單 → 開季前裁員 → 最低薪資線差額補發（與跑滿天數同一條收尾）；
 * 3. 休賽期狀態標為自由球員完成，開季檢查結果一併回傳。
 * 市場尚未建立時先建立（帶入已釋出者與 RFA 資格報價登記，與 resumeOffseason
 * 同一步驟）；玩家球隊的 RFA 報價單未決時不關閉（waitingForUser=true），
 * 等玩家以 resolveRfaMatch 決定後再呼叫本函式。
 */
export function endFreeAgencyMarket(
  league: League,
  rng: Rng,
  opts: BeginOffseasonOptions = {},
): EndFreeAgencyResult {
  const state = getOrCreateState(league);
  const fa = createFreeAgencyState(league, {
    rng,
    difficulty: opts.difficulty ?? 'normal',
    extraFreeAgents: state.released.map((f) => ({
      playerId: f.playerId,
      prevTeamId: f.prevTeamId,
      prevSalary: f.prevSalary,
      isRfa: f.isRfa,
      qualifyingOffer: f.qualifyingOffer,
      renounced: f.renounced,
    })),
  });
  for (const f of state.released) {
    if (f.isRfa && f.qualifyingOffer !== null && fa.players[f.playerId] && !fa.rfa[f.playerId]) {
      issueQualifyingOffer(fa, league, f.playerId);
    }
  }
  if (pendingRfaMatches(fa).some((r) => r.originalTeamId === league.userTeamId)) {
    return {
      freeAgency: { daysRun: fa.dayIndex, signed: Object.values(fa.players).filter((e) => e.decided).length, remaining: listUnsignedFreeAgents(fa, league).length },
      fill: { signed: [], stillShort: [], floorFixed: [], waived: [] },
      trim: { waived: [] },
      claims: [],
      shortfall: { distributed: [], stillBelow: [] },
      gate: canAdvanceToNextSeason(league),
      waitingForUser: true,
    };
  }
  const daysRun = fa.dayIndex;
  closeFreeAgencyMarket(fa);
  const tail = completeMarketTail(league, rng, opts);
  return {
    freeAgency: {
      daysRun,
      signed: Object.values(fa.players).filter((e) => e.decided).length,
      remaining: listUnsignedFreeAgents(fa, league).length,
    },
    ...tail,
    waitingForUser: false,
  };
}

/**
 * 休賽期第二段（第一段完成且玩家待決事項清空後呼叫）：
 * 建立自由球員市場（帶入已釋出者，RFA 補登記 QO）→ 自由球員市場 →
 * AI 補滿名單 → 開季檢查。
 * RFA 報價單需要玩家配對決定時停下（waitingForUser=true），
 * 玩家以 resolveRfaMatch 決定後可再次呼叫 resumeOffseason 繼續。
 */
export function resumeOffseason(
  league: League,
  rng: Rng,
  opts: BeginOffseasonOptions = {},
): ResumeOffseasonResult {
  const state = getOrCreateState(league);
  const fa = createFreeAgencyState(league, {
    rng,
    difficulty: opts.difficulty ?? 'normal',
    extraFreeAgents: state.released.map((f) => ({
      playerId: f.playerId,
      prevTeamId: f.prevTeamId,
      prevSalary: f.prevSalary,
      isRfa: f.isRfa,
      qualifyingOffer: f.qualifyingOffer,
      renounced: f.renounced,
    })),
  });
  // RFA 資格報價須在市場建立後登記（processExpiringContracts 已算出 QO 金額，
  // 此處補登記；玩家球隊的 QO 由 resolveUserExpiringDecision 處理）
  for (const f of state.released) {
    if (f.isRfa && f.qualifyingOffer !== null && fa.players[f.playerId] && !fa.rfa[f.playerId]) {
      issueQualifyingOffer(fa, league, f.playerId);
    }
  }
  const freeAgency = runFreeAgency(league, rng, {
    days: opts.freeAgencyDays ?? 30,
    difficulty: opts.difficulty ?? 'normal',
    autoUserTeam: opts.autoUserTeam,
  });
  if (freeAgency.stoppedForUserDecision) {
    // 停等時不補滿／不裁員／不補發（玩家尚未決定 RFA，名單未定）；
    // 玩家決定後再次 resume 時再走收尾。
    return {
      freeAgency,
      fill: { signed: [], stillShort: [], floorFixed: [], waived: [] },
      trim: { waived: [] },
      claims: [],
      shortfall: { distributed: [], stillBelow: [] },
      gate: canAdvanceToNextSeason(league),
      waitingForUser: true,
    };
  }
  const tail = completeMarketTail(league, rng, opts);
  return { freeAgency, ...tail, waitingForUser: false };
}

/**
 * 完整休賽期驅動（供 UI／腳本呼叫）：
 * 合約到期處理 → 生成補位自由球員 → 自由球員市場 → AI 補滿名單 → 開季檢查。
 * 玩家待決事項存在時停在第一段（waitingForUser=true），
 * 待玩家決定後呼叫 resumeOffseason 繼續；
 * 回傳的 gate 說明是否可以換季（rolloverSeason 由整合層呼叫）。
 */
export function beginOffseason(
  league: League,
  rng: Rng,
  opts: BeginOffseasonOptions = {},
): BeginOffseasonResult {
  const started = startOffseason(league, rng, opts);
  if (started.waitingForUser) {
    return {
      expiring: started.expiring,
      freeAgency: { daysRun: 0, signed: 0, remaining: 0, stoppedForUserDecision: false },
      fill: { signed: [], stillShort: [], floorFixed: [], waived: [] },
      trim: { waived: [] },
      claims: [],
      shortfall: { distributed: [], stillBelow: [] },
      gate: canAdvanceToNextSeason(league),
      waitingForUser: true,
    };
  }
  const resumed = resumeOffseason(league, rng, opts);
  return {
    expiring: started.expiring,
    freeAgency: resumed.freeAgency,
    fill: resumed.fill,
    trim: resumed.trim,
    claims: resumed.claims,
    shortfall: resumed.shortfall,
    gate: resumed.gate,
    waitingForUser: resumed.waitingForUser,
  };
}

/**
 * 全自動休賽期（供腳本／測試呼叫，階段 4 整合新增）：
 * beginOffseason（autoUserTeam: true）＋ 自動處理玩家球隊的 RFA 配對暫停，
 * 直到自由球員市場跑完、AI 補滿名單為止。
 *
 * RFA 自動配對規則（簡化版 AI 玩家）：報價單均薪 ≤ 該球員期望薪資 ×110% 時配對
 * 留人，否則放走（由開價球隊簽下）；配對簽約若驗證失敗（例如空間不足），
 * 改為放走。玩家在 UI 流程仍手動決定（見 resolveRfaMatch），本函式只供
 * 無人值守的腳本／測試使用。
 * 最多重試 10 輪（每輪一個 RFA 暫停點）；超過仍停等時拋錯並列出待決事項。
 */
export function runOffseasonAuto(
  league: League,
  rng: Rng,
  opts: BeginOffseasonOptions = {},
): BeginOffseasonResult & { rfaAutoDecisions: Array<{ playerId: string; matched: boolean }> } {
  const rfaAutoDecisions: Array<{ playerId: string; matched: boolean }> = [];
  let result = beginOffseason(league, rng, { ...opts, autoUserTeam: true });
  for (let round = 0; round < 10; round++) {
    const fa = getFreeAgencyState(league);
    const pendingUser = fa ? pendingRfaMatches(fa).filter((r) => r.originalTeamId === league.userTeamId) : [];
    // 停等或玩家球隊仍有未決 RFA 報價單時繼續處理；兩者皆無即完成。
    if (!result.waitingForUser && pendingUser.length === 0) break;
    if (pendingUser.length === 0) break;
    for (const rfa of pendingUser) {
      const player = league.players.find((p) => p.id === rfa.playerId);
      const avg = rfa.offerSheet ? Math.round(rfa.offerSheet.annualSalaries.reduce((s, v) => s + v, 0) / rfa.offerSheet.annualSalaries.length) : Number.POSITIVE_INFINITY;
      const expected = player ? expectedSalary(player, league.currentSeason) : 0;
      const wantMatch = player !== undefined && avg <= Math.round(expected * 1.1);
      let decided = resolveRfaMatch(fa, league, rfa.playerId, wantMatch);
      let matched = wantMatch;
      if (!decided.ok && wantMatch) {
        // 配對簽約失敗（例：原球隊標準名單已滿 15 人、無名額）時改放走：
        // 自動流程不自行裁員清名額，寧可讓球員去報價球隊（階段 4 整合修正）。
        decided = resolveRfaMatch(fa, league, rfa.playerId, false);
        matched = false;
      }
      // 報價單已決定（matched 已翻轉）即算完成——即使成交簽約失敗
      // （例：報價球隊空間在報價後被佔用、成交重驗不過），球員仍是自由球員、
      // 之後由補滿流程或下一季處理；只有報價單本身仍未決（matched 仍為 null）
      // 才算自動決定失敗（resolveRfaMatch 放走路徑會先把 matched 設 false 再成交，
      // 故簽約失敗不影響此判斷）。
      const settled = fa.rfa[rfa.playerId]?.matched;
      if (settled === null || settled === undefined) {
        throw new Error(`RFA 配對自動決定失敗：${rfa.playerId}（${decided.violations.join('；')}）`);
      }
      rfaAutoDecisions.push({ playerId: rfa.playerId, matched });
    }
    result = { ...resumeOffseason(league, rng, { ...opts, autoUserTeam: true }), expiring: result.expiring };
  }
  if (result.waitingForUser) {
    const rest = getOffseasonPendingDecisions(league).map((d) => d.description).join('；');
    throw new Error(`休賽期自動流程 10 輪後仍在停等：${rest}`);
  }
  return { ...result, rfaAutoDecisions };
}

/**
 * 休賽期完成後換季（整合層呼叫）：
 * 先檢查開季條件，通過才呼叫 rolloverSeason；未通過時拋錯並列出原因。
 *
 * 只能在「賽季結束、尚未換季」（league.season.phase === 'offseason'）時呼叫，
 * 也就是 UI 逐日推進的流程：季後賽打完 → 頒獎 → 休賽期 → 本函式換季。
 * 腳本流程（runFullSeason）已在賽季結尾內部呼叫過 rolloverSeason
 * （換季後 phase 為 'preseason'），絕對不能再呼叫本函式，否則會重複換季、
 * 跳過一個賽季；腳本流程的休賽期（beginOffseason）直接在新賽季開季前跑，
 * 跑完即可接下一季 runFullSeason，不需換季。
 */
export function completeOffseasonAndRollover(league: League, rng: Rng): ReturnType<typeof rolloverSeason> {
  if (league.season.phase !== 'offseason') {
    throw new Error(
      `不能換季：目前階段為 ${league.season.phase}，不是休賽期（'offseason'）。` +
      `runFullSeason 已在賽季結尾換季過，再換季會跳過一個賽季；` +
      `請確認是 UI 逐日流程（季後賽打完尚未換季）才呼叫 completeOffseasonAndRollover`,
    );
  }
  const gate = canAdvanceToNextSeason(league);
  if (!gate.ok) {
    throw new Error(`不能換季：\n${gate.issues.map((i) => `- ${i}`).join('\n')}`);
  }
  return rolloverSeason(league, rng);
}

/** 供 seasonFlow.ts 讀取休賽期進度（offseasonSteps 的狀態來源）。 */
export function getOffseasonProgress(league: League): { contractsDone: boolean; freeAgencyDone: boolean; started: boolean } {
  const s = states.get(league);
  // 跨季視為未開始（舊季狀態已失效，見 getOrCreateState）。
  if (!s || s.seasonYear !== league.currentSeason) {
    return { started: false, contractsDone: false, freeAgencyDone: false };
  }
  return {
    started: s.started,
    contractsDone: s.contractsDone,
    freeAgencyDone: s.freeAgencyDone,
  };
}

/** 供測試：重設模組狀態（測試間隔離用）。 */
/** 階段 9B：休賽期狀態序列化（guided 同步進 League 存檔，讀檔不重抽）。 */
export function exportOffseasonState(league: League): SerializedOffseasonState | null {
  const s = states.get(league);
  if (!s) return null;
  return {
    seasonYear: s.seasonYear,
    started: s.started,
    contractsDone: s.contractsDone,
    freeAgencyDone: s.freeAgencyDone,
    generatedCount: s.generatedCount,
    pending: structuredClone(s.pending),
    released: structuredClone(s.released),
    expiringResult: s.expiringResult ? structuredClone(s.expiringResult) : null,
    log: [...s.log],
    preGrowthOverall: s.preGrowthOverall ? Object.fromEntries(s.preGrowthOverall) : null,
  };
}

/** 階段 9B：由存檔還原休賽期狀態（覆寫 WeakMap）。 */
export function restoreOffseasonState(league: League, data: SerializedOffseasonState | null): void {
  if (!data) { states.delete(league); return; }
  states.set(league, {
    seasonYear: data.seasonYear,
    started: data.started,
    contractsDone: data.contractsDone,
    freeAgencyDone: data.freeAgencyDone,
    generatedCount: data.generatedCount,
    pending: structuredClone(data.pending ?? []) as PendingDecision[],
    released: structuredClone(data.released ?? []),
    expiringResult: data.expiringResult
      ? (structuredClone(data.expiringResult) as ProcessExpiringResult) : null,
    log: [...(data.log ?? [])],
    preGrowthOverall: data.preGrowthOverall
      ? new Map(Object.entries(data.preGrowthOverall)) : null,
  });
}

export function __clearOffseasonStateForTests(league: League): void {
  states.delete(league);
}
