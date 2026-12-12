/**
 * 獎項評選（階段 3）
 * ============================================================
 * - selectAwards(input)：輸入本季球員賽季數據（PlayerSeasonLine[]）、球隊戰績
 *   （StandingRow[]）、球員／球隊／職員資料，回傳 13 張票選單（AwardBallot[]）：
 *   MVP、ROY、DPOY、SixthMan、MIP、CoachOfYear、AllNBA1-3、AllDefense1-2、AllRookie1-2。
 *   每張票選單含前 5 名候選（陣容獎為入選 5 人）與 100 張模擬媒體票的分配。
 * - 所有門檻、權重、公式係數都在 BALANCE.awards（見 src/config.ts），此檔只寫邏輯。
 * - 決定性：同分時依 playerId（教練獎依 coachId）字母順序決勝負，不用亂數。
 *
 * 各獎項公式（細節見 BALANCE.awards 註解）：
 * - MVP：數據分 × 戰績因子，須出賽 ≥ 65 場。戰績因子讓爛隊球星原則上拿不到，
 *   但非硬性排除（見測試「MVP 戰績權重」）。
 * - ROY：新秀限定。名單實際欄位判定：draftYear 等於本季選秀年（預設 = 賽季開季年，
 *   例 2026-27 賽季為 2026）且 yearsInTeam 為 0 或 1。二年級生（draftYear 為上一年）
 *   即使 yearsInTeam 為 1 也不算新秀。
 * - DPOY：抄截＋阻攻＋防守能力均值，再乘球隊戰績因子（球隊防守暫以戰績代理，
 *   standings 無失分數據；賽季流程提供球隊防守評分後可替換）。
 * - SixthMan：先發場次 ≤ 10 或先發比例 ≤ 20%（BALANCE.awards.sixthMan），
 *   先發場次由 input.gamesStarted 提供；未提供時以是否在球隊 rotation.starters 判定。
 * - MIP：本季 ppg − 上季 ppg（上季取 player.stats2025_26.ppg，input.prevSeasonPpg
 *   可覆寫）；須有上季數據，新秀不具資格。
 * - CoachOfYear：實際勝場 − 預期勝場；預期勝場由球隊 Overall 平均推算
 *   （公式見 BALANCE.awards.coach）。教練取 staff 中 role 為 headCoach 者；
 *   若未提供 staff，該隊仍可入選候選（coachId 為 null，以 teamId 識別）。
 * - All-NBA／All-Defense／All-Rookie：每隊 2 後衛（PG／SG）＋2 前鋒（SF／PF）＋
 *   1 中鋒（C），只看球員主要位置（position），不看 secondaryPositions；
 *   評分沿用對應個人獎的公式（All-NBA 用 MVP 式、All-Defense 用 DPOY 式、
 *   All-Rookie 用 ROY 式），第一隊取各位置前 2／前 2／前 1 名，餘此類推。
 *   三隊之間不重複入選。
 *
 * 每月最佳球員（東西區各一）：本階段不做。原因：評選需要「按月彙總」的球員數據
 * （每月一條 PlayerSeasonLine），目前只有整季彙總（aggregateSeasonStats），
 * 且賽季流程模組尚未定義每月結算點。資料需求：以 Game.date 切月、逐月跑一次
 * aggregateSeasonStats，再按分區取當月最佳。留待賽季流程提供按月彙總後再做
 * （階段 3 後續或階段 4 休賽季，不影響本季獎項流程）。
 */
import { BALANCE } from '../config.ts';
import type { Award, AwardBallot, AwardCandidate, AwardType, Player, Staff, Team } from '../types.ts';
import type { PlayerSeasonLine } from './seasonStats.ts';
import type { StandingRow } from './standings.ts';

/** 無符合資格新秀時 ROY／AllRookie 票選單的狀態字串（選秀於階段 6 開放前皆無新秀） */
export const NO_ELIGIBLE_ROOKIE_NOTE = '無符合資格新秀（選秀於階段 6 開放）';

