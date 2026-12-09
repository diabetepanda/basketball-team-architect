/**
 * 換季與存檔（階段 3）
 * ============================================================
 * - archiveSeasonGames(league, seasonYear)：把指定賽季已打完的比賽歸檔為
 *   ArchivedGame（見 types.ts：只留比分與各節比分，不留逐人 box score 與
 *   events），寫入 league.archivedGames，並從 league.games 移除。
 *   球員數據已在 SeasonHistory.playerSeasons 內，歸檔不丟資訊。
 *   該季若有未打的比賽（status ≠ 'final'），拋錯——換季只在賽季打完後發生，
 *   未打的比賽代表流程出錯，不靜默丟棄。
 * - serializeLeague／deserializeLeague：聯盟 JSON 序列化／反序列化。
 *   本專案先前沒有存檔函式（UI 的 IndexedDB 存檔是階段 1 以後的事），
 *   故在此新增；反序列化只做形狀檢查（id／teams／players／season／version），
 *   不重建函式（League 全是純資料）。
 * - rolloverSeason(league, rng)：換季。
 *   年份＋1、球員年齡＋1（名單內球員 yearsInTeam＋1）、產生新賽程
 *   （schedule.ts，日期隨年份平移，見 scheduleDatesForYear）、戰績與本季
 *   數據歸零（舊數據已在 SeasonHistory 內）、合約 yearsRemaining−1、
 *   currentDate 回到新賽季開幕日前一天、phase 回 preseason、seasonHistory 保留累積。
 *   合約到期標記：採 league 層面列出（League.expiredContracts，每季換季時重建，
 *   只列當季新到期者）；人暫時留在隊上，續約／離隊是階段 4 的事。
 *   階段 4 補充：合約遞減時 salaryByYear／guaranteed 同步移出已打完的一年
 *   （到期者保留最後一年年薪供 QO／cap hold 讀取，guaranteed 清空，球員快照寫入
 *   expired＋lastSalary 標記）；Bird 年數與 yearsInTeam 同步；球員快照年薪同步為
 *   新賽季年薪；球隊死錢認列年數 −1、中產例外每季重置、重複納稅年數以上季是否
 *   超稅更新（見 salary.ts）。
 *   階段 4 第二輪修正（2026-12-09）：休賽期才簽的合約（自由球員簽約／休賽期
 *   續約）第一年是「下個賽季」，尚未打完，換季時不得遞減／移出——舊版無條件
 *   遞減所有合約，休賽期新簽的合約全數少一年、每年薪資往前錯一格
 *   （實測 146／146 張錯位）。判定以簽約日為準：signedOn 在剛結束賽季的
 *   例行賽結束日（scheduleDatesForYear(fromSeason).seasonEnd）當天或之後者，
 *   第一季尚未開打，跳過遞減；signedOn 為 null（匯入合約）或在季中者照舊遞減。
 *   例外：季後賽期間的簽約（讓渡認領／10 天約，簽約日落在例行賽結束日之後）
 *   也會被視為下季合約而多留一年——極罕見（季後賽認領），代價遠小於
 *   舊版休賽期全數錯位，故接受此近似；日後若要精確區分，須在簽約時
 *   寫入合約生效賽季欄位。
 *   yearsRemaining 為 0／null 者是匯入資料缺口（例：Lively II、DeRozan 皆為 0，
 *   顯然仍在合約內），不遞減也不列入；只有 ≥1 者遞減，1→0 者列為到期。
 *   能力值與名單不變（成長老化是階段 7）。
 *   換季前先把舊賽季比賽歸檔（archiveSeasonGames），故歸檔後 league.games
 *   只剩新賽季賽程，存檔大小成長趨緩（見 scripts/measure-save.ts）。
 */
import { generateSchedule, scheduleDatesForYear, seasonIdForYear } from './schedule.ts';
import { addDays } from './season.ts';
import { normalizeContract, normalizeTeam, taxLineForSeason, teamPayrollForSeason } from './salary.ts';
import { normalizeLeagueTradeFields } from './trade.ts';
import type { ArchivedGame, Contract, ExpiredContract, League } from '../types.ts';
import type { Rng } from './rng.ts';

