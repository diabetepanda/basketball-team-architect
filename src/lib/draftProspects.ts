/**
 * 新秀生成模組（階段 6）
 * ============================================================
 * 生成一屆選秀班（預設 70 人：60 順位＋10 落選者進自由市場）：
 * - 2027 年：前 60 人用真實預測名單（見 draftData2027.ts，ESPN 2026-12-03
 *   60 順位完整榜），其餘 10 人隨機生成。
 * - 2028 年以後：全部隨機生成（英文名＋台灣譯名風格中文名）。
 * - 每名新秀：32 項真實能力值（位置先驗＋原型傾向＋亂數＋身體素質因子，
 *   再整體平移對準目標 Overall）、隱藏潛力上限、固定球探偏差、曝光度、
 *   Combine（與身體素質因子連動）、學院／海外統計（×對手強度係數）、
 *   隱藏特質（階段 7 才用）、球探報告（依估計值自動產生）。
 * - 能力值可餵進現有模擬：prospectToPlayer 把真實值轉成完整 Player
 *   （32 項皆在 0–99、tendencies 以 computeTendencies 補齊，overallSource 'estimated'）。
 *
 * 合理性目標（見 BALANCE.draft；實測聯盟分布：名單球員 Overall 中位數 76、
 * 前 150 名門檻 79、輪替帶 68–75）：狀元平均 73（大多輪替、約 11% 直接先發、
 * 約 1% 首年進前 150 名）；首輪後段與次輪平均 60–66，低於聯盟平均、須靠成長。
 * 選秀班強弱：每屆抽 classStrength（常態 1.0±0.10，夾 [0.75, 1.30]），
 * 以 OVR 點數平移全班（弱年約 −2～−3、強年約 ＋2～＋3）。
 */
import { BALANCE } from '../config.ts';
import type { DraftProspect, Player, Position, ProspectArchetype, ProspectTrait, Ratings } from '../types.ts';
import { computeOverall, computeTendencies, POSITION_PRIOR } from './ratings.ts';
import { type Rng } from './rng.ts';
import { defaultScoutState, estimateProspect, potentialRangeFromScoutSnapshot, RATING_KEYS } from './scouting.ts';
import { DRAFT_2027_REAL, type RealProspectSeed } from './draftData2027.ts';
import { roundTo } from './format.ts';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------------ 原型
interface ArchetypeProfile {
  /** 各位置出現權重（未列者為 0） */
  positions: Partial<Record<Position, number>>;
  /** 相對位置先驗的加減分（未列者為 0） */
  deltas: Partial<Record<keyof Ratings, number>>;
  /** 場均得分傾向（ppg 生成用） */
  ppgAdj: number;
  /** 場均助攻傾向 */
  apgAdj: number;
  /** 場均籃板傾向 */
  rpgAdj: number;
}

export const ARCHETYPE_PROFILES: Record<Exclude<ProspectArchetype, 'unknown'>, ArchetypeProfile> = {
  threeAndDWing: {
    positions: { SF: 0.55, SG: 0.3, PF: 0.15 },
    deltas: { threePoint: 8, perimeterDefense: 7, lateralQuickness: 6, steal: 4, midRange: 3, speed: 3, vertical: 3, ballHandle: -3, postControl: -5, passingVision: -2 },
    ppgAdj: 1, apgAdj: 0, rpgAdj: 0.5,
  },
  stretchBig: {
    positions: { PF: 0.55, C: 0.45 },
    deltas: { threePoint: 10, closeShot: 4, midRange: 5, freeThrow: 3, strength: 2, interiorDefense: -2, block: -2, speed: -3 },
    ppgAdj: 1.5, apgAdj: 0, rpgAdj: 1,
  },
  ballHandler: {
    positions: { PG: 0.85, SG: 0.15 },
    deltas: { ballHandle: 9, passingAccuracy: 8, passingVision: 8, passingIQ: 7, speedWithBall: 7, speed: 4, layup: 3, strength: -4, block: -6, offensiveRebound: -5 },
    ppgAdj: 1, apgAdj: 2.5, rpgAdj: -0.5,
  },
  rimProtector: {
    positions: { C: 0.9, PF: 0.1 },
    deltas: { block: 10, interiorDefense: 8, standingDunk: 6, defensiveRebound: 6, strength: 4, vertical: 3, threePoint: -8, midRange: -6, ballHandle: -8, freeThrow: -4 },
    ppgAdj: -1, apgAdj: -0.5, rpgAdj: 2,
  },
  scoringGuard: {
    positions: { SG: 0.6, PG: 0.4 },
    deltas: { closeShot: 6, midRange: 7, threePoint: 5, layup: 6, drivingDunk: 5, freeThrow: 4, ballHandle: 4, perimeterDefense: -3, interiorDefense: -4, block: -4 },
    ppgAdj: 3, apgAdj: 0.5, rpgAdj: -0.5,
  },
  playmakingWing: {
    positions: { SF: 0.7, SG: 0.15, PF: 0.15 },
    deltas: { passingVision: 7, passingAccuracy: 6, passingIQ: 6, ballHandle: 5, threePoint: 4, closeShot: 3, strength: -2, block: -3 },
    ppgAdj: 1, apgAdj: 1.5, rpgAdj: 0.5,
  },
  energyBig: {
    positions: { PF: 0.5, C: 0.5 },
    deltas: { offensiveRebound: 8, defensiveRebound: 5, hustle: 7, stamina: 5, standingDunk: 5, strength: 4, vertical: 3, threePoint: -7, midRange: -4, freeThrow: -3 },
    ppgAdj: 0, apgAdj: -0.5, rpgAdj: 2.5,
  },
  shooter: {
    positions: { SG: 0.55, SF: 0.35, PG: 0.1 },
    deltas: { threePoint: 10, freeThrow: 6, midRange: 6, offensiveConsistency: 5, closeShot: 3, speed: 2, strength: -4, block: -5, interiorDefense: -4 },
    ppgAdj: 1.5, apgAdj: 0, rpgAdj: -0.5,
  },
  twoWayGuard: {
    positions: { PG: 0.45, SG: 0.45, SF: 0.1 },
    deltas: { perimeterDefense: 8, steal: 6, lateralQuickness: 6, threePoint: 5, speed: 4, ballHandle: 3, postControl: -4, block: -3 },
    ppgAdj: 1, apgAdj: 0.5, rpgAdj: 0,
  },
};

