/**
 * 裁員／買斷／讓渡（階段 4）
 * ============================================================
 * - 裁員：剩餘保障薪資變死錢（按剩餘年限逐年認列），球員進自由球員市場；
 *   可選 Stretch：死錢攤成 2N+1 年（N＝剩餘年限），每年認列較少。
 * - 買斷：與球員談折扣金額（少付的錢即省下的薪資）；球員是否接受，
 *   取決於他能否在別隊拿到合約——市場價值高者願意接受較大折扣
 *   （去別隊再賺回來），市場價值低者只接受小折扣。
 * - 讓渡名單（waivers）：被裁球員先進讓渡名單 2 天，期間他隊可認領；
 *   認領方須能吸收整張合約（薪資空間或例外＋名單空間，呼叫同一批
 *   validate 函式）；無人認領才進自由球員市場。
 *   讓渡期間以 waiverStatus 查詢剩幾天；期滿結果以 getWaiverOutcome／
 *   listWaiverOutcomes 查詢（被哪隊認領，或轉自由球員），並寫入異動紀錄。
 * - 不保障合約：在保障日（預設當季 1 月 10 日）前裁掉，該年薪資不產生死錢。
 * - 裁員登記：裁掉的球員 30 天內不得與原球隊簽回（見 personnelUtil.noteWaived）。
 * - 讓渡狀態存在模組層 WeakMap，不進 league 存檔。
 */
import { BALANCE } from '../config.ts';
import type { Contract, League, Player } from '../types.ts';
import { createRng } from './rng.ts';
import type { Rng } from './rng.ts';
import {
  checkRosterLimits,
  minSalaryLineForSeason,
  minimumSalary,
  minimumSalaryForSeason,
  stretchDeadMoney,
  teamPayroll,
  validateOffer,
  type ExceptionKind,
} from './salary.ts';
import {
  addDaysISO,
  buildContract,
  contractCurrentSalary,
  contractGuaranteeDate,
  contractGuaranteedYears,
  contractSalaries,
  displayName,
  findContract,
  findPlayer,
  findTeam,
  noteWaived,
  recordPersonnelMove,
  standardCountOf,
  syncPlayerContractSnapshot,
  teamDeadMoneyList,
  setTeamDeadMoneyList,
  teamPlayers,
  yearsOfService,
  type DeadMoneyEntry,
} from './personnelUtil.ts';
import { addFreeAgentToMarket, expectedSalary, getFreeAgencyState } from './freeAgency.ts';

/** 讓渡期（天）：被裁球員在讓渡名單上停留的天數。 */
export const WAIVER_PERIOD_DAYS = 2;

/** 裁員後不得簽回原球隊的天數（NBA 規則；與 personnelUtil 一致）。 */
export const WAIVE_RE_SIGN_BLOCK_DAYS = 30;

interface WaiverEntry {
  playerId: string;
  waivedByTeamId: string;
  waivedOn: string;
  claimDeadline: string;
  contractSnapshot: {
    type: Contract['type'];
    annualSalaries: number[];
    yearsRemaining: number;
    playerOption: boolean;
    teamOption: boolean;
    noTradeClause: boolean;
    exception: ExceptionKind | null;
  };
}

const waiverLists = new WeakMap<League, Map<string, WaiverEntry>>();

function getWaiverList(league: League): Map<string, WaiverEntry> {
  let m = waiverLists.get(league);
  if (!m) {
    m = new Map();
    waiverLists.set(league, m);
  }
  return m;
}

/** 讓渡期滿結果：被哪隊認領，或無人認領成為自由球員。 */
export interface WaiverOutcome {
  playerId: string;
  outcome: 'claimed' | 'freeAgent';
  /** 認領的球隊；無人認領時為 null。 */
  claimedByTeamId: string | null;
  /** 認領或期滿的日期（YYYY-MM-DD）。 */
  date: string;
}

const waiverOutcomes = new WeakMap<League, Map<string, WaiverOutcome>>();

function getOutcomeMap(league: League): Map<string, WaiverOutcome> {
  let m = waiverOutcomes.get(league);
  if (!m) {
    m = new Map();
    waiverOutcomes.set(league, m);
  }
  return m;
}

