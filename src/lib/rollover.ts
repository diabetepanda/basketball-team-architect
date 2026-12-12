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
import { BALANCE } from '../config.ts';
import { contractStartsNextSeason, generateSchedule, scheduleDatesForYear, seasonIdForYear } from './schedule.ts';
import { addDays } from './season.ts';
import { normalizeContract, normalizeTeam, taxLineForSeason, teamPayrollForSeason } from './salary.ts';
import { syncPlayerContractSnapshot } from './personnelUtil.ts';
import { ensureDraftPicks, normalizeLeagueTradeFields } from './trade.ts';
import { recoverInjury, removeExpiredDpes } from './injuries.ts';
import { normalizeLeaguePhase8 } from './staff.ts';
import { settleChemistryForRollover } from './morale.ts';
import { normalizeLeaguePhase9, syncInfoEventsFromLeague } from './events.ts';
import { syncTeamPhases } from './aiBehavior.ts';
import { RATING_KEYS } from './scouting.ts';
import type { ArchivedGame, AwardType, Contract, ExpiredContract, GrowthSeasonRecord, GrowthSeasonReport, League, PlayerSeasonHistory, Ratings, RatingKey } from '../types.ts';
import type { PlayerSeasonLine } from './seasonStats.ts';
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

// ------------------------------------------------------------------ 存檔壓縮（階段 6b）
// 10 季後存檔 10.25MB（>10MB），目標 <6MB。各段 10 季實測佔比：
// archivedGames 2.36MB、seasonHistory 2.31MB、players 1.77MB、transactions 1.39MB、
// history 1.13MB、games 0.36MB、contracts 0.26MB、draftHistory 0.37MB。
// 壓縮在 serialize 時做、deserialize 時還原；記憶體內的聯盟物件不受影響
// （serialize 不修改原物件，只建轉換後的淺拷貝）；舊形狀（物件陣列）讀入時
// 直接沿用，故舊存檔相容；壓縮是冪等的（已壓縮的存檔再序列化逐字相同，
// 見 phase4-integration 的 round-trip 測試）。
//
//  1. archivedGames → 緊湊陣列（JSON 鍵名佔比極高，陣列約省 60%）；各節比分
//     只留最近 2 季（season >= currentSeason-1），舊季為 null（只留比分摘要）。
//  2. seasonHistory[].playerSeasons → 緊湊陣列（同理約省 50%）；數字逐項還原，
//     不丟任何數據（舊季球員數據仍完整保留，供生涯查詢用）。
//  3. history：只留最近 3 季＋歷年 championship／award／record（其餘 signing／
//     milestone 舊紀錄只供翻閱，邏輯不讀）。
//  4. transactions：只留最近 3 季＋歷年 trade；draft 型異動已由 draftHistory
//     完整保存，不另留（邏輯不讀舊異動，只供翻閱）。
//  5. draftHistory：舊屆（year < currentSeason-1）夏季聯賽只留被選中球員
//     （playerId = `p-${prospectId}`）的數據行，其餘年輕球員行刪掉；
//     選秀結果（results）與樂透完整保留。
//  6. draftPicks：不寫出（與 picks 完全重複；讀入時 normalizeLeagueTradeFields
//     會由 picks 回填）。
//  8. 階段 7 存檔再壓縮（2026-12-09，10 季 7.19MB 仍 >6MB 目標）：
//     (a) 球員 32 項能力值以元組編碼（RATING_KEYS 順序，約省 0.52MB）；
//     (b) PlayerSeasonLine 的場均／命中率 8 欄不寫出（純除法，讀入重算逐位相同，
//         約省 0.59MB；舊 26 欄存檔照讀）；
//     (c) growthReports topChanges 的能力鍵以 RATING_KEYS 下標編碼（約省 0.16MB）。
//     三項合計約省 1.27MB，10 季後約 5.9MB。舊形狀讀入時直接沿用。
//  7. growthReports（階段 7）：每筆摘要編為元組 [playerId, overallDelta,
//     reason, [[key, delta] × ≤3]]，每季報告編為 [season, entries]；
//     Player.growthHistory 每筆編為 [season, overallDelta, reason]。
//     10 季約 4500 筆摘要，物件形約 500KB、元組形約 200KB。
//     記憶體內的聯盟物件不受影響（serialize 不修改原物件）；舊形狀
//     （物件陣列）讀入時直接沿用；壓縮是冪等的（見 tests/growth.test.ts）。
//  9. 階段 7 第三輪修正（7d）：超過 3 季以前的逐場比賽只留摘要——
//     該季全部比賽 pack 成一條摘要字串（每場 `主隊:客隊:主分-客分`，以 `;`
//     連接；隊伍皆為 3 碼 id、比分皆為整數，不需跳脫），以新鍵
//     archivedGamesSummary（{season: string}）寫出；最近 3 季維持元組格式。
//     deserialize 時摘要展開回 ArchivedGame 物件（id 為內容衍生的確定性
//     合成 id `g-sum-{season}-{主}-{客}-{主分}-{客分}-{季內序號}`，日期與
//     各節比分不保留：date 為 ''、quarterScores 為 null）；重序列化時舊季
//     比賽依陣列順序重新 pack，字串逐字相同，故冪等。球員生涯數據
//     （seasonHistory）與歷史紀錄（history）完整保留，不動。舊存檔無此鍵時
//     跳過；archivedGames 不含任何邏輯程式讀取（只供翻閱／顯示），故摘要
//     化不影響模擬。
type GrowthReportEntryTuple = [string, number, string, Array<[number, number]>];
type GrowthSeasonReportTuple = [number, GrowthReportEntryTuple[]];
type GrowthHistoryTuple = [number, number, string];

