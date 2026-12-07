/** 階段 1 單元測試：匯入格式驗證、資料完整性、能力值換算、薪資檢查。跑法：node --test tests/ */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateRosterImport, salaryCheck } from '../src/lib/validate.ts';
import { ratingsFromStats, computeOverall, estimatePotential, enrichPlayer } from '../src/lib/ratings.ts';
import { BALANCE, TEAMS_META } from '../src/config.ts';

const goodFile = {
  meta: { leagueName: 'NBA', season: 2026, exportedAt: '2026-12-07', source: 'test' },
  teams: TEAMS_META.map(t => ({ ...t })),
  players: [
    { id: 'LAL-luka-doncic', teamId: 'LAL', name: 'Luka Doncic', position: 'PG', jersey: 77, age: 27, heightCm: 201, weightKg: 104, salary2026_27: 46_000_000, stats2025_26: { gp: 70, mpg: 35, ppg: 28, rpg: 8, apg: 8, spg: 1, bpg: 0.5, fgPct: 0.45, threePct: 0.35, ftPct: 0.78 } },
    { id: 'BOS-jayson-tatum', teamId: 'BOS', name: 'Jayson Tatum', position: 'SF', jersey: 0, age: 28, heightCm: 203, weightKg: 95, salary2026_27: 54_000_000, stats2025_26: { gp: 72, mpg: 36, ppg: 27, rpg: 9, apg: 5, spg: 1, bpg: 0.5, fgPct: 0.46, threePct: 0.36, ftPct: 0.83 } },
  ],
};

test('匯入：正確檔案通過驗證，30 隊', () => {
  const r = validateRosterImport(goodFile);
  assert.equal(r.ok, true, JSON.stringify(r.issues));
  assert.equal(r.teamCount, 30);
  assert.equal(r.playerCount, 2);
});

test('匯入：球員 id 重複 → error', () => {
  const bad = { ...goodFile, players: [goodFile.players[0], { ...goodFile.players[0] }] };
  const r = validateRosterImport(bad);
  assert.equal(r.ok, false);
  assert.ok(r.issues.some(i => i.message.includes('重複')));
});

test('匯入：teamId 不存在 → error', () => {
  const bad = { ...goodFile, players: [{ ...goodFile.players[0], teamId: 'XXX' }] };
  assert.equal(validateRosterImport(bad).ok, false);
});

test('匯入：位置不在五種內 → error；年齡不合理 → error', () => {
  const badPos = { ...goodFile, players: [{ ...goodFile.players[0], position: 'G' }] };
  assert.equal(validateRosterImport(badPos).ok, false);
  const badAge = { ...goodFile, players: [{ ...goodFile.players[0], age: 55 }] };
  assert.equal(validateRosterImport(badAge).ok, false);
});

test('匯入：年薪未知 → warning 但可通過；單隊超過 15 人 → error', () => {
  const noSalary = { ...goodFile, players: [{ ...goodFile.players[0], salary2026_27: null }] };
  const r1 = validateRosterImport(noSalary);
  assert.equal(r1.ok, true);
  assert.ok(r1.issues.some(i => i.level === 'warning'));
  const many = Array.from({ length: 16 }, (_, i) => ({ ...goodFile.players[0], id: `LAL-p${i}` }));
  const r2 = validateRosterImport({ ...goodFile, players: many });
  assert.equal(r2.ok, false);
});

test('匯入：不是物件 → error；命中率 >1 → error', () => {
  assert.equal(validateRosterImport(null).ok, false);
  const bad = { ...goodFile, players: [{ ...goodFile.players[0], stats2025_26: { fgPct: 1.5 } }] };
  assert.equal(validateRosterImport(bad).ok, false);
});

test('能力值：同一份 stats 算出同一組數字（可重現），且都在 0–99', () => {
  const a = ratingsFromStats('PG', { gp: 70, mpg: 35, ppg: 28, rpg: 8, apg: 8, spg: 1, bpg: 0.5, fgPct: 0.45, threePct: 0.35, ftPct: 0.78 }, 27);
  const b = ratingsFromStats('PG', { gp: 70, mpg: 35, ppg: 28, rpg: 8, apg: 8, spg: 1, bpg: 0.5, fgPct: 0.45, threePct: 0.35, ftPct: 0.78 }, 27);
  assert.deepEqual(a, b);
  for (const v of Object.values(a)) assert.ok(v >= 0 && v <= 99, `能力值超出範圍：${v}`);
  // 高得分＋高助攻的控衛，組織與得分應明顯高於位置先驗
  assert.ok(a.passingVision > 74, `passingVision ${a.passingVision}`);
  assert.ok(a.threePoint > 66, `threePoint ${a.threePoint}`);
});

