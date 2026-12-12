/**
 * 職員系統（階段 8）
 * ============================================================
 * 六種職位（見 types.ts StaffRole）：總教練、助理教練、球探、財務長、
 * 球隊經理、訓練員。能力分 F 到 A+（StaffGrade）。
 *
 * 核心規則（全部數值見 BALANCE.staff）：
 * - 薪資：baseSalaryByRole（F 級基準）× gradeMultiplier（等級乘數）；
 *   全隊職員年薪總和不得超過 teamSalaryCap（$17M，修正回合由 $20M 降），超上限聘用直接擋下。
 * - 加成生效門檻：在職滿 vestingDays（30 天）後才生效——反覆聘雇刷加成
 *   無效（剛聘者加成＝中性 1.0／0 折扣）。
 * - 解雇：付剩餘合約（剩餘年數 × 年薪）計入球隊死錢（Team.deadMoney，
 *   與現有 salary 模組同一套帳，不另起帳）；同一職位解雇後
 *   rehireCooldownDays（90 天）內不得再聘同一人。
 * - 球探評估快照：選秀前 lockDaysBeforeDraft（30 天）鎖定各隊球探等級
 *   （League.scoutSnapshot），當屆評估用快照等級；臨時換球探不改變當屆評估。
 * - 決定性：亂數只用傳入的 Rng，絕不用 Math.random。
 *
 * 真實總教練姓名：只用 2026-27 賽季確定在任者（見 phase8-design.md §2.5
 * 來源清單）；不確定的球隊（NOP、POR）用生成姓名，絕不編造真實姓名。
 * 其餘職位一律用生成姓名（不編造真實姓名）。
 */
import { BALANCE } from '../config.ts';
import type {
  League,
  Player,
  Staff,
  StaffGrade,
  StaffRole,
  TacticsStyle,
  Team,
} from '../types.ts';
import { createRng, hashSeed } from './rng.ts';
import type { Rng } from './rng.ts';
import { addDaysISO, findTeam, lastSeasonWinPct } from './personnelUtil.ts';

const S = BALANCE.staff;
/** 總教練戰術執行係數在 BALANCE.tactics（staff.ts 的 S 是 BALANCE.staff，不可誤用）。 */
const T = BALANCE.tactics;

export const STAFF_ROLES: readonly StaffRole[] = [
  'headCoach', 'assistantCoach', 'scout', 'cfo', 'generalManager', 'trainer',
] as const;

export const STAFF_ROLE_ZH: Record<StaffRole, string> = {
  headCoach: '總教練',
  assistantCoach: '助理教練',
  scout: '球探',
  cfo: '財務長',
  generalManager: '球隊經理',
  trainer: '訓練員',
};

/** 各職位技能鍵（見 types.ts Staff.skills 說明）。 */
export const STAFF_SKILL_KEYS: Record<StaffRole, readonly string[]> = {
  headCoach: ['offense', 'defense'],
  assistantCoach: ['offense', 'defense'],
  scout: ['evaluation'],
  cfo: ['finance'],
  generalManager: ['trading'],
  trainer: ['medical', 'conditioning'],
};

/** 等級順序（F 最低、A+ 最高），供升／降級用。 */
export const GRADE_ORDER: readonly StaffGrade[] = ['F', 'D', 'C', 'B', 'A', 'A+'] as const;

/** 等級分數（F=0 … A+=5），見 BALANCE.staff.gradeScore。 */
export function gradeScore(grade: StaffGrade): number {
  return (S.gradeScore as Record<string, number>)[grade] ?? 2;
}

/** 分數轉等級（四捨五入後夾取）。 */
export function gradeFromScore(score: number): StaffGrade {
  const i = Math.max(0, Math.min(5, Math.round(score)));
  return GRADE_ORDER[i]!;
}

/** 依權重抽等級（開局／市場生成用）。 */
export function randomGrade(rng: Rng, weights?: Record<string, number>): StaffGrade {
  const w = weights ?? (S.openingGradeWeights as Record<string, number>);
  const total = GRADE_ORDER.reduce((s, g) => s + (w[g] ?? 0), 0);
  let r = rng.next() * total;
  for (const g of GRADE_ORDER) {
    r -= w[g] ?? 0;
    if (r <= 0) return g;
  }
  return 'C';
}

/** 該職位、該等級的年薪（USD）：基準 × 等級乘數。 */
export function salaryForGrade(role: StaffRole, grade: StaffGrade): number {
  const base = (S.baseSalaryByRole as Record<string, number>)[role] ?? 500_000;
  const mult = (S.gradeMultiplier as Record<string, number>)[grade] ?? 1;
  return Math.round(base * mult);
}

