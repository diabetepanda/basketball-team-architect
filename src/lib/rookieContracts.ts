/**
 * 選後簽約與發展模組（階段 6 第二波）
 * ============================================================
 * - 首輪新秀：4 年新秀級距合約（前 2 年保證，第 3、4 年球隊選項）。
 *   金額＝真實 2025 梯級距表（120%）按薪資帽成長率推算（見
 *   BALANCE.draft.rookieScale2025ByPick 與 salary.ts rookieScaleSalaries；
 *   階段 4 新秀薪資表同一做法），contractSource 標 'estimated'。
 *   新秀級距不佔薪資空間（rookieScale 例外），只檢查名單上限（休賽期 21 人）。
 * - 次輪新秀：2 年底薪合約（第 1 年保證、第 2 年非保證），或保留簽約權
 *   （不佔名單與薪資，3 年後失效，見 BALANCE.draft.secondRoundRightsExpiryYears）。
 * - 球隊選項：rookieOptionDue 判定到期（第 3 年：yearsRemaining===2；
 *   第 4 年：yearsRemaining===1）；AI 依表現與價值決定（期望薪資 ≥
 *   選項年年薪 90% 就執行，與階段 4 teamPicksUpOption 同一門檻）；
 *   玩家隊由 offseason.ts 的 pending 流程決定（見該檔新秀選項分支）。
 * - 夏季聯賽：每隊 5 場簡化比賽（現有 sim 引擎，無比賽畫面），產生數據；
 *   打完後該屆新秀球探誤差半寬 × summerLeagueErrorShrink（0.8）。
 * - 發展聯盟：僅標記 gLeagueAssigned（不進輪替，見 rotation.ts；
 *   仍佔名單與薪資）；成長效果屬階段 7，此處不實作。
 */
import { BALANCE } from '../config.ts';
import { teamNameZh } from './displayText.ts';
import type { Contract, League, Player, SummerLeagueLine } from '../types.ts';
import type { Rng } from './rng.ts';
import {
  rookieScaleSalaries,
  minimumSalaryForSeason,
  checkRosterLimits,
} from './salary.ts';
import {
  buildContract,
  findContract,
  findPlayer,
  findTeam,
  recordPersonnelMove,
  standardCountOf,
  syncPlayerContractSnapshot,
  teamPlayers,
  contractCurrentSalary,
} from './personnelUtil.ts';
import { expectedSalary } from './freeAgency.ts';
import { seasonIdForYear } from './schedule.ts';
import { simulateGame, canSimulate } from './sim.ts';
import { defaultRotation } from './rotation.ts';

// ------------------------------------------------------------------ 簽約共用

function displayName(p: Player): string {
  return p.nameZh ? `${p.nameZh}（${p.name}）` : p.name;
}

/** 簽約後共用收尾：進名單、清簽約權、同步快照、寫異動紀錄。 */
function finishSigning(
  league: League,
  player: Player,
  contract: Contract,
  date: string,
  description: string,
): Contract {
  if (!league.contracts) league.contracts = [];
  league.contracts.push(contract);
  const team = findTeam(league, contract.teamId);
  if (team && !team.rosterIds.includes(player.id)) team.rosterIds.push(player.id);
  player.teamId = contract.teamId;
  player.pool = undefined;
  player.draftRights = null;
  player.nbaRights = null;
  syncPlayerContractSnapshot(player, contract);
  recordPersonnelMove(league, {
    type: 'signing',
    teamIds: [contract.teamId],
    playerIds: [player.id],
    description,
    date,
  });
  return contract;
}

/** 名單檢查（休賽期 21 人上限；新秀級距不佔薪資空間，故只檢查名單）。 */
function rosterHasRoom(league: League, teamId: string): boolean {
  const team = findTeam(league, teamId);
  if (!team) return false;
  const check = checkRosterLimits(standardCountOf(team) + 1, 'offseason');
  return check.ok;
}

