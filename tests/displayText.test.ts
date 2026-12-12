/** 最後小修測試：玩家可見文字不得露出英文代碼／程式內部名稱。
 * 跑法：node --test tests/displayText.test.ts */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AWARD_LABEL_ZH, awardLabelZh, draftPickSourceNoteZh, moraleChemistryText,
  playerNameZh, sanitizePlayerText, teamNameZh,
} from '../src/lib/displayText.ts';
import { appendSeasonHistory, recordSeason } from '../src/lib/history.ts';
import { syncInfoEventsFromLeague } from '../src/lib/events.ts';
import type { AwardBallot, AwardType, League } from '../src/types.ts';

/**
 * 畫面文字偵測器：英文駝峰識別碼、獎項代碼、球員 id 形狀、已知內部欄位名。
 * 「年度 MVP／總決賽 MVP」是玩家看得懂的獎項名，掃描前先移除。
 */
const CODE_PATTERNS: RegExp[] = [
  /\b[a-z]+(?:[A-Z][a-z]+)+\b/, // camelCase：avgMorale、moraleEffect、fgDelta…
  /\b(?:SixthMan|CoachOfYear|AllNBA[123]|AllDefense[12]|AllRookie[12]|ROY|DPOY|MIP)\b/,
  /\b[A-Z]{2,4}\d?-[a-z0-9]+(?:-[a-z0-9]+)*\b/, // 球員 id：LAL-luka-doncic、T1-p0
  /\b(?:source|real|estimated)\b/, // 選秀權來源內部欄位值
];

export function findCodeLeaks(text: string): string[] {
  const cleaned = text.replace(/年度 MVP|總決賽 MVP/g, '');
  const hits: string[] = [];
  for (const re of CODE_PATTERNS) {
    const m = cleaned.match(new RegExp(re, 'g'));
    if (m) hits.push(...m);
  }
  return hits;
}

function assertClean(text: string, where: string): void {
  assert.deepEqual(findCodeLeaks(text), [], `${where} 露出代碼：${text}`);
}

function mkLeague(): League {
  const player = (id: string, name: string, nameZh: string, teamId: string) => ({
    id, name, nameZh, teamId,
  });
  const team = (id: string, nameZh: string) => ({ id, name: id, nameZh, abbreviation: id });
  return {
    currentSeason: 2026,
    season: { currentDate: '2027-06-20', standings: { LAL: { wins: 60, losses: 22 }, BOS: { wins: 55, losses: 27 } } },
    teams: [team('LAL', '洛杉磯湖人'), team('BOS', '波士頓塞爾提克')],
    players: [
      player('LAL-luka-doncic', 'Luka Doncic', '盧卡·東契奇', 'LAL'),
      player('BOS-jayson-tatum', 'Jayson Tatum', '傑森·塔圖姆', 'BOS'),
      player('LAL-austin-reaves', 'Austin Reaves', '奧斯汀·里夫斯', 'LAL'),
      player('BOS-jaylen-brown', 'Jaylen Brown', '傑倫·布朗', 'BOS'),
      player('LAL-lebron-james', 'LeBron James', '勒布朗·詹姆斯', 'LAL'),
    ],
    history: [], transactions: [], infoEvents: [], decisionEvents: [], userTeamId: 'LAL',
  } as unknown as League;
}

test('偵測器真的抓得到 SixthMan／avgMorale／LAL-luka-doncic 這類代碼', () => {
  assert.ok(findCodeLeaks('2026 SixthMan：LAL-luka-doncic').includes('SixthMan'));
  assert.ok(findCodeLeaks('2026 SixthMan：LAL-luka-doncic').includes('LAL-luka-doncic'));
  assert.ok(findCodeLeaks('avgMorale 62，moraleEffect +0.8%，chemistryEffect +0.4%').includes('avgMorale'));
  assert.ok(findCodeLeaks('source：411 張 real、9 張 est').includes('source'));
  assert.ok(findCodeLeaks('入選 AllNBA1、AllDefense2').includes('AllNBA1'));
  assert.deepEqual(findCodeLeaks('2026 最佳第六人：奧斯汀·里夫斯'), []);
  assert.deepEqual(findCodeLeaks('平均士氣 62，對命中率影響 +0.8%'), []);
});

test('全部 13 個獎項代碼都有中文獎項名且不露代碼', () => {
  const types = Object.keys(AWARD_LABEL_ZH) as AwardType[];
  assert.equal(types.length, 13);
  for (const t of types) assertClean(awardLabelZh(t), `獎項 ${t}`);
  assert.equal(awardLabelZh('SixthMan'), '最佳第六人');
  assert.equal(awardLabelZh('AllNBA1'), '年度第一隊');
  assert.equal(awardLabelZh('AllDefense2'), '年度防守第二隊');
  assert.equal(awardLabelZh('ROY'), '年度最佳新秀');
});