export interface AwardsInput {
  /** 開季年，例如 2026（2026-27 賽季） */
  season: number;
  /** 本季球員賽季數據（aggregateSeasonStats 的輸出） */
  lines: PlayerSeasonLine[];
  /** 球隊戰績（computeStandings／rankConference 的輸出） */
  standings: StandingRow[];
  players: Player[];
  teams: Team[];
  /** 職員（取 role 為 headCoach 者對應 CoachOfYear）；未提供時教練獎以球隊識別 */
  staff?: Staff[];
  /** 上季場均得分（key = playerId），供 MIP 比較；未提供者取 player.stats2025_26.ppg */
  prevSeasonPpg?: Record<string, number>;
  /** 本季先發場次（key = playerId），供 SixthMan 判定；未提供時以 rotation.starters 判定 */
  gamesStarted?: Record<string, number>;
  /** 本季選秀年（ROY 判定用）；預設 = season（2026-27 賽季的選秀年為 2026） */
  draftYear?: number;
}

/** 後衛／前鋒／中鋒分組（只看主要位置） */
type PositionGroup = 'guard' | 'forward' | 'center';

function positionGroup(p: Player): PositionGroup {
  if (p.position === 'PG' || p.position === 'SG') return 'guard';
  if (p.position === 'SF' || p.position === 'PF') return 'forward';
  return 'center';
}

/** 100 張模擬媒體票：按 score 比例分配（最大餘數法），總和恆為 100，得主票數保證最高 */
function allocateVotes(scores: number[]): number[] {
  const total = scores.reduce((a, b) => a + b, 0);
  const n = scores.length;
  if (n === 0) return [];
  const votes = new Array<number>(n).fill(0);
  if (total <= 0) {
    // 全部 0 分：均分，餘數給排名在前者
    const base = Math.floor(BALANCE.awards.ballotVotes / n);
    votes.fill(base);
    let rest = BALANCE.awards.ballotVotes - base * n;
    for (let i = 0; rest > 0; i++, rest--) votes[i] += 1;
    return votes;
  }
  const raws = scores.map((s) => (s / total) * BALANCE.awards.ballotVotes);
  let assigned = 0;
  for (let i = 0; i < n; i++) {
    votes[i] = Math.floor(raws[i]);
    assigned += votes[i];
  }
  const remainders = raws
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  let rest = BALANCE.awards.ballotVotes - assigned;
  for (const { i } of remainders) {
    if (rest <= 0) break;
    votes[i] += 1;
    rest -= 1;
  }
  // 保證第一名（最高分者）票數最高：若未滿足，從票最多者移票過來
  for (let guard = 0; guard < n; guard++) {
    const maxOther = Math.max(...votes.slice(1), 0);
    if (votes[0] > maxOther) break;
    const donor = votes.indexOf(maxOther, 1);
    if (donor <= 0 || votes[donor] <= 0) break;
    votes[donor] -= 1;
    votes[0] += 1;
  }
  return votes;
}

/** 由已排序的候選（score 由高到低）建票選單 */
function buildBallot(
  type: AwardType,
  ranked: Array<{
    playerId: string | null; coachId?: string | null; coachName?: string | null;
    teamId?: string | null; score: number;
  }>,
): AwardBallot {
  const top = ranked.slice(0, 5);
  const votes = allocateVotes(top.map((c) => c.score));
  const candidates: AwardCandidate[] = top.map((c, i) => ({
    playerId: c.playerId,
    coachId: c.coachId ?? null,
    coachName: c.coachName ?? null,
    teamId: c.teamId ?? null,
    score: c.score,
    votes: votes[i],
  }));
  const winner = candidates[0];
  return {
    type,
    winnerPlayerId: winner?.playerId ?? null,
    winnerCoachId: winner?.coachId ?? null,
    winnerCoachName: winner?.coachName ?? null,
    winnerTeamId: winner?.teamId ?? null,
    candidates,
  };
}

/** 同分決勝：score 高者在前，其次依 playerId／coachId 字母順序（決定性） */
function byScoreThenId<T extends { score: number; playerId: string | null; coachId?: string | null }>(a: T, b: T): number {
  return (
    b.score - a.score ||
    (a.playerId ?? '').localeCompare(b.playerId ?? '') ||
    (a.coachId ?? '').localeCompare(b.coachId ?? '')
  );
}