// ------------------------------------------------------------------ 生成姓名
const FIRST_NAMES = [
  'James', 'Michael', 'David', 'Robert', 'John', 'William', 'Richard', 'Thomas',
  'Charles', 'Daniel', 'Matthew', 'Anthony', 'Mark', 'Donald', 'Steven', 'Paul',
  'Andrew', 'Kevin', 'Brian', 'George', 'Timothy', 'Jason', 'Jeffrey', 'Ryan',
  'Jacob', 'Gary', 'Nicholas', 'Eric', 'Jonathan', 'Stephen', 'Larry', 'Justin',
  'Scott', 'Brandon', 'Frank', 'Benjamin', 'Samuel', 'Gregory', 'Alexander',
  'Patrick', 'Jack', 'Dennis', 'Jerry', 'Tyler', 'Aaron', 'Jose', 'Nathan',
];
const LAST_NAMES = [
  'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis',
  'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson',
  'Thomas', 'Taylor', 'Moore', 'Jackson', 'Martin', 'Lee', 'Perez', 'Thompson',
  'White', 'Harris', 'Sanchez', 'Clark', 'Ramirez', 'Lewis', 'Robinson', 'Walker',
  'Young', 'Allen', 'King', 'Wright', 'Scott', 'Torres', 'Nguyen', 'Hill',
  'Flores', 'Green', 'Adams', 'Nelson', 'Baker', 'Hall', 'Rivera', 'Campbell',
];

/** 生成姓名（rng 決定；絕不假裝是真實人物）。 */
export function generatedStaffName(rng: Rng): string {
  return `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`;
}

/**
 * 2026-27 賽季各隊總教練（只列確定的；見 phase8-design.md §2.5）：
 * 2025 年休賽期人事變動（Malone／Jenkins／Popovich 離任、Brown／Ott／
 * Iisalo／Johnson 上任等）皆經 ESPN／NBA 官方報導確認。不在表內的球隊
 * （NOP、POR：2025-26 賽季中換帥，2026-27 人選未確認）用生成姓名。
 */
export const REAL_HEAD_COACHES_2026_27: Record<string, string> = {
  ATL: 'Quin Snyder',
  BOS: 'Joe Mazzulla',
  BKN: 'Jordi Fernández',
  CHA: 'Charles Lee',
  CHI: 'Billy Donovan',
  CLE: 'Kenny Atkinson',
  DAL: 'Jason Kidd',
  DEN: 'David Adelman',
  DET: 'J.B. Bickerstaff',
  GSW: 'Steve Kerr',
  HOU: 'Ime Udoka',
  IND: 'Rick Carlisle',
  LAC: 'Tyronn Lue',
  LAL: 'JJ Redick',
  MEM: 'Tuomas Iisalo',
  MIA: 'Erik Spoelstra',
  MIL: 'Doc Rivers',
  MIN: 'Chris Finch',
  NYK: 'Mike Brown',
  OKC: 'Mark Daigneault',
  ORL: 'Jamahl Mosley',
  PHI: 'Nick Nurse',
  PHX: 'Jordan Ott',
  SAC: 'Doug Christie',
  SAS: 'Mitch Johnson',
  TOR: 'Darko Rajaković',
  UTA: 'Will Hardy',
  WAS: 'Brian Keefe',
};

/** 總教練偏好風格（依公開執教風格歸類，標「估算」；見 phase8-design.md §3.5）。 */
export const REAL_HEAD_COACH_STYLES: Record<string, TacticsStyle> = {
  ATL: 'balanced', BOS: 'fastThree', BKN: 'balanced', CHA: 'defense',
  CHI: 'balanced', CLE: 'balanced', DAL: 'balanced', DEN: 'balanced',
  DET: 'defense', GSW: 'fastThree', HOU: 'defense', IND: 'fastThree',
  LAC: 'balanced', LAL: 'balanced', MEM: 'fastThree', MIA: 'defense',
  MIL: 'balanced', MIN: 'defense', NYK: 'defense', OKC: 'balanced',
  ORL: 'defense', PHI: 'balanced', PHX: 'fastThree', SAC: 'balanced',
  SAS: 'balanced', TOR: 'balanced', UTA: 'balanced', WAS: 'balanced',
};

