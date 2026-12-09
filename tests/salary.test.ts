/** 階段 4 薪資規則模組測試：薪資帽／稅線／底薪／頂薪／加薪／cap hold／
 * 例外／報價驗證／名單人數／Stretch／死錢／舊存檔相容。
 * 跑法：node --test tests/salary.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BALANCE } from '../src/config.ts';
import {
  birdRightsForYears,
  capHoldAmount,
  capHoldFromLastSalary,
  checkRosterLimits,
  isRepeaterTeam,
  maxRaisePct,
  maxSalary,
  midLevelAmount,
  minimumSalary,
  minimumSalaryForSeason,
  normalizeContract,
  normalizeTeam,
  rookieScaleSalary,
  salaryCapForSeason,
  stretchDeadMoney,
  taxLineForSeason,
  teamPayroll,
  teamPayrollForSeason,
  validateOffer,
  minSalaryLineForSeason,
  yearsOfServiceOf,
  type ExceptionKind,
  type Offer,
} from '../src/lib/salary.ts';
import type { Contract, Player, Team } from '../src/types.ts';
import { contractsFromRoster, deserializeLeague } from '../src/lib/rollover.ts';

// ------------------------------------------------------------------ 共用 helper

type SnapshotOver = {
  age?: number;
  yearsInTeam?: number;
  draftYear?: number | null;
  salary?: number | null;
  contractYearsRemaining?: number | null;
  expired?: boolean;
  lastSalary?: number | null;
  contractType?: string;
};

/** 測試用球員（快照欄位以非正規化形式掛在物件上，與真實名單匯入一致）。 */
function mkPlayer(id: string, teamId: string | null, over: SnapshotOver = {}): Player {
  const p = {
    id, teamId, name: id, nameZh: null, position: 'SG', secondaryPositions: [],
    jersey: 1, age: over.age ?? 27, heightCm: 198, weightKg: 95, wingspanCm: null, hand: 'R',
    nationality: 'USA', draftYear: over.draftYear ?? null, draftPick: null,
    yearsInTeam: over.yearsInTeam ?? 0,
    ratings: null, overall: 75, potential: 75, badges: [],
    health: 'healthy', fatigue: 0, morale: 80, satisfaction: 80, injury: null,
    coachRelationship: 0, trainingFocus: null, targetMinutes: 25, isUntouchable: false,
    dataSource: 'estimated', dataNotes: null, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  } as unknown as Player;
  const rec = p as unknown as Record<string, unknown>;
  rec.contract = {
    salary2026_27: over.salary ?? null,
    yearsRemaining: over.contractYearsRemaining ?? null,
    ...(over.expired ? { expired: true } : {}),
    ...(over.lastSalary !== undefined ? { lastSalary: over.lastSalary } : {}),
  };
  rec.salary2026_27 = over.salary ?? null;
  rec.contractYearsRemaining = over.contractYearsRemaining ?? null;
  if (over.contractType) rec.contractType = over.contractType;
  return p;
}

function mkTeam(
  id: string,
  rosterIds: string[],
  over: {
    twoWayIds?: string[];
    deadMoney?: Array<{ playerId: string; amount: number; seasonsRemaining: number }>;
    exceptionsUsed?: Partial<Record<'fullMLE' | 'taxpayerMLE' | 'room', boolean>>;
    repeaterTaxYears?: number;
  } = {},
): Team {
  return {
    id, name: id, nameZh: id, abbreviation: id, conference: 'East', division: 'Atlantic', city: id,
    colors: { primary: '#000000', secondary: '#ffffff' },
    rosterIds, twoWayIds: over.twoWayIds ?? [], gLeagueIds: [],
    tactics: {
      pace: 50, threePointTendency: 50,
      playMix: { pickAndRoll: 25, post: 25, drive: 25, motion: 25 },
      defense: { scheme: 'man', switchRate: 50, doubleTeam: 20, protectPaint: 50, contestThree: 50 },
      roles: {},
    },
    rotation: { starters: [], benchOrder: [], targetMinutes: {}, auto: true },
    staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced',
    wins: 0, losses: 0,
    deadMoney: over.deadMoney ?? [],
    exceptionsUsed: over.exceptionsUsed ?? {},
    repeaterTaxYears: over.repeaterTaxYears ?? 0,
  };
}

function mkContract(playerId: string, teamId: string, over: Partial<Contract> = {}): Contract {
  return {
    id: `contract-${playerId}`, playerId, teamId, type: 'standard',
    annualSalaries: [10_000_000], salaryByYear: [10_000_000], yearsRemaining: 1,
    guaranteed: [true], guaranteeDate: null,
    playerOption: false, teamOption: false, optionYear: null, optionExercised: false, noTradeClause: false,
    signedOn: null, acquiredOn: null, deadMoney: 0,
    signedDate: null, acquiredViaTradeDate: null, extensionDate: null, extensionRaisePct: null,
    signingException: null, birdRights: 'none', birdYears: 0, contractSource: 'real',
    ...over,
  };
}

function mkOffer(over: Partial<Offer> = {}): Offer {
  return {
    playerId: 'FA-p1', teamId: 'T1', years: 2, annualSalaries: [10_000_000, 10_500_000],
    exception: 'capSpace',
    ...over,
  };
}

// ------------------------------------------------------------------ 薪資帽／稅線

test('salaryCapForSeason：2025 實際值、2026 官方錨點、之後每年 +4%（取整到千位；階段 7 經濟調校：舊 +7% 是錯的錨，見 config 註解）', () => {
  assert.equal(salaryCapForSeason(2025), 154_647_000);
  assert.equal(salaryCapForSeason(2026), 164_961_000);
  assert.equal(salaryCapForSeason(2027), 171_559_000); // 164,961,000 × 1.04
  assert.equal(salaryCapForSeason(2028), 178_422_000); // × 1.04²
  assert.ok(salaryCapForSeason(2027) / salaryCapForSeason(2026) > 1.039);
  assert.ok(salaryCapForSeason(2027) / salaryCapForSeason(2026) < 1.041);
});

