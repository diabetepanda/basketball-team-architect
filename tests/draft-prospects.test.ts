/** 階段 6 單元測試：新秀生成。跑法：node --test tests/draft-prospects.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/config.ts';
import { createRng } from '../src/lib/rng.ts';
import {
  ARCHETYPE_PROFILES,
  buildCombine,
  classStrengthLabel,
  createNameRegistry,
  generateDraftClass,
  generateRandomProspect,
  normalizeProspectName,
  normalizeProspectNameZh,
  PHYSIQUE,
  prospectToPlayer,
  targetForPick,
  trueOverallOf,
} from '../src/lib/draftProspects.ts';
import { DRAFT_2027_REAL } from '../src/lib/draftData2027.ts';
import { computeOverall, POSITION_PRIOR } from '../src/lib/ratings.ts';
import { RATING_KEYS } from '../src/lib/scouting.ts';
import type { Position, Ratings } from '../src/types.ts';

/** 現役名單（data/roster-2026-27.json，585 人）供去重測試用。 */
function loadRosterNames(): Array<{ name: string; nameZh: string | null }> {
  const data = JSON.parse(readFileSync(new URL('../data/roster-2026-27.json', import.meta.url), 'utf8'));
  return (data.players as Array<{ name: string; nameZh: string | null }>).map((p) => ({ name: p.name, nameZh: p.nameZh }));
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

test('2027 選秀班：70 人、60 真實＋10 隨機、順位唯一', () => {
  const rng = createRng(2027);
  const { prospects, classStrength, classLabel, realCount, estimatedCount } = generateDraftClass(2027, rng);
  assert.equal(prospects.length, BALANCE.draft.classSize);
  assert.equal(realCount, 60);
  assert.equal(estimatedCount, 10);
  assert.ok(classStrength >= 0.75 && classStrength <= 1.3);
  assert.ok(['強年', '普通年', '弱年'].includes(classLabel));
  const picks = prospects.map((p) => p.projectedPick).filter((p): p is number => p != null);
  assert.equal(picks.length, 60);
  assert.equal(new Set(picks).size, 60);
  assert.deepEqual([...picks].sort((a, b) => a - b), Array.from({ length: 60 }, (_, i) => i + 1));
  assert.equal(prospects.filter((p) => p.projectedPick == null).length, 10);
  // 狀元為真實名單
  const first = prospects.find((p) => p.projectedPick === 1)!;
  assert.equal(first.name, 'Tyran Stokes');
  assert.equal(first.dataSource, 'real');
  assert.equal(first.sourceTeam, 'Kansas');
  assert.equal(first.position, 'SF');
  assert.equal(first.nameZh, '泰倫·史托克斯');
  // 真實名單皆有名字與來源
  for (const p of prospects.filter((x) => x.dataSource === 'real')) {
    assert.ok(p.name.length > 0 && p.sourceTeam.length > 0);
    assert.ok(['college', 'overseas'].includes(p.source));
  }
  // 無重複名字／id
  assert.equal(new Set(prospects.map((p) => p.name)).size, prospects.length);
  assert.equal(new Set(prospects.map((p) => p.id)).size, prospects.length);
});

test('隨機選秀班：來源比例大致符合設定', () => {
  const counts: Record<string, number> = { college: 0, overseas: 0, highSchool: 0, gLeague: 0 };
  let total = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const { prospects } = generateDraftClass(2031, createRng(seed));
    for (const p of prospects) {
      counts[p.source]++;
      total++;
    }
  }
  // 700 人樣本：大學 55%±6、海外 20%±5、高中 15%±5、發展聯盟 10%±4
  assert.ok(Math.abs(counts.college / total - 0.55) < 0.06, `college ${counts.college / total}`);
  assert.ok(Math.abs(counts.overseas / total - 0.2) < 0.05, `overseas ${counts.overseas / total}`);
  assert.ok(Math.abs(counts.highSchool / total - 0.15) < 0.05, `highSchool ${counts.highSchool / total}`);
  assert.ok(Math.abs(counts.gLeague / total - 0.1) < 0.04, `gLeague ${counts.gLeague / total}`);
});

