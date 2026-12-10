/** 階段 6 修正回合：保護條款結算測試。
 * 覆蓋：保護觸發要順延、未觸發要移交、順延到上限要轉成第二輪（含邊界值）、
 * 分段受讓、有條件持有狀態結算後清除、舊存檔摘要字串結算。
 * 跑法：node --test tests/draft-protection.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialDraftPicks,
  settleDraftPicksForSeason,
  parseOwnershipProtection,
  parseProtectionString,
  parseProtectionClauseForTeam,
  isProtectionTriggered,
  normalizeDraftPick,
} from '../src/lib/trade.ts';
import { DRAFT_PICK_OWNERSHIP } from '../src/lib/draftPickOwnershipData.ts';
import { buildDraftSlots } from '../src/lib/lottery.ts';
import { buildThirtyTeamLeague, TEAM_IDS_30 } from './phase6-helpers.ts';
import type { DraftPick, League } from '../src/types.ts';

const REAL_TEAM_IDS = Object.keys(DRAFT_PICK_OWNERSHIP);

/** 以真實歸屬建 30 隊選秀權＋最小聯盟（供 settle 用）。 */
function buildRealPickLeague(): { league: League; picks: DraftPick[] } {
  const picks = createInitialDraftPicks(
    REAL_TEAM_IDS.map((id) => ({ id }) as never),
    2027,
    DRAFT_PICK_OWNERSHIP,
  );
  const league = {
    teams: REAL_TEAM_IDS.map((id) => ({ id, draftPickIds: [], tradeExceptions: [] })),
    picks,
    draftPicks: picks,
    transactions: [],
    history: [],
    contracts: [],
    currentSeason: 2027,
    season: { currentDate: '2027-06-15' },
    updatedAt: '',
  } as unknown as League;
  return { league, picks };
}

/** 自訂順位：round1／round2 各為 teamId → slot；未指定者依隊表順序遞補。 */
function draftOrderFor(
  slots1: Record<string, number>,
  slots2: Record<string, number>,
): { round1: Map<string, number>; round2: Map<string, number> } {
  const r1 = new Map<string, number>();
  const r2 = new Map<string, number>();
  const used1 = new Set(Object.values(slots1));
  const used2 = new Set(Object.values(slots2));
  let next1 = 1;
  let next2 = 31;
  for (const id of REAL_TEAM_IDS) {
    if (slots1[id] !== undefined) r1.set(id, slots1[id]);
    else {
      while (used1.has(next1)) next1++;
      r1.set(id, next1);
      used1.add(next1);
    }
    if (slots2[id] !== undefined) r2.set(id, slots2[id]);
    else {
      while (used2.has(next2)) next2++;
      r2.set(id, next2);
      used2.add(next2);
    }
  }
  return { round1: r1, round2: r2 };
}

