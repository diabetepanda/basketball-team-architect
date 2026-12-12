/**
 * 附加賽與季後賽（階段 3）
 * ============================================================
 * 規則依據：NBA 附加賽與季後賽賽制。
 *
 * - 附加賽（simulatePlayIn）：東西區第 7–10 名參加，名次由 standings.ts
 *   的排名邏輯決定（含 tiebreaker）。7 打 8，勝者為第 7 種子；
 *   9 打 10，敗者淘汰；7、8 戰敗者再打 9、10 戰勝者，勝者為第 8 種子。
 *   附加賽比賽 isPlayIn=true、isPlayoff=false、playoffRound='playIn'。
 * - 季後賽（simulateSeries／simulatePlayoffs）：16 隊，四輪皆七戰四勝，
 *   主場順序 2-2-1-1-1，高種子有主場優勢。系列賽打到一方 4 勝即停。
 *   季後賽比賽 isPlayoff=true、playoffRound 為輪次、playoffGame 為系列賽內場次。
 * - 總冠軍賽主場：例行賽勝率較佳者有主場優勢（勝率相同比種子，再相同比 teamId）。
 * - 季後賽輪替（playoffRotation）：先發目標分鐘 ＋BALANCE.playoffs.rotation
 *   .starterBoostMinutes，輪替縮到 rotationSize 人（先發 5＋替補 3）。
 * - 季後賽數據與例行賽分開：aggregatePlayoffStats 只彙總 isPlayoff 的比賽
 *   （複用 seasonStats.ts 的 aggregateSeasonStats，同一份加總邏輯，
 *   口徑一致；gp 只計季後賽場次）。
 * - FMVP（selectFinalsMvp）：只從冠軍隊選，公式見 BALANCE.playoffs.fmvp。
 *
 * 本模組不直接改 league：所有函式只回傳打完的比賽／系列賽／對戰表，
 * 把 Game 寫回 league.games、更新 standings 與 season.currentDate，
 * 都由呼叫端（seasonFlow，階段 3 流程模組）決定。seasonFlow 以注入
 * runner 方式呼叫本模組的 simulatePlayIn／simulateSeries／simulatePlayoffs。
 * 階段 7 補充：傷病亦只回傳、不直接套用（PlayoffSeries.injuries／
 * PlayInResult.injuries，呼叫端以 injuries.ts applyGameInjuries 套用到
 * 聯盟——本模組若在系列賽內直接改 league，同一聯盟跑兩次同一系列賽
 * 結果會不同，決定性測試即以此為準）。系列賽內受傷者之後幾場缺席，
 * 以本地 injuredSoFar 名單＋rotationWithoutInjured 的 excludeIds 實現
 * （不動聯盟物件）；復出／缺席計數由呼叫端在輪次結束後逐日推進。
 * 階段 7 第二輪修正（7c）：系列賽中傷癒歸隊——開打時帶傷、預計復出日
 * 落在本場比賽日（含）之前的球員，本場起回到輪替（不限分鐘、不扣能力，
 * 不走帶傷上陣路徑）。判定以 injury.expectedReturnOn ≤ 比賽日為準、
 * 每場重算（聯盟物件不動）；系列賽內新受傷者（injuredSoFar）不適用，
 * 依既有設計整個系列賽不進輪替。附加賽同法處理。
 * 接線點：
 *   - simulatePlayIn(league, rng, opts?) → { games, seeds, eliminated }
 *   - simulatePlayoffs(league, rng, opts?) → PlayoffBracket
 *     （opts.playInResult 傳入 simulatePlayIn 的回傳值，第 7／8 種子
 *     就用附加賽結果；不傳時退回例行賽第 7／8 名——適用於已在別處
 *     解決附加賽、或直接跳過附加賽的流程）
 *   - simulateSeries(league, homeTeamId, awayTeamId, round, rng, opts?)
 *     → PlayoffSeries（單一輪次重打／補打時用）
 *   - opts.rotationOverrides 可在每輪前由玩家手動改輪替。
 *
 * 決定性：亂數只用傳入的 Rng（mulberry32），絕不用 Math.random；
 * 同一種子、同一輸入 → 完全同一結果。
 * 日期：附加賽與系列賽的比賽日期由 startDate 起、依 BALANCE.playoffs
 * 的間隔天數排定；simulatePlayoffs 內各輪依序推進（同輪系列賽共用
 * 輪次開打日，下一輪在上一輪最晚結束後 roundGapDays 天開打）。
 */

import { BALANCE } from '../config.ts';
import { playerNameZh, teamNameZh } from './displayText.ts';
import type { Game, League, Player, Team } from '../types.ts';
import { simulateGame, type RotationPlan } from './sim.ts';
import { applyMinutesCap, defaultRotation, rotationWithoutInjured, validateTargetMinutes } from './rotation.ts';
import { computeStandings, rankConference, type StandingRow } from './standings.ts';
import { aggregateSeasonStats, type PlayerSeasonLine } from './seasonStats.ts';
import { addDays, phase8SimTeamInput } from './season.ts';
import type { Rng } from './rng.ts';
import { decidePlayThroughInjury, maybeWorsenPlayThrough, playThroughPenalty, type GameInjury } from './injuries.ts';

// ------------------------------------------------------------------ 型別

/** 季後賽輪次（Game.playoffRound 存的字串與此一致） */
export type PlayoffRound = 'firstRound' | 'conferenceSemis' | 'conferenceFinals' | 'finals';

export type Conference = 'East' | 'West';

/** 單一七戰四勝系列賽 */
export interface PlayoffSeries {
  id: string;
  season: number;
  round: PlayoffRound;
  /** 高種子（主場優勢方）；homeWins／awayWins 以此兩隊為準，非以當場主客為準 */
  homeTeamId: string;
  awayTeamId: string;
  homeWins: number;
  awayWins: number;
  games: Game[];
  winnerTeamId: string;
  status: 'complete';
  /** 階段 7：本系列賽產生的傷病（比賽中受傷＋帶傷上陣惡化）。
   * 只回傳、不直接套用到聯盟（本模組不改 league，見模組開頭說明）；
   * 呼叫端（runFullSeason／seasonFlow）以 injuries.ts applyGameInjuries
   * 套用，並在輪次結束後逐日推進復出／缺席計數。 */
  injuries: GameInjury[];
}

/** 附加賽結果 */
export interface PlayInResult {
  games: Game[];
  seeds: { east: { 7: string; 8: string }; west: { 7: string; 8: string } };
  eliminated: string[];
  /** 階段 7：附加賽產生的傷病（同上；只回傳，呼叫端套用到聯盟）。 */
  injuries: GameInjury[];
}