test('年齡／身高合理、原型齊全、成長曲線三選一', () => {
  const archetypes = new Set<string>();
  for (let seed = 1; seed <= 3; seed++) {
    const { prospects } = generateDraftClass(2030, createRng(seed));
    for (const p of prospects) {
      assert.ok(p.age >= 18 && p.age <= 23, `age ${p.age}`);
      assert.ok(p.heightCm >= 180 && p.heightCm <= 225, `height ${p.heightCm}`);
      assert.ok(p.weightKg >= 75 && p.weightKg <= 130, `weight ${p.weightKg}`);
      assert.ok(p.wingspanCm != null && p.wingspanCm >= p.heightCm && p.wingspanCm <= p.heightCm + 15);
      assert.ok(p.standingReachCm != null && p.standingReachCm > p.heightCm);
      archetypes.add(p.archetype);
      const curve = p.hiddenTraits.filter((t) => ['earlyBloomer', 'lateBloomer', 'steady'].includes(t));
      assert.equal(curve.length, 1, '成長曲線恰一種');
      assert.ok(p.exposure >= 0.15 && p.exposure <= 0.98);
      assert.ok(p.scoutBias >= -6 && p.scoutBias <= 6);
      assert.ok(p.truePotentialCeiling >= trueOverallOf(p) + 2);
      assert.ok(p.truePotentialCeiling <= 96);
    }
  }
  // 9 種原型皆出現
  assert.equal(archetypes.size, 9);
  for (const a of Object.keys(ARCHETYPE_PROFILES)) assert.ok(archetypes.has(a), a);
  // 隨機新秀身高落在位置區間內（真實名單身高有公開來源者可能超出區間，故只測隨機班）
  const { prospects } = generateDraftClass(2030, createRng(7));
  for (const p of prospects) {
    const [lo, hi] = PHYSIQUE[p.position].height;
    assert.ok(p.heightCm >= lo && p.heightCm <= hi, `${p.position} height ${p.heightCm}`);
  }
});

test('能力目標帶：狀元約 73、首輪後段低於聯盟平均、前 150 名罕見', () => {
  // 聯盟實測：名單球員中位數 76、前 150 名門檻 79
  const pick1: number[] = [];
  const top5: number[] = [];
  const late: number[] = [];
  let ge79Total = 0;
  let classes = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const { prospects } = generateDraftClass(2032, createRng(seed));
    classes++;
    pick1.push(trueOverallOf(prospects.find((p) => p.projectedPick === 1)!));
    for (const p of prospects.filter((x) => x.projectedPick != null && x.projectedPick <= 5)) top5.push(trueOverallOf(p));
    for (const p of prospects.filter((x) => x.projectedPick != null && x.projectedPick >= 21)) late.push(trueOverallOf(p));
    ge79Total += prospects.filter((p) => trueOverallOf(p) >= 79).length;
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  // 狀元平均 73±3（目標帶 68–78）
  assert.ok(mean(pick1) >= 70 && mean(pick1) <= 76, `pick1 mean ${mean(pick1).toFixed(2)}`);
  // 前 5 平均 68–73
  assert.ok(mean(top5) >= 67 && mean(top5) <= 74, `top5 mean ${mean(top5).toFixed(2)}`);
  // 21 順位後平均低於聯盟平均 76.4（輪替帶以下）
  assert.ok(mean(late) < 70, `late mean ${mean(late).toFixed(2)}`);
  // 每屆第一年進前 150 名（≥79）平均不到 0.5 人
  assert.ok(ge79Total / classes < 0.5, `ge79 per class ${ge79Total / classes}`);
});

test('選秀班強弱：強年整體高於弱年、標籤一致', () => {
  const rngA = createRng(99);
  const strong = generateDraftClass(2033, rngA, { classStrength: 1.25 });
  const weak = generateDraftClass(2033, createRng(99), { classStrength: 0.8 });
  const meanOvr = (ps: ReturnType<typeof generateDraftClass>['prospects']) =>
    ps.reduce((s, p) => s + trueOverallOf(p), 0) / ps.length;
  assert.ok(meanOvr(strong.prospects) - meanOvr(weak.prospects) > 3,
    `strong ${meanOvr(strong.prospects).toFixed(2)} vs weak ${meanOvr(weak.prospects).toFixed(2)}`);
  assert.equal(strong.classLabel, '強年');
  assert.equal(weak.classLabel, '弱年');
  assert.equal(classStrengthLabel(1.0), '普通年');
  // targetForPick 亦受強度影響
  const t1 = targetForPick(createRng(5), 1, 1.25);
  const t2 = targetForPick(createRng(5), 1, 0.8);
  assert.equal(t1.targetOverall - t2.targetOverall, 5); // (1.25−0.8)×10＝4.5→四捨五入後差 5（同種子）
});

