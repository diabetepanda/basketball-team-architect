/**
 * 樂透與選秀順位模組（階段 6 第二波）
 * ============================================================
 * - 樂透：例行賽結束後，沒進季後賽的 14 隊參加，抽前 4 順位。
 *   狀元機率表照現行 NBA（2019 年扁平化後沿用至今；查核 2026-12-09：
 *   Hoops Rumors Glossary、Sports Illustrated、Athlon 三家一致，
 *   見 BALANCE.draft.lotteryOdds）。抽籤為「依機率加權、不放回」逐一抽出
 *   前 4 順位（第 1 順位直接用機率表抽，故 10 萬次模擬的狀元機率與機率表
 *   一致）；戰績相同者平分該段順位的組合數（NBA 規則：兩隊並列第 4 差者
 *   各 115 組＝11.5%，見 Hoops Rumors Glossary）。
 * - 樂透結果含逐一揭曉順序（第 14 順位 → 第 1 順位），供介面渲染。
 * - 選秀順位：前 14 順位由樂透決定；15–30 順位照戰績（分區決賽 4 隊取
 *   最後 4 順位、冠軍最後一名，見 buildDraftOrder）；31–60 順位照戰績
 *   （全聯盟由差到好，季後賽成績只作同戰績決勝）。
 * - 選秀權持有者：結算後（settleDraftPicksForSeason，draftOpen 模式）
 *   依選秀權物件判定；無對應物件者（保護順延退回舊做法時）由原屬球隊持有；
 *   聯盟沒收者該順位跳過（forfeited）。
 */
import { BALANCE } from '../config.ts';
import type { DraftLotteryResult, DraftSlot, League } from '../types.ts';
import { computeStandings, rankConference } from './standings.ts';
import { draftPickList } from './trade.ts';
import { createRng, hashSeed } from './rng.ts';
import type { Rng } from './rng.ts';

/** 樂透隊伍（戰績最差在前）：隊伍 id、勝、敗。 */
export interface LotteryTeamSeed {
  teamId: string;
  wins: number;
  losses: number;
}

/**
 * 樂透參賽隊伍（14 隊，戰績由差到好）：
 * - 首選最近一季 SeasonHistory 的季後賽結果（playIn／missedPlayoffs 者參賽，
 *   含附加賽淘汰者——真實 NBA 亦同）；
 * - 無 SeasonHistory 時退回戰績排名：各聯盟第 9–15 名（未進季後賽者）。
 * 戰績相同者以 teamId 排序（確定性；組合數平分在 drawLottery 處理）。
 */
export function lotteryTeams(league: League): LotteryTeamSeed[] {
  const lastHistory = (league.seasonHistory ?? []).at(-1);
  if (lastHistory) {
    const byId = new Map(lastHistory.teamRecords.map((r) => [r.teamId, r]));
    const teams = league.teams
      .filter((t) => {
        const rec = byId.get(t.id);
        return rec !== undefined && (rec.playoffResult === 'missedPlayoffs' || rec.playoffResult === 'playIn');
      })
      .map((t) => {
        const rec = byId.get(t.id)!;
        return { teamId: t.id, wins: rec.wins, losses: rec.losses };
      });
    if (teams.length === 14) {
      return sortLotterySeeds(teams);
    }
    // SeasonHistory 不完整（少於 14 隊）時退回戰績排名，避免半套名單。
  }
  const standings = computeStandings(
    league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar),
    league.teams.map((t) => t.id),
  );
  const ranked = rankConference(
    standings,
    league.games.filter((g) => !g.isPlayoff && !g.isPlayIn && !g.isAllStar),
    league.teams.map((t) => ({ id: t.id, conference: t.conference, division: t.division })),
  );
  const seeds = ranked
    .filter((r) => r.seed > 8)
    .map((r) => ({ teamId: r.teamId, wins: r.wins, losses: r.losses }));
  return sortLotterySeeds(seeds);
}

function sortLotterySeeds(seeds: LotteryTeamSeed[]): LotteryTeamSeed[] {
  return [...seeds].sort(
    (a, b) =>
      a.wins - b.wins ||
      b.losses - a.losses ||
      (a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0),
  );
}