// ------------------------------------------------------------------ 首輪：新秀級距合約

/**
 * 首輪新秀簽 4 年新秀級距合約（階段 6 第二波）：
 * 前 2 年保證，第 3、4 年球隊選項；金額依順位、跟薪資帽成長
 * （rookieScaleSalaries：2025 梯 120% 表 × 當季薪資帽／2025 薪資帽）；
 * optionYear 初值為第 3 年賽季標籤（例：2027 屆 → '2029-30'）。
 * 須 player.teamId 已為簽約球隊（選秀時設定）、尚無合約、名單有空間。
 */
export function signRookieScale(
  league: League,
  player: Player,
  pick: number,
  seasonYear: number,
  opts: { date?: string } = {},
): Contract | null {
  if (!player.teamId) return null;
  if (pick < 1 || pick > BALANCE.draft.rookieScale2025ByPick.length) return null;
  if (findContract(league, player.id)) return null;
  if (!rosterHasRoom(league, player.teamId)) return null;
  const date = opts.date ?? league.season.currentDate;
  const salaries = rookieScaleSalaries(pick, seasonYear);
  // 保障日：新秀級距合約沒有 1 月 10 日保障日（前 2 年全額保障，第 3、4 年
  // 是球隊選項、10 月 31 日前決定），故不寫入 guaranteeDate；
  // contractGuaranteeDate 對 rookieScale 回傳 null，視窗不顯示保障日
  // （舊版以簽約季套預設值顯示 2028-01-10，是錯的通用日期，見 personnelUtil.ts）。
  const contract = buildContract({
    id: `contract-${player.id}-rookie-${seasonYear}`,
    playerId: player.id,
    teamId: player.teamId,
    type: 'rookieScale',
    annualSalaries: salaries,
    guaranteed: [true, true, false, false],
    teamOption: true,
    optionYear: seasonIdForYear(seasonYear + 2),
    optionExercised: false,
    exception: 'rookieScale',
    birdYears: 0,
    contractSource: 'estimated',
    signedOn: date,
  });
  return finishSigning(
    league,
    player,
    contract,
    date,
    `${teamNameZh(league, player.teamId)}以首輪第 ${pick} 順位新秀級距簽下 ${displayName(player)}（4 年、首年 $${salaries[0]!.toLocaleString('en-US')}，第 3、4 年球隊選項）`,
  );
}

// ------------------------------------------------------------------ 次輪：底薪合約或保留簽約權

/**
 * 次輪新秀簽 2 年底薪合約（階段 6 第二波）：
 * 第 1 年保證、第 2 年非保證；年薪＝當季 0 年資底薪（跟薪資帽成長）。
 * 須 player.teamId 已為簽約球隊（選秀時設定）或為簽約權持有者
 * （signRightsHeldPlayer 先把 teamId 設為持有者再呼叫本函式）。
 */
export function signSecondRound(
  league: League,
  player: Player,
  seasonYear: number,
  opts: { date?: string } = {},
): Contract | null {
  if (!player.teamId) return null;
  if (findContract(league, player.id)) return null;
  if (!rosterHasRoom(league, player.teamId)) return null;
  const date = opts.date ?? league.season.currentDate;
  const years = BALANCE.draft.secondRoundContractYears;
  const salaries = Array.from({ length: years }, (_, i) =>
    minimumSalaryForSeason(0, seasonYear + i),
  );
  const guaranteed = salaries.map((_, i) => i === 0);
  // 保障日：第 2 年非保障，該年保障日為第 2 年賽季的 1 月 10 日
  // （例：2027 簽約 → 第 2 年是 2028-29 賽季 → 2029-01-10；不是簽約季的
  // 翌年 1 月 10 日 2028-01-10）。寫入合約的絕對日期，顯示與死錢共用此值。
  const contract = buildContract({
    id: `contract-${player.id}-2nd-${seasonYear}`,
    playerId: player.id,
    teamId: player.teamId,
    type: 'minimum',
    annualSalaries: salaries,
    guaranteed,
    guaranteeDate: `${seasonYear + 2}-01-10`,
    exception: 'minimum',
    birdYears: 0,
    contractSource: 'estimated',
    signedOn: date,
  });
  return finishSigning(
    league,
    player,
    contract,
    date,
    `${teamNameZh(league, player.teamId)}以次輪新秀底薪簽下 ${displayName(player)}（${years} 年、首年 $${salaries[0]!.toLocaleString('en-US')}）`,
  );
}