test('taxLineForSeason：2025 實際值、2026 官方錨點、之後與薪資帽同速成長', () => {
  assert.equal(taxLineForSeason(2025), 187_895_000);
  assert.equal(taxLineForSeason(2026), 200_428_000);
  assert.equal(taxLineForSeason(2027), 208_445_000); // 200,428,000 × 1.04
});

test('minSalaryLineForSeason：薪資帽 ×90%，2025 與聯盟公告 $139,182,000 一致', () => {
  assert.equal(minSalaryLineForSeason(2026), 148_465_000);
  assert.equal(minSalaryLineForSeason(2025), 139_182_000);
  assert.equal(minSalaryLineForSeason(2027), 154_403_000); // 171,559,000 × 0.9
});

// ------------------------------------------------------------------ 底薪／頂薪／加薪

test('minimumSalary：依年資查表（2026-27 官方精確值），超過 10 年用最高檔，負值視為 0 年', () => {
  assert.equal(minimumSalary(0), 1_357_763);
  assert.equal(minimumSalary(1), 2_185_116);
  assert.equal(minimumSalary(2), 2_449_421);
  assert.equal(minimumSalary(3), 2_537_526);
  assert.equal(minimumSalary(5), 2_845_883);
  assert.equal(minimumSalary(10), 3_876_529);
  assert.equal(minimumSalary(15), 3_876_529);
  assert.equal(minimumSalary(-2), 1_357_763);
  // 與設定檔同一張表
  assert.equal(minimumSalary(0), BALANCE.salary.minimumSalaryRookie);
});

test('minimumSalaryForSeason：依薪資帽成長等比調整（取整到千位，故 2026 年值為 1,358,000 而非精確表值）', () => {
  assert.equal(minimumSalaryForSeason(0, 2026), 1_358_000);
  assert.equal(minimumSalaryForSeason(0, 2027), 1_412_000); // ×1.04
});

test('maxSalary：年資 0–6 年 25%、7–9 年 30%、10 年以上 35%', () => {
  const cap = 164_961_000;
  assert.equal(maxSalary(0, cap), 41_240_250);
  assert.equal(maxSalary(6, cap), 41_240_250);
  assert.equal(maxSalary(7, cap), 49_488_300);
  assert.equal(maxSalary(9, cap), 49_488_300);
  assert.equal(maxSalary(10, cap), 57_736_350);
  assert.equal(maxSalary(15, cap), 57_736_350);
});

test('maxRaisePct：Bird 8%、其他 5%', () => {
  assert.equal(maxRaisePct(true), 0.08);
  assert.equal(maxRaisePct(false), 0.05);
});

test('midLevelAmount：全額＝帽 ×9.12%、空間＝帽 ×5.678%、縮水與帽同速成長', () => {
  assert.equal(midLevelAmount('fullMLE', 2025), 14_104_000);
  assert.equal(midLevelAmount('fullMLE', 2026), 15_044_000);
  assert.equal(midLevelAmount('fullMLE', 2027), 15_646_000);
  assert.equal(midLevelAmount('taxpayerMLE', 2025), 5_685_000);
  assert.equal(midLevelAmount('taxpayerMLE', 2026), 6_064_000);
  assert.equal(midLevelAmount('room', 2025), 8_781_000);
  assert.equal(midLevelAmount('room', 2026), 9_366_000);
  assert.equal(midLevelAmount('room', 2027), 9_741_000);
});

test('rookieScaleSalary：順位 1–30 查表（2025 梯 120% 表 × 帽成長推算），順位越界夾取，未來賽季依帽成長', () => {
  assert.equal(rookieScaleSalary(1, 2026), 14_748_000);
  assert.equal(rookieScaleSalary(30, 2026), 2_927_000);
  assert.equal(rookieScaleSalary(0, 2026), 14_748_000);
  assert.equal(rookieScaleSalary(31, 2026), 2_927_000);
  assert.equal(rookieScaleSalary(1, 2027), 15_338_000); // ×1.04
});

// ------------------------------------------------------------------ Cap hold

test('capHoldFromLastSalary：Full 150%／Early 130%／Non-Bird 120%，取與底薪較大者，無資格為 0', () => {
  assert.equal(capHoldFromLastSalary(10_000_000, 'full', 5), 15_000_000);
  assert.equal(capHoldFromLastSalary(10_000_000, 'early', 5), 13_000_000);
  assert.equal(capHoldFromLastSalary(10_000_000, 'nonBird', 5), 12_000_000);
  assert.equal(capHoldFromLastSalary(10_000_000, 'none', 5), 0);
  // 低薪球員的 hold 不低於該年資底薪
  assert.equal(capHoldFromLastSalary(800_000, 'full', 0), 1_357_763);
  assert.equal(capHoldFromLastSalary(1_000_000, 'full', 0), 1_500_000);
});

test('capHoldAmount：Bird 種類由 yearsInTeam 推斷，上一季薪資由快照讀取', () => {
  const full = mkPlayer('P-full', 'T1', { yearsInTeam: 4, salary: 20_000_000, draftYear: 2019 });
  assert.equal(capHoldAmount(full), 30_000_000);
  const early = mkPlayer('P-early', 'T1', { yearsInTeam: 2, salary: 10_000_000, draftYear: 2022 });
  assert.equal(capHoldAmount(early), 13_000_000);
  const nonBird = mkPlayer('P-non', 'T1', { yearsInTeam: 1, salary: 5_000_000, draftYear: 2024 });
  assert.equal(capHoldAmount(nonBird), 6_000_000);
  const none = mkPlayer('P-none', 'T1', { yearsInTeam: 0, salary: 5_000_000 });
  assert.equal(capHoldAmount(none), 0);
  // 無上一季薪資資料時以該年資底薪估算（draftYear 2020 → 2026 年資 6 年，底薪 3,066,143）
  const unknown = mkPlayer('P-unk', 'T1', { yearsInTeam: 3, salary: null, draftYear: 2020 });
  assert.equal(capHoldAmount(unknown), Math.round(3_066_143 * 1.5));
});

