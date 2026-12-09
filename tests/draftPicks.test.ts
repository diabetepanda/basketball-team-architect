/**
 * 階段 5 整合測試：真實選秀權歸屬套用（draft-picks-2026-27.json）
 * ============================================================
 * 覆蓋：小 fixture 映射（直送／條件／沒收／互換池）、真實資料覆蓋率、
 * 冪等、沒收與有條件持有的交易封鎖、Stepien 新缺口判定。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { TEAMS_META } from '../src/config.ts';
import {
  applyDraftPickOwnership,
  applyDraftPickOwnershipToPicks,
  createInitialDraftPicks,
  ensureDraftPicks,
  normalizeDraftPick,
  validateTrade,
  type DraftPickOwnershipData,
} from '../src/lib/trade.ts';
import { DRAFT_PICK_OWNERSHIP } from '../src/lib/draftPickOwnershipData.ts';
import { mkLeague, mkTeam, mkPlayer } from './phase4-helpers.ts';
import { buildTwoTeamLeague, TRADE_AI_DATE } from './tradeAi-helpers.ts';

const FIXTURE: DraftPickOwnershipData = {
  AAA: {
    '2027': {
      '1': [{ origin: 'AAA', holder: 'BBB', protection: null, type: 'direct', note: '' }],
    },
  },
  BBB: {
    '2027': {
      '1': [{ origin: 'BBB', holder: 'AAA', protection: '1-4', type: 'conditional', note: '' }],
    },
  },
  CCC: {
    '2027': {
      '1': [{ origin: 'CCC', holder: null, protection: null, type: 'forfeited', note: '' }],
    },
  },
  DDD: {
    '2027': {
      '1': [{ origin: 'DDD/EEE', holder: 'DDD', protection: null, type: 'pool', note: '' }],
    },
  },
};

function fixtureTeams() {
  return ['AAA', 'BBB', 'CCC', 'DDD', 'EEE'].map((id) => ({ id } as never));
}

test('選秀權歸屬套用（小 fixture）：直送／條件／沒收／互換池', () => {
  const picks = createInitialDraftPicks(fixtureTeams() as never, 2027, FIXTURE);
  const get = (id: string) => picks.find((p) => p.id === id)!;
  // AAA 首輪直送 BBB：無保護、可交易
  const aaa = get('PICK-AAA-2027-R1');
  assert.equal(aaa.currentTeamId, 'BBB');
  assert.equal(aaa.owedTeamId, 'BBB');
  assert.equal(aaa.tradeable, true);
  // BBB 首輪條件轉讓給 AAA（前 4 順位保護）：有條件持有、不可直接交易
  const bbb = get('PICK-BBB-2027-R1');
  assert.equal(bbb.currentTeamId, 'AAA');
  assert.equal(bbb.tradeable, false);
  assert.deepEqual(bbb.protection, { topN: 4, rolloverYears: 2, convertsToSecondRound: false });
  // CCC 首輪沒收
  const ccc = get('PICK-CCC-2027-R1');
  assert.equal(ccc.status, 'forfeited');
  assert.equal(ccc.tradeable, false);
  // DDD／EEE 互換池：不預判贏家，兩支籤皆維持原屬、有條件持有
  const ddd = get('PICK-DDD-2027-R1');
  assert.equal(ddd.currentTeamId, 'DDD');
  assert.equal(ddd.tradeable, false);
  assert.match(String(ddd.protection), /互換池/);
  const eee = get('PICK-EEE-2027-R1');
  assert.equal(eee.currentTeamId, 'EEE');
  assert.equal(eee.tradeable, false);
});

test('選秀權歸屬覆蓋率（真實資料，2026-12-09 查核）', () => {
  const teams = TEAMS_META.map((t) => ({ id: t.id } as never));
  const picks = createInitialDraftPicks(teams as never, 2027);
  const c = applyDraftPickOwnershipToPicks(picks, DRAFT_PICK_OWNERSHIP);
  assert.deepEqual(c.firstRound, { total: 210, real: 83, default: 119, forfeited: 5, noData: 3, skippedTraded: 0 });
  assert.deepEqual(c.secondRound, { total: 210, real: 147, default: 57, forfeited: 0, noData: 6, skippedTraded: 0 });
  // 無資料的 9 格（研究缺口，見 phase5-design.md，不編造）
  assert.deepEqual([...c.noDataSlots].sort(), [
    'ATL 2033 R2', 'BOS 2032 R2', 'BOS 2033 R2', 'CHI 2029 R2', 'ORL 2029 R2',
    'PHI 2028 R2', 'TOR 2031 R1', 'TOR 2033 R1', 'WAS 2029 R1',
  ]);
  // 抽查：LAC 2030–2033 首輪皆沒收；IND 2029 首輪沒收（縱有給 LAC 的直送條目）
  for (const y of [2030, 2031, 2032, 2033]) {
    assert.equal(picks.find((p) => p.id === `PICK-LAC-${y}-R1`)!.status, 'forfeited', `LAC ${y} R1`);
  }
  assert.equal(picks.find((p) => p.id === 'PICK-IND-2029-R1')!.status, 'forfeited');
  // 抽查：DAL 2027 首輪條件給 CHA（前 2 順位保護）
  const dal = picks.find((p) => p.id === 'PICK-DAL-2027-R1')!;
  assert.equal(dal.currentTeamId, 'CHA');
  assert.equal(dal.tradeable, false);
  assert.deepEqual(dal.protection, { topN: 2, rolloverYears: 2, convertsToSecondRound: false });
});

test('選秀權歸屬套用冪等：重複套用結果相同', () => {
  const teams = TEAMS_META.map((t) => ({ id: t.id } as never));
  const picks = createInitialDraftPicks(teams as never, 2027);
  const c1 = applyDraftPickOwnershipToPicks(picks, DRAFT_PICK_OWNERSHIP);
  const snapshot = JSON.stringify(picks);
  const c2 = applyDraftPickOwnershipToPicks(picks, DRAFT_PICK_OWNERSHIP);
  assert.deepEqual(c2, c1);
  assert.equal(JSON.stringify(picks), snapshot);
  // 已在遊戲中被交易過的選秀權不覆寫
  const dal = picks.find((p) => p.id === 'PICK-DAL-2027-R1')!;
  dal.currentTeamId = 'BOS'; // 遊戲中被交易到 BOS
  const c3 = applyDraftPickOwnershipToPicks(picks, DRAFT_PICK_OWNERSHIP);
  assert.equal(c3.skippedTradedPickIds.includes('PICK-DAL-2027-R1'), true);
  assert.equal(dal.currentTeamId, 'BOS');
});

test('沒收與有條件持有的選秀權不可交易', () => {
  const { league } = buildTwoTeamLeague();
  const fp = league.picks.find((p) => p.currentTeamId === 'T1' && p.season === 2027 && p.round === 1)!;
  fp.status = 'forfeited';
  const v1 = validateTrade(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p7'], toPlayers: ['T2-p7'], fromPicks: [fp.id], toPicks: [],
  }, TRADE_AI_DATE);
  assert.equal(v1.ok, false);
  assert.ok(v1.violations.some((v) => v.includes('forfeited')), v1.violations.join('；'));
  const cp = league.picks.find((p) => p.currentTeamId === 'T2' && p.season === 2027 && p.round === 1)!;
  cp.tradeable = false;
  const v2 = validateTrade(league, {
    fromTeamId: 'T2', toTeamId: 'T1',
    fromPlayers: ['T2-p7'], toPlayers: ['T1-p7'], fromPicks: [cp.id], toPicks: [],
  }, TRADE_AI_DATE);
  assert.equal(v2.ok, false);
  assert.ok(v2.violations.some((v) => v.includes('有條件持有')), v2.violations.join('；'));
});

test('Stepien：沒收造成的既有缺口不擋交易；交易本身造成的新缺口才擋', () => {
  const { league } = buildTwoTeamLeague();
  // T2 的 2030、2031 首輪皆沒收（既有缺口，非交易造成）
  for (const y of [2030, 2031]) {
    const p = league.picks.find((x) => x.currentTeamId === 'T2' && x.season === y && x.round === 1)!;
    p.status = 'forfeited';
  }
  // 純球員交易不應被 Stepien 擋下（舊版會因交易後連續兩年無首輪而擋下所有交易）
  const ok = validateTrade(league, {
    fromTeamId: 'T2', toTeamId: 'T1',
    fromPlayers: ['T2-p7'], toPlayers: ['T1-p7'], fromPicks: [], toPicks: [],
  }, TRADE_AI_DATE);
  assert.equal(ok.ok, true, ok.violations.join('；'));
  // 但交易本身造成的新缺口仍擋：T1 同時送出 2027、2028 首輪
  const p27 = league.picks.find((x) => x.currentTeamId === 'T1' && x.season === 2027 && x.round === 1)!;
  const p28 = league.picks.find((x) => x.currentTeamId === 'T1' && x.season === 2028 && x.round === 1)!;
  const bad = validateTrade(league, {
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p7'], toPlayers: ['T2-p7'], fromPicks: [p27.id, p28.id], toPicks: [],
  }, TRADE_AI_DATE);
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('Stepien')), bad.violations.join('；'));
});

test('normalizeDraftPick：forfeited 狀態與明確 tradeable 皆保留', () => {
  const p = normalizeDraftPick({
    id: 'PICK-X-2030-R1', currentTeamId: 'X', originalTeamId: 'X',
    season: 2030, round: 1, protection: null, status: 'forfeited',
    owedTeamId: null, rolloversUsed: 0, ownerTeamId: 'X', tradeable: false,
  });
  assert.equal(p.status, 'forfeited');
  assert.equal(p.tradeable, false);
  const q = normalizeDraftPick({
    id: 'PICK-Y-2027-R1', currentTeamId: 'Y', originalTeamId: 'Y',
    season: 2027, round: 1, protection: null, status: 'held',
    owedTeamId: null, rolloversUsed: 0, ownerTeamId: 'Y', tradeable: false,
  });
  assert.equal(q.status, 'held');
  assert.equal(q.tradeable, false, '有條件持有者 tradeable=false 須保留，不可被 status 蓋掉');
});

test('applyDraftPickOwnership：聯盟層套用並同步各隊 draftPickIds', () => {
  const t1 = mkTeam('AAA', []);
  const t2 = mkTeam('BBB', []);
  const league = mkLeague([t1, t2], [], { currentDate: TRADE_AI_DATE, phase: 'offseason', userTeamId: 'AAA' });
  ensureDraftPicks(league);
  const c = applyDraftPickOwnership(league, FIXTURE);
  // 聯盟只有 AAA／BBB 兩隊：AAA 首輪直送 BBB、BBB 首輪條件給 AAA，皆為 real
  assert.equal(c.firstRound.real, 2);
  assert.equal(c.firstRound.forfeited, 0, 'CCC 不在此聯盟中，沒收條目不產生格子');
  // AAA 的 2027 首輪已給 BBB：AAA 的 draftPickIds 不含它，BBB 含它
  assert.ok(!t1.draftPickIds.includes('PICK-AAA-2027-R1'));
  assert.ok(t2.draftPickIds.includes('PICK-AAA-2027-R1'));
});