/**
 * 戰績相同者平分該段順位的組合數（NBA 規則）：
 * 例：兩隊並列第 4 差（125＋105 組），各得 115 組＝11.5%；
 * 三隊並列第 1–3 差（140×3），各得 140 組（本來就相同）。
 * 回傳每隊的組合數（總和恆為 1000）與狀元機率（%）。
 */
export function lotteryCombinations(seeds: readonly LotteryTeamSeed[]): Array<{ teamId: string; combinations: number; oddsPct: number }> {
  const odds = BALANCE.draft.lotteryOdds;
  const out: Array<{ teamId: string; combinations: number; oddsPct: number }> = [];
  let i = 0;
  while (i < seeds.length) {
    let j = i + 1;
    while (
      j < seeds.length &&
      seeds[j]!.wins === seeds[i]!.wins &&
      seeds[j]!.losses === seeds[i]!.losses
    ) {
      j += 1;
    }
    const group = seeds.slice(i, j);
    const combos = group.reduce((sum, _, k) => sum + (odds[i + k] as number) * 10, 0);
    const each = combos / group.length;
    for (const s of group) {
      // 組合數以 10 為單位＝1%（140 組＝14%）；平分後可能有小數（例：115 組＝11.5%）。
      out.push({ teamId: s.teamId, combinations: each, oddsPct: Math.round(each) / 10 });
    }
    i = j;
  }
  return out;
}

/**
 * 樂透抽籤：依機率加權、不放回，逐一抽出前 4 順位；其餘 10 隊照戰績排序。
 * 回傳完整結果（每隊 seed／組合數／機率／抽中順位／最終順位＋逐一揭曉順序）。
 * 抽籤只用傳入的 Rng，同一種子結果完全相同。
 */
export function drawLottery(
  league: League,
  rng: Rng,
  opts: { year?: number; date?: string } = {},
): DraftLotteryResult {
  const seeds = lotteryTeams(league);
  if (seeds.length !== 14) {
    throw new Error(`樂透參賽隊伍應為 14 隊，實際 ${seeds.length} 隊（請確認 SeasonHistory 或戰績資料完整）`);
  }
  const combos = lotteryCombinations(seeds);
  const comboByTeam = new Map(combos.map((c) => [c.teamId, c]));
  const remaining = [...seeds];
  const drawn: string[] = [];
  const topN = BALANCE.draft.lotteryTopPicksDrawn;
  for (let draw = 0; draw < topN; draw++) {
    const total = remaining.reduce((s, t) => s + (comboByTeam.get(t.teamId)?.combinations ?? 0), 0);
    let roll = rng.next() * total;
    let picked = remaining[remaining.length - 1]!;
    for (const t of remaining) {
      roll -= comboByTeam.get(t.teamId)?.combinations ?? 0;
      if (roll <= 0) {
        picked = t;
        break;
      }
    }
    drawn.push(picked.teamId);
    remaining.splice(remaining.indexOf(picked), 1);
  }
  // 最終順位：前 4 為抽籤結果，其餘照戰績（最差在前）。
  const finalOrder = [...drawn, ...remaining.map((t) => t.teamId)];
  const entries = seeds.map((s, idx) => {
    const c = comboByTeam.get(s.teamId)!;
    const drawnIdx = drawn.indexOf(s.teamId);
    return {
      teamId: s.teamId,
      seed: idx + 1,
      wins: s.wins,
      losses: s.losses,
      oddsPct: c.oddsPct,
      combinations: c.combinations,
      drawnPick: drawnIdx === -1 ? null : drawnIdx + 1,
      finalPick: finalOrder.indexOf(s.teamId) + 1,
    };
  });
  // 逐一揭曉順序：第 14 順位 → 第 1 順位（先揭曉未抽中的名次，最後揭曉前 4 名）。
  const revealOrder = [...finalOrder].reverse();
  return {
    year: opts.year ?? league.currentSeason + 1,
    date: opts.date ?? league.season.currentDate,
    entries,
    topFour: [...drawn],
    revealOrder,
  };
}

