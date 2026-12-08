/**
 * 排名與 Tiebreaker（階段 2）
 * ============================================================
 * 規則依據：NBA 排名規則。
 * - 勝率相同時依序比：(1) 對戰成績 (2) 分區冠軍 (3) 同分區勝率
 *   (4) 同聯盟勝率 (5) 對同聯盟季後賽球隊勝率 (6) 對另一聯盟季後賽
 *   球隊勝率 (7) 總淨勝分；全部相同則依 teamId 字母順序（決定性）。
 * - 多隊同勝率時：依序套用規則，第一個能分出「唯一最佳」的規則取
 *   第一名，其餘球隊重新跑整套規則；某條規則若只縮小範圍（分出
 *   前段班但前段仍多人並列），以後段被淘汰者先排除、繼續往下比，
 *   這與 NBA「先淘汰、再往下比」的做法一致。
 * - 注意：computeStandings 沒有分區／聯盟資料，只能用不需 meta 的
 *   規則（對戰、淨勝分）；完整規則由 rankConference（有 teamsMeta）
 *   執行。勝差（GB）一律以分區龍頭為基準；computeStandings 因不知
 *   分區，先以全部隊伍中的龍頭暫算，rankConference 再依分區重算。
 */
import type { Game } from '../types.ts';

export interface StandingRow {
  teamId: string;
  wins: number;
  losses: number;
  winPct: number;
  gamesBehind: number;
  homeWins: number;
  homeLosses: number;
  awayWins: number;
  awayLosses: number;
  last10Wins: number;
  last10Losses: number;
  streak: number;
  conferenceRank: number;
  divisionRank: number;
  seed: number;
}

export interface TeamMeta {
  id: string;
  conference: 'East' | 'West';
  division: string;
}

/** 勝負小計 */
interface Record {
  w: number;
  l: number;
}

/** Tiebreaker 用的輔助表，全部只取 status 為 'final' 的比賽 */
interface TiebreakTables {
  /** h2h.get(A).get(B) = A 對 B 的勝負 */
  h2h: Map<string, Map<string, Record>>;
  /** 對同分區對手的勝負 */
  divRec: Map<string, Record>;
  /** 對同聯盟對手的勝負 */
  confRec: Map<string, Record>;
  /** 對同聯盟季後賽球隊（各聯盟預排名前 8）的勝負 */
  vsConfPlayoff: Map<string, Record>;
  /** 對另一聯盟季後賽球隊的勝負 */
  vsOtherPlayoff: Map<string, Record>;
  /** 總淨勝分 */
  netPoints: Map<string, number>;
  /** 各分區冠軍 teamId */
  divChampion: Set<string>;
  metaById: Map<string, TeamMeta>;
  hasMeta: boolean;
}

/** 已打完的比賽（明星賽除外：明星賽 isAllStar=true，不計入例行賽戰績與排名，
 * 見 src/lib/allstar.ts；呼叫端傳入的比賽陣列不需先過濾） */
function finalGames(games: Game[]): Game[] {
  return games.filter((g) => g.status === 'final' && !g.isAllStar);
}

/** 回傳 [勝隊, 敗隊]；分數缺失（不應發生於 final）則回傳 null */
function winnerLoser(g: Game): [string, string] | null {
  if (g.homeScore === null || g.awayScore === null) return null;
  if (g.homeScore === g.awayScore) return null; // 籃球無和局，防呆
  return g.homeScore > g.awayScore ? [g.homeTeamId, g.awayTeamId] : [g.awayTeamId, g.homeTeamId];
}

function bump(rec: Map<string, Record>, teamId: string, won: boolean): void {
  const r = rec.get(teamId) ?? { w: 0, l: 0 };
  if (won) r.w += 1;
  else r.l += 1;
  rec.set(teamId, r);
}