// ------------------------------------------------------------------ 歸檔

export function archiveSeasonGames(league: League, seasonYear: number): ArchivedGame[] {
  const oldGames = league.games.filter((g) => g.season === seasonYear);
  const unplayed = oldGames.filter((g) => g.status !== 'final' || g.homeScore === null || g.awayScore === null);
  if (unplayed.length > 0) {
    throw new Error(
      `歸檔失敗：${seasonYear} 賽季仍有 ${unplayed.length} 場未打完的比賽（例：${unplayed[0].id}），換季前須先打完`,
    );
  }
  const archived: ArchivedGame[] = oldGames.map((g) => ({
    id: g.id,
    season: g.season,
    date: g.date,
    homeTeamId: g.homeTeamId,
    awayTeamId: g.awayTeamId,
    homeScore: g.homeScore as number,
    awayScore: g.awayScore as number,
    quarterScores: g.quarterScores,
  }));
  if (!league.archivedGames) league.archivedGames = [];
  league.archivedGames.push(...archived);
  const archivedIds = new Set(archived.map((g) => g.id));
  league.games = league.games.filter((g) => !archivedIds.has(g.id));
  return archived;
}

// ------------------------------------------------------------------ 序列化

/** 聯盟序列化為 JSON 字串（League 全是純資料，可直接 JSON 化；box score 歸檔後體積已縮小，見本檔開頭） */
export function serializeLeague(league: League): string {
  return JSON.stringify(league);
}

/** 反序列化並做形狀檢查；形狀不符時拋錯（不靜默修補，避免壞檔被當成好檔讀入）。
 * 形狀通過後，以 salary.ts 的 normalizeContract／normalizeTeam 補齊階段 4 前
 * 舊存檔缺失的新欄位（見 salary.ts 的說明）。 */
export function deserializeLeague(json: string): League {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('讀檔失敗：不是有效的 JSON');
  }
  if (typeof data !== 'object' || data === null) {
    throw new Error('讀檔失敗：存檔不是物件');
  }
  const rec = data as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !Array.isArray(rec.teams) || !Array.isArray(rec.players)) {
    throw new Error('讀檔失敗：存檔缺少 id／teams／players');
  }
  if (typeof rec.season !== 'object' || rec.season === null || typeof rec.version !== 'number') {
    throw new Error('讀檔失敗：存檔缺少 season／version');
  }
  // 舊存檔相容（階段 4）：合約與球隊缺新欄位時補預設值（normalize 為冪等操作，
  // 已是新形狀的存檔不受影響，故 JSON round-trip 仍逐字一致）。
  if (Array.isArray(rec.contracts)) {
    rec.contracts = (rec.contracts as unknown[]).map((c) => normalizeContract(c));
  }
  rec.teams = (rec.teams as unknown[]).map((t) => normalizeTeam(t));
  // 舊存檔相容（階段 5）：選秀權新形狀／draftPicks 與 picks 同步／球隊 TPE 清單補齊。
  // normalizeLeagueTradeFields 只補缺失欄位、不憑空產生選秀權（開局 420 張
  // 由 buildLeagueFromRoster 建出，見 trade.ts createInitialDraftPicks）。
  normalizeLeagueTradeFields(data as League);
  return data as League;
}

// ------------------------------------------------------------------ 換季

export interface RolloverResult {
  fromSeason: number;
  toSeason: number;
  /** 本次歸檔的比賽場數（例行賽＋附加賽＋季後賽＋明星賽） */
  archivedGames: number;
  /** 本次新到期的合約（人留在隊上，見 ExpiredContract） */
  expiredContracts: ExpiredContract[];
  /** 新賽季開幕日 */
  newSeasonStart: string;
}

/** 名單匯入時留在球員物件上的非正規化合約快照（不在 Player 型別內）：
 * contract.yearsRemaining 與平鋪的 contractYearsRemaining；換季時與
 * league.contracts 同步遞減，保持序列化結果一致。正規合約以 league.contracts 為準。 */
