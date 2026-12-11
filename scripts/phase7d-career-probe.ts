/**
 * 階段 7 第三輪修正（7d）生涯探針：選秀班生涯成長模擬（不跑完整賽季）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7d-career-probe.ts [classes] [out]
 * 預設 40 屆，每屆 70 名新秀全取，以 prospectToPlayer 轉 Player 後連續
 * 12 年 applyPlayerGrowth（targetMinutes=30、每年 age+1），量測每屆
 * 峰值 85+／90+ 人數、5 年後 85+／90+ 人數、bust／steal、落選翻身率。
 * 用途：調參迭代（ceilingByPickBand／headroomFullScale／ageBaseDelta／
 * 落選 gem 尾巴）的快速驗證，不跑 20 季連跑。
 * 定義與連跑一致：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後
 * 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75；峰值＝12 年內最高 OVR。
 */
import { writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { BALANCE } from '../src/config.ts';
import { generateDraftClass, prospectToPlayer, trueOverallOf } from '../src/lib/draftProspects.ts';
import { applyPlayerGrowth } from '../src/lib/growth.ts';
import type { League, Player } from '../src/types.ts';

const classes = Number(process.argv[2] ?? 40);
const outPath = process.argv[3] ?? 'scripts/phase7d-career-probe-results.json';

function fakeLeague(): League {
  return {
    id: 'probe', name: 'probe', currentSeason: 2027,
    season: { id: '2027-28', year: 2027, currentDate: '2027-10-01', phase: 'offseason', standings: {}, championTeamId: null, awards: [] },
    teams: [], players: [], prospects: [], picks: [], staff: [], games: [],
    transactions: [], history: [], userTeamId: '', seed: 1,
    createdAt: '', updatedAt: '', version: 1,
  } as unknown as League;
}

interface Row {
  cls: number; draftYear: number; pick: number | null; name: string;
  overallAtDraft: number; ceiling: number;
  overall5y: number; peak: number; peakAge: number;
  bust: boolean; steal: boolean;
}

const rows: Row[] = [];
for (let c = 0; c < classes; c++) {
  const rng = createRng(7000 + c);
  const cls = generateDraftClass(2028 + (c % 5), rng);
  const league = fakeLeague();
  for (const prospect of cls.prospects) {
    const isUndrafted = prospect.projectedPick === null;
    // 落選者鏡像 draft.ts 步驟 11：pick 0、draftPick null、gem 擲骰
    // （見 BALANCE.draft.undraftedGemChance）。
    const player: Player = prospectToPlayer(prospect, { teamId: 'T01', pick: prospect.projectedPick ?? 0 });
    if (isUndrafted) {
      player.draftPick = null;
      player.isUndraftedRookie = true;
      const gemRng = createRng(11000 + c * 1000 + (cls.prospects.indexOf(prospect) + 1));
      if (gemRng.chance(BALANCE.draft.undraftedGemChance)) {
        player.truePotentialCeiling = Math.min(
          player.truePotentialCeiling + BALANCE.draft.undraftedGemCeilingBonus,
          BALANCE.draft.ceilingMax,
        );
      }
    }
    player.targetMinutes = 30;
    player.trainingFocus = 'balanced';
    player.trainingIntensity = 'normal';
    const overallAtDraft = trueOverallOf(prospect);
    const ceiling = player.truePotentialCeiling;
    const growRng = createRng(9000 + c * 1000 + (prospect.projectedPick ?? 61));
    let peak = player.overall;
    let peakAge = player.age;
    let overall5y = player.overall;
    for (let y = 0; y < 12; y++) {
      applyPlayerGrowth(player, league, growRng);
      player.age += 1;
      if (player.overall > peak) { peak = player.overall; peakAge = player.age; }
      if (y === 4) overall5y = player.overall;
    }
    const pick = prospect.projectedPick;
    const bust = (pick ?? 99) <= 5 && overall5y < 75;
    const steal = (((pick ?? 99) >= 15 && overall5y >= 78) || (pick === null && overall5y >= 75));
    rows.push({ cls: c, draftYear: cls.prospects[0]?.draftYear ?? 2028, pick, name: prospect.name, overallAtDraft, ceiling, overall5y, peak, peakAge, bust, steal });
  }
}

function bandStats(list: Row[]) {
  const n = list.length;
  if (n === 0) return { n: 0, meanPeak: 0, peak85: 0, peak90: 0, mean5y: 0, y5_85: 0, y5_90: 0, bust: 0, steal: 0 };
  return {
    n,
    meanPeak: Math.round(list.reduce((a, r) => a + r.peak, 0) / n * 10) / 10,
    peak85: list.filter((r) => r.peak >= 85).length,
    peak90: list.filter((r) => r.peak >= 90).length,
    mean5y: Math.round(list.reduce((a, r) => a + r.overall5y, 0) / n * 10) / 10,
    y5_85: list.filter((r) => r.overall5y >= 85).length,
    y5_90: list.filter((r) => r.overall5y >= 90).length,
    bust: list.filter((r) => r.bust).length,
    steal: list.filter((r) => r.steal).length,
  };
}

const top5 = rows.filter((r) => (r.pick ?? 99) <= 5);
const mid = rows.filter((r) => (r.pick ?? 99) >= 6 && (r.pick ?? 99) <= 14);
const late = rows.filter((r) => (r.pick ?? 99) >= 15 && (r.pick ?? 99) <= 30);
const second = rows.filter((r) => (r.pick ?? 99) >= 31 && (r.pick ?? 99) <= 60);
const undrafted = rows.filter((r) => r.pick === null);
// 每屆平均（峰值／5 年後）
const perClassPeak85: number[] = [];
const perClassPeak90: number[] = [];
const perClass5y85: number[] = [];
const perClass5y90: number[] = [];
for (let c = 0; c < classes; c++) {
  const clsRows = rows.filter((r) => r.cls === c);
  perClassPeak85.push(clsRows.filter((r) => r.peak >= 85).length);
  perClassPeak90.push(clsRows.filter((r) => r.peak >= 90).length);
  perClass5y85.push(clsRows.filter((r) => r.overall5y >= 85).length);
  perClass5y90.push(clsRows.filter((r) => r.overall5y >= 90).length);
}
const avg = (xs: number[]) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 100) / 100 : 0;

const result = {
  generatedAt: new Date().toISOString(),
  classes,
  perClass: {
    peak85: avg(perClassPeak85),
    peak90: avg(perClassPeak90),
    y5_85: avg(perClass5y85),
    y5_90: avg(perClass5y90),
  },
  bands: {
    top5: bandStats(top5),
    pick6_14: bandStats(mid),
    pick15_30: bandStats(late),
    pick31_60: bandStats(second),
    undrafted: bandStats(undrafted),
  },
  bustTop5Rate: top5.length ? Math.round(top5.filter((r) => r.bust).length / top5.length * 1000) / 10 : 0,
  steal15PlusRate: (() => { const s = rows.filter((r) => (r.pick ?? 99) >= 15); return s.length ? Math.round(s.filter((r) => r.steal).length / s.length * 1000) / 10 : 0; })(),
  undraftedStealRate: undrafted.length ? Math.round(undrafted.filter((r) => r.steal).length / undrafted.length * 1000) / 10 : 0,
  rows,
};
writeFileSync(outPath, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ perClass: result.perClass, bustTop5Rate: result.bustTop5Rate, steal15PlusRate: result.steal15PlusRate, undraftedStealRate: result.undraftedStealRate, bands: result.bands }, null, 2));
