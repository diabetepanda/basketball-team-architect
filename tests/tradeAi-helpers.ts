/**
 * 階段 5 交易 AI 測試共用 helper（非測試檔本身，node --test 只跑 *.test.ts）。
 * 雙隊聯盟：每隊 15 人，薪資貼近期望薪資帶（見 valuation.expectedSalary），
 * 每隊總薪資約 $175–186M（超帽、未超稅），位置按 PG／SG／SF／PF／C 循環，
 * 日期預設 2027-06-15（休賽期，交易截止日規則不擋；名單無下限）。
 * 另有互補需求聯盟（AI-AI 與主動提案用）：A 隊缺中鋒、PG 過剩；B 隊缺控衛、中鋒過剩。
 */
import { ensureDraftPicks } from '../src/lib/trade.ts';
import type { League, Player, Position, Team } from '../src/types.ts';
import { mkContract, mkLeague, mkPlayer, mkTeam } from './phase4-helpers.ts';

export const TRADE_AI_DATE = '2027-06-15';
const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

export interface SalarySpec { overall: number; salary: number; age?: number }

export const T1_SPECS: SalarySpec[] = [
  { overall: 93, salary: 50_000_000 }, { overall: 88, salary: 41_000_000 },
  { overall: 81, salary: 20_000_000 }, { overall: 80, salary: 13_000_000 }, { overall: 78, salary: 13_000_000 },
  { overall: 76, salary: 8_000_000 }, { overall: 75, salary: 8_000_000 }, { overall: 74, salary: 5_000_000 },
  { overall: 72, salary: 5_000_000 }, { overall: 71, salary: 4_000_000 }, { overall: 70, salary: 4_000_000 },
  { overall: 70, salary: 4_000_000 }, { overall: 69, salary: 3_000_000 }, { overall: 68, salary: 3_000_000 }, { overall: 67, salary: 2_000_000 },
];

export const T2_SPECS: SalarySpec[] = [
  { overall: 90, salary: 49_000_000 }, { overall: 86, salary: 31_000_000 },
  { overall: 81, salary: 20_000_000 }, { overall: 80, salary: 13_000_000 }, { overall: 78, salary: 13_000_000 },
  { overall: 76, salary: 8_000_000 }, { overall: 75, salary: 8_000_000 }, { overall: 74, salary: 5_000_000 },
  { overall: 72, salary: 5_000_000 }, { overall: 71, salary: 4_000_000 }, { overall: 70, salary: 4_000_000 },
  { overall: 70, salary: 4_000_000 }, { overall: 69, salary: 3_000_000 }, { overall: 68, salary: 3_000_000 }, { overall: 67, salary: 2_000_000 },
];

export interface TwoTeamLeague {
  league: League;
  t1: Team;
  t2: Team;
  t1ps: Player[];
  t2ps: Player[];
}

/** 雙隊聯盟（預設休賽期；opts.phase／date 可改，例如例行賽測名單上限）。 */
export function buildTwoTeamLeague(opts: { phase?: League['season']['phase']; date?: string } = {}): TwoTeamLeague {
  const players: Player[] = [];
  const mkRoster = (teamId: string, specs: SalarySpec[]): Player[] => {
    const list: Player[] = [];
    specs.forEach((s, i) => {
      const p = mkPlayer(`${teamId}-p${i}`, teamId, {
        overall: s.overall, age: s.age ?? 27, yearsInTeam: 2, position: POSITIONS[i % 5],
      });
      players.push(p);
      list.push(p);
    });
    return list;
  };
  const t1ps = mkRoster('T1', T1_SPECS);
  const t2ps = mkRoster('T2', T2_SPECS);
  const t1 = mkTeam('T1', t1ps);
  const t2 = mkTeam('T2', t2ps);
  const league = mkLeague([t1, t2], players, {
    currentDate: opts.date ?? TRADE_AI_DATE,
    phase: opts.phase ?? 'offseason',
    userTeamId: 'T1',
  });
  const contract = (ps: Player[], specs: SalarySpec[], tid: string) => {
    ps.forEach((p, i) => mkContract(league, p, tid, [specs[i]!.salary, specs[i]!.salary], { yearsRemaining: 2, guaranteed: [true, true] }));
  };
  contract(t1ps, T1_SPECS, 'T1');
  contract(t2ps, T2_SPECS, 'T2');
  ensureDraftPicks(league);
  return { league, t1, t2, t1ps, t2ps };
}