function bumpH2h(h2h: Map<string, Map<string, Record>>, winner: string, loser: string): void {
  let row = h2h.get(winner);
  if (!row) {
    row = new Map();
    h2h.set(winner, row);
  }
  const r = row.get(loser) ?? { w: 0, l: 0 };
  r.w += 1;
  row.set(loser, r);
  // 敗方視角補一筆敗場，方便之後查
  let lrow = h2h.get(loser);
  if (!lrow) {
    lrow = new Map();
    h2h.set(loser, lrow);
  }
  const lr = lrow.get(winner) ?? { w: 0, l: 0 };
  lr.l += 1;
  lrow.set(winner, lr);
}

function pctOf(rec: Record | undefined): number {
  if (!rec || rec.w + rec.l === 0) return 0;
  return rec.w / (rec.w + rec.l);
}

/** 小組內對戰勝率（多隊時為對小組其他成員的總勝率） */
function groupH2hPct(teamId: string, group: ReadonlySet<string>, h2h: Map<string, Map<string, Record>>): number {
  const row = h2h.get(teamId);
  if (!row) return 0;
  let w = 0;
  let g = 0;
  for (const opp of group) {
    if (opp === teamId) continue;
    const r = row.get(opp);
    if (r) {
      w += r.w;
      g += r.w + r.l;
    }
  }
  return g === 0 ? 0 : w / g;
}

/**
 * 依規則分出同勝率小組的第一名；若全部規則都分不出唯一最佳，回傳 null，
 * 由呼叫端用淨勝分→teamId 做最後決定。
 * 規則會逐步縮小候選範圍（例如對戰先淘汰墊底者，前段再往下比）。
 */
function pickFirstByTiebreakers(group: StandingRow[], t: TiebreakTables): StandingRow | null {
  let candidates = [...group];
  const groupIds = new Set(group.map((r) => r.teamId));

  // 各規則回傳每隊的分數（null = 此規則不適用，直接跳過）
  const rules: Array<(cands: StandingRow[]) => Map<string, number> | null> = [
    // (1) 對戰成績
    (cands) => {
      const m = new Map<string, number>();
      for (const c of cands) m.set(c.teamId, groupH2hPct(c.teamId, groupIds, t.h2h));
      return m;
    },
    // (2) 是否為分區冠軍
    (cands) => {
      if (!t.hasMeta) return null;
      const m = new Map<string, number>();
      for (const c of cands) m.set(c.teamId, t.divChampion.has(c.teamId) ? 1 : 0);
      return m;
    },
    // (3) 同分區勝率（僅限小組全在同一分區時）
    (cands) => {
      if (!t.hasMeta) return null;
      const divs = new Set(cands.map((c) => t.metaById.get(c.teamId)?.division));
      if (divs.size !== 1) return null;
      const m = new Map<string, number>();
      for (const c of cands) m.set(c.teamId, pctOf(t.divRec.get(c.teamId)));
      return m;
    },
    // (4) 同聯盟勝率
    (cands) => {
      if (!t.hasMeta) return null;
      const m = new Map<string, number>();
      for (const c of cands) m.set(c.teamId, pctOf(t.confRec.get(c.teamId)));
      return m;
    },
    // (5) 對同聯盟季後賽球隊的勝率
    (cands) => {
      if (!t.hasMeta) return null;
      const m = new Map<string, number>();
      for (const c of cands) m.set(c.teamId, pctOf(t.vsConfPlayoff.get(c.teamId)));
      return m;
    },
    // (6) 對另一聯盟季後賽球隊的勝率
    (cands) => {
      if (!t.hasMeta) return null;
      const m = new Map<string, number>();
      for (const c of cands) m.set(c.teamId, pctOf(t.vsOtherPlayoff.get(c.teamId)));
      return m;
    },
    // (7) 總淨勝分
    (cands) => {
      const m = new Map<string, number>();
      for (const c of cands) m.set(c.teamId, t.netPoints.get(c.teamId) ?? 0);
      return m;
    },
  ];

  for (const rule of rules) {
    const keys = rule(candidates);
    if (keys === null) continue;
    let best = -Infinity;
    for (const c of candidates) best = Math.max(best, keys.get(c.teamId) ?? 0);
    const narrowed = candidates.filter((c) => (keys.get(c.teamId) ?? 0) === best);
    if (narrowed.length === 1) return narrowed[0];
    if (narrowed.length < candidates.length) candidates = narrowed;
    // 全部相同：此規則分不出高下，繼續下一條
  }
  return null;
}