/** slotByTeam 形式的順位表 → buildDraftSlots 要的順位陣列形式。 */
function orderArrays(order: { round1: Map<string, number>; round2: Map<string, number> }): {
  round1: string[];
  round2: string[];
} {
  const inv = (m: Map<string, number>): string[] =>
    [...m.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  return { round1: inv(order.round1), round2: inv(order.round2) };
}

function realPick(
  league: League,
  team: string,
  season: number,
  round: 1 | 2,
): DraftPick {
  return league.picks.find(
    (p) => p.originalTeamId === team && p.season === season && p.round === round,
  )!;
}

/** settle 會先正規化（league.picks 換成新物件），故結算後的狀態一律以 id 重找。 */
function afterSettle(league: League, id: string): DraftPick {
  return league.picks.find((p) => p.id === id)!;
}

// ------------------------------------------------------------------ 解析層

test('保護解析：次年不保護只順延一年（MIA 2027 前 14 保護）', () => {
  assert.deepEqual(parseOwnershipProtection('1-14 in 2027, unprotected 2028'), {
    topN: 14,
    rolloverYears: 1,
    convertsToSecondRound: false,
  });
  // 舊寫法不變：跨年保護維持預設順延年數
  assert.deepEqual(parseOwnershipProtection('1-5 in 2027/2028/2029'), {
    topN: 5,
    rolloverYears: 2,
    convertsToSecondRound: false,
  });
  assert.deepEqual(parseOwnershipProtection('1-4'), {
    topN: 4,
    rolloverYears: 2,
    convertsToSecondRound: false,
  });
});

test('保護解析：次輪區間保護（31-55）與分段受讓', () => {
  assert.deepEqual(parseOwnershipProtection('31-55'), {
    topN: 30,
    rolloverYears: 2,
    convertsToSecondRound: false,
    range: { low: 31, high: 55 },
  });
  assert.deepEqual(parseOwnershipProtection('17-30 (to SAC) / 1-16 (to OKC)'), {
    topN: 30,
    rolloverYears: 2,
    convertsToSecondRound: false,
    conveyRanges: [
      { low: 17, high: 30, teamId: 'SAC' },
      { low: 1, high: 16, teamId: 'OKC' },
    ],
  });
  // 無法解析者仍回傳原文（不憑空捏造）
  assert.equal(parseOwnershipProtection('LAC 1-16; PHI 9-30'), 'LAC 1-16; PHI 9-30');
});

test('保護解析：多方條件按球隊取子句（LAC 1-16; PHI 9-30）', () => {
  assert.deepEqual(parseProtectionClauseForTeam('LAC 1-16; PHI 9-30', 'LAC'), {
    topN: 16,
    rolloverYears: 2,
    convertsToSecondRound: false,
  });
  assert.deepEqual(parseProtectionClauseForTeam('LAC 1-16; PHI 9-30', 'PHI'), {
    topN: 8, // 區間保護的 topN 為 low-1（判定一律走 range，見 isProtectionTriggered）
    rolloverYears: 2,
    convertsToSecondRound: false,
    range: { low: 9, high: 30 },
  });
  // 他隊條款不取：LAC 的籤不取 PHI 的條款
  assert.equal(parseProtectionClauseForTeam('PHI 9-30', 'LAC'), null);
  // 舊存檔摘要字串亦可取出本隊條款
  const summary = '條件轉讓 LAC/PHI（BOS相關，保護 LAC 1-16; PHI 9-30）';
  assert.deepEqual(parseProtectionString(summary, 'LAC'), {
    topN: 16,
    rolloverYears: 2,
    convertsToSecondRound: false,
  });
  // 不傳球隊時不挖摘要（顯示層無上下文，挖第一條可能張冠李戴）
  assert.equal(parseProtectionString(summary), null);
  // 裸寫法不傳球隊亦可解析
  assert.deepEqual(parseProtectionString('1-14 in 2027, unprotected 2028'), {
    topN: 14,
    rolloverYears: 1,
    convertsToSecondRound: false,
  });
});

test('保護解析：摘要中的他隊代碼不誤判（UTA／UTH 交替）', () => {
  const summary = '互換池 DET/UTA（DET相關，保護 DET 56-60）';
  // UTA 的籤：文中只有 DET 的條款，不可誤判（舊 bug：正則 `|` 優先級使裸 "UTA" 誤匹配，topN 成 NaN）
  assert.equal(parseProtectionString(summary, 'UTA'), null);
  assert.deepEqual(parseProtectionString(summary, 'DET'), {
    topN: 55,
    rolloverYears: 2,
    convertsToSecondRound: false,
    range: { low: 56, high: 60 },
  });
  // UTH 寫法等同 UTA
  assert.deepEqual(parseProtectionClauseForTeam('UTH 1-5', 'UTA', { bareBelongsToTeam: false }), {
    topN: 5,
    rolloverYears: 2,
    convertsToSecondRound: false,
  });
});

test('保護觸發判定：邊界值（剛好第 N 順位即觸發）', () => {
  const top16 = { topN: 16, rolloverYears: 2, convertsToSecondRound: false };
  assert.equal(isProtectionTriggered(top16, 16), true);
  assert.equal(isProtectionTriggered(top16, 17), false);
  assert.equal(isProtectionTriggered(top16, 1), true);
  const range = {
    topN: 30, rolloverYears: 2, convertsToSecondRound: false,
    range: { low: 31, high: 55 },
  };
  assert.equal(isProtectionTriggered(range, 31), true);
  assert.equal(isProtectionTriggered(range, 55), true);
  assert.equal(isProtectionTriggered(range, 56), false);
  assert.equal(isProtectionTriggered(range, 30), false);
  // 分段受讓不是保護，不觸發（結算另以段決定受讓隊）
  const split = {
    topN: 30, rolloverYears: 2, convertsToSecondRound: false,
    conveyRanges: [
      { low: 1, high: 16, teamId: 'OKC' },
      { low: 17, high: 30, teamId: 'SAC' },
    ],
  };
  assert.equal(isProtectionTriggered(split, 10), false);
  assert.equal(isProtectionTriggered(null, 10), false);
});

test('正規化：區間保護／分段受讓讀檔後保留', () => {
  const ranged = normalizeDraftPick({
    id: 'P1', currentTeamId: 'ATL', originalTeamId: 'ATL', season: 2027, round: 2,
    protection: { topN: 30, rolloverYears: 2, convertsToSecondRound: false, range: { low: 31, high: 55 } },
    status: 'held', owedTeamId: 'DAL', rolloversUsed: 0, ownerTeamId: 'ATL', tradeable: false,
  });
  assert.deepEqual(ranged.protection, {
    topN: 30, rolloverYears: 2, convertsToSecondRound: false, range: { low: 31, high: 55 },
  });
  const split = normalizeDraftPick({
    id: 'P2', currentTeamId: 'SAS', originalTeamId: 'SAS', season: 2027, round: 1,
    protection: {
      topN: 30, rolloverYears: 2, convertsToSecondRound: false,
      conveyRanges: [{ low: 1, high: 16, teamId: 'OKC' }, { low: 17, high: 30, teamId: 'SAC' }],
    },
    status: 'held', owedTeamId: null, rolloversUsed: 0, ownerTeamId: 'SAS', tradeable: false,
  });
  assert.deepEqual(
    (split.protection as { conveyRanges: unknown }).conveyRanges,
    [{ low: 1, high: 16, teamId: 'OKC' }, { low: 17, high: 30, teamId: 'SAC' }],
  );
});

// ------------------------------------------------------------------ 真實歸屬套用

test('真實歸屬：LAC 2028 前 16 保護不再寫成摘要字串', () => {
  const { league } = buildRealPickLeague();
  const pick = realPick(league, 'LAC', 2028, 1);
  assert.equal(pick.currentTeamId, 'PHI');
  assert.equal(pick.owedTeamId, 'PHI');
  assert.equal(pick.tradeable, false);
  assert.deepEqual(pick.protection, { topN: 16, rolloverYears: 2, convertsToSecondRound: false });
});

test('真實歸屬：MIA 2027、SAS 2027、ATL 2027 次輪、GSW 2030、DEN 2029、BOS 2028 次輪', () => {
  const { league } = buildRealPickLeague();
  assert.deepEqual(realPick(league, 'MIA', 2027, 1).protection, {
    topN: 14, rolloverYears: 1, convertsToSecondRound: false,
  });
  assert.equal(realPick(league, 'MIA', 2027, 1).owedTeamId, 'CHA');
  assert.deepEqual(realPick(league, 'SAS', 2027, 1).protection, {
    topN: 30, rolloverYears: 2, convertsToSecondRound: false,
    conveyRanges: [
      { low: 1, high: 16, teamId: 'OKC' },
      { low: 17, high: 30, teamId: 'SAC' },
    ],
  });
  assert.equal(realPick(league, 'SAS', 2027, 1).owedTeamId, null);
  assert.deepEqual(realPick(league, 'ATL', 2027, 2).protection, {
    topN: 30, rolloverYears: 2, convertsToSecondRound: false, range: { low: 31, high: 55 },
  });
  assert.equal(realPick(league, 'ATL', 2027, 2).owedTeamId, 'DAL');
  assert.deepEqual(realPick(league, 'GSW', 2030, 1).protection, {
    topN: 20, rolloverYears: 2, convertsToSecondRound: false,
  });
  assert.equal(realPick(league, 'GSW', 2030, 1).owedTeamId, 'MEM');
  assert.deepEqual(realPick(league, 'DEN', 2029, 1).protection, {
    topN: 5, rolloverYears: 2, convertsToSecondRound: false,
  });
  assert.equal(realPick(league, 'DEN', 2029, 1).owedTeamId, 'OKC');
  assert.deepEqual(realPick(league, 'BOS', 2028, 2).protection, {
    topN: 30, rolloverYears: 2, convertsToSecondRound: false, range: { low: 31, high: 45 },
  });
  assert.equal(realPick(league, 'BOS', 2028, 2).owedTeamId, 'NYK');
  // 既有正確案例不變：PHI 2028 前 8 保護
  assert.deepEqual(realPick(league, 'PHI', 2028, 1).protection, {
    topN: 8, rolloverYears: 2, convertsToSecondRound: false,
  });
});

// ------------------------------------------------------------------ 結算：觸發／未觸發（含邊界）

test('結算：LAC 2028 第 4 順位觸發順延、第 16 順位觸發、第 17 順位移交', () => {
  for (const [slot, expected] of [[4, 'rollover'], [16, 'rollover'], [17, 'convey']] as const) {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'LAC', 2028, 1);
    const actions = settleDraftPicksForSeason(league, 2028, {
      draftOrder: draftOrderFor({ LAC: slot }, {}), draftOpen: true,
    });
    const action = actions.find((a) => a.pickId === pick.id)!;
    assert.equal(action.action, expected, `LAC 2028 第 ${slot} 順位應為 ${expected}，實際 ${action.action}：${action.note}`);
    const after = afterSettle(league, pick.id);
    if (expected === 'rollover') {
      assert.equal(after.status, 'held');
      assert.equal(after.currentTeamId, 'LAC');
      assert.equal(after.season, 2029);
      assert.equal(after.rolloversUsed, 1);
      assert.match(action.note, /保護觸發/);
      assert.doesNotMatch(action.note, /未觸發保護/);
    } else {
      assert.equal(after.status, 'conveyed');
      assert.equal(after.currentTeamId, 'PHI');
      assert.match(action.note, /未觸發保護/);
    }
  }
});

