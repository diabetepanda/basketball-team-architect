/**
 * 階段 7 第三輪修正（7d）：沒有雙向合約。
 * 設計決定是「不做雙向合約」（見 phase7-design.md §11.12）：
 * fillTwoWayRosters 與 signTwoWayContract 皆已刪除，ContractType／
 * signingException 不再含 twoWay，標準名單上限 15 人（休賽期 21 人），
 * 舊存檔的雙向合約讀入時遷移為標準合約、名單併回 rosterIds。
 * 跑法：node --test tests/phase7d-no-two-way.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/config.ts';
import { checkRosterLimits, normalizeContract } from '../src/lib/salary.ts';
import { buildLeagueFromRoster } from '../src/lib/runSeason.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { standardCountOf } from '../src/lib/personnelUtil.ts';
import * as negotiation from '../src/lib/negotiation.ts';
import * as offseason from '../src/lib/offseason.ts';
import { mkPlayer, mkTeam, mkLeague } from './phase4-helpers.ts';
import type { Player } from '../src/types.ts';

describe('7d：雙向合約已移除（函式／型別／簽約）', () => {
  it('fillTwoWayRosters 與 signTwoWayContract 不存在', () => {
    assert.equal('fillTwoWayRosters' in offseason, false, 'offseason 不應再有 fillTwoWayRosters');
    assert.equal('signTwoWayContract' in negotiation, false, 'negotiation 不應再有 signTwoWayContract');
  });

  it('舊雙向合約正規化為標準合約、舊雙向簽約例外歸 null', () => {
    const c = normalizeContract({
      id: 'c1', playerId: 'p1', teamId: 'T1', type: 'twoWay', signingException: 'twoWay',
      yearsRemaining: 1, annualSalaries: [678882], guaranteed: [0],
      signedOn: '2026-07-01', noTrade: false, playerOptionYear: null, teamOptionYear: null,
    });
    assert.equal(c.type, 'standard', '未知合約 type 歸 standard');
    assert.equal(c.signingException, null, '未知 signingException 歸 null');
  });

  it('標準名單上限：例行賽 15 人、休賽期 21 人（兩參數簽名）', () => {
    assert.equal(checkRosterLimits(15, 'regular').ok, true, '15 人例行賽應通過');
    assert.equal(checkRosterLimits(16, 'regular').ok, false, '16 人例行賽應違規（超上限）');
    assert.equal(checkRosterLimits(13, 'regular').ok, false, '13 人例行賽應違規（低於下限 14 人）');
    assert.equal(checkRosterLimits(14, 'regular').ok, true, '14 人例行賽應通過（下限）');
    assert.equal(checkRosterLimits(21, 'offseason').ok, true, '21 人休賽期應通過');
    assert.equal(checkRosterLimits(22, 'offseason').ok, false, '22 人休賽期應違規');
    assert.equal(checkRosterLimits(-1, 'regular').ok, false, '負數人數應違規');
  });
});

describe('7d：開局名單無雙向合約', () => {
  it('真實名單：453 人在隊、無 twoWayIds、合約一律標準、超編僅 MIL／LAC／WAS', () => {
    const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
    const players = (data.players as Player[]).filter((p) => p.teamId);
    assert.equal(players.length, 453, '在隊應為 453 人（528 減 75 轉自由球員）');
    assert.ok(players.every((p) => p.contractType === 'standard'), '在隊球員合約一律標準');
    const league = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });
    assert.ok(league.teams.every((t) => !('twoWayIds' in t)), '球隊不應有 twoWayIds 欄位');
    assert.ok(league.contracts.every((c) => c.type !== 'twoWay'), '聯盟合約不應有 twoWay');
    const counts = league.teams.map((t) => ({ id: t.id, n: standardCountOf(t) }));
    const over = counts.filter((c) => c.n > 15).map((c) => c.id).sort();
    assert.deepEqual(over, ['LAC', 'MIL', 'WAS'], '超編 16 人者僅 LAC／MIL／WAS（開季強制裁員各裁 1 人）');
    assert.ok(counts.every((c) => c.n <= 16), '無球隊超過 16 人');
    assert.equal(counts.filter((c) => c.n === 15).length, 27, '27 隊為 15 人');
  });
});

describe('7d：舊存檔雙向名單遷移', () => {
  it('twoWayIds 球員按 Overall 由高到低併回 rosterIds（上限 15 人），超編者改自由球員', () => {
    const mk = (id: string, overall: number): Player => mkPlayer(id, 'T1', { overall, age: 24 });
    const p = Array.from({ length: 17 }, (_, i) => mk(`p${i + 1}`, 80 - i));
    // rosterIds 14 人（p1–p14，80–67 分），twoWayIds 3 人（p15 66 分、p16 65 分、p17 64 分）。
    const team = mkTeam('T1', p.slice(0, 14));
    (team as unknown as Record<string, unknown>).twoWayIds = ['p15', 'p16', 'p17'];
    const t2 = mkTeam('T2', []);
    const league = mkLeague([team, t2], p, { userTeamId: 'T1', seasonYear: 2026 });
    // 舊雙向合約（寫入 contracts，type twoWay）。
    league.contracts = p.slice(14).map((pl, i) => ({
      id: `c${i}`, playerId: pl.id, teamId: 'T1', type: 'twoWay', signingException: 'twoWay',
      yearsRemaining: 1, annualSalaries: [678882], guaranteed: [0],
      signedOn: '2026-07-01', noTrade: false, playerOptionYear: null, teamOptionYear: null,
    } as unknown as import('../src/types.ts').Contract));
    const back = deserializeLeague(serializeLeague(league));
    const backTeam = back.teams.find((t) => t.id === 'T1')!;
    assert.equal(backTeam.rosterIds.length, 15, '併回 1 人後應為 15 人');
    assert.ok(backTeam.rosterIds.includes('p15'), '最高 Overall 的雙向球員（p15，66 分）應留隊');
    assert.ok(!('twoWayIds' in backTeam), '遷移後不應殘留 twoWayIds');
    const p16 = back.players.find((x) => x.id === 'p16')!;
    const p17 = back.players.find((x) => x.id === 'p17')!;
    assert.equal(p16.teamId, null, '超編者 p16 應改自由球員');
    assert.equal(p16.pool, 'freeAgent', '超編者 p16 池為 freeAgent');
    assert.equal(p17.teamId, null, '超編者 p17 應改自由球員');
    assert.equal(back.contracts.filter((c) => c.playerId === 'p16' || c.playerId === 'p17').length, 0, '超編者合約應移除');
    const c15 = back.contracts.find((c) => c.playerId === 'p15')!;
    assert.equal(c15.type, 'standard', '留隊者合約應轉標準');
  });
});