/** 同勝率小組排序：逐名取第一名，其餘重新跑整套規則 */
function sortTiedGroup(group: StandingRow[], t: TiebreakTables): StandingRow[] {
  if (group.length <= 1) return [...group];
  const out: StandingRow[] = [];
  let remaining = [...group];
  while (remaining.length > 1) {
    const first = pickFirstByTiebreakers(remaining, t);
    if (first === null) {
      // 全部規則（含淨勝分）都相同：依 teamId 字母順序，確保決定性
      remaining.sort((a, b) => (a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0));
      out.push(...remaining);
      remaining = [];
    } else {
      out.push(first);
      remaining = remaining.filter((r) => r.teamId !== first.teamId);
    }
  }
  out.push(...remaining);
  return out;
}

/** 先依勝率分組（勝率相同者一組），組內用 Tiebreaker 排 */
function sortByWinPctAndTiebreakers(rows: StandingRow[], t: TiebreakTables): StandingRow[] {
  const groups = new Map<number, StandingRow[]>();
  for (const r of rows) {
    const g = groups.get(r.winPct) ?? [];
    g.push(r);
    groups.set(r.winPct, g);
  }
  const pcts = [...groups.keys()].sort((a, b) => b - a);
  const out: StandingRow[] = [];
  for (const p of pcts) out.push(...sortTiedGroup(groups.get(p)!, t));
  return out;
}

/** 分區冠軍：分區內勝率最佳者；同勝率再用 Tiebreaker（不含「分區冠軍」本身，避免循環） */
function pickDivisionChampion(rows: StandingRow[], t: TiebreakTables): StandingRow {
  const bestPct = Math.max(...rows.map((r) => r.winPct));
  const tied = rows.filter((r) => r.winPct === bestPct);
  if (tied.length === 1) return tied[0];
  const ranked = sortTiedGroup(tied, t);
  return ranked[0];
}

