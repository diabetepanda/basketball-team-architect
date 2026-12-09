/**
 * 輪替（簡易版，階段 2）
 * ============================================================
 * - 先發：每個位置 PG/SG/SF/PF/C 各取該位置 Overall 最高者（可用主位置或
 *   副位置涵蓋，不重複用人；某位置無人選時取剩餘 Overall 最高者補）。
 * - 替補：取剩下 Overall 最高的 5 人，共 10 人輪替。
 * - 目標分鐘：先發 30–36、替補 8–22，總和剛好 240（整數分鐘，
 *   先發多、替補少，依 Overall 微調）。
 */
import type { Player, Position } from '../types.ts';

export interface RotationPlan {
  starters: string[];
  benchOrder: string[];
  targetMinutes: Record<string, number>;
}

const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];
const TOTAL_MINUTES = 240;
const STARTER_MIN = 30;
const STARTER_MAX = 36;
const BENCH_MIN = 8;
const BENCH_MAX = 22;
const PLAYER_MIN = 0;
const PLAYER_MAX = 48;

/** 依 Overall 由高到低排，Overall 相同時依 id 排序（結果可重現） */
function byOverallDesc(a: Player, b: Player): number {
  return b.overall - a.overall || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function canPlayPosition(p: Player, pos: Position): boolean {
  return p.position === pos || (p.secondaryPositions ?? []).includes(pos);
}

/**
 * 產生一隊的預設輪替。
 * @param players 一隊的標準名單（通常 15 人）
 */
export function defaultRotation(players: Player[]): RotationPlan {
  // 階段 6 第二波：下放發展聯盟者（gLeagueAssigned）不進輪替（仍佔名單與薪資）。
  // 階段 7：受傷者（health='injured' 或 injury 非空）也不進輪替。
  // 注意：真實名單球員的 injury 為 undefined（非 null），須用 == null 同時
  // 覆蓋 null／undefined，否則全部真實球員都會被排除、輪替為空（階段 7 修復
  // 工作員補：此為協調員 injury 模組的寫法問題，見 growth.ts:115 的正確寫法）。
  const eligible = players.filter(
    (p) => !p.gLeagueAssigned && p.health !== 'injured' && p.injury == null,
  );
  const sorted = [...eligible].sort(byOverallDesc);
  const used = new Set<string>();
  const starters: string[] = [];

  for (const pos of POSITIONS) {
    // 先找主打該位置者，再找能兼打者，最後用剩餘最高者補
    const pick =
      sorted.find(p => !used.has(p.id) && p.position === pos) ??
      sorted.find(p => !used.has(p.id) && canPlayPosition(p, pos)) ??
      sorted.find(p => !used.has(p.id));
    if (pick) {
      starters.push(pick.id);
      used.add(pick.id);
    }
  }

  const benchOrder = sorted
    .filter(p => !used.has(p.id))
    .slice(0, 5)
    .map(p => p.id);

  const rotationIds = [...starters, ...benchOrder];
  const byId = new Map(players.map(p => [p.id, p]));
  const targetMinutes = allocateMinutes(
    rotationIds.map(id => ({
      id,
      starter: starters.includes(id),
      overall: byId.get(id)?.overall ?? 0,
    })),
  );

  return { starters, benchOrder, targetMinutes };
}

interface MinuteItem {
  id: string;
  starter: boolean;
  overall: number;
}

/**
 * 依 Overall 權重分配整數分鐘，總和剛好等於 240。
 * 先用角色區間（先發 30–36、替補 8–22）試；區間內湊不出總和時
 * （例如輪替人數不足），放寬到每人 0–48 再試一次。
 */
function allocateMinutes(items: MinuteItem[]): Record<string, number> {
  const byRole = tryAllocate(items, false);
  if (byRole) return byRole;
  const widened = tryAllocate(items, true);
  if (widened) return widened;
  // 極端退路（球員少於 5 人、連 0–48 都湊不出 240 時）：平均分配後取整，
  // 總和可能不足 240，validateTargetMinutes 會指出問題，不在此靜默造假。
  const out: Record<string, number> = {};
  const each = Math.min(PLAYER_MAX, Math.floor(TOTAL_MINUTES / Math.max(items.length, 1)));
  for (const it of items) out[it.id] = each;
  return out;
}

/** 單次分配嘗試：最大餘數法取整 → 夾取到區間 → 逐分鐘修補總和；湊不出來回傳 null。 */
function tryAllocate(items: MinuteItem[], widen: boolean): Record<string, number> | null {
  const n = items.length;
  if (n === 0) return null;
  const mins = items.map(it => (widen ? PLAYER_MIN : it.starter ? STARTER_MIN : BENCH_MIN));
  const maxs = items.map(it => (widen ? PLAYER_MAX : it.starter ? STARTER_MAX : BENCH_MAX));
  const sumMin = mins.reduce((a, b) => a + b, 0);
  const sumMax = maxs.reduce((a, b) => a + b, 0);
  if (TOTAL_MINUTES < sumMin || TOTAL_MINUTES > sumMax) return null;

  // 權重：先發 Overall × 1.6、替補 Overall × 1，Overall 越高分越多
  const weights = items.map(it => it.overall * (it.starter ? 1.6 : 1));
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map(w => (TOTAL_MINUTES * w) / weightSum);
  const alloc = raw.map(r => Math.floor(r));
  let left = TOTAL_MINUTES - alloc.reduce((a, b) => a + b, 0);
  // 餘數最大的先補 1 分鐘（餘數相同時 Overall 高者先）
  const byRemainder = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r), overall: items[i].overall }))
    .sort((a, b) => b.frac - a.frac || b.overall - a.overall);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    alloc[i]++;
    left--;
  }
  // 夾取到區間
  for (let i = 0; i < n; i++) {
    alloc[i] = Math.min(maxs[i], Math.max(mins[i], alloc[i]));
  }
  // 逐分鐘修補總和（加分給權重最高且未滿者，扣分從權重最低且高於下限者扣）
  let diff = TOTAL_MINUTES - alloc.reduce((a, b) => a + b, 0);
  let guard = 0;
  while (diff !== 0 && guard++ < 10000) {
    if (diff > 0) {
      const cands = items
        .map((it, i) => ({ i, w: weights[i] }))
        .filter(c => alloc[c.i] < maxs[c.i])
        .sort((a, b) => b.w - a.w || (items[a.i].id < items[b.i].id ? -1 : 1));
      if (cands.length === 0) return null;
      alloc[cands[0].i]++;
      diff--;
    } else {
      const cands = items
        .map((it, i) => ({ i, w: weights[i] }))
        .filter(c => alloc[c.i] > mins[c.i])
        .sort((a, b) => a.w - b.w || (items[a.i].id < items[b.i].id ? -1 : 1));
      if (cands.length === 0) return null;
      alloc[cands[0].i]--;
      diff++;
    }
  }
  if (diff !== 0) return null;
  const out: Record<string, number> = {};
  for (let i = 0; i < n; i++) out[items[i].id] = alloc[i];
  return out;
}