/** 季後賽成績分級（選秀順位 15–30 用）：冠軍最末、亞軍次末、分區決賽再前。 */
export function playoffTierOf(league: League, teamId: string): number {
  const last = (league.seasonHistory ?? []).at(-1);
  const rec = last?.teamRecords.find((r) => r.teamId === teamId);
  if (!rec) return 0;
  switch (rec.playoffResult) {
    case 'champion': return 4;
    case 'runnerUp': return 3;
    case 'conferenceFinals': return 2;
    case 'semifinals': return 1;
    default: return 0;
  }
}

/**
 * 完整選秀順位（1–60，原屬球隊 id 陣列）：
 * - 1–14：樂透結果。
 * - 15–30：未進樂透的球隊照戰績由差到好；分區決賽 4 隊取最後 4 順位
 *   （其中冠軍最後一名、亞軍倒數第二名），其餘照戰績。
 * - 31–60：全部球隊照戰績由差到好；戰績相同時以季後賽成績決勝
 *   （走得越遠越後面），再以 teamId 排序（確定性；同戰績抽籤由呼叫端
 *   以 rng 預先打散——見 buildDraftOrder 的 tiebreak 參數）。
 * 戰績以最近一季 SeasonHistory 為準，無紀錄時退回 league 戰績快取。
 */
export function buildDraftOrder(
  league: League,
  lottery: DraftLotteryResult,
  rng?: Rng,
): { round1: string[]; round2: string[]; slotByTeam: { round1: Map<string, number>; round2: Map<string, number> } } {
  const last = (league.seasonHistory ?? []).at(-1);
  const recordByTeam = new Map<string, { wins: number; losses: number }>();
  if (last) {
    for (const r of last.teamRecords) recordByTeam.set(r.teamId, { wins: r.wins, losses: r.losses });
  } else {
    for (const t of league.teams) {
      const s = league.season.standings?.[t.id];
      recordByTeam.set(t.id, { wins: s ? s.wins : t.wins, losses: s ? s.losses : t.losses });
    }
  }
  const recordOf = (teamId: string): { wins: number; losses: number } =>
    recordByTeam.get(teamId) ?? { wins: 0, losses: 0 };
  /** 同戰績決勝：季後賽分級（越高越後面）→ teamId；rng 有傳時先以
   * 雜湊種子打散同戰績者（戰績相同時的抽籤決定，見任務一）。 */
  const tiebreakKey = (teamId: string): number =>
    rng ? createRng(hashSeed(`draft-tiebreak:${lottery.year}:${teamId}`)).next() : 0;
  const byRecord = (a: string, b: string): number => {
    const ra = recordOf(a);
    const rb = recordOf(b);
    if (ra.wins !== rb.wins) return ra.wins - rb.wins;
    if (ra.losses !== rb.losses) return rb.losses - ra.losses;
    const ta = playoffTierOf(league, a);
    const tb = playoffTierOf(league, b);
    if (ta !== tb) return ta - tb;
    if (rng) return tiebreakKey(a) - tiebreakKey(b);
    return a < b ? -1 : a > b ? 1 : 0;
  };

  const lotteryOrder = lottery.entries
    .slice()
    .sort((a, b) => a.finalPick - b.finalPick)
    .map((e) => e.teamId);
  const lotterySet = new Set(lotteryOrder);
  const nonLottery = league.teams.map((t) => t.id).filter((id) => !lotterySet.has(id));
  // 15–30：分區決賽 4 隊最後，其餘照戰績；冠軍最後、亞軍倒數第二。
  const finalists = nonLottery.filter((id) => playoffTierOf(league, id) >= 2).sort(byRecord);
  const rest = nonLottery.filter((id) => playoffTierOf(league, id) < 2).sort(byRecord);
  const champion = finalists.find((id) => playoffTierOf(league, id) === 4);
  const runnerUp = finalists.find((id) => playoffTierOf(league, id) === 3);
  const otherFinalists = finalists.filter((id) => id !== champion && id !== runnerUp);
  const tail: string[] = [...otherFinalists];
  if (runnerUp) tail.push(runnerUp);
  if (champion) tail.push(champion);
  const round1 = [...lotteryOrder, ...rest, ...tail];

  // 31–60：全部球隊照戰績由差到好（季後賽成績只作同戰績決勝）。
  const round2 = league.teams.map((t) => t.id).sort(byRecord);

  const slotByTeam = {
    round1: new Map(round1.map((id, i) => [id, i + 1] as [string, number])),
    round2: new Map(round2.map((id, i) => [id, 31 + i] as [string, number])),
  };
  return { round1, round2, slotByTeam };
}