// 階段 7 存檔壓縮：球員 32 項能力值以元組編碼（RATING_KEYS 順序；物件形約
// 630KB／10 季 → 元組形約 110KB）。舊形狀（物件）讀入時直接沿用。
function encodeRatings(ratings: Ratings): number[] {
  return RATING_KEYS.map((k) => (ratings as unknown as Record<string, number>)[k] ?? 0);
}

function decodeRatings(v: unknown): Ratings {
  if (Array.isArray(v)) {
    const ratings = {} as Record<string, number>;
    RATING_KEYS.forEach((k, i) => { ratings[k] = (v[i] as number) ?? 0; });
    return ratings as unknown as Ratings;
  }
  return v as Ratings;
}

function encodeGrowthReport(r: GrowthSeasonReport): GrowthSeasonReportTuple {
  return [
    r.season,
    // topChanges 的能力鍵以 RATING_KEYS 下標編碼（字串鍵約 10 字元 → 下標 1–2 字元）；
    // 舊形狀（字串鍵）讀入時直接沿用。
    r.entries.map((e) => [e.playerId, e.overallDelta, e.reason, e.topChanges.map(([k, d]) => [RATING_KEYS.indexOf(k), d] as [number, number])]),
  ];
}

function decodeGrowthReport(r: unknown): GrowthSeasonReport {
  if (Array.isArray(r)) {
    const [season, entries] = r as unknown[];
    return {
      season: season as number,
      entries: ((entries as unknown[]) ?? []).map((e) => {
        const [playerId, overallDelta, reason, topChanges] = e as unknown[];
        return {
          playerId: playerId as string,
          overallDelta: overallDelta as number,
          reason: reason as GrowthSeasonReport['entries'][number]['reason'],
          topChanges: ((topChanges as unknown[]) ?? []).map(([k, d]) => [
            (typeof k === 'number' ? (RATING_KEYS[k] as RatingKey) : k) as RatingKey,
            d as number,
          ] as [RatingKey, number]),
        };
      }),
    };
  }
  return r as GrowthSeasonReport;
}

function encodeGrowthHistory(h: GrowthSeasonRecord[]): GrowthHistoryTuple[] {
  return h.map((r) => [r.season, r.overallDelta, r.reason]);
}