/** 完整季後賽對戰表 */
export interface PlayoffBracket {
  season: number;
  /** 東／西區各 7 個系列賽：首輪 4＋準決賽 2＋決賽 1，依輪次順序排列 */
  east: PlayoffSeries[];
  west: PlayoffSeries[];
  finals: PlayoffSeries | null;
  championTeamId: string;
  runnerUpTeamId: string;
  fmvpPlayerId: string;
  /** 每區第 1–8 種子對照（第 7／8 種子為附加賽結果或例行賽名次，見 simulatePlayoffs） */
  seeds: { east: Record<number, string>; west: Record<number, string> };
}

/** bracketSummary 的單一系列賽摘要 */
export interface BracketSeriesSummary {
  round: PlayoffRound;
  conference: Conference | 'Finals';
  homeTeamId: string;
  awayTeamId: string;
  homeWins: number;
  awayWins: number;
  winnerTeamId: string;
  games: Array<{ gameNumber: number; homeTeamId: string; awayTeamId: string; homeScore: number; awayScore: number }>;
}

/** bracketSummary 回傳：結構化摘要＋易讀文字行 */
export interface BracketSummary {
  season: number;
  championTeamId: string;
  runnerUpTeamId: string;
  fmvpPlayerId: string;
  series: BracketSeriesSummary[];
  /** 易讀文字行，例：'東區首輪：BOS 4-2 MIA'、'總冠軍：BOS'、'FMVP：BOS-player-1' */
  lines: string[];
}

export interface PlayInOptions {
  /** 附加賽開打日（預設：例行賽結束日 currentDate 的隔天） */
  startDate?: string;
  /** 每輪前手動改輪替：key = teamId */
  rotationOverrides?: Record<string, RotationPlan>;
  /** 階段 7：帶傷上陣決定（playerId → true 硬上／false 不硬上；玩家隊
   * 由 UI 傳入明確決定；未傳入者走 decidePlayThroughInjury——玩家隊
   * 預設不硬上、AI 依情況自動決定）。 */
  playThroughDecisions?: Record<string, boolean>;
}

export interface PlayoffSeriesOptions {
  /** 系列賽開打日（預設：currentDate 的隔天） */
  startDate?: string;
  /** 每輪前手動改輪替：key = teamId */
  rotationOverrides?: Record<string, RotationPlan>;
  /** 階段 7：帶傷上陣決定（同 PlayInOptions）。 */
  playThroughDecisions?: Record<string, boolean>;
}

export interface PlayoffsOptions {
  /** 附加賽結果（simulatePlayIn 的回傳值）；不傳時第 7／8 種子取例行賽第 7／8 名 */
  playInResult?: PlayInResult;
  /** 季後賽開打日（預設：currentDate 的隔天） */
  startDate?: string;
  /** 每輪前手動改輪替：key = teamId */
  rotationOverrides?: Record<string, RotationPlan>;
  /** 階段 7：帶傷上陣決定（同 PlayInOptions）。 */
  playThroughDecisions?: Record<string, boolean>;
}

// ------------------------------------------------------------------ 常數

const ROUND_ZH: Record<PlayoffRound, string> = {
  firstRound: '首輪',
  conferenceSemis: '分區準決賽',
  conferenceFinals: '分區決賽',
  finals: '總冠軍賽',
};

const CONF_ZH: Record<Conference, string> = { East: '東區', West: '西區' };

const PLAYOFF_ROUNDS: PlayoffRound[] = ['firstRound', 'conferenceSemis', 'conferenceFinals', 'finals'];

// ------------------------------------------------------------------ 內部小工具

function findTeam(league: League, teamId: string): Team {
  const team = league.teams.find((t) => t.id === teamId);
  if (!team) throw new Error(`季後賽失敗：聯盟中找不到球隊 ${teamId}`);
  return team;
}

function teamPlayers(league: League, teamId: string): Player[] {
  const players = league.players.filter((p) => p.teamId === teamId);
  if (players.length === 0) throw new Error(`季後賽失敗：${teamId} 沒有球員可出賽`);
  return players;
}

/**
 * 例行賽排名：只用例行賽比賽算排名（排除季後賽／附加賽比賽，
 * 否則附加賽打完後再算排名會把附加賽戰績也算進去）。
 * 回傳每區依種子順序排好的 StandingRow（seed 1–N）。
 */
function conferenceRanks(league: League, minPerConference: number): { east: StandingRow[]; west: StandingRow[] } {
  const regularGames = league.games.filter((g) => !g.isPlayoff && !g.isPlayIn);
  const teamIds = league.teams.map((t) => t.id);
  const rows = computeStandings(regularGames, teamIds);
  const meta = league.teams.map((t) => ({ id: t.id, conference: t.conference, division: t.division }));
  const ranked = rankConference(rows, regularGames, meta);
  const east = ranked
    .filter((r) => meta.find((m) => m.id === r.teamId)?.conference === 'East')
    .sort((a, b) => a.seed - b.seed);
  const west = ranked
    .filter((r) => meta.find((m) => m.id === r.teamId)?.conference === 'West')
    .sort((a, b) => a.seed - b.seed);
  if (east.length < minPerConference || west.length < minPerConference) {
    throw new Error(
      `附加賽／季後賽需要每區至少 ${minPerConference} 隊，實際東區 ${east.length} 隊、西區 ${west.length} 隊`,
    );
  }
  return { east, west };
}

/** 預設開打日：currentDate 的隔天 */
function defaultStartDate(league: League): string {
  return addDays(league.season.currentDate, 1);
}

/**
 * 整數分鐘分配（最大餘數法）：total 分給 items（權重 weight），
 * 每人夾在 [min, max]，總和精確等於 total；夾取後若總和仍有差，
 * 逐分鐘修補（加分給未滿上限者、扣分從高於下限者扣），湊不出來拋錯。
 */