test('birdRightsForYears／yearsOfServiceOf：年資推斷', () => {
  assert.equal(birdRightsForYears(0), 'none');
  assert.equal(birdRightsForYears(1), 'nonBird');
  assert.equal(birdRightsForYears(2), 'early');
  assert.equal(birdRightsForYears(3), 'full');
  assert.equal(birdRightsForYears(9), 'full');
  const rookie = mkPlayer('P-r', null, { draftYear: 2026 });
  assert.equal(yearsOfServiceOf(rookie, 2026), 0);
  const vet = mkPlayer('P-v', null, { draftYear: 2018 });
  assert.equal(yearsOfServiceOf(vet, 2026), 8);
  const noDraft = mkPlayer('P-n', null, { age: 27 });
  assert.equal(yearsOfServiceOf(noDraft, 2026), 8); // 年齡 −19 估算
});

// ------------------------------------------------------------------ 球隊薪資

test('teamPayroll：帽下球隊——payroll 含死錢、不含雙向，capSpace 與例外正確', () => {
  const players = [
    mkPlayer('T1-p1', 'T1', { salary: 50_000_000, contractYearsRemaining: 2 }),
    mkPlayer('T1-p2', 'T1', { salary: 30_000_000, contractYearsRemaining: 3 }),
    mkPlayer('T1-p3', 'T1', { salary: 10_000_000, contractYearsRemaining: 1 }),
    mkPlayer('T1-tw', 'T1', { salary: 636_000, contractType: 'twoWay' }),
  ];
  const team = mkTeam('T1', ['T1-p1', 'T1-p2', 'T1-p3'], {
    twoWayIds: ['T1-tw'],
    deadMoney: [{ playerId: 'T1-cut', amount: 5_000_000, seasonsRemaining: 2 }],
  });
  const r = teamPayroll(team, players);
  assert.equal(r.payroll, 95_000_000); // 90M 薪資＋5M 死錢，雙向不計
  assert.equal(r.deadMoney, 5_000_000);
  assert.equal(r.capSpace, 164_961_000 - 95_000_000);
  assert.equal(r.roomBelowTax, 200_428_000 - 95_000_000);
  assert.deepEqual(r.exceptionsAvailable, ['capSpace', 'minimum']);
});

test('teamPayroll：超帽未超稅——全額中產與空間中產可用，縮水中產不可用', () => {
  const players = [mkPlayer('T1-p1', 'T1', { salary: 170_000_000, contractYearsRemaining: 2 })];
  const team = mkTeam('T1', ['T1-p1']);
  const r = teamPayroll(team, players);
  assert.equal(r.payroll, 170_000_000);
  assert.ok(r.capSpace < 0);
  assert.ok(r.roomBelowTax > 0);
  assert.deepEqual(r.exceptionsAvailable, ['fullMLE', 'room', 'minimum']);
});

test('teamPayroll：超帽幅度超過一個空間中產——空間中產不可用', () => {
  const players = [mkPlayer('T1-p1', 'T1', { salary: 180_000_000, contractYearsRemaining: 2 })];
  const team = mkTeam('T1', ['T1-p1']);
  const r = teamPayroll(team, players);
  assert.deepEqual(r.exceptionsAvailable, ['fullMLE', 'minimum']);
});

test('teamPayroll：超稅——只能用縮水中產與底薪', () => {
  const players = [mkPlayer('T1-p1', 'T1', { salary: 210_000_000, contractYearsRemaining: 2 })];
  const team = mkTeam('T1', ['T1-p1']);
  const r = teamPayroll(team, players);
  assert.ok(r.roomBelowTax < 0);
  assert.deepEqual(r.exceptionsAvailable, ['taxpayerMLE', 'minimum']);
});

test('teamPayroll：已用過的例外不再列出（boolean 與次數兩種寫法皆認）', () => {
  const players = [mkPlayer('T1-p1', 'T1', { salary: 170_000_000, contractYearsRemaining: 2 })];
  const usedBool = mkTeam('T1', ['T1-p1'], { exceptionsUsed: { fullMLE: true } });
  // 用過全額中產後，空間中產亦不可用（每季只能選一種中產）
  assert.deepEqual(teamPayroll(usedBool, players).exceptionsAvailable, ['minimum']);
  const usedCount = mkTeam('T1', ['T1-p1'], {
    exceptionsUsed: { fullMLE: 1 } as unknown as Partial<Record<'fullMLE' | 'taxpayerMLE' | 'room', boolean>>,
  });
  assert.deepEqual(teamPayroll(usedCount, players).exceptionsAvailable, ['minimum']);
});

test('teamPayroll：到期球員改計 cap hold、不計薪資，並帶出 Bird 例外', () => {
  const players = [
    mkPlayer('T1-p1', 'T1', { salary: 50_000_000, contractYearsRemaining: 2 }),
    mkPlayer('T1-exp', 'T1', {
      salary: 20_000_000, contractYearsRemaining: 0, expired: true, lastSalary: 20_000_000,
      yearsInTeam: 4, draftYear: 2019,
    }),
  ];
  const team = mkTeam('T1', ['T1-p1', 'T1-exp']);
  const r = teamPayroll(team, players);
  assert.equal(r.payroll, 50_000_000); // 到期者薪資不計
  assert.equal(r.capSpace, 164_961_000 - 50_000_000 - 30_000_000); // 扣 150% cap hold
  assert.deepEqual(r.exceptionsAvailable, ['capSpace', 'minimum', 'bird']);
});

test('teamPayroll：匯入缺口（0 年、無 expired 標記）視為仍在合約內，計薪資不計 hold', () => {
  const players = [
    mkPlayer('T1-gap', 'T1', { salary: 10_000_000, contractYearsRemaining: 0, yearsInTeam: 4 }),
  ];
  const team = mkTeam('T1', ['T1-gap']);
  const r = teamPayroll(team, players);
  assert.equal(r.payroll, 10_000_000);
  assert.equal(r.capSpace, 164_961_000 - 10_000_000);
  assert.deepEqual(r.exceptionsAvailable, ['capSpace', 'minimum']);
});

