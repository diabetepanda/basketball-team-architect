/**
 * 階段 5 修正回合：10 季逐日名單上限檢查（權威檢查）
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase5b-roster-daily-check.ts [種子...]
 * 預設種子 1–10（與 phase5-ten-season-run 相同流程），每季 runFullSeason
 * 帶 onDay 鉤子：每日先跑 runDailyTradeDuties（讓渡結算＋AI 交易），再逐隊
 * 檢查名單（標準＋雙向分開計）；休賽期在 runOffseasonAuto 前後、每輪 AI
 * 交易後、trim 後、gate 時各檢查一次。任一天／任一檢查點超上下限即記違規。
 *
 * 上限口徑（與 checkRosterLimits 同一規則）：
 * - 例行賽：標準 14–15 人、雙向 ≤3 人；
 * - 休賽期／季前（offseason／draft／freeAgency／summerLeague／preseason）：標準 ≤21 人、雙向 ≤3 人。
 *
 * 已知資料現況（不計入違規，見下方 initialOverage）：開局名單 MIL／LAC
 * 標準 16 人、MEM 雙向 4 人；runFullSeason 開季前強制裁員（enforceOpeningDayRosters）
 * 應在第一天比賽前把它們裁回上限，腳本驗證第一天檢查時已無超編。
 *
 * 結果寫入 scripts/phase5b-roster-daily-check-results.json；有違規時非零退出。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRng } from '../src/lib/rng.ts';
import { buildLeagueFromRoster, runFullSeason } from '../src/lib/runSeason.ts';
import { runOffseasonAuto, canAdvanceToNextSeason, trimRostersToRegularLimit } from '../src/lib/offseason.ts';
import { checkRosterLimits } from '../src/lib/salary.ts';
import { standardCountOf } from '../src/lib/personnelUtil.ts';
import { runAiTrades } from '../src/lib/tradeAi.ts';
import { runDailyTradeDuties, syncTeamPhases } from '../src/lib/tradeFlow.ts';
import { OFFSEASON_PHASES } from '../src/lib/trade.ts';
import { addDays } from '../src/lib/season.ts';
import type { League, Player } from '../src/types.ts';

interface Violation {
  season: number;
  date: string;
  stage: string;
  teamId: string;
  standard: number;
  twoWay: number;
  issues: string[];
}

interface SeasonRow {
  season: number;
  seed: number;
  seconds: number;
  daysChecked: number;
  violationDays: number;
  violations: Violation[];
  offseasonCheckpoints: Array<{ label: string; violations: Violation[] }>;
  tradesInSeason: number;
  tradesOffseason: number;
  openingDayTrimWaived: number;
}

/** 當下階段對應的 checkRosterLimits 口徑（與 trade.ts rosterPhase 同一對照）。 */
function rosterPhaseOf(league: League): 'offseason' | 'regular' {
  return OFFSEASON_PHASES.has(league.season.phase) ? 'offseason' : 'regular';
}

function checkAll(league: League, season: number, date: string, stage: string): Violation[] {
  const phase = rosterPhaseOf(league);
  const out: Violation[] = [];
  for (const team of league.teams) {
    const std = standardCountOf(team);
    const tw = team.twoWayIds.length;
    const check = checkRosterLimits(std, tw, phase);
    if (!check.ok) {
      out.push({ season, date, stage, teamId: team.id, standard: std, twoWay: tw, issues: check.issues });
    }
  }
  return out;
}