/** 找某隊某年某輪的選秀權 id（最早持有者為該隊者）。 */
export function pickId(league: League, teamId: string, season: number, round: 1 | 2): string {
  const p = league.picks.find(
    (x) => x.currentTeamId === teamId && x.season === season && x.round === round && x.status === 'held',
  );
  if (!p) throw new Error(`找不到 ${teamId} ${season} 年第 ${round} 輪選秀權`);
  return p.id;
}

/** 把某球員改成薪資垃圾：高薪低能多年約（預設 70 分、$25M×3 年）。 */
export function makeDumpPlayer(league: League, player: Player, salary = 25_000_000, years = 3): void {
  const c = league.contracts!.find((x) => x.playerId === player.id);
  if (!c) throw new Error(`找不到 ${player.id} 的合約`);
  c.salaryByYear = Array.from({ length: years }, () => salary);
  c.annualSalaries = [...c.salaryByYear];
  c.yearsRemaining = years;
}

// ------------------------------------------------------------------ 互補需求聯盟

export interface ComplementaryLeague { league: League; tA: Team; tB: Team; aps: Player[]; bps: Player[] }

/**
 * 互補需求聯盟（AI-AI 與主動提案用）：
 * A 隊（爭冠）：PG 過剩（90、85 掛牌、84）、C 只有 65 分，替補無中鋒；
 * B 隊：C 過剩（90、85 掛牌）、PG 只有 65 分。
 * A-p2（85 PG）↔ B-p2（85 C）互換時，雙方盈餘皆超過 12% 門檻。
 */
export function buildComplementaryLeague(): ComplementaryLeague {
  const players: Player[] = [];
  const mkRoster = (
    teamId: string,
    specs: Array<{ overall: number; salary: number; position: Position; block?: boolean }>,
  ): Player[] => {
    const list: Player[] = [];
    specs.forEach((s, i) => {
      const p = mkPlayer(`${teamId}-p${i}`, teamId, { overall: s.overall, age: 27, yearsInTeam: 2, position: s.position });
      if (s.block) p.onTradeBlock = true;
      players.push(p);
      list.push(p);
    });
    return list;
  };
  const fillers = (n: number, noC = false): Array<{ overall: number; salary: number; position: Position }> => {
    const pool: Position[] = noC ? ['PG', 'SG', 'SF', 'PF'] : ['PG', 'SG', 'SF', 'PF', 'C'];
    return Array.from({ length: n }, (_, i) => ({
      overall: 68 + (i % 3), salary: 3_000_000, position: pool[i % pool.length] as Position,
    }));
  };
  const aSpecs: Array<{ overall: number; salary: number; position: Position; block?: boolean }> = [
    { overall: 90, salary: 49_000_000, position: 'PG' },
    { overall: 88, salary: 41_000_000, position: 'SG' },
    { overall: 85, salary: 31_000_000, position: 'PG', block: true },
    { overall: 84, salary: 31_000_000, position: 'PG' },
    { overall: 76, salary: 8_000_000, position: 'SF' },
    { overall: 75, salary: 8_000_000, position: 'PF' },
    { overall: 65, salary: 2_000_000, position: 'C' },
    ...fillers(8, true),
  ];
  const bSpecs: Array<{ overall: number; salary: number; position: Position; block?: boolean }> = [
    { overall: 90, salary: 49_000_000, position: 'C' },
    { overall: 88, salary: 41_000_000, position: 'SF' },
    { overall: 85, salary: 31_000_000, position: 'C', block: true },
    { overall: 76, salary: 8_000_000, position: 'SG' },
    { overall: 75, salary: 8_000_000, position: 'PF' },
    { overall: 65, salary: 2_000_000, position: 'PG' },
    ...fillers(9),
  ];
  const aps = mkRoster('A', aSpecs);
  const bps = mkRoster('B', bSpecs);
  const tA = mkTeam('A', aps);
  tA.phase = 'contender';
  const tB = mkTeam('B', bps);
  const league = mkLeague([tA, tB], players, {
    currentDate: TRADE_AI_DATE, phase: 'offseason', userTeamId: 'ZZZ',
  });
  const contract = (ps: Player[], specs: Array<{ salary: number }>, tid: string) => {
    ps.forEach((p, i) => mkContract(league, p, tid, [specs[i]!.salary, specs[i]!.salary], { yearsRemaining: 2, guaranteed: [true, true] }));
  };
  contract(aps, aSpecs, 'A');
  contract(bps, bSpecs, 'B');
  ensureDraftPicks(league);
  return { league, tA, tB, aps, bps };
}