test('teamPayroll：指定賽季（第 3 參數）與合約表路徑', () => {
  const players = [mkPlayer('T1-p1', 'T1', { salary: 50_000_000, contractYearsRemaining: 2 })];
  const team = mkTeam('T1', ['T1-p1']);
  const r2027 = teamPayroll(team, players, 2027);
  assert.equal(r2027.capSpace, 171_559_000 - 50_000_000);
  // 合約表路徑：以 salaryByYear[0] 為準
  const contracts = [mkContract('T1-p1', 'T1', { salaryByYear: [60_000_000], annualSalaries: [60_000_000] })];
  const rC = teamPayrollForSeason(team, players, 2026, contracts);
  assert.equal(rC.payroll, 60_000_000);
});

test('teamPayroll：不屬於該隊的球員不計入', () => {
  const players = [
    mkPlayer('T1-p1', 'T1', { salary: 50_000_000 }),
    mkPlayer('T2-p1', 'T2', { salary: 50_000_000 }),
    mkPlayer('FA-p1', null, { salary: 50_000_000 }),
  ];
  const team = mkTeam('T1', ['T1-p1']);
  assert.equal(teamPayroll(team, players).payroll, 50_000_000);
});

// ------------------------------------------------------------------ 報價驗證

test('validateOffer：薪資空間內、年限與加薪合法 → 通過', () => {
  const fa = mkPlayer('FA-p1', null, { draftYear: 2022, yearsInTeam: 0 });
  const team = mkTeam('T1', []);
  const players = [fa];
  const r = validateOffer({ team, players, seasonYear: 2026 }, mkOffer({}));
  assert.equal(r.ok, true, JSON.stringify(r.violations));
});

test('validateOffer：目標球員不在名單內時，頂薪採 35% 寬鬆判定', () => {
  const team = mkTeam('T1', []);
  const over35 = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ annualSalaries: [60_000_000, 60_000_000] }),
  );
  assert.equal(over35.ok, false);
  assert.ok(over35.violations.some((v) => v.includes('頂薪')));
  const under35 = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ annualSalaries: [50_000_000, 50_000_000] }),
  );
  assert.equal(under35.ok, true, JSON.stringify(under35.violations));
});

test('validateOffer：目標球員在名單內時，頂薪依實際年資判定', () => {
  const young = mkPlayer('FA-p1', null, { draftYear: 2023 }); // 2026 年資 3 年，頂薪 25%
  const team = mkTeam('T1', []);
  const r = validateOffer(
    { team, players: [young], seasonYear: 2026 },
    mkOffer({ annualSalaries: [45_000_000, 45_000_000] }),
  );
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('頂薪') && v.includes('25%')));
});

test('validateOffer：年限上限 4 年／Bird 續約 5 年', () => {
  const team = mkTeam('T1', []);
  const fiveNonBird = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ years: 5, annualSalaries: [10_000_000, 10_000_000, 10_000_000, 10_000_000, 10_000_000] }),
  );
  assert.equal(fiveNonBird.ok, false);
  assert.ok(fiveNonBird.violations.some((v) => v.includes('最多 4 年')));
  // Bird 續約 5 年可過（目標球員在隊滿 3 年）
  const vet = mkPlayer('T1-vet', 'T1', { draftYear: 2015, yearsInTeam: 5, salary: 30_000_000 });
  const fiveBird = validateOffer(
    { team, players: [vet], seasonYear: 2026 },
    mkOffer({
      playerId: 'T1-vet', years: 5,
      annualSalaries: [20_000_000, 20_000_000, 20_000_000, 20_000_000, 20_000_000],
      exception: 'bird',
    }),
  );
  assert.equal(fiveBird.ok, true, JSON.stringify(fiveBird.violations));
  const sixBird = validateOffer(
    { team, players: [vet], seasonYear: 2026 },
    mkOffer({
      playerId: 'T1-vet', years: 6,
      annualSalaries: [20_000_000, 20_000_000, 20_000_000, 20_000_000, 20_000_000, 20_000_000],
      exception: 'bird',
    }),
  );
  assert.equal(sixBird.ok, false);
  assert.ok(sixBird.violations.some((v) => v.includes('最多 5 年')));
});

test('validateOffer：中產細分年限——全額 4 年／縮水 2 年／空間 3 年／底薪 2 年（階段 4 整合）', () => {
  const team = mkTeam('T1', []);
  const yrs = (n: number) => Array.from({ length: n }, () => 5_000_000);
  // 縮水中產 3 年 → 擋（最多 2 年）；2 年可過（超稅隊才可用縮水，此處只驗年限，
  // 故用全額中產隊形避開超稅檢查：以 2 年縮水報價驗「年限」本身不擋需另造超稅隊，
  // 此測試只斷言 3 年被擋且訊息提到 2 年）
  const tax3 = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ years: 3, annualSalaries: yrs(3), exception: 'taxpayerMLE' }),
  );
  assert.equal(tax3.ok, false);
  assert.ok(tax3.violations.some((v) => v.includes('縮水中產') && v.includes('最多 2 年')), JSON.stringify(tax3.violations));
  // 空間中產 4 年 → 擋（最多 3 年）
  const room4 = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ years: 4, annualSalaries: yrs(4), exception: 'room' }),
  );
  assert.equal(room4.ok, false);
  assert.ok(room4.violations.some((v) => v.includes('空間中產') && v.includes('最多 3 年')), JSON.stringify(room4.violations));
  // 底薪 3 年 → 擋（最多 2 年）；底薪 2 年可過（年薪取 2 年底薪以下）
  const min3 = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ years: 3, annualSalaries: [1_357_763, 1_357_763, 1_357_763], exception: 'minimum' }),
  );
  assert.equal(min3.ok, false);
  assert.ok(min3.violations.some((v) => v.includes('底薪') && v.includes('最多 2 年')), JSON.stringify(min3.violations));
  const min2 = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ years: 2, annualSalaries: [1_357_763, 1_357_763], exception: 'minimum' }),
  );
  assert.equal(min2.ok, true, JSON.stringify(min2.violations));
  // 全額中產 4 年可過（一般上限亦為 4 年），5 年被一般上限擋
  const full4 = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ years: 4, annualSalaries: yrs(4), exception: 'fullMLE' }),
  );
  assert.equal(full4.ok, true, JSON.stringify(full4.violations));
});