export function selectAwards(input: AwardsInput): AwardBallot[] {
  const cfg = BALANCE.awards;
  const draftYear = input.draftYear ?? input.season;
  const playerById = new Map(input.players.map((p) => [p.id, p]));
  const teamById = new Map(input.teams.map((t) => [t.id, t]));

  // 球隊勝率（取自 standings；缺失者視為 0 勝）
  const winPctByTeam = new Map<string, number>();
  const gamesByTeam = new Map<string, number>();
  for (const row of input.standings) {
    const played = row.wins + row.losses;
    winPctByTeam.set(row.teamId, played === 0 ? 0 : row.wins / played);
    gamesByTeam.set(row.teamId, played);
  }
  const winPctOf = (teamId: string): number => winPctByTeam.get(teamId) ?? 0;

  const teamOf = (line: PlayerSeasonLine): Team | undefined => teamById.get(line.teamId);

  // ---- 評分函式 ----
  const mvpScore = (l: PlayerSeasonLine): number => {
    const stat = l.ppg + cfg.mvp.rpg * l.rpg + cfg.mvp.apg * l.apg + cfg.mvp.spg * l.spg + cfg.mvp.bpg * l.bpg;
    return stat * (cfg.mvp.teamBase + cfg.mvp.teamWinPct * winPctOf(l.teamId));
  };
  const royScore = (l: PlayerSeasonLine): number =>
    cfg.roy.ppg * l.ppg + cfg.roy.rpg * l.rpg + cfg.roy.apg * l.apg + cfg.roy.spg * l.spg + cfg.roy.bpg * l.bpg;
  const defRatingAvg = (p: Player): number => {
    const r = p.ratings;
    return (
      r.interiorDefense + r.perimeterDefense + r.steal + r.block + r.helpDefenseIQ + r.lateralQuickness
    ) / 6;
  };
  const dpoyScore = (l: PlayerSeasonLine): number => {
    const p = playerById.get(l.playerId);
    const def = p ? defRatingAvg(p) : 70;
    const stat = cfg.dpoy.spg * l.spg + cfg.dpoy.bpg * l.bpg + cfg.dpoy.defRating * def;
    return stat * (cfg.dpoy.teamBase + cfg.dpoy.teamWinPct * winPctOf(l.teamId));
  };
  const sixthManScore = (l: PlayerSeasonLine): number =>
    cfg.sixthMan.ppg * l.ppg + cfg.sixthMan.rpg * l.rpg + cfg.sixthMan.apg * l.apg;
  const prevPpgOf = (p: Player): number | undefined => {
    if (input.prevSeasonPpg && p.id in input.prevSeasonPpg) return input.prevSeasonPpg[p.id];
    return p.stats2025_26?.ppg;
  };

  // ---- 候選池 ----
  const isRookie = (p: Player): boolean =>
    p.draftYear === draftYear && (p.yearsInTeam === 0 || p.yearsInTeam === 1);

  /** 先發場次：有提供就用，否則以 rotation.starters 判定（先發 = gp 場全先發的近似值） */
  const startsOf = (p: Player, line: PlayerSeasonLine): number => {
    if (input.gamesStarted && p.id in input.gamesStarted) return input.gamesStarted[p.id];
    const team = teamOf(line);
    if (!team) return 0;
    return team.rotation.starters.includes(p.id) ? line.gp : 0;
  };
  const isBenchPlayer = (p: Player, line: PlayerSeasonLine): boolean => {
    const gs = startsOf(p, line);
    if (line.gp === 0) return false;
    return gs <= cfg.sixthMan.maxStarts || gs / line.gp <= cfg.sixthMan.maxStartPct;
  };

  const majorPool = input.lines.filter((l) => l.gp >= cfg.minGamesMajor && playerById.has(l.playerId));
  const secondaryPool = input.lines.filter((l) => l.gp >= cfg.minGamesSecondary && playerById.has(l.playerId));

  // MVP
  const mvpRanked = majorPool
    .map((l) => ({ playerId: l.playerId, teamId: l.teamId, score: mvpScore(l) }))
    .sort(byScoreThenId);

  // ROY
  const royRanked = secondaryPool
    .filter((l) => {
      const p = playerById.get(l.playerId)!;
      return isRookie(p);
    })
    .map((l) => ({ playerId: l.playerId, teamId: l.teamId, score: royScore(l) }))
    .sort(byScoreThenId);

  // DPOY
  const dpoyRanked = majorPool
    .map((l) => ({ playerId: l.playerId, teamId: l.teamId, score: dpoyScore(l) }))
    .sort(byScoreThenId);

  // SixthMan
  const sixthRanked = secondaryPool
    .filter((l) => isBenchPlayer(playerById.get(l.playerId)!, l))
    .map((l) => ({ playerId: l.playerId, teamId: l.teamId, score: sixthManScore(l) }))
    .sort(byScoreThenId);

  // MIP
  const mipRanked = secondaryPool
    .map((l) => {
      const p = playerById.get(l.playerId)!;
      const prev = prevPpgOf(p);
      if (prev === undefined || prev < cfg.mip.minPrevPpg) return null;
      return {
        playerId: l.playerId,
        teamId: l.teamId,
        score: l.ppg - prev + cfg.mip.currentPpgWeight * l.ppg,
      };
    })
    .filter((x): x is { playerId: string; teamId: string; score: number } => x !== null)
    .sort(byScoreThenId);

  // CoachOfYear：每隊一名候選（有 headCoach 者帶 coachId，否則 coachId 為 null）
  const coachByTeam = new Map<string, Staff>();
  for (const s of input.staff ?? []) {
    if (s.role === 'headCoach' && s.teamId) coachByTeam.set(s.teamId, s);
  }
  const teamAvgOverall = (teamId: string): number => {
    const members = input.players.filter((p) => p.teamId === teamId);
    if (members.length === 0) return cfg.coach.expectedBaseOverall;
    return members.reduce((a, p) => a + p.overall, 0) / members.length;
  };
  const coachRanked = input.teams
    .map((t) => {
      const row = input.standings.find((r) => r.teamId === t.id);
      const wins = row?.wins ?? 0;
      const played = gamesByTeam.get(t.id) ?? 0;
      const expectedWinPct = Math.min(
        0.95,
        Math.max(0.05, 0.5 + (teamAvgOverall(t.id) - cfg.coach.expectedBaseOverall) * cfg.coach.expectedPerOverall),
      );
      const expectedWins = expectedWinPct * played;
      const coach = coachByTeam.get(t.id);
      return {
        playerId: null,
        coachId: coach?.id ?? null,
        coachName: coach?.name ?? null,
        teamId: t.id,
        score: wins - expectedWins,
      };
    })
    .sort(byScoreThenId);

  // ---- 陣容獎：依位置分組取前 N 名 ----
  function pickTeam(
    ranked: Array<{ playerId: string; teamId: string; score: number }>,
    guardCount: number,
    forwardCount: number,
    centerCount: number,
  ): Array<{ playerId: string; teamId: string; score: number }> {
    const picked: Array<{ playerId: string; teamId: string; score: number }> = [];
    const take = (group: PositionGroup, n: number): void => {
      const cands = ranked.filter(
        (c) => positionGroup(playerById.get(c.playerId)!) === group && !picked.some((p) => p.playerId === c.playerId),
      );
      picked.push(...cands.slice(0, n));
    };
    take('guard', guardCount);
    take('forward', forwardCount);
    take('center', centerCount);
    return picked;
  }

  const allNbaRanked = majorPool
    .map((l) => ({ playerId: l.playerId, teamId: l.teamId, score: mvpScore(l) }))
    .sort(byScoreThenId);
  const allDefRanked = majorPool
    .map((l) => ({ playerId: l.playerId, teamId: l.teamId, score: dpoyScore(l) }))
    .sort(byScoreThenId);
  const allRookieRanked = secondaryPool
    .filter((l) => isRookie(playerById.get(l.playerId)!))
    .map((l) => ({ playerId: l.playerId, teamId: l.teamId, score: royScore(l) }))
    .sort(byScoreThenId);

  // 三隊之間不重複：第一隊取走的人，第二隊不再考慮（以剩餘排名重取）
  function pickThreeTeams(
    ranked: Array<{ playerId: string; teamId: string; score: number }>,
  ): Array<Array<{ playerId: string; teamId: string; score: number }>> {
    const used = new Set<string>();
    const teams: Array<Array<{ playerId: string; teamId: string; score: number }>> = [];
    for (let i = 0; i < 3; i++) {
      const rest = ranked.filter((c) => !used.has(c.playerId));
      const team = pickTeam(rest, 2, 2, 1);
      for (const m of team) used.add(m.playerId);
      teams.push(team);
    }
    return teams;
  }
  function pickTwoTeams(
    ranked: Array<{ playerId: string; teamId: string; score: number }>,
  ): Array<Array<{ playerId: string; teamId: string; score: number }>> {
    const used = new Set<string>();
    const teams: Array<Array<{ playerId: string; teamId: string; score: number }>> = [];
    for (let i = 0; i < 2; i++) {
      const rest = ranked.filter((c) => !used.has(c.playerId));
      const team = pickTeam(rest, 2, 2, 1);
      for (const m of team) used.add(m.playerId);
      teams.push(team);
    }
    return teams;
  }

  const [allNba1, allNba2, allNba3] = pickThreeTeams(allNbaRanked);
  const [allDef1, allDef2] = pickTwoTeams(allDefRanked);
  const [allRookie1, allRookie2] = pickTwoTeams(allRookieRanked);

  // 陣容獎票選單：candidates 即入選 5 人（2G+2F+1C 順序），votes 按 score 比例分配
  const teamBallot = (
    type: AwardType,
    members: Array<{ playerId: string; teamId: string; score: number }>,
  ): AwardBallot => {
    const sorted = [...members].sort((a, b) => b.score - a.score);
    return buildBallot(type, sorted);
  };

  const ballots: AwardBallot[] = [
    buildBallot('MVP', mvpRanked),
    buildBallot('ROY', royRanked),
    buildBallot('DPOY', dpoyRanked),
    buildBallot('SixthMan', sixthRanked),
    buildBallot('MIP', mipRanked),
    buildBallot('CoachOfYear', coachRanked),
    teamBallot('AllNBA1', allNba1),
    teamBallot('AllNBA2', allNba2),
    teamBallot('AllNBA3', allNba3),
    teamBallot('AllDefense1', allDef1),
    teamBallot('AllDefense2', allDef2),
    teamBallot('AllRookie1', allRookie1),
    teamBallot('AllRookie2', allRookie2),
  ];

  // 無合格新秀時，ROY 與新秀隊票選單無候選、無得主：以 note 寫明狀態，
  // UI 顯示此字串而非只寫「從缺」（選秀於階段 6 開放前皆如此）。
  for (const b of ballots) {
    if (
      (b.type === 'ROY' || b.type === 'AllRookie1' || b.type === 'AllRookie2') &&
      b.candidates.length === 0
    ) {
      b.note = NO_ELIGIBLE_ROOKIE_NOTE;
    }
  }

  return ballots;
}