/** 兩日期相差天數（YYYY-MM-DD，UTC 計算；b 在 a 之後為正數）。 */
function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/**
 * 查詢球員的讓渡狀態：是否在讓渡名單上、剩幾天、截止日、被哪隊裁掉。
 * 不在名單上時 onWaivers 為 false、其餘欄位為 null（例：已被認領或已期滿）。
 */
export function waiverStatus(
  league: League,
  playerId: string,
): {
  onWaivers: boolean;
  daysRemaining: number | null;
  claimDeadline: string | null;
  waivedByTeamId: string | null;
  waivedOn: string | null;
} {
  const entry = getWaiverList(league).get(playerId);
  if (!entry) {
    return { onWaivers: false, daysRemaining: null, claimDeadline: null, waivedByTeamId: null, waivedOn: null };
  }
  return {
    onWaivers: true,
    daysRemaining: Math.max(0, daysBetween(league.season.currentDate, entry.claimDeadline)),
    claimDeadline: entry.claimDeadline,
    waivedByTeamId: entry.waivedByTeamId,
    waivedOn: entry.waivedOn,
  };
}

/** 查詢某球員的讓渡期滿結果（認領／轉自由球員）；尚未期滿或無紀錄時回傳 null。 */
export function getWaiverOutcome(league: League, playerId: string): WaiverOutcome | null {
  return waiverOutcomes.get(league)?.get(playerId) ?? null;
}

/** 全部讓渡期滿結果（供 UI／測試讀取）。 */
export function listWaiverOutcomes(league: League): WaiverOutcome[] {
  return [...(waiverOutcomes.get(league)?.values() ?? [])];
}

/** 該年薪資是否保障（保障日前裁掉不保障年分不產生死錢）。 */
function guaranteedAmountForYear(
  contract: Contract,
  yearIndex: number,
  waiveDate: string,
  seasonYear: number,
): number {
  const guaranteed = contractGuaranteedYears(contract);
  if (guaranteed[yearIndex] === true) return contractSalaries(contract)[yearIndex] ?? 0;
  // 不保障：保障日前裁掉 → 該年不付；保障日後裁掉 → 已轉保障，全額付。
  const guaranteeDate = contractGuaranteeDate(contract, seasonYear);
  if (waiveDate < guaranteeDate) return 0;
  return contractSalaries(contract)[yearIndex] ?? 0;
}

/**
 * 剩餘保障薪資總額（裁員死錢的基礎）：
 * 之後各年按保障狀態與保障日計算；當季（第 0 年）一律視為已保障
 * （賽季中裁員，當季薪資已開始支付——簡化：當季全額計入死錢）。
 */
export function remainingGuaranteedSalary(
  contract: Contract,
  waiveDate: string,
  seasonYear: number,
): number {
  const salaries = contractSalaries(contract);
  let total = 0;
  for (let i = 0; i < salaries.length; i++) {
    if (i === 0) {
      total += salaries[0];
      continue;
    }
    total += guaranteedAmountForYear(contract, i, waiveDate, seasonYear);
  }
  return total;
}

/** 把死錢加入球隊清單（就地修改 team 物件；amount 為該年認列金額）。 */
function addDeadMoney(
  league: League,
  teamId: string,
  playerId: string,
  amount: number,
  seasons: number,
): void {
  const team = findTeam(league, teamId);
  if (!team || amount <= 0) return;
  const list = teamDeadMoneyList(team);
  list.push({ playerId, amount, seasonsRemaining: seasons });
  setTeamDeadMoneyList(team, list);
}

/** 從名單與合約移除球員（裁員／買斷共用；不寫死錢，由呼叫端決定）。 */
function detachPlayer(league: League, player: Player, contract: Contract | undefined): void {
  const team = player.teamId ? findTeam(league, player.teamId) : undefined;
  if (team) {
    team.rosterIds = team.rosterIds.filter((id) => id !== player.id);
    team.twoWayIds = team.twoWayIds.filter((id) => id !== player.id);
  }
  if (contract && league.contracts) {
    league.contracts = league.contracts.filter((c) => c.id !== contract.id);
  }
  player.teamId = null;
  player.pool = 'freeAgent';
  syncPlayerContractSnapshot(player, null);
}

// ------------------------------------------------------------------ 裁員