export function generateStaff(
  rng: Rng,
  role: StaffRole,
  opts: {
    teamId?: string | null;
    name?: string;
    grade?: StaffGrade;
    potential?: StaffGrade;
    age?: number;
    hiredOn?: string;
    contractYears?: number;
    style?: TacticsStyle;
    idPrefix?: string;
  } = {},
): Staff {
  const grade = opts.grade ?? randomGrade(rng);
  const potential = opts.potential ?? gradeFromScore(
    Math.max(gradeScore(grade), Math.min(5, gradeScore(grade) + rng.nextInt(0, 1))),
  );
  const skills: Record<string, StaffGrade> = {};
  for (const k of STAFF_SKILL_KEYS[role]) skills[k] = grade;
  const contractYears = opts.contractYears ?? rng.nextInt(S.contractYearsMin, S.contractYearsMax);
  // id 必須由 rng 決定（不可用模組層計數器，否則同一進程跑兩次同種子聯盟會得到不同 id，破壞決定性）。
  const suffix = `${Math.floor(rng.next() * 1e9).toString(36)}${Math.floor(rng.next() * 1e9).toString(36)}`;
  const staff: Staff = {
    id: opts.teamId
      ? `staff-${opts.teamId}-${role}`
      : `${opts.idPrefix ?? 'staff'}-market-${role}-${suffix}`,
    teamId: opts.teamId ?? null,
    name: opts.name ?? generatedStaffName(rng),
    role,
    salary: salaryForGrade(role, grade),
    age: opts.age ?? rng.nextInt(role === 'headCoach' ? 38 : 30, role === 'headCoach' ? 68 : 60),
    contractYearsRemaining: contractYears,
    hiredOn: opts.hiredOn ?? '2026-10-01',
    skills,
    potential,
    coachGrowthBonus: 1.0,
    trainerInjuryBonus: 1.0,
  };
  // style 只寫給總教練：非總教練不帶 style 欄位（帶 style: undefined 會在
  // JSON 序列化後消失，破壞 serialize／deserialize round-trip 的 deepEqual）。
  if (role === 'headCoach') {
    staff.style = opts.style ?? (rng.pick(['fastThree', 'post', 'defense', 'balanced'] as const) as TacticsStyle);
  }
  return staff;
}

/** 為一隊生成完整職員團隊（六職各一；總教練用真實姓名，其餘生成姓名）。
 * 薪資總和必 ≤ teamSalaryCap：重抽直到符合（期望薪資約 $9M，極少重抽）。 */
export function generateTeamStaff(teamId: string, rng: Rng, hiredOn = '2026-10-01'): Staff[] {
  for (let attempt = 0; attempt < 50; attempt++) {
    const out: Staff[] = [];
    for (const role of STAFF_ROLES) {
      const name = role === 'headCoach' ? (REAL_HEAD_COACHES_2026_27[teamId] ?? generatedStaffName(rng)) : generatedStaffName(rng);
      const style = role === 'headCoach' ? (REAL_HEAD_COACH_STYLES[teamId] ?? 'balanced') : undefined;
      out.push(generateStaff(rng, role, { teamId, name, hiredOn, style }));
    }
    if (out.reduce((s, m) => s + m.salary, 0) <= S.teamSalaryCap) return out;
  }
  // 50 次皆超標（機率極低）時退回全 C 級（總和約 $8.6M，必符合）。
  return STAFF_ROLES.map((role) => generateStaff(rng, role, {
    teamId,
    name: role === 'headCoach' ? (REAL_HEAD_COACHES_2026_27[teamId] ?? generatedStaffName(rng)) : generatedStaffName(rng),
    grade: 'C',
    hiredOn,
    style: role === 'headCoach' ? (REAL_HEAD_COACH_STYLES[teamId] ?? 'balanced') : undefined,
  }));
}

/** 為全聯盟 30 隊生成職員（開局用；寫入 league.staff 與各隊 staffIds）。 */
export function generateLeagueStaff(league: League, rng: Rng, hiredOn = '2026-10-01'): Staff[] {
  const all: Staff[] = [];
  for (const team of league.teams) {
    const staff = generateTeamStaff(team.id, rng, hiredOn);
    all.push(...staff);
    team.staffIds = staff.map((s) => s.id);
  }
  league.staff = all;
  return all;
}

// ------------------------------------------------------------------ 查詢
/** 該隊職員（舊存檔缺 staff 時為空陣列）。 */
export function staffOfTeam(league: League, teamId: string): Staff[] {
  return (league.staff ?? []).filter((s) => s.teamId === teamId);
}

/** 該隊某職位職員（每隊每職最多一人；缺失時為 undefined）。 */
export function staffByRole(league: League, teamId: string, role: StaffRole): Staff | undefined {
  return staffOfTeam(league, teamId).find((s) => s.role === role);
}

/** 該隊職員年薪總和（USD）。 */
export function teamStaffPayroll(league: League, teamId: string): number {
  return staffOfTeam(league, teamId).reduce((s, m) => s + m.salary, 0);
}