function decodeGrowthHistory(h: unknown): GrowthSeasonRecord[] {
  if (!Array.isArray(h)) return h as GrowthSeasonRecord[];
  return (h as unknown[]).map((r) => {
    if (Array.isArray(r)) {
      const [season, overallDelta, reason] = r as unknown[];
      return { season: season as number, overallDelta: overallDelta as number, reason: reason as GrowthSeasonRecord['reason'] };
    }
    return r as GrowthSeasonRecord;
  });
}
const SAVE_HISTORY_KEEP_SEASONS = 3;
const SAVE_TRANSACTION_KEEP_SEASONS = 3;

/** PlayerSeasonLine 18 個總數欄位的固定順序（編解碼共用；改動須同步兩端）。
 * 階段 7 存檔壓縮：場均／命中率 8 欄（ppg、rpg、apg、spg、bpg、fgPct、
 * threePct、ftPct）是總數的純除法（見 seasonStats.ts rate()，無四捨五入），
 * 不再寫出，讀入時由總數重算（與原值逐位相同）；舊存檔 26 欄照讀（多餘欄位忽略）。 */
const PLAYER_SEASON_LINE_KEYS = [
  'gp', 'minutes', 'points', 'rebounds', 'assists', 'steals', 'blocks', 'turnovers',
  'fouls', 'fgMade', 'fgAtt', 'threeMade', 'threeAtt', 'ftMade', 'ftAtt', 'offReb',
  'defReb', 'plusMinus',
] as const;

/** 場均／命中率欄位（由總數重算；與 seasonStats.ts 的 rate() 同一公式）。 */
const DERIVED_SEASON_LINE_KEYS = [
  { key: 'ppg', num: 'points', den: 'gp' },
  { key: 'rpg', num: 'rebounds', den: 'gp' },
  { key: 'apg', num: 'assists', den: 'gp' },
  { key: 'spg', num: 'steals', den: 'gp' },
  { key: 'bpg', num: 'blocks', den: 'gp' },
  { key: 'fgPct', num: 'fgMade', den: 'fgAtt' },
  { key: 'threePct', num: 'threeMade', den: 'threeAtt' },
  { key: 'ftPct', num: 'ftMade', den: 'ftAtt' },
] as const;

type ArchivedGameTuple = [string, number, string, string, string, number, number, number[] | null, number[] | null];
type PlayerSeasonLineTuple = number[];
type PlayerSeasonHistoryTuple = [string, string, PlayerSeasonLineTuple, PlayerSeasonLineTuple | null, AwardType[]];

function encodePlayerSeasonLine(line: PlayerSeasonLine): PlayerSeasonLineTuple {
  return PLAYER_SEASON_LINE_KEYS.map((k) => (line as unknown as Record<string, number>)[k] ?? 0);
}

function decodePlayerSeasonLine(v: unknown): PlayerSeasonLine {
  const line = {} as Record<string, number>;
  if (Array.isArray(v)) {
    // 舊存檔 26 欄：前 18 欄對齊讀入，多餘的場均／命中率欄位忽略、由總數重算。
    PLAYER_SEASON_LINE_KEYS.forEach((k, i) => { line[k] = (v[i] as number) ?? 0; });
  } else if (v && typeof v === 'object') {
    for (const k of PLAYER_SEASON_LINE_KEYS) line[k] = (v as Record<string, number>)[k] ?? 0;
  }
  for (const d of DERIVED_SEASON_LINE_KEYS) {
    const den = line[d.den] ?? 0;
    line[d.key] = den === 0 ? 0 : (line[d.num] ?? 0) / den;
  }
  return line as unknown as PlayerSeasonLine;
}

function encodePlayerSeasonHistory(r: PlayerSeasonHistory): PlayerSeasonHistoryTuple {
  return [
    r.playerId,
    r.teamId,
    encodePlayerSeasonLine(r.regular),
    r.playoff ? encodePlayerSeasonLine(r.playoff) : null,
    r.awards ?? [],
  ];
}

function decodePlayerSeasonHistory(r: unknown): PlayerSeasonHistory {
  if (Array.isArray(r)) {
    const [playerId, teamId, regular, playoff, awards] = r as unknown[];
    return {
      playerId: playerId as string,
      teamId: teamId as string,
      regular: decodePlayerSeasonLine(regular),
      playoff: playoff ? decodePlayerSeasonLine(playoff) : null,
      awards: (awards as AwardType[]) ?? [],
    };
  }
  return r as PlayerSeasonHistory;
}

