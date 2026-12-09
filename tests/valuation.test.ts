/**
 * 階段 5 估價模組測試（src/lib/valuation.ts）
 * 跑法：node --test tests/valuation.test.ts
 *
 * 測試用的球員皆以 phase4-helpers.mkPlayer 建立（各項能力值＝Overall、
 * potential＝Overall，故關鍵細項與潛力加成皆為 1，不干擾比較）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ageFactor,
  expectedPickSlot,
  protectionFactor,
  talentValue,
  valueContract,
  valuePackage,
  valuePick,
  valuePlayer,
  valuePlayerNeutral,
  valueToSalary,
} from '../src/lib/valuation.ts';
import type { DraftPick } from '../src/types.ts';
import { mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

function mkPick(id: string, originalTeamId: string, opts: Partial<DraftPick> = {}): DraftPick {
  return {
    id,
    ownerTeamId: opts.ownerTeamId ?? originalTeamId,
    originalTeamId,
    season: opts.season ?? 2027,
    round: opts.round ?? 1,
    protection: opts.protection ?? null,
    tradeable: true,
  };
}

// ------------------------------------------------------------------ 非線性明星加成

test('非線性：1 個 93+ 明星 > 3 個 76–79 球員總和', () => {
  const league = mkLeague([], []);
  const star = mkPlayer('star93', null, { overall: 93, age: 27 });
  const role = [76, 77, 79].map((ovr, i) => mkPlayer(`role${i}`, null, { overall: ovr, age: 27 }));
  const starValue = valuePlayerNeutral(star, league);
  const roleSum = role.reduce((s, p) => s + valuePlayerNeutral(p, league), 0);
  // 93+ 明星約 1349 點；三個 76–79 球員約 380 點。
  assert.ok(starValue > roleSum, `93+ 明星 ${starValue} 應 > 三名角色球員總和 ${roleSum}`);
  assert.ok(starValue > 1000, `93+ 明星價值應 > 1000，實為 ${starValue}`);
});

test('非線性：1 個 85+ > 2 個 80–84 球員總和', () => {
  const league = mkLeague([], []);
  const star85 = mkPlayer('star85', null, { overall: 85, age: 27 });
  const starters = [82, 84].map((ovr, i) => mkPlayer(`starter${i}`, null, { overall: ovr, age: 27 }));
  const starValue = valuePlayerNeutral(star85, league);
  const sum = starters.reduce((s, p) => s + valuePlayerNeutral(p, league), 0);
  // 85 分約 372 點；82＋84 分約 328 點。
  assert.ok(starValue > sum, `85+ 球員 ${starValue} 應 > 兩名 80–84 球員總和 ${sum}`);
});

// ------------------------------------------------------------------ 合約價值

test('薪資垃圾：高薪低能且多年約為負價值', () => {
  const team = mkTeam('T1', []);
  const player = mkPlayer('toxic', 'T1', { overall: 72, age: 30 });
  const league = mkLeague([team], [player]);
  // 期望薪資約 $3.1M，實領 $30M／年 ×4 年。
  mkContract(league, player, 'T1', [30_000_000, 30_000_000, 30_000_000, 30_000_000]);
  const contract = valueContract(player, league);
  const total = valuePlayerNeutral(player, league);
  assert.ok(contract < 0, `合約價值應為負，實為 ${contract}`);
  assert.ok(total < 0, `總價值應為負（毒藥約拖垮能力價值），實為 ${total}`);
});

test('便宜好用：新秀約／底薪高能力為正價值', () => {
  const team = mkTeam('T1', []);
  const rookie = mkPlayer('rookie85', 'T1', { overall: 85, age: 21 });
  const vet = mkPlayer('vet80', 'T1', { overall: 80, age: 27 });
  const league = mkLeague([team], [rookie, vet]);
  // 85 分期望薪資約 $33.7M，實領新秀約 $8M／年 ×3 年。
  mkContract(league, rookie, 'T1', [8_000_000, 8_000_000, 8_000_000]);
  // 80 分期望薪資約 $10M，實領底薪 $1.36M／年 ×1 年。
  mkContract(league, vet, 'T1', [1_357_763]);
  assert.ok(valueContract(rookie, league) > 0, `新秀約合約價值應為正，實為 ${valueContract(rookie, league)}`);
  assert.ok(valueContract(vet, league) > 0, `底薪高能力合約價值應為正，實為 ${valueContract(vet, league)}`);
  assert.ok(
    valuePlayerNeutral(rookie, league) > talentValue(rookie),
    '便宜好用球員的總價值應高於純能力價值',
  );
});

test('到期約的合約影響小於多年約：同樣溢價，多年約更負', () => {
  const team = mkTeam('T1', []);
  const expiring = mkPlayer('exp', 'T1', { overall: 72, age: 30 });
  const long = mkPlayer('long', 'T1', { overall: 72, age: 30 });
  const league = mkLeague([team], [expiring, long]);
  mkContract(league, expiring, 'T1', [30_000_000]);
  mkContract(league, long, 'T1', [30_000_000, 30_000_000, 30_000_000, 30_000_000]);
  const expValue = valueContract(expiring, league);
  const longValue = valueContract(long, league);
  assert.ok(longValue < expValue, `多年毒藥約 ${longValue} 應比到期毒藥約 ${expValue} 更負`);
});

test('無合約球員的合約價值為 0，中立價值等於能力價值', () => {
  const league = mkLeague([], []);
  const player = mkPlayer('fa', null, { overall: 80, age: 27 });
  assert.equal(valueContract(player, league), 0);
  assert.equal(valuePlayerNeutral(player, league), talentValue(player));
  assert.equal(valuePlayer(player, league, {}), valuePlayerNeutral(player, league));
});

// ------------------------------------------------------------------ 選秀權價值

/** 四隊聯盟：爛隊 10–72、中段 41–41、強隊 60–22、另一隊 30–52。 */
function pickLeague() {
  const bad = mkTeam('BAD', [], { wins: 10, losses: 72 });
  const mid = mkTeam('MID', [], { wins: 41, losses: 41 });
  const good = mkTeam('GOOD', [], { wins: 60, losses: 22 });
  const weak = mkTeam('WEAK', [], { wins: 30, losses: 52 });
  const league = mkLeague([bad, mid, good, weak], []);
  return { league, bad, mid, good, weak };
}

