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
 * 3. 補滿名單：AI 球隊簽底薪補到 13 人、守住最低薪資線；
 *    無選秀前每年生成一批補位自由球員（見 freeAgency.generateReplacementFreeAgents）。
 * 4. 開季檢查：全部球隊名單 13–15 人、雙向 ≤3 人、無待決事項，
 *    才能推進到下一季（見 canAdvanceToNextSeason）。
 *
 * 定位（classifyTeam）：依上季戰績與輪替前 8 人平均 Overall 推算
 * （爭冠／中段／重建），影響 AI 花錢或保留空間。
 *
 * 注意：本模組在換季「前」（offseason phase）執行；換季本身仍由
 * rollover.ts 的 rolloverSeason 執行（整合層在休賽期完成後呼叫）。
 * 狀態存在模組層 WeakMap，不進 league 存檔。
 */
import { BALANCE } from '../config.ts';
import type { Contract, League, Player, Team } from '../types.ts';
import type { Rng } from './rng.ts';
import { createRng, hashSeed } from './rng.ts';
import { rolloverSeason } from './rollover.ts';
import {
  checkRosterLimits,
  midLevelAmount,
  minimumSalary,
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
  recordPersonnelMove,
  standardCountOf,
  teamPlayers,
  yearsOfService,
} from './personnelUtil.ts';
import {
  advanceFreeAgencyDay,
  createFreeAgencyState,
  expectedSalary,
  expectedYears,
  freeAgencyPhase,
  generateReplacementFreeAgents,
  getFreeAgencyState,
  issueQualifyingOffer,
  listUnsignedFreeAgents,
  pendingRfaMatches,
  resolveRfaMatch,
  signPlayerFromOffer,
  submitOffer,
  teamCapHoldsTotal,
  addFreeAgentToMarket,
  type FreeAgencyState,
} from './freeAgency.ts';
import { extensionDemand, negotiateExtension } from './negotiation.ts';
import { payrollBelowFloor, waivePlayer, remainingGuaranteedSalary } from './waivers.ts';

// ------------------------------------------------------------------ 定位

export type TeamPosition = 'contender' | 'competitive' | 'rebuilding';

/**
 * 球隊定位：上季戰績優先（休賽期處理時 wins／losses 仍是上季的），
 * 無戰績資料時以輪替前 8 人平均 Overall 推算。
 * 爭冠：勝率 ≥61%（約 50 勝）或平均 Overall ≥82；
 * 中段：勝率 ≥43%（約 35 勝）或平均 Overall ≥76；其餘重建。
 */
export function classifyTeam(league: League, team: Team): TeamPosition {
  const played = team.wins + team.losses;
  if (played >= 20) {
    const pct = team.wins / played;
    if (pct >= 0.61) return 'contender';
    if (pct >= 0.43) return 'competitive';
    return 'rebuilding';
  }
  const top8 = teamPlayers(league, team.id).sort((a, b) => b.overall - a.overall).slice(0, 8);
  if (top8.length === 0) return 'rebuilding';
  const avg = top8.reduce((s, p) => s + p.overall, 0) / top8.length;
  if (avg >= 82) return 'contender';
  if (avg >= 76) return 'competitive';
  return 'rebuilding';
}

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
  released: Array<{ playerId: string; prevTeamId: string | null; prevSalary: number | null; isRfa: boolean; qualifyingOffer: number | null }>;
  expiringResult: ProcessExpiringResult | null;
  log: string[];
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
    s = { seasonYear: league.currentSeason, started: false, contractsDone: false, freeAgencyDone: false, generatedCount: 0, pending: [], released: [], expiringResult: null, log: [] };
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
          description: `${player ? displayName(player) : rfa.playerId}收到別隊報價單（${rfa.offerSheet?.teamId ?? '?'}），請決定是否配對（${rfa.matchDeadlineDay} 天內）`,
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
  newFreeAgents: Array<{ playerId: string; prevTeamId: string | null; prevSalary: number | null; isRfa: boolean; qualifyingOffer: number | null }>;
  pending: PendingDecision[];
}