function distributeMinutes(
  total: number,
  items: Array<{ id: string; weight: number }>,
  min: number,
  max: number,
): Record<string, number> {
  if (items.length === 0) throw new Error('分配分鐘失敗：沒有球員可分配');
  const weightSum = items.reduce((s, it) => s + Math.max(0, it.weight), 0) || items.length;
  const raw = items.map((it) => (total * Math.max(0, it.weight)) / weightSum);
  const alloc = raw.map((r) => Math.floor(r));
  let left = total - alloc.reduce((a, b) => a + b, 0);
  const byRemainder = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || (items[a.i].id < items[b.i].id ? -1 : 1));
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    alloc[i] += 1;
    left -= 1;
  }
  for (let i = 0; i < alloc.length; i++) alloc[i] = Math.min(max, Math.max(min, alloc[i]));
  let diff = total - alloc.reduce((a, b) => a + b, 0);
  let guard = 0;
  while (diff !== 0 && guard++ < 10000) {
    if (diff > 0) {
      const cands = items
        .map((it, i) => ({ i, w: it.weight }))
        .filter((c) => alloc[c.i] < max)
        .sort((a, b) => b.w - a.w || (items[a.i].id < items[b.i].id ? -1 : 1));
      if (cands.length === 0) break;
      alloc[cands[0].i] += 1;
      diff -= 1;
    } else {
      const cands = items
        .map((it, i) => ({ i, w: it.weight }))
        .filter((c) => alloc[c.i] > min)
        .sort((a, b) => a.w - b.w || (items[a.i].id < items[b.i].id ? -1 : 1));
      if (cands.length === 0) break;
      alloc[cands[0].i] -= 1;
      diff += 1;
    }
  }
  if (diff !== 0) {
    throw new Error(`分配分鐘失敗：${items.length} 人在 [${min}, ${max}] 區間內湊不出總和 ${total}`);
  }
  const out: Record<string, number> = {};
  items.forEach((it, i) => {
    out[it.id] = alloc[i];
  });
  return out;
}

// ------------------------------------------------------------------ 季後賽輪替

/**
 * 季後賽輪替：以 Team.rotation 為底（無效時用 defaultRotation），
 * 先發每人目標分鐘 ＋boost（預設 BALANCE.playoffs.rotation.starterBoostMinutes），
 * 替補取 Overall 最高的前 rotationSize−5 人，輪替縮到 rotationSize 人。
 * 先發分鐘夾在 [原目標＋boost, starterMaxMinutes]；替補分鐘按原目標比例分配，
 * 夾在 [benchMinMinutes, benchMaxMinutes]；總和精確為 240（可直接餵 simulateGame）。
 * 玩家可在每輪前手動改：把改好的 RotationPlan 傳進 simulateSeries／
 * simulatePlayoffs 的 opts.rotationOverrides[teamId]。
 */
export function playoffRotation(team: Team, players: Player[], boost?: number): RotationPlan {
  const cfg = BALANCE.playoffs.rotation;
  const boostMin = boost ?? cfg.starterBoostMinutes;
  const byId = new Map(players.map((p) => [p.id, p]));

  // 底：Team.rotation 有效（先發 5 人皆在名單內、目標分鐘非空）就用它，否則 defaultRotation
  const rot = team.rotation;
  const baseValid =
    rot.starters.length === 5 &&
    rot.starters.every((id) => byId.has(id)) &&
    rot.targetMinutes &&
    Object.keys(rot.targetMinutes).length > 0;
  const base: RotationPlan = baseValid
    ? { starters: rot.starters, benchOrder: rot.benchOrder, targetMinutes: rot.targetMinutes }
    : defaultRotation(players);

  const starters = [...base.starters];
  // 替補：原 benchOrder 中在名單內者，依 Overall 由高到低取前 rotationSize−5 人。
  // 階段 9B 修正回合第二輪：benchOrder 可能因季中交易／裁員而過時（名單內
  // 只剩 2 名替補，剩餘分鐘湊不出來直接拋錯）；不足時以名單內其餘球員
  // 依 Overall 補齊輪替（新簽／換入者本就該進輪替候選）。
  const benchPool = base.benchOrder
    .filter((id) => byId.has(id) && !starters.includes(id))
    .sort((a, b) => (byId.get(b)?.overall ?? 0) - (byId.get(a)?.overall ?? 0) || (a < b ? -1 : 1));
  if (benchPool.length < Math.max(0, cfg.rotationSize - starters.length)) {
    const inPool = new Set([...starters, ...benchPool]);
    const extras = players
      .filter((p) => !inPool.has(p.id))
      .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1))
      .map((p) => p.id);
    benchPool.push(...extras);
  }
  const benchOrder = benchPool.slice(0, Math.max(0, cfg.rotationSize - starters.length));

  // 先發分鐘：原目標＋boost，上限 starterMaxMinutes（下限取原目標，避免低估）
  const targetMinutes: Record<string, number> = {};
  let starterSum = 0;
  for (const id of starters) {
    const baseMin = base.targetMinutes[id] ?? 32;
    const m = Math.min(cfg.starterMaxMinutes, baseMin + boostMin);
    targetMinutes[id] = m;
    starterSum += m;
  }
  // 替補分鐘：剩餘分鐘按原目標比例分配（無原目標者權重取 Overall）
  const benchItems = benchOrder.map((id) => ({
    id,
    weight: base.targetMinutes[id] ?? byId.get(id)?.overall ?? 10,
  }));
  const benchMinutes = distributeMinutes(
    240 - starterSum,
    benchItems,
    cfg.benchMinMinutes,
    cfg.benchMaxMinutes,
  );
  Object.assign(targetMinutes, benchMinutes);

  const plan: RotationPlan = { starters, benchOrder, targetMinutes };
  const issues = validateTargetMinutes(targetMinutes, [...starters, ...benchOrder]);
  if (issues.length > 0) {
    throw new Error(`季後賽輪替不合法（${team.id}）：${issues.join('；')}`);
  }
  return plan;
}

/** 解析某隊當場輪替：有手動覆寫就用覆寫，否則 playoffRotation */
function resolveRotation(
  team: Team,
  players: Player[],
  overrides?: Record<string, RotationPlan>,
): RotationPlan {
  const override = overrides?.[team.id];
  if (override) return override;
  return playoffRotation(team, players);
}

// ------------------------------------------------------------------ 單場季後賽／附加賽

interface PostseasonGameOptions {
  gameId: string;
  date: string;
  homeTeamId: string;
  awayTeamId: string;
  /** 輪次字串：季後賽為 PlayoffRound，附加賽為 'playIn' */
  round: PlayoffRound | 'playIn';
  /** 系列賽內場次（附加賽為 null） */
  gameNumber: number | null;
  isPlayIn: boolean;
  rotationOverrides?: Record<string, RotationPlan>;
  /** 階段 7：帶傷上陣決定（playerId → true／false；未傳入者走 AI／預設規則） */
  playThroughDecisions?: Record<string, boolean>;
  /** 階段 7：系列賽內已受傷的球員 id（本地名單，不動聯盟；見模組開頭說明）。
   * 這些球員之後幾場比賽不進輪替、也不再抽受傷。 */
  excludeIds?: string[];
  /** 階段 7：系列賽當前勝場（供 AI 帶傷上陣決策：落後／淘汰賽加權；
   * 附加賽單場淘汰不傳，視為淘汰賽）。 */
  homeSeriesWins?: number;
  awaySeriesWins?: number;
}