test('選秀權：戰績差的隊首輪 > 戰績好的隊首輪', () => {
  const { league } = pickLeague();
  assert.equal(expectedPickSlot(league, 'BAD'), 1);
  assert.equal(expectedPickSlot(league, 'GOOD'), 4);
  const badPick = valuePick(mkPick('p-bad', 'BAD'), league);
  const goodPick = valuePick(mkPick('p-good', 'GOOD'), league);
  // 狀元籤約 700 點；第 4 順位約 391 點。
  assert.ok(badPick > goodPick, `爛隊首輪 ${badPick} 應 > 強隊首輪 ${goodPick}`);
});

test('選秀權：首輪 > 次輪（同一隊）', () => {
  const { league } = pickLeague();
  const first = valuePick(mkPick('p1', 'BAD', { round: 1 }), league);
  const second = valuePick(mkPick('p2', 'BAD', { round: 2 }), league);
  // 首輪狀元約 700 點；次輪第 31 順位約 95 點。
  assert.ok(first > second, `首輪 ${first} 應 > 次輪 ${second}`);
  assert.ok(second < 150, `次輪初價值應 < 150，實為 ${second}`);
});

test('選秀權：越遠年份價值越低', () => {
  const { league } = pickLeague();
  const near = valuePick(mkPick('p27', 'MID', { season: 2027 }), league);
  const far = valuePick(mkPick('p30', 'MID', { season: 2030 }), league);
  // 每年 ×0.85：2030 年籤約為 2027 年籤的 0.85^3 ≈ 0.61 倍。
  assert.ok(far < near, `2030 年籤 ${far} 應 < 2027 年籤 ${near}`);
  assert.ok(Math.abs(far / near - Math.pow(0.85, 3)) < 0.01, `折現倍率應為 0.85^3，實為 ${far / near}`);
});

test('選秀權：有保護 < 無保護，保護越強折扣越大', () => {
  const { league } = pickLeague();
  const none = valuePick(mkPick('p-none', 'MID'), league);
  const top14 = valuePick(mkPick('p-t14', 'MID', { protection: 'top-14 protected' }), league);
  const top4 = valuePick(mkPick('p-t4', 'MID', { protection: 'top-4 protected' }), league);
  assert.ok(top4 < top14, `top-4 保護 ${top4} 應 < top-14 保護 ${top14}`);
  assert.ok(top14 < none, `top-14 保護 ${top14} 應 < 無保護 ${none}`);
  assert.ok(Math.abs(protectionFactor('top-4 protected') - 0.8) < 0.01, 'top-4 保護係數應約 0.8');
  assert.equal(protectionFactor(null), 1);
});

// ------------------------------------------------------------------ 球隊定位偏好