test('Combine 與身體能力連動：彈跳／速度相關係數顯著為正／負', () => {
  const { prospects } = generateDraftClass(2027, createRng(42));
  const verts = prospects.map((p) => p.combine.verticalCm!);
  const vertRatings = prospects.map((p) => p.trueRatings.vertical);
  const speeds = prospects.map((p) => p.trueRatings.speed);
  const sprints = prospects.map((p) => p.combine.sprintSec!);
  const rVert = pearson(verts, vertRatings);
  assert.ok(rVert > 0.4, `vertical corr ${rVert.toFixed(3)}`);
  const rSprint = pearson(sprints, speeds);
  assert.ok(rSprint < -0.3, `sprint corr ${rSprint.toFixed(3)}`);
  // Combine 數值在合理範圍
  for (const p of prospects) {
    assert.ok(p.combine.verticalCm! >= 50 && p.combine.verticalCm! <= 105);
    assert.ok(p.combine.sprintSec! >= 2.9 && p.combine.sprintSec! <= 3.6);
    assert.ok(p.combine.agilitySec! >= 10 && p.combine.agilitySec! <= 12.5);
    assert.ok(p.combine.benchReps! >= 0 && p.combine.benchReps! <= 25);
    assert.ok(p.combine.bodyFatPct! >= 4 && p.combine.bodyFatPct! <= 16);
  }
  // 同一底層因子：高運動能力者 Combine 彈跳明顯較高
  const c = buildCombine({ ...POSITION_PRIOR.SG, vertical: 85 } as Ratings, 1.5, createRng(3));
  const c2 = buildCombine({ ...POSITION_PRIOR.SG, vertical: 55 } as Ratings, -1.5, createRng(3));
  assert.ok(c.verticalCm! > c2.verticalCm!, '高運動能力者彈跳較高');
});

test('同一種子產出同一班、不同種子不同班', () => {
  const a = generateDraftClass(2028, createRng(1234));
  const b = generateDraftClass(2028, createRng(1234));
  const c = generateDraftClass(2028, createRng(4321));
  assert.equal(JSON.stringify(a.prospects), JSON.stringify(b.prospects));
  assert.notEqual(JSON.stringify(a.prospects), JSON.stringify(c.prospects));
  assert.equal(a.classStrength, b.classStrength);
});

test('prospectToPlayer：32 項完整、tendencies 加總為 1、Overall 一致', () => {
  const { prospects } = generateDraftClass(2027, createRng(2027));
  for (const p of prospects.slice(0, 10)) {
    const pick = p.projectedPick ?? 61;
    const player = prospectToPlayer(p, { teamId: 'LAL', pick, date: '2027-06-25T00:00:00.000Z' });
    assert.equal(Object.keys(player.ratings).length, 32);
    for (const k of RATING_KEYS) {
      assert.ok(player.ratings[k] >= 0 && player.ratings[k] <= 99, `${k} ${player.ratings[k]}`);
    }
    const t = player.tendencies!;
    const sum = t.three + t.midRange + t.drive + t.post + t.pickAndRoll;
    assert.ok(Math.abs(sum - 1) < 0.001, `tendencies sum ${sum}`);
    assert.ok(t.usage >= 8 && t.usage <= 40);
    assert.equal(player.overall, computeOverall(player.position, player.ratings));
    assert.equal(player.overall, trueOverallOf(p));
    assert.equal(player.draftYear, 2027);
    assert.equal(player.draftPick, pick);
    assert.equal(player.overallSource, 'estimated');
    assert.equal(player.tendencySource, 'estimated');
    assert.equal(player.teamId, 'LAL');
  }
  // 位置覆蓋：各位置皆可轉換
  const seen = new Set<Position>();
  for (let seed = 1; seed <= 5; seed++) {
    for (const p of generateDraftClass(2035, createRng(seed)).prospects) {
      const player = prospectToPlayer(p, { teamId: 'BOS', pick: p.projectedPick ?? 61, date: '2027-06-25T00:00:00.000Z' });
      seen.add(player.position);
      assert.equal(Object.keys(player.ratings).length, 32);
    }
  }
  assert.deepEqual([...seen].sort(), ['C', 'PF', 'PG', 'SF', 'SG']);
});