function buildTables(games: Game[], rows: StandingRow[], meta?: Array<{ id: string; conference: 'East' | 'West'; division: string }>): TiebreakTables {
  const metaById = new Map<string, TeamMeta>();
  if (meta) for (const m of meta) metaById.set(m.id, { ...m });
  const hasMeta = metaById.size > 0;

  const h2h = new Map<string, Map<string, Record>>();
  const divRec = new Map<string, Record>();
  const confRec = new Map<string, Record>();
  const vsConfPlayoff = new Map<string, Record>();
  const vsOtherPlayoff = new Map<string, Record>();
  const netPoints = new Map<string, number>();

  // 先掃一遍淨勝分：季後賽預排名（勝率→淨勝分→teamId）需要它
  for (const g of finalGames(games)) {
    const diff = (g.homeScore ?? 0) - (g.awayScore ?? 0);
    netPoints.set(g.homeTeamId, (netPoints.get(g.homeTeamId) ?? 0) + diff);
    netPoints.set(g.awayTeamId, (netPoints.get(g.awayTeamId) ?? 0) - diff);
  }

  // 季後賽球隊預判定：各聯盟依勝率→淨勝分→teamId 排前 8 名。
  // 正式排名尚未出爐時，先用這個近似集合算規則 (5)(6)。
  const playoffSet = new Set<string>();
  if (hasMeta) {
    for (const conf of ['East', 'West'] as const) {
      const inConf = rows.filter((r) => metaById.get(r.teamId)?.conference === conf);
      inConf.sort(
        (a, b) =>
          b.winPct - a.winPct ||
          (netPoints.get(b.teamId) ?? 0) - (netPoints.get(a.teamId) ?? 0) ||
          (a.teamId < b.teamId ? -1 : 1),
      );
      for (const r of inConf.slice(0, 8)) playoffSet.add(r.teamId);
    }
  }

  for (const g of finalGames(games)) {
    const wl = winnerLoser(g);
    if (!wl) continue;
    const [winner, loser] = wl;
    bumpH2h(h2h, winner, loser);
    if (hasMeta) {
      const hm = metaById.get(g.homeTeamId);
      const am = metaById.get(g.awayTeamId);
      if (hm && am) {
        if (hm.division === am.division) {
          bump(divRec, winner, true);
          bump(divRec, loser, false);
        }
        if (hm.conference === am.conference) {
          bump(confRec, winner, true);
          bump(confRec, loser, false);
          // 勝隊的對手（敗隊）若為季後賽球隊，勝隊記一勝；反之敗隊記一敗
          if (playoffSet.has(loser)) bump(vsConfPlayoff, winner, true);
          if (playoffSet.has(winner)) bump(vsConfPlayoff, loser, false);
        } else {
          // 跨聯盟：對手是另一聯盟季後賽球隊才計入
          if (playoffSet.has(loser)) bump(vsOtherPlayoff, winner, true);
          if (playoffSet.has(winner)) bump(vsOtherPlayoff, loser, false);
        }
      }
    }
  }

  // 分區冠軍（需等 divRec／confRec／netPoints 建好）
  const divChampion = new Set<string>();
  if (hasMeta) {
    const byDiv = new Map<string, StandingRow[]>();
    for (const r of rows) {
      const div = metaById.get(r.teamId)?.division;
      if (!div) continue;
      const arr = byDiv.get(div) ?? [];
      arr.push(r);
      byDiv.set(div, arr);
    }
    const tablesForChamp: TiebreakTables = {
      h2h, divRec, confRec, vsConfPlayoff, vsOtherPlayoff, netPoints,
      divChampion: new Set(), metaById, hasMeta,
    };
    for (const [, divRows] of byDiv) {
      divChampion.add(pickDivisionChampion(divRows, tablesForChamp).teamId);
    }
  }

  return { h2h, divRec, confRec, vsConfPlayoff, vsOtherPlayoff, netPoints, divChampion, metaById, hasMeta };
}

/** 勝差公式：GB＝（龍頭勝－該隊勝＋該隊負－龍頭負）／2 */
function gamesBehindOf(leader: StandingRow, row: StandingRow): number {
  return (leader.wins - row.wins + row.losses - leader.losses) / 2;
}

