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
 *   揭曉前玩家可見資料不得含樂透順位：介面一律走 publicLotteryView／
 *   publicDraftSlotsView（見下方「揭曉閘門」），不得直接讀 league.draftLottery。
 * - 樂透 RNG 必須獨立：呼叫端（runDraftPhase）以 createLotteryRng 從串流取
 *   一個整數重開種子再抽，不得直接用生成選秀班後的那條串流抽。
 *   原因（2026-12-09 查核，階段 6 修正回合）：10 季連跑的樂透全落在
 *   「選秀班生成後固定串流位置」，10 個狀元種子為 3、8、10、7、9、8、
 *   3、7、8、2——#7–#10 合計 7 次（機率表僅 21%，10 次中 ≥7 次的機率
 *   約 0.12%）。drawLottery 本身無偏（10 萬次模擬與機率表誤差 <0.5pp；
 *   換一組種子 11–20／21–30／101–110 同路徑亦正常），戰績排序與種子編號
 *   亦無反向（以固定戰績聯盟重跑實跑路徑，10 季狀元種子 9/10 與報告
 *   逐季相同，證實結果由 RNG 串流位置決定、與戰績無關）。此為小樣本
 *   凍結在固定串流佈局上的極端值，非機率表錯誤，故不調數字、不動機率表，
 *   只切斷耦合：重開種子後同組種子狀元種子為 5、10、4、4、13、7、2、4、
 *   6、4（#7–#10 僅 2 次），其餘種子組亦正常。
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

/**
 * 樂透專用 RNG（階段 6 修正回合）：
 * 以傳入串流的一個整數（1–2^31−1）重開種子，回傳全新的 RNG。
 * 樂透第 1 抽改由這條新串流的第一個值決定，不再是「選秀班生成後那條
 * 串流的下一個值」——切斷樂透與選秀班生成的串流位置耦合（見模組頂部說明）。
 * 確定性：同一傳入串流 → 同一新種子 → 同一樂透結果。
 */
export function createLotteryRng(rng: Rng): Rng {
  return createRng(rng.nextInt(1, 2147483647));
}

/**
 * 第 1–4 順位的理論機率（%，每列為一種子、每欄為一順位）：
 * 加權不放回逐一抽籤的精確值——以機率表列舉全部有序抽籤組合算出，
 * 不含任何模擬誤差。測試與校準腳本以此為比對基準。
 */
export function expectedLotteryPickProbabilities(): number[][] {
  const odds = lotteryOddsTable().map((o) => o / 100);
  const out: number[][] = odds.map(() => [0, 0, 0, 0]);
  for (let a = 0; a < 14; a++) {
    for (let b = 0; b < 14; b++) {
      if (b === a) continue;
      for (let c = 0; c < 14; c++) {
        if (c === a || c === b) continue;
        for (let d = 0; d < 14; d++) {
          if (d === a || d === b || d === c) continue;
          const p =
            odds[a]! *
            (odds[b]! / (1 - odds[a]!)) *
            (odds[c]! / (1 - odds[a]! - odds[b]!)) *
            (odds[d]! / (1 - odds[a]! - odds[b]! - odds[c]!));
          out[a]![0] += p;
          out[b]![1] += p;
          out[c]![2] += p;
          out[d]![3] += p;
        }
      }
    }
  }
  return out.map((row) => row.map((p) => p * 100));
}

// ------------------------------------------------------------------ 揭曉閘門
// 樂透抽完到選秀開始前（getDraftProgress 的 'lottery' 階段），玩家可見資料
// 不得含樂透順位。league.draftLottery 是內部完整結果，介面不得直接讀它；
// 一律走 publicLotteryView（樂透頁）與 publicDraftSlotsView（選秀順位總覽）。
// 揭曉進度存在 league.lotteryReveal（舊存檔缺失時視為未揭曉；該年選秀已歸檔
// 進 draftHistory 者視為已全部揭曉——選秀本身即已公開順位）。

/** 該年樂透已揭曉的順位數（0–14；無樂透紀錄時為 0）。 */
export function lotteryRevealCount(league: League, year?: number): number {
  const lottery = league.draftLottery;
  if (!lottery) return 0;
  const y = year ?? lottery.year;
  if (lottery.year !== y) return 0;
  if ((league.draftHistory ?? []).some((d) => d.year === y)) return 14;
  const rec = league.lotteryReveal;
  if (!rec || rec.year !== y) return 0;
  return Math.max(0, Math.min(14, Math.floor(rec.revealedCount)));
}

/** 該年樂透是否已全部揭曉。 */
export function isLotteryFullyRevealed(league: League, year?: number): boolean {
  return lotteryRevealCount(league, year) >= 14;
}

