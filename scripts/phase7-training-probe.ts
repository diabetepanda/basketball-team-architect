/**
 * 階段 7 訓練強度取捨探針：高／正常／輕三檔的平均成長與受傷率對照。
 * 跑法：node scripts/phase7-training-probe.ts（約 10 秒）
 * 問題：高強度是否永遠最划算（成長 ×1.25、受傷 ×1.4）？若是，則訓練強度
 * 沒有取捨、AI 與玩家永遠選高強度，強度設定形同虛設。
 * 方法（同一批球員、同一組種子，三檔只差強度）：
 * - 成長：年輕球員（20 歲、Overall 65、潛力 90、30 分鐘）以 computeGrowthDelta
 *   跑 500 組種子，取平均單季 Overall 變化。
 * - 受傷：同一球員 82 場例行賽逐場 rollInjury（30 分鐘、疲勞 30、非背靠背、
 *   耐久 75、無傷病史），200 名球員 × 82 場，計每人每季受傷人次與預計缺席
 *   場數（恢復天數 ÷ 3.5 天／場）；另以 injuryProbability 給出解析值對照。
 * 結果寫入 scripts/phase7-training-probe-results.json。
 */
import { writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { computeGrowthDelta } from '../src/lib/growth.ts';
import { injuryProbability, rollInjury } from '../src/lib/injuries.ts';
import type { League, Player, RatingKey } from '../src/types.ts';

const RATING_KEYS = [
  'closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk',
  'postControl', 'ballHandle', 'passingAccuracy', 'passingVision', 'offensiveRebound',
  'defensiveRebound', 'interiorDefense', 'perimeterDefense', 'steal', 'block', 'hustle',
  'speed', 'acceleration', 'vertical', 'strength', 'stamina', 'durability', 'speedWithBall',
  'lateralQuickness', 'helpDefenseIQ', 'passingIQ', 'offensiveConsistency',
  'defensiveConsistency', 'intangibles', 'hands',
] as const;

function mkPlayer(id: string, intensity: Player['trainingIntensity']): Player {
  const ratings = {} as Record<RatingKey, number>;
  for (const k of RATING_KEYS) ratings[k] = 65;
  ratings.durability = 75;
  return {
    id, teamId: 'T1', name: id, nameZh: null, position: 'SG', secondaryPositions: [],
    jersey: null, age: 20, heightCm: 198, weightKg: 90, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: null, draftPick: null, yearsInTeam: 1,
    ratings: ratings as Player['ratings'], overall: 65, potential: 90, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: 'balanced', trainingIntensity: intensity,
    targetMinutes: 30, isUntouchable: false, dataSource: 'verified', dataNotes: null,
    createdAt: '', updatedAt: '',
  } as unknown as Player;
}

function mkLeague(players: Player[]): League {
  return {
    currentSeason: 2026,
    teams: [{ id: 'T1', name: 'T1', nameZh: 'T1', abbreviation: 'T1', conference: 'East', division: 'East', city: 'T1', wins: 0, losses: 0, rosterIds: players.map((p) => p.id), twoWayIds: [], rotation: { starters: [], benchOrder: [], targetMinutes: {} }, deadMoney: [], exceptionsUsed: [] }],
    players,
    contracts: [],
    season: { id: '2026-27', year: 2026, phase: 'regular', currentDate: '2026-10-21' },
    games: [], history: [], seasonHistory: [], transactions: [], archivedGames: [],
  } as unknown as League;
}

const INTENSITIES = ['light', 'normal', 'high'] as const;

function main(): void {
  // ---- 成長：500 組種子平均 ----
  const growth: Record<string, { n: number; avgDelta: number }> = {};
  for (const intensity of INTENSITIES) {
    const league = mkLeague([mkPlayer('g', intensity)]);
    let sum = 0;
    const n = 500;
    for (let s = 0; s < n; s++) {
      const p = mkPlayer('g', intensity);
      sum += computeGrowthDelta(p, league, createRng(3000 + s)).overallDelta;
    }
    growth[intensity] = { n, avgDelta: Math.round((sum / n) * 100) / 100 };
  }

  // ---- 受傷機率解析值（單場）----
  const analytic: Record<string, number> = {};
  for (const intensity of INTENSITIES) {
    const p = mkPlayer('a', intensity);
    analytic[intensity] = Math.round(
      injuryProbability(p, { date: '2026-11-01', minutes: 30, fatigue: 30, isBackToBack: false }) * 10000,
    ) / 100;
  }

  // ---- 受傷蒙地卡羅：200 名球員 × 82 場 ----
  const mc: Record<string, { players: number; incidents: number; incidentsPerPlayerSeason: number; majorIncidents: number; estGamesMissedPerPlayerSeason: number }> = {};
  for (const intensity of INTENSITIES) {
    const nPlayers = 200;
    let incidents = 0;
    let majors = 0;
    let recoveryDays = 0;
    for (let i = 0; i < nPlayers; i++) {
      const p = mkPlayer(`mc-${i}`, intensity);
      // 82 場：受傷期間不再抽傷（rollInjury 會回傳 null）；復出日以恢復天數推算，
      // 下一場在復出日之後才繼續抽（以 3.5 天／場換算）。
      let day = 0;
      let outUntilDay = -1;
      for (let g = 0; g < 82; g++) {
        day += 3.5;
        if (day < outUntilDay) continue;
        const inj = rollInjury(p, { date: '2026-11-01', minutes: 30, fatigue: 30, isBackToBack: false }, createRng(7000 + i * 1000 + g));
        if (!inj) continue;
        incidents += 1;
        if (inj.severity === 'major') majors += 1;
        const recDays = Math.max(1, Math.round((new Date(inj.expectedReturnOn ?? '2026-11-02').getTime() - new Date('2026-11-01').getTime()) / 86400000));
        // 缺席場數以當季剩餘賽程為上限（賽季報銷的重傷在季內只缺剩下的場次，
        // 恢復天數本身可能跨季；不封頂會把 200 天的恢復期全算成缺席）。
        const seasonRemainingDays = Math.max(0, 82 * 3.5 - day);
        recoveryDays += Math.min(recDays, seasonRemainingDays);
        outUntilDay = day + recDays;
        // 復出後傷病史＋1（影響後續機率，見 injuryProbability 的 history 因子）
        p.injuryHistory = [...(p.injuryHistory ?? []), { bodyPart: inj.bodyPart, injuryName: inj.injuryName, severity: inj.severity, gamesMissed: 0, permanentDecline: {}, seasonYear: 2026, date: '2026-11-01' }];
        p.injury = null;
        p.health = 'healthy';
      }
    }
    mc[intensity] = {
      players: nPlayers,
      incidents,
      incidentsPerPlayerSeason: Math.round((incidents / nPlayers) * 100) / 100,
      majorIncidents: majors,
      estGamesMissedPerPlayerSeason: Math.round(((recoveryDays / 3.5) / nPlayers) * 100) / 100,
    };
  }

  const out = {
    generatedAt: new Date().toISOString(),
    config: {
      growthFactor: BALANCE.training.intensityGrowthFactor,
      injuryFactor: BALANCE.training.intensityInjuryFactor,
    },
    cohort: '20 歲、Overall 65、潛力 90、30 分鐘、耐久 75、無傷病史、balanced 訓練重點',
    growthAvgDeltaPerSeason: growth,
    injuryPerGamePctAnalytic: analytic,
    injuryMonteCarlo82Games: mc,
    verdict: '',
  };
  // 取捨判定：高強度成長較多、但受傷人次與缺席場數亦明顯較多，才算有取捨。
  const gHigh = growth.high.avgDelta;
  const gNormal = growth.normal.avgDelta;
  const iHigh = mc.high.incidentsPerPlayerSeason;
  const iNormal = mc.normal.incidentsPerPlayerSeason;
  out.verdict =
    gHigh > gNormal && iHigh > iNormal
      ? `高強度有取捨：單季成長 ${gHigh}（正常 ${gNormal}，＋${Math.round(((gHigh - gNormal) / gNormal) * 100)}%），但每人每季受傷 ${iHigh} 人次（正常 ${iNormal}，＋${Math.round(((iHigh - iNormal) / iNormal) * 100)}%）、預計缺席 ${mc.high.estGamesMissedPerPlayerSeason} 場（正常 ${mc.normal.estGamesMissedPerPlayerSeason} 場）——不是永遠選高強度最划算。`
      : '高強度未呈現取捨（成長未較多或受傷未較多），須檢視係數。';
  writeFileSync('scripts/phase7-training-probe-results.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}
main();