function decrementPlayerContractSnapshot(player: { age: number }): void {
  const rec = player as unknown as Record<string, unknown>;
  const snap = rec.contract as { yearsRemaining?: unknown } | undefined;
  if (snap && typeof snap.yearsRemaining === 'number' && snap.yearsRemaining >= 1) {
    snap.yearsRemaining -= 1;
  }
  if (typeof rec.contractYearsRemaining === 'number' && rec.contractYearsRemaining >= 1) {
    rec.contractYearsRemaining = rec.contractYearsRemaining - 1;
  }
}

/** 合約是否在剛結束的賽季「之後」才簽（第一年是下個賽季，換季時不得遞減）：
 * signedOn 在該季例行賽結束日當天或之後者皆是。匯入合約 signedOn 為 null、
 * 季中簽約 signedOn 在結束日前者皆為 false（照舊遞減）。
 * 判定用「>= 結束日」而非「> 結束日」：UI 流程的休賽期簽約日即為季末當日
 * （currentDate 停在賽季結束日），用「>」會漏掉整批休賽期簽約。 */
function contractStartsNextSeason(contract: Contract, fromSeason: number): boolean {
  if (typeof contract.signedOn !== 'string' || contract.signedOn.length === 0) return false;
  return contract.signedOn >= scheduleDatesForYear(fromSeason).seasonEnd;
}