/**
 * 階段 7：某隊本場帶傷上陣的球員 id（輕傷者才可硬上）：
 * - 明確決定（opts.playThroughDecisions[playerId]）優先；
 * - 未決定者：玩家隊預設不硬上，AI 依 decidePlayThroughInjury 自動決定
 *   （球星／淘汰賽／系列賽落後／後段場次較可能硬上）。
 * 惡化判定（maybeWorsenPlayThrough）在本函式內、開打前先抽：惡化者
 * 不上場，惡化傷病以 GameInjury（worsened=true）回傳，呼叫端套用到聯盟。
 */
function resolvePlayThrough(
  league: League,
  players: Player[],
  teamId: string,
  opts: PostseasonGameOptions,
  rng: Rng,
  /** 階段 7 第二輪修正（7c）：本場已傷癒歸隊者——不走帶傷上陣路徑
   * （不限分鐘、不扣能力，見 playPostseasonGame）。 */
  returned: ReadonlySet<string> = new Set(),
): { playIds: string[]; worsened: GameInjury[] } {
  const playIds: string[] = [];
  const worsened: GameInjury[] = [];
  const isHome = teamId === opts.homeTeamId;
  const teamWins = isHome ? (opts.homeSeriesWins ?? 0) : (opts.awaySeriesWins ?? 0);
  const teamLosses = isHome ? (opts.awaySeriesWins ?? 0) : (opts.homeSeriesWins ?? 0);
  const isElimination = opts.isPlayIn || teamLosses >= 3;
  const excluded = new Set(opts.excludeIds ?? []);
  for (const p of players) {
    // 系列賽內已受傷者（本地名單）不再帶傷上陣
    if (excluded.has(p.id)) continue;
    // 已傷癒歸隊者不走帶傷上陣路徑
    if (returned.has(p.id)) continue;
    if (!p.injury || p.injury.severity !== 'minor') continue;
    const explicit = opts.playThroughDecisions?.[p.id];
    const play = decidePlayThroughInjury(
      p,
      {
        isPlayoff: true,
        seriesWins: teamWins,
        seriesLosses: teamLosses,
        isEliminationGame: isElimination,
        gameNumber: opts.gameNumber ?? 1,
      },
      rng,
      { playerChoice: explicit, isUserTeam: teamId === league.userTeamId },
    );
    if (!play) continue;
    const worse = maybeWorsenPlayThrough(p, opts.date, rng);
    if (worse) {
      worsened.push({
        playerId: p.id,
        teamId,
        injury: worse,
        exitMinute: 0,
        quarter: 1,
        worsened: true,
      });
      continue;
    }
    playIds.push(p.id);
  }
  return { playIds, worsened };
}

/** 打一場季後賽／附加賽：走 simulateGame，季後賽不背靠背，賽後補上旗標。
 * postseason: true 讓 simulateGame 套用 BALANCE.playoffs.pace／defense
 * （季後賽回合略慢、防守略強，見 config 註解）；例行賽不傳此旗標。
 * 階段 7：比賽中受傷判定開啟（injuries: true），帶傷上陣者以
 * rotationWithoutInjured 納入輪替、applyMinutesCap 限分鐘、playThrough
 * 能力打折傳入 simulateGame；本場傷病（比賽中受傷＋惡化）一併回傳，
 * 呼叫端以 injuries.ts applyGameInjuries 套用到聯盟。 */
function playPostseasonGame(
  league: League,
  rng: Rng,
  opts: PostseasonGameOptions,
): { game: Game; injuries: GameInjury[] } {
  const homeTeam = findTeam(league, opts.homeTeamId);
  const awayTeam = findTeam(league, opts.awayTeamId);
  const homePlayers = teamPlayers(league, opts.homeTeamId);
  const awayPlayers = teamPlayers(league, opts.awayTeamId);

  // 階段 7 第二輪修正（7c）：系列賽中傷癒歸隊——開打時帶傷、預計復出日
  // 落在本場比賽日（含）之前的球員，本場起回到輪替（不限分鐘、不扣能力）。
  // 判定以 injury.expectedReturnOn ≤ 比賽日為準、每場重算（聯盟物件不動，
  // 輪次結束後呼叫端以 advanceInjuries 推進才正式清掉傷病旗標）。
  // 系列賽內新受傷者（excludeIds）不適用：依既有設計，系列賽內受傷者
  // 整個系列賽不進輪替（即使預計復出日落在系列賽中）。
  const excluded = new Set(opts.excludeIds ?? []);
  const returnedFor = (players: Player[]): string[] =>
    players
      .filter(
        (p) =>
          p.injury != null &&
          p.injury.expectedReturnOn != null &&
          p.injury.expectedReturnOn <= opts.date &&
          !excluded.has(p.id),
      )
      .map((p) => p.id);
  const homeReturned = returnedFor(homePlayers);
  const awayReturned = returnedFor(awayPlayers);

  // 階段 7：帶傷上陣決策＋惡化預抽（惡化者不打，傷病回傳給呼叫端套用）
  const homePT = resolvePlayThrough(league, homePlayers, opts.homeTeamId, opts, rng, new Set(homeReturned));
  const awayPT = resolvePlayThrough(league, awayPlayers, opts.awayTeamId, opts, rng, new Set(awayReturned));
  const injuries: GameInjury[] = [...homePT.worsened, ...awayPT.worsened];

  // 階段 7：硬上者納入輪替（季後賽輪替 8 人：先發 5＋替補 3）並限分鐘；
  // 系列賽內已受傷者（excludeIds）排除在外。
  // 階段 7 第二輪修正（7c）：傷癒歸隊者亦納入輪替（includeIds），但不
  // 限分鐘、不扣能力——與帶傷上陣者分開處理（caps 只套 playIds）。
  const rotationFor = (team: Team, players: Player[], playIds: string[], returnedIds: string[]): RotationPlan => {
    let plan = resolveRotation(team, players, opts.rotationOverrides);
    const excludeIds = opts.excludeIds ?? [];
    const includeIds = [...playIds, ...returnedIds];
    if (includeIds.length > 0 || excludeIds.length > 0) {
      plan = rotationWithoutInjured(plan, players, includeIds, { benchSize: 3, excludeIds });
      if (playIds.length > 0) {
        const caps: Record<string, number> = {};
        for (const id of playIds) caps[id] = playThroughPenalty().minutesCap;
        plan = applyMinutesCap(plan, caps, players);
      }
    }
    return plan;
  };
  const homeRotation = rotationFor(homeTeam, homePlayers, homePT.playIds, homeReturned);
  const awayRotation = rotationFor(awayTeam, awayPlayers, awayPT.playIds, awayReturned);
  const playThroughMap: Record<string, number> = {};
  for (const id of [...homePT.playIds, ...awayPT.playIds]) {
    playThroughMap[id] = playThroughPenalty().ratingPenalty;
  }

  const result = simulateGame(
    {
      gameId: opts.gameId,
      date: opts.date,
      season: league.currentSeason,
      // 階段 8：戰術／總教練／士氣／化學反應／訓練員加成一併傳入（季後賽亦同）。
      home: phase8SimTeamInput(league, homeTeam, structuredClone(homePlayers), homeRotation, opts.date, false),
      away: phase8SimTeamInput(league, awayTeam, structuredClone(awayPlayers), awayRotation, opts.date, false),
    },
    rng,
    { includePlayByPlay: false, postseason: true, injuries: true, playThrough: playThroughMap },
  );
  injuries.push(...result.injuries);
  const game = result.game;
  game.isPlayoff = !opts.isPlayIn;
  game.isPlayIn = opts.isPlayIn;
  game.playoffRound = opts.round;
  game.playoffGame = opts.gameNumber;
  return { game, injuries };
}