/**
 * 保留次輪新秀簽約權（不簽約）：球員離隊為自由身（pool 'freeAgent'），
 * 不佔名單與薪資；簽約權在選中球隊手上，到期年＝選秀年＋3
 * （BALANCE.draft.secondRoundRightsExpiryYears），到期後失效、球員
 * 成為一般自由球員。
 */
export function holdDraftRights(
  league: League,
  player: Player,
  seasonYear: number,
  opts: { date?: string } = {},
): void {
  const holderId = player.draftRights?.teamId ?? player.teamId;
  if (!holderId) return;
  const team = findTeam(league, holderId);
  if (team) {
    team.rosterIds = team.rosterIds.filter((id) => id !== player.id);
  }
  player.teamId = null;
  player.pool = 'freeAgent';
  player.draftRights = {
    teamId: holderId,
    expiryYear: seasonYear + BALANCE.draft.secondRoundRightsExpiryYears,
  };
  player.nbaRights = holderId;
  syncPlayerContractSnapshot(player, null);
  recordPersonnelMove(league, {
    type: 'draft',
    teamIds: [holderId],
    playerIds: [player.id],
    description: `${teamNameZh(league, holderId)}暫不簽下次輪新秀 ${displayName(player)}，保留簽約權至 ${seasonIdForYear(seasonYear + BALANCE.draft.secondRoundRightsExpiryYears)} 賽季（不佔名單與薪資）`,
    date: opts.date ?? league.season.currentDate,
  });
}

/**
 * 簽下持有簽約權的球員（休賽期重新評估用）：
 * 須簽約權在該隊手上；以次輪底薪合約簽下（2 年）。
 */
export function signRightsHeldPlayer(
  league: League,
  player: Player,
  seasonYear: number,
  opts: { date?: string } = {},
): Contract | null {
  const holderId = player.draftRights?.teamId;
  if (!holderId || player.teamId !== null) return null;
  player.teamId = holderId;
  const signed = signSecondRound(league, player, seasonYear, opts);
  if (!signed) player.teamId = null;
  return signed;
}

/**
 * 每年休賽期重新評估持有中的簽約權（階段 6 第二波）：
 * - 到期者（expiryYear ≤ seasonYear）→ 簽約權失效，球員成為一般自由球員；
 * - 未到期者：持有隊有名單空間且球員 Overall ≥ 60 者簽下（2 年底薪），
 *   其餘繼續持有。
 * - onlyBeforeDraftYear：只評估該年「之前」選進的球員（預設不過濾）。
 *   休賽期流程傳入即將開始的賽季年：剛選完那屆的保留決定（選秀當下依球探
 *   評估做的）本季不再推翻，從下一季起才重新評估。
 * 回傳 { signed, expired }（球員 id 陣列）。
 */