const ARCHETYPE_WEIGHTS: Array<[Exclude<ProspectArchetype, 'unknown'>, number]> = [
  ['threeAndDWing', 0.18], ['stretchBig', 0.12], ['ballHandler', 0.12], ['rimProtector', 0.1],
  ['scoringGuard', 0.13], ['playmakingWing', 0.1], ['energyBig', 0.1], ['shooter', 0.08], ['twoWayGuard', 0.07],
];

/** 依位置的身高／體重範圍（沿用 freeAgency.ts GEN_PHYSIQUE 的同一區間）。 */
export const PHYSIQUE: Record<Position, { height: [number, number]; weight: [number, number] }> = {
  PG: { height: [183, 196], weight: [79, 95] },
  SG: { height: [193, 201], weight: [88, 102] },
  SF: { height: [198, 208], weight: [95, 110] },
  PF: { height: [203, 211], weight: [102, 118] },
  C: { height: [208, 218], weight: [108, 125] },
};

// ------------------------------------------------------------------ 姓名
const FIRST_NAMES = [
  'Jaylen', 'Marcus', 'Darius', 'Chris', 'Andre', 'Devon', 'Malik', 'Terrence',
  'Jordan', 'Kevin', 'Anthony', 'Isaiah', 'Brandon', 'Caleb', 'Derek', 'Elijah',
  'Jalen', 'Tyrese', 'Desmond', 'Austin', 'Cole', 'Jaden', 'Quentin', 'Tariq',
  'Malachi', 'Dante', 'Rashad', 'Keon', 'Marquis', 'DeAndre', 'Xavier', 'Noah',
  'Cameron', 'Tristan', 'Ethan', 'Liam', 'Mason', 'Logan', 'Owen', 'Julian',
];
const LAST_NAMES = [
  'Johnson', 'Williams', 'Brown', 'Davis', 'Miller', 'Wilson', 'Moore', 'Taylor',
  'Anderson', 'Thomas', 'Jackson', 'White', 'Harris', 'Martin', 'Thompson', 'Garcia',
  'Robinson', 'Clark', 'Lewis', 'Walker', 'Hall', 'Allen', 'Young', 'King',
  'Wright', 'Scott', 'Green', 'Adams', 'Baker', 'Nelson', 'Carter', 'Mitchell',
  'Brooks', 'Reed', 'Cook', 'Morgan', 'Bell', 'Murphy', 'Bailey', 'Rivera',
];
const FIRST_NAMES_ZH: Record<string, string> = {
  Jaylen: '傑倫', Marcus: '馬可仕', Darius: '達瑞斯', Chris: '克里斯', Andre: '安德烈',
  Devon: '戴文', Malik: '馬利克', Terrence: '泰倫斯', Jordan: '喬丹', Kevin: '凱文',
  Anthony: '安東尼', Isaiah: '以賽亞', Brandon: '布蘭登', Caleb: '凱勒布', Derek: '德瑞克',
  Elijah: '以利亞', Jalen: '傑倫', Tyrese: '泰瑞斯', Desmond: '德斯蒙德', Austin: '奧斯汀',
  Cole: '柯爾', Jaden: '傑登', Quentin: '昆汀', Tariq: '塔里克', Malachi: '馬拉基',
  Dante: '但丁', Rashad: '拉沙德', Keon: '基昂', Marquis: '馬奎斯', DeAndre: '迪安德瑞',
  Xavier: '澤維爾', Noah: '諾亞', Cameron: '卡麥隆', Tristan: '崔斯坦', Ethan: '伊森',
  Liam: '利亞姆', Mason: '梅森', Logan: '洛根', Owen: '歐文', Julian: '朱利安',
};
const LAST_NAMES_ZH: Record<string, string> = {
  Johnson: '強森', Williams: '威廉斯', Brown: '布朗', Davis: '戴維斯', Miller: '米勒',
  Wilson: '威爾森', Moore: '摩爾', Taylor: '泰勒', Anderson: '安德森', Thomas: '湯瑪斯',
  Jackson: '傑克森', White: '懷特', Harris: '哈里斯', Martin: '馬丁', Thompson: '湯普森',
  Garcia: '賈西亞', Robinson: '羅賓森', Clark: '克拉克', Lewis: '路易斯', Walker: '沃克',
  Hall: '霍爾', Allen: '艾倫', Young: '楊', King: '金恩', Wright: '萊特',
  Scott: '史考特', Green: '格林', Adams: '亞當斯', Baker: '貝克', Nelson: '尼爾森',
  Carter: '卡特', Mitchell: '米契爾', Brooks: '布魯克斯', Reed: '里德', Cook: '庫克',
  Morgan: '摩根', Bell: '貝爾', Murphy: '墨菲', Bailey: '貝利', Rivera: '里維拉',
};
/** 海外新秀的國際姓名（名／姓分開抽，中文名沿用英文音譯對照、無對照者用原文）。 */
const INTL_FIRST_NAMES = ['Luka', 'Nikola', 'Mateo', 'Jonas', 'Rasmus', 'Santi', 'Hugo', 'Theo', 'Elias', 'Andrej', 'Zoran', 'Pavel', 'Tomas', 'Dario', 'Filip', 'Aleksej', 'Noa', 'Leo', 'Max', 'Emil', 'Ousmane', 'Moussa', 'Yannick', 'Rafael', 'Diego'];
const INTL_LAST_NAMES = ['Petrovic', 'Novak', 'Horvat', 'Kovacs', 'Silva', 'Costa', 'Diallo', 'Ndiaye', 'Traore', 'Mensah', 'Okafor', 'Adeyemi', 'Bergstrom', 'Lindqvist', 'Kovac', 'Markovic', 'Jankovic', 'Fernandez', 'Rossi', 'Bianchi', 'Weber', 'Fischer', 'Nagy', 'Szabo', 'Diallo'];
const INTL_COUNTRIES = ['France', 'Spain', 'Germany', 'Italy', 'Lithuania', 'Serbia', 'Croatia', 'Australia', 'Canada', 'Brazil', 'Senegal', 'Nigeria', 'Turkey', 'Greece', 'Slovenia', 'Latvia'];

