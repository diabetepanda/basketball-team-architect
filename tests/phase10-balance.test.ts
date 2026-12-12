/**
 * 階段 10 第二棒測試：選秀權滾動補齊、到期核心放人門檻、存檔壓縮。
 * 跑法：node --test tests/phase10-balance.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureDraftPicks } from '../src/lib/trade.ts';
import { evaluateOffer } from '../src/lib/tradeAi.ts';
import { serializeLeague, deserializeLeague } from '../src/lib/rollover.ts';
import { buildTwoTeamLeague, TRADE_AI_DATE, pickId } from './tradeAi-helpers.ts';

test('階段10：ensureDraftPicks 滾動補齊未來 7 年視野（舊版 2034 後無未來籤）', () => {
  const { league } = buildTwoTeamLeague();
  const initial = league.picks.length;
  assert.ok(initial > 0);
  // 模擬推進 10 年：舊籤年份全過期，補齊後應有 currentSeason+1..+7。
  league.currentSeason += 10;
  ensureDraftPicks(league);
  for (const team of league.teams) {
    for (let y = league.currentSeason + 1; y <= league.currentSeason + 7; y++) {
      for (const round of [1, 2]) {
        const found = league.picks.filter(
          (p) => p.originalTeamId === team.id && p.season === y && p.round === round);
        assert.equal(found.length, 1, `${team.id} ${y} R${round} 應恰一張`);
        assert.equal(found[0]!.currentTeamId, team.id);
        assert.equal(found[0]!.status, 'held');
      }
    }
  }
  // 冪等：再呼叫不重複補建。
  const after = league.picks.length;
  ensureDraftPicks(league);
  assert.equal(league.picks.length, after);
});

test('階段10：重建隊到期核心放人門檻低於非到期核心（玩家面門檻不變）', () => {
  // 包裹盈餘約 +9.3%（介於到期門檻 8% 與一般核心門檻 40% 之間）。
  const proposalFor = (league: Parameters<typeof pickId>[0]) => ({
    fromTeamId: 'T1', toTeamId: 'T2',
    fromPlayers: ['T1-p1', 'T1-p5'], toPlayers: ['T2-p0'],
    fromPicks: [pickId(league, 'T1', 2028, 1), pickId(league, 'T1', 2030, 2)], toPicks: [] as string[],
  });
  // 非到期核心（剩 2 年）：核心保護擋下。
  const a = buildTwoTeamLeague();
  a.t2.phase = 'rebuilding';
  const evA = evaluateOffer(a.league, proposalFor(a.league), TRADE_AI_DATE);
  assert.equal(evA.decision, 'reject');
  assert.ok(evA.reasons.some((r) => r.includes('核心')),
    `非到期核心應被核心保護擋下，實際 ${evA.reasons.join('；')}`);
  // 到期核心（剩 1 年）：不再以核心保護為由拒絕（仍須過盈餘門檻）。
  const b = buildTwoTeamLeague();
  b.t2.phase = 'rebuilding';
  const c = b.league.contracts!.find((x) => x.playerId === 'T2-p0')!;
  c.yearsRemaining = 1;
  const evB = evaluateOffer(b.league, proposalFor(b.league), TRADE_AI_DATE);
  assert.ok(!evB.reasons.some((r) => r.includes('核心')),
    `到期核心不應被核心保護擋下，實際 ${evB.reasons.join('；')}`);
  // 玩家面盈餘門檻仍為 12%（反作弊不放寬）。
  assert.ok(evB.thresholdPct >= 0.12 - 1e-9);
});

test('階段10：存檔壓縮舊季 guided 摘要與成長報告，生涯紀錄保留且可讀回', () => {
  const { league } = buildTwoTeamLeague();
  league.currentSeason = 2046;
  league.guidedHistory = Array.from({ length: 10 }, (_, i) => ({
    seasonYear: 2037 + i,
    summaries: { draft: { lines: [`第 ${2037 + i} 屆選秀`], data: { blob: 'x'.repeat(5000) } } },
  })) as never;
  league.growthReports = Array.from({ length: 10 }, (_, i) => ({
    season: 2037 + i,
    entries: [{ playerId: 'T1-p0', overallDelta: 1, reason: 'growth', topChanges: [] }],
  })) as never;
  league.seasonHistory = [{
    season: 2030, championTeamId: 'T1', runnerUpTeamId: 'T2', fmvpPlayerId: null,
    awards: [], leaders: { scoring: null, rebounding: null, assists: null },
    teamRecords: [], playerSeasons: [],
  }] as never;
  const json = serializeLeague(league);
  const parsed = JSON.parse(json) as Record<string, unknown>;
  const gh = parsed.guidedHistory as Array<Record<string, unknown>>;
  // 舊季（< currentSeason-3）只留摘要文字，data 清空。
  const old = gh.find((h) => h.seasonYear === 2037)!;
  const oldSummaries = old.summaries as Record<string, { lines: string[]; data: object }>;
  assert.deepEqual(oldSummaries.draft!.lines, ['第 2037 屆選秀']);
  assert.deepEqual(oldSummaries.draft!.data, {});
  // 成長報告只留最近 5 季。
  const gr = parsed.growthReports as unknown[];
  assert.ok(gr.length <= 6, `growthReports 應只留最近數季，實際 ${gr.length}`);
  // 生涯／冠軍紀錄保留，讀回不壞。
  const back = deserializeLeague(json);
  assert.equal(back.seasonHistory?.[0]?.championTeamId, 'T1');
  assert.equal(back.currentSeason, 2046);
});