export interface WaiveResult {
  ok: boolean;
  violations: string[];
  deadMoneyTotal: number;
  deadMoneyPerYear: number;
  deadMoneySeasons: number;
  viaWaivers: boolean;
}

/**
 * 裁員：
 * - 剩餘保障薪資變死錢（預設按剩餘年限逐年認列：每年＝剩餘總額／剩餘年限）；
 * - stretch=true 時改用 Stretch：攤成 2N+1 年，每年較少。
 * - viaWaivers=true（預設）時球員先進讓渡名單 2 天，期間可被認領；
 *   無人認領才進自由球員市場。viaWaivers=false 時直接進自由球員市場。
 * - 死錢立即寫入球隊死錢清單（計入 teamPayroll 的總薪資）。
 * - 被裁球員進自由球員市場時不佔前東家 cap hold（Bird 權利隨合約終止而
 *   消滅；前東家只剩死錢。2026-12-08 階段 4 修正回合裁決，見
 *   phase4-design.md §14 裁決 3）。買斷者同理（detach 後由 pool 掃入，
 *   prevTeamId 本就為 null）。
 */
export function waivePlayer(
  league: League,
  playerId: string,
  opts: { stretch?: boolean; viaWaivers?: boolean; date?: string; rng?: Rng } = {},
): WaiveResult {
  const player = findPlayer(league, playerId);
  if (!player) return { ok: false, violations: [`找不到球員 ${playerId}`], deadMoneyTotal: 0, deadMoneyPerYear: 0, deadMoneySeasons: 0, viaWaivers: false };
  if (!player.teamId) {
    return { ok: false, violations: [`${displayName(player)}目前沒有球隊，不能裁員`], deadMoneyTotal: 0, deadMoneyPerYear: 0, deadMoneySeasons: 0, viaWaivers: false };
  }
  const teamId = player.teamId;
  const contract = findContract(league, playerId);
  const date = opts.date ?? league.season.currentDate;
  const seasonYear = league.currentSeason;
  const viaWaivers = opts.viaWaivers ?? true;

  let deadMoneyTotal = 0;
  let deadMoneyPerYear = 0;
  let deadMoneySeasons = 0;
  if (contract) {
    deadMoneyTotal = remainingGuaranteedSalary(contract, date, seasonYear);
    const yearsRemaining = Math.max(1, contract.yearsRemaining);
    if (opts.stretch && deadMoneyTotal > 0) {
      const stretched = stretchDeadMoney(deadMoneyTotal, yearsRemaining);
      deadMoneyPerYear = stretched.annual;
      deadMoneySeasons = stretched.seasons;
    } else {
      deadMoneyPerYear = Math.floor(deadMoneyTotal / yearsRemaining);
      deadMoneySeasons = yearsRemaining;
    }
    addDeadMoney(league, teamId, playerId, deadMoneyPerYear, deadMoneySeasons);
  }

  // 讓渡名單：保留合約快照供認領方承接
  if (viaWaivers && contract) {
    const salaries = contractSalaries(contract);
    getWaiverList(league).set(playerId, {
      playerId,
      waivedByTeamId: teamId,
      waivedOn: date,
      claimDeadline: addDaysISO(date, WAIVER_PERIOD_DAYS),
      contractSnapshot: {
        type: contract.type,
        annualSalaries: salaries,
        yearsRemaining: contract.yearsRemaining,
        playerOption: contract.playerOption,
        teamOption: contract.teamOption,
        noTradeClause: contract.noTradeClause,
        exception: (contract as unknown as Record<string, unknown>).signingException as ExceptionKind | null ?? null,
      },
    });
  }

  detachPlayer(league, player, contract);
  noteWaived(league, playerId, teamId, date);
  recordPersonnelMove(league, {
    type: 'waive',
    teamIds: [teamId],
    playerIds: [playerId],
    description: `${teamId} 裁掉 ${displayName(player)}（死錢 $${deadMoneyTotal.toLocaleString('en-US')}${opts.stretch ? '，Stretch 攤提' : ''}${viaWaivers ? '，進入讓渡名單' : ''}）`,
    date,
  });
  if (!viaWaivers) {
    // 直接進市場：裁員即終止合約，前東家 Bird 權利消滅、不佔 cap hold
    // （只剩死錢；見 phase4-design.md §14 裁決 3），故以 renounced 登記。
    addFreeAgentToMarket(getFreeAgencyState(league), league, playerId, teamId, opts.rng ?? defaultRng(), null, true);
  }
  return { ok: true, violations: [], deadMoneyTotal, deadMoneyPerYear, deadMoneySeasons, viaWaivers };
}