const COLLEGES = [
  'Duke', 'North Carolina', 'Kentucky', 'Kansas', 'UCLA', 'Michigan', 'Michigan State',
  'Arizona', 'Gonzaga', 'Villanova', 'UConn', 'Florida', 'Purdue', 'Houston', 'Tennessee',
  'Auburn', 'Alabama', 'Texas', 'Baylor', 'Iowa State', 'Creighton', 'Marquette',
  'Wisconsin', 'Illinois', 'Ohio State', 'Indiana', 'Maryland', 'USC', 'Oregon',
  'Colorado', 'Arkansas', 'LSU', 'Georgia', 'Notre Dame', 'Syracuse', 'Miami',
  'Virginia', 'Clemson', 'Pittsburgh', 'Xavier', 'Providence', 'Seton Hall',
  'TCU', 'Texas Tech', 'Kansas State', 'Oklahoma', 'West Virginia', 'Cincinnati',
  'San Diego State', 'Utah State', 'Memphis', 'BYU', 'Saint Mary\'s', 'Dayton',
  'VCU', 'Wake Forest', 'Georgetown', "St. John's", 'Butler', 'Marquette',
];
const OVERSEAS_TEAMS: Array<{ team: string; strength: number }> = [
  { team: 'Real Madrid', strength: 0.95 }, { team: 'FC Barcelona', strength: 0.95 },
  { team: 'Baskonia', strength: 0.95 }, { team: 'Partizan', strength: 0.95 },
  { team: 'Olympiacos', strength: 0.95 }, { team: 'Fenerbahce', strength: 0.95 },
  { team: 'Anadolu Efes', strength: 0.95 }, { team: 'Maccabi Tel Aviv', strength: 0.9 },
  { team: 'AS Monaco', strength: 0.9 }, { team: 'Bayern Munich', strength: 0.9 },
  { team: 'Zalgiris', strength: 0.9 }, { team: 'Mega Basket', strength: 0.8 },
  { team: 'Cedevita Olimpija', strength: 0.8 }, { team: 'Nanterre', strength: 0.8 },
  { team: 'Trento', strength: 0.8 }, { team: 'SE Melbourne', strength: 0.9 },
  { team: 'Perth Wildcats', strength: 0.9 }, { team: 'Sydney Kings', strength: 0.9 },
  { team: 'Melbourne United', strength: 0.9 }, { team: 'Adelaide 36ers', strength: 0.9 },
  { team: 'Ratiopharm Ulm', strength: 0.8 }, { team: 'Paris Basketball', strength: 0.8 },
  { team: 'London Lions', strength: 0.8 }, { team: 'Cholet', strength: 0.8 },
];
const HIGH_SCHOOLS = [
  'Montverde Academy', 'IMG Academy', 'Oak Hill Academy', 'Link Academy',
  'AZ Compass Prep', 'Prolific Prep', 'Sunrise Christian', 'Wasatch Academy',
  'La Lumiere', 'Brewster Academy', 'Overtime Elite', 'NBA Academy Africa',
  'NBA Academy Latin America', 'Veritas Academy', 'Dynamic Prep', 'Combine Academy',
];
const G_LEAGUE_TEAMS = [
  'Santa Cruz Warriors', 'South Bay Lakers', 'Rio Grande Valley Vipers', 'Stockton Kings',
  'Maine Celtics', 'Capital City Go-Go', 'Grand Rapids Gold', 'Motor City Cruise',
  'Wisconsin Herd', 'Iowa Wolves', 'Sioux Falls Skyforce', 'Oklahoma City Blue',
  'Texas Legends', 'Austin Spurs', 'Memphis Hustle', 'Birmingham Squadron',
  'Greensboro Swarm', 'Long Island Nets', 'Westchester Knicks', 'Delaware Blue Coats',
  'Raptors 905', 'Windy City Bulls', 'Cleveland Charge', 'Fort Wayne Mad Ants',
  'Salt Lake City Stars', 'Rip City Remix', 'College Park Skyhawks',
];

// ------------------------------------------------------------------ 工具
function weightedPick<T>(rng: Rng, entries: ReadonlyArray<readonly [T, number]>): T {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let roll = rng.next() * total;
  for (const [v, w] of entries) {
    roll -= w;
    if (roll <= 0) return v;
  }
  return entries[entries.length - 1][0];
}

function pickBand<T extends { maxPick: number }>(bands: readonly T[], pick: number): T {
  for (const b of bands) if (pick <= b.maxPick) return b;
  return bands[bands.length - 1];
}

/** 選秀班強度：常態分布（見 BALANCE.draft），四捨五入到小數 2 位。 */
export function drawClassStrength(rng: Rng): number {
  const d = BALANCE.draft;
  return Math.round(clamp(rng.normal(d.classStrengthMean, d.classStrengthSd), d.classStrengthMin, d.classStrengthMax) * 100) / 100;
}

/** 強度標籤：≥1.12 強年、≤0.88 弱年、其餘普通年。 */
export function classStrengthLabel(strength: number): string {
  if (strength >= 1.12) return '強年';
  if (strength <= 0.88) return '弱年';
  return '普通年';
}

/** 依預測順位與班級強度，抽目標真實 Overall 與潛力上限。 */
export function targetForPick(
  rng: Rng,
  pick: number,
  classStrength: number,
): { targetOverall: number; targetCeiling: number } {
  const d = BALANCE.draft;
  const ovrBand = pickBand(d.overallByPickBand, pick);
  const ceilBand = pickBand(d.ceilingByPickBand, pick);
  const ovrShift = Math.round((classStrength - 1) * d.classStrengthOvrPerUnit);
  const ceilShift = Math.round((classStrength - 1) * d.classStrengthCeilingPerUnit);
  const targetOverall = clamp(Math.round(rng.normal(ovrBand.mean, ovrBand.sd)) + ovrShift, d.trueOverallMin, d.trueOverallMax);
  const targetCeiling = clamp(
    Math.round(rng.normal(ceilBand.mean, ceilBand.sd)) + ceilShift,
    targetOverall + d.ceilingMinGap, d.ceilingMax,
  );
  return { targetOverall, targetCeiling };
}

