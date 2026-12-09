/** 階段 2 單元測試：輪替（簡易版）。跑法：node --test tests/rotation.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultRotation, validateTargetMinutes, minutesForPlayer, applyMinutesCap } from '../src/lib/rotation.ts';
import type { Player, Position } from '../src/types.ts';

const rosterPath = new URL('../data/roster-2026-27.json', import.meta.url);
const rosterFile = JSON.parse(readFileSync(rosterPath, 'utf-8')) as {
  players: Player[];
};

/** 湖人標準名單（15 人，排除雙向合約） */
const lalPlayers = rosterFile.players.filter(
  p => p.teamId === 'LAL' && (p as unknown as { contractType?: string }).contractType === 'standard',
) as Player[];

const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

test('湖人標準名單為 15 人', () => {
  assert.equal(lalPlayers.length, 15);
});

test('defaultRotation：先發 5 人、位置覆蓋完整', () => {
  const plan = defaultRotation(lalPlayers);
  assert.equal(plan.starters.length, 5);
  assert.equal(new Set(plan.starters).size, 5, '先發不可重複');
  const byId = new Map(lalPlayers.map(p => [p.id, p]));
  for (const pos of POSITIONS) {
    const covered = plan.starters.some(id => {
      const p = byId.get(id)!;
      return p.position === pos || (p.secondaryPositions ?? []).includes(pos);
    });
    assert.ok(covered, `先發無人能打 ${pos}`);
  }
  // 先發應包含各位置 Overall 最高者（Doncic PG 97、Reaves SG 89、Kessler C 84）
  assert.ok(plan.starters.includes('LAL-luka-doncic'));
  assert.ok(plan.starters.includes('LAL-austin-reaves'));
  assert.ok(plan.starters.includes('LAL-walker-kessler'));
});

test('defaultRotation：替補 5 人、與先發不重複、皆為剩餘最高 Overall', () => {
  const plan = defaultRotation(lalPlayers);
  assert.equal(plan.benchOrder.length, 5);
  assert.equal(new Set([...plan.starters, ...plan.benchOrder]).size, 10);
  const byId = new Map(lalPlayers.map(p => [p.id, p]));
  const benchOveralls = plan.benchOrder.map(id => byId.get(id)!.overall);
  const restOveralls = lalPlayers
    .filter(p => !plan.starters.includes(p.id))
    .map(p => p.overall)
    .sort((a, b) => b - a);
  assert.deepEqual(benchOveralls, restOveralls.slice(0, 5));
});

test('defaultRotation：目標分鐘總和 240，先發 30–36、替補 8–22', () => {
  const plan = defaultRotation(lalPlayers);
  const sum = Object.values(plan.targetMinutes).reduce((a, b) => a + b, 0);
  assert.equal(sum, 240);
  assert.equal(Object.keys(plan.targetMinutes).length, 10);
  for (const id of plan.starters) {
    const m = plan.targetMinutes[id];
    assert.ok(m >= 30 && m <= 36, `先發 ${id} 為 ${m} 分鐘`);
  }
  for (const id of plan.benchOrder) {
    const m = plan.targetMinutes[id];
    assert.ok(m >= 8 && m <= 22, `替補 ${id} 為 ${m} 分鐘`);
  }
  // Overall 越高分鐘越多（先發內部、替補內部皆單調不增）
  const byId = new Map(lalPlayers.map(p => [p.id, p]));
  const starterMins = plan.starters.map(id => plan.targetMinutes[id]);
  const starterOvrs = plan.starters.map(id => byId.get(id)!.overall);
  for (let i = 0; i + 1 < plan.starters.length; i++) {
    if (starterOvrs[i] > starterOvrs[i + 1]) {
      assert.ok(starterMins[i] >= starterMins[i + 1], '先發分鐘應隨 Overall 遞減');
    }
  }
  assert.deepEqual(validateTargetMinutes(plan.targetMinutes), []);
});

test('defaultRotation 通過 validateTargetMinutes（含名單檢查）', () => {
  const plan = defaultRotation(lalPlayers);
  const ids = [...plan.starters, ...plan.benchOrder];
  assert.deepEqual(validateTargetMinutes(plan.targetMinutes, ids), []);
});