/**
 * 票選單轉 Season.awards（Award[]）：只取每張票選單的得主。
 * - 個人獎：playerId／teamId／coachId 照票選單得主填。
 * - 陣容獎：每位入選者各一筆 Award（playerId 為入選者、teamId 為其球隊），
 *   得主欄位 winnerPlayerId 只代表評分最高者，不代表唯一入選者。
 */
export function ballotsToAwards(ballots: AwardBallot[], season: number): Award[] {
  const TEAM_TYPES: AwardType[] = ['AllNBA1', 'AllNBA2', 'AllNBA3', 'AllDefense1', 'AllDefense2', 'AllRookie1', 'AllRookie2'];
  const out: Award[] = [];
  for (const b of ballots) {
    if (TEAM_TYPES.includes(b.type)) {
      for (const c of b.candidates) {
        if (!c.playerId) continue;
        out.push({
          id: `award-${season}-${b.type}-${c.playerId}`,
          season,
          type: b.type,
          playerId: c.playerId,
          teamId: c.teamId ?? null,
          coachId: null,
        });
      }
    } else {
      // 無得主的個人獎（候選為空）不產生 Award，避免寫入 playerId／coachId 全為 null 的空獎
      if (b.winnerPlayerId === null && (b.winnerCoachId ?? null) === null && (b.winnerTeamId ?? null) === null) {
        continue;
      }
      out.push({
        id: `award-${season}-${b.type}`,
        season,
        type: b.type,
        playerId: b.winnerPlayerId,
        teamId: b.winnerTeamId ?? null,
        coachId: b.winnerCoachId ?? null,
        coachName: b.winnerCoachName ?? null,
      });
    }
  }
  return out;
}