export function computeStandings(games: Game[], teamIds: string[]): StandingRow[] {
  const finals = finalGames(games);
  const rowsById = new Map<string, StandingRow>();
  for (const id of teamIds) {
    rowsById.set(id, {
      teamId: id, wins: 0, losses: 0, winPct: 0, gamesBehind: 0,
      homeWins: 0, homeLosses: 0, awayWins: 0, awayLosses: 0,
      last10Wins: 0, last10Losses: 0, streak: 0,
      conferenceRank: 0, divisionRank: 0, seed: 0,
    });
  }

  // 每隊已打比賽（依日期→id 排序，日期相同時以 id 保證決定性）
  const perTeam = new Map<string, Game[]>();
  for (const id of teamIds) perTeam.set(id, []);
  for (const g of finals) {
    if (perTeam.has(g.homeTeamId)) perTeam.get(g.homeTeamId)!.push(g);
    if (perTeam.has(g.awayTeamId)) perTeam.get(g.awayTeamId)!.push(g);
  }
  for (const list of perTeam.values()) {
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  for (const g of finals) {
    const wl = winnerLoser(g);
    if (!wl) continue;
    const [winner, loser] = wl;
    const wRow = rowsById.get(winner);
    const lRow = rowsById.get(loser);
    if (wRow) {
      wRow.wins += 1;
      if (g.homeTeamId === winner) wRow.homeWins += 1;
      else wRow.awayWins += 1;
    }
    if (lRow) {
      lRow.losses += 1;
      if (g.homeTeamId === loser) lRow.homeLosses += 1;
      else lRow.awayLosses += 1;
    }
  }

  for (const [id, row] of rowsById) {
    const played = row.wins + row.losses;
    row.winPct = played === 0 ? 0 : row.wins / played;
    const list = perTeam.get(id) ?? [];
    // 近 10 場：最近 10 場已打比賽
    const last10 = list.slice(-10);
    for (const g of last10) {
      const wl = winnerLoser(g);
      if (!wl) continue;
      if (wl[0] === id) row.last10Wins += 1;
      else row.last10Losses += 1;
    }
    // 連勝／連敗：從最近一場往回數連續相同結果（正＝連勝、負＝連敗）
    let streak = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const wl = winnerLoser(list[i]);
      if (!wl) continue;
      const won = wl[0] === id;
      if (streak === 0) {
        streak = won ? 1 : -1;
      } else if ((streak > 0) === won) {
        streak += won ? 1 : -1;
      } else {
        break;
      }
    }
    row.streak = streak;
  }

  const rows = [...rowsById.values()];
  const tables = buildTables(games, rows);
  const sorted = sortByWinPctAndTiebreakers(rows, tables);
  // 勝差：此處無分區資料，先以全部隊伍的龍頭為基準；rankConference 會再依分區重算
  const leader = sorted[0];
  if (leader) {
    for (const r of sorted) r.gamesBehind = gamesBehindOf(leader, r);
  }
  return sorted;
}

export function rankConference(
  rows: StandingRow[],
  games: Game[],
  teamsMeta: Array<{ id: string; conference: 'East' | 'West'; division: string }>,
): StandingRow[] {
  const metaById = new Map(teamsMeta.map((m) => [m.id, m]));
  for (const r of rows) {
    if (!metaById.has(r.teamId)) {
      throw new Error(`排名缺少球隊資料：${r.teamId} 不在 teamsMeta 中，無法判定聯盟／分區`);
    }
  }
  const tables = buildTables(games, rows, teamsMeta);

  const out: StandingRow[] = [];
  for (const conf of ['East', 'West'] as const) {
    const inConf = rows.filter((r) => metaById.get(r.teamId)!.conference === conf);
    if (inConf.length === 0) continue;
    const sorted = sortByWinPctAndTiebreakers(inConf, tables);
    sorted.forEach((r, i) => {
      r.conferenceRank = i + 1;
      r.seed = i + 1;
    });
    // 分區排名：分區內依聯盟排序後的先後
    const byDiv = new Map<string, StandingRow[]>();
    for (const r of sorted) {
      const div = metaById.get(r.teamId)!.division;
      const arr = byDiv.get(div) ?? [];
      arr.push(r);
      byDiv.set(div, arr);
    }
    for (const [, divRows] of byDiv) {
      divRows.forEach((r, i) => {
        r.divisionRank = i + 1;
      });
      // 勝差以分區龍頭為基準重算
      const leader = divRows[0];
      for (const r of divRows) r.gamesBehind = gamesBehindOf(leader, r);
    }
    out.push(...sorted);
  }
  return out;
}

export function playoffSeeds(rows: StandingRow[]): { direct: string[]; playIn: string[] } {
  const sorted = [...rows].sort((a, b) => a.seed - b.seed || (a.teamId < b.teamId ? -1 : 1));
  return {
    direct: sorted.filter((r) => r.seed >= 1 && r.seed <= 6).map((r) => r.teamId),
    playIn: sorted.filter((r) => r.seed >= 7 && r.seed <= 10).map((r) => r.teamId),
  };
}