/**
 * 能力值生成：位置先驗＋原型傾向＋每項常態亂數（sd 3）＋身體素質因子，
 * 再整體平移對準目標 Overall（最多 4 輪，收斂到 ±1 以內）。
 * 回傳 ratings 與身體素質因子 ath（Combine 與身體能力皆由此推導，見 buildCombine）。
 */
export function buildRatings(
  position: Position,
  archetype: Exclude<ProspectArchetype, 'unknown'>,
  targetOverall: number,
  rng: Rng,
): { ratings: Ratings; athleticism: number } {
  const prior = POSITION_PRIOR[position];
  const profile = ARCHETYPE_PROFILES[archetype];
  const ath = clamp(rng.normal(0, 1), -2, 2);
  const ratings = {} as Ratings;
  const athleticBoost: Partial<Record<keyof Ratings, number>> = {
    speed: ath * 4, acceleration: ath * 4, vertical: ath * 5, strength: ath * 2,
    stamina: ath * 2, drivingDunk: ath * 3, lateralQuickness: ath * 3, speedWithBall: ath * 3,
  };
  for (const k of RATING_KEYS) {
    const base = prior[k] ?? 65;
    ratings[k] = clamp(Math.round(base + (profile.deltas[k] ?? 0) + (athleticBoost[k] ?? 0) + rng.normal(0, 3)), 25, 99);
  }
  // 整體平移對準目標 Overall（computeOverall 的校準斜率約 1.0–1.4，阻尼 0.7 收斂）。
  for (let i = 0; i < 4; i++) {
    const cur = computeOverall(position, ratings);
    const delta = targetOverall - cur;
    if (Math.abs(delta) < 0.5) break;
    for (const k of RATING_KEYS) {
      ratings[k] = clamp(Math.round(ratings[k] + delta * 0.7), 25, 99);
    }
  }
  // 階段 7 收尾（2026-12-09）：耐久不跟著整體平移被拖低——低順位新秀的
  // 目標 Overall 約 60，平移會把 durability 一起壓到 58 左右（新鮮選秀班
  // 均值 58.1、93.1% ≤65，遠低於真實名單 68.2），是晚季傷病率偏高的推手
  // 之一。durability 不計入 Overall（見 ratings.ts RATING_CATEGORIES），
  // 下限不影響目標 Overall 校準。
  ratings.durability = Math.max(ratings.durability, BALANCE.injury.generatedDurabilityFloor);
  return { ratings, athleticism: ath };
}

/**
 * Combine 數據：與身體素質因子 ath 及對應能力值連動（同一底層因子推導，
 * 不是各自獨立亂數）——彈跳高者速度／爆發力能力值也高。
 */
export function buildCombine(ratings: Ratings, athleticism: number, rng: Rng): DraftProspect['combine'] {
  return {
    verticalCm: clamp(Math.round(55 + (ratings.vertical - 60) * 0.9 + athleticism * 4 + rng.normal(0, 3)), 50, 105),
    // 體測秒數取 2 位小數：roundTo 單次整數除法（見 format.ts），
    // 舊寫法 round1(x * 10) / 10 會產出 11.709999999999999 這類浮點殘值。
    sprintSec: roundTo(clamp(3.5 - (ratings.speed - 70) * 0.008 - athleticism * 0.05 + rng.normal(0, 0.05), 2.9, 3.6), 2),
    agilitySec: roundTo(clamp(11.5 - (ratings.lateralQuickness - 70) * 0.02 - athleticism * 0.1 + rng.normal(0, 0.15), 10.0, 12.5), 2),
    benchReps: clamp(Math.round((ratings.strength - 50) * 0.35 + rng.normal(0, 2)), 0, 25),
    bodyFatPct: roundTo(clamp((ratings.strength >= 75 ? 10 : 7) + rng.normal(0, 1.5), 4, 16), 2),
  };
}

/** 學院／海外統計：由目標能力值＋原型反推（ppg／rpg／apg 皆與能力掛鉤，非獨立亂數）。 */
export function buildCollegeStats(
  position: Position,
  archetype: Exclude<ProspectArchetype, 'unknown'>,
  ratings: Ratings,
  targetOverall: number,
  opponentStrength: number,
  rng: Rng,
): NonNullable<DraftProspect['collegeStats']> {
  const profile = ARCHETYPE_PROFILES[archetype];
  const posRpgBase: Record<Position, number> = { PG: 3, SG: 3.5, SF: 5, PF: 6.5, C: 8 };
  const posFgBase: Record<Position, number> = { PG: 0.44, SG: 0.45, SF: 0.46, PF: 0.5, C: 0.55 };
  const ppg = clamp((targetOverall - 55) * 0.85 + profile.ppgAdj + rng.normal(0, 2.5), 2, 28);
  const rpg = clamp(posRpgBase[position] * (0.7 + (targetOverall - 59) / 40) + profile.rpgAdj + rng.normal(0, 1.2), 0.5, 13);
  const apg = clamp(1.5 + profile.apgAdj + rng.normal(0, 1), 0.2, 8);
  const fgPct = clamp(posFgBase[position] + (ratings.threePoint - 65) * 0.0005 + rng.normal(0, 0.02), 0.35, 0.62);
  const threePct = clamp(0.3 + (ratings.threePoint - 60) * 0.002 + rng.normal(0, 0.02), 0.22, 0.45);
  return {
    // 場均取 2 位小數：roundTo 單次整數除法（見 format.ts），
    // 舊寫法 round1(x * 10) / 10 會產出 15.680000000000001 這類浮點殘值。
    ppg: roundTo(ppg, 2),
    rpg: roundTo(rpg, 2),
    apg: roundTo(apg, 2),
    fgPct: Math.round(fgPct * 1000) / 1000,
    threePct: Math.round(threePct * 1000) / 1000,
    opponentStrength,
  };
}