test('validateOffer：ctx.capHolds——傳入額外保留額時 capSpace 檢查扣除它（階段 4 整合）', () => {
  // 隊上有 150M 年薪球員：capSpace = 164,961,000 − 150,000,000 = 14,961,000。
  // 報價首年 12,000,000 本可過；傳入 10,000,000 額外 hold 後有效空間僅 4,961,000 → 被擋。
  const team = mkTeam('T1', ['T1-big']);
  const big = mkPlayer('T1-big', 'T1', { salary: 150_000_000, contractYearsRemaining: 2 });
  const ok = validateOffer(
    { team, players: [big], seasonYear: 2026 },
    mkOffer({ years: 1, annualSalaries: [12_000_000], exception: 'capSpace' }),
  );
  assert.equal(ok.ok, true, JSON.stringify(ok.violations));
  const blocked = validateOffer(
    { team, players: [big], seasonYear: 2026, capHolds: 10_000_000 },
    mkOffer({ years: 1, annualSalaries: [12_000_000], exception: 'capSpace' }),
  );
  assert.equal(blocked.ok, false);
  assert.ok(blocked.violations.some((v) => v.includes('薪資空間不足')), JSON.stringify(blocked.violations));
  // 4,000,000 報價即使扣掉 hold 仍塞得下 → 可過；不傳 capHolds 時行為不變（預設 0）
  const small = validateOffer(
    { team, players: [big], seasonYear: 2026, capHolds: 10_000_000 },
    mkOffer({ years: 1, annualSalaries: [4_000_000], exception: 'capSpace' }),
  );
  assert.equal(small.ok, true, JSON.stringify(small.violations));
});

test('validateOffer：加薪上限——非 Bird 5%、Bird 8%，以首年年薪為基準', () => {
  const team = mkTeam('T1', []);
  const over = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ annualSalaries: [10_000_000, 11_000_000] }),
  );
  assert.equal(over.ok, false);
  assert.ok(over.violations.some((v) => v.includes('加薪') && v.includes('5%')));
  const ok5 = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ annualSalaries: [10_000_000, 10_500_000] }),
  );
  assert.equal(ok5.ok, true, JSON.stringify(ok5.violations));
  // Bird 8%：+8% 可過，+9% 不可
  const vet = mkPlayer('T1-vet', 'T1', { draftYear: 2015, yearsInTeam: 5 });
  const bird8 = validateOffer(
    { team, players: [vet], seasonYear: 2026 },
    mkOffer({ playerId: 'T1-vet', annualSalaries: [10_000_000, 10_800_000], exception: 'bird' }),
  );
  assert.equal(bird8.ok, true, JSON.stringify(bird8.violations));
  const bird9 = validateOffer(
    { team, players: [vet], seasonYear: 2026 },
    mkOffer({ playerId: 'T1-vet', annualSalaries: [10_000_000, 10_900_000], exception: 'bird' }),
  );
  assert.equal(bird9.ok, false);
  assert.ok(bird9.violations.some((v) => v.includes('8%')));
  // 降薪不受加薪上限限制
  const decline = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ annualSalaries: [10_000_000, 8_000_000] }),
  );
  assert.equal(decline.ok, true, JSON.stringify(decline.violations));
});

test('validateOffer：薪資空間不足', () => {
  const players = [mkPlayer('T1-p1', 'T1', { salary: 160_000_000, contractYearsRemaining: 2 })];
  const team = mkTeam('T1', ['T1-p1']);
  const r = validateOffer(
    { team, players, seasonYear: 2026 },
    mkOffer({ annualSalaries: [10_000_000, 10_000_000] }),
  );
  assert.equal(r.ok, false);
  assert.ok(r.violations.some((v) => v.includes('薪資空間不足')));
});

test('validateOffer：全額中產額度、重複使用、超稅限制', () => {
  const players = [mkPlayer('T1-p1', 'T1', { salary: 170_000_000, contractYearsRemaining: 2 })];
  const team = mkTeam('T1', ['T1-p1']);
  // 首年超過全額中產額度
  const overAmt = validateOffer(
    { team, players, seasonYear: 2026 },
    mkOffer({ annualSalaries: [16_000_000, 16_000_000], exception: 'fullMLE' }),
  );
  assert.equal(overAmt.ok, false);
  assert.ok(overAmt.violations.some((v) => v.includes('全額中產') && v.includes('額度不足')));
  // 額度內可過
  const okMle = validateOffer(
    { team, players, seasonYear: 2026 },
    mkOffer({ annualSalaries: [15_000_000, 15_000_000], exception: 'fullMLE' }),
  );
  assert.equal(okMle.ok, true, JSON.stringify(okMle.violations));
  // 本季已用過
  const usedTeam = mkTeam('T1', ['T1-p1'], { exceptionsUsed: { fullMLE: true } });
  const reused = validateOffer(
    { team: usedTeam, players, seasonYear: 2026 },
    mkOffer({ annualSalaries: [10_000_000, 10_000_000], exception: 'fullMLE' }),
  );
  assert.equal(reused.ok, false);
  assert.ok(reused.violations.some((v) => v.includes('已使用過')));
  // 超稅球隊用全額中產 → 擋；用縮水中產 → 額度內可過
  const taxTeam = mkTeam('T1', ['T1-p1']);
  const taxPlayers = [mkPlayer('T1-p1', 'T1', { salary: 210_000_000, contractYearsRemaining: 2 })];
  const overTaxFull = validateOffer(
    { team: taxTeam, players: taxPlayers, seasonYear: 2026 },
    mkOffer({ annualSalaries: [10_000_000, 10_000_000], exception: 'fullMLE' }),
  );
  assert.equal(overTaxFull.ok, false);
  assert.ok(overTaxFull.violations.some((v) => v.includes('奢侈稅線')));
  const overTaxPayer = validateOffer(
    { team: taxTeam, players: taxPlayers, seasonYear: 2026 },
    mkOffer({ annualSalaries: [6_000_000, 6_000_000], exception: 'taxpayerMLE' }),
  );
  assert.equal(overTaxPayer.ok, true, JSON.stringify(overTaxPayer.violations));
  // 未超稅球隊用縮水中產 → 擋（須在稅線下用全額中產）
  const underTaxPayer = validateOffer(
    { team, players, seasonYear: 2026 },
    mkOffer({ annualSalaries: [6_000_000, 6_000_000], exception: 'taxpayerMLE' }),
  );
  assert.equal(underTaxPayer.ok, false);
  assert.ok(underTaxPayer.violations.some((v) => v.includes('縮水中產')));
});