test('結算：MIA 2027 第 14 順位順延（只順延一年）、第 15 順位移交、2028 年不保護', () => {
  // 第 14 順位：觸發，順延合併至 2028 年（已順延 1/1 年）
  {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'MIA', 2027, 1);
    const actions = settleDraftPicksForSeason(league, 2027, {
      draftOrder: draftOrderFor({ MIA: 14 }, {}), draftOpen: true,
    });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'rollover');
    const merged = realPick(league, 'MIA', 2028, 1);
    assert.equal(merged.owedTeamId, 'CHA');
    assert.equal(merged.rolloversUsed, 1);
    assert.deepEqual(merged.protection, { topN: 14, rolloverYears: 1, convertsToSecondRound: false });
    // 2028 年：即使再落到第 10 順位（前 14），順延已用完，直接移交（2028 不保護）
    const actions28 = settleDraftPicksForSeason(league, 2028, {
      draftOrder: draftOrderFor({ MIA: 10 }, {}), draftOpen: true,
    });
    assert.equal(actions28.find((a) => a.pickId === merged.id)?.action, 'convey');
    const mergedAfter = afterSettle(league, merged.id);
    assert.equal(mergedAfter.status, 'conveyed');
    assert.equal(mergedAfter.currentTeamId, 'CHA');
  }
  // 第 15 順位：未觸發，直接移交
  {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'MIA', 2027, 1);
    const actions = settleDraftPicksForSeason(league, 2027, {
      draftOrder: draftOrderFor({ MIA: 15 }, {}), draftOpen: true,
    });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'convey');
    assert.equal(afterSettle(league, pick.id).currentTeamId, 'CHA');
  }
});