/**
 * 選秀順位持有者（樂透＋結算後呼叫）：
 * 對每個順位，找該年該輪原屬球隊的選秀權物件（status held／conveyed）：
 * - 有 'conveyed' 者 → 持有者為 currentTeamId（已移交給受讓球隊）。
 * - 有 'held' 者 → 持有者為 currentTeamId（自家選秀權或互換池持有者）；
 *   保護觸發合併後留在原屬球隊手上者亦為 held（currentTeamId 已回到原屬球隊）。
 * - 多張候選時（舊存檔順延複製的重複物件）：優先有 owedTeamId 者
 *   （債權物件即為該順位的實質選秀權），其餘列為 duplicates 供報告。
 * - 無對應物件者（保護順延退回舊做法、物件移到下一年）→ 原屬球隊持有。
 * - 'forfeited' 者（聯盟沒收）→ forfeited=true，該順位跳過不選。
 * 順位 1–30 用 round1 順序、31–60 用 round2 順序。
 */
export function buildDraftSlots(
  league: League,
  draftYear: number,
  order: { round1: string[]; round2: string[] },
): { slots: DraftSlot[]; duplicates: Array<{ pick: number; pickIds: string[] }> } {
  const picks = draftPickList(league);
  const slots: DraftSlot[] = [];
  const duplicates: Array<{ pick: number; pickIds: string[] }> = [];
  const allSlots = [...order.round1, ...order.round2];
  for (let i = 0; i < allSlots.length; i++) {
    const pickNo = i + 1;
    const round = (pickNo <= 30 ? 1 : 2) as 1 | 2;
    const originalTeamId = allSlots[i] as string;
    const candidates = picks.filter(
      (p) =>
        p.originalTeamId === originalTeamId &&
        p.season === draftYear &&
        p.round === round &&
        (p.status === 'held' || p.status === 'conveyed'),
    );
    const forfeited = picks.some(
      (p) =>
        p.originalTeamId === originalTeamId &&
        p.season === draftYear &&
        p.round === round &&
        p.status === 'forfeited',
    );
    if (forfeited) {
      slots.push({ pick: pickNo, round, originalTeamId, holderTeamId: originalTeamId, pickId: null, forfeited: true });
      continue;
    }
    if (candidates.length === 0) {
      // 無對應物件（保護順延退回舊做法、物件移到下一年；或研究缺口）：
      // 該順位由原屬球隊持有。
      slots.push({ pick: pickNo, round, originalTeamId, holderTeamId: originalTeamId, pickId: null, forfeited: false });
      continue;
    }
    // 候選排序：conveyed 優先（已移交，持有者明確）→ 有債權者（實質選秀權）
    // → 其餘 held（自家／互換池持有者）。
    const sorted = [...candidates].sort((a, b) => {
      const rank = (p: (typeof candidates)[number]): number =>
        p.status === 'conveyed' ? 0 : p.owedTeamId ? 1 : 2;
      return rank(a) - rank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    const chosen = sorted[0]!;
    if (sorted.length > 1) {
      duplicates.push({ pick: pickNo, pickIds: sorted.map((p) => p.id) });
    }
    slots.push({
      pick: pickNo,
      round,
      originalTeamId,
      holderTeamId: chosen.currentTeamId,
      pickId: chosen.id,
      forfeited: false,
    });
  }
  return { slots, duplicates };
}

/** 樂透機率表（供測試與介面讀取；與 BALANCE.draft.lotteryOdds 同一組數字）。 */
export function lotteryOddsTable(): readonly number[] {
  return BALANCE.draft.lotteryOdds;
}