test('validateOffer：底薪超過該年資底薪 → 擋；底薪內 → 過', () => {
  const rookie = mkPlayer('FA-p1', null, { draftYear: 2026 });
  const team = mkTeam('T1', []);
  const over = validateOffer(
    { team, players: [rookie], seasonYear: 2026 },
    mkOffer({ annualSalaries: [2_000_000, 2_000_000], exception: 'minimum' }),
  );
  assert.equal(over.ok, false);
  assert.ok(over.violations.some((v) => v.includes('底薪')));
  const okMin = validateOffer(
    { team, players: [rookie], seasonYear: 2026 },
    mkOffer({ annualSalaries: [1_270_000, 1_270_000], exception: 'minimum' }),
  );
  assert.equal(okMin.ok, true, JSON.stringify(okMin.violations));
});

test('validateOffer：Bird 權利不足 → 擋；在隊年數足夠 → 過', () => {
  const twoYears = mkPlayer('T1-p', 'T1', { yearsInTeam: 2, draftYear: 2020 });
  const team = mkTeam('T1', ['T1-p']);
  const noBird = validateOffer(
    { team, players: [twoYears], seasonYear: 2026 },
    mkOffer({ playerId: 'T1-p', annualSalaries: [10_000_000, 10_000_000], exception: 'bird' }),
  );
  assert.equal(noBird.ok, false);
  assert.ok(noBird.violations.some((v) => v.includes('Bird') && v.includes('滿 3 年')));
  const earlyOk = validateOffer(
    { team, players: [twoYears], seasonYear: 2026 },
    mkOffer({ playerId: 'T1-p', annualSalaries: [10_000_000, 10_000_000], exception: 'earlyBird' }),
  );
  assert.equal(earlyOk.ok, true, JSON.stringify(earlyOk.violations));
});

test('validateOffer：名單人數——15 人滿編時新簽約擋下，續約不加人可過', () => {
  const roster: Player[] = [];
  for (let i = 0; i < 15; i++) {
    roster.push(mkPlayer(`T1-p${i}`, 'T1', { salary: 2_000_000, contractYearsRemaining: 2 }));
  }
  const team = mkTeam('T1', roster.map((p) => p.id));
  const fa = mkPlayer('FA-p1', null, { draftYear: 2022 });
  const full = validateOffer(
    { team, players: [...roster, fa], seasonYear: 2026 },
    mkOffer({ annualSalaries: [1_270_000, 1_270_000], exception: 'minimum' }),
  );
  assert.equal(full.ok, false);
  assert.ok(full.violations.some((v) => v.includes('名單人數')));
  // 續約（目標已在名單內）不加人：給 T1-p0 滿 3 年 Bird 年資，使 Bird 檢查亦通過
  roster[0].yearsInTeam = 4;
  const ext = validateOffer(
    { team, players: roster, seasonYear: 2026 },
    mkOffer({
      playerId: 'T1-p0', annualSalaries: [2_000_000, 2_000_000],
      exception: 'bird',
    }),
  );
  assert.equal(ext.ok, true, JSON.stringify(ext.violations));
});

test('validateOffer：形狀錯誤——選項衝突、年薪陣列長度不符、球員仍有合約、球隊不符', () => {
  const team = mkTeam('T1', []);
  const bothOpts = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ playerOption: true, teamOption: true }),
  );
  assert.ok(bothOpts.violations.some((v) => v.includes('選項衝突')));
  const badLen = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ years: 3, annualSalaries: [10_000_000, 10_000_000] }),
  );
  assert.ok(badLen.violations.some((v) => v.includes('長度不符')));
  const otherTeam = mkPlayer('T2-p1', 'T2', { draftYear: 2020 });
  const signed = validateOffer(
    { team, players: [otherTeam], seasonYear: 2026 },
    mkOffer({ playerId: 'T2-p1' }),
  );
  assert.ok(signed.violations.some((v) => v.includes('仍有合約在身')));
  const wrongTeam = validateOffer(
    { team, players: [], seasonYear: 2026 },
    mkOffer({ teamId: 'T2' }),
  );
  assert.ok(wrongTeam.violations.some((v) => v.includes('報價球隊不符')));
});

// ------------------------------------------------------------------ 名單人數

test('checkRosterLimits：休賽期最多 21 人、例行賽 14–15 人、雙向最多 3 人', () => {
  assert.equal(checkRosterLimits(21, 3, 'offseason').ok, true);
  assert.equal(checkRosterLimits(22, 3, 'offseason').ok, false);
  assert.ok(checkRosterLimits(22, 3, 'offseason').issues.some((i) => i.includes('休賽期')));
  assert.equal(checkRosterLimits(14, 3, 'regular').ok, true);
  assert.equal(checkRosterLimits(15, 3, 'regular').ok, true);
  assert.equal(checkRosterLimits(13, 3, 'regular').ok, false);
  assert.ok(checkRosterLimits(13, 3, 'regular').issues.some((i) => i.includes('低於下限')));
  assert.equal(checkRosterLimits(16, 3, 'regular').ok, false);
  assert.equal(checkRosterLimits(14, 4, 'regular').ok, false);
  assert.ok(checkRosterLimits(14, 4, 'regular').issues.some((i) => i.includes('雙向')));
  assert.equal(checkRosterLimits(-1, 0, 'regular').ok, false);
});

// ------------------------------------------------------------------ Stretch／死錢／重複納稅