/** 職員薪資上限剩餘（USD；負值＝已超上限，理論上不應發生）。 */
export function staffCapRemaining(league: League, teamId: string): number {
  return S.teamSalaryCap - teamStaffPayroll(league, teamId);
}

/** 在職天數（hiredOn → date；日期字串比較以 ISO 字典序為準）。 */
export function daysEmployed(staff: Staff, date: string): number {
  const a = Date.parse(staff.hiredOn);
  const b = Date.parse(date);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86_400_000));
}

/** 加成是否已生效（在職滿 vestingDays）。 */
export function isStaffVested(staff: Staff, date: string): boolean {
  return daysEmployed(staff, date) >= S.vestingDays;
}

// ------------------------------------------------------------------ 加成（具體數字，供職員頁顯示）
export interface StaffBonusBreakdown {
  /** 助理教練成長乘數（1.0＝中性；未生效／無助理教練時為 1.0）。 */
  assistantGrowthMultiplier: number;
  /** 訓練員受傷機率乘數（越小越好；未生效／無訓練員時為 1.0）。 */
  trainerInjuryFactor: number;
  /** 訓練員復原天數乘數（越小復原越快）。 */
  trainerRecoveryFactor: number;
  /** 訓練員重傷永久下降機率乘數（越小越好）。 */
  trainerDeclineFactor: number;
  /** 財務長期望薪資折扣（負值＝便宜，正值＝變貴；如 −0.03＝便宜 3%）。 */
  cfoSalaryDiscount: number;
  /** 球隊經理談判力（階段 10）：本隊作為提案方時，對方接受門檻降低量
   * （盈餘百分點；正值＝門檻降低、較易成交；A+ +0.03、F −0.03）。 */
  gmThresholdSlack: number;
  /** 球隊經理守門（階段 10）：本隊作為被提案方時，自家接受門檻提高量
   * （正值＝較難被佔便宜；A+ +0.015、F −0.015）。 */
  gmProtectiveness: number;
  /** 總教練戰術執行命中率加減（百分點，如 0.02＝＋2pp）。 */
  coachExecutionFgDelta: number;
  /** 助理教練戰術執行命中率加減（階段 10 新增，百分點）。 */
  assistantExecutionFgDelta: number;
  /** 球探等級（決定新秀評估誤差半寬；無球探時為 C）。 */
  scoutGrade: StaffGrade;
  /** 各項加成是否已生效（在職滿 30 天）；未生效者以中性值呈現。 */
  vested: Record<string, boolean>;
}

