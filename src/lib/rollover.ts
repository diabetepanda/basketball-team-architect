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
 *   yearsRemaining 為 0／null 者是匯入資料缺口（例：Lively II、DeRozan 皆為 0，
 *   顯然仍在合約內），不遞減也不列入；只有 ≥1 者遞減，1→0 者列為到期。
 *   能力值與名單不變（成長老化是階段 7）。
 *   換季前先把舊賽季比賽歸檔（archiveSeasonGames），故歸檔後 league.games
 *   只剩新賽季賽程，存檔大小成長趨緩（見 scripts/measure-save.ts）。
 */
import { generateSchedule, scheduleDatesForYear } from './schedule.ts';
import { addDays } from './season.ts';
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

/** 反序列化並做形狀檢查；形狀不符時拋錯（不靜默修補，避免壞檔被當成好檔讀入） */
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

export function rolloverSeason(league: League, rng: Rng): RolloverResult {
  const fromSeason = league.currentSeason;
  const archived = archiveSeasonGames(league, fromSeason);
  const toSeason = fromSeason + 1;
  const dates = scheduleDatesForYear(toSeason);

  // 合約：yearsRemaining−1；1→0 者列為本季到期（人留在隊上，階段 4 才處理）
  const expired: ExpiredContract[] = [];
  for (const c of league.contracts ?? []) {
    if (typeof c.yearsRemaining === 'number' && c.yearsRemaining >= 1) {
      c.yearsRemaining -= 1;
      if (c.yearsRemaining === 0) {
        expired.push({ playerId: c.playerId, teamId: c.teamId, contractId: c.id });
      }
    }
  }
  league.expiredContracts = expired;

  // 球員：年齡＋1；名單內球員 yearsInTeam＋1；能力值與名單不變
  for (const p of league.players) {
    p.age += 1;
    if (p.teamId) p.yearsInTeam += 1;
    decrementPlayerContractSnapshot(p);
  }

  // 戰績歸零（舊戰績已在 SeasonHistory.teamRecords 內）
  for (const t of league.teams) {
    t.wins = 0;
    t.losses = 0;
  }

  // 新賽季：開幕日前一天、preseason、新賽程；seasonHistory 保留累積
  league.currentSeason = toSeason;
  league.season = {
    id: `${toSeason}-${String(toSeason + 1).slice(2)}`,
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
 * annualSalaries 只有當季年薪（匯入資料無未來年薪，階段 4 補）。 */
export function contractsFromRoster(
  players: Array<{
    id: string;
    teamId: string | null;
    contractYearsRemaining?: number | null;
    salary2026_27?: number | null;
    contractType?: string;
    contract?: { yearsRemaining?: number | null; salary2026_27?: number | null } | null;
  }>,
): Contract[] {
  const out: Contract[] = [];
  for (const p of players) {
    if (!p.teamId) continue;
    const years = p.contract?.yearsRemaining ?? p.contractYearsRemaining ?? null;
    if (typeof years !== 'number') continue;
    const salary = p.contract?.salary2026_27 ?? p.salary2026_27 ?? null;
    out.push({
      id: `contract-${p.id}`,
      playerId: p.id,
      teamId: p.teamId,
      type: (p.contractType === 'twoWay' ? 'twoWay' : 'standard') as Contract['type'],
      annualSalaries: salary === null ? [] : [salary],
      yearsRemaining: years,
      guaranteed: true,
      playerOption: false,
      teamOption: false,
      noTradeClause: false,
      signedOn: null,
      acquiredOn: null,
      deadMoney: 0,
    });
  }
  return out;
}