/**
 * 驗證目標分鐘是否合法，回傳錯誤字串陣列（空陣列＝通過）。
 * 檢查：總和等於 240、每人 0–48 分鐘（整數、無負值）、
 * 有傳 playerIds 時再檢查無重複名單、無未知球員。
 */
export function validateTargetMinutes(
  targetMinutes: Record<string, number>,
  playerIds?: string[],
): string[] {
  const errors: string[] = [];
  if (!targetMinutes || typeof targetMinutes !== 'object') {
    return ['目標分鐘必須是物件'];
  }
  let sum = 0;
  for (const [id, minutes] of Object.entries(targetMinutes)) {
    if (typeof minutes !== 'number' || !Number.isFinite(minutes)) {
      errors.push(`球員 ${id} 的分鐘數不是有效數字`);
      continue;
    }
    if (!Number.isInteger(minutes)) {
      errors.push(`球員 ${id} 的分鐘數必須為整數（實際為 ${minutes}）`);
    }
    if (minutes < PLAYER_MIN) {
      errors.push(`球員 ${id} 的分鐘數為負值（${minutes}）`);
    }
    if (minutes > PLAYER_MAX) {
      errors.push(`球員 ${id} 的分鐘數 ${minutes} 超過上限 ${PLAYER_MAX}`);
    }
    sum += minutes;
  }
  if (sum !== TOTAL_MINUTES) {
    errors.push(`目標分鐘總和應為 ${TOTAL_MINUTES}，實際為 ${sum}`);
  }
  if (playerIds) {
    const seen = new Set<string>();
    for (const id of playerIds) {
      if (seen.has(id)) errors.push(`球員 ${id} 在名單中重複`);
      seen.add(id);
    }
    for (const id of Object.keys(targetMinutes)) {
      if (!seen.has(id)) errors.push(`未知球員 ${id}：不在名單中`);
    }
  }
  return errors;
}

