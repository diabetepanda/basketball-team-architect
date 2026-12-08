/**
 * 球員賽季數據與排行榜（階段 2）
 * ============================================================
 * - aggregateSeasonStats：只彙總 status 為 'final' 的比賽的 boxScore。
 *   teamId 取球員在 players 陣列中的目前 teamId（交易是階段 5，
 *   不處理轉隊）；boxScore 裡有、players 陣列裡沒有的球員直接跳過。
 *   只回傳有出賽者；要含 0 出賽者的完整名單用 allSeasonLines（球員詳細頁／數據頁用）。
 * - 場均值＝總計／gp；命中率為 0–1；gp 為 0 或分母為 0 時，場均與
 *   命中率皆為 0（不產生 NaN）。
 * - 命中率排行榜有出手門檻（避免 1 投 1 中的小樣本霸榜），數值見 BALANCE.leaderThresholds：
 *   整季門檻為投籃 100 次／三分 200 次／罰球 50 次，皆另要求 gp ≥ 20；
 *   門檻依已賽場數等比縮放（minAtt = round(整季門檻 × 已賽場數／82)），
 *   例：打完 41 場時三分門檻 100 次。sortLeaders 的 gamesPlayed 參數傳已賽場數，
 *   預設 82（整季）。
 * - 排行榜新增三分出手數（'threeAtt'，總數排序；場均可由 threeAtt／gp 現算，
 *   不另開一榜，見 sortLeaders 註解）。
 */
import { BALANCE } from '../config.ts';
import type { Game, Player, PlayerBoxScore } from '../types.ts';

export interface PlayerSeasonLine {
  playerId: string;
  teamId: string;
  gp: number;
  minutes: number;
  points: number;
  rebounds: number;
  assists: number;
  steals: number;
  blocks: number;
  turnovers: number;
  fouls: number;
  fgMade: number;
  fgAtt: number;
  threeMade: number;
  threeAtt: number;
  ftMade: number;
  ftAtt: number;
  offReb: number;
  defReb: number;
  plusMinus: number;
  ppg: number;
  rpg: number;
  apg: number;
  spg: number;
  bpg: number;
  fgPct: number;
  threePct: number;
  ftPct: number;
}

type LeaderKey = 'ppg' | 'rpg' | 'apg' | 'spg' | 'bpg' | 'fgPct' | 'threePct' | 'ftPct' | 'threeAtt';

/** 命中率排行榜的門檻（設定檔 BALANCE.leaderThresholds）：minAtt 為整季門檻，依已賽場數等比縮放。 */
type PctKey = 'fgPct' | 'threePct' | 'ftPct';
const PCT_THRESHOLDS: Record<PctKey, { minGp: number; minAttFullSeason: number; attKey: 'fgAtt' | 'threeAtt' | 'ftAtt' }> =
  BALANCE.leaderThresholds;

const BOX_NUM_KEYS: Array<keyof Pick<PlayerBoxScore, 'minutes' | 'points' | 'rebounds' | 'assists' | 'steals' | 'blocks' | 'turnovers' | 'fouls' | 'fgMade' | 'fgAtt' | 'threeMade' | 'threeAtt' | 'ftMade' | 'ftAtt' | 'offReb' | 'defReb' | 'plusMinus'>> = [
  'minutes', 'points', 'rebounds', 'assists', 'steals', 'blocks', 'turnovers', 'fouls',
  'fgMade', 'fgAtt', 'threeMade', 'threeAtt', 'ftMade', 'ftAtt', 'offReb', 'defReb', 'plusMinus',
];

function emptyLine(playerId: string, teamId: string): PlayerSeasonLine {
  return {
    playerId, teamId, gp: 0,
    minutes: 0, points: 0, rebounds: 0, assists: 0, steals: 0, blocks: 0,
    turnovers: 0, fouls: 0, fgMade: 0, fgAtt: 0, threeMade: 0, threeAtt: 0,
    ftMade: 0, ftAtt: 0, offReb: 0, defReb: 0, plusMinus: 0,
    ppg: 0, rpg: 0, apg: 0, spg: 0, bpg: 0, fgPct: 0, threePct: 0, ftPct: 0,
  };
}