test('stretchDeadMoney：剩餘年數 ×2＋1 年攤提', () => {
  assert.deepEqual(stretchDeadMoney(10_000_000, 2), { annual: 2_000_000, seasons: 5 });
  assert.deepEqual(stretchDeadMoney(9_000_000, 1), { annual: 3_000_000, seasons: 3 });
  assert.deepEqual(stretchDeadMoney(10_000_000, 0), { annual: 10_000_000, seasons: 1 });
  assert.deepEqual(stretchDeadMoney(10_000_001, 2), { annual: 2_000_000, seasons: 5 }); // 分位以下捨去
});

test('isRepeaterTeam：連續 3 季以上超稅即為重複納稅隊', () => {
  // 規格書（phase4-design.md §2.3）：連續 3 季超過稅線才算重複納稅隊；
  // 門檻放設定檔 BALANCE.salary.repeaterThresholdYears，鎖定為 3（階段 4 修正回合驗證）。
  assert.equal(BALANCE.salary.repeaterThresholdYears, 3);
  assert.equal(isRepeaterTeam(0), false);
  assert.equal(isRepeaterTeam(2), false);
  assert.equal(isRepeaterTeam(3), true);
  assert.equal(isRepeaterTeam(5), true);
});

// ------------------------------------------------------------------ 舊存檔相容

test('normalizeContract：舊合約（boolean guaranteed、缺新欄位）補預設值', () => {
  const old = {
    id: 'contract-A-p1', playerId: 'A-p1', teamId: 'A', type: 'standard',
    annualSalaries: [8_000_000], yearsRemaining: 2, guaranteed: true,
    playerOption: false, teamOption: false, noTradeClause: false,
    signedOn: null, acquiredOn: null, deadMoney: 0,
  };
  const c = normalizeContract(old);
  assert.deepEqual(c.salaryByYear, [8_000_000, 8_000_000]);
  assert.deepEqual(c.guaranteed, [true, true]);
  assert.equal(c.yearsRemaining, 2);
  assert.equal(c.signingException, null);
  assert.equal(c.birdRights, 'none');
  assert.equal(c.birdYears, 0);
  assert.equal(c.contractSource, 'estimated');
  assert.equal(c.guaranteeDate, null);
  // 舊 annualSalaries 保留原值
  assert.deepEqual(c.annualSalaries, [8_000_000]);
});

test('normalizeContract：舊 boolean guaranteed=false 展開、缺薪資補底薪、缺口 0 年保留', () => {
  const nonG = normalizeContract({
    id: 'c1', playerId: 'p1', teamId: 'A', type: 'standard',
    annualSalaries: [5_000_000], yearsRemaining: 3, guaranteed: false,
    playerOption: false, teamOption: false, noTradeClause: false,
    signedOn: null, acquiredOn: null, deadMoney: 0,
  });
  assert.deepEqual(nonG.guaranteed, [false, false, false]);
  assert.deepEqual(nonG.salaryByYear, [5_000_000, 5_000_000, 5_000_000]);

  const noSalary = normalizeContract({
    id: 'c2', playerId: 'p2', teamId: 'A', type: 'standard',
    annualSalaries: [], yearsRemaining: 1, guaranteed: true,
    playerOption: false, teamOption: false, noTradeClause: false,
    signedOn: null, acquiredOn: null, deadMoney: 0,
  });
  assert.deepEqual(noSalary.salaryByYear, [1_357_763]);
  assert.equal(noSalary.contractSource, 'estimated');

  const gap = normalizeContract({
    id: 'c3', playerId: 'p3', teamId: 'A', type: 'standard',
    annualSalaries: [24_000_000], yearsRemaining: 0, guaranteed: true,
    playerOption: false, teamOption: false, noTradeClause: false,
    signedOn: null, acquiredOn: null, deadMoney: 0,
  });
  assert.equal(gap.yearsRemaining, 0);
  assert.deepEqual(gap.salaryByYear, [24_000_000]); // 缺口保留當季薪資
  assert.deepEqual(gap.guaranteed, []);

  const expired = normalizeContract({
    id: 'c4', playerId: 'p4', teamId: 'A', type: 'standard',
    annualSalaries: [], yearsRemaining: 0, guaranteed: [],
    playerOption: false, teamOption: false, noTradeClause: false,
    signedOn: null, acquiredOn: null, deadMoney: 0,
  });
  assert.deepEqual(expired.salaryByYear, []);
});

test('normalizeContract：完整新形狀合約為冪等操作；缺 id 拋錯', () => {
  const full = mkContract('P1', 'T1', {
    salaryByYear: [10_000_000, 11_000_000], annualSalaries: [10_000_000, 11_000_000],
    yearsRemaining: 2, guaranteed: [true, false],
    signingException: 'bird', birdRights: 'full', birdYears: 4, contractSource: 'real',
  });
  assert.deepEqual(normalizeContract(full), full);
  assert.throws(() => normalizeContract({ playerId: 'p', teamId: 'T' }), /缺少 id/);
  assert.throws(() => normalizeContract(null), /不是物件/);
});

test('normalizeTeam：舊球隊補預設值，死錢項目清理', () => {
  const t = normalizeTeam({ id: 'T1' });
  assert.deepEqual(t.deadMoney, []);
  assert.deepEqual(t.exceptionsUsed, {});
  assert.equal(t.repeaterTaxYears, 0);
  const t2 = normalizeTeam({
    id: 'T1',
    deadMoney: [
      { playerId: 'p1', amount: 5_000_000, seasonsRemaining: 2 },
      { playerId: '', amount: 1_000_000, seasonsRemaining: 1 },
      { playerId: 'p2', amount: -100, seasonsRemaining: 0 },
    ],
    exceptionsUsed: { fullMLE: true },
    repeaterTaxYears: 2,
  });
  assert.deepEqual(t2.deadMoney, [{ playerId: 'p1', amount: 5_000_000, seasonsRemaining: 2 }]);
  assert.deepEqual(t2.exceptionsUsed, { fullMLE: true });
  assert.equal(t2.repeaterTaxYears, 2);
});

