/** 階段 2 單元測試：回合制比賽模擬。跑法：node --test tests/sim.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { simulateGame, canSimulate, drawPlayType, saturatedThreeShare, shootingFoulProbability, type RotationPlan, type SimGameInput } from '../src/lib/sim.ts';
import { BALANCE } from '../src/config.ts';
import type { Player } from '../src/types.ts';

const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const playersByTeam = new Map<string, Player[]>();
const teamOfPlayer = new Map<string, string>();
for (const p of data.players as Player[]) {
  if (!p.teamId) continue;
  if (!playersByTeam.has(p.teamId)) playersByTeam.set(p.teamId, []);
  playersByTeam.get(p.teamId)!.push(p);
  teamOfPlayer.set(p.id, p.teamId);
}
const teamIds = [...playersByTeam.keys()].sort();

/** 簡易輪替（測試專用）：先發取各位置 Overall 最高者，替補取其餘最高 5 人，先發 32 分鐘、替補 16 分鐘，總和 240。 */
function makeRotation(teamPlayers: Player[]): RotationPlan {
  const byPos: Record<string, Player[]> = {};
  for (const p of teamPlayers) {
    (byPos[p.position] ??= []).push(p);
  }
  for (const list of Object.values(byPos)) {
    list.sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
  }
  const starters: string[] = [];
  for (const pos of ['PG', 'SG', 'SF', 'PF', 'C']) {
    if (byPos[pos]?.length) starters.push(byPos[pos][0].id);
  }
  const remaining = teamPlayers
    .filter(p => !starters.includes(p.id))
    .sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
  while (starters.length < 5) starters.push(remaining.shift()!.id);
  const benchOrder = remaining.slice(0, 5).map(p => p.id);
  const targetMinutes: Record<string, number> = {};
  for (const id of starters) targetMinutes[id] = 32;
  for (const id of benchOrder) targetMinutes[id] = 16;
  return { starters, benchOrder, targetMinutes };
}

function makeGame(homeId: string, awayId: string, seed: number, backToBack = false): SimGameInput {
  return {
    gameId: `TEST-${homeId}-vs-${awayId}-${seed}`,
    date: '2026-10-21',
    season: 2026,
    home: {
      teamId: homeId,
      players: playersByTeam.get(homeId)!,
      rotation: makeRotation(playersByTeam.get(homeId)!),
      isBackToBack: backToBack,
    },
    away: {
      teamId: awayId,
      players: playersByTeam.get(awayId)!,
      rotation: makeRotation(playersByTeam.get(awayId)!),
      isBackToBack: false,
    },
  };
}

/** 驗證單場 box score 加總（兩隊）：得分、上場時間、籃板拆分。 */
function assertBoxScoreSums(game: ReturnType<typeof simulateGame>['game'], input: SimGameInput): void {
  const otCount = game.quarterScores!.home.length - 4;
  const expectedMinutes = 240 + 25 * otCount;
  for (const side of ['home', 'away'] as const) {
    const teamId = side === 'home' ? game.homeTeamId : game.awayTeamId;
    const rows = game.boxScore.filter(r => teamOfPlayer.get(r.playerId) === teamId);
    const score = side === 'home' ? game.homeScore! : game.awayScore!;
    assert.equal(rows.length, 10, `${game.id} ${teamId} 應有 10 名上場球員，實際 ${rows.length}`);
    assert.equal(
      rows.reduce((s, r) => s + r.points, 0), score,
      `${game.id} ${teamId} 球員得分加總應等於球隊得分 ${score}`,
    );
    assert.equal(
      rows.reduce((s, r) => s + r.minutes, 0), expectedMinutes,
      `${game.id} ${teamId} 上場時間加總應為 ${expectedMinutes}`,
    );
    for (const r of rows) {
      assert.equal(r.offReb + r.defReb, r.rebounds, `${game.id} ${r.playerId} 進攻＋防守籃板應等於總籃板`);
      assert.ok(r.minutes > 0, `${game.id} ${r.playerId} 有上場就應有分鐘數`);
      assert.ok(r.fouls <= 6, `${game.id} ${r.playerId} 犯規 ${r.fouls} 超過 6 次上限`);
    }
    // 例行賽：每人實際分鐘應接近目標分鐘（容忍 ±rotationMinutesTolerance）
    // 整隊有人六犯離場時，分鐘會重新分配（離場者少打、替補多打），豁免容忍檢查
    if (otCount === 0 && !rows.some(r => r.fouls >= 6)) {
      const rotation = side === 'home' ? input.home.rotation : input.away.rotation;
      for (const r of rows) {
        const dev = Math.abs(r.minutes - rotation.targetMinutes[r.playerId]);
        assert.ok(
          dev <= BALANCE.sim.rotationMinutesTolerance,
          `${game.id} ${r.playerId} 分鐘 ${r.minutes} 與目標 ${rotation.targetMinutes[r.playerId]} 差 ${dev}，超過容忍 ${BALANCE.sim.rotationMinutesTolerance}`,
        );
      }
    }
  }
}