test('能力值：樣本小的球員往先驗靠攏（不會因一場爆發變 90 分）', () => {
  const big = ratingsFromStats('SG', { gp: 70, mpg: 30, ppg: 25, rpg: 4, apg: 4, spg: 1, bpg: 0.3, fgPct: 0.47, threePct: 0.38, ftPct: 0.85 }, 24);
  const small = ratingsFromStats('SG', { gp: 3, mpg: 8, ppg: 25, rpg: 4, apg: 4, spg: 1, bpg: 0.3, fgPct: 0.47, threePct: 0.38, ftPct: 0.85 }, 24);
  assert.ok(small.closeShot < big.closeShot, `小樣本 ${small.closeShot} 應低於大樣本 ${big.closeShot}`);
});

test('Overall：位置加權，明星 > 角色球員；Potential 年齡曲線', () => {
  const star = ratingsFromStats('PG', { gp: 70, mpg: 35, ppg: 28, rpg: 8, apg: 10, spg: 1.5, bpg: 0.5, fgPct: 0.47, threePct: 0.38, ftPct: 0.85 }, 26);
  const role = ratingsFromStats('PG', { gp: 70, mpg: 15, ppg: 5, rpg: 2, apg: 2, spg: 0.5, bpg: 0.1, fgPct: 0.42, threePct: 0.32, ftPct: 0.75 }, 28);
  assert.ok(computeOverall('PG', star) > computeOverall('PG', role));
  assert.equal(estimatePotential(80, 20), 92);
  assert.equal(estimatePotential(80, 32), 80);
});

test('小樣本修正：高上場時間的傷病球季不應被大幅打折（2026-12-07，2K 校準回歸）', () => {
  // Tatum 式：只打 16 場但每場 32.6 分鐘，21.8 分 10 籃板 5.3 助攻，Overall 應 ≥ 86。
  // 誠實上限：他 2K 的 94 是吃過去幾季的名聲＋41% 命中率的 16 場球季算不出 94，
  // 單季數據公式的上限約 87，再往上只能手動錨定（見回報）。
  const tatum = ratingsFromStats('SF', { gp: 16, mpg: 32.6, ppg: 21.8, rpg: 10, apg: 5.3, spg: 1.4, bpg: 0.2, fgPct: 0.411, threePct: 0.329, ftPct: 0.823 }, 28);
  assert.ok(computeOverall('SF', tatum) >= 86, `Tatum 式 OVR ${computeOverall('SF', tatum)} 應 ≥ 86`);
  // Giannis 式：36 場 28.9 分鐘，27.6 分 9.8 籃板，Overall 應 ≥ 90（2K 給 97，單季公式約 91）
  const giannis = ratingsFromStats('PF', { gp: 36, mpg: 28.9, ppg: 27.6, rpg: 9.8, apg: 5.4, spg: 0.9, bpg: 0.7, fgPct: 0.624, threePct: 0.333, ftPct: 0.65 }, 31);
  assert.ok(computeOverall('PF', giannis) >= 90, `Giannis 式 OVR ${computeOverall('PF', giannis)} 應 ≥ 90`);
  // 但低上場時間的小樣本仍要打折（3 場 8 分鐘不應變明星）
  const tiny = ratingsFromStats('SG', { gp: 3, mpg: 8, ppg: 25, rpg: 4, apg: 4, spg: 1, bpg: 0.3, fgPct: 0.47, threePct: 0.38, ftPct: 0.85 }, 24);
  assert.ok(computeOverall('SG', tiny) < 80, `3 場小樣本 OVR ${computeOverall('SG', tiny)} 應 < 80`);
});