test('minutesForPlayer：輪替內回傳目標分鐘，輪替外為 0', () => {
  const plan = defaultRotation(lalPlayers);
  assert.equal(minutesForPlayer(plan, 'LAL-luka-doncic'), plan.targetMinutes['LAL-luka-doncic']);
  assert.ok(minutesForPlayer(plan, 'LAL-luka-doncic') > 0);
  const outsider = lalPlayers.find(p => !plan.starters.includes(p.id) && !plan.benchOrder.includes(p.id))!;
  assert.equal(minutesForPlayer(plan, outsider.id), 0);
  assert.equal(minutesForPlayer(plan, '不存在的球員'), 0);
});

test('validateTargetMinutes：總和 240 通過、239 與 241 各回傳錯誤', () => {
  const ok: Record<string, number> = { a: 48, b: 48, c: 48, d: 48, e: 48 };
  assert.deepEqual(validateTargetMinutes(ok), []);
  const low: Record<string, number> = { a: 48, b: 48, c: 48, d: 48, e: 47 };
  const lowErrors = validateTargetMinutes(low);
  assert.ok(lowErrors.length > 0, '總和 239 應回傳錯誤');
  assert.ok(lowErrors.some(e => e.includes('239')));
  const high: Record<string, number> = { a: 48, b: 48, c: 48, d: 48, e: 48, f: 1 };
  const highErrors = validateTargetMinutes(high);
  assert.ok(highErrors.length > 0, '總和 241 應回傳錯誤');
  assert.ok(highErrors.some(e => e.includes('241')));
});

test('validateTargetMinutes：單人超過 48 回傳錯誤、負值回傳錯誤', () => {
  const over: Record<string, number> = { a: 49, b: 48, c: 48, d: 48, e: 47 };
  const overErrors = validateTargetMinutes(over);
  assert.ok(overErrors.some(e => e.includes('49') && e.includes('超過上限')));
  const negative: Record<string, number> = { a: -5, b: 48, c: 48, d: 48, e: 48, f: 48, g: 5 };
  assert.ok(validateTargetMinutes(negative).some(e => e.includes('負值')));
});

test('validateTargetMinutes：未知球員與重複名單回傳錯誤', () => {
  const minutes: Record<string, number> = { a: 48, b: 48, c: 48, d: 48, e: 48 };
  const unknown = validateTargetMinutes(minutes, ['a', 'c']);
  assert.ok(unknown.some(e => e.includes('未知球員') && e.includes('b')));
  const dup = validateTargetMinutes(minutes, ['a', 'a', 'b', 'c', 'd', 'e']);
  assert.ok(dup.some(e => e.includes('重複')));
});

test('applyMinutesCap：兩名硬上先發限分鐘 42→20，總和仍為 240（階段 7 回歸）', () => {
  // 2026-12-09 階段 7 十季探針：2032 季後賽 UTA 兩名帶傷上陣先發各空出
  // 22 分鐘，剩餘先發 42＋7＝49 被 48 上限夾掉，一場丟 6 分鐘、總和掉到
  // 234，simulateGame 拒絕執行、整條十季連跑中斷。空出的分鐘被上限吃掉
  // 時必須補給仍有空間者，不可憑空消失。
  const mk = (id: string, overall: number): Player => ({
    id, teamId: 'UTA', name: id, nameZh: null, position: 'PG', secondaryPositions: [],
    jersey: null, age: 28, heightCm: 200, weightKg: 90, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam: 1,
    ratings: {} as Player['ratings'], overall, potential: overall, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 0,
    isUntouchable: false, dataSource: 'verified', dataNotes: null, createdAt: '', updatedAt: '',
  });
  const players = ['s1', 's2', 's3', 's4', 's5', 'b1', 'b2', 'b3']
    .map((id, i) => mk(id, i < 5 ? 88 - i : 76 - i));
  const plan = {
    starters: ['s1', 's2', 's3', 's4', 's5'],
    benchOrder: ['b1', 'b2', 'b3'],
    targetMinutes: { s1: 42, s2: 42, s3: 42, s4: 42, s5: 42, b1: 10, b2: 10, b3: 10 },
  };
  const out = applyMinutesCap(plan, { s1: 20, s2: 20 }, players);
  const sum = Object.values(out.targetMinutes).reduce((a, b) => a + b, 0);
  assert.equal(sum, 240, `總和應為 240，實際為 ${sum}：${JSON.stringify(out.targetMinutes)}`);
  assert.equal(out.targetMinutes['s1'], 20);
  assert.equal(out.targetMinutes['s2'], 20);
  for (const [id, m] of Object.entries(out.targetMinutes)) {
    assert.ok(m <= 48, `${id} 為 ${m} 分鐘，超過 48 上限`);
  }
  assert.deepEqual(validateTargetMinutes(out.targetMinutes, [...out.starters, ...out.benchOrder]), []);
});