test('偏好：重建隊給選秀權更高價值、爭冠隊給即戰力更高價值', () => {
  const { league, bad, good } = pickLeague();
  bad.phase = 'rebuilding';
  good.phase = 'contender';
  const pick = mkPick('p-pref', 'MID');
  const pickRebuild = valuePick(pick, league, { team: bad });
  const pickContend = valuePick(pick, league, { team: good });
  // 重建 ×1.25、爭冠 ×0.85。
  assert.ok(pickRebuild > pickContend, `重建隊籤價值 ${pickRebuild} 應 > 爭冠隊 ${pickContend}`);

  const veteran = mkPlayer('vet88', null, { overall: 88, age: 33 });
  const vetContend = valuePlayer(veteran, league, { team: good });
  const vetRebuild = valuePlayer(veteran, league, { team: bad });
  assert.ok(vetContend > vetRebuild, `爭冠隊老將即戰力 ${vetContend} 應 > 重建隊 ${vetRebuild}`);

  const young = mkPlayer('young78', null, { overall: 78, age: 21 });
  const youngRebuild = valuePlayer(young, league, { team: bad });
  const youngContend = valuePlayer(young, league, { team: good });
  assert.ok(youngRebuild > youngContend, `重建隊年輕球員 ${youngRebuild} 應 > 爭冠隊 ${youngContend}`);
});

test('偏好：個性調整——激進隊更愛球星、保守隊更愛選秀權', () => {
  const { league } = pickLeague();
  const aggressive = mkTeam('AGG', [], { wins: 41, losses: 41 });
  aggressive.aiPersonality = 'aggressive';
  const conservative = mkTeam('CON', [], { wins: 41, losses: 41 });
  conservative.aiPersonality = 'conservative';
  league.teams.push(aggressive, conservative);

  const star = mkPlayer('star90', null, { overall: 90, age: 28 });
  const starAgg = valuePlayer(star, league, { team: aggressive });
  const starCon = valuePlayer(star, league, { team: conservative });
  assert.ok(starAgg > starCon, `激進隊球星價值 ${starAgg} 應 > 保守隊 ${starCon}`);

  const pick = mkPick('p-pers', 'MID');
  const pickAgg = valuePick(pick, league, { team: aggressive });
  const pickCon = valuePick(pick, league, { team: conservative });
  assert.ok(pickCon > pickAgg, `保守隊籤價值 ${pickCon} 應 > 激進隊 ${pickAgg}`);
});

// ------------------------------------------------------------------ 年齡曲線

test('年齡曲線：同能力 25 歲 > 35 歲', () => {
  const league = mkLeague([], []);
  const young = mkPlayer('age25', null, { overall: 82, age: 25 });
  const old = mkPlayer('age35', null, { overall: 82, age: 35 });
  assert.ok(ageFactor(25) > ageFactor(35), `年齡係數 25 歲應 > 35 歲`);
  const youngValue = valuePlayerNeutral(young, league);
  const oldValue = valuePlayerNeutral(old, league);
  // 25 歲係數 1.0、35 歲 0.6。
  assert.ok(youngValue > oldValue, `25 歲 ${youngValue} 應 > 35 歲 ${oldValue}`);
  assert.ok(Math.abs(oldValue / youngValue - 0.6) < 0.01, `35 歲／25 歲價值比應約 0.6，實為 ${oldValue / youngValue}`);
});

// ------------------------------------------------------------------ 交易包與換算

test('交易包：總價值＝球員＋選秀權＋TPE，TPE 為小額正價值', () => {
  const { league, bad } = pickLeague();
  bad.phase = 'rebuilding';
  const player = mkPlayer('pkg-player', null, { overall: 80, age: 27 });
  const pick = mkPick('pkg-pick', 'MID');
  const playerValue = valuePlayer(player, league, { team: bad });
  const pickValue = valuePick(pick, league, { team: bad });
  const noTpe = valuePackage({ players: [player], picks: [pick] }, bad, league);
  assert.ok(Math.abs(noTpe - (playerValue + pickValue)) < 0.001, '交易包應為各資產價值之和');
  const withTpe = valuePackage({ players: [player], picks: [pick], tpeAmount: 10_000_000 }, bad, league);
  assert.ok(withTpe > noTpe, 'TPE 應增加交易包價值');
  assert.ok(withTpe - noTpe <= 30, `TPE 價值應為小額（≤30 點），實為 ${withTpe - noTpe}`);
  assert.equal(valuePackage({}, bad, league), 0);
});

test('換算：valueToSalary 以 1 點 ≈ $100,000 換算', () => {
  assert.equal(valueToSalary(100), 10_000_000);
  assert.equal(valueToSalary(0), 0);
});
