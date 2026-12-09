/** 階段 6 第二波單元測試：樂透與選秀順位。跑法：node --test tests/lottery.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import {
  lotteryTeams,
  lotteryCombinations,
  drawLottery,
  buildDraftOrder,
  buildDraftSlots,
  lotteryOddsTable,
} from '../src/lib/lottery.ts';
import { settleDraftPicksForSeason, rebuildExpiredDraftPicks, detectExpiredDraftPicks } from '../src/lib/trade.ts';
import { buildThirtyTeamLeague, TEAM_IDS_30 } from './phase6-helpers.ts';
import type { DraftPick } from '../src/types.ts';

test('樂透機率表：與 NBA 現行表一致（查核 2026-12-09：Hoops Rumors／SI／Athlon）', () => {
  assert.deepEqual([...lotteryOddsTable()], [14.0, 14.0, 14.0, 12.5, 10.5, 9.0, 7.5, 6.0, 4.5, 3.0, 2.0, 1.5, 1.0, 0.5]);
  assert.deepEqual([...BALANCE.draft.lotteryOdds], [...lotteryOddsTable()]);
  const total = lotteryOddsTable().reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(total - 100) < 1e-9, `機率總和 ${total}`);
});

test('樂透參賽隊伍：戰績最差 14 隊、由差到好', () => {
  const { league } = buildThirtyTeamLeague();
  const seeds = lotteryTeams(league);
  assert.equal(seeds.length, 14);
  assert.deepEqual(seeds.map((s) => s.teamId), TEAM_IDS_30.slice(0, 14));
  assert.deepEqual(seeds.map((s) => s.wins), [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28]);
});

test('樂透機率：10 萬次模擬，每隊狀元機率誤差 <0.5pp', () => {
  const { league } = buildThirtyTeamLeague();
  const counts = new Map<string, number>();
  const N = 100_000;
  for (let i = 0; i < N; i++) {
    const result = drawLottery(league, createRng(1000 + i));
    const first = result.entries.find((e) => e.finalPick === 1)!;
    counts.set(first.teamId, (counts.get(first.teamId) ?? 0) + 1);
  }
  const odds = lotteryOddsTable();
  const seeds = lotteryTeams(league);
  for (let i = 0; i < 14; i++) {
    const teamId = seeds[i]!.teamId;
    const actual = ((counts.get(teamId) ?? 0) / N) * 100;
    const expected = odds[i]!;
    assert.ok(Math.abs(actual - expected) < 0.5, `${teamId}（第 ${i + 1} 差）狀元機率 ${actual.toFixed(3)}% vs 預期 ${expected}%`);
  }
  // 抽出的前 4 名互不相同、其餘 10 隊照戰績
  const once = drawLottery(league, createRng(42));
  assert.equal(new Set(once.topFour).size, 4);
  assert.equal(once.revealOrder.length, 14);
  assert.equal(once.revealOrder[13], once.topFour[0]); // 最後揭曉狀元
  assert.equal(once.revealOrder[0], once.entries.find((e) => e.finalPick === 14)!.teamId);
  for (const e of once.entries) {
    assert.equal(e.finalPick, once.entries.filter((x) => x.finalPick === e.finalPick).length === 1 ? e.finalPick : -1);
  }
});

test('樂透同戰績：平分該段組合數（兩隊並列第 4 差各 11.5%）', () => {
  const wins = TEAM_IDS_30.map((_, i) => 15 + i);
  wins[3] = 20;
  wins[4] = 20; // T04、T05 並列第 4 差（20 勝）
  wins[5] = 22;
  const { league } = buildThirtyTeamLeague({ wins });
  const seeds = lotteryTeams(league);
  assert.equal(seeds[3]!.teamId, 'T04');
  assert.equal(seeds[4]!.teamId, 'T05');
  const combos = lotteryCombinations(seeds);
  const t04 = combos.find((c) => c.teamId === 'T04')!;
  const t05 = combos.find((c) => c.teamId === 'T05')!;
  assert.equal(t04.combinations, 115);
  assert.equal(t05.combinations, 115);
  assert.equal(t04.oddsPct, 11.5);
  assert.equal(t05.oddsPct, 11.5);
  // 組合數總和恆為 1000
  assert.equal(combos.reduce((s, c) => s + c.combinations, 0), 1000);
  // 三隊並列最差：各 140 組
  const wins3 = TEAM_IDS_30.map((_, i) => 15 + i);
  wins3[1] = 15;
  wins3[2] = 15;
  const league3 = buildThirtyTeamLeague({ wins: wins3 }).league;
  const combos3 = lotteryCombinations(lotteryTeams(league3));
  for (const id of ['T01', 'T02', 'T03']) {
    assert.equal(combos3.find((c) => c.teamId === id)!.combinations, 140);
  }
});

test('選秀順位：樂透前 14＋15–30 照戰績、冠軍最後一名', () => {
  const { league } = buildThirtyTeamLeague();
  const lottery = drawLottery(league, createRng(7));
  const order = buildDraftOrder(league, lottery, createRng(7));
  assert.equal(order.round1.length, 30);
  assert.equal(order.round2.length, 30);
  assert.equal(new Set([...order.round1, ...order.round2]).size, 30);
  // 前 14 為樂透結果
  assert.deepEqual(order.round1.slice(0, 14), lottery.entries.sort((a, b) => a.finalPick - b.finalPick).map((e) => e.teamId));
  // 冠軍（T30，44 勝）最後一名、亞軍（T29）倒數第二
  assert.equal(order.round1[29], 'T30');
  assert.equal(order.round1[28], 'T29');
  // 分區決賽另兩隊（T27、T28）在最後 4 順位內
  assert.ok(order.round1.slice(26, 28).includes('T27'));
  assert.ok(order.round1.slice(26, 28).includes('T28'));
  // 次輪 31–60 照戰績由差到好（T01 最差第 31、T30 最好第 60）
  assert.equal(order.round2[0], 'T01');
  assert.equal(order.round2[29], 'T30');
  // slotByTeam 與順序一致
  assert.equal(order.slotByTeam.round1.get('T01'), lottery.entries.find((e) => e.teamId === 'T01')!.finalPick);
  assert.equal(order.slotByTeam.round2.get('T30'), 60);
});

test('樂透後保護結算：觸發順延、未觸發移交、寫進紀錄', () => {
  const { league } = buildThirtyTeamLeague();
  const lottery = drawLottery(league, createRng(11));
  const order = buildDraftOrder(league, lottery, createRng(11));
  // 找一隊樂透順位在保護內（≤3）與一隊在保護外（>3）
  const inTop3 = lottery.entries.find((e) => e.finalPick <= 3)!;
  const outTop3 = lottery.entries.find((e) => e.finalPick > 3)!;
  const mkProtected = (teamId: string): DraftPick => ({
    id: `PICK-${teamId}-2027-R1`,
    currentTeamId: 'T30',
    originalTeamId: teamId,
    season: 2027,
    round: 1,
    protection: { topN: 3, rolloverYears: 2, convertsToSecondRound: false },
    status: 'held',
    owedTeamId: 'T30',
    rolloversUsed: 0,
    ownerTeamId: 'T30',
    tradeable: true,
    source: 'estimated',
  });
  const pickIn = mkProtected(inTop3.teamId);
  const pickOut = mkProtected(outTop3.teamId);
  // 以這兩張受保護選秀權取代該隊同年首輪（其餘選秀權照舊）
  league.picks = league.picks.filter((p) => !(p.season === 2027 && p.round === 1 && (p.originalTeamId === inTop3.teamId || p.originalTeamId === outTop3.teamId)));
  league.picks.push(pickIn, pickOut);
  league.draftPicks = league.picks;
  const actions = settleDraftPicksForSeason(league, 2027, { draftOrder: order.slotByTeam, draftOpen: true });
  const afterIn = league.picks.find((p) => p.id === pickIn.id)!;
  const afterOut = league.picks.find((p) => p.id === pickOut.id)!;
  // 保護內（順位 ≤3）：順延合併到下一年同輪（原隊持有、債權保留）
  const rollover = actions.find((a) => a.pickId === pickIn.id);
  assert.equal(rollover?.action, 'rollover');
  assert.equal(afterIn.currentTeamId, inTop3.teamId);
  assert.equal(afterIn.status, 'held');
  // 債權已移至下一年同輪選秀權：原物件清除債權與保護，下一年物件承接
  assert.equal(afterIn.owedTeamId, null);
  assert.equal(afterIn.protection, null);
  const mergedNext = league.picks.find((p) => p.originalTeamId === inTop3.teamId && p.season === 2028 && p.round === 1)!;
  assert.equal(mergedNext.owedTeamId, 'T30');
  assert.equal((mergedNext.protection as { topN: number }).topN, 3);
  assert.equal(mergedNext.rolloversUsed, 1);
  assert.equal(mergedNext.tradeable, false);
  // 保護外：移交給受讓球隊
  const convey = actions.find((a) => a.pickId === pickOut.id);
  assert.equal(convey?.action, 'convey');
  assert.equal(afterOut.status, 'conveyed');
  assert.equal(afterOut.currentTeamId, 'T30');
  // 其餘自家選秀權在 draftOpen 模式下保留（keep，不作廢）
  const kept = actions.filter((a) => a.action === 'keep');
  assert.ok(kept.length > 0);
  assert.ok(!actions.some((a) => a.action === 'expire'));
  // 寫進異動紀錄
  assert.ok(league.transactions.some((t) => t.pickIds.includes(pickIn.id)));
  assert.ok(league.transactions.some((t) => t.pickIds.includes(pickOut.id)));
});

test('選秀順位持有者：移交者歸受讓球隊、沒收者跳過、無物件者歸原屬球隊', () => {
  const { league } = buildThirtyTeamLeague();
  const lottery = drawLottery(league, createRng(13));
  const order = buildDraftOrder(league, lottery, createRng(13));
  // T01 的 2027 首輪已交易給 T30（conveyed）
  const t01r1 = league.picks.find((p) => p.originalTeamId === 'T01' && p.season === 2027 && p.round === 1)!;
  t01r1.status = 'conveyed';
  t01r1.currentTeamId = 'T30';
  t01r1.owedTeamId = 'T30';
  // T02 的 2027 首輪被聯盟沒收
  const t02r1 = league.picks.find((p) => p.originalTeamId === 'T02' && p.season === 2027 && p.round === 1)!;
  t02r1.status = 'forfeited';
  // T03 的 2027 次輪無物件（刪掉，模擬舊存檔缺口）
  league.picks = league.picks.filter((p) => !(p.originalTeamId === 'T03' && p.season === 2027 && p.round === 2));
  league.draftPicks = league.picks;
  const { slots } = buildDraftSlots(league, 2027, order);
  assert.equal(slots.length, 60);
  const t01Slot = slots.find((s) => s.originalTeamId === 'T01' && s.round === 1)!;
  assert.equal(t01Slot.holderTeamId, 'T30');
  assert.equal(t01Slot.pickId, t01r1.id);
  const t02Slot = slots.find((s) => s.originalTeamId === 'T02' && s.round === 1)!;
  assert.equal(t02Slot.forfeited, true);
  const t03r2 = slots.find((s) => s.originalTeamId === 'T03' && s.round === 2)!;
  assert.equal(t03r2.holderTeamId, 'T03');
  assert.equal(t03r2.pickId, null);
});

test('舊存檔作廢選秀權：本屆者重建、更早者列為失去、不默默改資料', () => {
  const { league } = buildThirtyTeamLeague();
  const mkExpired = (teamId: string, season: number): DraftPick => ({
    id: `PICK-${teamId}-${season}-R1`,
    currentTeamId: teamId,
    originalTeamId: teamId,
    season,
    round: 1,
    protection: null,
    status: 'expired',
    owedTeamId: null,
    rolloversUsed: 0,
    ownerTeamId: teamId,
    tradeable: false,
    source: 'estimated',
  });
  const thisYear = mkExpired('T05', 2027);
  const oldYear = mkExpired('T06', 2026);
  league.picks = league.picks.filter((p) => !(p.originalTeamId === 'T05' && p.season === 2027 && p.round === 1) && !(p.originalTeamId === 'T06' && p.season === 2026 && p.round === 1));
  league.picks.push(thisYear, oldYear);
  league.draftPicks = league.picks;
  // 偵測只讀、不改資料
  const before = league.picks.find((p) => p.id === thisYear.id)!;
  const notice = detectExpiredDraftPicks(league, 2027);
  assert.equal(notice.restorable.length, 1);
  assert.equal(notice.lost.length, 1);
  assert.equal(before.status, 'expired');
  // 重建：本屆恢復持有、更早者保持作廢
  const { restored, lost } = rebuildExpiredDraftPicks(league, 2027);
  assert.equal(restored.length, 1);
  assert.equal(lost.length, 1);
  const after = league.picks.find((p) => p.id === thisYear.id)!;
  assert.equal(after.status, 'held');
  assert.equal(after.currentTeamId, 'T05');
  assert.equal(after.tradeable, true);
  assert.equal(league.picks.find((p) => p.id === oldYear.id)!.status, 'expired');
  // 寫進異動紀錄（明示重建原因）
  assert.ok(league.transactions.some((t) => t.pickIds.includes(thisYear.id) && t.description.includes('重建')));
});
