/**
 * 例行賽賽程產生與驗證（階段 2）
 * ============================================================
 * 對戰分配（每隊 82 場）：
 * - 同分區 4 隊各 4 場（16 場）
 * - 同聯盟其他分區 10 隊：6 隊各 4 場、4 隊各 3 場（36 場），
 *   「打 4 場」的配對對稱，且每隊恰好 6 個 4 場對手
 * - 另一聯盟 15 隊各 2 場（30 場）
 * 主客分配：
 * - 4 場系列各 2 主 2 客；3 場系列 2 主 1 客（同一對戰組合兩隊互補，
 *   且每隊在 4 個 3 場對手中恰好 2 個拿 2 主場、2 個拿 1 主場）；
 *   2 場系列各 1 主 1 客。每隊主場 41、客場 41。
 * 日期：
 * - 從 seasonStart 到 seasonEnd 逐日排，每天 0–12 場；
 * - 明星賽週空檔（allStarBreakStart～allStarBreakEnd）一場都不排；
 * - 每隊不能連三天出賽；
 * - 每隊背靠背次數落在 backToBackTargetMin～Max（12–16）。
 * 背靠背定義：同一隊在連續兩個曆日都有出賽，計 1 次。
 *
 * 做法：先建對戰組合表（誰對誰打幾場、誰主場幾次），再逐日貪心填入，
 * 每天優先排「非打不可（再不打就排不下）」與「背靠背未達標」的球隊，
 * 最後用 validateSchedule 檢查；不合格就用 rng 重排（有限次重試）。
 * 亂數只用傳入的 Rng，同一種子產生的賽程完全相同。
 */
import { BALANCE, TEAMS_META } from '../config.ts';
import type { Contract, Game, League, Season } from '../types.ts';
import type { Rng } from './rng.ts';

// ------------------------------------------------------------------ 日期工具（UTC，避免時區問題）
function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

function addDays(dt: Date, n: number): Date {
  const c = new Date(dt.getTime());
  c.setUTCDate(c.getUTCDate() + n);
  return c;
}

/** 把 YYYY-MM-DD 日期平移 n 年（月／日不變；本專案的賽季日期皆不在 2/29，無閏日問題） */
function shiftYear(dateStr: string, years: number): string {
  const dt = parseDate(dateStr);
  dt.setUTCFullYear(dt.getUTCFullYear() + years);
  return formatDate(dt);
}

/** 某開季年的賽季日期（階段 3 換季用，見 src/lib/rollover.ts）：
 * BALANCE.schedule 的日期是 2026-27 賽季的基準值，之後賽季整體平移
 * （year − 2026）年，月／日與星期結構不變（開幕日、交易截止日、明星賽週、
 * 例行賽最後一天皆同步平移）。2026 年回傳值與 BALANCE 完全一致。 */
export interface ScheduleDates {
  seasonStart: string;
  seasonEnd: string;
  tradeDeadline: string;
  allStarBreakStart: string;
  allStarBreakEnd: string;
}

export function scheduleDatesForYear(year: number): ScheduleDates {
  const s = BALANCE.schedule;
  const shift = year - BALANCE.season.startYear;
  if (shift === 0) {
    return {
      seasonStart: s.seasonStart,
      seasonEnd: s.seasonEnd,
      tradeDeadline: s.tradeDeadline,
      allStarBreakStart: s.allStarBreakStart,
      allStarBreakEnd: s.allStarBreakEnd,
    };
  }
  return {
    seasonStart: shiftYear(s.seasonStart, shift),
    seasonEnd: shiftYear(s.seasonEnd, shift),
    tradeDeadline: shiftYear(s.tradeDeadline, shift),
    allStarBreakStart: shiftYear(s.allStarBreakStart, shift),
    allStarBreakEnd: shiftYear(s.allStarBreakEnd, shift),
  };
}

/** 開季年 → 賽季標籤（例：2026 → '2026-27'，2027 → '2027-28'）。
 * 合約欄／Season.id 等顯示用標籤一律由此產生，不得寫死年份
 * （見 runSeason.ts buildLeagueFromRoster、rollover.ts rolloverSeason）。 */