test('決定性：同一種子、同一輸入跑兩次，結果完全相同；不同種子結果不同', () => {
  const a = simulateGame(makeGame('LAL', 'BOS', 42), createRng(42), { includePlayByPlay: true });
  const b = simulateGame(makeGame('LAL', 'BOS', 42), createRng(42), { includePlayByPlay: true });
  assert.equal(JSON.stringify(a), JSON.stringify(b), '同種子兩次結果應完全相同');
  const c = simulateGame(makeGame('LAL', 'BOS', 42), createRng(43), { includePlayByPlay: true });
  assert.notEqual(JSON.stringify(a), JSON.stringify(c), '不同種子結果應不同');
});

test('Box score 加總：20 場隨機對戰，得分／時間／籃板加總正確、每隊 10 人、分鐘貼近目標', () => {
  const pickRng = createRng(20261208);
  for (let i = 0; i < 20; i++) {
    const hi = pickRng.nextInt(0, teamIds.length - 1);
    let ai = pickRng.nextInt(0, teamIds.length - 1);
    while (ai === hi) ai = pickRng.nextInt(0, teamIds.length - 1);
    const input = makeGame(teamIds[hi], teamIds[ai], 1000 + i);
    const { game } = simulateGame(input, createRng(1000 + i));
    assert.equal(game.status, 'final');
    // 四節（＋延長賽）比分加總等於總分
    assert.equal(game.quarterScores!.home.reduce((s, x) => s + x, 0), game.homeScore);
    assert.equal(game.quarterScores!.away.reduce((s, x) => s + x, 0), game.awayScore);
    assertBoxScoreSums(game, input);
  }
});

test('回合數：20 場每隊落在 90–108（延長賽每多一節放寬 12）', () => {
  const pickRng = createRng(20261208);
  for (let i = 0; i < 20; i++) {
    const hi = pickRng.nextInt(0, teamIds.length - 1);
    let ai = pickRng.nextInt(0, teamIds.length - 1);
    while (ai === hi) ai = pickRng.nextInt(0, teamIds.length - 1);
    const { game } = simulateGame(makeGame(teamIds[hi], teamIds[ai], 1000 + i), createRng(1000 + i));
    const otCount = game.quarterScores!.home.length - 4;
    const maxPoss = 108 + 12 * otCount;
    assert.ok(
      game.possessions!.home >= 90 && game.possessions!.home <= maxPoss,
      `${game.id} 主隊回合 ${game.possessions!.home} 應在 90–${maxPoss}`,
    );
    assert.ok(
      game.possessions!.away >= 90 && game.possessions!.away <= maxPoss,
      `${game.id} 客隊回合 ${game.possessions!.away} 應在 90–${maxPoss}`,
    );
    assert.ok(
      Math.abs(game.possessions!.home - game.possessions!.away) <= 8,
      `${game.id} 兩隊回合差 ${Math.abs(game.possessions!.home - game.possessions!.away)} 應 ≤ 8`,
    );
  }
});