function gameWinner(game: Game): string {
  if (game.homeScore === null || game.awayScore === null) {
    throw new Error(`比賽 ${game.id} 尚未打完，無法判定勝隊`);
  }
  return game.homeScore > game.awayScore ? game.homeTeamId : game.awayTeamId;
}

// ------------------------------------------------------------------ 附加賽

/**
 * 附加賽（NBA 規則）：東西區第 7–10 名參加。
 * 賽制（每區 3 場，共 6 場）：
 *   Day 0：7 打 8（勝者為第 7 種子）、9 打 10（敗者淘汰）；
 *   Day +deciderGapDays：7、8 戰敗者（主場）打 9、10 戰勝者，勝者為第 8 種子。
 * 主場皆為較高種子（7 打 8 由第 7 主場；9 打 10 由第 9 主場；決定戰由 7、8 戰敗者主場）。
 */
export function simulatePlayIn(league: League, rng: Rng, opts: PlayInOptions = {}): PlayInResult {
  const { east, west } = conferenceRanks(league, 10);
  const startDate = opts.startDate ?? defaultStartDate(league);
  const deciderDate = addDays(startDate, BALANCE.playoffs.playIn.deciderGapDays);
  const season = league.currentSeason;
  const games: Game[] = [];
  const injuries: GameInjury[] = [];
  // 階段 7：附加賽內已受傷名單（本地，不動聯盟；同系列賽邏輯）。
  const injuredSoFar = new Set<string>();

  const seeds: PlayInResult['seeds'] = {
    east: { 7: '', 8: '' },
    west: { 7: '', 8: '' },
  };
  const eliminated: string[] = [];

  // 固定出賽順序（決定性）：每區先 7-8、再 9-10、最後決定戰；東區打完再打西區
  for (const conf of ['east', 'west'] as const) {
    const rows = conf === 'east' ? east : west;
    const t7 = rows[6].teamId;
    const t8 = rows[7].teamId;
    const t9 = rows[8].teamId;
    const t10 = rows[9].teamId;
    const prefix = conf === 'east' ? 'E' : 'W';

    const game78 = playPostseasonGame(league, rng, {
      gameId: `PI-${season}-${prefix}78`,
      date: startDate,
      homeTeamId: t7,
      awayTeamId: t8,
      round: 'playIn',
      gameNumber: null,
      isPlayIn: true,
      rotationOverrides: opts.rotationOverrides,
      playThroughDecisions: opts.playThroughDecisions,
      excludeIds: [...injuredSoFar],
    });
    injuries.push(...game78.injuries);
    const game910 = playPostseasonGame(league, rng, {
      gameId: `PI-${season}-${prefix}910`,
      date: startDate,
      homeTeamId: t9,
      awayTeamId: t10,
      round: 'playIn',
      gameNumber: null,
      isPlayIn: true,
      rotationOverrides: opts.rotationOverrides,
      playThroughDecisions: opts.playThroughDecisions,
      excludeIds: [...injuredSoFar],
    });
    injuries.push(...game910.injuries);
    games.push(game78.game, game910.game);
    // 階段 7：本日受傷者記入本地名單，決定戰不再上場（聯盟物件不動）。
    for (const gi of [...game78.injuries, ...game910.injuries]) injuredSoFar.add(gi.playerId);

    const winner78 = gameWinner(game78.game);
    const loser78 = winner78 === t7 ? t8 : t7;
    const winner910 = gameWinner(game910.game);
    const loser910 = winner910 === t9 ? t10 : t9;
    eliminated.push(loser910);

    const decider = playPostseasonGame(league, rng, {
      gameId: `PI-${season}-${prefix}8`,
      date: deciderDate,
      homeTeamId: loser78,
      awayTeamId: winner910,
      round: 'playIn',
      gameNumber: null,
      isPlayIn: true,
      rotationOverrides: opts.rotationOverrides,
      playThroughDecisions: opts.playThroughDecisions,
      excludeIds: [...injuredSoFar],
    });
    injuries.push(...decider.injuries);
    games.push(decider.game);

    const winnerDecider = gameWinner(decider.game);
    const loserDecider = winnerDecider === loser78 ? winner910 : loser78;
    eliminated.push(loserDecider);

    seeds[conf] = { 7: winner78, 8: winnerDecider };
  }

  return { games, seeds, eliminated, injuries };
}

// ------------------------------------------------------------------ 系列賽

/**
 * 七戰四勝系列賽：主場順序 2-2-1-1-1（BALANCE.playoffs.series.homePattern），
 * homeTeamId 為高種子（主場優勢方），打到一方 4 勝即停（不多打）。
 * Game.playoffGame 為系列賽內場次 1–7，playoffRound 為輪次。
 */
