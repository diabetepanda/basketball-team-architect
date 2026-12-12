/**
 * 歷史紀錄（階段 3）
 * ============================================================
 * - recordSeason(league, bracket, ballots, lines, playoffLines)：把一季的結果收成
 *   一筆 SeasonHistory（純資料，無函式，可直接 JSON 存檔）：
 *   冠軍／亞軍／FMVP（取自 bracket）、13 張票選單（取自 selectAwards 的輸出）、
 *   數據王（得分／籃板／助攻，取自例行賽 lines）、每隊戰績＋季後賽結果、
 *   每位球員的例行賽＋季後賽數據與入選獎項。
 * - appendSeasonHistory(league, seasonHistory)：把 SeasonHistory 寫入
 *   league.seasonHistory（累積多季；不存在時新建陣列），並同步在 league.history
 *   補上 HistoryRecord 事件（冠軍一筆、各個人獎得主各一筆、各陣容隊各一筆），
 *   事件日期取 league.season.currentDate（獎項公布時的賽季游標）。
 * - getPlayerCareer(league, playerId)：球員生涯查詢，回傳每季的例行賽＋季後賽
 *   數據與獎項入選（依賽季由舊到新排）。
 *
 * 與賽季流程／季後賽模組的接線點（recordSeason 的輸入格式）：
 * - league：整條聯盟（讀 currentSeason、season.standings、season.currentDate）。
 * - bracket：PlayoffBracketResult | null（見 types.ts）。季後賽模組完成後照此形狀
 *   提供：{ championTeamId, runnerUpTeamId, fmvpPlayerId, results: { [teamId]: PlayoffResult } }。
 *   季後賽尚未打（或本階段只跑例行賽）時傳 null：冠軍／亞軍／FMVP 為 null，
 *   每隊 playoffResult 皆為 'notPlayed'。results 未列出的隊伍視為 'missedPlayoffs'。
 * - ballots：AwardBallot[]，selectAwards 的輸出原樣傳入（不需先轉 Award[]）。
 * - lines：例行賽 PlayerSeasonLine[]（aggregateSeasonStats 對例行賽的輸出）。
 * - playoffLines：季後賽 PlayerSeasonLine[]（aggregateSeasonStats 對季後賽的輸出；
 *   無季後賽時傳 []，球員的 playoff 為 null）。
 * - 呼叫端另需自行處理：season.awards = ballotsToAwards(ballots, season)
 *   與 season.championTeamId = bracket.championTeamId（本模組不改 Season 本身，
 *   只寫 history 與 seasonHistory）。
 */
import type {
  AwardBallot,
  AwardType,
  HistoryRecord,
  League,
  PlayoffBracketResult,
  PlayoffResult,
  PlayerCareerSeason,
  SeasonHistory,
} from '../types.ts';

/** 季後賽結果中文對照（階段 9B 修正回合：回顧／介面不得露出英文代碼）。 */
export const PLAYOFF_RESULT_ZH: Record<PlayoffResult, string> = {
  champion: '總冠軍',
  runnerUp: '亞軍',
  conferenceFinals: '分區決賽',
  semifinals: '分區準決賽',
  firstRound: '季後賽首輪',
  playIn: '附加賽',
  missedPlayoffs: '未進季後賽',
  notPlayed: '未進行',
};

export function playoffResultZh(result: string | null | undefined): string {
  if (!result) return '未進行';
  return PLAYOFF_RESULT_ZH[result as PlayoffResult] ?? result;
}
import type { PlayerSeasonLine } from './seasonStats.ts';
import { BALANCE } from '../config.ts';
import { seasonIdForYear } from './schedule.ts';
import { awardLabelZh, playerNameZh, teamNameZh } from './displayText.ts';

/** 個人獎（得主唯一）；陣容獎（入選者全體皆算入選） */
const TEAM_BALLOT_TYPES: AwardType[] = [
  'AllNBA1', 'AllNBA2', 'AllNBA3', 'AllDefense1', 'AllDefense2', 'AllRookie1', 'AllRookie2',
];
const INDIVIDUAL_BALLOT_TYPES: AwardType[] = [
  'MVP', 'ROY', 'DPOY', 'SixthMan', 'MIP',
];

/** 由票選單算出每位球員該季入選的獎項（個人獎只算得主，陣容獎算全體入選者；教練獎不列入球員） */
export function awardsByPlayer(ballots: AwardBallot[]): Map<string, AwardType[]> {
  const map = new Map<string, AwardType[]>();
  const add = (playerId: string | null | undefined, type: AwardType): void => {
    if (!playerId) return;
    const list = map.get(playerId) ?? [];
    if (!list.includes(type)) list.push(type);
    map.set(playerId, list);
  };
  for (const b of ballots) {
    if (TEAM_BALLOT_TYPES.includes(b.type)) {
      for (const c of b.candidates) add(c.playerId, b.type);
    } else if (INDIVIDUAL_BALLOT_TYPES.includes(b.type)) {
      add(b.winnerPlayerId, b.type);
    }
    // CoachOfYear：得主是教練，不列入任何球員
  }
  return map;
}

