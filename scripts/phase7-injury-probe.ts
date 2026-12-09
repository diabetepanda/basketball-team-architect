/**
 * 階段 7 傷病探針：跑 1 季完整賽季，印出傷病統計，對照真實 NBA 大致水準。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7-injury-probe.ts [種子...]
 * 預設種子 1（可傳多個種子取平均）。
 * 統計口徑：
 * - 受傷人次：本季 injuryHistory 新增筆數（每筆＝一次傷病結案，含季中仍在養傷者
 *   的當前 injury）＋季末仍在養傷人數；以 injuryHistory 為主（輕傷 1–7 天者
 *   多數已結案記入 history，季末仍在養傷的重傷者另計）。
 * - 平均缺席場數：injuryHistory 各筆 gamesMissed 的平均（只計已結案者；
 *   季末仍在養傷者的缺席場數持續累計中，不計入平均）。
 * - 重傷人數：injuryHistory 中 severity='major' 的筆數＋季末仍在養重傷者。
 * - 永久下降人數：injuryHistory 中 permanentDecline 非空的筆數。
 * 對照真實 NBA：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、
 * 約 15–20% 球員缺席 10+ 場。
 * 結果寫入 scripts/phase7-injury-probe-results.json。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import type { League, Player } from '../src/types.ts';

interface SeedRow {
  seed: number;
  incidents: number;
  incidentsPerTeam: number;
  avgGamesMissed: number;
  majorCount: number;
  majorPerTeam: number;
  permanentDeclineCount: number;
  playersMissed10Plus: number;
  playersMissed10PlusPct: number;
  seasonEndingCount: number;
}

function mean1(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

function probeOne(seed: number): SeedRow {
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = data.players as Player[];
  const league: League = buildLeagueFromRoster(structuredClone(players), {
    seed,
    deadMoney: data.deadMoney,
  });
  // 只跑一季：跳過換季（rollover 會結案開幕日前到期的傷病，影響季末統計口徑）
  runFullSeason(league, createRng(seed), { skipRollover: true });

  const teamCount = league.teams.length;
  let incidents = 0;
  let majorCount = 0;
  let permanentDeclineCount = 0;
  let missedSum = 0;
  let missedN = 0;
  let playersMissed10Plus = 0;
  let seasonEndingCount = 0;
  const missedByPlayer = new Map<string, number>();
  for (const p of league.players) {
    const history = p.injuryHistory ?? [];
    let totalMissed = 0;
    for (const h of history) {
      incidents += 1;
      totalMissed += h.gamesMissed;
      missedSum += h.gamesMissed;
      missedN += 1;
      if (h.severity === 'major') majorCount += 1;
      // 永久下降：只計有實質下降者（任一能力 ≤ −2；中傷的 −1 微降不計，
      // 否則數字會被中傷灌水）。重傷的十字韌帶／阿基里斯腱為 −3～−5。
      if (h.permanentDecline && Object.values(h.permanentDecline).some((v) => (v ?? 0) <= -2)) {
        permanentDeclineCount += 1;
      }
    }
    if (p.injury) {
      // 季末仍在養傷：算一次人次（尚未結案，不進 history）
      incidents += 1;
      totalMissed += p.injury.gamesMissed;
      if (p.injury.severity === 'major') majorCount += 1;
      if (p.injury.isSeasonEnding) seasonEndingCount += 1;
      // 重傷復出後才套用永久下降（recoverInjury 時）；季末仍在養傷的重傷者，
      // 其 permanentEffect 已定、復出時必降，計入「將永久下降」人數。
      // （重傷恢復期 180–330 天，季內幾乎不會復出——本季永久下降多半在
      // 休賽期／下季復出時才套用，見 rolloverSeason。）
      if (
        p.injury.permanentEffect
        && Object.values(p.injury.permanentEffect).some((v) => (v ?? 0) <= -2)
      ) {
        permanentDeclineCount += 1;
      }
    }
    if (totalMissed > 0) missedByPlayer.set(p.id, totalMissed);
    if (totalMissed >= 10) playersMissed10Plus += 1;
  }
  const rosterSize = league.players.filter((p) => p.teamId !== null).length;
  return {
    seed,
    incidents,
    incidentsPerTeam: Math.round((incidents / teamCount) * 10) / 10,
    avgGamesMissed: missedN === 0 ? 0 : Math.round((missedSum / missedN) * 10) / 10,
    majorCount,
    majorPerTeam: Math.round((majorCount / teamCount) * 10) / 10,
    permanentDeclineCount,
    playersMissed10Plus,
    playersMissed10PlusPct: Math.round((playersMissed10Plus / Math.max(1, rosterSize)) * 1000) / 10,
    seasonEndingCount,
  };
}

const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n));
const runSeeds = seeds.length > 0 ? seeds : [1];
const rows: SeedRow[] = [];
for (const seed of runSeeds) {
  const row = probeOne(seed);
  rows.push(row);
  console.log(
    `種子 ${seed}：受傷 ${row.incidents} 人次（${row.incidentsPerTeam}／隊）、`
    + `平均缺席 ${row.avgGamesMissed} 場、重傷 ${row.majorCount} 人（${row.majorPerTeam}／隊）、`
    + `永久下降 ${row.permanentDeclineCount} 人、缺席 10+ 場 ${row.playersMissed10Plus} 人（${row.playersMissed10PlusPct}%）、`
    + `賽季報銷 ${row.seasonEndingCount} 人`,
  );
}
if (rows.length > 1) {
  console.log(
    `平均（${rows.length} 季）：受傷 ${mean1(rows.map((r) => r.incidentsPerTeam))} 人次／隊、`
    + `平均缺席 ${mean1(rows.map((r) => r.avgGamesMissed))} 場、`
    + `重傷 ${mean1(rows.map((r) => r.majorPerTeam))} 人／隊、`
    + `永久下降 ${mean1(rows.map((r) => r.permanentDeclineCount))} 人、`
    + `缺席 10+ 場 ${mean1(rows.map((r) => r.playersMissed10PlusPct))}%`,
  );
}
console.log('對照真實 NBA：每隊每季約 5–8 人次受傷、重傷約 1–2 人／隊、約 15–20% 球員缺席 10+ 場');
writeFileSync(
  'scripts/phase7-injury-probe-results.json',
  JSON.stringify({ latest: true, rows }, null, 2),
);
console.log('結果寫入 scripts/phase7-injury-probe-results.json');
