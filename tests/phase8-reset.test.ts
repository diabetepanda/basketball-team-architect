/**
 * 階段 8 單元測試：新遊戲重置與舊存檔遷移。
 * 跑法：node --test tests/phase8-reset.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/config.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { staffByRole, teamStaffPayroll } from '../src/lib/staff.ts';
import { chemistryOf, moraleOf } from '../src/lib/morale.ts';
import type { Player } from '../src/types.ts';

function loadRosterPlayers(): Player[] {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  return (data.players as Player[]).filter((p) => p.teamId);
}

test('新遊戲重置：同種子兩次開局職員、士氣、化學反應完全相同', () => {
  const a = buildLeagueFromRoster(loadRosterPlayers(), { seed: 42 });
  const b = buildLeagueFromRoster(loadRosterPlayers(), { seed: 42 });
  assert.equal(a.staff.length, 180, '開局應有 180 名職員');
  assert.deepEqual(a.staff, b.staff, '同種子職員應完全相同');
  assert.deepEqual(a.playerMorale, b.playerMorale, '同種子士氣應完全相同');
  assert.deepEqual(a.teamChemistry, b.teamChemistry, '同種子化學反應應完全相同');
  // 預設值：士氣 70、化學反應 60；各隊薪資在上限內。
  const somePlayer = a.players.find((p) => p.teamId)!;
  assert.equal(moraleOf(a, somePlayer.id).morale, BALANCE.morale.initial);
  assert.equal(chemistryOf(a, somePlayer.teamId!).score, BALANCE.chemistry.initial);
  for (const t of a.teams) {
    assert.ok(teamStaffPayroll(a, t.id) <= BALANCE.staff.teamSalaryCap, `${t.id} 開局職員薪資不得超上限`);
    assert.ok(staffByRole(a, t.id, 'headCoach'), `${t.id} 應有總教練`);
  }
});

test('新遊戲重置：不同種子開局職員不同（非固定寫死）', () => {
  const a = buildLeagueFromRoster(loadRosterPlayers(), { seed: 1 });
  const b = buildLeagueFromRoster(loadRosterPlayers(), { seed: 2 });
  assert.notDeepEqual(
    a.staff.map((s) => s.name),
    b.staff.map((s) => s.name),
    '不同種子職員姓名應不同',
  );
});

test('舊存檔遷移：缺職員欄位的 7d 舊存檔讀檔不壞、補齊預設職員／士氣／化學反應', () => {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 5 });
  const obj = JSON.parse(serializeLeague(league)) as Record<string, unknown>;
  // 模擬 7d 舊存檔：職員欄位缺失、士氣／化學反應／市場欄位缺失。
  delete obj.staff;
  delete obj.playerMorale;
  delete obj.teamChemistry;
  delete obj.staffMarket;
  delete obj.tradeDemands;
  delete obj.scoutSnapshot;
  delete obj.saveVersion;
  delete obj.saveChecksum;
  const loaded = deserializeLeague(JSON.stringify(obj));
  assert.equal(loaded.staff.length, 180, '遷移後應補齊 180 名職員');
  assert.deepEqual(loaded.playerMorale, {}, '遷移後士氣為空物件（預設 70 由讀取時補）');
  assert.deepEqual(loaded.teamChemistry, {}, '遷移後化學反應為空物件（預設 60 由讀取時補）');
  assert.deepEqual(loaded.staffMarket, [], '遷移後職員市場為空陣列');
  assert.deepEqual(loaded.tradeDemands, [], '遷移後交易要求為空陣列');
  assert.ok(staffByRole(loaded, 'LAL', 'headCoach'), '遷移後 LAL 應有總教練');
  assert.equal(moraleOf(loaded, loaded.players[0]!.id).morale, BALANCE.morale.initial);
  assert.equal(chemistryOf(loaded, 'LAL').score, BALANCE.chemistry.initial);
});

test('舊存檔遷移：舊 Staff 缺 age／hiredOn 時補預設值、遷移具決定性', () => {
  const league = buildLeagueFromRoster(loadRosterPlayers(), { seed: 5 });
  const obj = JSON.parse(serializeLeague(league)) as Record<string, unknown>;
  delete obj.staff;
  delete obj.playerMorale;
  delete obj.teamChemistry;
  delete obj.saveVersion;
  delete obj.saveChecksum;
  const json = JSON.stringify(obj);
  const first = deserializeLeague(json);
  const second = deserializeLeague(json);
  assert.deepEqual(first.staff, second.staff, '同一舊存檔兩次遷移結果應相同');
  for (const s of first.staff) {
    assert.equal(typeof s.age, 'number');
    assert.equal(typeof s.hiredOn, 'string');
    assert.equal(typeof s.contractYearsRemaining, 'number');
    assert.ok(Object.keys(s.skills).length > 0, '職員技能不得為空');
  }
  // 遷移後再存檔、再讀檔：內容穩定（冪等）。
  const reserialized = deserializeLeague(serializeLeague(first));
  assert.deepEqual(reserialized.staff, first.staff);
});