// 測試與呼叫端未傳 rng 時的退回：以固定種子產生決定性結果。
let _defaultRng: Rng | null = null;
function defaultRng(): Rng {
  if (!_defaultRng) _defaultRng = createRng(20261208);
  return _defaultRng;
}

// ------------------------------------------------------------------ 買斷

export interface BuyoutResult {
  ok: boolean;
  violations: string[];
  accepted: boolean;
  buyoutAmount: number;
  savedAmount: number;
  reason: string;
}

/**
 * 買斷：球隊提出以折扣價一次付清剩餘保障薪資，球員決定接不接受。
 * 球員接受與否取決於他能否在別隊拿到合約：
 * - 市場價值（期望薪資）越高，越願意接受大折扣（去別隊再賺回來）；
 * - 市場價值低者只接受小折扣（買斷後未必有人要，不能少拿太多）。
 * 接受門檻（簡化模型）：可接受的最大折扣率 ＝ 15% ＋ min(25%, 期望薪資／剩餘薪資 × 25%)。
 * 接受後死錢＝買斷金額，按剩餘年限逐年認列；拒絕則什麼都不發生。
 */
export function buyoutPlayer(
  league: League,
  playerId: string,
  discountPct: number,
  opts: { date?: string } = {},
): BuyoutResult {
  const player = findPlayer(league, playerId);
  if (!player) {
    return { ok: false, violations: [`找不到球員 ${playerId}`], accepted: false, buyoutAmount: 0, savedAmount: 0, reason: '' };
  }
  if (!player.teamId) {
    return { ok: false, violations: [`${displayName(player)}目前沒有球隊，不能買斷`], accepted: false, buyoutAmount: 0, savedAmount: 0, reason: '' };
  }
  if (discountPct < 0 || discountPct >= 1) {
    return { ok: false, violations: ['買斷折扣必須在 0–100% 之間（0%＝全額付清）'], accepted: false, buyoutAmount: 0, savedAmount: 0, reason: '' };
  }
  const teamId = player.teamId;
  const contract = findContract(league, playerId);
  if (!contract) {
    return { ok: false, violations: [`${displayName(player)}沒有合約紀錄，無法買斷`], accepted: false, buyoutAmount: 0, savedAmount: 0, reason: '' };
  }
  const date = opts.date ?? league.season.currentDate;
  const remaining = remainingGuaranteedSalary(contract, date, league.currentSeason);
  const buyoutAmount = Math.round(remaining * (1 - discountPct));
  const savedAmount = remaining - buyoutAmount;

  const marketValue = expectedSalary(player, league.currentSeason);
  const maxDiscount = 0.15 + Math.min(0.25, (marketValue / Math.max(1, remaining)) * 0.25);
  if (discountPct > maxDiscount) {
    return {
      ok: true,
      violations: [],
      accepted: false,
      buyoutAmount,
      savedAmount,
      reason: `${displayName(player)}拒絕買斷：折扣 ${(discountPct * 100).toFixed(0)}% 太高（他最多接受 ${(maxDiscount * 100).toFixed(0)}%——市場價值約 $${marketValue.toLocaleString('en-US')}，買斷後能在別隊賺回來的有限）`,
    };
  }
  const yearsRemaining = Math.max(1, contract.yearsRemaining);
  addDeadMoney(league, teamId, playerId, Math.floor(buyoutAmount / yearsRemaining), yearsRemaining);
  detachPlayer(league, player, contract);
  noteWaived(league, playerId, teamId, date);
  recordPersonnelMove(league, {
    type: 'buyout',
    teamIds: [teamId],
    playerIds: [playerId],
    description: `${teamId} 以 $${buyoutAmount.toLocaleString('en-US')} 買斷 ${displayName(player)}（原剩餘保障薪資 $${remaining.toLocaleString('en-US')}，省下 $${savedAmount.toLocaleString('en-US')}）`,
    date,
  });
  return {
    ok: true,
    violations: [],
    accepted: true,
    buyoutAmount,
    savedAmount,
    reason: `${displayName(player)}接受買斷：折扣 ${(discountPct * 100).toFixed(0)}% 在可接受範圍內（市場價值約 $${marketValue.toLocaleString('en-US')}，買斷後可去別隊再簽約）`,
  };
}