test('結算：SAS 2027 第 16 順位給 OKC、第 17 順位給 SAC（分段邊界）', () => {
  for (const [slot, to] of [[16, 'OKC'], [17, 'SAC'], [1, 'OKC'], [30, 'SAC']] as const) {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'SAS', 2027, 1);
    const actions = settleDraftPicksForSeason(league, 2027, {
      draftOrder: draftOrderFor({ SAS: slot }, {}), draftOpen: true,
    });
    const action = actions.find((a) => a.pickId === pick.id)!;
    assert.equal(action.action, 'convey', `SAS 2027 第 ${slot} 順位應移交，實際 ${action.action}`);
    const after = afterSettle(league, pick.id);
    assert.equal(after.status, 'conveyed');
    assert.equal(after.currentTeamId, to, `SAS 2027 第 ${slot} 順位應給 ${to}`);
    assert.match(action.note, /分段移交/);
  }
});

test('結算：ATL 2027 次輪 31-55 區間內順延、56 順位移交', () => {
  for (const [slot, expected] of [[31, 'rollover'], [55, 'rollover'], [56, 'convey'], [60, 'convey']] as const) {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'ATL', 2027, 2);
    const actions = settleDraftPicksForSeason(league, 2027, {
      draftOrder: draftOrderFor({}, { ATL: slot }), draftOpen: true,
    });
    const action = actions.find((a) => a.pickId === pick.id)!;
    assert.equal(action.action, expected, `ATL 2027 次輪第 ${slot} 順位應為 ${expected}，實際 ${action.action}`);
    const after = afterSettle(league, pick.id);
    if (expected === 'rollover') {
      assert.equal(after.status, 'held');
      assert.equal(after.season, 2028);
    } else {
      assert.equal(after.status, 'conveyed');
      assert.equal(after.currentTeamId, 'DAL');
    }
  }
});