test('共用回合數：兩隊整場回合數完全相等（真實籃球輪流進攻；2026-12-08 季後賽修正）', () => {
  // 機制（sim.ts）：整場目標回合數與逐節拆分、延長賽回合數皆兩隊共用，
  // 不再各自獨立抽。獨立抽時回合數差 SD 2.12、憑空放大分差變異
  // （3000 場實測分差 SD 15.24；回合數相等子集 15.01）；共用後 2000 場
  // 實測分差 SD 15.02、30+ 大勝 4.5%→3.5%，見診斷報告 §9.2。
  // 延長賽也共用（同一 qPossOT），故含延長賽的場次回合差仍為 0。
  const pickRng = createRng(20261209);
  for (let i = 0; i < 100; i++) {
    const hi = pickRng.nextInt(0, teamIds.length - 1);
    let ai = pickRng.nextInt(0, teamIds.length - 1);
    while (ai === hi) ai = pickRng.nextInt(0, teamIds.length - 1);
    const { game } = simulateGame(makeGame(teamIds[hi], teamIds[ai], 2000 + i), createRng(2000 + i));
    assert.equal(
      game.possessions!.home,
      game.possessions!.away,
      `${game.id} 兩隊回合數應完全相等，實際主 ${game.possessions!.home}／客 ${game.possessions!.away}`,
    );
  }
});

test('單場煙霧測試：一場完整比賽能跑完、四節比分加總等於總分、兩隊各 10 人', () => {
  // 種子 43（原 42）：傾向改版後同一種子會打出不同比賽，種子 42 的 LAL–BOS 改為打延長賽；
  // 煙霧測試只驗「一場完整比賽跑完」，改用 4 節結束的種子 43，斷言本身不變。
  const { game } = simulateGame(makeGame('LAL', 'BOS', 43), createRng(43));
  assert.equal(game.status, 'final');
  assert.ok(game.homeScore! > 0 && game.awayScore! > 0);
  assert.equal(game.quarterScores!.home.length, 4, '例行賽應為四節（此場無延長賽）');
  assert.equal(game.quarterScores!.home.reduce((s, x) => s + x, 0), game.homeScore);
  assert.equal(game.quarterScores!.away.reduce((s, x) => s + x, 0), game.awayScore);
  assert.equal(game.boxScore.filter(r => teamOfPlayer.get(r.playerId) === 'LAL').length, 10);
  assert.equal(game.boxScore.filter(r => teamOfPlayer.get(r.playerId) === 'BOS').length, 10);
  // 命中率落在合理範圍（不是全進或全不進）
  for (const teamId of ['LAL', 'BOS']) {
    const rows = game.boxScore.filter(r => teamOfPlayer.get(r.playerId) === teamId);
    const fgPct = rows.reduce((s, r) => s + r.fgMade, 0) / rows.reduce((s, r) => s + r.fgAtt, 0);
    assert.ok(fgPct > 0.35 && fgPct < 0.6, `${teamId} FG% ${fgPct.toFixed(3)} 應在 0.35–0.6`);
  }
});

test('逐回合文字轉播：開啟時第一行固定、事件齊全且型別合法；關閉時為空', () => {
  const on = simulateGame(makeGame('LAL', 'BOS', 42), createRng(42), { includePlayByPlay: true });
  assert.equal(on.playByPlay[0], '逐回合文字轉播（簡易版，之後加強）');
  assert.ok(on.playByPlay.length > 100, `轉播應有上百行，實際 ${on.playByPlay.length}`);
  assert.ok(on.game.events.length > 100, `事件應有上百筆，實際 ${on.game.events.length}`);
  const allowed = new Set(['shot', 'foul', 'turnover', 'rebound', 'substitution']);
  for (const e of on.game.events) {
    assert.ok(allowed.has(e.type), `事件型別 ${e.type} 不在允許範圍內`);
    assert.equal(e.gameId, on.game.id);
  }
  assert.ok(on.playByPlay.some(l => l.includes('命中')), '轉播應有命中紀錄');
  assert.ok(on.playByPlay.some(l => l.includes('換人')), '轉播應有換人紀錄');

  const off = simulateGame(makeGame('LAL', 'BOS', 42), createRng(42));
  assert.deepEqual(off.playByPlay, [], '未開啟轉播時 playByPlay 應為空');
  assert.deepEqual(off.game.events, [], '未開啟轉播時 Game.events 應為空');
});

