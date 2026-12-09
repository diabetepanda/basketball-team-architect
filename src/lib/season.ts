/**
 * 賽季推進（階段 2 簡易版）
 * ============================================================
 * 存檔大小策略：
 * - Game.events 平常為空：快速模擬不存逐回合文字轉播（需要時才由
 *   模擬端以 includePlayByPlay: true 產生，本函式固定傳 false）。
 * - boxScore 全留：每場約 20 列數字，整季 1230 場約 25k 列，
 *   JSON 約數 MB，可接受。
 * - 若未來存檔過大，舊比賽只留 boxScore 摘要（總分＋各節比分，
 *   不留逐人數據）——階段 2 先不實作摘要化，只留此註解。
 *
 * 本模組不直接改 league：simulateDay 只回傳當日打完的比賽，
 * simulateUntil 只回傳打完的比賽、是否提早停止與最後實際模擬的日期
 * （lastDate：未提早停止時＝endDate；提早停止時＝停下的當天，
 * 呼叫端寫回 currentDate 須用 lastDate，不得用 endDate）；
 * 把 Game 寫回 league.games、更新 season.currentDate 與 standings 快取，
 * 都由呼叫端決定。
 *
 * 模擬實作位於 ./sim.ts（simulateGame，回傳 { game, playByPlay }）
 * 與 ./rotation.ts（defaultRotation）；本模組直接 import，
 * 不再以 createRequire 延遲載入（模擬模組已落地，繞路已無必要）。
 */
import { simulateGame } from './sim.ts';
import { defaultRotation } from './rotation.ts';
import { computeStandings } from './standings.ts';
import type { Game, League, Player, Team } from '../types.ts';
import type { Rng } from './rng.ts';
import type { RotationPlan } from './sim.ts';
import type { GameInjury } from './injuries.ts';

/** YYYY-MM-DD 加減天數（用 UTC 避開時區問題） */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function gamesOnDate(games: Game[], date: string): Game[] {
  return games.filter((g) => g.date === date);
}

/** 該隊前一日有比賽即為背靠背（不論前日比賽是否已打完） */
function isBackToBack(games: Game[], teamId: string, date: string): boolean {
  const prev = addDays(date, -1);
  return games.some(
    (g) => g.date === prev && (g.homeTeamId === teamId || g.awayTeamId === teamId),
  );
}

/**
 * 輪替：用該隊 Team.rotation；若 rotation.auto 為 true 或
 * targetMinutes 為空（或先發不滿 5 人），改用 defaultRotation。
 */
function resolveRotation(team: Team, players: Player[]): RotationPlan {
  const rot = team.rotation;
  const hasTargets = rot.targetMinutes && Object.keys(rot.targetMinutes).length > 0;
  if (!rot.auto && hasTargets && rot.starters.length === 5) {
    return { starters: rot.starters, benchOrder: rot.benchOrder, targetMinutes: rot.targetMinutes };
  }
  return defaultRotation(players);
}

function findTeam(league: League, teamId: string): Team {
  const team = league.teams.find((t) => t.id === teamId);
  if (!team) throw new Error(`推進失敗：聯盟中找不到球隊 ${teamId}`);
  return team;
}

/** 階段 7：當日比賽的詳細結果（played＋本日比賽中受傷清單）。
 * simulateDay 為舊介面（只回傳 played），新流程用 simulateDayDetailed。 */
export interface DayResult {
  played: Game[];
  injuries: GameInjury[];
}

export function simulateDay(league: League, date: string, rng: Rng): Game[] {
  return simulateDayDetailed(league, date, rng).played;
}

/** 階段 7：當日比賽＋傷病（比賽中受傷判定開啟，見 sim.ts；傷病亂數
 * 以 gameId＋日期派生，不動主模擬亂數流）。 */