function main(): void {
  const seeds = process.argv.slice(2).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const runSeeds = seeds.length > 0 ? seeds : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const t0 = performance.now();
  const data = JSON.parse(readFileSync('data/roster-2026-27.json', 'utf8'));
  const players = (data.players as Player[]).filter((p) => p.teamId);
  console.log(`名單：${players.length} 名球員（30 隊）；種子：${runSeeds.join(', ')}`);

  const league = buildLeagueFromRoster(structuredClone(players), { seed: runSeeds[0], deadMoney: data.deadMoney });

  // ---- 開局現況快照（資料現況，不計入違規）----
  const initialOverage = league.teams
    .map((t) => ({ teamId: t.id, standard: standardCountOf(t), twoWay: t.twoWayIds.length }))
    .filter((r) => r.standard > 15 || r.twoWay > 3);
  console.log(`開局超編（資料現況）：${initialOverage.map((r) => `${r.teamId} 標準 ${r.standard} 人／雙向 ${r.twoWay} 人`).join('、') || '無'}`);

  const rows: SeasonRow[] = [];
  let totalViolationDays = 0;
  let totalViolations = 0;

  for (const seed of runSeeds) {
    const st0 = performance.now();
    const seasonYear = league.currentSeason;
    const tradeRng = createRng(seed * 100 + 7);
    const violations: Violation[] = [];
    const violationDates = new Set<string>();
    let daysChecked = 0;
    let tradesInSeason = 0;
    let openingDayTrimWaived = -1;

    const s = runFullSeason(league, createRng(seed), {
      onDay: (date) => {
        const d = runDailyTradeDuties(league, date, tradeRng, { enableAiTrades: true });
        if (d.trades) tradesInSeason += d.trades.details.length;
        // 開幕日強制裁員的結果由 runFullSeason 回傳（summary.openingDayTrim）；
        // 此處逐日檢查只看名單本身。
        daysChecked += 1;
        const dayViolations = checkAll(league, seasonYear, date, 'regular-season');
        if (dayViolations.length > 0) {
          violationDates.add(date);
          violations.push(...dayViolations);
        }
      },
    });
    if (s.stoppedEarly) throw new Error(`第 ${s.season} 季提早停止，10 季逐日檢查中止`);
    openingDayTrimWaived = s.openingDayTrim?.waived.length ?? -1;

    // ---- 休賽期檢查點 ----
    const offseasonCheckpoints: SeasonRow['offseasonCheckpoints'] = [];
    const checkpoint = (label: string): void => {
      const v = checkAll(league, seasonYear, league.season.currentDate, label);
      offseasonCheckpoints.push({ label, violations: v });
      if (v.length > 0) {
        violationDates.add(`${label}@${league.season.currentDate}`);
        violations.push(...v);
      }
    };
    checkpoint('offseason-before');
    const off = runOffseasonAuto(league, createRng(seed * 1000 + 11));
    void off;
    checkpoint('offseason-after-market');
    syncTeamPhases(league);
    let tradesOffseason = 0;
    for (const back of [14, 7, 0]) {
      const date = addDays(league.season.currentDate, -back);
      const r = runAiTrades(league, date, tradeRng);
      tradesOffseason += r.details.length;
      checkpoint(`offseason-trades-${back}d-before-opening`);
    }
    const postTradeTrim = trimRostersToRegularLimit(league, { autoUserTeam: true });
    checkpoint('offseason-after-post-trade-trim');
    const gate = canAdvanceToNextSeason(league);
    if (!gate.ok) {
      // gate 失敗本身即為違規（寫明原因；名單問題已由 checkpoint 記入）。
      violations.push({
        season: seasonYear,
        date: league.season.currentDate,
        stage: 'offseason-gate',
        teamId: '—',
        standard: -1,
        twoWay: -1,
        issues: gate.issues,
      });
      violationDates.add(`gate@${league.season.currentDate}`);
    }

    const seconds = Math.round(((performance.now() - st0) / 1000) * 10) / 10;
    totalViolationDays += violationDates.size;
    totalViolations += violations.length;
    rows.push({
      season: s.season,
      seed,
      seconds,
      daysChecked,
      violationDays: violationDates.size,
      violations: violations.slice(0, 20),
      offseasonCheckpoints,
      tradesInSeason,
      tradesOffseason,
      openingDayTrimWaived,
    });
    console.log(
      `季 ${s.season}（種子 ${seed}，${seconds} 秒）：檢查 ${daysChecked} 天、違規天數 ${violationDates.size}、` +
      `違規 ${violations.length} 項、開幕日強制裁員 ${openingDayTrimWaived} 人、` +
      `交易 ${tradesInSeason}＋${tradesOffseason} 筆（季中＋休賽期）、` +
      `休賽期交易後補裁員 ${postTradeTrim.waived.length} 人、gate ${gate.ok ? '通過' : '未通過'}`,
    );
    for (const v of violations.slice(0, 10)) {
      console.log(`  違規：${v.date} ${v.stage} ${v.teamId}（標準 ${v.standard} 人、雙向 ${v.twoWay} 人）：${v.issues.join('；')}`);
    }
  }

  const totalSeconds = Math.round(((performance.now() - t0) / 1000) * 10) / 10;
  const totalDays = rows.reduce((a, r) => a + r.daysChecked, 0);
  const out = {
    generatedAt: new Date().toISOString(),
    latest: true,
    seeds: runSeeds,
    initialOverage,
    totalSeconds,
    totalDaysChecked: totalDays,
    totalViolationDays,
    totalViolations,
    seasons: rows,
    notes: [
      '上限口徑：例行賽標準 14–15 人、雙向 ≤3 人；休賽期／季前標準 ≤21 人、雙向 ≤3 人（與 checkRosterLimits 同一規則）。',
      '開局超編（MIL／LAC 標準 16 人、MEM 雙向 4 人）為資料現況（Nance／Miller 依 BRef 改判為標準合約所致），由 runFullSeason 開季前強制裁員接住，不計入違規；第一天檢查時應已無超編。',
      '休賽期檢查點在 runOffseasonAuto 前後、每輪 AI 交易後、補裁員後各檢查一次；gate 未通過另計一項違規（原因寫在 issues）。',
      '逐日檢查只讀 rosterIds.length／twoWayIds.length，成本可忽略；耗時主要為 runFullSeason 本身。',
    ],
  };
  writeFileSync('scripts/phase5b-roster-daily-check-results.json', JSON.stringify(out, null, 2));
  console.log(
    `\n10 季逐日檢查完成：耗時 ${totalSeconds} 秒、檢查 ${totalDays} 天、違規天數 ${totalViolationDays}、違規總計 ${totalViolations} 項；` +
    `結果已寫入 scripts/phase5b-roster-daily-check-results.json`,
  );
  if (totalViolations > 0) {
    console.error('有違規，退出碼 1');
    process.exit(1);
  }
}

main();