/** RFA 資格（簡化）：年資 ≤3 年且前東家發資格報價者。 */
export function isRfaEligible(player: Player, seasonYear: number): boolean {
  return yearsOfService(player, seasonYear) <= 3;
}

function playerOptsOut(league: League, player: Player, contract: Contract): boolean {
  // 球員跳出：市場價值高於目前年薪 5% 以上就跳出（去市場拿更大的約）。
  const market = expectedSalary(player, league.currentSeason);
  return market > contractCurrentSalary(contract) * 1.05;
}

function teamPicksUpOption(league: League, player: Player, contract: Contract): boolean {
  // 球隊執行選項：球員市場價值 ≥ 年薪 90% 就執行（物有所值）。
  const market = expectedSalary(player, league.currentSeason);
  return market >= contractCurrentSalary(contract) * 0.9;
}

/** 球員離隊時從球隊名單移除（標準與雙向兩邊都要清，見下方說明）。 */
function detachFromTeam(team: { rosterIds: string[]; twoWayIds: string[] } | undefined, playerId: string): void {
  if (!team) return;
  team.rosterIds = team.rosterIds.filter((id) => id !== playerId);
  // 雙向名單也要清：舊版只清 rosterIds，到期雙向球員會永遠佔著 twoWayIds，
  // 球隊雙向人數卡在 4 人、之後所有 submitOffer 都被名單檢查擋下
  // （階段 4 整合修正；waivers.ts 的 detachPlayer 本來就兩邊都清）。
  team.twoWayIds = team.twoWayIds.filter((id) => id !== playerId);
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
  result.newFreeAgents.push({ playerId: player.id, prevTeamId: teamId, prevSalary, isRfa: false, qualifyingOffer: null });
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
  opts: { autoUserTeam?: boolean } = {},
): ProcessExpiringResult {
  const state = getOrCreateState(league);
  const result: ProcessExpiringResult = { decisions: [], newFreeAgents: [], pending: [] };
  const expiredIds = new Set((league.expiredContracts ?? []).map((e) => e.playerId));
  const userTeamId = league.userTeamId;
  void rng; // 目前 AI 到期決定皆為確定性規則，rng 保留供日後隨機決勝用。

  for (const contract of [...(league.contracts ?? [])]) {
    const player = findPlayer(league, contract.playerId);
    if (!player || !player.teamId) continue;
    const teamId = player.teamId;
    const isUserTeam = teamId === userTeamId && !opts.autoUserTeam;
    const years = contract.yearsRemaining;

    // ---- 選項（yearsRemaining === 2，選項年是下個賽季）----
    if (years === 2 && (contract.playerOption || contract.teamOption)) {
      if (contract.playerOption) {
        if (isUserTeam) {
          const pending: PendingDecision = {
            kind: 'playerOption', playerId: player.id, teamId,
            description: `${displayName(player)}的球員選項：執行（留隊打最後一年，年薪 $${contractCurrentSalary(contract).toLocaleString('en-US')}）或跳出成為自由球員`,
          };
          result.pending.push(pending);
          state.pending.push(pending);
          continue;
        }
        if (playerOptsOut(league, player, contract)) {
          releaseToFreeAgency(league, player, contract, result, `${displayName(player)}跳出球員選項，成為自由球員`, 'optOut');
        } else {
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
          result.decisions.push({ playerId: player.id, teamId, action: 'teamPickUp', detail: '球隊執行選項，留隊' });
        } else {
          releaseToFreeAgency(league, player, contract, result, `${displayName(player)}的球隊選項未被執行，成為自由球員`, 'teamDecline');
        }
        continue;
      }
    }

    // ---- 到期（yearsRemaining === 1，或殘留的 expiredContracts）----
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
    // AI：核心球員先試續約（報價按談判要價開，含戰績／上場時間／滿意度因素）
    const isCore = player.overall >= 78 && player.age < 32;
    if (isCore) {
      const rights = contractBirdRights(contract, player);
      const exception: ExceptionKind = rights !== 'none' ? (rights === 'full' ? 'bird' : rights === 'early' ? 'earlyBird' : 'nonBird') : 'capSpace';
      const ask = extensionDemand(league, player).askingAvg;
      const yearsWant = expectedYears(player);
      const salaries = Array.from({ length: yearsWant }, (_, i) => Math.round(ask * (1 + 0.05 * i)));
      const ext = negotiateExtension(league, player.id, { years: yearsWant, annualSalaries: salaries, exception });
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
      const qo = Math.max(minimumSalary(yearsOfService(player, league.currentSeason)), Math.round(prevSalary * 1.25));
      player.teamId = null;
      player.pool = 'freeAgent';
      result.newFreeAgents.push({ playerId: player.id, prevTeamId: teamId, prevSalary, isRfa: true, qualifyingOffer: qo });
      result.decisions.push({ playerId: player.id, teamId, action: 'qualifyingOffer', detail: `發出資格報價 $${qo.toLocaleString('en-US')}，成為受限自由球員` });
      continue;
    }
    releaseToFreeAgency(league, player, contract, result, `${displayName(player)}合約到期，未獲續約，成為自由球員`);
  }

  state.contractsDone = result.pending.length === 0;
  state.expiringResult = result;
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
  /** 記錄釋出（供建立市場時帶入 prevTeamId／QO 資訊，避免 pool 掃入時遺失）。 */
  const noteReleased = (isRfa: boolean, qualifyingOffer: number | null): void => {
    if (!state.released.some((r) => r.playerId === player.id)) {
      state.released.push({ playerId: player.id, prevTeamId, prevSalary, isRfa, qualifyingOffer });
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
    removePending();
    return { ok: true, violations: [], detail: `${displayName(player)}執行球員選項，留隊` };
  }
  if (decision.kind === 'teamOption') {
    if (!contract) return { ok: false, violations: ['找不到合約'], detail: '' };
    if (choice === 'teamDecline') {
      const tmp: ProcessExpiringResult = { decisions: [], newFreeAgents: [], pending: [] };
      releaseToFreeAgency(league, player, contract, tmp, `${displayName(player)}的球隊選項未被執行`, 'teamDecline');
      sendToMarket();
      noteReleased(false, null);
      removePending();
      return { ok: true, violations: [], detail: `${displayName(player)}的球隊選項未被執行，成為自由球員` };
    }
    removePending();
    return { ok: true, violations: [], detail: `${displayName(player)}的球隊選項已執行，留隊` };
  }
  // expiring：續約／QO／放棄
  if (!contract) return { ok: false, violations: ['找不到合約'], detail: '' };
  if (choice === 'renounce') {
    const tmp: ProcessExpiringResult = { decisions: [], newFreeAgents: [], pending: [] };
    releaseToFreeAgency(league, player, contract, tmp, `${displayName(player)}合約到期，未獲續約`);
    sendToMarket();
    noteReleased(false, null);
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
    const salaries = opts.annualSalaries ?? Array.from({ length: years }, (_, i) => Math.round(ask * (1 + 0.05 * i)));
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
 * - 重建隊：只簽 25 歲以下或底薪，保留空間。
 * 每隊每天最多 2 張報價；所有報價走 submitOffer（同一批 validate 函式）。 */
export function aiTeamsMakeOffers(
  state: FreeAgencyState,
  league: League,
  rng: Rng,
  opts: { autoUserTeam?: boolean } = {},
): Array<{ teamId: string; playerId: string; ok: boolean; violations: string[] }> {
  const results: Array<{ teamId: string; playerId: string; ok: boolean; violations: string[] }> = [];
  const unsigned = listUnsignedFreeAgents(state, league);
  if (unsigned.length === 0) return results;
  for (const team of league.teams) {
    // 玩家球隊平時不由 AI 出價（等玩家自己操作）；自動模式（autoUserTeam）
    // 把玩家球隊也當 AI 球隊處理（階段 4 整合，供 runOffseasonAuto／腳本用）。
    if (team.id === league.userTeamId && !opts.autoUserTeam) continue;
    const position = classifyTeam(league, team);
    const rosterCount = standardCountOf(team);
    if (rosterCount >= BALANCE.season.rosterMax) continue;
    const payrollInfo = teamPayroll(team, teamPlayers(league, team.id), league.currentSeason);
    const holds = teamCapHoldsTotal(state, league, team.id);
    const effectiveSpace = payrollInfo.capSpace - holds;
    const minOverall = position === 'contender' ? 75 : position === 'competitive' ? 70 : 60;
    const maxAge = position === 'rebuilding' ? 25 : 99;
    let made = 0;
    for (const { player, entry } of unsigned) {
      if (made >= 2) break;
      if (player.overall < minOverall || player.age > maxAge) continue;
      if ((state.offers[player.id] ?? []).some((o) => o.teamId === team.id)) continue;
      // 例外選擇：自家自由球員用 Bird（有資格者），否則空間夠用 capSpace，
      // 否則用全額／納稅人中產（視稅線），最後底薪。
      let exception: ExceptionKind;
      if (entry.prevTeamId === team.id) {
        const rights = contractBirdRights(findContract(league, player.id) ?? null, player);
        exception = rights === 'full' ? 'bird' : rights === 'early' ? 'earlyBird' : rights === 'nonBird' ? 'nonBird' : 'capSpace';
        if (exception === 'capSpace' && effectiveSpace < entry.askingSalary) continue;
      } else if (effectiveSpace >= entry.askingSalary) {
        exception = 'capSpace';
      } else if (payrollInfo.payroll >= taxLineForSeason(league.currentSeason)) {
        exception = 'taxpayerMLE';
      } else if (payrollInfo.payroll >= salaryCapForSeason(league.currentSeason)) {
        exception = 'fullMLE';
      } else {
        exception = 'minimum';
      }
      // 年限夾取（真實 CBA 中產／底薪細分上限，與 validateOffer 一致）：
      // 全額中產 4 年、縮水中產 2 年、空間中產 3 年、底薪 2 年、其餘沿用要價年限。
      const years = Math.min(entry.askingYears, exception === 'fullMLE' ? 4 : exception === 'taxpayerMLE' ? 2 : exception === 'room' ? 3 : exception === 'minimum' ? 2 : entry.askingYears);
      const firstYear = exception === 'minimum'
        ? minimumSalary(yearsOfService(player, league.currentSeason))
        : exception === 'fullMLE'
          ? Math.min(entry.askingSalary, midLevelAmount('fullMLE', league.currentSeason))
          : exception === 'taxpayerMLE'
            ? Math.min(entry.askingSalary, midLevelAmount('taxpayerMLE', league.currentSeason))
            : Math.min(entry.askingSalary, Math.max(effectiveSpace, minimumSalary(0)));
      if (firstYear <= 0) continue;
      const salaries = Array.from({ length: Math.max(1, years) }, (_, i) => Math.round(firstYear * (1 + 0.05 * i)));
      const offer: Offer = { playerId: player.id, teamId: team.id, years: salaries.length, annualSalaries: salaries, exception };
      const r = submitOffer(state, league, offer);
      results.push({ teamId: team.id, playerId: player.id, ok: r.ok, violations: r.violations });
      if (r.ok) made += 1;
      void rng; // 保留：日後 AI 出價順序／隨機決勝用。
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
  state.freeAgencyDone = remaining === 0 || daysRun >= maxDays;
  return { daysRun, signed: Object.values(fa.players).filter((e) => e.decided).length, remaining, stoppedForUserDecision };
}

// ------------------------------------------------------------------ AI 補滿名單／守住最低薪資線

export interface FillRostersResult {
  signed: Array<{ teamId: string; playerId: string }>;
  stillShort: Array<{ teamId: string; standardCount: number; issues: string[] }>;
  floorFixed: Array<{ teamId: string; payroll: number; floor: number }>;
}

/**
 * AI 球隊補滿名單：名單不足 13 人者，以底薪簽市場剩餘自由球員
 * （優先年輕者）；仍不足者由生成球員補上（見 beginOffseason 的生成步驟）。
 * 最低薪資線：低於線者以 1 年約簽市場剩餘球員補到線上
 * （報價走 submitOffer＋validateOffer，超線即停）。
 */
export function aiFillRosters(league: League, rng: Rng, opts: { autoUserTeam?: boolean } = {}): FillRostersResult {
  const fa = getFreeAgencyState(league);
  const signed: FillRostersResult['signed'] = [];
  const stillShort: FillRostersResult['stillShort'] = [];
  const floorFixed: FillRostersResult['floorFixed'] = [];
  void rng; // 保留：日後補位人選隨機決勝用。
  if (!fa) return { signed, stillShort, floorFixed };
  for (const team of league.teams) {
    // 玩家球隊平時由玩家自己補人；自動模式（autoUserTeam）才由 AI 代補。
    if (team.id === league.userTeamId && !opts.autoUserTeam) continue;
    // 補人數到例行賽下限（BALANCE.salary.rosterMinRegular＝14 人）
    // 單一候選人簽不下時換下一個（例：該球員是他隊 RFA、報價單未決而拒絕原球隊
    // 以外隊伍直接報價），而非整隊停補（階段 4 整合修正）；tried 集避免同一人
    // 反覆失敗造成無限迴圈。
    const tried = new Set<string>();
    while (standardCountOf(team) < BALANCE.salary.rosterMinRegular) {
      // 補人優先簽 30 歲以下者；池裡沒有年輕人時改簽最年輕的老將（老將底薪），
      // 而非讓球隊開季缺人——無選秀（階段 6）的多季連跑中，自由球員池的
      // 年輕人三年內就會耗盡（2026-12-08 實測：年輕未簽約者 38→26→13→0），
      // 若堅持只簽年輕人，球隊會掉到 3–7 人、連 5 人先發都排不出來。
      const unsigned = listUnsignedFreeAgents(fa, league)
        .filter(({ player }) => !tried.has(player.id))
        .sort((a, b) =>
          (a.player.age <= 30 ? 0 : 1) - (b.player.age <= 30 ? 0 : 1) ||
          a.player.age - b.player.age,
        );
      if (unsigned.length === 0) break;
      const { player } = unsigned[0];
      const offer: Offer = {
        playerId: player.id,
        teamId: team.id,
        years: 1,
        annualSalaries: [minimumSalary(yearsOfService(player, league.currentSeason))],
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
    }
    // 守住最低薪資線
    const floorInfo = payrollBelowFloor(league, team.id);
    if (floorInfo.below) {
      const gap = floorInfo.floor - floorInfo.payroll;
      const unsigned = listUnsignedFreeAgents(fa, league)
        .sort((a, b) => b.entry.askingSalary - a.entry.askingSalary);
      for (const { player, entry } of unsigned) {
        if (gap <= 0) break;
        if (standardCountOf(team) >= BALANCE.season.rosterMax) break;
        const firstYear = Math.min(entry.askingSalary, gap);
        if (firstYear < minimumSalary(0)) break;
        const offer: Offer = {
          playerId: player.id, teamId: team.id, years: 1,
          annualSalaries: [firstYear], exception: 'capSpace',
        };
        const r = submitOffer(fa, league, offer);
        if (!r.ok) continue;
        const s = signPlayerFromOffer(fa, league, player.id, offer);
        if (!s.ok) continue;
        signed.push({ teamId: team.id, playerId: player.id });
        break;
      }
      const after = payrollBelowFloor(league, team.id);
      if (!after.below) floorFixed.push({ teamId: team.id, payroll: after.payroll, floor: after.floor });
    }
    const check = checkRosterLimits(standardCountOf(team), team.twoWayIds.length, 'regular');
    if (!check.ok) stillShort.push({ teamId: team.id, standardCount: standardCountOf(team), issues: check.issues });
  }
  return { signed, stillShort, floorFixed };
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
 * 自動模式（autoUserTeam）才由 AI 代裁。裁員不走讓渡名單（viaWaivers: false），
 * 直接進入自由球員市場——開季前 48 小時讓渡期在無逐日推進的自動流程中
 * 無人處理認領，直接釋出才是可完成的流程。
 */
export function trimRostersToRegularLimit(
  league: League,
  opts: { autoUserTeam?: boolean } = {},
): TrimRostersResult {
  const waived: TrimRostersResult['waived'] = [];
  const max = BALANCE.salary.rosterMaxRegular;
  for (const team of league.teams) {
    if (team.id === league.userTeamId && !opts.autoUserTeam) continue;
    while (standardCountOf(team) > max) {
      const candidates = teamPlayers(league, team.id)
        .filter((p) => !team.twoWayIds.includes(p.id))
        .map((p) => {
          const contract = findContract(league, p.id);
          const guaranteed = contract
            ? remainingGuaranteedSalary(contract, league.season.currentDate, league.currentSeason)
            : 0;
          const salary = contract ? contractCurrentSalary(contract) : 0;
          return { player: p, guaranteed, salary };
        })
        .sort((a, b) =>
          a.guaranteed - b.guaranteed ||
          a.player.overall - b.player.overall ||
          b.salary - a.salary,
        );
      const cut = candidates[0];
      if (!cut) break;
      const result = waivePlayer(league, cut.player.id, { viaWaivers: false });
      if (!result.ok) break;
      waived.push({ teamId: team.id, playerId: cut.player.id, deadMoneyTotal: result.deadMoneyTotal });
    }
  }
  return { waived };
}

// ------------------------------------------------------------------ 開季檢查

export interface AdvanceGateResult {
  ok: boolean;
  issues: string[];
}

/**
 * 推進到下一季的檢查：全部球隊標準名單 14–15 人、雙向 ≤3 人，
 * 且無玩家待決事項（到期球員、RFA 配對）。有問題即擋下並列出原因。
 */
export function canAdvanceToNextSeason(league: League): AdvanceGateResult {
  const issues: string[] = [];
  for (const team of league.teams) {
    const check = checkRosterLimits(standardCountOf(team), team.twoWayIds.length, 'regular');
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
  let expiring = state.expiringResult;
  if (!expiring) {
    expiring = processExpiringContracts(league, rng, { autoUserTeam: opts.autoUserTeam });
  }
  let generatedCount = state.generatedCount;
  if (generatedCount === 0) {
    const generated = generateReplacementFreeAgents(league, rng, { count: opts.generateCount ?? 12 });
    generatedCount = generated.length;
    state.generatedCount = generatedCount;
  }
  return { expiring, generatedCount, waitingForUser: state.pending.length > 0 };
}

export interface ResumeOffseasonResult {
  freeAgency: RunFreeAgencyResult;
  fill: FillRostersResult;
  trim: TrimRostersResult;
  gate: AdvanceGateResult;
  waitingForUser: boolean;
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
  const fill = freeAgency.stoppedForUserDecision
    ? { signed: [], stillShort: [], floorFixed: [] }
    : aiFillRosters(league, rng, { autoUserTeam: opts.autoUserTeam });
  // 開季前裁員：自由球員市場後球隊可能超過例行賽 15 人上限（訓練營上限 21 人），
  // 須裁到 15 人開季檢查才會通過；停等時不裁（玩家尚未決定 RFA，名單未定）。
  const trim = freeAgency.stoppedForUserDecision
    ? { waived: [] }
    : trimRostersToRegularLimit(league, { autoUserTeam: opts.autoUserTeam });
  const gate = canAdvanceToNextSeason(league);
  return { freeAgency, fill, trim, gate, waitingForUser: freeAgency.stoppedForUserDecision };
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
      fill: { signed: [], stillShort: [], floorFixed: [] },
      gate: canAdvanceToNextSeason(league),
      waitingForUser: true,
    };
  }
  const resumed = resumeOffseason(league, rng, opts);
  return {
    expiring: started.expiring,
    freeAgency: resumed.freeAgency,
    fill: resumed.fill,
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
export function __clearOffseasonStateForTests(league: League): void {
  states.delete(league);
}