export function simulateSeries(
  league: League,
  homeTeamId: string,
  awayTeamId: string,
  round: PlayoffRound,
  rng: Rng,
  opts: PlayoffSeriesOptions = {},
): PlayoffSeries {
  if (!PLAYOFF_ROUNDS.includes(round)) {
    throw new Error(`系列賽失敗：未知的輪次 ${round}`);
  }
  if (homeTeamId === awayTeamId) {
    throw new Error(`系列賽失敗：對戰雙方不能是同一隊 ${homeTeamId}`);
  }
  findTeam(league, homeTeamId);
  findTeam(league, awayTeamId);

  const cfg = BALANCE.playoffs.series;
  const startDate = opts.startDate ?? defaultStartDate(league);
  const season = league.currentSeason;
  const games: Game[] = [];
  const injuries: GameInjury[] = [];
  // 階段 7：系列賽內已受傷名單（本地，不動聯盟；同附加賽邏輯）。
  const injuredSoFar = new Set<string>();
  let homeWins = 0;
  let awayWins = 0;
  let n = 0;
  while (homeWins < cfg.gamesToWin && awayWins < cfg.gamesToWin && n < cfg.maxGames) {
    n += 1;
    const higherSeedHome = cfg.homePattern[n - 1];
    const gameHome = higherSeedHome ? homeTeamId : awayTeamId;
    const gameAway = higherSeedHome ? awayTeamId : homeTeamId;
    const gameDate = addDays(startDate, (n - 1) * cfg.gameGapDays);
    const played = playPostseasonGame(league, rng, {
      gameId: `PO-${season}-${round}-${homeTeamId}-vs-${awayTeamId}-G${n}`,
      date: gameDate,
      homeTeamId: gameHome,
      awayTeamId: gameAway,
      round,
      gameNumber: n,
      isPlayIn: false,
      rotationOverrides: opts.rotationOverrides,
      playThroughDecisions: opts.playThroughDecisions,
      excludeIds: [...injuredSoFar],
      homeSeriesWins: homeWins,
      awaySeriesWins: awayWins,
    });
    const game = played.game;
    injuries.push(...played.injuries);
    games.push(game);
    // 階段 7：本場受傷者記入本地名單，之後幾場不再上場（聯盟物件不動）。
    for (const gi of played.injuries) injuredSoFar.add(gi.playerId);
    if (gameWinner(game) === homeTeamId) homeWins += 1;
    else awayWins += 1;
  }
  const winnerTeamId = homeWins === cfg.gamesToWin ? homeTeamId : awayTeamId;
  return {
    id: `PO-${season}-${round}-${homeTeamId}-vs-${awayTeamId}`,
    season,
    round,
    homeTeamId,
    awayTeamId,
    homeWins,
    awayWins,
    games,
    winnerTeamId,
    status: 'complete',
    injuries,
  };
}

// ------------------------------------------------------------------ FMVP

/**
 * FMVP 評分（總冠軍賽場均，見 BALANCE.playoffs.fmvp）：
 *   score = ppg×wPpg + rpg×wRpg + apg×wApg + (spg+bpg)×wStocks
 *         + tsPct×wTsPct + plusMinusPerGame×wPlusMinus
 *   tsPct（真實命中率）= pts / (2×(fga + 0.44×fta))
 * 候選人須為冠軍隊球員、且出賽 ≥ 總冠軍賽場次 × minGamesFraction；
 * 同分時依序比 ppg、總得分、playerId（決定性）。
 */
export function fmvpScore(line: PlayerSeasonLine): number {
  const w = BALANCE.playoffs.fmvp;
  const tsDen = 2 * (line.fgAtt + 0.44 * line.ftAtt);
  const tsPct = tsDen === 0 ? 0 : line.points / tsDen;
  const plusMinusPerGame = line.gp === 0 ? 0 : line.plusMinus / line.gp;
  return (
    line.ppg * w.wPpg +
    line.rpg * w.wRpg +
    line.apg * w.wApg +
    (line.spg + line.bpg) * w.wStocks +
    tsPct * w.wTsPct +
    plusMinusPerGame * w.wPlusMinus
  );
}

export function selectFinalsMvp(
  finals: PlayoffSeries,
  players: Player[],
): { playerId: string; score: number } {
  if (finals.round !== 'finals') {
    throw new Error(`FMVP 只能從總冠軍賽選，傳入的是 ${finals.round}`);
  }
  if (finals.games.length === 0) throw new Error('FMVP 失敗：總冠軍賽沒有比賽');
  const lines = aggregateSeasonStats(finals.games, players);
  const minGp = Math.ceil(finals.games.length * BALANCE.playoffs.fmvp.minGamesFraction);
  const candidates = lines.filter((l) => {
    const player = players.find((p) => p.id === l.playerId);
    return player?.teamId === finals.winnerTeamId && l.gp >= minGp;
  });
  if (candidates.length === 0) {
    throw new Error(`FMVP 失敗：冠軍隊 ${finals.winnerTeamId} 沒有符合出賽門檻（≥ ${minGp} 場）的球員`);
  }
  const scored = candidates.map((l) => ({ line: l, score: fmvpScore(l) }));
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.line.ppg - a.line.ppg ||
      b.line.points - a.line.points ||
      (a.line.playerId < b.line.playerId ? -1 : 1),
  );
  return { playerId: scored[0].line.playerId, score: scored[0].score };
}

// ------------------------------------------------------------------ 季後賽數據

/**
 * 季後賽球員數據：複用 seasonStats.ts 的 aggregateSeasonStats，
 * 只餵 isPlayoff 且已打完的比賽（擇一說明：不另寫加總邏輯，
 * 例行賽與季後賽用同一份加總，口徑一致；gp 只計季後賽場次，
 * 與例行賽數據天然分開）。box score 皆保留在 Game 內，可隨時查詢。
 */
export function aggregatePlayoffStats(games: Game[], players: Player[]): PlayerSeasonLine[] {
  const playoffGames = games.filter((g) => g.isPlayoff && g.status === 'final');
  return aggregateSeasonStats(playoffGames, players);
}

// ------------------------------------------------------------------ 完整季後賽（逐輪）

/**
 * 進行中的季後賽對戰表（階段 3 逐輪執行用，見 createBracket／runBracketRound）。
 * 與 PlayoffBracket 的差別：冠軍／亞軍／FMVP 在總冠軍賽打完前為 null，
 * 另帶 currentRound（下一輪）與 nextStartDate（下一輪開打日），以及
 * 例行賽勝率表（總冠軍賽主場判定用）。
 * 本狀態為純資料，可 JSON 序列化；seasonFlow 的逐輪執行以它為準，
 * 每打完一輪就寫回一輪的比賽，輪間可暫停讓玩家調輪替。
 */
export interface PlayoffBracketState {
  season: number;
  seeds: { east: Record<number, string>; west: Record<number, string> };
  east: PlayoffSeries[];
  west: PlayoffSeries[];
  finals: PlayoffSeries | null;
  championTeamId: string | null;
  runnerUpTeamId: string | null;
  fmvpPlayerId: string | null;
  /** 下一輪（尚未打的輪次）；總冠軍賽打完後仍為 'finals'，以 complete 判斷是否打完 */
  currentRound: PlayoffRound;
  /** 下一輪開打日（總冠軍賽打完後為總冠軍賽最晚結束日） */
  nextStartDate: string;
  /** 例行賽勝率（總冠軍賽主場判定用；勝率相同比種子，再相同比 teamId） */
  winPctByTeam: Record<string, number>;
  complete: boolean;
}

/** 該區第 seed 種子的球隊 */
function seedOf(seeds: Record<number, string>, teamId: string): number {
  for (const [seed, tid] of Object.entries(seeds)) if (tid === teamId) return Number(seed);
  throw new Error(`季後賽失敗：${teamId} 不在種子表內`);
}