test('contractsFromRoster：新欄位齊全，Bird 由 yearsInTeam 推斷', () => {
  const contracts = contractsFromRoster([
    { id: 'A-p1', teamId: 'A', contractYearsRemaining: 2, salary2026_27: 5_000_000, contractType: 'standard', yearsInTeam: 4 },
    { id: 'A-p2', teamId: 'A', contractYearsRemaining: 1, salary2026_27: 636_000, contractType: 'twoWay', yearsInTeam: 0 },
    { id: 'A-p3', teamId: 'A', contractYearsRemaining: 0, salary2026_27: 10_000_000, yearsInTeam: 1 },
  ]);
  assert.equal(contracts.length, 3);
  assert.deepEqual(contracts[0].salaryByYear, [5_000_000, 5_000_000]);
  assert.deepEqual(contracts[0].annualSalaries, [5_000_000]);
  assert.deepEqual(contracts[0].guaranteed, [true, true]);
  assert.equal(contracts[0].birdRights, 'full');
  assert.equal(contracts[0].birdYears, 4);
  assert.equal(contracts[0].signingException, null);
  assert.equal(contracts[0].contractSource, 'estimated');
  assert.equal(contracts[1].signingException, 'twoWay');
  assert.equal(contracts[1].type, 'twoWay');
  assert.deepEqual(contracts[2].salaryByYear, [10_000_000]); // 0 年缺口保留 1 筆
  assert.equal(contracts[2].yearsRemaining, 0);
});

test('deserializeLeague：舊存檔 JSON 讀入時自動補齊合約與球隊新欄位', () => {
  const oldSave = JSON.stringify({
    id: 'league-old', name: 'Old', currentSeason: 2026,
    season: { id: '2026-27', year: 2026, currentDate: '2026-10-20', phase: 'regular', standings: {}, championTeamId: null, awards: [] },
    teams: [{ id: 'T1', name: 'T1', nameZh: 'T1', abbreviation: 'T1', conference: 'East', division: 'Atlantic', city: 'T1', colors: { primary: '#000', secondary: '#fff' }, rosterIds: ['T1-p1'], twoWayIds: [], gLeagueIds: [], tactics: {}, rotation: {}, staffIds: [], draftPickIds: [], phase: 'competitive', aiPersonality: 'balanced', wins: 0, losses: 0 }],
    players: [],
    prospects: [], picks: [], staff: [], games: [], transactions: [], history: [],
    contracts: [{
      id: 'contract-T1-p1', playerId: 'T1-p1', teamId: 'T1', type: 'standard',
      annualSalaries: [8_000_000], yearsRemaining: 2, guaranteed: true,
      playerOption: false, teamOption: false, noTradeClause: false,
      signedOn: null, acquiredOn: null, deadMoney: 0,
    }],
    expiredContracts: [], archivedGames: [],
    userTeamId: 'T1', seed: 1, createdAt: '2026-01-01', updatedAt: '2026-01-01', version: 1,
  });
  const league = deserializeLeague(oldSave);
  const c = league.contracts![0];
  assert.deepEqual(c.salaryByYear, [8_000_000, 8_000_000]);
  assert.deepEqual(c.guaranteed, [true, true]);
  assert.equal(c.contractSource, 'estimated');
  assert.deepEqual(league.teams[0].deadMoney, []);
  assert.deepEqual(league.teams[0].exceptionsUsed, {});
  assert.equal(league.teams[0].repeaterTaxYears, 0);
});

// ------------------------------------------------------------------ 例外種類型別檢查（編譯期）

test('ExceptionKind／Offer 型別可被自由球員模組引用', () => {
  const kinds: ExceptionKind[] = ['capSpace', 'fullMLE', 'taxpayerMLE', 'room', 'minimum', 'bird', 'earlyBird', 'nonBird'];
  assert.equal(kinds.length, 8);
});

// ------------------------------------------------------------------ 休賽期名單上限（階段 6 第二波回歸測試）
// 選秀後球隊帶著 16–17 人進休賽期：validateOffer 舊版一律用例行賽上限 15 人，
// 續約談判與自由市場報價全被誤擋，明星續約失敗後被釋出，10 季明星留人率
// 從 88% 掉到 38%。休賽期上限應為 21 人（見 salary.ts 說明）。

test('validateOffer：休賽期 phase 可簽第 16 人，例行賽／未傳 phase 擋下', () => {
  const roster = Array.from({ length: 15 }, (_, i) => mkPlayer(`T1-p${i + 1}`, 'T1', { salary: 1_000_000 }));
  const fa = mkPlayer('FA-p1', null, { salary: null });
  const team = mkTeam('T1', roster.map((p) => p.id));
  const players = [...roster, fa];
  const noPhase = validateOffer({ team, players, seasonYear: 2026 }, mkOffer({}));
  assert.equal(noPhase.ok, false);
  assert.ok(noPhase.violations.some((v) => v.includes('名單人數超過上限') && v.includes('15 人')));
  const regular = validateOffer({ team, players, seasonYear: 2026, phase: 'regular' }, mkOffer({}));
  assert.equal(regular.ok, false);
  assert.ok(regular.violations.some((v) => v.includes('名單人數超過上限')));
  const offseason = validateOffer({ team, players, seasonYear: 2026, phase: 'offseason' }, mkOffer({}));
  assert.equal(offseason.ok, true, JSON.stringify(offseason.violations));
});

test('validateOffer：休賽期 16 人名單內的球員續約不被名單擋下，例行賽擋下', () => {
  const roster = Array.from({ length: 16 }, (_, i) => mkPlayer(`T1-p${i + 1}`, 'T1', { salary: 1_000_000, contractYearsRemaining: 1 }));
  const team = mkTeam('T1', roster.map((p) => p.id));
  const offer = mkOffer({ playerId: 'T1-p1', exception: 'bird' });
  const offseason = validateOffer(
    { team, players: roster, seasonYear: 2026, phase: 'offseason', birdRights: 'full' },
    offer,
  );
  assert.equal(offseason.ok, true, JSON.stringify(offseason.violations));
  const regular = validateOffer(
    { team, players: roster, seasonYear: 2026, phase: 'regular', birdRights: 'full' },
    offer,
  );
  assert.equal(regular.ok, false);
  assert.ok(regular.violations.some((v) => v.includes('名單人數超過上限') && v.includes('16 人')));
});