export function rolloverSeason(league: League, rng: Rng): RolloverResult {
  const fromSeason = league.currentSeason;
  const archived = archiveSeasonGames(league, fromSeason);
  const toSeason = fromSeason + 1;
  const dates = scheduleDatesForYear(toSeason);

  // 階段 4：重複納稅年數以上季（換季前）的總薪資是否超過稅線判定，
  // 須在合約遞減／到期標記前先算好，否則到期球員改計 cap hold 後總薪資會失真。
  const overTaxByTeam = new Map<string, boolean>();
  for (const t of league.teams) {
    const payroll = teamPayrollForSeason(t, league.players, fromSeason).payroll;
    overTaxByTeam.set(t.id, payroll > taxLineForSeason(fromSeason));
  }

  // 合約：yearsRemaining−1；1→0 者列為本季到期（人留在隊上，階段 4 才處理）。
  // 階段 4（salaryByYear 維護）：
  // - 遞減後仍 ≥1 年：salaryByYear／guaranteed 移出已打完的一年（索引 0 永遠是當季），
  //   annualSalaries 同步；球員快照年薪同步更新為新賽季年薪。
  // - 遞減到 0（到期）：salaryByYear 保留最後一年年薪（offseason 顯示「上季年薪」、
  //   QO 與 cap hold 皆由此讀取，不可清空），guaranteed 清空；球員快照寫入
  //   expired 標記與 lastSalary（teamPayroll／capHoldAmount 據此判定到期）。
  const expired: ExpiredContract[] = [];
  const playerById = new Map(league.players.map((p) => [p.id, p]));
  // 階段 4 第二輪修正：休賽期新簽的合約第一年尚未打完，換季時不遞減
  // （見本檔開頭）；其球員快照年數亦同步不遞減（見下方球員迴圈）。
  const startsNextSeasonPlayerIds = new Set<string>();
  for (const c of league.contracts ?? []) {
    if (typeof c.yearsRemaining === 'number' && c.yearsRemaining >= 1) {
      if (contractStartsNextSeason(c, fromSeason)) {
        startsNextSeasonPlayerIds.add(c.playerId);
        continue;
      }
      c.yearsRemaining -= 1;
      const player = playerById.get(c.playerId);
      const snap = player
        ? ((player as unknown as Record<string, unknown>).contract as Record<string, unknown> | undefined)
        : undefined;
      if (c.yearsRemaining >= 1) {
        if (Array.isArray(c.salaryByYear) && c.salaryByYear.length > 0) c.salaryByYear.shift();
        if (Array.isArray(c.guaranteed) && c.guaranteed.length > 0) c.guaranteed.shift();
        c.annualSalaries = [...(c.salaryByYear ?? [])];
        if (snap && typeof snap === 'object' && c.salaryByYear.length > 0) {
          snap.salary2026_27 = c.salaryByYear[0];
        }
      } else {
        expired.push({ playerId: c.playerId, teamId: c.teamId, contractId: c.id });
        c.guaranteed = [];
        if (snap && typeof snap === 'object') {
          snap.expired = true;
          if (c.salaryByYear.length > 0) snap.lastSalary = c.salaryByYear[0];
        }
      }
    }
  }
  league.expiredContracts = expired;

  // 球員：年齡＋1；名單內球員 yearsInTeam＋1；能力值與名單不變
  for (const p of league.players) {
    p.age += 1;
    if (p.teamId) p.yearsInTeam += 1;
    // 階段 4 第二輪修正：休賽期新簽合約者的快照年數不遞減（合約本身亦未遞減，
    // 見上方 startsNextSeasonPlayerIds；快照須與合約保持一致，否則
    // salary.ts 讀快照的 yearsRemaining 會與合約脫節）。
    if (!startsNextSeasonPlayerIds.has(p.id)) decrementPlayerContractSnapshot(p);
  }

  // 階段 4：合約的 Bird 年數與球員 yearsInTeam 同步（連續在隊年數）。
  for (const c of league.contracts ?? []) {
    const p = playerById.get(c.playerId);
    if (p && p.teamId === c.teamId) {
      c.birdYears = p.yearsInTeam;
      c.birdRights = p.yearsInTeam >= 3 ? 'full' : p.yearsInTeam === 2 ? 'early' : p.yearsInTeam === 1 ? 'nonBird' : 'none';
    }
  }

  // 戰績歸零（舊戰績已在 SeasonHistory.teamRecords 內）
  for (const t of league.teams) {
    t.wins = 0;
    t.losses = 0;
    // 階段 4：死錢認列年數 −1（到期者移除）；中產例外每季重置；
    // 重複納稅年數以上季是否超稅更新（換季前已算好，見本函式開頭）。
    if (Array.isArray(t.deadMoney)) {
      t.deadMoney = t.deadMoney
        .map((e) => ({ ...e, seasonsRemaining: e.seasonsRemaining - 1 }))
        .filter((e) => e.seasonsRemaining >= 1);
    }
    t.exceptionsUsed = {};
    // 階段 4b：上季的最低薪資線差額補發只對該季有效，換季時清除，
    // 新賽季的補發由休賽期 distributeShortfall 重新計算。
    t.shortfallDistribution = null;
    const prevRepeater = typeof t.repeaterTaxYears === 'number' ? t.repeaterTaxYears : 0;
    t.repeaterTaxYears = overTaxByTeam.get(t.id) === true ? prevRepeater + 1 : 0;
  }

  // 新賽季：開幕日前一天、preseason、新賽程；seasonHistory 保留累積
  league.currentSeason = toSeason;
  league.season = {
    id: seasonIdForYear(toSeason),
    year: toSeason,
    currentDate: addDays(dates.seasonStart, -1),
    phase: 'preseason',
    standings: {},
    championTeamId: null,
    awards: [],
  };
  league.games = generateSchedule(toSeason, rng);
  league.updatedAt = new Date().toISOString();

  return {
    fromSeason,
    toSeason,
    archivedGames: archived.length,
    expiredContracts: expired,
    newSeasonStart: dates.seasonStart,
  };
}

/** 由球員名單的合約快照建出 League.contracts（見 runSeason.ts buildLeagueFromRoster 的說明）：
 * 只有 teamId 非 null 且合約年數已知（yearsRemaining 為數字）的球員才建；
 * annualSalaries 只填已知年薪（通常只有當季 1 筆，沿用舊行為）；
 * salaryByYear 為階段 4 正規欄位，補到 yearsRemaining 長度（未知未來年薪以
 * 當季年薪重複填補；0 年缺口保留 1 筆當季薪資；年薪未知者留空，讀檔時 normalize 補底薪）。
 * Bird 權利由 yearsInTeam 推斷；匯入資料的例外與未來年薪皆未知，故 contractSource 為 'estimated'。
 * 階段 4 整合：快照若帶有階段 4 欄位（contract.salaryByYear／playerOption／
 * teamOption／optionYear／noTradeClause／guaranteed／contractSource，見 scripts/apply-contracts.ts），
 * 直接採用，不再以預設值覆蓋；舊快照無此等欄位時維持舊行為。 */