/** 打一輪：pairings 為 [高種子隊, 低種子隊]（總冠軍賽為 [主場優勢隊, 另一隊]）；回傳系列賽與本輪最晚結束日 */
function playRound(
  league: League,
  pairings: Array<[string, string]>,
  round: PlayoffRound,
  roundStart: string,
  rng: Rng,
  opts: PlayoffsOptions,
): { series: PlayoffSeries[]; lastDate: string } {
  const series: PlayoffSeries[] = [];
  let lastDate = roundStart;
  for (const [high, low] of pairings) {
    const s = simulateSeries(league, high, low, round, rng, {
      startDate: roundStart,
      rotationOverrides: opts.rotationOverrides,
      playThroughDecisions: opts.playThroughDecisions,
    });
    series.push(s);
    const sLast = addDays(roundStart, (s.games.length - 1) * BALANCE.playoffs.series.gameGapDays);
    if (sLast > lastDate) lastDate = sLast;
  }
  return { series, lastDate };
}

/** 首輪對戰（每區）：1–8、4–5、3–6、2–7 */
function firstRoundPairings(confSeeds: Record<number, string>): Array<[string, string]> {
  return [
    [confSeeds[1], confSeeds[8]],
    [confSeeds[4], confSeeds[5]],
    [confSeeds[3], confSeeds[6]],
    [confSeeds[2], confSeeds[7]],
  ];
}

/** 準決賽對戰：(1–8 勝者)打(4–5 勝者)、(2–7 勝者)打(3–6 勝者)；高種子為兩系列賽勝者中種子較佳者 */
function semiPairings(confSeeds: Record<number, string>, r1: PlayoffSeries[]): Array<[string, string]> {
  const w18 = r1[0].winnerTeamId;
  const w45 = r1[1].winnerTeamId;
  const w36 = r1[2].winnerTeamId;
  const w27 = r1[3].winnerTeamId;
  const order = (a: string, b: string): [string, string] =>
    seedOf(confSeeds, a) <= seedOf(confSeeds, b) ? [a, b] : [b, a];
  return [order(w18, w45), order(w27, w36)];
}

/** 分區決賽對戰：兩準決賽勝者對打，種子較佳者為高種子 */
function finalPairings(confSeeds: Record<number, string>, r2: PlayoffSeries[]): Array<[string, string]> {
  const a = r2[0].winnerTeamId;
  const b = r2[1].winnerTeamId;
  return [seedOf(confSeeds, a) <= seedOf(confSeeds, b) ? [a, b] : [b, a]];
}

/**
 * 建立季後賽對戰表狀態（只排種子、不打比賽）：
 * 第 7／8 種子：playInResult 有傳就用附加賽結果，否則取例行賽第 7／8 名。
 * rng 目前未使用（種子由例行賽排名決定，不靠亂數），保留參數是為與
 * simulatePlayoffs／runBracketRound 的簽名對稱，日後種子需抽籤時可直接用。
 */
export function createBracket(
  league: League,
  playInResult?: PlayInResult,
  _rng?: Rng,
): PlayoffBracketState {
  const { east, west } = conferenceRanks(league, 8);
  const season = league.currentSeason;
  const seeds: PlayoffBracketState['seeds'] = { east: {}, west: {} };
  for (const conf of ['east', 'west'] as const) {
    const rows = conf === 'east' ? east : west;
    for (let i = 0; i < 6; i++) seeds[conf][i + 1] = rows[i].teamId;
    if (playInResult) {
      seeds[conf][7] = playInResult.seeds[conf][7];
      seeds[conf][8] = playInResult.seeds[conf][8];
    } else {
      seeds[conf][7] = rows[6].teamId;
      seeds[conf][8] = rows[7].teamId;
    }
  }
  const winPctByTeam: Record<string, number> = {};
  for (const r of [...east, ...west]) winPctByTeam[r.teamId] = r.winPct;
  return {
    season,
    seeds,
    east: [],
    west: [],
    finals: null,
    championTeamId: null,
    runnerUpTeamId: null,
    fmvpPlayerId: null,
    currentRound: 'firstRound',
    nextStartDate: defaultStartDate(league),
    winPctByTeam,
    complete: false,
  };
}

/**
 * 打一輪季後賽（就地更新 bracket 狀態，回傳本輪打完的系列賽）。
 * - round 必須等於 bracket.currentRound（依序打，不可跳輪；打完一輪後
 *   currentRound 前進一輪，總冠軍賽打完後 complete=true）。
 * - 對戰組合由 bracket 已打完的系列賽勝者推導（首輪由種子表推導），
 *   總冠軍賽主場為例行賽勝率較佳者（勝率相同比種子，再相同比 teamId）。
 * - 每輪共用輪次開打日（bracket.nextStartDate）；打完後 nextStartDate
 *   推到本輪最晚結束日＋roundGapDays，下一輪由此開打。
 * - 輪間可暫停：呼叫端在每輪之間停下讓玩家調輪替，再把改好的輪替以
 *   opts.rotationOverrides 傳入下一輪（見 seasonFlow.ts runPostseasonStage）。
 */
