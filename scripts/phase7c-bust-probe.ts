/**
 * 階段 7 第二輪修正（7c）bust 探針：生涯成長模擬（不跑完整賽季）。
 * 跑法：cd ~/workspace/basketball-sim && node scripts/phase7c-bust-probe.ts [classes] [out]
 * 預設 40 屆（每屆取前 5／15–30／落選各一組），每位新秀以 prospectToPlayer
 * 轉 Player 後連續 5 年 applyPlayerGrowth（targetMinutes=30、每年 age+1），
 * 量測 5 年後 bust／steal 率。只調 bust 機制（bustChance／bustCeilingCut）
 * 的校準用，不跑 6 分鐘連跑。
 * 定義與連跑一致：bust＝前 5 順位、5 年後 OVR < 75；steal＝15 順位以後
 * 5 年後 OVR ≥ 78，或落選 5 年後 OVR ≥ 75。
 */
import { writeFileSync } from 'node:fs';
import { createRng } from '../src/lib/rng.ts';
import { generateDraftClass, prospectToPlayer, trueOverallOf } from '../src/lib/draftProspects.ts';
import { applyPlayerGrowth } from '../src/lib/growth.ts';
import type { League, Player } from '../src/types.ts';

const classes = Number(process.argv[2] ?? 40);
const outPath = process.argv[3] ?? 'scripts/phase7c-bust-probe-results.json';
const overrideChance = process.argv[4] ? Number(process.argv[4]) : undefined;
const overrideCut = process.argv[5] ? Number(process.argv[5]) : undefined;
const overrideCap = process.argv[6] ? Number(process.argv[6]) : undefined;
import { BALANCE } from '../src/config.ts';
if (overrideChance !== undefined) (BALANCE as unknown as { growth: { bustChance: number } }).growth.bustChance = overrideChance;
if (overrideCut !== undefined) (BALANCE as unknown as { growth: { bustCeilingCut: number } }).growth.bustCeilingCut = overrideCut;
if (overrideCap !== undefined) (BALANCE as unknown as { growth: { bustCeilingCapAboveOverall: number } }).growth.bustCeilingCapAboveOverall = overrideCap;

function fakeLeague(): League {
  return {
    id: 'probe', name: 'probe', currentSeason: 2027,
    season: { id: '2027-28', year: 2027, currentDate: '2027-10-01', phase: 'offseason', standings: {}, championTeamId: null, awards: [] },
    teams: [], players: [], prospects: [], picks: [], staff: [], games: [],
    transactions: [], history: [], userTeamId: '', seed: 1,
    createdAt: '', updatedAt: '', version: 1,
  } as unknown as League;
}

interface Row { pick: number | null; name: string; overallAtDraft: number; potential: number; ceiling: number; overall5y: number; bust: boolean; steal: boolean }

const rows: Row[] = [];
for (let c = 0; c < classes; c++) {
  const rng = createRng(7000 + c);
  const cls = generateDraftClass(2028 + (c % 5), rng);
  const league = fakeLeague();
  const take = [
    ...cls.prospects.filter((p) => (p.projectedPick ?? 99) <= 5),
    ...cls.prospects.filter((p) => (p.projectedPick ?? 99) >= 15 && (p.projectedPick ?? 99) <= 30),
    ...cls.prospects.filter((p) => p.projectedPick === null),
  ];
  for (const prospect of take) {
    const player: Player = prospectToPlayer(prospect, { teamId: 'T01', pick: prospect.projectedPick ?? 61 });
    player.targetMinutes = 30;
    player.trainingFocus = 'balanced';
    player.trainingIntensity = 'normal';
    const overallAtDraft = trueOverallOf(prospect);
    const potential = prospect.scoutedPotential;
    const ceiling = prospect.truePotentialCeiling;
    const growRng = createRng(9000 + c * 1000 + (prospect.projectedPick ?? 61));
    for (let y = 0; y < 5; y++) {
      applyPlayerGrowth(player, league, growRng);
      player.age += 1;
      // 成長結算只看 targetMinutes（已是 30）；health 保持 healthy。
    }
    const pick = prospect.projectedPick;
    const bust = (pick ?? 99) <= 5 && player.overall < 75;
    const steal = (((pick ?? 99) >= 15 && player.overall >= 78) || (pick === null && player.overall >= 75));
    rows.push({ pick, name: prospect.name, overallAtDraft, potential, ceiling, overall5y: player.overall, bust, steal });
  }
}

const top5 = rows.filter((r) => (r.pick ?? 99) <= 5);
const late = rows.filter((r) => (r.pick ?? 99) >= 15);
const undrafted = rows.filter((r) => r.pick === null);
const result = {
  generatedAt: new Date().toISOString(),
  classes,
  bustChance: overrideChance ?? 0.08,
  bustCeilingCut: overrideCut ?? 6,
  top5: { n: top5.length, bust: top5.filter((r) => r.bust).length, bustRate: top5.length ? top5.filter((r) => r.bust).length / top5.length : 0, mean5y: top5.reduce((a, r) => a + r.overall5y, 0) / Math.max(1, top5.length) },
  late: { n: late.length, steal: late.filter((r) => r.steal).length, stealRate: late.length ? late.filter((r) => r.steal).length / late.length : 0 },
  undrafted: { n: undrafted.length, steal: undrafted.filter((r) => r.steal).length, stealRate: undrafted.length ? undrafted.filter((r) => r.steal).length / undrafted.length : 0 },
  rows,
};
writeFileSync(outPath, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ top5: result.top5, late: result.late, undrafted: result.undrafted }, null, 2));