export function seasonIdForYear(year: number): string {
  return `${year}-${String(year + 1).slice(-2)}`;
}

/**
 * 換季前階段（階段 6 前置修復，唯一權威）：
 * 頒獎與休賽期各子階段（offseason／draft／freeAgency／summerLeague）——
 * 此時 league.currentSeason 仍指剛結束的賽季，換季（rollover）尚未發生。
 * 換季後 phase 為 'preseason'，currentSeason 已是新賽季，不在此列。
 * seasonFlow.ts 的 derivePhase 亦把 draft／freeAgency／summerLeague
 * 歸為 offseason 階段，與此處一致。
 */
export const PRE_ROLLOVER_PHASES: ReadonlySet<Season['phase']> = new Set([
  'awards', 'offseason', 'draft', 'freeAgency', 'summerLeague',
]);

/**
 * 新簽合約首年所屬賽季（開季年）——階段 6 前置修復的唯一權威，
 * 談判視窗標題、自由球員報價列、新簽合約薪資列皆以此為準：
 * - 換季前階段（PRE_ROLLOVER_PHASES）：currentSeason 仍指剛結束的賽季，
 *   例：2028 年休賽期 currentSeason=2027，新簽合約首年為即將開始的
 *   2028-29 賽季 → 回傳 currentSeason + 1。
 * - 其餘階段（含換季後 preseason、例行賽）：當季簽約首年即當季
 *   → 回傳 currentSeason。
 * 原則與薪資表頁一致：標籤寫的是「這筆錢屬於哪個賽季」
 * （salaryByYear[0] 的賽季），不是「帳本現在開在哪一年」——
 * 休賽期新簽合約的 salaryByYear[0] 是下季年薪（rollover 換季時
 * 不遞減此類合約，見 contractStartsNextSeason），故首年標籤為下季；
 * 既有合約的 salaryByYear[0] 仍是剛結束賽季的年薪，標籤維持當季
 * （見 personnelUtil.contractSalaryRows／contractFirstSeasonYear）。
 */
export function upcomingSeasonYear(league: League): number {
  return PRE_ROLLOVER_PHASES.has(league.season.phase)
    ? league.currentSeason + 1
    : league.currentSeason;
}

/** 新簽合約首年所屬賽季標籤（例：2028 年休賽期 → '2028-29'）。 */
export function upcomingSeasonLabel(league: League): string {
  return seasonIdForYear(upcomingSeasonYear(league));
}

/**
 * 合約是否在剛結束的賽季「之後」才簽（第一年是下個賽季，換季時不得遞減）：
 * signedOn 在該季例行賽結束日當天或之後者皆是。匯入合約 signedOn 為 null、
 * 季中簽約 signedOn 在結束日前者皆為 false（照舊遞減）。
 * 判定用「>= 結束日」而非「> 結束日」：UI 流程的休賽期簽約日即為季末當日
 * （currentDate 停在賽季結束日），用「>」會漏掉整批休賽期簽約。
 * 本函式為 rollover.ts 與 personnelUtil.contractFirstSeasonYear 共用的
 * 唯一規則：標籤與換季遞減不得各說各話。
 */
export function contractStartsNextSeason(contract: Contract, fromSeason: number): boolean {
  if (typeof contract.signedOn !== 'string' || contract.signedOn.length === 0) return false;
  return contract.signedOn >= scheduleDatesForYear(fromSeason).seasonEnd;
}

/** 日期字串轉天數（以 UTC 午夜計），方便算連續出賽 */
function dayNumber(dateStr: string): number {
  return Math.floor(parseDate(dateStr).getTime() / 86_400_000);
}