function encodeArchivedGame(g: ArchivedGame, currentSeason: number): ArchivedGameTuple {
  const keepQuarters = g.season >= currentSeason - 1;
  return [
    g.id,
    g.season,
    g.date,
    g.homeTeamId,
    g.awayTeamId,
    g.homeScore,
    g.awayScore,
    keepQuarters && g.quarterScores ? g.quarterScores.home : null,
    keepQuarters && g.quarterScores ? g.quarterScores.away : null,
  ];
}

function decodeArchivedGame(g: unknown): ArchivedGame {
  if (Array.isArray(g)) {
    const [id, season, date, homeTeamId, awayTeamId, homeScore, awayScore, qHome, qAway] = g as unknown[];
    return {
      id: id as string,
      season: season as number,
      date: date as string,
      homeTeamId: homeTeamId as string,
      awayTeamId: awayTeamId as string,
      homeScore: homeScore as number,
      awayScore: awayScore as number,
      quarterScores: Array.isArray(qHome) && Array.isArray(qAway)
        ? { home: qHome as number[], away: qAway as number[] }
        : null,
    };
  }
  return g as ArchivedGame;
}

/** 7d 舊季比賽摘要：每場編為 `主隊:客隊:主分-客分`（隊伍皆 3 碼、比分皆整數）。 */
function encodeArchivedGameSummaryEntry(g: ArchivedGame): string {
  return `${g.homeTeamId}:${g.awayTeamId}:${g.homeScore}-${g.awayScore}`;
}

/** 7d：舊季比賽依季分組 pack 成摘要字串（{season: '場;場;…'}）。 */
function encodeArchivedGamesSummary(games: ArchivedGame[]): Record<string, string> {
  const bySeason = new Map<number, string[]>();
  for (const g of games) {
    const list = bySeason.get(g.season) ?? [];
    list.push(encodeArchivedGameSummaryEntry(g));
    bySeason.set(g.season, list);
  }
  const out: Record<string, string> = {};
  for (const season of [...bySeason.keys()].sort((a, b) => a - b)) {
    out[String(season)] = bySeason.get(season)!.join(';');
  }
  return out;
}

/** 7d：摘要字串展開回 ArchivedGame 物件（id 為內容衍生的確定性合成 id；
 * 日期與各節比分不保留：date 為 ''、quarterScores 為 null）。 */
function decodeArchivedGamesSummary(summary: unknown): ArchivedGame[] {
  if (!summary || typeof summary !== 'object') return [];
  const games: ArchivedGame[] = [];
  const seasons = Object.keys(summary as Record<string, unknown>)
    .map((s) => Number(s))
    .filter((s) => Number.isInteger(s))
    .sort((a, b) => a - b);
  for (const season of seasons) {
    const text = (summary as Record<string, unknown>)[String(season)];
    if (typeof text !== 'string' || text.length === 0) continue;
    const entries = text.split(';');
    entries.forEach((entry, i) => {
      // 隊伍 id 不含 ':'，故以 [^:]+ 切分無歧義（真實隊伍皆 3 碼，測試用 T1/T2 亦可）。
      const m = /^([^:]+):([^:]+):(\d+)-(\d+)$/.exec(entry);
      if (!m) return;
      const [, homeTeamId, awayTeamId, homeScore, awayScore] = m as unknown as [string, string, string, string, string];
      games.push({
        id: `g-sum-${season}-${homeTeamId}-${awayTeamId}-${homeScore}-${awayScore}-${i}`,
        season,
        date: '',
        homeTeamId: homeTeamId as string,
        awayTeamId: awayTeamId as string,
        homeScore: Number(homeScore),
        awayScore: Number(awayScore),
        quarterScores: null,
      });
    });
  }
  return games;
}