function rate(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

export function aggregateSeasonStats(games: Game[], players: Player[]): PlayerSeasonLine[] {
  const playerById = new Map(players.map((p) => [p.id, p]));
  const lines = new Map<string, PlayerSeasonLine>();

  for (const g of games) {
    if (g.status !== 'final') continue;
    for (const row of g.boxScore) {
      const player = playerById.get(row.playerId);
      if (!player) continue; // 不在名單中的球員跳過
      let line = lines.get(row.playerId);
      if (!line) {
        line = emptyLine(row.playerId, player.teamId ?? '');
        lines.set(row.playerId, line);
      }
      line.gp += 1;
      for (const k of BOX_NUM_KEYS) line[k] += row[k];
    }
  }

  for (const line of lines.values()) {
    line.ppg = rate(line.points, line.gp);
    line.rpg = rate(line.rebounds, line.gp);
    line.apg = rate(line.assists, line.gp);
    line.spg = rate(line.steals, line.gp);
    line.bpg = rate(line.blocks, line.gp);
    line.fgPct = rate(line.fgMade, line.fgAtt);
    line.threePct = rate(line.threeMade, line.threeAtt);
    line.ftPct = rate(line.ftMade, line.ftAtt);
  }
  return [...lines.values()];
}

export function sortLeaders(lines: PlayerSeasonLine[], key: LeaderKey, limit?: number, gamesPlayed: number = BALANCE.season.regularSeasonGames): PlayerSeasonLine[] {
  let pool = lines;
  const threshold = (PCT_THRESHOLDS as Partial<typeof PCT_THRESHOLDS>)[key as PctKey];
  if (threshold) {
    // 門檻依已賽場數等比縮放（整季 82 場時即為設定檔數值；季中取較低門檻，排行榜提早有內容）；
    // minGp 20 不縮放。gamesPlayed 超出 0–82 範圍時夾取，避免季後賽場數把門檻放大。
    const gp = Math.max(0, Math.min(BALANCE.season.regularSeasonGames, gamesPlayed));
    const minAtt = Math.max(1, Math.round(threshold.minAttFullSeason * gp / BALANCE.season.regularSeasonGames));
    pool = lines.filter((l) => l.gp >= threshold.minGp && l[threshold.attKey] >= minAtt);
  }
  // 'threeAtt' 為總數排序（無門檻；場均榜不另開：threeAtt／gp 可由呼叫端現算，
  // 82 場整季兩者排序相同，季中則總數榜反映累積量、場均榜反映速率，UI 需要時再加）。
  const sorted = [...pool].sort(
    (a, b) =>
      b[key] - a[key] ||
      b.gp - a.gp ||
      (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0),
  );
  return limit === undefined ? sorted : sorted.slice(0, limit);
}

/**
 * 全部球員的本季賽季數據（球員詳細頁／數據頁用，2026-12-08 步驟 0）：
 * aggregateSeasonStats 只回傳有出賽者；本函式補上 0 出賽者的空數據列
 * （各項總計與場均皆為 0），回傳順序與 players 陣列一致。
 * aggregateSeasonStats 行為不變（只回傳有出賽者）。
 */
export function allSeasonLines(games: Game[], players: Player[]): PlayerSeasonLine[] {
  const lines = aggregateSeasonStats(games, players);
  const byId = new Map(lines.map((l) => [l.playerId, l]));
  return players.map((p) => byId.get(p.id) ?? emptyLine(p.id, p.teamId ?? ''));
}

/** 依球隊篩選賽季數據列（數據頁球隊篩選用，2026-12-08 步驟 0；不改動傳入陣列）。 */
export function filterSeasonLinesByTeam(lines: PlayerSeasonLine[], teamId: string): PlayerSeasonLine[] {
  return lines.filter((l) => l.teamId === teamId);
}

export function leagueAverages(games: Game[]): {
  games: number; pts: number; poss: number; fgPct: number; threeAtt: number;
  threePct: number; ftPct: number; fta: number; reb: number; ast: number; tov: number; stl: number; blk: number;
} {
  const zero = {
    games: 0, pts: 0, poss: 0, fgPct: 0, threeAtt: 0,
    threePct: 0, ftPct: 0, fta: 0, reb: 0, ast: 0, tov: 0, stl: 0, blk: 0,
  };
  const finals = games.filter((g) => g.status === 'final');
  if (finals.length === 0) return zero;

  let points = 0;
  let fgMade = 0;
  let fgAtt = 0;
  let threeMade = 0;
  let threeAtt = 0;
  let ftMade = 0;
  let ftAtt = 0;
  let offReb = 0;
  let reb = 0;
  let ast = 0;
  let tov = 0;
  let stl = 0;
  let blk = 0;
  for (const g of finals) {
    for (const row of g.boxScore) {
      points += row.points;
      fgMade += row.fgMade;
      fgAtt += row.fgAtt;
      threeMade += row.threeMade;
      threeAtt += row.threeAtt;
      ftMade += row.ftMade;
      ftAtt += row.ftAtt;
      offReb += row.offReb;
      reb += row.rebounds;
      ast += row.assists;
      tov += row.turnovers;
      stl += row.steals;
      blk += row.blocks;
    }
  }
  const teamGames = finals.length * 2; // 每場兩隊
  // 回合數估算：FGA－ORB＋TOV＋0.44×FTA（以 boxScore 總計估算）
  const possTotal = fgAtt - offReb + tov + 0.44 * ftAtt;
  return {
    games: finals.length,
    pts: points / teamGames,
    poss: possTotal / teamGames,
    fgPct: rate(fgMade, fgAtt),
    threeAtt: threeAtt / teamGames,
    threePct: rate(threeMade, threeAtt),
    ftPct: rate(ftMade, ftAtt),
    fta: ftAtt / teamGames,
    reb: reb / teamGames,
    ast: ast / teamGames,
    tov: tov / teamGames,
    stl: stl / teamGames,
    blk: blk / teamGames,
  };
}