test('結算：GSW 2030 第 20 順位順延、第 21 順位移交；DEN 2029 第 5 順位順延、第 6 順位移交', () => {
  {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'GSW', 2030, 1);
    const actions = settleDraftPicksForSeason(league, 2030, {
      draftOrder: draftOrderFor({ GSW: 20 }, {}), draftOpen: true,
    });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'rollover');
  }
  {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'GSW', 2030, 1);
    const actions = settleDraftPicksForSeason(league, 2030, {
      draftOrder: draftOrderFor({ GSW: 21 }, {}), draftOpen: true,
    });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'convey');
    assert.equal(afterSettle(league, pick.id).currentTeamId, 'MEM');
  }
  {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'DEN', 2029, 1);
    const actions = settleDraftPicksForSeason(league, 2029, {
      draftOrder: draftOrderFor({ DEN: 5 }, {}), draftOpen: true,
    });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'rollover');
  }
  {
    const { league } = buildRealPickLeague();
    const pick = realPick(league, 'DEN', 2029, 1);
    const actions = settleDraftPicksForSeason(league, 2029, {
      draftOrder: draftOrderFor({ DEN: 6 }, {}), draftOpen: true,
    });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'convey');
    assert.equal(afterSettle(league, pick.id).currentTeamId, 'OKC');
  }
});

// ------------------------------------------------------------------ 結算：順延到上限轉第二輪