test('延長賽：平手會打延長賽，分鐘總和為 240＋25×節數、狀態為 final', () => {
  // 固定對戰組合、換種子找一場打到延長賽的比賽（聯盟延長賽率約 1.5–2.5%，
  // LAL–BOS 此組合在種子 7000–7199 僅 0–2 場；2026-12-08 由 200 個種子放寬為 500 個，
  // 實測 5 場，見設計文件 §9.8 續）
  let otGame: ReturnType<typeof simulateGame>['game'] | null = null;
  let otInput: SimGameInput | null = null;
  for (let seed = 7000; seed < 7500; seed++) {
    const input = makeGame('LAL', 'BOS', seed);
    const { game } = simulateGame(input, createRng(seed));
    if (game.quarterScores!.home.length > 4) {
      otGame = game;
      otInput = input;
      break;
    }
  }
  assert.ok(otGame, '500 個種子內應至少有一場打到延長賽');
  assert.equal(otGame!.status, 'final');
  assert.notEqual(otGame!.homeScore, otGame!.awayScore, '延長賽後應分出勝負');
  assertBoxScoreSums(otGame!, otInput!);
});

test('背靠背：第二場能正常跑完、不影響 box score 結構', () => {
  const { game } = simulateGame(makeGame('LAL', 'BOS', 42, true), createRng(42));
  assert.equal(game.status, 'final');
  assert.ok(game.homeScore! > 0 && game.awayScore! > 0);
});

test('輪替硬性把關：目標分鐘總和 ≠ 240 時拒絕執行，240 通過（canSimulate 供 UI 接按鈕）', () => {
  // canSimulate：UI 接法——按鈕 disabled 用 ok，提示文字用 issues.join('；')
  const good = makeGame('LAL', 'BOS', 42).home.rotation;
  assert.deepEqual(canSimulate(good), { ok: true, issues: [] });
  for (const badSum of [239, 241, 245]) {
    const plan = { ...good, targetMinutes: { ...good.targetMinutes } };
    const firstId = plan.starters[0];
    plan.targetMinutes[firstId] = good.targetMinutes[firstId] + (badSum - 240);
    const check = canSimulate(plan);
    assert.equal(check.ok, false, `總和 ${badSum} 應不通過`);
    assert.ok(check.issues.some((m) => m.includes(`${badSum}`)), `issues 應指出總和 ${badSum}，實際 ${check.issues.join('；')}`);
    const input = makeGame('LAL', 'BOS', 42);
    input.home.rotation = plan;
    assert.throws(() => simulateGame(input, createRng(42)), /輪替目標分鐘不合法/, `總和 ${badSum} 的比賽應拒絕執行`);
  }
  // 240 通過：正常開打
  const ok = simulateGame(makeGame('LAL', 'BOS', 42), createRng(42));
  assert.equal(ok.game.status, 'final');
});

test('輪替契約：先發不是 5 人或輪替有未知球員時拋錯', () => {
  const badStarters = makeGame('LAL', 'BOS', 42);
  badStarters.home.rotation = { ...badStarters.home.rotation, starters: badStarters.home.rotation.starters.slice(0, 4) };
  assert.throws(() => simulateGame(badStarters, createRng(42)), /先發必須為 5 人/);
  const badId = makeGame('LAL', 'BOS', 42);
  badId.home.rotation = { ...badId.home.rotation, benchOrder: ['不存在的球員'] };
  assert.throws(() => simulateGame(badId, createRng(42)), /未知球員/);
});