/** 查某球員在輪替計畫中的目標分鐘；不在輪替內為 0。 */
export function minutesForPlayer(plan: RotationPlan, playerId: string): number {
  return plan.targetMinutes[playerId] ?? 0;
}

/**
 * 傷病遞補輪替（階段 7）：把 plan 中受傷（或 includeIds 以外）的球員移除，
 * 空出的先發位置由剩餘球員依 Overall 遞補（先按原先發位置、再按 Overall），
 * 空出的分鐘按 Overall 權重比例重分配給留下的輪替球員，總和仍為 240。
 * 合格球員不足 5 人時回傳原計畫（避免小聯盟測試崩潰；呼叫端須檢查）。
 *
 * @param plan 原輪替計畫
 * @param players 該隊全部球員（用於找遞補者；受傷者以 health/injury 判定）
 * @param includeIds 額外納入的球員 id（例如帶傷上陣的輕傷球員；預設不納入）
 */
export function rotationWithoutInjured(
  plan: RotationPlan,
  players: Player[],
  includeIds: string[] = [],
  opts: { benchSize?: number; excludeIds?: string[] } = {},
): RotationPlan {
  const benchSize = opts.benchSize ?? 5;
  // 階段 7：季後賽系列賽內的本地傷病名單（playoffs.ts 的 injuredSoFar：
  // 聯盟物件未改、故 health／injury 旗標看不出來，以 id 明確排除）。
  const exclude = new Set(opts.excludeIds ?? []);
  const include = new Set(includeIds);
  const byId = new Map(players.map((p) => [p.id, p]));
  const isOut = (id: string): boolean => {
    if (include.has(id)) return false;
    if (exclude.has(id)) return true;
    const p = byId.get(id);
    if (!p) return true;
    return p.health === 'injured' || p.injury != null || p.gLeagueAssigned === true;
  };
  const remainingStarters = plan.starters.filter((id) => !isOut(id));
  const remainingBench = plan.benchOrder.filter((id) => !isOut(id));
  const used = new Set([...remainingStarters, ...remainingBench]);
  const outside = [...players]
    .filter((p) => !used.has(p.id) && !isOut(p.id))
    .sort(byOverallDesc);
  // 先發不足 5 人：先從替補提拔（按原替補順序），再由名單外依 Overall 遞補
  const starters = [...remainingStarters];
  const benchPool = [...remainingBench];
  while (starters.length < 5 && benchPool.length > 0) {
    const promoted = benchPool.shift()!;
    starters.push(promoted);
    used.add(promoted);
  }
  for (const c of outside) {
    if (starters.length >= 5) break;
    starters.push(c.id);
    used.add(c.id);
  }
  if (starters.length < 5) return plan;
  // 替補補到 benchSize 人（例行賽 5 人、季後賽 3 人）：先留原替補，
  // 再由名單外依 Overall 遞補
  const benchOrder = [...benchPool];
  for (const c of outside) {
    if (benchOrder.length >= benchSize) break;
    if (used.has(c.id)) continue;
    benchOrder.push(c.id);
    used.add(c.id);
  }
  // 階段 7 修正：includeIds（帶傷上陣者）必須出現在回傳的輪替中。
  // 上述遞補只在「先發／替補有缺額」時才由名單外補人；底層輪替若本來就
  // 不含該球員（例：playoffRotation 以 defaultRotation 為底、而
  // defaultRotation 排除所有受傷者——自動化流程中 team.rotation 為空、
  // 永遠走這條 fallback），先發與替補皆已滿額、無缺可補，硬上者會被
  // 靜默排除、整場 0 分鐘（2026-12-09 階段 7 流程實跑：3 位候選人
  // 12 種子全數 0 分鐘）。改為：滿額時依 Overall 把硬上者擠進去——
  // 先發級（Overall 不低於最弱先發）擠掉最弱先發、被擠者落到替補並擠掉
  // 最弱替補；其餘擠掉最弱替補。總人數與先發／替補結構不變。
  const inPlan = new Set([...starters, ...benchOrder]);
  const missing = includeIds
    .filter((id) => !inPlan.has(id) && byId.has(id) && !exclude.has(id))
    .sort((a, b) => (byId.get(b)?.overall ?? 0) - (byId.get(a)?.overall ?? 0) || (a < b ? -1 : 1));
  const lowestOverall = (ids: string[]): string =>
    ids.reduce(
      (low, id) => ((byId.get(id)?.overall ?? 0) < (byId.get(low)?.overall ?? 0) ? id : low),
      ids[0]!,
    );
  for (const id of missing) {
    const ovr = byId.get(id)?.overall ?? 0;
    const lowestStarter = lowestOverall(starters);
    if (ovr >= (byId.get(lowestStarter)?.overall ?? 0)) {
      starters.splice(starters.indexOf(lowestStarter), 1, id);
      inPlan.delete(lowestStarter);
      inPlan.add(id);
      if (benchOrder.length >= benchSize) {
        const lowestBench = lowestOverall(benchOrder);
        benchOrder.splice(benchOrder.indexOf(lowestBench), 1, lowestStarter);
        inPlan.delete(lowestBench);
        inPlan.add(lowestStarter);
      } else {
        benchOrder.push(lowestStarter);
        inPlan.add(lowestStarter);
      }
    } else if (benchOrder.length === 0) {
      benchOrder.push(id);
      inPlan.add(id);
    } else {
      const lowestBench = lowestOverall(benchOrder);
      benchOrder.splice(benchOrder.indexOf(lowestBench), 1, id);
      inPlan.delete(lowestBench);
      inPlan.add(id);
    }
  }
  const rotationIds = [...starters, ...benchOrder];
  const targetMinutes = allocateMinutes(
    rotationIds.map((id) => ({
      id,
      starter: starters.includes(id),
      overall: byId.get(id)?.overall ?? 0,
    })),
  );
  return { starters, benchOrder, targetMinutes };
}