/** 隱藏特質（只存起來，階段 7 才用）：成長曲線三選一＋獨立特質。 */
export function buildHiddenTraits(rng: Rng): ProspectTrait[] {
  const traits: ProspectTrait[] = [];
  const curve = rng.next();
  traits.push(curve < 0.25 ? 'earlyBloomer' : curve < 0.5 ? 'lateBloomer' : 'steady');
  if (rng.chance(0.25)) traits.push('highMotor');
  if (rng.chance(0.12)) traits.push('injuryProne');
  if (rng.chance(0.25)) traits.push('highBbiqGrowth');
  else if (rng.chance(0.12)) traits.push('lowBbiqGrowth');
  const work = rng.next();
  if (work < 0.3) traits.push('highWorkEthic');
  else if (work < 0.4) traits.push('lowWorkEthic');
  return traits;
}

/** 曝光度：來源為底（大學高、海外中、高中低），預測順位越前越高。 */
export function exposureFor(source: DraftProspect['source'], projectedPick: number | null, rng: Rng): number {
  const base: Record<DraftProspect['source'], number> = { college: 0.75, overseas: 0.5, highSchool: 0.3, gLeague: 0.5 };
  let v = base[source];
  if (projectedPick != null) {
    if (projectedPick <= 14) v += 0.15;
    else if (projectedPick <= 30) v += 0.05;
    else v -= 0.05;
  }
  return clamp(roundTo(v + rng.normal(0, 0.08), 2), 0.15, 0.98);
}

/** 球探報告：依估計值（非真實值）自動產生優勢／弱點／風險標籤。 */
export function buildScoutReport(
  estimatedRatings: Ratings,
  traits: ProspectTrait[],
  exposure: number,
  age: number,
): DraftProspect['scoutReport'] {
  const r = estimatedRatings;
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  if (r.threePoint >= 78) strengths.push('外線投射穩定');
  if (r.perimeterDefense >= 78) strengths.push('外線防守紮實');
  if (r.ballHandle >= 78) strengths.push('持球能力出色');
  if (r.passingVision >= 78) strengths.push('組織視野佳');
  if (r.block >= 78) strengths.push('護框能力強');
  if (r.vertical >= 80) strengths.push('爆發力出色');
  if (r.offensiveRebound >= 78) strengths.push('進攻籃板積極');
  if (r.speed >= 80) strengths.push('速度快、轉換威脅大');
  if (strengths.length === 0) strengths.push('基本功紮實、無明顯短板');
  if (r.threePoint <= 60) weaknesses.push('外線投射不穩');
  if (r.freeThrow <= 65) weaknesses.push('罰球不穩');
  if (r.passingVision <= 60) weaknesses.push('組織視野有限');
  if (r.strength <= 60) weaknesses.push('對抗性不足');
  if (r.durability <= 60) weaknesses.push('耐用度存疑');
  if (r.perimeterDefense <= 60) weaknesses.push('外線防守待加強');
  if (r.interiorDefense <= 60) weaknesses.push('禁區防守待加強');
  if (weaknesses.length === 0) weaknesses.push('尚無明顯弱點');
  const riskTags: string[] = [];
  if (traits.includes('injuryProne')) riskTags.push('傷病史疑慮');
  if (traits.includes('lowWorkEthic')) riskTags.push('工作態度存疑');
  if (traits.includes('lateBloomer')) riskTags.push('晚熟型，短期即戰力有限');
  if (exposure < 0.35) riskTags.push('樣本小，評估不確定性高');
  if (age >= 22) riskTags.push('年齡偏大，上限有限');
  return { strengths, weaknesses, riskTags };
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function pickSource(rng: Rng): DraftProspect['source'] {
  const m = BALANCE.draft.sourceMix;
  const roll = rng.next();
  if (roll < m.college) return 'college';
  if (roll < m.college + m.overseas) return 'overseas';
  if (roll < m.college + m.overseas + m.highSchool) return 'highSchool';
  return 'gLeague';
}

function pickArchetype(rng: Rng): Exclude<ProspectArchetype, 'unknown'> {
  return weightedPick(rng, ARCHETYPE_WEIGHTS);
}

function pickPositionForArchetype(rng: Rng, archetype: Exclude<ProspectArchetype, 'unknown'>): Position {
  const entries = Object.entries(ARCHETYPE_PROFILES[archetype].positions) as Array<[Position, number]>;
  return weightedPick(rng, entries);
}

/**
 * 新秀姓名去重登記（階段 6 修正回合）：
 * 生成的新秀不得與現役真實球員同名——舊版只在「本屆班內」以英文全名去重，
 * 實測 20 屆隨機班仍有 17 人英文撞現役、26 人中文撞現役（如 Jalen Brown：
 * 英文與 Jaylen Brown 不同、中文同為「傑倫·布朗」；Jalen／Jaylen 皆譯「傑倫」）。
 * 故比對同時看英文全名與中文全名（皆正規化：英文小寫＋去句點＋壓空白；
 * 中文去「·」與空白），且登記來源包含：本屆已生成者、呼叫端傳入的既有球員
 * （runDraftPhase 傳 league.players：現役＋自由球員＋G League＋歷屆新秀皆在內）。
 */
export interface BlockedProspectName {
  name: string;
  nameZh?: string | null;
}

export function normalizeProspectName(name: string): string {
  return name.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
}

export function normalizeProspectNameZh(nameZh: string): string {
  return nameZh.trim().replace(/[·\s]/g, '').toLowerCase();
}

export interface NameRegistry {
  names: Set<string>;
  namesZh: Set<string>;
}

export function createNameRegistry(blocked: ReadonlyArray<BlockedProspectName> = []): NameRegistry {
  const registry: NameRegistry = { names: new Set<string>(), namesZh: new Set<string>() };
  for (const b of blocked) addProspectName(registry, b.name, b.nameZh ?? null);
  return registry;
}

export function addProspectName(registry: NameRegistry, name: string, nameZh: string | null): void {
  registry.names.add(normalizeProspectName(name));
  if (nameZh) registry.namesZh.add(normalizeProspectNameZh(nameZh));
}

export function isProspectNameTaken(registry: NameRegistry, name: string, nameZh: string | null): boolean {
  if (registry.names.has(normalizeProspectName(name))) return true;
  return nameZh ? registry.namesZh.has(normalizeProspectNameZh(nameZh)) : false;
}

function pickName(rng: Rng, source: DraftProspect['source'], registry: NameRegistry): { name: string; nameZh: string } {
  const intl = source === 'overseas';
  const tryName = (first: string, last: string, suffix = ''): { name: string; nameZh: string } | null => {
    const name = suffix ? `${first} ${last} ${suffix}` : `${first} ${last}`;
    const firstZh = FIRST_NAMES_ZH[first] ?? first;
    const lastZh = LAST_NAMES_ZH[last] ?? last;
    const nameZh = suffix === 'Jr.' ? `小${firstZh}·${lastZh}` : `${firstZh}·${lastZh}`;
    if (isProspectNameTaken(registry, name, nameZh)) return null;
    addProspectName(registry, name, nameZh);
    return { name, nameZh };
  };
  for (let attempt = 0; attempt < 200; attempt++) {
    const first = intl ? rng.pick(INTL_FIRST_NAMES) : rng.pick(FIRST_NAMES);
    const last = intl ? rng.pick(INTL_LAST_NAMES) : rng.pick(LAST_NAMES);
    const got = tryName(first, last);
    if (got) return got;
  }
  // 後備：加後綴再抽（Jr.／II／III；中文 Jr. 前加「小」以區分父子同名）
  for (const suffix of ['Jr.', 'II', 'III']) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const first = intl ? rng.pick(INTL_FIRST_NAMES) : rng.pick(FIRST_NAMES);
      const last = intl ? rng.pick(INTL_LAST_NAMES) : rng.pick(LAST_NAMES);
      const got = tryName(first, last, suffix);
      if (got) return got;
    }
  }
  // 理論上到不了：名池 40×40＝1600 組、班內＋既有至多數百人；走到此處表示名池耗盡
  throw new Error('新秀姓名池已耗盡（中英文皆撞名），無法生成不重複姓名');
}

