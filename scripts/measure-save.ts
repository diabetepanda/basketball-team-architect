/**
 * 存檔大小量測（階段 3 驗收腳本）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/measure-save.ts
 * 模擬 3 個完整賽季（種子 1–3，同一條聯盟連續跑），每季換季後量測
 * JSON 存檔大小（KB／MB）與讀檔時間（JSON.parse，ms；取 5 次平均），
 * 寫入 scripts/save-measure.json。
 * 控制方式：換季時舊賽季比賽歸檔為 ArchivedGame（只留比分與各節比分，
 * 不留逐人 box score 與 events），故每季存檔成長主要來自 ArchivedGame
 * （約 1326 場／季，每場約 150 位元組）與 SeasonHistory（每季約 300 名
 * 球員的例行賽＋季後賽數據列），而非完整的逐場 box score。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { deserializeLeague, serializeLeague } from '../src/lib/rollover.ts';
import type { Player } from '../src/types.ts';

interface MeasureRow {
  afterSeason: number;
  jsonBytes: number;
  jsonKB: number;
  jsonMB: number;
  parseMsAvg: number;
  gamesInLeague: number;
  archivedGames: number;
  seasonHistorySeasons: number;
  playerSeasonRows: number;
}

function measureParseMs(json: string): number {
  const runs: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const back = deserializeLeague(json);
    void back;
    runs.push(performance.now() - t0);
  }
  return Math.round((runs.reduce((a, b) => a + b, 0) / runs.length) * 10) / 10;
}

function main(): void {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  const league = buildLeagueFromRoster(players, { seed: 1 });

  const rows: MeasureRow[] = [];
  // 基準：開季前（未打任何比賽）的存檔大小
  {
    const json = serializeLeague(league);
    rows.push({
      afterSeason: 0,
      jsonBytes: json.length,
      jsonKB: Math.round(json.length / 1024),
      jsonMB: Math.round((json.length / 1024 / 1024) * 100) / 100,
      parseMsAvg: measureParseMs(json),
      gamesInLeague: league.games.length,
      archivedGames: league.archivedGames?.length ?? 0,
      seasonHistorySeasons: league.seasonHistory?.length ?? 0,
      playerSeasonRows: 0,
    });
  }

  for (const seed of [1, 2, 3]) {
    const t0 = performance.now();
    const summary = runFullSeason(league, createRng(seed));
    const seconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
    const json = serializeLeague(league);
    const playerRows = (league.seasonHistory ?? []).reduce((s, h) => s + h.playerSeasons.length, 0);
    rows.push({
      afterSeason: summary.season,
      jsonBytes: json.length,
      jsonKB: Math.round(json.length / 1024),
      jsonMB: Math.round((json.length / 1024 / 1024) * 100) / 100,
      parseMsAvg: measureParseMs(json),
      gamesInLeague: league.games.length,
      archivedGames: league.archivedGames?.length ?? 0,
      seasonHistorySeasons: league.seasonHistory?.length ?? 0,
      playerSeasonRows: playerRows,
    });
    console.log(
      `第 ${summary.season} 季跑完（${seconds} 秒）：存檔 ${Math.round(json.length / 1024)} KB` +
      `（${(json.length / 1024 / 1024).toFixed(2)} MB），讀檔 ${rows.at(-1)!.parseMsAvg} ms，` +
      `歸檔累計 ${league.archivedGames?.length} 場，歷史 ${league.seasonHistory?.length} 季、${playerRows} 列球員數據`,
    );
  }

  const growthPerSeasonKB = rows.length > 1
    ? Math.round(((rows.at(-1)!.jsonKB - rows[0].jsonKB) / 3) * 10) / 10
    : 0;
  const out = {
    generatedAt: new Date().toISOString(),
    rows,
    growthPerSeasonKB,
    notes: [
      '每季存檔成長來自 ArchivedGame（約 1326 場／季）與 SeasonHistory（每季 300 列球員數據）；當季比賽歸檔後不再保留逐人 box score，故成長趨緩、近似線性。',
      '若不歸檔（保留完整 box score），每季約多 1230 場 × 20 列 box score，存檔會以數 MB／季成長。',
    ],
  };
  writeFileSync('scripts/save-measure.json', JSON.stringify(out, null, 2));
  console.log(`平均每季成長約 ${growthPerSeasonKB} KB；結果已寫入 scripts/save-measure.json`);
}

main();