function syntheticProtectedPick(overrides: Partial<DraftPick> & { id: string }): DraftPick {
  return {
    currentTeamId: 'T30',
    originalTeamId: 'T01',
    season: 2027,
    round: 1,
    protection: { topN: 4, rolloverYears: 1, convertsToSecondRound: true },
    status: 'held',
    owedTeamId: 'T30',
    rolloversUsed: 0,
    ownerTeamId: 'T30',
    tradeable: true,
    source: 'estimated',
    ...overrides,
  };
}

/** 合成順位表（T01..T30）：round1 指定 T01 順位，其餘遞補；round2 全遞補。 */
function syntheticOrder(t01slot: number): { round1: Map<string, number>; round2: Map<string, number> } {
  const r1 = new Map<string, number>();
  const r2 = new Map<string, number>();
  const used = new Set([t01slot]);
  let next = 1;
  for (const id of TEAM_IDS_30) {
    if (id === 'T01') r1.set(id, t01slot);
    else {
      while (used.has(next)) next++;
      r1.set(id, next);
      used.add(next);
    }
  }
  TEAM_IDS_30.forEach((id, i) => r2.set(id, 31 + i));
  return { round1: r1, round2: r2 };
}

function buildSyntheticLeague(pick: DraftPick): League {
  const { league } = buildThirtyTeamLeague();
  league.picks = league.picks.filter(
    (p) => !(p.originalTeamId === pick.originalTeamId && p.season === pick.season && p.round === pick.round),
  );
  league.picks.push(pick);
  league.draftPicks = league.picks;
  return league;
}

test('結算：順延用完轉第二輪（合併進下一年次輪）、未用完只順延、邊界順位', () => {
  // 已順延 1/1 年、順位 2（≤4，觸發）：轉第二輪，債權合併進下一年次輪乾淨籤
  {
    const pick = syntheticProtectedPick({ id: 'PICK-CONVERT', rolloversUsed: 1 });
    const league = buildSyntheticLeague(pick);
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(2), draftOpen: true });
    const action = actions.find((a) => a.pickId === pick.id)!;
    assert.equal(action.action, 'convert');
    // 本年首輪由原屬球隊使用
    const after = afterSettle(league, pick.id);
    assert.equal(after.currentTeamId, 'T01');
    assert.equal(after.owedTeamId, null);
    assert.equal(after.protection, null);
    // 下一年次輪承接債權
    const target = league.picks.find((p) => p.originalTeamId === 'T01' && p.season === 2028 && p.round === 2)!;
    assert.equal(target.owedTeamId, 'T30');
    assert.equal(target.protection, null);
    assert.equal(target.tradeable, false);
  }
  // 未用完（已順延 0/1 年）、順位 2：只順延，不轉輪
  {
    const pick = syntheticProtectedPick({ id: 'PICK-ROLLOVER', rolloversUsed: 0 });
    const league = buildSyntheticLeague(pick);
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(2), draftOpen: true });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'rollover');
    assert.equal(afterSettle(league, pick.id).round, 1);
  }
  // 順位剛好第 4（＝topN）：觸發；第 5 順位：未觸發，直接移交（不轉輪）
  {
    const pick = syntheticProtectedPick({ id: 'PICK-EDGE-4', rolloversUsed: 1 });
    const league = buildSyntheticLeague(pick);
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(4), draftOpen: true });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'convert');
  }
  {
    const pick = syntheticProtectedPick({ id: 'PICK-EDGE-5', rolloversUsed: 1 });
    const league = buildSyntheticLeague(pick);
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(5), draftOpen: true });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'convey');
    assert.equal(afterSettle(league, pick.id).currentTeamId, 'T30');
  }
  // 順延用完但不轉第二輪：保護到期，直接移交
  {
    const pick = syntheticProtectedPick({
      id: 'PICK-EXPIRE',
      rolloversUsed: 1,
      protection: { topN: 4, rolloverYears: 1, convertsToSecondRound: false },
    });
    const league = buildSyntheticLeague(pick);
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(2), draftOpen: true });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'convey');
    assert.equal(afterSettle(league, pick.id).currentTeamId, 'T30');
  }
});