test('drawPlayType 邊際：2 萬次抽樣的四種出手佔比應貼近傾向值（誤差 ±0.015；三分傾向超過飽和門檻者貼近飽和值）', () => {
  // 2026-12-08 模擬端修正第 4 步：擋拆分流不再重正規化，邊際佔比精確等於傾向值。
  // 舊版 Doncic 有效三分佔比 0.538 vs 傾向 0.477（擋拆分流把 0.477 放大成 0.576＋能力微調）。
  // 抽樣誤差：2 萬次的標準差約 0.0035，容忍 ±0.015 綽綽有餘；若機制退化（如重正規化回來）會立刻超標。
  // 注意：只有「三分」邊際等於傾向值本身（它是唯一有實測數據的量）；切入／中距離邊際為
  // 傾向值＋擋拆質量（擋拆未外彈的出手本來就是切入／中距離，見 drawPlayType 註解），
  // 低位邊際等於傾向值；四者加總為 1。舊版測試若直接拿四項對傾向值，會因數學上
  // 不可能（四項傾向加總為 1−pickAndRoll＜1）而誤判，此處改驗推導值。
  // 2026-12-08 步驟 0：三分傾向超過飽和門檻（0.45）者，邊際等於飽和後的值
  // （Curry 0.586→0.518、Doncic 0.477→0.464、純射手 0.7→0.575），拿掉的三分質量按比例
  // 分攤給其餘四項（縮放因子 s＝(1−飽和值)／(1−傾向值)）；門檻以下者邊際仍等於傾向值本身。
  const profiles: Array<{ label: string; t: import('../src/types.ts').PlayerTendencies }> = [
    { label: 'Doncic', t: { usage: 37, three: 0.477, midRange: 0.114, drive: 0.237, post: 0.017, pickAndRoll: 0.155 } },
    { label: 'Curry', t: { usage: 30.8, three: 0.586, midRange: 0.091, drive: 0.187, post: 0.014, pickAndRoll: 0.122 } },
    { label: 'SGA', t: { usage: 32.8, three: 0.263, midRange: 0.169, drive: 0.329, post: 0.025, pickAndRoll: 0.214 } },
    { label: 'Kessler', t: { usage: 15.9, three: 0.068, midRange: 0.071, drive: 0.185, post: 0.477, pickAndRoll: 0.199 } },
    { label: 'Lopez', t: { usage: 16.2, three: 0.434, midRange: 0.04, drive: 0.117, post: 0.282, pickAndRoll: 0.127 } },
    { label: 'Duren', t: { usage: 22.8, three: 0.006, midRange: 0.079, drive: 0.203, post: 0.501, pickAndRoll: 0.211 } },
    { label: '零三分長人', t: { usage: 12, three: 0, midRange: 0.05, drive: 0.2, post: 0.55, pickAndRoll: 0.2 } },
    { label: '純射手', t: { usage: 20, three: 0.7, midRange: 0.1, drive: 0.1, post: 0, pickAndRoll: 0.1 } },
  ];
  const N = 20000;
  for (const { label, t } of profiles) {
    const counts = { three: 0, midRange: 0, drive: 0, post: 0 };
    const rng = createRng(987654321);
    for (let i = 0; i < N; i++) counts[drawPlayType(t, rng)] += 1;
    // 推導邊際：三分＝飽和值；其餘三項＝縮放後的傾向值＋擋拆質量（按兩者傾向比例分配）。
    // 注意擋拆權重被抽中時分兩路：外彈（機率＝飽和三分值）投三分、未外彈依切入／中距離
    // 傾向比例分流——兩路加總後，擋拆對切入／中距離的貢獻為 pnr×比例（與三分值無關），
    // 故切入／中距離邊際＝s×（傾向值＋pnr×傾向比例），低位＝s×傾向值。
    const threeEff = saturatedThreeShare(t.three);
    const s = t.three < 1 ? (1 - threeEff) / (1 - t.three) : 1;
    const dm = t.drive + t.midRange;
    const expected: Record<'three' | 'midRange' | 'drive' | 'post', number> = {
      three: threeEff,
      midRange: s * (t.midRange + (dm > 0 ? t.pickAndRoll * t.midRange / dm : 0)),
      drive: s * (t.drive + (dm > 0 ? t.pickAndRoll * t.drive / dm : t.pickAndRoll)),
      post: s * t.post,
    };
    for (const k of ['three', 'midRange', 'drive', 'post'] as const) {
      const share = counts[k] / N;
      assert.ok(
        Math.abs(share - expected[k]) <= 0.015,
        `${label} ${k} 邊際 ${share.toFixed(3)} 應貼近推導值 ${expected[k].toFixed(3)}（±0.015）`,
      );
    }
  }
  // 擋拆外彈不能把三分佔比放大超過傾向值：上述邊際已覆蓋；此處另驗分流本身——
  // drawPlayType 的三分邊際等於傾向值，代表分流未放大（舊版分流會讓 Doncic 邊際衝到約 0.556）。
});