function ageFor(source: DraftProspect['source'], projectedPick: number | null, rng: Rng): number {
  const [lo, hi] = BALANCE.draft.ageRange[source];
  if (source === 'college' && projectedPick != null) {
    // 前段多為大一／大二，後段年級較雜
    const frProb = projectedPick <= 14 ? 0.55 : 0.3;
    const roll = rng.next();
    if (roll < frProb) return rng.nextInt(18, 19);
    if (roll < frProb + 0.3) return rng.nextInt(19, 20);
    if (roll < frProb + 0.55) return rng.nextInt(20, 21);
    return rng.nextInt(21, 23);
  }
  return rng.nextInt(lo, hi);
}

function sourceTeamFor(source: DraftProspect['source'], rng: Rng): { team: string; strength: number } {
  switch (source) {
    case 'college': return { team: rng.pick(COLLEGES), strength: BALANCE.draft.opponentStrength.college };
    case 'overseas': {
      const t = rng.pick(OVERSEAS_TEAMS);
      return { team: t.team, strength: t.strength };
    }
    case 'highSchool': return { team: rng.pick(HIGH_SCHOOLS), strength: BALANCE.draft.opponentStrength.highSchool };
    case 'gLeague': return { team: rng.pick(G_LEAGUE_TEAMS), strength: BALANCE.draft.opponentStrength.gLeague };
  }
}

/** 從目標能力值／上限、身體、來源等共通輸入組裝 DraftProspect（含球探快照）。 */
function assembleProspect(
  base: {
    id: string; name: string; nameZh: string; position: Position; secondaryPositions: Position[];
    age: number; heightCm: number; weightKg: number; nationality: string;
    source: DraftProspect['source']; sourceTeam: string; archetype: Exclude<ProspectArchetype, 'unknown'>;
    draftYear: number; projectedPick: number | null; dataSource: 'real' | 'estimated';
  },
  targetOverall: number,
  targetCeiling: number,
  opponentStrength: number,
  collegeStatsOverride: { ppg: number; rpg: number; apg: number } | null,
  rng: Rng,
): DraftProspect {
  const { ratings, athleticism } = buildRatings(base.position, base.archetype, targetOverall, rng);
  // 能力值定稿後再鎖潛力上限：至少比真實 Overall 高 ceilingMinGap（buildRatings
  // 收斂誤差可能讓真實 Overall 比目標高 1 分，直接沿用目標上限會破此保證）。
  const settledOverall = computeOverall(base.position, ratings);
  const ceiling = Math.max(targetCeiling, settledOverall + BALANCE.draft.ceilingMinGap);
  const combine = buildCombine(ratings, athleticism, rng);
  const stats = collegeStatsOverride
    ? {
        ppg: collegeStatsOverride.ppg, rpg: collegeStatsOverride.rpg, apg: collegeStatsOverride.apg,
        fgPct: clamp(0.44 + (ratings.threePoint - 65) * 0.0005 + rng.normal(0, 0.02), 0.35, 0.62),
        threePct: clamp(0.3 + (ratings.threePoint - 60) * 0.002 + rng.normal(0, 0.02), 0.22, 0.45),
        opponentStrength,
      }
    : buildCollegeStats(base.position, base.archetype, ratings, targetOverall, opponentStrength, rng);
  const traits = buildHiddenTraits(rng);
  const exposure = exposureFor(base.source, base.projectedPick, rng);
  const d = BALANCE.draft;
  const scoutBias = roundTo(clamp(rng.normal(0, d.scout.biasSd), -d.scout.biasMax, d.scout.biasMax), 2);
  const wingspanCm = base.heightCm + rng.nextInt(2, 12);
  const standingReachCm = Math.round(base.heightCm * 1.33 + rng.normal(0, 3));
  const prospect: DraftProspect = {
    id: base.id,
    name: base.name, nameZh: base.nameZh,
    position: base.position, secondaryPositions: base.secondaryPositions,
    age: base.age, heightCm: base.heightCm, weightKg: base.weightKg,
    wingspanCm, standingReachCm,
    nationality: base.nationality,
    source: base.source, sourceTeam: base.sourceTeam, archetype: base.archetype,
    dataSource: base.dataSource,
    trueRatings: ratings,
    truePotentialCeiling: ceiling,
    // 快照先填佔位，下方以預設球探狀態的估計值覆寫
    scoutedRatings: ratings,
    scoutError: 0,
    scoutedPotential: targetCeiling,
    scoutBias,
    exposure,
    combine,
    collegeStats: stats,
    hiddenTraits: traits,
    scoutReport: { strengths: [], weaknesses: [], riskTags: [] },
    draftYear: base.draftYear, projectedPick: base.projectedPick,
    draftedByTeamId: null, draftedPick: null,
  };
  // 生成時快照：以預設球探狀態（C 級、無重點觀察、選秀日 240 天前）估算
  const est = estimateProspect(prospect, {
    bias: scoutBias, seedKey: `player:${prospect.id}`,
    grade: defaultScoutState().grade, daysToDraft: defaultScoutState().daysToDraft, focused: false,
  });
  prospect.scoutedRatings = est.ratings;
  prospect.scoutError = roundTo(est.halfWidth, 2);
  prospect.scoutedPotential = est.potential;
  prospect.scoutReport = buildScoutReport(est.ratings, traits, exposure, base.age);
  return prospect;
}

