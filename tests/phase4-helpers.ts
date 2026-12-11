/**
 * 階段 4 測試共用 helper（非測試檔本身，node --test 只跑 *.test.ts）。
 * 建最小聯盟：2–4 隊、每隊若干球員，合約以 buildContract 建立、
 * 快照以 syncPlayerContractSnapshot 同步（teamPayroll 由快照讀薪資）。
 */
import type { Contract, League, Player, Position, Ratings, Team } from '../src/types.ts';
import { buildContract, syncPlayerContractSnapshot } from '../src/lib/personnelUtil.ts';

export const RATING_KEYS = [
  'closeShot', 'midRange', 'threePoint', 'freeThrow', 'layup', 'standingDunk', 'drivingDunk',
  'postControl', 'hands', 'ballHandle', 'speedWithBall', 'passingAccuracy', 'passingVision',
  'passingIQ', 'interiorDefense', 'perimeterDefense', 'steal', 'block', 'helpDefenseIQ',
  'lateralQuickness', 'offensiveRebound', 'defensiveRebound', 'speed', 'acceleration',
  'strength', 'vertical', 'stamina', 'hustle', 'durability', 'offensiveConsistency',
  'defensiveConsistency', 'intangibles',
] as const;

export function baseRatings(level: number): Ratings {
  return Object.fromEntries(RATING_KEYS.map((k) => [k, level])) as Ratings;
}

export interface MkPlayerOpts {
  overall?: number;
  age?: number;
  yearsInTeam?: number;
  draftYear?: number | null;
  position?: Position;
  targetMinutes?: number;
  satisfaction?: number;
  pool?: 'freeAgent' | 'gLeague';
}

export function mkPlayer(id: string, teamId: string | null, opts: MkPlayerOpts = {}): Player {
  const overall = opts.overall ?? 75;
  return {
    id, teamId, name: id, nameZh: null,
    position: opts.position ?? 'SG', secondaryPositions: [],
    jersey: 1, age: opts.age ?? 27, heightCm: 198, weightKg: 95, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: opts.draftYear ?? null, draftPick: null,
    yearsInTeam: opts.yearsInTeam ?? 0,
    ratings: baseRatings(overall), overall, potential: overall, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: opts.satisfaction ?? 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: opts.targetMinutes ?? 25,
    isUntouchable: false,
    dataSource: 'estimated', dataNotes: null,
    pool: opts.pool,
    createdAt: '2026-01-01', updatedAt: '2026-01-01',
  } as unknown as Player;
}

export interface MkTeamOpts {
  wins?: number;
  losses?: number;
}

export function mkTeam(id: string, players: Player[], opts: MkTeamOpts = {}): Team {
  return {
    id, name: id, nameZh: id, abbreviation: id,
    conference: 'East', division: 'Atlantic', city: id,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds: players.filter((p) => p.teamId === id).map((p) => p.id),
    gLeagueIds: [],
    tactics: {
      pace: 50, threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true },
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: opts.wins ?? 41, losses: opts.losses ?? 41,
  };
}

export interface MkContractOpts {
  yearsRemaining?: number;
  guaranteed?: boolean[];
  playerOption?: boolean;
  teamOption?: boolean;
  optionYear?: string | null;
  /** 階段 5 遺留修復：選項已執行時傳 true（預設 false＝未執行）。 */
  optionExercised?: boolean;
  type?: Contract['type'];
  exception?: string | null;
}

/** 建立合約並寫入 league.contracts，同時同步球員快照（teamPayroll 讀得到薪資）。 */
export function mkContract(
  league: League,
  player: Player,
  teamId: string,
  annualSalaries: number[],
  opts: MkContractOpts = {},
): Contract {
  const c = buildContract({
    id: `contract-${player.id}`,
    playerId: player.id,
    teamId,
    type: opts.type ?? 'standard',
    annualSalaries,
    guaranteed: opts.guaranteed,
    playerOption: opts.playerOption ?? false,
    teamOption: opts.teamOption ?? false,
    optionYear: opts.optionYear ?? null,
    optionExercised: opts.optionExercised ?? false,
    exception: (opts.exception ?? null) as never,
  });
  (c as unknown as Record<string, unknown>).yearsRemaining = opts.yearsRemaining ?? annualSalaries.length;
  if (!league.contracts) league.contracts = [];
  league.contracts.push(c);
  syncPlayerContractSnapshot(player, c);
  return c;
}

export interface MkLeagueOpts {
  userTeamId?: string;
  seasonYear?: number;
  currentDate?: string;
  phase?: League['season']['phase'];
}

/** 最小聯盟骨架（不含賽程；階段 4 測試不需要比賽）。 */
export function mkLeague(teams: Team[], players: Player[], opts: MkLeagueOpts = {}): League {
  const seasonYear = opts.seasonYear ?? 2026;
  return {
    id: 'test-league',
    name: 'Test League',
    currentSeason: seasonYear,
    season: {
      id: `${seasonYear}-${String(seasonYear + 1).slice(2)}`,
      year: seasonYear,
      currentDate: opts.currentDate ?? '2027-06-15',
      phase: opts.phase ?? 'offseason',
      standings: {},
      championTeamId: null,
      awards: [],
    },
    teams,
    players,
    prospects: [],
    picks: [],
    staff: [],
    staffMarket: [],
    playerMorale: {},
    teamChemistry: {},
    tradeDemands: [],
    games: [],
    transactions: [],
    history: [],
    seasonHistory: [],
    contracts: [],
    expiredContracts: [],
    archivedGames: [],
    userTeamId: opts.userTeamId ?? 'T1',
    seed: 1,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    version: 1,
  };
}

/** 補滿一隊到 n 人的底薪球員（年薪 1.27M，1 年約），回傳新增的球員。 */
export function fillRoster(
  league: League,
  team: Team,
  targetCount: number,
  overall = 70,
): Player[] {
  const added: Player[] = [];
  let i = 0;
  while (team.rosterIds.length < targetCount) {
    i += 1;
    const p = mkPlayer(`${team.id}-filler-${i}`, team.id, { overall, age: 25, yearsInTeam: 1 });
    league.players.push(p);
    team.rosterIds.push(p.id);
    mkContract(league, p, team.id, [1_270_000], { yearsRemaining: 2 });
    added.push(p);
  }
  return added;
}