export function runBracketRound(
  league: League,
  bracket: PlayoffBracketState,
  round: PlayoffRound,
  rng: Rng,
  opts: PlayoffsOptions = {},
): PlayoffSeries[] {
  if (!PLAYOFF_ROUNDS.includes(round)) {
    throw new Error(`季後賽失敗：未知的輪次 ${round}`);
  }
  if (bracket.complete) {
    throw new Error('季後賽失敗：對戰表已打完（總冠軍已出爐），不可再打下一輪');
  }
  if (round !== bracket.currentRound) {
    throw new Error(`季後賽失敗：下一輪應為 ${bracket.currentRound}，傳入的是 ${round}（不可跳輪）`);
  }
  const roundGap = BALANCE.playoffs.series.roundGapDays;
  const startDate = bracket.nextStartDate;
  const played: PlayoffSeries[] = [];

  if (round === 'finals') {
    const eastChamp = bracket.east.filter((s) => s.round === 'conferenceFinals')[0]?.winnerTeamId;
    const westChamp = bracket.west.filter((s) => s.round === 'conferenceFinals')[0]?.winnerTeamId;
    if (!eastChamp || !westChamp) {
      throw new Error('季後賽失敗：分區決賽尚未打完，無法打總冠軍賽');
    }
    const winPctOf = (teamId: string): number => bracket.winPctByTeam[teamId] ?? 0;
    const seedNumOf = (teamId: string): number => {
      if (Object.values(bracket.seeds.east).includes(teamId)) return seedOf(bracket.seeds.east, teamId);
      return seedOf(bracket.seeds.west, teamId);
    };
    const eastHome =
      winPctOf(eastChamp) > winPctOf(westChamp) ||
      (winPctOf(eastChamp) === winPctOf(westChamp) && seedNumOf(eastChamp) <= seedNumOf(westChamp));
    const { series, lastDate } = playRound(
      league,
      [[eastHome ? eastChamp : westChamp, eastHome ? westChamp : eastChamp]],
      'finals',
      startDate,
      rng,
      opts,
    );
    const finals = series[0];
    bracket.finals = finals;
    bracket.nextStartDate = lastDate;
    bracket.championTeamId = finals.winnerTeamId;
    bracket.runnerUpTeamId =
      finals.winnerTeamId === finals.homeTeamId ? finals.awayTeamId : finals.homeTeamId;
    bracket.fmvpPlayerId = selectFinalsMvp(finals, league.players).playerId;
    bracket.complete = true;
    return series;
  }

  // 首輪／準決賽／分區決賽：東區打完再打西區（與舊版 simulatePlayoffs 的亂數消耗順序一致）
  const roundOf = (confSeries: PlayoffSeries[], r: PlayoffRound): PlayoffSeries[] =>
    confSeries.filter((s) => s.round === r);
  let roundLastDate = startDate;
  for (const conf of ['east', 'west'] as const) {
    const confSeeds = bracket.seeds[conf];
    const confSeries = bracket[conf];
    let pairings: Array<[string, string]>;
    if (round === 'firstRound') pairings = firstRoundPairings(confSeeds);
    else if (round === 'conferenceSemis') pairings = semiPairings(confSeeds, roundOf(confSeries, 'firstRound'));
    else pairings = finalPairings(confSeeds, roundOf(confSeries, 'conferenceSemis'));
    const { series, lastDate } = playRound(league, pairings, round, startDate, rng, opts);
    confSeries.push(...series);
    played.push(...series);
    if (lastDate > roundLastDate) roundLastDate = lastDate;
  }
  // 下一輪在兩區最晚結束日＋roundGapDays 開打（與舊版 simulatePlayoffs 的 cursor 推進一致）
  bracket.nextStartDate = addDays(roundLastDate, roundGap);
  bracket.currentRound = PLAYOFF_ROUNDS[PLAYOFF_ROUNDS.indexOf(round) + 1];
  return played;
}

/**
 * 完整季後賽：16 隊、四輪（createBracket＋依序 runBracketRound，與逐輪執行
 * 同一條路徑、同一亂數消耗順序；對外簽名與舊版相同）。
 * 第 7／8 種子：opts.playInResult 有傳就用附加賽結果，否則取例行賽第 7／8 名。
 */
export function simulatePlayoffs(league: League, rng: Rng, opts: PlayoffsOptions = {}): PlayoffBracket {
  const bracket = createBracket(league, opts.playInResult, rng);
  // 呼叫端可指定季後賽開打日（預設為 currentDate 隔天，見 createBracket）；
  // 逐輪執行時開打日由 bracket.nextStartDate 帶著走，runBracketRound 不再讀 opts.startDate。
  if (opts.startDate) bracket.nextStartDate = opts.startDate;
  for (const round of PLAYOFF_ROUNDS) {
    runBracketRound(league, bracket, round, rng, opts);
  }
  if (!bracket.finals || !bracket.championTeamId || !bracket.runnerUpTeamId || !bracket.fmvpPlayerId) {
    throw new Error('季後賽失敗：總冠軍賽打完後冠軍／亞軍／FMVP 不完整（不應發生）');
  }
  return {
    season: bracket.season,
    east: bracket.east,
    west: bracket.west,
    finals: bracket.finals,
    championTeamId: bracket.championTeamId,
    runnerUpTeamId: bracket.runnerUpTeamId,
    fmvpPlayerId: bracket.fmvpPlayerId,
    seeds: bracket.seeds,
  };
}

/**
 * 對戰表全部比賽攤平（東區＋西區＋總冠軍賽，依輪次順序）：
 * PlayoffBracket 頂層沒有 games 陣列，呼叫端（seasonFlow 的 PlayoffRunner
 * adapter、runSeason）寫回 league.games 時用此函式攤平。
 */
export function flattenBracketGames(bracket: PlayoffBracket | PlayoffBracketState): Game[] {
  const games: Game[] = [];
  for (const s of bracket.east) games.push(...s.games);
  for (const s of bracket.west) games.push(...s.games);
  if (bracket.finals) games.push(...bracket.finals.games);
  return games;
}

// ------------------------------------------------------------------ 對戰表摘要

/**
 * 對戰表摘要：每輪對戰、系列賽比數、每場比分（由 PlayoffSeries.games 得出），
 * 另附易讀文字行（lines）。bracket 為 simulatePlayoffs 的回傳值。
 */
export function bracketSummary(bracket: PlayoffBracket, league?: League): BracketSummary {
  const series: BracketSeriesSummary[] = [];
  const lines: string[] = [];
  const pushSeries = (s: PlayoffSeries, conference: Conference | 'Finals'): void => {
    series.push({
      round: s.round,
      conference,
      homeTeamId: s.homeTeamId,
      awayTeamId: s.awayTeamId,
      homeWins: s.homeWins,
      awayWins: s.awayWins,
      winnerTeamId: s.winnerTeamId,
      games: s.games.map((g) => ({
        gameNumber: g.playoffGame ?? 0,
        homeTeamId: g.homeTeamId,
        awayTeamId: g.awayTeamId,
        homeScore: g.homeScore ?? 0,
        awayScore: g.awayScore ?? 0,
      })),
    });
    const prefix = conference === 'Finals' ? '總冠軍賽' : `${CONF_ZH[conference]}${ROUND_ZH[s.round]}`;
    lines.push(
      `${prefix}：${league ? teamNameZh(league, s.homeTeamId) : s.homeTeamId} ${s.homeWins}-${s.awayWins} ${league ? teamNameZh(league, s.awayTeamId) : s.awayTeamId}（勝者 ${league ? teamNameZh(league, s.winnerTeamId) : s.winnerTeamId}）`,
    );
  };
  for (const s of bracket.east) pushSeries(s, 'East');
  for (const s of bracket.west) pushSeries(s, 'West');
  if (bracket.finals) pushSeries(bracket.finals, 'Finals');
  lines.push(`總冠軍：${league ? teamNameZh(league, bracket.championTeamId) : bracket.championTeamId}（亞軍 ${league ? teamNameZh(league, bracket.runnerUpTeamId) : bracket.runnerUpTeamId}）`);
  lines.push(`總決賽 MVP：${league ? playerNameZh(league, bracket.fmvpPlayerId) : '已選出'}`);
  return {
    season: bracket.season,
    championTeamId: bracket.championTeamId,
    runnerUpTeamId: bracket.runnerUpTeamId,
    fmvpPlayerId: bracket.fmvpPlayerId,
    series,
    lines,
  };
}