/** 隨機生成一名新秀（slot 為生成序，用於目標 band；projectedPick 由呼叫端事後指派）。
 * registry 為本屆＋既有球員的姓名登記（中英文皆查，見 pickName 上方註解）。 */
export function generateRandomProspect(
  rng: Rng,
  draftYear: number,
  slot: number,
  classStrength: number,
  registry: NameRegistry,
): DraftProspect {
  const source = pickSource(rng);
  const archetype = pickArchetype(rng);
  const position = pickPositionForArchetype(rng, archetype);
  const { name, nameZh } = pickName(rng, source, registry);
  const { targetOverall, targetCeiling } = targetForPick(rng, slot, classStrength);
  const { team: sourceTeam, strength } = sourceTeamFor(source, rng);
  const age = ageFor(source, slot, rng);
  const physique = PHYSIQUE[position];
  const heightCm = rng.nextInt(physique.height[0], physique.height[1]);
  const weightKg = rng.nextInt(physique.weight[0], physique.weight[1]);
  const secondaryPositions: Position[] = [];
  // 副位置：依原型相鄰位置，50% 機率帶一個
  const neighbor: Partial<Record<Position, Position>> = { PG: 'SG', SG: 'SF', SF: 'PF', PF: 'C', C: 'PF' };
  if (rng.chance(0.5) && neighbor[position]) secondaryPositions.push(neighbor[position]!);
  return assembleProspect(
    {
      id: `draft-${draftYear}-gen-${slot}`,
      name, nameZh, position, secondaryPositions,
      age, heightCm, weightKg,
      nationality: source === 'overseas' ? rng.pick(INTL_COUNTRIES) : 'USA',
      source, sourceTeam, archetype, draftYear,
      projectedPick: slot <= BALANCE.draft.picksPerDraft ? slot : null,
      dataSource: 'estimated',
    },
    targetOverall, targetCeiling, strength, null, rng,
  );
}

/** 由真實預測名單生成一名新秀（名字／位置／來源為真實，其餘估算）。
 * 真實名單的名字是事實、不更名；呼叫端須先確認其與既有球員無撞名
 * （2027 實測：60 人與現役 585 人中英文皆無撞名，見 tests/draft-prospects.test.ts）。 */
export function generateRealProspect(seed: RealProspectSeed, rng: Rng, classStrength: number): DraftProspect {
  const { targetOverall, targetCeiling } = targetForPick(rng, seed.projectedPick, classStrength);
  const physique = PHYSIQUE[seed.position];
  const heightCm = seed.heightCm ?? rng.nextInt(physique.height[0], physique.height[1]);
  const weightKg = seed.weightKg ?? rng.nextInt(physique.weight[0], physique.weight[1]);
  let opponentStrength = BALANCE.draft.opponentStrength.college;
  if (seed.source === 'overseas') {
    if (seed.sourceTeam === 'Baskonia') opponentStrength = BALANCE.draft.opponentStrength.overseasEuroLeague;
    else if (seed.sourceTeam === 'SE Melbourne') opponentStrength = BALANCE.draft.opponentStrength.overseasNbl;
    else opponentStrength = BALANCE.draft.opponentStrength.overseasOther;
  }
  return assembleProspect(
    {
      id: `draft-2027-${slugify(seed.name)}`,
      name: seed.name, nameZh: seed.nameZh,
      position: seed.position, secondaryPositions: seed.secondaryPositions ?? [],
      age: seed.age, heightCm, weightKg,
      nationality: seed.nationality ?? 'USA',
      source: seed.source, sourceTeam: seed.sourceTeam, archetype: seed.archetype,
      draftYear: 2027, projectedPick: seed.projectedPick, dataSource: 'real',
    },
    targetOverall, targetCeiling, opponentStrength, seed.stats ?? null, rng,
  );
}

export interface DraftClassResult {
  prospects: DraftProspect[];
  classStrength: number;
  classLabel: string;
  realCount: number;
  estimatedCount: number;
}

/**
 * 生成一屆選秀班。
 * - 2027 年（預設）：前 60 人用真實預測名單，其餘 10 人隨機生成（落選者）。
 * - 其他年份：全部隨機生成；projectedPick 由「真實能力＋球探偏差＋雜訊」的
 *    noisy 排序決定（非真實能力排序），故會有被高估／低估的順位。
 * - 去重：隨機生成者的姓名（中英文）不得與本屆已生成者或 opts.blockedNames
 *   重複；runDraftPhase 會把 league.players 全數傳入（現役＋自由球員＋
 *   G League＋歷屆新秀），故跨屆亦不重名。直接呼叫本函式而未傳 blockedNames
 *   者，只保證班內不重名。
 * 回傳 prospects 依 projectedPick 排序（null 在後）。
 */
