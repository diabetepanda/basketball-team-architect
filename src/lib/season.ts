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
import type { RotationPlan, SimTeamInput } from './sim.ts';
import type { GameInjury } from './injuries.ts';
import { staffBonusBreakdown, staffByRole } from './staff.ts';
import { simEffectForTeam, updateChemistryMonthly, updateMoraleMonthly } from './morale.ts';
import { tacticsGameModifier } from './tactics.ts';
import { scheduleDatesForYear } from './schedule.ts';
import { adjustRotationForAiPhase } from './aiBehavior.ts';

/**
 * 階段 8：為一場比賽組出帶職員／戰術／士氣加成的 SimTeamInput。
 * - tactics：該隊戰術設定；coach：總教練（戰術執行＋風格比對）；
 * - tacticsMod 以聯盟上下文算出（含總教練在職滿 30 天門檻）；
 * - moraleChemPct：士氣／化學反應命中率加減（夾 ±0.7pp，修正回合）；
 * - trainerInjuryFactor／trainerRecoveryFactor：訓練員加成。
 * 舊聯盟（無職員／無士氣狀態）時各項退回中性值，不影響舊比賽。
 */
export function phase8SimTeamInput(
  league: League,
  team: Team,
  players: Player[],
  rotation: RotationPlan,
  date: string,
  isBackToBack: boolean,
): SimTeamInput {
  const bonuses = staffBonusBreakdown(league, team.id, date);
  const coach = staffByRole(league, team.id, 'headCoach');
  const tacticsMod = tacticsGameModifier(players, rotation.targetMinutes, team.tactics, coach, date, league);
  return {
    teamId: team.id,
    players,
    rotation,
    isBackToBack,
    tactics: team.tactics,
    coach,
    tacticsMod,
    moraleChemPct: simEffectForTeam(league, team.id),
    trainerInjuryFactor: bonuses.trainerInjuryFactor,
    trainerRecoveryFactor: bonuses.trainerRecoveryFactor,
  };
}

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
function resolveRotation(team: Team, players: Player[], league?: League): RotationPlan {
  const rot = team.rotation;
  const hasTargets = rot.targetMinutes && Object.keys(rot.targetMinutes).length > 0;
  const plan = !rot.auto && hasTargets && rot.starters.length === 5
    ? { starters: rot.starters, benchOrder: rot.benchOrder, targetMinutes: rot.targetMinutes }
    : defaultRotation(players);
  // 階段 9：重建 AI 隊給年輕人上場時間（目標分鐘依年齡調整，總和 240）；
  // 玩家隊與非重建隊不受影響。手動輪替的 AI 隊同樣調整（AI 無手動意圖）。
  return adjustRotationForAiPhase(plan, players, team, league?.userTeamId === team.id);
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
    // 階段 8：戰術／總教練／士氣／化學反應／訓練員加成一併傳入（見 phase8SimTeamInput）。
    const input = {
      gameId: scheduled.id,
      date: scheduled.date,
      season: scheduled.season,
      home: phase8SimTeamInput(league, homeTeam, structuredClone(homePlayers), resolveRotation(homeTeam, homePlayers, league), scheduled.date, isBackToBack(league.games, homeTeam.id, date)),
      away: phase8SimTeamInput(league, awayTeam, structuredClone(awayPlayers), resolveRotation(awayTeam, awayPlayers, league), scheduled.date, isBackToBack(league.games, awayTeam.id, date)),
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
  // 階段 8 月更新的賽季區間（見下，每月 1 日觸發）。
  const sched = scheduleDatesForYear(league.currentSeason);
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
    // 階段 8：每月 1 日更新士氣與化學反應（與 seasonFlow.advanceDay 的
    // 7a3 鉤子相同條件；advanceDay 不走 simulateUntil，故不會重複觸發。
    // 未接此處時，runFullSeason 路徑整季只在休賽期更新一次，士氣／化學
    // 幾乎不動——2026-12-11 校準探針發現後補接）。
    const s = sched;
    if (cursor.endsWith('-01') && cursor >= s.seasonStart && cursor <= s.seasonEnd) {
      updateMoraleMonthly(league);
      updateChemistryMonthly(league);
    }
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