/** 已揭曉的順位集合（揭曉順序為第 14 順位 → 第 1 順位）。 */
export function revealedLotteryPicks(league: League, year?: number): Set<number> {
  const n = lotteryRevealCount(league, year);
  const out = new Set<number>();
  for (let k = 0; k < n; k++) out.add(14 - k);
  return out;
}

/**
 * 揭曉下一個順位（第 14 順位起逐一往上）：回傳本次揭曉的順位與球隊，
 * 無樂透或已揭完時回傳 null（不改狀態）。介面每次按「揭曉」呼叫一次。
 */
export function revealLotteryNext(league: League): { pick: number; teamId: string; revealedCount: number } | null {
  const lottery = league.draftLottery;
  if (!lottery) return null;
  const n = lotteryRevealCount(league, lottery.year);
  if (n >= 14) return null;
  const pick = 14 - n;
  const entry = lottery.entries.find((e) => e.finalPick === pick);
  if (!entry) return null;
  league.lotteryReveal = { year: lottery.year, revealedCount: n + 1 };
  return { pick, teamId: entry.teamId, revealedCount: n + 1 };
}

/** 一次揭曉全部（快轉／自動流程用；無樂透時不做任何事）。 */
export function revealLotteryAll(league: League): void {
  const lottery = league.draftLottery;
  if (!lottery) return;
  league.lotteryReveal = { year: lottery.year, revealedCount: 14 };
}

/** 玩家可見的樂透條目：未揭曉順位的 finalPick／drawnPick 一律為 null。 */
export interface PublicLotteryEntry {
  teamId: string;
  seed: number;
  wins: number;
  losses: number;
  oddsPct: number;
  combinations: number;
  drawnPick: number | null;
  finalPick: number | null;
  revealed: boolean;
}

export interface PublicLotteryView {
  year: number;
  date: string;
  revealedCount: number;
  fullyRevealed: boolean;
  /** 已揭曉球隊（依揭曉順序，即第 14 順位 → 第 1 順位）。 */
  revealedTeamIds: string[];
  entries: PublicLotteryEntry[];
}

/** 玩家可見的樂透結果（無樂透紀錄時回傳 null）。 */
export function publicLotteryView(league: League): PublicLotteryView | null {
  const lottery = league.draftLottery;
  if (!lottery) return null;
  const revealed = revealedLotteryPicks(league, lottery.year);
  const n = lotteryRevealCount(league, lottery.year);
  return {
    year: lottery.year,
    date: lottery.date,
    revealedCount: n,
    fullyRevealed: n >= 14,
    revealedTeamIds: lottery.revealOrder.slice(0, n),
    entries: lottery.entries.map((e) => ({
      teamId: e.teamId,
      seed: e.seed,
      wins: e.wins,
      losses: e.losses,
      oddsPct: e.oddsPct,
      combinations: e.combinations,
      drawnPick: revealed.has(e.finalPick) ? e.drawnPick : null,
      finalPick: revealed.has(e.finalPick) ? e.finalPick : null,
      revealed: revealed.has(e.finalPick),
    })),
  };
}

/** 玩家可見的選秀順位總覽條目：樂透順位（1–14）未揭曉前球隊一律遮蔽。 */
export interface PublicDraftSlot {
  pick: number;
  round: 1 | 2;
  originalTeamId: string | null;
  holderTeamId: string | null;
  pickId: string | null;
  forfeited: boolean;
  /** true＝樂透順位待揭曉（球隊已遮蔽）；false＝順位已公開。 */
  masked: boolean;
}

/**
 * 玩家可見的選秀順位總覽（slots 為 buildDraftSlots 的輸出）：
 * 樂透順位 1–14 在全部揭曉前只顯示順位號，originalTeamId／holderTeamId／
 * pickId 皆為 null；15–60 順位（由戰績決定，與樂透無關）照常顯示。
 * 沒收旗標不洩漏球隊，照常顯示。
 */
export function publicDraftSlotsView(league: League, draftYear: number, slots: DraftSlot[]): PublicDraftSlot[] {
  const fullyRevealed = isLotteryFullyRevealed(league, draftYear);
  return slots.map((s) => {
    if (s.pick <= 14 && !fullyRevealed) {
      return {
        pick: s.pick,
        round: s.round,
        originalTeamId: null,
        holderTeamId: null,
        pickId: null,
        forfeited: s.forfeited,
        masked: true,
      };
    }
    return {
      pick: s.pick,
      round: s.round,
      originalTeamId: s.originalTeamId,
      holderTeamId: s.holderTeamId,
      pickId: s.pickId,
      forfeited: s.forfeited,
      masked: false,
    };
  });
}