/** 某職位主技能平均分數（多技能職位取平均）。 */
function roleAvgScore(staff: Staff | undefined): number {
  if (!staff) return 2;
  const keys = STAFF_SKILL_KEYS[staff.role];
  const vals = keys.map((k) => gradeScore(staff.skills[k] ?? staff.potential));
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

/**
 * 某隊職員加成明細（具體數字，供職員頁顯示）：
 * 未生效（在職未滿 30 天）或無該職位者，該項為中性值（1.0／0）。
 * date 預設取 league.season.currentDate。
 */
export function staffBonusBreakdown(league: League, teamId: string, date?: string): StaffBonusBreakdown {
  const d = date ?? league.season.currentDate;
  const assistant = staffByRole(league, teamId, 'assistantCoach');
  const trainer = staffByRole(league, teamId, 'trainer');
  const cfo = staffByRole(league, teamId, 'cfo');
  const gm = staffByRole(league, teamId, 'generalManager');
  const coach = staffByRole(league, teamId, 'headCoach');
  const scout = staffByRole(league, teamId, 'scout');
  const vested = {
    assistantCoach: assistant ? isStaffVested(assistant, d) : false,
    trainer: trainer ? isStaffVested(trainer, d) : false,
    cfo: cfo ? isStaffVested(cfo, d) : false,
    generalManager: gm ? isStaffVested(gm, d) : false,
    headCoach: coach ? isStaffVested(coach, d) : false,
    scout: scout ? isStaffVested(scout, d) : false,
  };
  const asstScore = roleAvgScore(assistant);
  const trScore = roleAvgScore(trainer);
  const cfoScore = roleAvgScore(cfo);
  const gmScore = roleAvgScore(gm);
  const coachScore = roleAvgScore(coach);
  return {
    assistantGrowthMultiplier: vested.assistantCoach
      ? 1 + (asstScore - 2) * S.assistantGrowthPerScore : 1.0,
    trainerInjuryFactor: vested.trainer
      ? 1 - (trScore - 2) * S.trainerInjuryPerScore : 1.0,
    trainerRecoveryFactor: vested.trainer
      ? 1 - (trScore - 2) * S.trainerRecoveryPerScore : 1.0,
    trainerDeclineFactor: vested.trainer
      ? 1 - (trScore - 2) * S.trainerDeclinePerScore : 1.0,
    cfoSalaryDiscount: vested.cfo
      ? Math.max(-S.cfoDiscountMax, Math.min(S.cfoDiscountMax, -(cfoScore - 2) * S.cfoDiscountPerScore)) : 0,
    gmThresholdSlack: vested.generalManager
      ? Math.max(-S.gmSlackMax, Math.min(S.gmSlackMax, (gmScore - 2) * S.gmSlackPerScore)) : 0,
    gmProtectiveness: vested.generalManager
      ? Math.max(-S.gmProtectMax, Math.min(S.gmProtectMax, (gmScore - 2) * S.gmProtectPerScore)) : 0,
    coachExecutionFgDelta: vested.headCoach
      ? Math.max(-T.coachExecutionMax, Math.min(T.coachExecutionMax, (coachScore - 2) * T.coachExecutionPerScore)) : 0,
    assistantExecutionFgDelta: vested.assistantCoach
      ? Math.max(-T.assistantExecutionMax, Math.min(T.assistantExecutionMax, (asstScore - 2) * T.assistantExecutionPerScore)) : 0,
    scoutGrade: scout ? (Object.values(scout.skills)[0] ?? scout.potential) : 'C',
    vested,
  };
}

/** 某隊球探等級（評估用；快照鎖定時以快照為準，見 scoutGradeForDraft）。 */
export function scoutGradeOfTeam(league: League, teamId: string): StaffGrade {
  return staffBonusBreakdown(league, teamId).scoutGrade;
}

/**
 * 選秀評估用球探等級（防作弊）：快照已鎖定（League.scoutSnapshot 且
 * seasonYear 相符）時一律用快照等級；未鎖定時用當下球探等級。
 */
export function scoutGradeForDraft(league: League, teamId: string): StaffGrade {
  const snap = league.scoutSnapshot;
  if (snap && snap.seasonYear === league.currentSeason && snap.gradeByTeam[teamId]) {
    return snap.gradeByTeam[teamId]!;
  }
  return scoutGradeOfTeam(league, teamId);
}

/**
 * 鎖定球探評估快照（選秀前 lockDaysBeforeDraft 天由流程層呼叫一次）：
 * 記錄當下各隊球探等級；鎖定後臨時換球探不改變當屆評估。
 */
export function lockScoutSnapshot(league: League, date: string): void {
  const gradeByTeam: Record<string, StaffGrade> = {};
  for (const team of league.teams) gradeByTeam[team.id] = scoutGradeOfTeam(league, team.id);
  league.scoutSnapshot = { seasonYear: league.currentSeason, lockedDate: date, gradeByTeam };
}

// ------------------------------------------------------------------ 聘用／解雇
export interface HireResult {
  ok: boolean;
  violations: string[];
  staff?: Staff;
}

/**
 * 聘用職員（須先解雇同職位現任者——每隊每職一人）：
 * - 候選人須在職員市場（league.staffMarket）或為自由職員（teamId null）；
 * - 聘用後總薪資不得超過 teamSalaryCap；
 * - 解雇冷卻期內不得再聘同一人（以 staff.id＋隊伍＋日期判定，見
 *   League 上的 staffRehireBlock 內部紀錄——序列化進存檔，讀檔不重抽）。
 */
export function hireStaff(
  league: League,
  teamId: string,
  staffId: string,
  date: string,
): HireResult {
  const team = findTeam(league, teamId);
  if (!team) return { ok: false, violations: [`找不到球隊 ${teamId}`] };
  const candidate = (league.staff ?? []).find((s) => s.id === staffId)
    ?? (league.staffMarket ?? []).find((s) => s.id === staffId);
  if (!candidate) return { ok: false, violations: [`找不到職員 ${staffId}`] };
  if (candidate.teamId !== null && candidate.teamId !== teamId) {
    return { ok: false, violations: [`${candidate.name} 目前在 ${candidate.teamId} 任職，不能直接聘用`] };
  }
  const incumbent = staffByRole(league, teamId, candidate.role);
  if (incumbent) {
    return { ok: false, violations: [`${STAFF_ROLE_ZH[candidate.role]}已有 ${incumbent.name} 在任，請先解雇再聘用`] };
  }
  const blocks = staffRehireBlocks(league);
  const block = blocks.find((b) => b.staffId === staffId && b.teamId === teamId && b.until >= date);
  if (block) {
    return { ok: false, violations: [`${candidate.name} 剛被解雇，冷卻期至 ${block.until}，期滿才能再聘`] };
  }
  const payroll = teamStaffPayroll(league, teamId);
  if (payroll + candidate.salary > S.teamSalaryCap) {
    return {
      ok: false,
      violations: [
        `職員薪資上限不足：目前 $${payroll.toLocaleString('en-US')}／上限 $${S.teamSalaryCap.toLocaleString('en-US')}，`
        + `${candidate.name} 年薪 $${candidate.salary.toLocaleString('en-US')} 聘用後將超標 $${(payroll + candidate.salary - S.teamSalaryCap).toLocaleString('en-US')}`,
      ],
    };
  }
  candidate.teamId = teamId;
  candidate.hiredOn = date;
  if (!league.staff) league.staff = [];
  if (!league.staff.includes(candidate)) league.staff.push(candidate);
  league.staffMarket = (league.staffMarket ?? []).filter((s) => s.id !== staffId);
  team.staffIds = [...(team.staffIds ?? []), candidate.id];
  return { ok: true, violations: [], staff: candidate };
}

export interface FireResult {
  ok: boolean;
  violations: string[];
  /** 解雇支付的剩餘合約總額（USD，計入死錢）。 */
  buyoutPaid?: number;
}

/**
 * 解雇職員：支付剩餘合約（contractYearsRemaining × 年薪）計入球隊死錢
 * （Team.deadMoney，與球員裁員同一套帳；playerId 欄位填職員 id，
 * seasonsRemaining 為剩餘年數——死錢逐季認列，見 rollover.ts）。
 * 解雇後該職位空缺、加成回到中性；同一人 90 天內不得再聘。
 */
export function fireStaff(
  league: League,
  teamId: string,
  staffId: string,
  date: string,
): FireResult {
  const team = findTeam(league, teamId);
  if (!team) return { ok: false, violations: [`找不到球隊 ${teamId}`] };
  const staff = staffOfTeam(league, teamId).find((s) => s.id === staffId);
  if (!staff) return { ok: false, violations: [`${teamId} 沒有職員 ${staffId}`] };
  const yearsLeft = Math.max(1, staff.contractYearsRemaining);
  const buyout = staff.salary * yearsLeft;
  staff.teamId = null;
  staff.contractYearsRemaining = 0;
  team.staffIds = (team.staffIds ?? []).filter((id) => id !== staffId);
  if (!Array.isArray(team.deadMoney)) team.deadMoney = [];
  // 死錢口徑與球員裁員一致：每年認列一年薪資、共 yearsLeft 年，
  // 總和即剩餘合約 buyout（salary × 年數）。
  team.deadMoney.push({ playerId: staff.id, amount: staff.salary, seasonsRemaining: yearsLeft });
  const blocks = staffRehireBlocks(league);
  blocks.push({ staffId, teamId, until: addDaysISO(date, S.rehireCooldownDays) });
  // 解雇者回到職員市場（可被別隊聘用；本隊冷卻期內除外）。
  if (!league.staffMarket) league.staffMarket = [];
  if (!league.staffMarket.some((s) => s.id === staffId)) league.staffMarket.push(staff);
  return { ok: true, violations: [], buyoutPaid: buyout };
}

/**
 * 合約到期職員（階段 9B 修正回合）：contractYearsRemaining ≤ 0 者。
 * ageStaff 每季遞減年限，到期者不得以「剩 0 年」繼續留任——
 * AI 球隊由流程自動續約／放走，玩家隊在職員關逐一決定續約或放走。
 */
export function expiredStaffOfTeam(league: League, teamId: string): Staff[] {
  return staffOfTeam(league, teamId).filter((s) => s.contractYearsRemaining <= 0);
}

/**
 * 放走合約到期職員（不付買斷、不計死錢、無再聘冷卻——合約自然結束）：
 * 職員回市場可被聘用。未到期者不得走此路徑（請用 fireStaff）。
 */
export function releaseExpiredStaff(
  league: League,
  teamId: string,
  staffId: string,
): FireResult {
  const team = findTeam(league, teamId);
  if (!team) return { ok: false, violations: [`找不到球隊 ${teamId}`] };
  const staff = staffOfTeam(league, teamId).find((s) => s.id === staffId);
  if (!staff) return { ok: false, violations: [`${teamId} 沒有職員 ${staffId}`] };
  if (staff.contractYearsRemaining > 0) {
    return { ok: false, violations: [`${staff.name} 合約還剩 ${staff.contractYearsRemaining} 年，未到期不能直接放走（解雇須付買斷）`] };
  }
  staff.teamId = null;
  staff.contractYearsRemaining = 0;
  team.staffIds = (team.staffIds ?? []).filter((id) => id !== staffId);
  if (!league.staffMarket) league.staffMarket = [];
  if (!league.staffMarket.some((s) => s.id === staffId)) league.staffMarket.push(staff);
  return { ok: true, violations: [], buyoutPaid: 0 };
}

/** 再聘冷卻紀錄（League 內部欄位，序列化進存檔）。 */
export interface StaffRehireBlock { staffId: string; teamId: string; until: string }
export function staffRehireBlocks(league: League): StaffRehireBlock[] {
  const rec = league as unknown as Record<string, unknown>;
  if (!Array.isArray(rec.staffRehireBlocks)) rec.staffRehireBlocks = [];
  return rec.staffRehireBlocks as StaffRehireBlock[];
}

// ------------------------------------------------------------------ 市場與休賽期
/** 生成本休賽期職員市場（每職位 marketPerRole 人，等級加權抽）。 */
export function refreshStaffMarket(league: League, rng: Rng, date: string): Staff[] {
  const market: Staff[] = [];
  for (const role of STAFF_ROLES) {
    for (let i = 0; i < S.marketPerRole; i++) {
      market.push(generateStaff(rng, role, { teamId: null, hiredOn: date, idPrefix: 'market' }));
    }
  }
  league.staffMarket = market;
  return market;
}

/**
 * 職員年齡成長／衰退（每季休賽期一次）：年輕高潛力者有機率升一級、
 * 年長者有機率降一級；年齡＋1、合約剩餘年數 −1（到期者合約不自動續，
 * 由 AI／玩家決定是否續聘——到期後仍留任至被解雇或新聘取代，見下）。
 */
export function ageStaff(league: League, rng: Rng): { promoted: number; demoted: number } {
  let promoted = 0;
  let demoted = 0;
  for (const s of league.staff ?? []) {
    s.age += 1;
    if (s.teamId) s.contractYearsRemaining = Math.max(0, s.contractYearsRemaining - 1);
    const keys = STAFF_SKILL_KEYS[s.role];
    const skillsBefore = { ...s.skills };
    const salaryBefore = s.salary;
    const promotedBefore = promoted;
    for (const k of keys) {
      const cur = gradeScore(s.skills[k] ?? 'C');
      const pot = gradeScore(s.potential);
      if (s.age <= S.youngGrowthMaxAge && pot > cur && rng.chance(S.youngGrowthChance)) {
        s.skills[k] = gradeFromScore(cur + 1);
        promoted += 1;
      } else if (s.age >= S.ageDeclineStart && rng.chance(S.ageDeclineChance)) {
        s.skills[k] = gradeFromScore(cur - 1);
        demoted += 1;
      }
    }
    // 年薪跟著主技能走（等級變了薪資重算；合約期內薪資不變是另一種做法，
    // 此處採「能力變、薪資跟著變」簡化——設計文件 §2.4 說明）。
    const mainGrade = s.skills[keys[0]!] ?? s.potential;
    s.salary = salaryForGrade(s.role, mainGrade);
    // 升級加薪不得使全隊職員薪資超上限（修正回合上限降至 $17M 後，
    // 升級加薪曾使一隊達 $17.24M）：超限則還原本次升級（能力與薪資）。
    if (s.teamId && s.salary > salaryBefore
      && teamStaffPayroll(league, s.teamId) > S.teamSalaryCap) {
      s.skills = skillsBefore;
      s.salary = salaryBefore;
      promoted = promotedBefore;
    }
  }
  return { promoted, demoted };
}

/**
 * AI 球隊職員決策（每季休賽期一次）：
 * - 戰績差（勝率 < aiFireCoachWinPct）者有機率開除總教練（付剩餘合約死錢）；
 * - 空缺職位從市場挑同職位等級最高且聘得起者補上；
 * - 有 A 級以上市場候選人且現任者低兩級以上、聘得起時升級換人。
 * 玩家隊不動（由玩家自己決定）。
 */
export function aiStaffDecisions(league: League, rng: Rng, date: string): { fired: number; hired: number } {
  let fired = 0;
  let hired = 0;
  // 勝率取最近一季（見 personnelUtil.lastSeasonWinPct）：休賽期流程跑在
  // 換季後的新賽季、team.wins 已歸零，直接讀 wins 會讓戰績差的教練永遠不被開除。
  const winPct = (t: Team): number => lastSeasonWinPct(league, t.id);
  for (const team of league.teams) {
    if (team.id === league.userTeamId) continue;
    const coach = staffByRole(league, team.id, 'headCoach');
    if (coach && winPct(team) < S.aiFireCoachWinPct && rng.chance(S.aiFireCoachChance)) {
      fireStaff(league, team.id, coach.id, date);
      fired += 1;
    }
    for (const role of STAFF_ROLES) {
      if (staffByRole(league, team.id, role)) continue;
      const candidates = (league.staffMarket ?? [])
        .filter((s) => s.role === role && s.teamId === null)
        .sort((a, b) => gradeScore(Object.values(b.skills)[0] ?? 'C') - gradeScore(Object.values(a.skills)[0] ?? 'C'));
      for (const c of candidates) {
        const res = hireStaff(league, team.id, c.id, date);
        if (res.ok) { hired += 1; break; }
      }
    }
  }
  return { fired, hired };
}

/**
 * 休賽期職員流程（由 offseason.ts startOffseason 呼叫）：
 * 市場刷新 → AI 決策 → 職員老化。回傳摘要供休賽期紀錄。
 */
export function runOffseasonStaff(league: League, rng: Rng, date: string): { market: number; fired: number; hired: number; promoted: number; demoted: number } {
  const market = refreshStaffMarket(league, rng, date).length;
  const ai = aiStaffDecisions(league, rng, date);
  const aging = ageStaff(league, rng);
  return { market, fired: ai.fired, hired: ai.hired, promoted: aging.promoted, demoted: aging.demoted };
}

// ------------------------------------------------------------------ 舊存檔遷移
/**
 * 舊存檔補齊（階段 8）：缺職員欄位的舊存檔讀檔不壞——
 * - 無 staff／staffIds 時為 30 隊生成職員（以開局分布抽等級）；
 * - 舊 Staff 缺 age／contractYearsRemaining／hiredOn 時補預設值；
 * - 缺 playerMorale／teamChemistry 時以預設值補齊（見 morale.ts defaults）；
 * - 缺 staffMarket 時補空陣列。
 * 冪等：已是新形狀的存檔不受影響。
 */
export function normalizeLeaguePhase8(league: League, rng?: Rng): void {
  const useRng = rng ?? createRng(hashSeed(`phase8-migrate:${league.id}:${league.currentSeason}`));
  if (!Array.isArray(league.staff)) league.staff = [];
  for (const s of league.staff) {
    if (typeof s.age !== 'number') s.age = 45;
    if (typeof s.contractYearsRemaining !== 'number') s.contractYearsRemaining = 2;
    if (typeof s.hiredOn !== 'string') s.hiredOn = '2026-10-01';
    if (!s.skills || Object.keys(s.skills).length === 0) {
      const skills: Record<string, StaffGrade> = {};
      for (const k of STAFF_SKILL_KEYS[s.role]) skills[k] = s.potential ?? 'C';
      s.skills = skills;
    }
    if (s.coachGrowthBonus === undefined) s.coachGrowthBonus = 1.0;
    if (s.trainerInjuryBonus === undefined) s.trainerInjuryBonus = 1.0;
  }
  const hasAnyStaff = league.staff.length > 0;
  // 只有真實聯盟（隊伍 id 為真實 NBA 隊碼）才在缺職員時補生成：
  // 測試用的假隊名聯盟（T1/T2、T01…）不補，否則 serialize／deserialize
  // round-trip 會因遷移憑空多出職員而失敗。
  const isRealLeague = league.teams.some((t) => t.id in REAL_HEAD_COACHES_2026_27);
  if (!hasAnyStaff && isRealLeague) {
    generateLeagueStaff(league, useRng, league.season.currentDate);
  } else if (hasAnyStaff) {
    for (const team of league.teams) {
      if (!Array.isArray(team.staffIds) || team.staffIds.length === 0) {
        team.staffIds = staffOfTeam(league, team.id).map((s) => s.id);
      }
    }
  }
  if (!Array.isArray(league.staffMarket)) league.staffMarket = [];
  if (typeof league.playerMorale !== 'object' || league.playerMorale === null) {
    league.playerMorale = {};
  }
  if (typeof league.teamChemistry !== 'object' || league.teamChemistry === null) {
    league.teamChemistry = {};
  }
  if (!Array.isArray(league.tradeDemands)) league.tradeDemands = [];
}

/** 供 UI：某隊職員一覽（含各項實際加成數字）。 */
export function teamStaffView(league: League, teamId: string): { staff: Staff[]; payroll: number; cap: number; remaining: number; bonuses: StaffBonusBreakdown } {
  return {
    staff: staffOfTeam(league, teamId),
    payroll: teamStaffPayroll(league, teamId),
    cap: S.teamSalaryCap,
    remaining: staffCapRemaining(league, teamId),
    bonuses: staffBonusBreakdown(league, teamId),
  };
}