// ------------------------------------------------------------------ 結算：合併後恢復可交易（7c）

test('結算：保護順延／轉輪合併後，本年選秀權恢復可交易（7c）', () => {
  // 順延合併：源籤結算前為有條件持有（tradeable=false），債權合併進下一年
  // 同輪籤後，本年選秀權是原屬球隊的乾淨自家籤，必須恢復可交易。
  // 舊版只清債權與保護、未恢復 tradeable，該籤永久無法交易（7b artifact
  // 內修復、repo 未同步，見 trade.ts settleDraftPicksForSeason）。
  {
    const pick = syntheticProtectedPick({ id: 'PICK-ROLLOVER-7C', rolloversUsed: 0, tradeable: false });
    const league = buildSyntheticLeague(pick);
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(2), draftOpen: true });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'rollover');
    const after = afterSettle(league, pick.id);
    assert.equal(after.tradeable, true, '順延合併後本年選秀權應恢復可交易');
    assert.equal(after.owedTeamId, null);
    assert.equal(after.protection, null);
    assert.equal(after.currentTeamId, 'T01');
    // 下一年承接債權者仍不可交易
    const target = league.picks.find((p) => p.originalTeamId === 'T01' && p.season === 2028 && p.round === 1)!;
    assert.equal(target.tradeable, false);
    assert.equal(target.owedTeamId, 'T30');
  }
  // 轉輪合併：同理，本年首輪恢復可交易
  {
    const pick = syntheticProtectedPick({ id: 'PICK-CONVERT-7C', rolloversUsed: 1, tradeable: false });
    const league = buildSyntheticLeague(pick);
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(2), draftOpen: true });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'convert');
    const after = afterSettle(league, pick.id);
    assert.equal(after.tradeable, true, '轉輪合併後本年首輪應恢復可交易');
    assert.equal(after.owedTeamId, null);
    assert.equal(after.protection, null);
  }
  // 轉輪退回舊做法（下一年次輪無乾淨籤可合併）：轉成的次輪籤歸受讓球隊、
  // 無保護無債權，亦應恢復可交易
  {
    const pick = syntheticProtectedPick({ id: 'PICK-CONVERT-FALLBACK-7C', rolloversUsed: 1, tradeable: false });
    const league = buildSyntheticLeague(pick);
    const r2Next = league.picks.find((p) => p.originalTeamId === 'T01' && p.season === 2028 && p.round === 2)!;
    r2Next.owedTeamId = 'T30'; // 弄髒下一年次輪籤，逼退回合併分支
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(2), draftOpen: true });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'convert');
    const after = afterSettle(league, pick.id);
    assert.equal(after.round, 2);
    assert.equal(after.season, 2028);
    assert.equal(after.currentTeamId, 'T30');
    assert.equal(after.tradeable, true, '轉輪退回舊做法後次輪籤應恢復可交易');
  }
  // 對照：順延退回舊做法（無乾淨籤可合併、保護續留）時仍不可交易
  {
    const pick = syntheticProtectedPick({ id: 'PICK-ROLLOVER-FALLBACK-7C', rolloversUsed: 0, tradeable: false });
    const league = buildSyntheticLeague(pick);
    const r1Next = league.picks.find((p) => p.originalTeamId === 'T01' && p.season === 2028 && p.round === 1)!;
    r1Next.owedTeamId = 'T30';
    const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(2), draftOpen: true });
    assert.equal(actions.find((a) => a.pickId === pick.id)?.action, 'rollover');
    const after = afterSettle(league, pick.id);
    assert.equal(after.season, 2028);
    assert.equal(after.protection !== null, true);
    assert.equal(after.tradeable, false, '保護續留的順延籤仍不可交易');
  }
});