/**
 * 存檔版本（階段 10）：
 * - v1：階段 9B 修正回合以前的格式（無 saveVersion 欄位）。
 * - v2：帶 saveVersion＋saveChecksum（完整性檢查）；內容欄位與 v1
 *   相同，遷移只補版本號，舊存檔資料不遺失。
 * 未來版本（> CURRENT_SAVE_VERSION）或版本欄位形狀錯誤時，
 * deserializeLeague 拋清楚錯誤，不默默讀入或遺失資料。
 */
export const CURRENT_SAVE_VERSION = 2;

/** 存檔完整性 checksum（cyrb53，純 JS、瀏覽器與 Node 同結果）。 */
export function saveChecksum(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/**
 * 存檔版本遷移（階段 10）：v1（無 saveVersion）→ v2 只補版本號；
 * v2 原樣；未來版本／形狀錯誤拋清楚錯誤。回傳遷移前版本。
 */
export function migrateSaveData(rec: Record<string, unknown>): number {
  const raw = rec.saveVersion;
  if (raw === undefined) {
    rec.saveVersion = CURRENT_SAVE_VERSION;
    return 1;
  }
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) {
    throw new Error(`讀檔失敗：saveVersion 形狀錯誤（${JSON.stringify(raw)}），無法升級此存檔`);
  }
  if (raw > CURRENT_SAVE_VERSION) {
    throw new Error(
      `讀檔失敗：存檔版本 v${raw} 比目前支援的 v${CURRENT_SAVE_VERSION} 新，`
      + '請更新遊戲版本後再讀取（未修改原存檔）',
    );
  }
  rec.saveVersion = CURRENT_SAVE_VERSION;
  return raw;
}

/** 聯盟序列化為 JSON 字串（League 全是純資料，可直接 JSON 化；box score 歸檔後體積已縮小，見本檔開頭）；
 * 階段 6b：序列化時壓縮（見上），不修改原物件。
 * 階段 10：輸出帶 saveVersion 與 saveChecksum（checksum 覆蓋其餘全部欄位）。 */