test('applyMinutesCap：單一替補限分鐘，總和仍為 240、被限者不超過上限', () => {
  const mk = (id: string, overall: number): Player => ({
    id, teamId: 'UTA', name: id, nameZh: null, position: 'PG', secondaryPositions: [],
    jersey: null, age: 28, heightCm: 200, weightKg: 90, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam: 1,
    ratings: {} as Player['ratings'], overall, potential: overall, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 0,
    isUntouchable: false, dataSource: 'verified', dataNotes: null, createdAt: '', updatedAt: '',
  });
  const players = ['s1', 's2', 's3', 's4', 's5', 'b1', 'b2', 'b3']
    .map((id, i) => mk(id, i < 5 ? 88 - i : 76 - i));
  const plan = {
    starters: ['s1', 's2', 's3', 's4', 's5'],
    benchOrder: ['b1', 'b2', 'b3'],
    targetMinutes: { s1: 36, s2: 36, s3: 36, s4: 36, s5: 36, b1: 20, b2: 20, b3: 20 },
  };
  const out = applyMinutesCap(plan, { b1: 12 }, players);
  const sum = Object.values(out.targetMinutes).reduce((a, b) => a + b, 0);
  assert.equal(sum, 240);
  assert.equal(out.targetMinutes['b1'], 12);
  assert.deepEqual(validateTargetMinutes(out.targetMinutes, [...out.starters, ...out.benchOrder]), []);
});

test('defaultRotation：某位置無人選時用剩餘最高者補（合成名單）', () => {
  const base = (id: string, position: Position, overall: number): Player => ({
    id,
    teamId: 'TST',
    name: id,
    nameZh: null,
    position,
    secondaryPositions: [],
    jersey: null,
    age: 25,
    heightCm: 200,
    weightKg: 90,
    wingspanCm: null,
    hand: 'R',
    nationality: 'USA',
    draftYear: null,
    draftPick: null,
    yearsInTeam: 1,
    ratings: {} as Player['ratings'],
    overall,
    potential: overall,
    badges: [],
    health: 'healthy',
    fatigue: 0,
    morale: 80,
    satisfaction: 80,
    injury: null,
    coachRelationship: 0,
    trainingFocus: null,
    targetMinutes: 0,
    isUntouchable: false,
    dataSource: 'verified',
    dataNotes: null,
    createdAt: '',
    updatedAt: '',
  });
  // 沒有 C 的 10 人名單：先發仍要湊滿 5 人
  const players = [
    base('p1', 'PG', 90),
    base('p2', 'SG', 88),
    base('p3', 'SF', 86),
    base('p4', 'PF', 84),
    base('p5', 'PG', 82),
    base('p6', 'SG', 80),
    base('p7', 'SF', 78),
    base('p8', 'PF', 76),
    base('p9', 'PG', 74),
    base('p10', 'SG', 72),
  ];
  const plan = defaultRotation(players);
  assert.equal(plan.starters.length, 5);
  assert.equal(plan.benchOrder.length, 5);
  const sum = Object.values(plan.targetMinutes).reduce((a, b) => a + b, 0);
  assert.equal(sum, 240);
  assert.deepEqual(validateTargetMinutes(plan.targetMinutes), []);
});