test('去重：隨機新秀不與現役球員同名（中英文皆查，含跨屆）', () => {
  const roster = loadRosterNames();
  assert.equal(roster.length, 585);
  const rosterEn = new Set(roster.map((p) => normalizeProspectName(p.name)));
  const rosterZh = new Set(roster.map((p) => (p.nameZh ? normalizeProspectNameZh(p.nameZh) : '')).filter(Boolean));
  // 10 屆隨機班（2028–2037，各 1 種子）：英文與中文皆不得撞現役
  let checked = 0;
  for (let year = 2028; year <= 2037; year++) {
    const { prospects } = generateDraftClass(year, createRng(year), { blockedNames: roster });
    for (const p of prospects) {
      checked++;
      assert.ok(!rosterEn.has(normalizeProspectName(p.name)), `${year} 屆 ${p.name} 英文撞現役`);
      if (p.nameZh) assert.ok(!rosterZh.has(normalizeProspectNameZh(p.nameZh)), `${year} 屆 ${p.name}／${p.nameZh} 中文撞現役`);
    }
    // 班內亦不重名（中英文）
    assert.equal(new Set(prospects.map((p) => normalizeProspectName(p.name))).size, prospects.length);
    assert.equal(new Set(prospects.map((p) => (p.nameZh ? normalizeProspectNameZh(p.nameZh) : ''))).size, prospects.length);
  }
  assert.equal(checked, 700);
  // 具名案例：舊版實測撞名的名字（Jaylen Brown／Jalen Brown 中文同為傑倫·布朗、
  // Jordan Miller、Anthony Davis、Jalen Green）本就在現役名單內，新版班內不得出現；
  // 下列斷言直接以中文「傑倫·布朗」為準（Jalen 與 Jaylen 英文不同、中文相同，最易漏查）
  const { prospects } = generateDraftClass(2028, createRng(5), { blockedNames: roster });
  for (const p of prospects) {
    assert.notEqual(normalizeProspectNameZh(p.nameZh ?? ''), normalizeProspectNameZh('傑倫·布朗'), `${p.name} 中文撞 Jaylen Brown`);
  }
  // 擋名確實生效：同一種子，不擋時出現的名字、擋下後不得出現
  const unblocked = generateDraftClass(2028, createRng(11));
  const victim = unblocked.prospects[0]!;
  const blocked = generateDraftClass(2028, createRng(11), { blockedNames: [{ name: victim.name, nameZh: victim.nameZh }] });
  assert.ok(blocked.prospects.every((p) => normalizeProspectName(p.name) !== normalizeProspectName(victim.name)));
  assert.ok(blocked.prospects.every((p) => normalizeProspectNameZh(p.nameZh ?? '') !== normalizeProspectNameZh(victim.nameZh ?? '')));
  // 跨屆：前一屆的名字擋給下一屆，下一屆不得重複
  const prev = generateDraftClass(2028, createRng(12), { blockedNames: roster });
  const next = generateDraftClass(2029, createRng(12), {
    blockedNames: [...roster, ...prev.prospects.map((p) => ({ name: p.name, nameZh: p.nameZh }))],
  });
  const prevNames = new Set(prev.prospects.map((p) => normalizeProspectName(p.name)));
  const prevZh = new Set(prev.prospects.map((p) => normalizeProspectNameZh(p.nameZh ?? '')));
  assert.ok(next.prospects.every((p) => !prevNames.has(normalizeProspectName(p.name))), '跨屆英文重名');
  assert.ok(next.prospects.every((p) => !prevZh.has(normalizeProspectNameZh(p.nameZh ?? ''))), '跨屆中文重名');
});

test('去重：2027 真實名單與現役無撞名（事實名單不更名，故須先查核）', () => {
  const roster = loadRosterNames();
  const rosterEn = new Set(roster.map((p) => normalizeProspectName(p.name)));
  const rosterZh = new Set(roster.map((p) => (p.nameZh ? normalizeProspectNameZh(p.nameZh) : '')).filter(Boolean));
  assert.equal(DRAFT_2027_REAL.length, 60);
  for (const seed of DRAFT_2027_REAL) {
    assert.ok(!rosterEn.has(normalizeProspectName(seed.name)), `2027 真實新秀 ${seed.name} 英文撞現役`);
    assert.ok(!rosterZh.has(normalizeProspectNameZh(seed.nameZh)), `2027 真實新秀 ${seed.nameZh} 中文撞現役`);
  }
});

test('generateRandomProspect：單人生成欄位完整', () => {
  const p = generateRandomProspect(createRng(77), 2029, 3, 1.0, createNameRegistry());
  assert.equal(p.draftYear, 2029);
  assert.equal(p.projectedPick, 3);
  assert.equal(p.dataSource, 'estimated');
  assert.equal(p.draftedByTeamId, null);
  assert.equal(p.draftedPick, null);
  assert.ok(p.collegeStats != null);
  assert.ok(p.collegeStats!.opponentStrength > 0 && p.collegeStats!.opponentStrength <= 1);
  assert.ok(p.scoutReport.strengths.length > 0 && p.scoutReport.weaknesses.length > 0);
  assert.ok(p.scoutError > 0);
  assert.ok(p.scoutedPotential >= 40 && p.scoutedPotential <= 99);
});