/**
 * 帶傷上陣分鐘上限（階段 7）：把 plan 中指定球員的目標分鐘夾到上限
 * （見 BALANCE.injury.playThrough.minutesCap），多出來的分鐘按 Overall
 * 權重比例分給其他輪替球員，總和仍為 240；上限內者不動。
 */
export function applyMinutesCap(
  plan: RotationPlan,
  caps: Record<string, number>,
  players: Player[],
): RotationPlan {
  const byId = new Map(players.map((p) => [p.id, p]));
  const targetMinutes: Record<string, number> = { ...plan.targetMinutes };
  let freed = 0;
  for (const [id, cap] of Object.entries(caps)) {
    const cur = targetMinutes[id];
    if (cur === undefined || cur <= cap) continue;
    freed += cur - cap;
    targetMinutes[id] = cap;
  }
  if (freed <= 0) return { ...plan, targetMinutes };
  const others = Object.keys(targetMinutes).filter((id) => !(id in caps) || targetMinutes[id] < (caps[id] ?? Infinity));
  // 依 Overall 權重分掉空出的分鐘（最大餘數法取整）
  const weights = others.map((id) => Math.max(1, byId.get(id)?.overall ?? 70));
  const wSum = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map((w) => (freed * w) / wSum);
  const add = raw.map((r) => Math.floor(r));
  let left = freed - add.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (left <= 0) break;
    add[i]++;
    left--;
  }
  for (let i = 0; i < others.length; i++) {
    targetMinutes[others[i]] = Math.min(48, (targetMinutes[others[i]] ?? 0) + add[i]);
  }
  // 48 分鐘上限夾掉的部分不可憑空消失：空出的分鐘若被上限吃掉（例：季後賽
  // 先發已 42 分鐘、兩名硬上球員各空出 22 分鐘，剩餘先發 42＋7＝49 被夾到
  // 48，一場丟 6 分鐘、總和掉到 234，simulateGame 拒絕執行——2026-12-09
  // 階段 7 十季探針於 2032 季後賽實測觸發），須逐分鐘補給仍有空間者。
  // 總容量 48×人數恆大於 240，必能補滿；若全部輪替球員皆被夾住（理論上
  // 不可能：硬上上限 20 分鐘×8 人＝160 < 240），總和不足時由
  // validateTargetMinutes 攔下，不在此靜默造假。
  let placed = Object.values(targetMinutes).reduce((a, b) => a + b, 0);
  let guard = 0;
  while (placed < 240 && guard++ < 1000) {
    const cands = others
      .map((id) => ({ id, overall: byId.get(id)?.overall ?? 70, cur: targetMinutes[id] ?? 0 }))
      .filter((c) => c.cur < 48)
      .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
    if (cands.length === 0) break;
    const top = cands[0]!;
    targetMinutes[top.id] = (targetMinutes[top.id] ?? 0) + 1;
    placed += 1;
  }
  return { ...plan, targetMinutes };
}