// ------------------------------------------------------------------ 讓渡認領

export interface ClaimResult {
  ok: boolean;
  violations: string[];
  contract?: Contract;
}

/**
 * 認領讓渡名單上的球員：認領方承接整張合約（年薪與年限不變），
 * 須能吸收合約：薪資空間夠（總薪資＋首年年薪 ≤ 薪資帽）或有適用的例外，
 * 且有名單空間。檢查呼叫同一批 validate 函式（validateOffer＋名單檢查）。
 * 認領成功：球員直接加入認領方名單，不進自由球員市場。
 */
export function claimOffWaivers(
  league: League,
  claimingTeamId: string,
  playerId: string,
  opts: { exception?: ExceptionKind; date?: string } = {},
): ClaimResult {
  const entry = getWaiverList(league).get(playerId);
  if (!entry) {
    return { ok: false, violations: [`${playerId} 不在讓渡名單上（可能已被認領或已過讓渡期）`] };
  }
  const player = findPlayer(league, playerId);
  const team = findTeam(league, claimingTeamId);
  if (!player || !team) {
    return { ok: false, violations: ['找不到球員或球隊'] };
  }
  const date = opts.date ?? league.season.currentDate;
  if (date > entry.claimDeadline) {
    return { ok: false, violations: [`讓渡期已過（截止日 ${entry.claimDeadline}），${displayName(player)}已進入自由球員市場`] };
  }
  const exception = opts.exception ?? 'capSpace';
  const offer = {
    playerId,
    teamId: claimingTeamId,
    years: entry.contractSnapshot.annualSalaries.length,
    annualSalaries: [...entry.contractSnapshot.annualSalaries],
    exception,
  };
  const validation = validateOffer(
    { team, players: teamPlayers(league, claimingTeamId), seasonYear: league.currentSeason },
    offer,
  );
  const rosterCheck = checkRosterLimits(standardCountOf(team) + 1, team.twoWayIds.length, 'offseason');
  const violations = [...validation.violations, ...(!rosterCheck.ok ? rosterCheck.issues : [])];
  if (violations.length > 0) return { ok: false, violations };

  const contract = buildContract({
    id: `contract-${playerId}-${claimingTeamId}-claim-${league.currentSeason}`,
    playerId,
    teamId: claimingTeamId,
    type: entry.contractSnapshot.type,
    annualSalaries: [...entry.contractSnapshot.annualSalaries],
    playerOption: entry.contractSnapshot.playerOption,
    teamOption: entry.contractSnapshot.teamOption,
    noTradeClause: entry.contractSnapshot.noTradeClause,
    exception,
    signedOn: date,
  });
  if (!league.contracts) league.contracts = [];
  league.contracts.push(contract);
  player.teamId = claimingTeamId;
  player.pool = undefined;
  team.rosterIds.push(playerId);
  syncPlayerContractSnapshot(player, contract);
  getWaiverList(league).delete(playerId);
  // 讓渡結果：認領方與日期寫入期滿結果紀錄（期滿結算時可查是被誰認領），
  // 同時寫入異動紀錄（Transaction type 'signing'、描述註明「從讓渡名單認領」）。
  getOutcomeMap(league).set(playerId, { playerId, outcome: 'claimed', claimedByTeamId: claimingTeamId, date });
  recordPersonnelMove(league, {
    type: 'signing',
    teamIds: [claimingTeamId],
    playerIds: [playerId],
    description: `${claimingTeamId} 從讓渡名單認領 ${displayName(player)}（承接合約，首年 $${entry.contractSnapshot.annualSalaries[0].toLocaleString('en-US')}）`,
    date,
  });
  return { ok: true, violations: [], contract };
}