// ------------------------------------------------------------------ 不連三天出賽＋背靠背預算：剩餘天數內最多能打幾場
// F_d(s, k)：接下來 d 天、賽前已連打 s 天（0/1/2）、還剩 k 次背靠背額度時，最多能打的場數。
// 遞迴：F_d(s, k) = max(今天休息 → F_{d-1}(0, k)，
//                      今天出賽 → 1 + F_{d-1}(s+1, k − (s ≥ 1 ? 1 : 0)))，
// s = 2 時只能休息；s ≥ 1 且 k = 0 時不能出賽（會超出背靠背上限）。
// 預先算好整張表，排程時直接查表；不把背靠背預算算進去會高估可排場數，
// 球隊拖到季末才發現排不下（實測失敗主因）。
const MAX_TABLE_DAYS = 400;
const B2B_BUDGET_MAX = BALANCE.schedule.backToBackTargetMax;
const maxGamesTable: number[][][] = [];
{
  // table[d][s][k]
  let cur: number[][] = [
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ];
  maxGamesTable.push(cur.map(row => [...row]));
  for (let d = 1; d <= MAX_TABLE_DAYS; d++) {
    const prev = cur;
    const next: number[][] = [[], [], []];
    for (let s = 0; s <= 2; s++) {
      for (let k = 0; k <= B2B_BUDGET_MAX; k++) {
        const rest = prev[0][k];
        let play = -Infinity;
        if (s < 2) {
          const cost = s >= 1 ? 1 : 0;
          if (k >= cost) play = 1 + prev[s + 1][k - cost];
        }
        next[s][k] = Math.max(rest, play);
      }
    }
    cur = next;
    maxGamesTable.push(cur.map(row => [...row]));
  }
}

function maxGamesFrom(streak: number, days: number, b2bBudget: number): number {
  const d = Math.min(Math.max(days, 0), MAX_TABLE_DAYS);
  const s = Math.min(streak, 2);
  const k = Math.min(Math.max(b2bBudget, 0), B2B_BUDGET_MAX);
  return maxGamesTable[d][s][k];
}