export function serializeLeague(league: League): string {
  const currentSeason = league.currentSeason;
  const out: Record<string, unknown> = { ...league };
  if (Array.isArray(league.archivedGames)) {
    // 7d：超過 N 季以前的比賽只留摘要（見本檔開頭第 9 項）；最近 N 季維持元組格式。
    const cutoff = currentSeason - BALANCE.save.archivedGamesSummaryAfterSeasons;
    const recent = league.archivedGames.filter((g) => g.season >= cutoff);
    const old = league.archivedGames.filter((g) => g.season < cutoff);
    out.archivedGames = recent.map((g) => encodeArchivedGame(g, currentSeason));
    out.archivedGamesSummary = encodeArchivedGamesSummary(old);
  }
  if (Array.isArray(league.seasonHistory)) {
    out.seasonHistory = league.seasonHistory.map((s) => ({
      ...s,
      playerSeasons: s.playerSeasons.map((r) => encodePlayerSeasonHistory(r)),
    }));
  }
  if (Array.isArray(league.history)) {
    out.history = league.history.filter(
      (h) => h.season >= currentSeason - SAVE_HISTORY_KEEP_SEASONS
        || h.kind === 'championship' || h.kind === 'award' || h.kind === 'record',
    );
  }
  if (Array.isArray(league.transactions)) {
    out.transactions = league.transactions.filter(
      (t) => t.season >= currentSeason - SAVE_TRANSACTION_KEEP_SEASONS || t.type === 'trade',
    );
  }
  if (Array.isArray(league.draftHistory)) {
    out.draftHistory = league.draftHistory.map((d) => {
      if (d.year >= currentSeason - 1) return d;
      // 階段 10：舊屆夏季聯賽逐人行全刪（選秀結果與樂透永久保留）。
      return { ...d, summerLeague: [] };
    });
  }
  // 階段 10 存檔壓縮（顯示用歷史瘦身，不改模擬結果）：
  // - guidedHistory 舊季只留每關摘要文字（完整狀態含逐人決定明細，
  //   20 季佔 1.28MB，為存檔第二大項）；
  // - 已完成 guidedOffseason 不寫 WeakMap 快照／季前賽逐人／夏聯逐人
  //   （與 finishOffseason 歸檔瘦身同口徑，下一休賽期會重建）；
  // - growthReports 只留最近數季（舊報告僅供翻閱）；
  // - 舊交易紀錄刪 aiEvaluation 說明（交易本身永久保留）。
  if (Array.isArray(league.guidedHistory)) {
    const fullFrom = currentSeason - BALANCE.save.guidedHistoryFullSeasons;
    out.guidedHistory = league.guidedHistory.map((h) => {
      const rec = h as unknown as Record<string, unknown>;
      const year = typeof rec.seasonYear === 'number' ? rec.seasonYear : currentSeason;
      if (year >= fullFrom) return h;
      const summaries = (rec.stepSummaries ?? rec.summaries ?? {}) as Record<string, { lines?: string[] }>;
      const linesOnly: Record<string, { lines: string[]; data: Record<string, unknown> }> = {};
      for (const [step, s] of Object.entries(summaries)) {
        linesOnly[step] = { lines: s?.lines ?? [], data: {} };
      }
      return { seasonYear: year, summaries: linesOnly, stepSummaries: linesOnly };
    });
  }
  if (league.guidedOffseason && league.guidedOffseason.currentStep === 'done') {
    const g = { ...league.guidedOffseason } as Record<string, unknown>;
    g.offseasonState = null;
    g.freeAgencyState = null;
    g.negotiationState = null;
    if (g.preseason) g.preseason = { ...(g.preseason as object), stats: [] };
    if (g.summerLeague) g.summerLeague = { ...(g.summerLeague as object), lines: [] };
    out.guidedOffseason = g;
  }
  if (Array.isArray(league.transactions)) {
    out.transactions = (out.transactions as typeof league.transactions).map((t) => (
      t.season < currentSeason - SAVE_TRANSACTION_KEEP_SEASONS && t.aiEvaluation
        ? { ...t, aiEvaluation: null } : t));
  }
  // 階段 7：成長報告與球員成長紀錄以元組編碼（見本檔開頭第 7 項）。
  if (Array.isArray(league.growthReports)) {
    out.growthReports = league.growthReports
      .filter((r) => r.season >= currentSeason - BALANCE.save.growthReportsKeepSeasons)
      .map((r) => encodeGrowthReport(r));
  }
  if (Array.isArray(league.players)) {
    out.players = league.players.map((p) => {
      const copy: Record<string, unknown> = { ...p, ratings: encodeRatings(p.ratings) };
      if (Array.isArray(p.growthHistory) && p.growthHistory.length > 0) {
        copy.growthHistory = encodeGrowthHistory(p.growthHistory);
      }
      return copy;
    });
  }
  // 階段 9：事件量上限（寫入時已截斷，此處防禦性再截一次，控制存檔大小）。
  if (Array.isArray(league.infoEvents)) {
    out.infoEvents = league.infoEvents.slice()
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, BALANCE.events.maxInfoEvents);
  }
  if (Array.isArray(league.decisionEvents)) {
    const pending = league.decisionEvents.filter((e) => e.status === 'pending');
    const done = league.decisionEvents.filter((e) => e.status !== 'pending')
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, BALANCE.events.maxResolvedDecisionEvents);
    out.decisionEvents = [...pending, ...done];
  }
  out.draftPicks = undefined;
  delete out.saveVersion;
  delete out.saveChecksum;
  out.saveVersion = CURRENT_SAVE_VERSION;
  out.saveChecksum = saveChecksum(JSON.stringify(out));
  return JSON.stringify(out);
}

/**
 * 舊存檔雙向合約遷移（階段 7 第三輪修正 7d）：
 * 7d 移除雙向合約。舊存檔的雙向合約由 salary.ts 的 normalizeContract
 * 自動轉為標準合約（未知 type 歸 'standard'、未知 signingException 歸 null）；
 * 本函式只處理球隊名單：team.twoWayIds 的球員併回 rosterIds，按 Overall
 * 由高到低排序，標準名單 15 人上限內者留隊，超編者改為自由球員（合約移除、
 * 快照清除），其餘欄位不動。須在 normalizeTeam 刪去 twoWayIds 殘留前呼叫。
 * 新存檔無 twoWayIds 時為空操作。
 */