export function contractsFromRoster(
  players: Array<{
    id: string;
    teamId: string | null;
    contractYearsRemaining?: number | null;
    salary2026_27?: number | null;
    contractType?: string;
    yearsInTeam?: number;
    contract?: {
      yearsRemaining?: number | null;
      salary2026_27?: number | null;
      salaryByYear?: number[] | null;
      playerOption?: boolean | null;
      teamOption?: boolean | null;
      optionYear?: string | null;
      /** 階段 5 遺留修復：選項已執行時快照帶此旗標（預設未執行）。 */
      optionExercised?: boolean | null;
      noTradeClause?: boolean | null;
      guaranteed?: boolean | boolean[] | null;
      contractSource?: 'real' | 'estimated' | null;
    } | null;
  }>,
): Contract[] {
  const out: Contract[] = [];
  for (const p of players) {
    if (!p.teamId) continue;
    const years = p.contract?.yearsRemaining ?? p.contractYearsRemaining ?? null;
    if (typeof years !== 'number') continue;
    const salary = p.contract?.salary2026_27 ?? p.salary2026_27 ?? null;
    const isTwoWay = p.contractType === 'twoWay';
    const birdYears = typeof p.yearsInTeam === 'number' ? Math.max(0, p.yearsInTeam) : 0;
    // 階段 4 快照欄位（有才用，無則退回舊預設）：
    const snapByYear = Array.isArray(p.contract?.salaryByYear)
      ? (p.contract.salaryByYear as number[]).filter((n) => typeof n === 'number' && Number.isFinite(n))
      : [];
    const salaryByYear = snapByYear.length > 0
      ? [...snapByYear]
      : salary === null ? [] : Array.from({ length: Math.max(years, 1) }, () => salary);
    // salaryByYear 補到 years 長度（未知未來年薪以最後已知年薪重複填補；0 年缺口保留 1 筆）。
    if (years === 0) {
      salaryByYear.length = salaryByYear.length > 0 ? 1 : 0;
    } else {
      const last = salaryByYear[salaryByYear.length - 1];
      while (salaryByYear.length < years && typeof last === 'number') salaryByYear.push(last);
      if (salaryByYear.length > years) salaryByYear.length = years;
    }
    const snapGuaranteed = p.contract?.guaranteed;
    const guaranteed = Array.isArray(snapGuaranteed)
      ? Array.from({ length: Math.max(years, 0) }, (_, i) => snapGuaranteed[i] ?? snapGuaranteed[snapGuaranteed.length - 1] ?? true)
      : typeof snapGuaranteed === 'boolean'
        ? Array.from({ length: Math.max(years, 0) }, () => snapGuaranteed)
        : Array.from({ length: Math.max(years, 0) }, () => true);
    out.push({
      id: `contract-${p.id}`,
      playerId: p.id,
      teamId: p.teamId,
      type: (isTwoWay ? 'twoWay' : 'standard') as Contract['type'],
      annualSalaries: salary === null ? [] : [salary],
      salaryByYear,
      yearsRemaining: years,
      guaranteed,
      guaranteeDate: null,
      playerOption: p.contract?.playerOption === true,
      teamOption: p.contract?.teamOption === true,
      optionYear: p.contract?.optionYear ?? null,
      optionExercised: p.contract?.optionExercised === true,
      noTradeClause: p.contract?.noTradeClause === true,
      signedOn: null,
      acquiredOn: null,
      // 階段 5：匯入合約無交易限制日期資料，全部補 null（不憑空捏造限制日）
      signedDate: null,
      acquiredViaTradeDate: null,
      extensionDate: null,
      extensionRaisePct: null,
      deadMoney: 0,
      signingException: isTwoWay ? 'twoWay' : null,
      birdRights: birdYears >= 3 ? 'full' : birdYears === 2 ? 'early' : birdYears === 1 ? 'nonBird' : 'none',
      birdYears,
      contractSource: p.contract?.contractSource === 'real' ? 'real' : 'estimated',
    });
  }
  return out;
}
