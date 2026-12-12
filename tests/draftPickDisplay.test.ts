/**
 * 階段 5 修正回合測試：選秀權顯示、來源標示、版本設定
 * ============================================================
 * 跑法：node --test tests/draftPickDisplay.test.ts
 * 覆蓋：
 * - formatDraftPick：第一輪／第二輪／受保護選秀權的顯示（輪次字元不得遺失）；
 * - formatDraftPickWithOrigin：附原屬球隊的顯示；
 * - draftPickSourceFor：全量 420 格對照真實歸屬資料，real 411 格／estimated 9 格，
 *   9 格研究缺口須與研究檔 meta.noDataSlots 一致；
 * - normalizeDraftPickSource／draftPickSourceOf：舊存檔缺欄位預設 estimated；
 * - VERSION／PHASE：階段文字唯一來源為「階段 5 修正回合」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PHASE, VERSION, phaseLabel } from '../src/config.ts';
import {
  draftPickProtectionText,
  draftPickRoundZh,
  formatDraftPick,
  formatDraftPickWithOrigin,
} from '../src/lib/draftPickDisplay.ts';
import {
  DRAFT_PICK_NO_DATA_SLOTS,
  draftPickSourceFor,
  draftPickSourceOf,
  isDraftPickNoDataSlot,
  normalizeDraftPickSource,
} from '../src/lib/draftPickSource.ts';
import { DRAFT_PICK_OWNERSHIP } from '../src/lib/draftPickOwnershipData.ts';
import { TEAMS_META } from '../src/config.ts';

// ------------------------------------------------------------------ 顯示

test('formatDraftPick：第一輪／第二輪顯示完整，輪次字元不得遺失', () => {
  assert.equal(formatDraftPick({ season: 2027, round: 1 }), '2027 年第一輪選秀權');
  assert.equal(formatDraftPick({ season: 2033, round: 2 }), '2033 年第二輪選秀權');
  // 過去的 bug 形：「2033 年第 次輪選秀權」「2027 年第 首輪選秀權」
  // （第與輪之間缺字）。新寫法不帶「第」字，輪次字元不可能單獨遺失。
  for (const s of [
    formatDraftPick({ season: 2027, round: 1 }),
    formatDraftPick({ season: 2033, round: 2 }),
  ]) {
    assert.ok(!s.includes('第 '), `不得出現「第 」殘缺寫法：${s}`);
    assert.ok(!s.includes('第次'), `不得出現殘缺寫法：${s}`);
    assert.ok(!s.includes('第首'), `不得出現殘缺寫法：${s}`);
  }
  // 字串型 round 亦接受
  assert.equal(formatDraftPick({ season: 2027, round: '1' }), '2027 年第一輪選秀權');
  assert.equal(formatDraftPick({ season: 2033, round: '2' }), '2033 年第二輪選秀權');
});

test('formatDraftPick：受保護選秀權附加保護說明', () => {
  assert.equal(
    formatDraftPick({ season: 2027, round: 1, protection: { topN: 4, rolloverYears: 2, convertsToSecondRound: false } }),
    '2027 年第一輪選秀權（前 4 順位保護）',
  );
  assert.equal(
    formatDraftPick({ season: 2027, round: 1, protection: { topN: 14, rolloverYears: 2, convertsToSecondRound: true } }),
    '2027 年第一輪選秀權（前 14 順位保護，順延到期轉第二輪）',
  );
  // 字串寫法 '1-4' 轉為制式說法
  assert.equal(
    formatDraftPick({ season: 2027, round: 1, protection: '1-4' }),
    '2027 年第一輪選秀權（前 4 順位保護）',
  );
  // 無保護不附加
  assert.equal(formatDraftPick({ season: 2027, round: 1, protection: null }), '2027 年第一輪選秀權');
  // 次輪區間保護原樣保留
  assert.equal(
    draftPickProtectionText('31-55'),
    '31-55',
  );
});

test('formatDraftPick：輪次不明時不編造輪次', () => {
  assert.equal(draftPickRoundZh(1), '第一輪');
  assert.equal(draftPickRoundZh(2), '第二輪');
  assert.equal(draftPickRoundZh(3), null);
  assert.equal(draftPickRoundZh('x'), null);
  assert.equal(formatDraftPick({ season: 2033, round: 3 }), '2033 年選秀權');
});

test('formatDraftPickWithOrigin：附原屬球隊，不重複保護文字', () => {
  assert.equal(
    formatDraftPickWithOrigin({ season: 2033, round: 2, originalTeamId: 'SAC' }),
    '2033 年第二輪選秀權（原屬 SAC）',
  );
  assert.equal(
    formatDraftPickWithOrigin({
      season: 2027, round: 1, originalTeamId: 'NOP',
      protection: { topN: 4, rolloverYears: 2, convertsToSecondRound: false },
    }),
    '2027 年第一輪選秀權（原屬 NOP，前 4 順位保護）',
  );
  // 無原屬球隊時退回基本顯示
  assert.equal(
    formatDraftPickWithOrigin({ season: 2027, round: 1 }),
    '2027 年第一輪選秀權',
  );
});

// ------------------------------------------------------------------ 來源標示

test('draftPickSourceFor：全量 420 格，real 411 格／estimated 9 格', () => {
  const estimated: string[] = [];
  let real = 0;
  for (const t of TEAMS_META) {
    for (let y = 2027; y <= 2033; y++) {
      for (const round of [1, 2] as const) {
        const s = draftPickSourceFor(t.id, y, round, DRAFT_PICK_OWNERSHIP);
        if (s === 'real') real += 1;
        else estimated.push(`${t.id} ${y} R${round}`);
      }
    }
  }
  assert.equal(real, 411);
  assert.deepEqual([...estimated].sort(), [...DRAFT_PICK_NO_DATA_SLOTS].sort());
});

test('draftPickSourceFor：9 格研究缺口與沒收 5 張的來源', () => {
  // 9 格無資料 → estimated
  for (const slot of DRAFT_PICK_NO_DATA_SLOTS) {
    const [team, year, r] = slot.split(' ');
    assert.equal(
      draftPickSourceFor(team, Number(year), Number(r.slice(1)) as 1 | 2, DRAFT_PICK_OWNERSHIP),
      'estimated',
      slot,
    );
    assert.equal(isDraftPickNoDataSlot(team, Number(year), Number(r.slice(1)) as 1 | 2), true, slot);
  }
  // 非缺口 → real
  assert.equal(isDraftPickNoDataSlot('ATL', 2027, 1), false);
  // 被沒收的 5 張亦經 RealGM 查核確認 → real（不是 estimated）
  assert.equal(draftPickSourceFor('IND', 2029, 1, DRAFT_PICK_OWNERSHIP), 'real');
  for (const y of [2030, 2031, 2032, 2033]) {
    assert.equal(draftPickSourceFor('LAC', y, 1, DRAFT_PICK_OWNERSHIP), 'real', `LAC ${y} R1`);
  }
});

test('normalizeDraftPickSource／draftPickSourceOf：舊存檔缺欄位預設 estimated', () => {
  assert.equal(normalizeDraftPickSource('real'), 'real');
  assert.equal(normalizeDraftPickSource('estimated'), 'estimated');
  assert.equal(normalizeDraftPickSource(undefined), 'estimated');
  assert.equal(normalizeDraftPickSource(null), 'estimated');
  assert.equal(normalizeDraftPickSource('unknown'), 'estimated');
  assert.equal(normalizeDraftPickSource(1), 'estimated');
  // 舊存檔物件缺 source 欄位 → estimated（不破壞舊存檔，只補欄位）
  assert.equal(draftPickSourceOf({} as never), 'estimated');
  assert.equal(draftPickSourceOf(null), 'estimated');
  assert.equal(draftPickSourceOf(undefined), 'estimated');
  assert.equal(draftPickSourceOf({ source: 'real' }), 'real');
});

// ------------------------------------------------------------------ 版本設定

test('VERSION／PHASE：階段文字唯一來源為「階段 9B 修正回合：引導式開局與休賽期流程」', () => {
  assert.equal(VERSION.phase, '階段 9');
  assert.equal(VERSION.phaseNumber, 9);
  // 階段 9B：round 為「B」、label 為「階段 9B 修正回合：引導式開局與休賽期流程」；
  // 舊斷言（階段 9 修正回合）為階段 9 修正回合的寫法。
  assert.equal(VERSION.round, 'B');
  assert.equal(VERSION.label, '階段 9B 修正回合：引導式開局與休賽期流程');
  assert.equal(VERSION.baseCommit, '66bbd0e');
  assert.equal(PHASE, '階段 9');
  assert.equal(phaseLabel(), '階段 9B 修正回合：引導式開局與休賽期流程');
  assert.equal(phaseLabel(), VERSION.label);
  // 不得再是舊的階段 6 文字
  assert.ok(!VERSION.label.includes('階段 6'), VERSION.label);
});

// ------------------------------------------------------------------ 接線（階段 5 修正回合）：source 寫入 trade.ts 三處
import {
  applyDraftPickOwnershipToPicks,
  createInitialDraftPicks,
  normalizeDraftPick,
} from '../src/lib/trade.ts';

test('接線：createInitialDraftPicks 未傳 ownership 時 420 張皆為 estimated', () => {
  const picks = createInitialDraftPicks(TEAMS_META as never, 2027);
  assert.equal(picks.length, 420);
  assert.ok(picks.every((p) => p.source === 'estimated'));
});

test('接線：createInitialDraftPicks 傳入 ownership 時 411 real／9 estimated', () => {
  const picks = createInitialDraftPicks(TEAMS_META as never, 2027, DRAFT_PICK_OWNERSHIP);
  const real = picks.filter((p) => p.source === 'real');
  const estimated = picks.filter((p) => p.source === 'estimated');
  assert.equal(real.length, 411);
  assert.equal(estimated.length, 9);
  assert.deepEqual(
    estimated.map((p) => `${p.originalTeamId} ${p.season} R${p.round}`).sort(),
    [...DRAFT_PICK_NO_DATA_SLOTS].sort(),
  );
  // 被沒收的 5 張亦經查核確認 → real
  const forfeited = picks.filter((p) => p.status === 'forfeited');
  assert.equal(forfeited.length, 5);
  assert.ok(forfeited.every((p) => p.source === 'real'));
  // 預設（自家未交易）176 張亦為 real，不是 estimated
  const own = picks.filter((p) => p.source === 'real' && p.currentTeamId === p.originalTeamId);
  assert.ok(own.length > 0);
});

test('接線：normalizeDraftPick 舊存檔缺 source 補 estimated，有值者保留', () => {
  const oldSave = normalizeDraftPick({
    id: 'PICK-ATL-2027-R1', currentTeamId: 'ATL', originalTeamId: 'ATL',
    season: 2027, round: 1, protection: null, status: 'held',
  });
  assert.equal(oldSave.source, 'estimated');
  const withReal = normalizeDraftPick({
    id: 'PICK-ATL-2027-R1', currentTeamId: 'ATL', originalTeamId: 'ATL',
    season: 2027, round: 1, protection: null, status: 'held', source: 'real',
  });
  assert.equal(withReal.source, 'real');
  const withBad = normalizeDraftPick({
    id: 'PICK-ATL-2027-R1', currentTeamId: 'ATL', originalTeamId: 'ATL',
    season: 2027, round: 1, protection: null, status: 'held', source: 'bogus',
  });
  assert.equal(withBad.source, 'estimated');
});

test('接線：applyDraftPickOwnershipToPicks 覆寫錯誤 source，冪等', () => {
  const picks = createInitialDraftPicks(TEAMS_META as never, 2027);
  // 故意寫錯：應為 real 者寫 estimated、應為 estimated 者寫 real，套用後須糾正
  const atl2027r1 = picks.find((p) => p.id === 'PICK-ATL-2027-R1') as never as { source: string };
  atl2027r1.source = 'estimated'; // ATL 2027 首輪為條件轉讓（real），套用後應變 real
  const was2029r1 = picks.find((p) => p.id === 'PICK-WAS-2029-R1') as never as { source: string };
  was2029r1.source = 'real'; // 無資料格誤標 real，應被糾正
  const cov = applyDraftPickOwnershipToPicks(picks, DRAFT_PICK_OWNERSHIP);
  assert.equal(cov.firstRound.noData, 3);
  assert.equal(cov.secondRound.noData, 6);
  assert.equal(picks.find((p) => p.id === 'PICK-ATL-2027-R1')?.source, 'real');
  assert.equal(picks.find((p) => p.id === 'PICK-WAS-2029-R1')?.source, 'estimated');
  assert.equal(picks.filter((p) => p.source === 'real').length, 411);
  // 冪等：再套一次結果相同
  const cov2 = applyDraftPickOwnershipToPicks(picks, DRAFT_PICK_OWNERSHIP);
  assert.deepEqual(cov2, cov);
  assert.equal(picks.filter((p) => p.source === 'real').length, 411);
});

test('接線：非 held 選秀權亦同步標示 source（不因狀態跳過）', () => {
  const picks = createInitialDraftPicks(TEAMS_META as never, 2027);
  // 舊存檔已沒收的 IND 2029 首輪（status 已是 forfeited、缺 source）
  const ind = picks.find((p) => p.id === 'PICK-IND-2029-R1') as never as { status: string; source: string };
  ind.status = 'forfeited';
  delete (ind as unknown as Record<string, unknown>).source;
  applyDraftPickOwnershipToPicks(picks, DRAFT_PICK_OWNERSHIP);
  assert.equal(picks.find((p) => p.id === 'PICK-IND-2029-R1')?.source, 'real');
});
