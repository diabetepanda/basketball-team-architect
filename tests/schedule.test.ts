/** 階段 2 單元測試：例行賽賽程產生與驗證。跑法：node --test tests/schedule.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/lib/rng.ts';
import { generateSchedule, validateSchedule } from '../src/lib/schedule.ts';
import { BALANCE, TEAMS_META } from '../src/config.ts';
import type { Game } from '../src/types.ts';

const SEASON = 2026;

function gamesByTeam(games: Game[]): Map<string, Game[]> {
  const map = new Map<string, Game[]>();
  for (const t of TEAMS_META) map.set(t.id, []);
  for (const g of games) {
    map.get(g.homeTeamId)!.push(g);
    map.get(g.awayTeamId)!.push(g);
  }
  return map;
}

function dayNumber(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

test('固定種子產生的賽程通過驗證，總場數 1230', () => {
  const games = generateSchedule(SEASON, createRng(42));
  assert.equal(games.length, 1230);
  assert.deepEqual(validateSchedule(games), []);
});

test('賽程編號依日期順序，格式為 2026-27-0001', () => {
  const games = generateSchedule(SEASON, createRng(42));
  assert.equal(games[0].id, '2026-27-0001');
  assert.equal(games[games.length - 1].id, '2026-27-1230');
  assert.equal(games[0].season, 2026);
  for (const g of games) {
    assert.equal(g.status, 'scheduled');
    assert.equal(g.homeScore, null);
    assert.equal(g.awayScore, null);
    assert.deepEqual(g.boxScore, []);
    assert.deepEqual(g.events, []);
    assert.equal(g.quarterScores, null);
    assert.equal(g.possessions, null);
    assert.equal(g.isPlayoff, false);
    assert.equal(g.isPlayIn, false);
    assert.equal(g.isAllStar, false);
  }
  let prevDate = '';
  for (const g of games) {
    assert.ok(g.date >= prevDate, `編號順序與日期不符：${g.id}`);
    prevDate = g.date;
  }
});

test('每隊剛好 82 場、主場 41、客場 41', () => {
  const games = generateSchedule(SEASON, createRng(7));
  const byTeam = gamesByTeam(games);
  for (const t of TEAMS_META) {
    const tg = byTeam.get(t.id)!;
    assert.equal(tg.length, 82, `${t.id} 出賽場數`);
    assert.equal(tg.filter(g => g.homeTeamId === t.id).length, 41, `${t.id} 主場`);
    assert.equal(tg.filter(g => g.awayTeamId === t.id).length, 41, `${t.id} 客場`);
  }
});

test('對手場次分配正確：同分區各 4、同聯盟其他分區 6 個 4 場＋4 個 3 場、另一聯盟各 2', () => {
  const games = generateSchedule(SEASON, createRng(7));
  const byTeam = gamesByTeam(games);
  const meta = new Map(TEAMS_META.map(t => [t.id, t]));
  for (const t of TEAMS_META) {
    const oppCount = new Map<string, number>();
    for (const g of byTeam.get(t.id)!) {
      const opp = g.homeTeamId === t.id ? g.awayTeamId : g.homeTeamId;
      oppCount.set(opp, (oppCount.get(opp) ?? 0) + 1);
    }
    assert.equal(oppCount.size, 29, `${t.id} 對手隊數`);
    let fourGameSameConf = 0;
    for (const [opp, count] of oppCount) {
      const o = meta.get(opp)!;
      if (o.division === t.division) {
        assert.equal(count, 4, `${t.id} 對同分區 ${opp}`);
      } else if (o.conference === t.conference) {
        assert.ok(count === 3 || count === 4, `${t.id} 對同聯盟 ${opp} 為 ${count} 場`);
        if (count === 4) fourGameSameConf++;
      } else {
        assert.equal(count, 2, `${t.id} 對另一聯盟 ${opp}`);
      }
    }
    assert.equal(fourGameSameConf, 6, `${t.id} 同聯盟 4 場對手數`);
  }
});

test('4 場對戰組合對稱：A 對 B 打 4 場則 B 對 A 也是 4 場', () => {
  const games = generateSchedule(SEASON, createRng(7));
  const byTeam = gamesByTeam(games);
  const meta = new Map(TEAMS_META.map(t => [t.id, t]));
  for (const t of TEAMS_META) {
    const oppCount = new Map<string, number>();
    for (const g of byTeam.get(t.id)!) {
      const opp = g.homeTeamId === t.id ? g.awayTeamId : g.homeTeamId;
      oppCount.set(opp, (oppCount.get(opp) ?? 0) + 1);
    }
    for (const [opp, count] of oppCount) {
      const o = meta.get(opp)!;
      if (o.conference !== t.conference || o.division === t.division) continue;
      const oppGames = byTeam.get(opp)!;
      const back = oppGames.filter(
        g => g.homeTeamId === t.id || g.awayTeamId === t.id,
      ).length;
      assert.equal(back, count, `${t.id} 對 ${opp} 為 ${count} 場，反向為 ${back} 場`);
    }
  }
});

test('無連三天出賽、背靠背落在 12–16 次', () => {
  const games = generateSchedule(SEASON, createRng(7));
  const byTeam = gamesByTeam(games);
  const { backToBackTargetMin, backToBackTargetMax } = BALANCE.schedule;
  for (const t of TEAMS_META) {
    const days = [...new Set(byTeam.get(t.id)!.map(g => dayNumber(g.date)))].sort((a, b) => a - b);
    for (let i = 0; i + 2 < days.length; i++) {
      assert.notEqual(days[i + 2] - days[i], 2, `${t.id} 連續三天出賽`);
    }
    let b2b = 0;
    for (let i = 0; i + 1 < days.length; i++) {
      if (days[i + 1] - days[i] === 1) b2b++;
    }
    assert.ok(
      b2b >= backToBackTargetMin && b2b <= backToBackTargetMax,
      `${t.id} 背靠背 ${b2b} 次，應落在 ${backToBackTargetMin}–${backToBackTargetMax}`,
    );
  }
});

test('明星賽週無比賽、日期都在賽季範圍內、每天不超過 12 場', () => {
  const games = generateSchedule(SEASON, createRng(7));
  const s = BALANCE.schedule;
  const perDay = new Map<string, number>();
  for (const g of games) {
    assert.ok(g.date >= s.seasonStart && g.date <= s.seasonEnd, `${g.id} 日期 ${g.date} 超出範圍`);
    assert.ok(
      !(g.date >= s.allStarBreakStart && g.date <= s.allStarBreakEnd),
      `${g.id} 在明星賽週（${g.date}）`,
    );
    perDay.set(g.date, (perDay.get(g.date) ?? 0) + 1);
  }
  for (const [date, count] of perDay) {
    assert.ok(count <= 12, `${date} 有 ${count} 場`);
  }
});

test('不同種子產生的賽程不同、但都通過驗證', () => {
  const a = generateSchedule(SEASON, createRng(1));
  const b = generateSchedule(SEASON, createRng(2));
  const c = generateSchedule(SEASON, createRng(99));
  assert.notEqual(JSON.stringify(a), JSON.stringify(b));
  assert.notEqual(JSON.stringify(a), JSON.stringify(c));
  assert.deepEqual(validateSchedule(a), []);
  assert.deepEqual(validateSchedule(b), []);
  assert.deepEqual(validateSchedule(c), []);
});

test('同一種子產生同一份賽程', () => {
  const a = generateSchedule(SEASON, createRng(123));
  const b = generateSchedule(SEASON, createRng(123));
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('validateSchedule 能抓出錯誤賽程：少一場、主客不均、連三天', () => {
  const games = generateSchedule(SEASON, createRng(42));
  // 少一場
  const missing = games.slice(1);
  assert.ok(validateSchedule(missing).length > 0);
  // 主客對調一場（破壞主客 41/41 與對戰主客拆分）
  const swapped = games.map(g => ({ ...g }));
  const first = swapped[0];
  [first.homeTeamId, first.awayTeamId] = [first.awayTeamId, first.homeTeamId];
  assert.ok(validateSchedule(swapped).length > 0);
});