/**
 * AI 球隊認領讓渡名單（階段 4 第二輪修正）：
 * 舊版只有手動認領（claimOffWaivers，供 UI 按鈕用），AI 從不認領——
 * 讓渡期滿永遠是「無人認領」，球員直接進自由球員市場。
 * 現由 resolveWaivers 在每日結算時先跑本函式（讓渡期內每天都有機會被認領）：
 * - 順位：戰績最差者優先（NBA 讓渡順位＝戰績倒序；勝場少者先，勝場相同者
 *   敗場多者先，再相同者按隊伍 id 排序，保證決定性）。
 * - 不認領：原裁隊伍（被裁 30 天內不得簽回，見 waivedBlockUntil）、
 *   玩家球隊（須玩家手動認領；autoUserTeam 才代認）。
 * - 值得認領：市場價值（expectedSalary）≥ 合約首年年薪——合約低於市價才撿；
 *   高薪低能者（例：65 OVR 拿 $10M）無人認領，期滿進自由球員市場。
 * - 名單須有空間（標準名單 < 15 人，例行賽上限）；能否吸收合約
 *   （薪資空間或例外）由 claimOffWaivers 的同一批 validate 函式判定，
 *   先試薪資空間，再試底薪（首年為底薪水準者才適用；不燒中產認領）。
 * 認領成功即寫入異動紀錄與期滿結果（claimOffWaivers 內已處理），
 * 回傳認領清單。
 */