test('appendSeasonHistory 產生的歷史事件：中文獎項名＋球員中文名＋中文隊名', () => {
  const league = mkLeague();
  const cand = (playerId: string) => ({ playerId, coachId: null, teamId: 'LAL', score: 50, votes: 20 });
  const ballots: AwardBallot[] = (Object.keys(AWARD_LABEL_ZH) as AwardType[]).map((type) => ({
    type,
    winnerPlayerId: type === 'CoachOfYear' ? null : 'LAL-luka-doncic',
    winnerCoachId: type === 'CoachOfYear' ? 'coach-1' : null,
    winnerCoachName: type === 'CoachOfYear' ? 'JJ·雷迪克' : null,
    winnerTeamId: 'LAL',
    candidates: ['LAL-luka-doncic', 'BOS-jayson-tatum', 'LAL-austin-reaves', 'BOS-jaylen-brown', 'LAL-lebron-james'].map(cand),
  }));
  const history = recordSeason(league, {
    championTeamId: 'LAL', runnerUpTeamId: 'BOS', fmvpPlayerId: 'LAL-luka-doncic',
    results: { LAL: 'champion', BOS: 'runnerUp' },
  }, ballots, [], []);
  appendSeasonHistory(league, history);
  assert.equal(league.history.length, 1 + 13);
  for (const rec of league.history) {
    assertClean(rec.title, '歷史事件標題');
    assertClean(rec.detail, '歷史事件內容');
    assert.ok(!rec.title.includes('LAL') && !rec.title.includes('BOS'), rec.title);
  }
  const sixth = league.history.find((r) => r.title.includes('最佳第六人'))!;
  assert.ok(sixth.title.includes('盧卡·東契奇'), sixth.title);
  const coy = league.history.find((r) => r.title.includes('年度最佳教練'))!;
  assert.ok(coy.title.includes('JJ·雷迪克') && coy.title.includes('洛杉磯湖人'), coy.title);
  const champ = league.history[0];
  assert.ok(champ.title.includes('洛杉磯湖人') && champ.detail.includes('波士頓塞爾提克'), champ.title);
});

test('舊存檔文字清洗：syncInfoEvents 把代碼標題換成中文（冪等）', () => {
  const league = mkLeague();
  league.history.push(
    {
      id: 'hist-2026-SixthMan', season: 2026, date: '2027-06-20', kind: 'award',
      title: '2026 SixthMan：LAL-austin-reaves', detail: '獲得 SixthMan',
      teamId: 'LAL', playerId: 'LAL-austin-reaves',
    },
    {
      id: 'hist-2026-championship', season: 2026, date: '2027-06-20', kind: 'championship',
      title: 'LAL 奪得 2026-27 賽季總冠軍', detail: '總決賽擊敗 BOS',
      teamId: 'LAL', playerId: null,
    },
  );
  syncInfoEventsFromLeague(league);
  for (const ev of league.infoEvents ?? []) {
    assertClean(ev.title, '資訊事件標題');
    assertClean(ev.detail, '資訊事件內容');
  }
  const sixth = (league.infoEvents ?? []).find((e) => e.title.includes('最佳第六人'))!;
  assert.ok(sixth.title.includes('奧斯汀·里夫斯'), sixth.title);
  // 再同步一次不變（冪等）
  const before = JSON.stringify(league.infoEvents);
  syncInfoEventsFromLeague(league);
  assert.equal(JSON.stringify(league.infoEvents), before);
});

test('士氣／化學說明與選秀權來源說明是中文句子、不露欄位名', () => {
  const text = moraleChemistryText({
    avgMorale: 62.4, moraleNeutral: 55, moraleEffect: 0.008,
    chemistry: 58, chemistryNeutral: 50, chemistryEffect: 0.004, total: 0.012,
  });
  assert.equal(text, '平均士氣 62（中性 55），對命中率影響 +0.8%；化學反應 58（中性 50），對命中率影響 +0.4%；合計 +1.2%');
  assertClean(text, '士氣化學說明');
  assertClean(draftPickSourceNoteZh(), '選秀權來源說明');
  assert.ok(draftPickSourceNoteZh().includes('411') && draftPickSourceNoteZh().includes('估算'));
});

test('查不到球員／球隊時不露 id；sanitize 處理未知 id 形狀', () => {
  const league = mkLeague();
  assert.equal(playerNameZh(league, 'XXX-nobody'), '未知球員');
  assert.equal(teamNameZh(league, 'XXX'), '未知球隊');
  assert.equal(playerNameZh(league, 'LAL-luka-doncic'), '盧卡·東契奇');
  const cleaned = sanitizePlayerText(league, 'AllNBA1：LAL-luka-doncic、XXX-nobody（avgMorale 62）');
  assertClean(cleaned, '清洗後文字');
  assert.ok(cleaned.includes('年度第一隊') && cleaned.includes('盧卡·東契奇') && cleaned.includes('平均士氣'), cleaned);
});
