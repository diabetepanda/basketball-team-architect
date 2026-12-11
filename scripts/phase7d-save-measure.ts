/**
 * 階段 7 第三輪修正（7d）存檔分段量測：量 serializeLeague 各段的實際位元組，
 * 找出 20 季 8.81 MB 的組成，供壓縮設計用（不是總量測，見 scripts/measure-save.ts）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7d-save-measure.ts [季數]
 * 預設 5 季（種子 1–5，同一條聯盟連續跑，管線與 7c 連跑相同但不跑選秀細節收集）。
 * 結果寫入 scripts/phase7d-save-measure-results.json。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { runDraftPhase } from '../src/lib/draft.ts';
import { addDays } from '../src/lib/season.ts';
import type { League, Player } from '../src/types.ts';

const seasons = Number(process.argv[2] ?? 5);
const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
const players = (data.players as Player[]).filter((p) => p.teamId);
const league: League = buildLeagueFromRoster(structuredClone(players), { seed: 1, deadMoney: data.deadMoney });

function sectionSizes(json: string): Record<string, number> {
  const obj = JSON.parse(json) as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = JSON.stringify(v).length;
  }
  out._total = json.length;
  return out;
}

const rows: Array<{ afterSeason: number; totalMB: number; sectionsMB: Record<string, number>; counts: Record<string, number> }> = [];
function measure(afterSeason: number): void {
  const json = serializeLeague(league);
  const back = deserializeLeague(json);
  const rt = serializeLeague(back);
  const sections = sectionSizes(json);
  const sectionsMB: Record<string, number> = {};
  for (const [k, v] of Object.entries(sections)) sectionsMB[k] = Math.round((v / 1024 / 1024) * 1000) / 1000;
  rows.push({
    afterSeason,
    totalMB: Math.round((json.length / 1024 / 1024) * 100) / 100,
    sectionsMB,
    counts: {
      players: league.players.length,
      retiredPlayers: league.players.filter((p) => p.retired).length,
      archivedGames: league.archivedGames?.length ?? 0,
      seasonHistorySeasons: league.seasonHistory?.length ?? 0,
      seasonHistoryRows: (league.seasonHistory ?? []).reduce((a, s) => a + s.playerSeasons.length, 0),
      transactions: league.transactions.length,
      history: league.history.length,
      growthReports: (league.growthReports ?? []).length,
    },
  });
  console.log(
    `第 ${afterSeason} 季後：總計 ${rows[rows.length - 1]!.totalMB} MB（round-trip ${rt.length === json.length ? '逐字一致' : `差 ${rt.length - json.length} 位元組`}）`,
    JSON.stringify(sectionsMB),
  );
}

measure(0);
for (let i = 0; i < seasons; i++) {
  const seed = i + 1;
  const tradeRng = createRng(seed * 100 + 7);
  const s = runFullSeason(league, createRng(seed), {
    onDay: (date) => { runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true }); },
  });
  if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止`);
  runDraftPhase(league, createRng(seed * 1000 + 77));
  runOffseasonAuto(league, createRng(seed * 1000 + 11), { generateCount: 0 });
  syncTeamPhases(league);
  for (const back of [14, 7, 0]) {
    runAiTrades(league, addDays(league.season.currentDate, -back), tradeRng);
  }
  trimRostersToRegularLimit(league, { autoUserTeam: true });
  measure(s.season);
  console.log(`  季 ${s.season} 完成，冠軍 ${s.champion}`);
}
writeFileSync('scripts/phase7d-save-measure-results.json', JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 2));