export function simulateDayDetailed(league: League, date: string, rng: Rng): DayResult {
  const todays = gamesOnDate(league.games, date).filter((g) => g.status === 'scheduled');
  if (todays.length === 0) return { played: [], injuries: [] };

  const played: Game[] = [];
  const injuries: GameInjury[] = [];
  for (const scheduled of todays) {
    const homeTeam = findTeam(league, scheduled.homeTeamId);
    const awayTeam = findTeam(league, scheduled.awayTeamId);
    const homePlayers = league.players.filter((p) => p.teamId === scheduled.homeTeamId);
    const awayPlayers = league.players.filter((p) => p.teamId === scheduled.awayTeamId);
    if (homePlayers.length === 0) throw new Error(`推進失敗：${scheduled.homeTeamId} 沒有球員可出賽`);
    if (awayPlayers.length === 0) throw new Error(`推進失敗：${scheduled.awayTeamId} 沒有球員可出賽`);

    // 傳複本給模擬端，避免模擬過程意外改到聯盟的球員物件
    const input = {
      gameId: scheduled.id,
      date: scheduled.date,
      season: scheduled.season,
      home: {
        teamId: homeTeam.id,
        players: structuredClone(homePlayers),
        rotation: resolveRotation(homeTeam, homePlayers),
        isBackToBack: isBackToBack(league.games, homeTeam.id, date),
      },
      away: {
        teamId: awayTeam.id,
        players: structuredClone(awayPlayers),
        rotation: resolveRotation(awayTeam, awayPlayers),
        isBackToBack: isBackToBack(league.games, awayTeam.id, date),
      },
    };
    const result = simulateGame(input, rng, { includePlayByPlay: false, injuries: true });
    if (!result || typeof result !== 'object' || !result.game) {
      throw new Error(`推進失敗：simulateGame 未回傳比賽結果（${scheduled.id}）`);
    }
    injuries.push(...result.injuries);
    // 以排定比賽的身分欄位為準；events 固定清空（快速模擬不存逐回合文字）
    played.push({
      ...scheduled,
      ...result.game,
      id: scheduled.id,
      date: scheduled.date,
      season: scheduled.season,
      homeTeamId: scheduled.homeTeamId,
      awayTeamId: scheduled.awayTeamId,
      isPlayoff: scheduled.isPlayoff,
      playoffRound: scheduled.playoffRound,
      playoffGame: scheduled.playoffGame,
      isPlayIn: scheduled.isPlayIn,
      isAllStar: scheduled.isAllStar,
      status: 'final',
      events: [],
    });
  }
  return { played, injuries };
}

/**
 * 逐日推進到 endDate（含當天）。每天推進前檢查 shouldStop：
 * 回傳 true 即停在「當天結束」——當天比賽已完整模擬（由呼叫端寫回後
 * 狀態一致、可存檔），之後從 league.season.currentDate 繼續呼叫即可接著推進。
 * lastDate 為最後實際模擬的日期（未停止時＝endDate；停止時＝停下的當天；
 * 一天都未推進時＝推進前的 currentDate）。
 */
export function simulateUntil(
  league: League,
  endDate: string,
  rng: Rng,
  shouldStop?: () => boolean,
  onDay?: (date: string, played?: Game[], injuries?: GameInjury[]) => void,
): { played: Game[]; stoppedEarly: boolean; lastDate: string } {
  const played: Game[] = [];
  let stoppedEarly = false;
  let cursor = addDays(league.season.currentDate, 1);
  let lastDate = league.season.currentDate;
  while (cursor <= endDate) {
    if (shouldStop?.()) {
      stoppedEarly = true;
      break;
    }
    // 階段 7：用詳細版（帶傷病清單），onDay 收到當天比賽＋傷病；
    // 舊鉤子只看 date 參數，不受影響。
    const day = simulateDayDetailed(league, cursor, rng);
    played.push(...day.played);
    lastDate = cursor;
    // 每日鉤子（階段 5 整合：交易定期掃描、讓渡每日結算等流程層工作由此觸發；
    // 在當天比賽模擬完、寫回前呼叫——鉤子內的操作（交易／認領）會影響之後
    // 幾天的比賽名單，呼叫端須傳明確的 date，不得依賴 league.season.currentDate，
    // 因為 runFullSeason 是整段模擬完才一次寫回 currentDate）。
    onDay?.(cursor, day.played, day.injuries);
    cursor = addDays(cursor, 1);
  }
  return { played, stoppedEarly, lastDate };
}

// ------------------------------------------------------------------ 寫回（階段 3 新增）

/** 以「例行賽已打比賽」重算 season.standings 與各隊 wins／losses 快取（附加賽／季後賽勝場不計入例行賽排名） */
function refreshStandings(league: League): void {
  const regularGames = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar);
  const rows = computeStandings(regularGames, league.teams.map((t) => t.id));
  const standings: Record<string, { wins: number; losses: number }> = {};
  for (const r of rows) standings[r.teamId] = { wins: r.wins, losses: r.losses };
  league.season.standings = standings;
  for (const team of league.teams) {
    const rec = standings[team.id];
    if (rec) {
      team.wins = rec.wins;
      team.losses = rec.losses;
    }
  }
}

/**
 * 寫回輔助（階段 3 新增）：把 simulateDay／simulateUntil 打完的比賽寫回 league。
 * - 依 id 覆蓋 league.games 中對應的排定比賽；played 中有 league.games
 *   之外的新比賽（例如季後賽模組產生的）則補進去
 * - currentDate 只往前推到 date，不往後
 * - season.standings 與各隊 wins／losses 快取以例行賽重算（見 refreshStandings）
 * seasonFlow.ts 的推進函式用它寫回；本檔案原本的 simulateDay／simulateUntil
 * 仍保持純函式（不直接改 league），呼叫端自行決定是否寫回。
 */
export function applySimulatedGames(league: League, played: Game[], date: string): void {
  const byId = new Map(played.map((g) => [g.id, g]));
  league.games = league.games.map((g) => byId.get(g.id) ?? g);
  for (const g of played) {
    if (!league.games.some((x) => x.id === g.id)) league.games.push(g);
  }
  if (date > league.season.currentDate) league.season.currentDate = date;
  refreshStandings(league);
}