export function generateDraftClass(
  draftYear: number,
  rng: Rng,
  opts: { classSize?: number; classStrength?: number; useReal2027?: boolean; blockedNames?: ReadonlyArray<BlockedProspectName> } = {},
): DraftClassResult {
  const d = BALANCE.draft;
  const classSize = opts.classSize ?? d.classSize;
  const classStrength = opts.classStrength ?? drawClassStrength(rng);
  const classLabel = classStrengthLabel(classStrength);
  const registry = createNameRegistry(opts.blockedNames ?? []);
  let prospects: DraftProspect[] = [];

  if (draftYear === 2027 && opts.useReal2027 !== false) {
    const real = DRAFT_2027_REAL.map((seed) => {
      addProspectName(registry, seed.name, seed.nameZh);
      return generateRealProspect(seed, rng, classStrength);
    });
    const extra: DraftProspect[] = [];
    for (let slot = d.picksPerDraft + 1; slot <= classSize; slot++) {
      extra.push(generateRandomProspect(rng, draftYear, slot, classStrength, registry));
    }
    prospects = [...real, ...extra];
  } else {
    const generated: DraftProspect[] = [];
    for (let slot = 1; slot <= classSize; slot++) {
      generated.push(generateRandomProspect(rng, draftYear, slot, classStrength, registry));
    }
    // 預測順位＝ noisy 排序（真實能力＋偏差×0.5＋雜訊），不是真實能力排序
    const scored = generated.map((p) => ({
      p,
      score: trueOverallOf(p) + p.scoutBias * 0.5 + rng.normal(0, 1.5),
    }));
    scored.sort((a, b) => b.score - a.score);
    scored.forEach((s, i) => {
      s.p.projectedPick = i < d.picksPerDraft ? i + 1 : null;
    });
    prospects = generated;
  }

  prospects.sort((a, b) => (a.projectedPick ?? 999) - (b.projectedPick ?? 999));
  return {
    prospects,
    classStrength,
    classLabel,
    realCount: prospects.filter((p) => p.dataSource === 'real').length,
    estimatedCount: prospects.filter((p) => p.dataSource === 'estimated').length,
  };
}

/**
 * 真實 Overall（僅供邏輯層／測試使用；UI 一律走 scouting.ts 的視圖，
 * 不得把此值顯示給玩家）。
 */
export function trueOverallOf(prospect: DraftProspect): number {
  return computeOverall(prospect.position, prospect.trueRatings);
}

/**
 * 新秀轉 Player（選中簽約時用，下一波選秀大會／簽約接上）：
 * 32 項細項能力值＝真實值；Overall 由真實值算出；potential 取球探估計上限
 * （Player.potential 的定義即為「球探眼中的上限估計」，非真值），並附
 * potentialRange（球探估計 ± 球探誤差快照，簽約後視圖用，見 scouting.ts）；
 * tendencies 以學院統計＋能力值補齊（estimated）；overallSource 'estimated'。
 * 合約由簽約流程另建，此處不產生合約。
 */
export function prospectToPlayer(
  prospect: DraftProspect,
  opts: { teamId: string; pick: number; playerId?: string; date?: string },
): Player {
  const now = opts.date ?? new Date().toISOString();
  const tendencies = computeTendencies(
    prospect.position,
    {
      ppg: prospect.collegeStats?.ppg ?? 0,
      rpg: prospect.collegeStats?.rpg ?? 0,
      apg: prospect.collegeStats?.apg ?? 0,
      fgPct: prospect.collegeStats?.fgPct ?? 0.45,
      threePct: prospect.collegeStats?.threePct ?? 0.33,
    },
    prospect.trueRatings,
  );
  return {
    id: opts.playerId ?? `${opts.teamId.toLowerCase()}-${slugify(prospect.name)}`,
    teamId: opts.teamId,
    name: prospect.name,
    nameZh: prospect.nameZh,
    position: prospect.position,
    secondaryPositions: [...prospect.secondaryPositions],
    jersey: null,
    age: prospect.age,
    heightCm: prospect.heightCm,
    weightKg: prospect.weightKg,
    wingspanCm: prospect.wingspanCm,
    hand: 'R',
    nationality: prospect.nationality,
    draftYear: prospect.draftYear,
    draftPick: opts.pick,
    yearsInTeam: 0,
    ratings: { ...prospect.trueRatings },
    overall: trueOverallOf(prospect),
    potential: prospect.scoutedPotential,
    // 簽約後潛力區間：中心＝球探估計、半寬＝生成時球探誤差快照 × 1.2；
    // 簽約後視圖（signedRookieAbilityView）只顯示此估計＋區間，絕不顯示真實上限。
    potentialRange: potentialRangeFromScoutSnapshot(prospect.scoutedPotential, prospect.scoutError),
    overallSource: 'estimated',
    badges: [],
    health: 'healthy',
    fatigue: 0,
    morale: 70,
    satisfaction: 70,
    injury: null,
    coachRelationship: 0,
    trainingFocus: null,
    trainingIntensity: 'normal',
    // 階段 7：真實潛力上限與隱藏特質由新秀轉入（隱藏欄位，絕不進玩家可見視圖；
    // Player.potential 仍為球探估計上限，見 scouting.ts signedRookieAbilityView）。
    truePotentialCeiling: prospect.truePotentialCeiling,
    hiddenTraits: [...prospect.hiddenTraits],
    growthHistory: [],
    injuryHistoryCount: 0,
    targetMinutes: 0,
    isUntouchable: false,
    tendencies,
    tendencySource: 'estimated',
    dataSource: 'estimated',
    dataNotes: `${prospect.draftYear} 選秀第 ${opts.pick} 順位新秀（${prospect.dataSource === 'real' ? '真實預測名單' : '隨機生成'}）`,
    createdAt: now,
    updatedAt: now,
  };
}

/** 依球探偏差把新秀分為高估／低估／大致準確（供測試與下一波選秀 AI 參考，邏輯層用）。 */
export function biasDirectionOf(prospect: DraftProspect): 'overrated' | 'underrated' | 'fair' {
  if (prospect.scoutBias >= 2) return 'overrated';
  if (prospect.scoutBias <= -2) return 'underrated';
  return 'fair';
}