// ------------------------------------------------------------------ 對戰組合表
interface Matchup {
  a: string;
  b: string;
  total: number;
  homeA: number;
  homeB: number;
  remaining: number;
  remHomeA: number;
  remHomeB: number;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * 建立對戰組合表。
 * 同聯盟跨分區的 4 場／3 場分配：兩個分區之間用「循環偏移」建 3-正則二分圖——
 * 任取 3 個不同偏移量，x_i 對 y_{i+偏移} 打 4 場，其餘 2 個偏移打 3 場。
 * 這保證每隊對另一分區恰好 3 個 4 場對手、2 個 3 場對手，且配對對稱。
 * 3 場系列主客：第一個剩餘偏移由前一分區的球隊拿 2 主場，第二個由後一分區拿 2 主場，
 * 每隊對每個分區各拿 1 次 2 主場、1 次 1 主場，兩分區合計恰好 2 次 2 主場。
 */
function buildMatchups(rng: Rng): Map<string, Matchup> {
  const map = new Map<string, Matchup>();
  const add = (a: string, b: string, total: number, homeA: number, homeB: number): void => {
    map.set(pairKey(a, b), { a, b, total, homeA, homeB, remaining: total, remHomeA: homeA, remHomeB: homeB });
  };

  const byDivision = new Map<string, string[]>();
  for (const t of TEAMS_META) {
    const list = byDivision.get(t.division) ?? [];
    list.push(t.id);
    byDivision.set(t.division, list);
  }
  const conferences = ['East', 'West'] as const;

  for (const conf of conferences) {
    const divisions = TEAMS_META.filter(t => t.conference === conf).map(t => t.division);
    const uniqueDivisions = [...new Set(divisions)];
    // 同分區：每對打 4 場，各 2 主場
    for (const div of uniqueDivisions) {
      const teams = byDivision.get(div) ?? [];
      for (let i = 0; i < teams.length; i++) {
        for (let j = i + 1; j < teams.length; j++) {
          add(teams[i], teams[j], 4, 2, 2);
        }
      }
    }
    // 同聯盟其他分區：每對分區之間，3 個偏移打 4 場、2 個偏移打 3 場
    for (let di = 0; di < uniqueDivisions.length; di++) {
      for (let dj = di + 1; dj < uniqueDivisions.length; dj++) {
        const divA = byDivision.get(uniqueDivisions[di]) ?? [];
        const divB = byDivision.get(uniqueDivisions[dj]) ?? [];
        const offsets = rng.shuffle([0, 1, 2, 3, 4]);
        const fourOffsets = new Set(offsets.slice(0, 3));
        const threeOffsets = offsets.slice(3); // [d, e]：d 由 divA 拿 2 主場，e 由 divB 拿 2 主場
        for (let i = 0; i < divA.length; i++) {
          for (let j = 0; j < divB.length; j++) {
            const off = (((j - i) % 5) + 5) % 5;
            if (fourOffsets.has(off)) {
              add(divA[i], divB[j], 4, 2, 2);
            } else if (off === threeOffsets[0]) {
              add(divA[i], divB[j], 3, 2, 1);
            } else {
              add(divA[i], divB[j], 3, 1, 2);
            }
          }
        }
      }
    }
  }

  // 另一聯盟：每對打 2 場，各 1 主場
  const east = TEAMS_META.filter(t => t.conference === 'East').map(t => t.id);
  const west = TEAMS_META.filter(t => t.conference === 'West').map(t => t.id);
  for (const a of east) {
    for (const b of west) {
      add(a, b, 2, 1, 1);
    }
  }
  return map;
}

/** 可排比賽的日期（排除明星賽週空檔）；年份由參數決定（階段 3 換季後賽季日期隨年份平移） */
function playableDates(year: number): Date[] {
  const s = scheduleDatesForYear(year);
  const start = parseDate(s.seasonStart);
  const end = parseDate(s.seasonEnd);
  const out: Date[] = [];
  for (let d = start; d.getTime() <= end.getTime(); d = addDays(d, 1)) {
    const ds = formatDate(d);
    if (ds >= s.allStarBreakStart && ds <= s.allStarBreakEnd) continue;
    out.push(d);
  }
  return out;
}

interface TeamState {
  remaining: number;
  b2b: number;
  b2bTarget: number;
  playedDays: Set<number>; // 已出賽的日期索引（以 playableDates 的下標計）
}

/** 嘗試產生一次賽程；排不出來或驗證不通過就回傳 null，讓呼叫端重試。 */
function tryGenerate(year: number, rng: Rng): Game[] | null {
  const matchups = buildMatchups(rng);
  const teamIds = TEAMS_META.map(t => t.id);
  const gamesPerTeam = BALANCE.season.regularSeasonGames;
  const b2bMin = BALANCE.schedule.backToBackTargetMin;
  const b2bMax = BALANCE.schedule.backToBackTargetMax;

  const state = new Map<string, TeamState>();
  for (const id of teamIds) {
    state.set(id, {
      remaining: gamesPerTeam,
      b2b: 0,
      b2bTarget: rng.nextInt(b2bMin, b2bMax),
      playedDays: new Set(),
    });
  }

  const dates = playableDates(year);
  const scheduled: Array<{ date: string; home: string; away: string }> = [];
  let gamesLeft = (teamIds.length * gamesPerTeam) / 2;

  for (let di = 0; di < dates.length; di++) {
    if (gamesLeft === 0) break;
    const daysLeft = dates.length - di;

    // 當天各隊狀態
    interface DayInfo {
      id: string;
      st: TeamState;
      streak: number; // 到昨天為止連打幾天
      playedYesterday: boolean;
      mustPlay: boolean; // 今天不打就排不下
      slack: number; // 還能再拖幾場（剩餘可排場數 − 剩餘場數）
      available: boolean;
    }
    const infos: DayInfo[] = [];
    let mustCount = 0;
    let availableCount = 0;
    for (const id of teamIds) {
      const st = state.get(id)!;
      let streak = 0;
      for (let k = di - 1; st.playedDays.has(k); k--) streak++;
      const playedYesterday = streak >= 1;
      // 背靠背剩餘額度（上限 − 已用）：可行性檢查必須扣掉它，否則會高估
      const b2bBudget = b2bMax - st.b2b;
      const restMax = maxGamesFrom(0, daysLeft - 1, b2bBudget);
      // 昨天打過且背靠背額度用完 → 今天不能出賽（出賽會再耗 1 次額度）
      const canPlayToday = streak < 2 && !(playedYesterday && b2bBudget <= 0);
      const playMax = canPlayToday
        ? 1 + maxGamesFrom(streak + 1, daysLeft - 1, b2bBudget - (playedYesterday ? 1 : 0))
        : -Infinity;
      const maxPossible = streak < 2 ? Math.max(playMax, restMax) : restMax;
      if (st.remaining > maxPossible) return null; // 已經排不下，這次嘗試失敗
      const mustPlay = st.remaining > restMax;
      if (mustPlay) mustCount++;
      const slack = maxPossible - st.remaining;
      const available = st.remaining > 0 && streak < 2;
      if (available) availableCount++;
      infos.push({ id, st, streak, playedYesterday, mustPlay, slack, available });
    }

    // 今天目標場數：跟上整體進度，但至少 cover 非打不可的球隊，最多 12 場
    let target = Math.round(gamesLeft / daysLeft + rng.nextFloat(-0.5, 0.5));
    target = Math.max(target, Math.ceil(mustCount / 2));
    target = Math.min(target, 12, Math.floor(availableCount / 2));
    if (target <= 0) continue;

    // 候選對戰組合，依分數排序後貪心挑
    interface Cand { a: string; b: string; score: number; m: Matchup }
    const cands: Cand[] = [];
    for (let i = 0; i < infos.length; i++) {
      for (let j = i + 1; j < infos.length; j++) {
        const A = infos[i];
        const B = infos[j];
        if (!A.available || !B.available) continue;
        const m = matchups.get(pairKey(A.id, B.id));
        if (!m || m.remaining <= 0) continue;
        let score = 0;
        let ok = true;
        for (const T of [A, B]) {
          if (T.playedYesterday) {
            if (T.st.b2b >= b2bMax) { ok = false; break; } // 背靠背已達上限，今天不能再連打
            if (T.st.b2b < T.st.b2bTarget) {
              // 按進度配速：背靠背次數應跟著已打場數等比成長，季初不一次燒光額度；
              // 超前配速就扣分（超越多扣越多），把額度留到季末才有容錯空間
              const played = gamesPerTeam - T.st.remaining;
              const expectedB2b = (T.st.b2bTarget * played) / gamesPerTeam;
              const excess = T.st.b2b - expectedB2b;
              if (excess <= 0) score += 10; // 落後配速：鼓勵連打
              else score -= 5 + 3 * excess;
              // 季末仍低於下限時加強，確保能補到 12 次
              if (daysLeft <= 30 && T.st.b2b < b2bMin) score += (b2bMin - T.st.b2b) * 5;
            } else {
              score -= 2; // 已達目標但未超上限：盡量別再連打
            }
          } else {
            score += 1; // 休息過的球隊優先
          }
          if (T.mustPlay) score += 1000;
          score += 20 / (T.slack + 1); // 剩餘場數越緊迫，分數越高
        }
        if (!ok) continue;
        // 剩餘對戰次數多的組合，季末優先清掉，避免最後湊不出對手
        score += m.remaining * (daysLeft <= 20 ? 3 : daysLeft <= 45 ? 1.5 : 0.2);
        score += rng.nextFloat(0, 4); // 抖動：讓每次重試走不同路線
        cands.push({ a: A.id, b: B.id, score, m });
      }
    }
    cands.sort((x, y) => y.score - x.score);

    const usedToday = new Set<string>();
    let picked = 0;
    for (const c of cands) {
      if (picked >= target) break;
      if (usedToday.has(c.a) || usedToday.has(c.b)) continue;
      const m = c.m;
      let home: string;
      if (m.remHomeA > 0 && m.remHomeB > 0) {
        home = rng.chance(0.5) ? m.a : m.b;
      } else if (m.remHomeA > 0) {
        home = m.a;
      } else if (m.remHomeB > 0) {
        home = m.b;
      } else {
        return null; // 對戰組合主客已排完卻還有場次（不應發生）
      }
      const away = home === m.a ? m.b : m.a;
      if (home === m.a) m.remHomeA--;
      else m.remHomeB--;
      m.remaining--;
      for (const teamId of [home, away]) {
        const st = state.get(teamId)!;
        const info = infos.find(x => x.id === teamId)!;
        if (info.playedYesterday) st.b2b++;
        st.remaining--;
        st.playedDays.add(di);
        usedToday.add(teamId);
      }
      scheduled.push({ date: formatDate(dates[di]), home, away });
      gamesLeft--;
      picked++;
    }
  }

  if (gamesLeft > 0) return null;

  const seasonLabel = seasonIdForYear(year);
  const games: Game[] = scheduled.map((g, idx) => ({
    id: `${seasonLabel}-${String(idx + 1).padStart(4, '0')}`,
    season: year,
    date: g.date,
    homeTeamId: g.home,
    awayTeamId: g.away,
    homeScore: null,
    awayScore: null,
    status: 'scheduled',
    isPlayoff: false,
    playoffRound: null,
    playoffGame: null,
    isPlayIn: false,
    isAllStar: false,
    boxScore: [],
    events: [],
    quarterScores: null,
    possessions: null,
  }));

  // 最後一道關：驗證不通過就整份重排
  if (validateSchedule(games).length > 0) return null;
  return games;
}

const MAX_ATTEMPTS = 60;

/**
 * 產生一季例行賽賽程。
 * @param year 開季年（例：2026 → 賽季 2026-27）
 * @param rng 可設種子的亂數；同一種子產生同一份賽程
 */
export function generateSchedule(year: number, rng: Rng): Game[] {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const games = tryGenerate(year, rng);
    if (games) return games;
  }
  throw new Error('賽程產生失敗：多次重試後仍無法排出符合規則的賽程');
}