export function processHeldDraftRights(
  league: League,
  seasonYear: number,
  opts: { date?: string; onlyBeforeDraftYear?: number } = {},
): { signed: string[]; expired: string[] } {
  const signed: string[] = [];
  const expired: string[] = [];
  const date = opts.date ?? league.season.currentDate;
  for (const player of [...league.players]) {
    if (!player.draftRights || player.teamId !== null) continue;
    if (opts.onlyBeforeDraftYear !== undefined && (player.draftYear ?? Infinity) >= opts.onlyBeforeDraftYear) continue;
    const holderId = player.draftRights.teamId;
    if (player.draftRights.expiryYear <= seasonYear) {
      player.draftRights = null;
      player.nbaRights = null;
      expired.push(player.id);
      recordPersonnelMove(league, {
        type: 'draft',
        teamIds: [holderId],
        playerIds: [player.id],
        description: `${teamNameZh(league, holderId)}對 ${displayName(player)} 的簽約權到期失效，球員成為一般自由球員`,
        date,
      });
      continue;
    }
    if (player.overall >= 60 && rosterHasRoom(league, holderId)) {
      const c = signRightsHeldPlayer(league, player, seasonYear, { date });
      if (c) signed.push(player.id);
    }
  }
  return { signed, expired };
}

/** 簽約權到期失效（單獨呼叫用；processHeldDraftRights 內部亦用同一邏輯）。 */
export function expireDraftRights(league: League, seasonYear: number): Player[] {
  const out: Player[] = [];
  for (const player of league.players) {
    if (player.draftRights && player.teamId === null && player.draftRights.expiryYear <= seasonYear) {
      player.draftRights = null;
      player.nbaRights = null;
      out.push(player);
    }
  }
  return out;
}

// ------------------------------------------------------------------ 球隊選項（第 3、4 年）

/**
 * 新秀合約選項是否到期（階段 6 第二波）：
 * - 第 3 年選項：yearsRemaining === 2（選項年為下個賽季，即合約第 3 年）；
 * - 第 4 年選項：yearsRemaining === 1（選項年為下個賽季，即合約第 4 年）。
 * 非新秀級距合約、無球隊選項、或 optionYear 已清空者回傳 null。
 * 注意：通用選項分支（offseason.ts）只處理 yearsRemaining === 2；
 * 第 4 年選項須由本函式在該檔開頭先攔截，否則會被誤當到期合約續約／放棄。
 */
export function rookieOptionDue(contract: Contract): 'year3' | 'year4' | null {
  if (contract.type !== 'rookieScale' || !contract.teamOption) return null;
  if (!contract.optionYear) return null;
  if (contract.yearsRemaining === 2) return 'year3';
  if (contract.yearsRemaining === 1) return 'year4';
  return null;
}

/**
 * AI 決定新秀球隊選項（沿用階段 4 teamPicksUpOption 同一門檻）：
 * 球員期望薪資 ≥ 選項年年薪 90% 就執行。
 */
export function aiDecideRookieOption(league: League, player: Player, contract: Contract): boolean {
  const market = expectedSalary(player, league.currentSeason);
  return market >= contractCurrentSalary(contract) * 0.9;
}

/**
 * 執行新秀球隊選項（階段 6 第二波）：
 * - 選項年改為保障年（guaranteed[0] = true，salaryByYear[0] 即為選項年年薪）；
 * - optionExercised = true；
 * - 第 3 年執行後 optionYear 前進為第 4 年賽季標籤；
 *   第 4 年執行後 optionYear 清空（無更多選項，合約走完即到期）。
 * 合約其餘欄位（yearsRemaining、salaryByYear）不動。
 */
export function applyRookieOptionPickup(
  league: League,
  contract: Contract,
  due: 'year3' | 'year4',
): void {
  if (contract.guaranteed.length > 0) contract.guaranteed[0] = true;
  contract.optionExercised = true;
  if (due === 'year3') {
    contract.optionYear = seasonIdForYear(league.currentSeason + 2);
  } else {
    contract.optionYear = null;
  }
}

// ------------------------------------------------------------------ 夏季聯賽

export interface SummerLeagueResult {
  lines: SummerLeagueLine[];
  gamesPlayed: number;
  teamsPlayed: number;
}