test('saturatedThreeShare：門檻以下不動、超過部分打對折（步驟 0，單一球員三分上限 9–11 顆）', () => {
  // 門檻 0.45、damp 0.5（見 BALANCE.sim.threeSaturation）：傾向本身不動，只壓模擬邊際。
  // 浮點運算以 ±1e-12 比較（0.45＋0.027×0.5 不等於十進位的 0.4635）。
  const approx = (actual: number, expected: number) =>
    assert.ok(Math.abs(actual - expected) < 1e-12, `飽和值應為 ${expected}，實際 ${actual}`);
  approx(saturatedThreeShare(0), 0);
  approx(saturatedThreeShare(0.3), 0.3);
  approx(saturatedThreeShare(0.45), 0.45);
  approx(saturatedThreeShare(0.477), 0.4635);
  approx(saturatedThreeShare(0.586), 0.518);
  approx(saturatedThreeShare(0.582), 0.516);
  approx(saturatedThreeShare(0.7), 0.575);
  approx(saturatedThreeShare(1), 0.725);
  // 單調且不超過原值：飽和只壓、不抬
  for (const v of [0.46, 0.5, 0.6, 0.8, 0.9]) {
    const s = saturatedThreeShare(v);
    assert.ok(s < v && s > 0.45, `飽和值應介於門檻與原值之間，${v}→${s}`);
  }
});

test('shootingFoulProbability：基準 × foulDraw、夾取、缺值預設 1', () => {
  const base = BALANCE.sim.shootingFoulRateByType.drive;
  assert.equal(shootingFoulProbability('drive', 1), base);
  assert.equal(shootingFoulProbability('drive', undefined), base, '無 foulDraw（舊存檔）視為 1');
  assert.equal(shootingFoulProbability('drive', null), base);
  assert.ok(Math.abs(shootingFoulProbability('drive', 1.67) - base * 1.67) < 1e-12, 'Doncic 1.67 倍');
  assert.equal(shootingFoulProbability('drive', 4.09), base * BALANCE.sim.foulDrawMax, '超過上限夾到 2.5');
  assert.equal(shootingFoulProbability('drive', 0), base * BALANCE.sim.foulDrawMin, '低於下限夾到 0.3');
  assert.ok(shootingFoulProbability('three', 2) < shootingFoulProbability('drive', 2), '三分犯規率應低於切入');
});

test('原始碼檢查：sim.ts 不使用 Math.random（決定性要求）', () => {
  const src = readFileSync('src/lib/sim.ts', 'utf8');
  assert.ok(!src.includes('Math.random('), 'sim.ts 不可呼叫 Math.random');
});