// ------------------------------------------------------------------ 結算：有條件狀態清除

test('結算：LAL 2028 首輪／次輪結算後可交易（有條件狀態清除）', () => {
  const { league } = buildRealPickLeague();
  const r1 = realPick(league, 'LAL', 2028, 1);
  const r2 = realPick(league, 'LAL', 2028, 2);
  assert.equal(r1.tradeable, false);
  assert.equal(r2.tradeable, false);
  const order = draftOrderFor({ LAL: 30 }, { LAL: 52 });
  const actions = settleDraftPicksForSeason(league, 2028, { draftOrder: order, draftOpen: true });
  assert.equal(actions.find((a) => a.pickId === r1.id)?.action, 'keep');
  assert.equal(actions.find((a) => a.pickId === r2.id)?.action, 'keep');
  const r1After = afterSettle(league, r1.id);
  const r2After = afterSettle(league, r2.id);
  assert.equal(r1After.tradeable, true);
  assert.equal(r1After.protection, null);
  assert.equal(r1After.status, 'held');
  assert.equal(r2After.tradeable, true);
  assert.equal(r2After.protection, null);
  assert.equal(r2After.status, 'held');
  // 總覽持有與選秀順位持有方一致：LAL 持有第 30 與第 52 順位
  const { slots } = buildDraftSlots(league, 2028, orderArrays(order));
  assert.equal(slots.find((s) => s.round === 1 && s.originalTeamId === 'LAL')?.holderTeamId, 'LAL');
  assert.equal(slots.find((s) => s.round === 2 && s.originalTeamId === 'LAL')?.holderTeamId, 'LAL');
});

test('結算：保護觸發但無債權人時義務消滅、不順延（不憑空產生下一年條件籤）', () => {
  const pick = syntheticProtectedPick({
    id: 'PICK-NO-CREDITOR',
    owedTeamId: null,
    currentTeamId: 'T01',
    ownerTeamId: 'T01',
    tradeable: false,
    protection: { topN: 3, rolloverYears: 2, convertsToSecondRound: false },
  });
  const league = buildSyntheticLeague(pick);
  const before2028 = league.picks.find((p) => p.originalTeamId === 'T01' && p.season === 2028 && p.round === 1)!;
  const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: syntheticOrder(2), draftOpen: true });
  const action = actions.find((a) => a.pickId === pick.id)!;
  assert.equal(action.action, 'keep');
  assert.match(action.note, /義務消滅/);
  const after = afterSettle(league, pick.id);
  assert.equal(after.protection, null);
  assert.equal(after.tradeable, true);
  // 下一年同輪籤未被憑空加上債權／保護
  const after2028 = afterSettle(league, before2028.id);
  assert.equal(after2028.owedTeamId, null);
  assert.equal(after2028.protection, null);
  assert.equal(after2028.tradeable, true);
});

test('結算：舊存檔摘要字串（LAC 2028）亦能正確觸發保護', () => {
  const pick = syntheticProtectedPick({
    id: 'PICK-OLD-SAVE',
    originalTeamId: 'LAC',
    currentTeamId: 'PHI',
    ownerTeamId: 'PHI',
    owedTeamId: 'PHI',
    tradeable: false,
    protection: '條件轉讓 LAC/PHI（BOS相關，保護 LAC 1-16; PHI 9-30）',
  });
  const league = buildSyntheticLeague(pick);
  // 順位表：LAC 第 4 順位（其餘隊隨意遞補；slotFor 只查原屬球隊）。
  const order = {
    round1: new Map<string, number>([['LAC', 4], ...TEAM_IDS_30.map((id, i) => [id, i + 1] as [string, number])]),
    round2: new Map<string, number>(TEAM_IDS_30.map((id, i) => [id, 31 + i] as [string, number])),
  };
  const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: order, draftOpen: true });
  const action = actions.find((a) => a.pickId === pick.id)!;
  assert.equal(action.action, 'rollover');
});