test('Overall 校準：巨星數據應算出 90+，角色球員在 70 上下（2026-12-07 實測回歸）', () => {
  const jokic = ratingsFromStats('C', { gp: 65, mpg: 34.8, ppg: 27.7, rpg: 12.9, apg: 10.7, spg: 1.4, bpg: 0.8, fgPct: 0.569, threePct: 0.38, ftPct: 0.831 }, 31);
  const jokicOvr = computeOverall('C', jokic);
  assert.ok(jokicOvr >= 90, `Jokic OVR ${jokicOvr} 應 ≥ 90`);
  assert.ok(jokicOvr <= 97, `Jokic OVR ${jokicOvr} 應 ≤ 97`);
  const bench = ratingsFromStats('SG', { gp: 70, mpg: 12, ppg: 4, rpg: 1.5, apg: 1, spg: 0.4, bpg: 0.1, fgPct: 0.41, threePct: 0.31, ftPct: 0.72 }, 26);
  const benchOvr = computeOverall('SG', bench);
  assert.ok(benchOvr >= 55 && benchOvr <= 78, `板凳 OVR ${benchOvr} 應在 55–78`);
});

test('enrichPlayer：有手填 ratings 就採用，缺項補齊', () => {
  const e = enrichPlayer({ position: 'C', age: 25, stats2025_26: { gp: 70, mpg: 30, ppg: 20, rpg: 10, apg: 3, spg: 0.8, bpg: 2, fgPct: 0.55, threePct: 0.3, ftPct: 0.7 }, ratings: { threePoint: 88 } });
  assert.equal(e.ratings.threePoint, 88);
  assert.ok(e.overall >= 40 && e.overall <= 99);
});

test('薪資檢查：三條線判斷正確（2026-27 官方數字）', () => {
  assert.equal(BALANCE.salary.cap, 164_961_000);
  assert.equal(BALANCE.salary.luxuryTaxLine, 200_428_000);
  assert.equal(BALANCE.salary.minTeamSalary, 148_465_000);
  const over = salaryCheck(210_000_000, BALANCE.salary.cap, BALANCE.salary.luxuryTaxLine, BALANCE.salary.minTeamSalary);
  assert.equal(over.overTax, true); assert.equal(over.overCap, true); assert.equal(over.underFloor, false);
  const under = salaryCheck(100_000_000, BALANCE.salary.cap, BALANCE.salary.luxuryTaxLine, BALANCE.salary.minTeamSalary);
  assert.equal(under.underFloor, true);
});

test('自由球員池／G League 池：74 人、teamId 皆 null、無重複 id、G League 折算合理（2026-12-07）', () => {
  const d = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  assert.equal(d.players.length, 527, `總人數應為 527，實際 ${d.players.length}`);
  const pool = d.players.filter((p: any) => p.teamId == null);
  assert.equal(pool.length, 74, `池內人數應為 74，實際 ${pool.length}`);
  assert.equal(pool.filter((p: any) => p.pool === 'freeAgent').length, 36, '自由球員應為 36 人（37 減 Batum）');
  assert.equal(pool.filter((p: any) => p.pool === 'gLeague').length, 38, 'G League 應為 38 人（41 減 3 名兩池重複）');
  assert.equal(new Set(d.players.map((p: any) => p.id)).size, d.players.length, '全聯盟 id 不可重複');
  assert.equal(d.players.filter((p: any) => p.name === 'Nicolas Batum').length, 1, 'Batum 只應出現一次（快艇）');
  assert.ok(pool.every((p: any) => p.dataSource === 'estimated' && p.contractType === 'freeAgent'), '池內球員皆為 estimated／freeAgent');
  const gl = pool.filter((p: any) => p.pool === 'gLeague');
  assert.ok(Math.max(...gl.map((p: any) => p.overall)) < 90, `G League 折算後最高 OVR 應 < 90，實際 ${Math.max(...gl.map((p: any) => p.overall))}`);
  const whitehead = pool.find((p: any) => p.name === 'Dariq Whitehead');
  assert.ok(whitehead.overall < 85, `Whitehead 6 場小樣本 OVR ${whitehead.overall} 應 < 85`);
});

test('資料完整性：30 隊、東西區各 15 隊、每隊 id 唯一', () => {
  assert.equal(TEAMS_META.length, 30);
  assert.equal(TEAMS_META.filter(t => t.conference === 'East').length, 15);
  assert.equal(TEAMS_META.filter(t => t.conference === 'West').length, 15);
  assert.equal(new Set(TEAMS_META.map(t => t.id)).size, 30);
});