// ------------------------------------------------------------------ 驗證
/**
 * 驗證賽程是否符合規則，回傳錯誤字串陣列（空陣列＝通過）。
 * 檢查：總場數、每隊 82 場、主客各 41、對手場次分配（含主客拆分）、
 * 無連三天出賽、背靠背 12–16、日期範圍與明星賽週空檔、編號唯一且依日期順序。
 */
export function validateSchedule(games: Game[]): string[] {
  const errors: string[] = [];
  // 日期範圍取第一場比賽的賽季年份（階段 3：換季後賽季的日期隨年份平移）；
  // 空賽程沿用基準年，不影響總場數檢查。
  const s = scheduleDatesForYear(games[0]?.season ?? BALANCE.season.startYear);
  const meta = new Map(TEAMS_META.map(t => [t.id, t]));
  const teamIds = TEAMS_META.map(t => t.id);
  const expectedTotal = (teamIds.length * BALANCE.season.regularSeasonGames) / 2;

  if (games.length !== expectedTotal) {
    errors.push(`總場數應為 ${expectedTotal} 場，實際為 ${games.length} 場`);
  }

  // 編號：格式、唯一、依日期順序遞增
  const seenIds = new Set<string>();
  let prevDate = '';
  let prevNum = 0;
  for (const g of games) {
    if (!/^\d{4}-\d{2}-\d{4}$/.test(g.id)) {
      errors.push(`比賽編號格式錯誤：${g.id}`);
    }
    if (seenIds.has(g.id)) errors.push(`比賽編號重複：${g.id}`);
    seenIds.add(g.id);
    const num = Number(g.id.slice(-4));
    if (g.date < prevDate || (g.date === prevDate && num < prevNum)) {
      errors.push(`比賽編號未依日期順序：${g.id}（${g.date}）`);
    }
    prevDate = g.date;
    prevNum = num;
    if (!meta.has(g.homeTeamId)) errors.push(`未知主隊：${g.homeTeamId}（${g.id}）`);
    if (!meta.has(g.awayTeamId)) errors.push(`未知客隊：${g.awayTeamId}（${g.id}）`);
    if (g.homeTeamId === g.awayTeamId) errors.push(`主客隊相同：${g.homeTeamId}（${g.id}）`);
    if (g.date < s.seasonStart || g.date > s.seasonEnd) {
      errors.push(`比賽日期超出賽季範圍：${g.id}（${g.date}）`);
    }
    if (g.date >= s.allStarBreakStart && g.date <= s.allStarBreakEnd) {
      errors.push(`明星賽週空檔仍有比賽：${g.id}（${g.date}）`);
    }
  }

  // 每天場數上限
  const perDay = new Map<string, number>();
  for (const g of games) perDay.set(g.date, (perDay.get(g.date) ?? 0) + 1);
  for (const [date, count] of perDay) {
    if (count > 12) errors.push(`${date} 安排了 ${count} 場，超過每天 12 場上限`);
  }

  for (const team of TEAMS_META) {
    const teamGames = games.filter(g => g.homeTeamId === team.id || g.awayTeamId === team.id);
    if (teamGames.length !== BALANCE.season.regularSeasonGames) {
      errors.push(`${team.id} 出賽 ${teamGames.length} 場，應為 ${BALANCE.season.regularSeasonGames} 場`);
    }
    const homeCount = teamGames.filter(g => g.homeTeamId === team.id).length;
    const awayCount = teamGames.length - homeCount;
    if (homeCount !== 41) errors.push(`${team.id} 主場 ${homeCount} 場，應為 41 場`);
    if (awayCount !== 41) errors.push(`${team.id} 客場 ${awayCount} 場，應為 41 場`);

    // 對手場次分配與主客拆分
    const oppCount = new Map<string, number>();
    const oppHome = new Map<string, number>();
    for (const g of teamGames) {
      const opp = g.homeTeamId === team.id ? g.awayTeamId : g.homeTeamId;
      oppCount.set(opp, (oppCount.get(opp) ?? 0) + 1);
      if (g.homeTeamId === team.id) oppHome.set(opp, (oppHome.get(opp) ?? 0) + 1);
    }
    if (oppCount.size !== teamIds.length - 1) {
      errors.push(`${team.id} 對手只有 ${oppCount.size} 隊，應為 ${teamIds.length - 1} 隊`);
    }
    let fourGameSameConf = 0;
    let twoHomeThreeGame = 0;
    for (const [opp, count] of oppCount) {
      const o = meta.get(opp);
      if (!o) continue;
      const home = oppHome.get(opp) ?? 0;
      if (o.division === team.division) {
        if (count !== 4) errors.push(`${team.id} 對同分區 ${opp} 打了 ${count} 場，應為 4 場`);
        if (home !== 2) errors.push(`${team.id} 對同分區 ${opp} 主場 ${home} 場，應為 2 場`);
      } else if (o.conference === team.conference) {
        if (count === 4) {
          fourGameSameConf++;
          if (home !== 2) errors.push(`${team.id} 對 ${opp}（4 場系列）主場 ${home} 場，應為 2 場`);
        } else if (count === 3) {
          if (home !== 1 && home !== 2) errors.push(`${team.id} 對 ${opp}（3 場系列）主場 ${home} 場，應為 1 或 2 場`);
          if (home === 2) twoHomeThreeGame++;
        } else {
          errors.push(`${team.id} 對同聯盟 ${opp} 打了 ${count} 場，應為 3 或 4 場`);
        }
      } else {
        if (count !== 2) errors.push(`${team.id} 對另一聯盟 ${opp} 打了 ${count} 場，應為 2 場`);
        if (home !== 1) errors.push(`${team.id} 對另一聯盟 ${opp} 主場 ${home} 場，應為 1 場`);
      }
    }
    if (fourGameSameConf !== 6) {
      errors.push(`${team.id} 同聯盟其他分區的 4 場對手有 ${fourGameSameConf} 隊，應為 6 隊`);
    }
    if (twoHomeThreeGame !== 2) {
      errors.push(`${team.id} 在 3 場系列中拿 2 主場的對手有 ${twoHomeThreeGame} 隊，應為 2 隊`);
    }

    // 出賽日期：無連三天、背靠背 12–16
    const days = [...new Set(teamGames.map(g => dayNumber(g.date)))].sort((a, b) => a - b);
    for (let i = 0; i + 2 < days.length; i++) {
      if (days[i + 2] - days[i] === 2) {
        errors.push(`${team.id} 連續三天出賽（${formatDate(new Date(days[i] * 86_400_000))} 起）`);
        break;
      }
    }
    let b2b = 0;
    for (let i = 0; i + 1 < days.length; i++) {
      if (days[i + 1] - days[i] === 1) b2b++;
    }
    if (b2b < BALANCE.schedule.backToBackTargetMin || b2b > BALANCE.schedule.backToBackTargetMax) {
      errors.push(`${team.id} 背靠背 ${b2b} 次，應落在 ${BALANCE.schedule.backToBackTargetMin}–${BALANCE.schedule.backToBackTargetMax} 次`);
    }
  }

  return errors;
}
