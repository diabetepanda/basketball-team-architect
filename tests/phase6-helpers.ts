/**
 * 階段 6 第二波測試共用 helper（非測試檔本身，node --test 只跑 *.test.ts）。
 * 建 30 隊聯盟：戰績由差到好（預設勝場 15–44 各不相同），附最近一季
 * SeasonHistory（後 14 隊未進季後賽、前 16 隊季後賽成績齊全），
 * 以及未來 7 年選秀權（createInitialDraftPicks）。
 */
import { createInitialDraftPicks } from '../src/lib/trade.ts';
import { mkContract, mkPlayer, mkTeam, mkLeague } from './phase4-helpers.ts';
import type { League, PlayoffResult, SeasonHistory, Team } from '../src/types.ts';

export const TEAM_IDS_30: string[] = Array.from({ length: 30 }, (_, i) => `T${String(i + 1).padStart(2, '0')}`);

/** 依勝場由差到好排定的季後賽成績（後 14 隊 missedPlayoffs；前 16 隊分級）。 */
export function playoffResultForRank(rankFromWorst: number): PlayoffResult {
  if (rankFromWorst < 14) return 'missedPlayoffs';
  const idx = rankFromWorst - 14; // 0–15（由差到好）
  if (idx === 15) return 'champion';
  if (idx === 14) return 'runnerUp';
  if (idx >= 12) return 'conferenceFinals';
  if (idx >= 8) return 'semifinals';
  return 'firstRound';
}

export interface ThirtyTeamLeague {
  league: League;
  teams: Team[];
}

/**
 * 建 30 隊聯盟。
 * - wins：長度 30 的勝場陣列（依 TEAM_IDS_30 順序）；預設 15–44 各不相同。
 * - 每隊 5 名球員（Overall 70–78，位置平均分配），供 AI 選人需求計算與
 *   夏季聯賽陣容用。
 * - seasonYear：當前賽季開季年（預設 2026，即 2026-27 賽季剛結束、待選 2027 屆）。
 */
export function buildThirtyTeamLeague(opts: {
  wins?: number[];
  seasonYear?: number;
  currentDate?: string;
  phase?: League['season']['phase'];
} = {}): ThirtyTeamLeague {
  const seasonYear = opts.seasonYear ?? 2026;
  const wins = opts.wins ?? TEAM_IDS_30.map((_, i) => 15 + i);
  const positions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const teams: Team[] = [];
  const players = [];
  for (let i = 0; i < 30; i++) {
    const teamId = TEAM_IDS_30[i]!;
    const teamPlayers = positions.map((pos, j) =>
      mkPlayer(`${teamId}-P${j + 1}`, teamId, { overall: 70 + ((i + j) % 9), position: pos, age: 24 + ((i + j) % 8) }),
    );
    players.push(...teamPlayers);
    teams.push(mkTeam(teamId, teamPlayers, { wins: wins[i]!, losses: 82 - wins[i]! }));
  }
  const league = mkLeague(teams, players, {
    seasonYear,
    currentDate: opts.currentDate ?? '2027-06-15',
    phase: opts.phase ?? 'offseason',
    userTeamId: 'T01',
  });
  // 每名球員一紙 2 年 500 萬合約（交易 AI 與薪資檢查需要合約資料）。
  for (const p of players) {
    mkContract(league, p, p.teamId!, [5_000_000, 5_000_000]);
  }
  // 最近一季 SeasonHistory（戰績依 wins，季後賽成績依勝場排名）。
  const order = [...TEAM_IDS_30].sort((a, b) => wins[TEAM_IDS_30.indexOf(a)]! - wins[TEAM_IDS_30.indexOf(b)]!);
  const rankByTeam = new Map(order.map((id, i) => [id, i]));
  const history: SeasonHistory = {
    season: seasonYear,
    championTeamId: order[29]!,
    runnerUpTeamId: order[28]!,
    fmvpPlayerId: null,
    awards: [],
    leaders: { scoring: null, rebounding: null, assists: null },
    teamRecords: TEAM_IDS_30.map((id) => ({
      teamId: id,
      wins: wins[TEAM_IDS_30.indexOf(id)]!,
      losses: 82 - wins[TEAM_IDS_30.indexOf(id)]!,
      playoffResult: playoffResultForRank(rankByTeam.get(id)!),
    })),
    playerSeasons: [],
  };
  league.seasonHistory = [history];
  league.picks = createInitialDraftPicks(teams, seasonYear + 1);
  return { league, teams };
}