/** 數據王：場均最高者（須出賽 ≥ BALANCE.awards.leadersMinGames，避免小樣本霸榜） */
function leaderOf(lines: PlayerSeasonLine[], key: 'ppg' | 'rpg' | 'apg'): string | null {
  const pool = lines.filter((l) => l.gp >= BALANCE.awards.leadersMinGames);
  if (pool.length === 0) return null;
  const best = [...pool].sort(
    (a, b) => b[key] - a[key] || b.gp - a.gp || (a.playerId < b.playerId ? -1 : 1),
  )[0];
  return best.playerId;
}

export function recordSeason(
  league: League,
  bracket: PlayoffBracketResult | null,
  ballots: AwardBallot[],
  lines: PlayerSeasonLine[],
  playoffLines: PlayerSeasonLine[],
): SeasonHistory {
  const season = league.currentSeason;
  const awardsMap = awardsByPlayer(ballots);
  const playoffById = new Map(playoffLines.map((l) => [l.playerId, l]));

  const teamRecords = league.teams.map((t) => {
    const row = league.season.standings[t.id];
    return {
      teamId: t.id,
      wins: row?.wins ?? 0,
      losses: row?.losses ?? 0,
      playoffResult: bracket === null ? 'notPlayed' : (bracket.results[t.id] ?? 'missedPlayoffs'),
    };
  });

  const playerSeasons = lines.map((l) => ({
    playerId: l.playerId,
    teamId: l.teamId,
    regular: l,
    playoff: playoffById.get(l.playerId) ?? null,
    awards: awardsMap.get(l.playerId) ?? [],
  }));

  return {
    season,
    championTeamId: bracket?.championTeamId ?? null,
    runnerUpTeamId: bracket?.runnerUpTeamId ?? null,
    fmvpPlayerId: bracket?.fmvpPlayerId ?? null,
    awards: ballots,
    leaders: {
      scoring: leaderOf(lines, 'ppg'),
      rebounding: leaderOf(lines, 'rpg'),
      assists: leaderOf(lines, 'apg'),
    },
    teamRecords,
    playerSeasons,
  };
}

export function appendSeasonHistory(league: League, seasonHistory: SeasonHistory): void {
  if (!league.seasonHistory) league.seasonHistory = [];
  league.seasonHistory.push(seasonHistory);
  league.seasonHistory.sort((a, b) => a.season - b.season);

  const date = league.season.currentDate;
  const season = seasonHistory.season;
  const records: HistoryRecord[] = [];
  const mkId = (suffix: string): string => `hist-${season}-${suffix}`;

  if (seasonHistory.championTeamId) {
    records.push({
      id: mkId('championship'),
      season,
      date,
      kind: 'championship',
      title: `${teamNameZh(league, seasonHistory.championTeamId)}奪得 ${seasonIdForYear(season)} 賽季總冠軍`,
      detail: seasonHistory.runnerUpTeamId
        ? `總決賽擊敗${teamNameZh(league, seasonHistory.runnerUpTeamId)}`
        : '',
      teamId: seasonHistory.championTeamId,
      playerId: seasonHistory.fmvpPlayerId,
    });
  }
  for (const b of seasonHistory.awards) {
    if (TEAM_BALLOT_TYPES.includes(b.type)) {
      const members = b.candidates.map((c) => c.playerId).filter((id): id is string => id !== null);
      if (members.length === 0) continue;
      records.push({
        id: mkId(b.type),
        season,
        date,
        kind: 'award',
        title: `${season} ${awardLabelZh(b.type)}：${members.map((id) => playerNameZh(league, id)).join('、')}`,
        detail: `入選${awardLabelZh(b.type)}`,
        teamId: null,
        playerId: members[0],
      });
    } else if (b.type === 'CoachOfYear') {
      records.push({
        id: mkId('CoachOfYear'),
        season,
        date,
        kind: 'award',
        title: `${season} 年度最佳教練：${b.winnerCoachName ?? '未知教練'}（${teamNameZh(league, b.winnerTeamId)}）`,
        detail: b.winnerCoachName ? `教練 ${b.winnerCoachName}` : '',
        teamId: b.winnerTeamId ?? null,
        playerId: null,
      });
    } else if (b.winnerPlayerId) {
      records.push({
        id: mkId(b.type),
        season,
        date,
        kind: 'award',
        title: `${season} ${awardLabelZh(b.type)}：${playerNameZh(league, b.winnerPlayerId)}`,
        detail: `獲得${awardLabelZh(b.type)}`,
        teamId: b.winnerTeamId ?? null,
        playerId: b.winnerPlayerId,
      });
    }
  }
  league.history.push(...records);
}

export function getPlayerCareer(league: League, playerId: string): PlayerCareerSeason[] {
  const out: PlayerCareerSeason[] = [];
  for (const s of league.seasonHistory ?? []) {
    const row = s.playerSeasons.find((p) => p.playerId === playerId);
    if (!row) continue;
    out.push({
      season: s.season,
      teamId: row.teamId,
      regular: row.regular,
      playoff: row.playoff,
      awards: [...row.awards],
    });
  }
  out.sort((a, b) => a.season - b.season);
  return out;
}