/**
 * 夏季聯賽參賽資格（階段 7，門檻見 BALANCE.draft.summerLeague）：
 * - 本屆新秀（draftYear＝draftYear 參數）一律可參加；
 * - 其餘者：年資 ≤3（draftYear 計，無 draftYear 者以 yearsInTeam 計；兩者
 *   皆無且年輕 ≤23 歲者視為首年未選秀新秀）、Overall < 80（低於先發水準）、
 *   合約剩餘 ≤2 年；年資 1–2 年者即使剩 3–4 年也可參加（真實名單的新秀
 *   拿 3–4 年標準合約，不能只看剩餘年數，否則 1–2 年級生會被自己的新秀
 *   約排除）；年資 3 年且剩 3 年以上者不參加；
 * - 無合約者（不應出現在名單內）視為不合格。
 * 回傳 false 者絕不進夏季聯賽名單（主力如 Wembanyama 96 分即被擋下）。
 */
export function isSummerLeagueEligible(
  league: League,
  player: Player,
  draftYear: number,
): boolean {
  const cfg = BALANCE.draft.summerLeague;
  if (player.draftYear === draftYear) return true;
  // 年資：有選秀年者以選秀年計；無選秀年者以在隊年資計；兩者皆無（選秀年
  // 未填且在隊 0 年）且年輕（≤23 歲）者視為首年未選秀新秀。
  let serviceYears =
    typeof player.draftYear === 'number'
      ? draftYear - player.draftYear
      : player.yearsInTeam;
  if (serviceYears < 1 && player.age <= 23) serviceYears = 1;
  if (!Number.isFinite(serviceYears) || serviceYears < 1 || serviceYears > cfg.maxServiceYears) return false;
  if (player.overall >= cfg.maxOverall) return false;
  const contract = findContract(league, player.id);
  if (!contract) return false;
  // 合約剩 2 年內者可參加；年資 1–2 年者即使剩 3–4 年也可參加——真實名單
  // 的新秀拿的是 3–4 年標準合約（非 rookieScale），不能只看剩餘年數，
  // 否則 1–2 年級生會被自己的新秀約排除（階段 7 探針：真實名單僅 61 人合格）。
  if (contract.yearsRemaining <= cfg.maxContractYearsRemaining) return true;
  if (serviceYears <= 2 && contract.yearsRemaining <= cfg.maxContractYearsRemaining + 2) return true;
  return false;
}

// ------------------------------------------------------------------ 夏季聯賽

/**
 * 夏季聯賽（階段 6 第二波）：每隊 5 場簡化比賽（現有 sim 引擎，
 * 無比賽畫面、不寫入 league.games、不影響戰績與球員數據累積）。
 * 參賽陣容＝隊內符合 isSummerLeagueEligible 者（本屆新秀＋第二年／邊緣
 * 年輕球員；主力不在內）；不足 minSquadSize 人者該隊不參賽（舊版以最年
 * 輕者補滿到 8 人，會把主力拉進來，階段 7 修正）；上限 maxSquadSize 人。
 * 賽後：該屆選秀班的球探誤差半寬 × summerLeagueErrorShrink（0.8），
 * 下次評估更準（見 scouting.ts estimateProspect）。
 * 回傳每人場均（ppg／rpg／apg，小數 1 位）供 DraftResult 歸檔。
 */