export function aiClaimWaivers(
  league: League,
  opts: { date?: string; autoUserTeam?: boolean } = {},
): Array<{ playerId: string; claimedByTeamId: string }> {
  const date = opts.date ?? league.season.currentDate;
  const claimed: Array<{ playerId: string; claimedByTeamId: string }> = [];
  // 讓渡順位：戰績最差者優先（勝場少 → 敗場多 → 隊伍 id）。
  const order = [...league.teams].sort(
    (a, b) => a.wins - b.wins || b.losses - a.losses || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const entries = [...getWaiverList(league).values()]
    .sort((a, b) => (a.claimDeadline < b.claimDeadline ? -1 : a.claimDeadline > b.claimDeadline ? 1 : 0)
      || (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0));
  for (const entry of entries) {
    if (date > entry.claimDeadline) continue; // 已過期者由結算處理，不再認領
    const player = findPlayer(league, entry.playerId);
    if (!player) continue;
    const firstYear = entry.contractSnapshot.annualSalaries[0] ?? 0;
    // 值得認領：市場價值 ≥ 合約首年年薪（合約低於市價才撿）。
    if (expectedSalary(player, league.currentSeason) < firstYear) continue;
    for (const team of order) {
      if (team.id === entry.waivedByTeamId) continue;
      if (team.id === league.userTeamId && !opts.autoUserTeam) continue;
      if (standardCountOf(team) >= BALANCE.salary.rosterMaxRegular) continue;
      const r = claimOffWaivers(league, team.id, entry.playerId, { exception: 'capSpace', date });
      if (r.ok) {
        claimed.push({ playerId: entry.playerId, claimedByTeamId: team.id });
        break;
      }
      // 薪資空間不夠時，首年為底薪水準者可改走底薪認領；其他例外不燒在認領上。
      const min = minimumSalaryForSeason(yearsOfService(player, league.currentSeason), league.currentSeason);
      if (firstYear <= min) {
        const r2 = claimOffWaivers(league, team.id, entry.playerId, { exception: 'minimum', date });
        if (r2.ok) {
          claimed.push({ playerId: entry.playerId, claimedByTeamId: team.id });
          break;
        }
      }
    }
  }
  return claimed;
}

/**
 * 讓渡期結算：截止日已過、無人認領的球員進自由球員市場。
 * 每位期滿者皆記錄結果（outcome 'freeAgent'、claimedByTeamId null）並寫入
 * 異動紀錄（HistoryRecord milestone：「讓渡期滿，無人認領，成為自由球員」），
 * 供之後查詢是被認領或轉自由球員。回傳進入市場的球員 id 清單。
 * 階段 4 第二輪修正：結算前先跑 AI 認領（aiClaimWaivers）——讓渡期內
 * 每天結算時 AI 都有機會認領值得認領的球員，認領走的球員不再進入結算。
 */
export function resolveWaivers(
  league: League,
  opts: { date?: string; rng?: Rng; autoUserTeam?: boolean } = {},
): string[] {
  const date = opts.date ?? league.season.currentDate;
  // 階段 4 第二輪修正：先讓 AI 認領（讓渡期內的球員每天都有機會被認領）；
  // 認領走的球員已離開讓渡名單，不再進入下方的期滿結算。
  aiClaimWaivers(league, { date, autoUserTeam: opts.autoUserTeam });
  const cleared: string[] = [];
  const faState = getFreeAgencyState(league);
  const rng = opts.rng ?? defaultRng();
  for (const [playerId, entry] of [...getWaiverList(league).entries()]) {
    if (date <= entry.claimDeadline) continue;
    getWaiverList(league).delete(playerId);
    const player = findPlayer(league, playerId);
    if (!player) continue;
    getOutcomeMap(league).set(playerId, { playerId, outcome: 'freeAgent', claimedByTeamId: null, date });
    league.history.push({
      id: `hist-${league.currentSeason}-waiver-${league.history.length + 1}`,
      season: league.currentSeason,
      date,
      kind: 'milestone',
      title: `${displayName(player)}讓渡期滿，無人認領，成為自由球員`,
      detail: `原球隊 ${entry.waivedByTeamId} 於 ${entry.waivedOn} 裁掉，${WAIVER_PERIOD_DAYS} 天讓渡期滿無人認領`,
      teamId: entry.waivedByTeamId,
      playerId,
    });
    // 讓渡期滿無人認領：合約已終止，前東家 Bird 權利消滅、不佔 cap hold
    // （只剩死錢；見 phase4-design.md §14 裁決 3），故以 renounced 登記。
    addFreeAgentToMarket(faState, league, playerId, entry.waivedByTeamId, rng, null, true);
    cleared.push(playerId);
  }
  return cleared;
}

/** 讓渡名單現況（供 UI／測試讀取；每筆附 daysRemaining：距截止日剩幾天）。 */
export function listWaiverPlayers(league: League): Array<WaiverEntry & { daysRemaining: number }> {
  return [...getWaiverList(league).values()].map((e) => ({
    ...e,
    daysRemaining: Math.max(0, daysBetween(league.season.currentDate, e.claimDeadline)),
  }));
}

// ------------------------------------------------------------------ 10 天合約到期

/**
 * 10 天合約到期清理：合約移除、球員回自由球員池（不產生死錢，
 * 10 天合約全額已支付且無剩餘保障）。
 * 呼叫端在賽季推進時對到期者呼叫本函式；回傳清理的球員 id。
 */
export function expireTenDayContracts(
  league: League,
  playerIds: string[],
  opts: { date?: string } = {},
): string[] {
  const cleared: string[] = [];
  for (const playerId of playerIds) {
    const contract = findContract(league, playerId);
    const player = findPlayer(league, playerId);
    if (!contract || !player || contract.type !== 'tenDay') continue;
    const teamId = player.teamId;
    detachPlayer(league, player, contract);
    cleared.push(playerId);
    if (teamId) {
      recordPersonnelMove(league, {
        type: 'waive',
        teamIds: [teamId],
        playerIds: [playerId],
        description: `${displayName(player)}的 10 天合約到期，回到自由球員市場`,
        date: opts.date ?? league.season.currentDate,
      });
    }
  }
  return cleared;
}

/** 球隊死錢總額（供 UI／測試讀取；計入 teamPayroll 的總薪資內）。 */
export function teamDeadMoneyTotal(league: League, teamId: string): number {
  const team = findTeam(league, teamId);
  if (!team) return 0;
  return teamDeadMoneyList(team).reduce((s, d) => s + d.amount, 0);
}

/** 供測試：重設模組狀態（測試間隔離用）。 */
export function __clearWaiverStateForTests(league: League): void {
  waiverLists.delete(league);
  waiverOutcomes.delete(league);
}

// 供 freeAgency／offseason 讀取：球隊薪資（含死錢）是否低於最低薪資線。
export function payrollBelowFloor(
  league: League,
  teamId: string,
): { below: boolean; payroll: number; floor: number } {
  const team = findTeam(league, teamId);
  if (!team) return { below: false, payroll: 0, floor: 0 };
  const floor = minSalaryLineForSeason(league.currentSeason);
  const info = teamPayroll(team, teamPlayers(league, teamId), league.currentSeason);
  return { below: info.payroll < floor, payroll: info.payroll, floor };
}