function normalizeLegacyTwoWay(league: League): void {
  const byId = new Map(league.players.map((p) => [p.id, p]));
  for (const team of league.teams) {
    const rec = team as unknown as Record<string, unknown>;
    const tw = rec.twoWayIds;
    if (!Array.isArray(tw) || tw.length === 0) continue;
    const extra = (tw as unknown[]).filter((id): id is string => typeof id === 'string' && !team.rosterIds.includes(id));
    extra.sort((a, b) => (byId.get(b)?.overall ?? 0) - (byId.get(a)?.overall ?? 0));
    for (const id of extra) {
      const player = byId.get(id);
      if (!player) continue;
      if (team.rosterIds.length < BALANCE.salary.rosterMaxRegular) {
        team.rosterIds.push(id);
      } else {
        player.teamId = null;
        player.pool = 'freeAgent';
        if (league.contracts) {
          league.contracts = league.contracts.filter((c) => c.playerId !== id);
        }
        syncPlayerContractSnapshot(player, null);
      }
    }
  }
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
  // 階段 10：完整性檢查（v2 存檔帶 checksum；寫到一半損壞／被竄改
  // 時在此擋下並給清楚錯誤，雙槽協議據此回退上一完整存檔）。
  if (rec.saveChecksum !== undefined) {
    if (typeof rec.saveChecksum !== 'string') {
      throw new Error('讀檔失敗：saveChecksum 形狀錯誤，存檔可能已損壞');
    }
    const expected = rec.saveChecksum;
    const rest = { ...rec };
    delete rest.saveChecksum;
    if (saveChecksum(JSON.stringify(rest)) !== expected) {
      throw new Error('讀檔失敗：存檔 checksum 不符，存檔可能已損壞（寫入中斷或資料被修改）');
    }
    delete rec.saveChecksum;
  }
  // 版本遷移：v1（9B 以前，無 saveVersion）→ v2；未來版本清楚報錯。
  migrateSaveData(rec);
  // 階段 6b 壓縮還原（舊形狀物件陣列直接沿用；陣列形狀還原為物件）。
  // 7d：舊季比賽摘要先展開（季由小到大），再接最近季的元組——歸檔依季順
  // 序追加，故摘要季恆在元組季之前，陣列順序與原物件一致，重序列化冪等。
  if (Array.isArray(rec.archivedGames) || rec.archivedGamesSummary !== undefined) {
    const summaryGames = decodeArchivedGamesSummary(rec.archivedGamesSummary);
    const tupleGames = Array.isArray(rec.archivedGames)
      ? (rec.archivedGames as unknown[]).map((g) => decodeArchivedGame(g))
      : [];
    rec.archivedGames = [...summaryGames, ...tupleGames];
    delete rec.archivedGamesSummary;
  }
  if (Array.isArray(rec.seasonHistory)) {
    rec.seasonHistory = (rec.seasonHistory as unknown[]).map((s) => {
      const sh = s as Record<string, unknown>;
      if (Array.isArray(sh.playerSeasons)) {
        sh.playerSeasons = (sh.playerSeasons as unknown[]).map((r) => decodePlayerSeasonHistory(r));
      }
      return sh;
    });
  }
  // 階段 7 成長報告／成長紀錄的元組還原（物件形舊存檔直接沿用）。
  if (Array.isArray(rec.growthReports)) {
    rec.growthReports = (rec.growthReports as unknown[]).map((r) => decodeGrowthReport(r));
  }
  if (Array.isArray(rec.players)) {
    rec.players = (rec.players as unknown[]).map((p) => {
      const rec2 = p as Record<string, unknown>;
      if (Array.isArray(rec2.growthHistory)) {
        rec2.growthHistory = decodeGrowthHistory(rec2.growthHistory);
      }
      if (rec2.ratings !== undefined) {
        rec2.ratings = decodeRatings(rec2.ratings);
      }
      return rec2;
    });
  }
  // 舊存檔相容（階段 4）：合約與球隊缺新欄位時補預設值（normalize 為冪等操作，
  // 已是新形狀的存檔不受影響，故 JSON round-trip 仍逐字一致）。
  if (Array.isArray(rec.contracts)) {
    rec.contracts = (rec.contracts as unknown[]).map((c) => normalizeContract(c));
  }
  // 階段 7 第三輪修正（7d）：雙向合約遷移須在 normalizeTeam 刪去 twoWayIds 前跑。
  normalizeLegacyTwoWay(data as League);
  rec.teams = (rec.teams as unknown[]).map((t) => normalizeTeam(t));
  // 舊存檔相容（階段 5）：選秀權新形狀／draftPicks 與 picks 同步／球隊 TPE 清單補齊。
  // normalizeLeagueTradeFields 只補缺失欄位、不憑空產生選秀權（開局 420 張
  // 由 buildLeagueFromRoster 建出，見 trade.ts createInitialDraftPicks）。
  normalizeLeagueTradeFields(data as League);
  // 階段 8：缺職員／士氣／化學反應欄位的舊存檔補齊（見 staff.ts
  // normalizeLeaguePhase8）：無職員時生成 30 隊職員、缺欄位補預設值。
  normalizeLeaguePhase8(data as League);
  // 階段 9：個性／定位原因／事件欄位補齊（見 events.normalizeLeaguePhase9）。
  normalizeLeaguePhase9(data as League);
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

  // 階段 8：化學反應換季結算——以休賽期開始前拍下的舊名單（見 offseason.ts
  // startOffseason 的 phase8PrevRosters）對照現名單算留隊比例；無快照時
  // 以現名單視為全數留隊（continuity＝1，不懲罰）。
  const prevRec = (league as unknown as Record<string, unknown>).phase8PrevRosters as Record<string, string[]> | undefined;
  const prevRosters = new Map<string, Set<string>>();
  for (const team of league.teams) {
    const prev = prevRec?.[team.id];
    prevRosters.set(team.id, new Set(prev ?? team.rosterIds));
  }
  settleChemistryForRollover(league, prevRosters);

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

  // 階段 7：換季時把新賽季開幕日前已到復出日的傷病結案（recoverInjury，
  // 含復發抽籤與重傷永久下降）；仍未到復出日者繼續帶傷進新賽季
  // （跨季重傷，例：6 月阿基里斯腱斷裂、復出日在次年 3 月）。
  // 傷病特例（DPE）為單季有效，換季時全部清除（未用完亦不保留）。
  const newSeasonStart = dates.seasonStart;
  for (const p of league.players) {
    if (!p.injury) continue;
    if (p.injury.expectedReturnOn !== null && p.injury.expectedReturnOn <= newSeasonStart) {
      recoverInjury(p, newSeasonStart, rng);
    }
  }
  removeExpiredDpes(league, newSeasonStart);
  league.disabledPlayerExceptions = [];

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
  // 階段 9：換季後同步定位（戰績歸零、改讀上季 SeasonHistory＋遲滯）
  // 與資訊事件（獎項／冠軍／紀錄打破結算入列）。
  syncTeamPhases(league);
  syncInfoEventsFromLeague(league);
  // 階段 10：選秀權滾動補齊未來 7 年視野（舊版只建開局 7 年，
  // 2034 年後無未來籤，見 trade.ts ensureDraftPicks）。
  ensureDraftPicks(league);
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
    // 階段 7 第三輪修正（7d）：雙向合約已移除，匯入合約一律為標準合約
    // （舊 roster 檔的 contractType 'twoWay' 在此忽略；開局資料本身亦已
    // 在 assemble.ts 改為標準底薪／自由球員，見 phase7-design.md §11.12）。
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
      type: 'standard' as Contract['type'],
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
      signingException: null,
      birdRights: birdYears >= 3 ? 'full' : birdYears === 2 ? 'early' : birdYears === 1 ? 'nonBird' : 'none',
      birdYears,
      contractSource: p.contract?.contractSource === 'real' ? 'real' : 'estimated',
    });
  }
  return out;
}