export function runSummerLeague(
  league: League,
  draftYear: number,
  rng: Rng,
  opts: { date?: string } = {},
): SummerLeagueResult {
  const date = opts.date ?? league.season.currentDate;
  const gamesPerTeam = BALANCE.draft.summerLeagueGames;
  const squads = new Map<string, Player[]>();
  for (const team of league.teams) {
    const squad = teamPlayers(league, team.id)
      .filter((p) => isSummerLeagueEligible(league, p, draftYear))
      .sort((a, b) => a.age - b.age || b.overall - a.overall)
      .slice(0, BALANCE.draft.summerLeague.maxSquadSize);
    if (squad.length >= BALANCE.draft.summerLeague.minSquadSize) squads.set(team.id, squad);
  }
  const teamIds = [...squads.keys()];
  const totals = new Map<string, { teamId: string; games: number; points: number; rebounds: number; assists: number }>();
  const note = (box: { playerId: string; points: number; rebounds: number; assists: number }, teamId: string): void => {
    const t = totals.get(box.playerId) ?? { teamId, games: 0, points: 0, rebounds: 0, assists: 0 };
    t.games += 1;
    t.points += box.points;
    t.rebounds += box.rebounds;
    t.assists += box.assists;
    totals.set(box.playerId, t);
  };
  let gamesPlayed = 0;
  // 5 輪循環：每輪旋轉配對，確保每隊每輪打 1 場、共 5 場。
  for (let round = 0; round < gamesPerTeam; round++) {
    const order = [...teamIds];
    for (let r = 0; r < round; r++) order.push(order.shift()!);
    for (let i = 0; i + 1 < order.length; i += 2) {
      const homeId = order[i]!;
      const awayId = order[i + 1]!;
      const homeSquad = squads.get(homeId)!;
      const awaySquad = squads.get(awayId)!;
      const homeRotation = defaultRotation(homeSquad);
      const awayRotation = defaultRotation(awaySquad);
      if (!canSimulate(homeRotation).ok || !canSimulate(awayRotation).ok) continue;
      const result = simulateGame(
        {
          gameId: `sl-${draftYear}-r${round + 1}-${homeId}-vs-${awayId}`,
          date,
          season: draftYear,
          home: { teamId: homeId, players: homeSquad, rotation: homeRotation, isBackToBack: false },
          away: { teamId: awayId, players: awaySquad, rotation: awayRotation, isBackToBack: false },
        },
        rng,
      );
      for (const box of result.game.boxScore) {
        const owner = homeSquad.some((p) => p.id === box.playerId) ? homeId : awayId;
        note(box, owner);
      }
      gamesPlayed += 1;
    }
  }
  const lines: SummerLeagueLine[] = [...totals.entries()]
    .filter(([, t]) => t.games > 0)
    .map(([playerId, t]) => ({
      playerId,
      teamId: t.teamId,
      games: t.games,
      ppg: Math.round((t.points / t.games) * 10) / 10,
      rpg: Math.round((t.rebounds / t.games) * 10) / 10,
      apg: Math.round((t.assists / t.games) * 10) / 10,
    }))
    .sort((a, b) => b.ppg - a.ppg);
  // 球探誤差縮小：該屆選秀班（已選＋落選皆含）半寬 × 0.8。
  for (const prospect of league.prospects ?? []) {
    if (prospect.draftYear === draftYear) prospect.summerLeagueShrink = BALANCE.draft.summerLeagueErrorShrink;
  }
  return { lines, gamesPlayed, teamsPlayed: teamIds.length };
}

// ------------------------------------------------------------------ 發展聯盟（標記 only，成長效果屬階段 7）

export function isGLeagueAssigned(player: Player): boolean {
  return player.gLeagueAssigned === true;
}

/**
 * 下放發展聯盟（階段 6 第二波）：僅標記 gLeagueAssigned = true，
 * rotation.ts 的 defaultRotation 會排除該球員（不進輪替）；
 * 仍佔名單與薪資（照現實）。成長效果屬階段 7，此處不實作。
 */
export function assignToGLeague(league: League, playerId: string): { ok: boolean; violations: string[] } {
  const player = findPlayer(league, playerId);
  if (!player) return { ok: false, violations: [`找不到球員 ${playerId}`] };
  if (!player.teamId) return { ok: false, violations: ['自由球員無法下放發展聯盟'] };
  player.gLeagueAssigned = true;
  return { ok: true, violations: [] };
}

export function recallFromGLeague(league: League, playerId: string): { ok: boolean; violations: string[] } {
  const player = findPlayer(league, playerId);
  if (!player) return { ok: false, violations: [`找不到球員 ${playerId}`] };
  player.gLeagueAssigned = false;
  return { ok: true, violations: [] };
}
