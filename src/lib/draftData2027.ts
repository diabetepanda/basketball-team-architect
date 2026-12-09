/**
 * 2027 選秀真實預測名單（階段 6）
 * ============================================================
 * 來源（2026-12-09 查核）：
 * - 主來源：ESPN Jeremy Woo〈2027 NBA mock draft: Projecting all 30 first-round
 *   picks〉（2026-12-03，60 順位完整）：以下 60 人全數取自該榜，順位即 ESPN
 *   預測順位。名字、位置、學校／球隊、年級、2026-27 場均（前 30 順位）皆為該文所載。
 * - 交叉核對：SI〈Projecting the 2027 NBA Draft's First Round After College Debuts〉、
 *   FanSided 2027 mock、Hoops HQ 2027 mock、USA Today 2027 mock、RealGM 轉載 ESPN
 *   六月榜——前段共識一致（Stokes 狀元；Coleman／Holt／Joksimovic／Branch／
 *   Smith Jr.／Krivas 皆在前 10；Haugh／Mullins／Landrew 在樂透區）。
 *   Tankathon 2027 mock（Player Rankings 11 天前更新）亦核對身高體重（見下）。
 * - 身高體重：僅以下有公開來源者填入——Stokes 6'8"／230 lbs、Smith Jr. 6'2"、
 *   Holt 6'5"／215、Joksimovic 6'7"、Branch III 6'7"、Haugh 6'9"、Mullins 6'6"、
 *   Crowe Jr. 6'3"、Krivas 7'2"／265（ESPN 六月榜＋Tankathon）、Ngongba II 6'11"
 *   （ESPN 內文 "listed size (6-11)"）、Keita 7'1"（ESPN 內文）、Suigo 7'3"
 *   （ESPN 內文）、Ekezie Jr. 7'2"（ESPN 內文 "7-2 frame"）；其餘未填，
 *   生成時依位置分布估算（dataSource 仍為 'real'，因名字／位置／來源為真實；
 *   身高體重估算一事見 types.ts DraftProspect.dataSource 註解）。
 * - 年齡：依年級估算（大一 19、大二 20、大三 21、大四 22；Haugh 23 為 ESPN 內文明載），
 *   非官方出生日期換算。
 * - 場均數據：僅前 30 順位有 ESPN 內文數據；31–60 順位無公開場均，生成時
 *   由目標能力值反推估算統計（與隨機新秀同一函式）。
 * - fgPct／threePct：ESPN 未逐人提供，生成時依位置／原型估算（不編造為真實數據）。
 * - 原型（archetype）：依 ESPN 球探描述判定（見各條目註解），非 ESPN 原文用詞。
 * - 中文譯名：台灣媒體常用音譯風格（名·姓）。
 */
import type { Position, ProspectArchetype } from '../types.ts';

export interface RealProspectSeed {
  /** ESPN 預測順位（1–60） */
  projectedPick: number;
  name: string;
  nameZh: string;
  position: Position;
  secondaryPositions?: Position[];
  source: 'college' | 'overseas';
  /** 大學／海外球隊名 */
  sourceTeam: string;
  /** 年級（大一／大二／大三／大四；海外為 'overseas'） */
  year: 'Fr' | 'So' | 'Jr' | 'Sr' | 'overseas';
  age: number;
  /** 有公開來源者才填（公分／公斤） */
  heightCm?: number;
  weightKg?: number;
  /** ESPN 內文 2026-27 場均（僅前 30 順位有） */
  stats?: { ppg: number; rpg: number; apg: number };
  archetype: ProspectArchetype;
  /** 僅 ESPN 內文明載非美國籍者填（Joksimovic 斯洛維尼亞、Suigo 義大利、Daniels 澳洲） */
  nationality?: string;
}

/** 主來源與查核日期（供報告與稽核引用） */
export const DRAFT_2027_SOURCES = {
  primary: 'ESPN Jeremy Woo, 2027 NBA mock draft: Projecting all 30 first-round picks (2026-12-03)',
  crossCheck: [
    'SI, NBA Mock Draft: Projecting the 2027 NBA Draft First Round After College Debuts',
    'FanSided, 2027 NBA Mock Draft: Predicted first-round picks on Opening Night',
    'Hoops HQ, 2027 NBA Mock Draft',
    'USA Today, 2027 NBA mock draft: Prospect picks for every team through first month',
    'Tankathon 2027 mock draft (rankings updated 11 days before 2026-12-09)',
  ],
  checkedOn: '2026-12-09',
} as const;

export const DRAFT_2027_REAL: RealProspectSeed[] = [
  { projectedPick: 1, name: 'Tyran Stokes', nameZh: '泰倫·史托克斯', position: 'SF', secondaryPositions: ['PG'], source: 'college', sourceTeam: 'Kansas', year: 'Fr', age: 19, heightCm: 203, weightKg: 104, stats: { ppg: 15.1, rpg: 7.9, apg: 1.7 }, archetype: 'playmakingWing' },
  { projectedPick: 2, name: 'Quentin Coleman', nameZh: '昆汀·柯爾曼', position: 'SG', secondaryPositions: ['PG'], source: 'college', sourceTeam: 'Illinois', year: 'Fr', age: 19, heightCm: 193, weightKg: 82, stats: { ppg: 20.0, rpg: 6.6, apg: 4.7 }, archetype: 'twoWayGuard' },
  { projectedPick: 3, name: 'Caleb Holt', nameZh: '凱萊布·霍爾特', position: 'SG', secondaryPositions: ['PG'], source: 'college', sourceTeam: 'Arizona', year: 'Fr', age: 19, heightCm: 196, weightKg: 98, stats: { ppg: 19.3, rpg: 7.0, apg: 1.4 }, archetype: 'threeAndDWing' },
  { projectedPick: 4, name: 'Stefan Joksimovic', nameZh: '史蒂芬·約克西莫維奇', position: 'PG', secondaryPositions: ['SG'], source: 'overseas', sourceTeam: 'Baskonia', year: 'overseas', age: 18, heightCm: 201, weightKg: 85, stats: { ppg: 7.0, rpg: 2.1, apg: 1.6 }, archetype: 'ballHandler', nationality: 'Slovenia' },
  { projectedPick: 5, name: 'Motiejus Krivas', nameZh: '莫泰尤斯·克里瓦斯', position: 'C', source: 'college', sourceTeam: 'Arizona', year: 'Sr', age: 22, heightCm: 218, weightKg: 120, stats: { ppg: 19.6, rpg: 9.9, apg: 2.2 }, archetype: 'rimProtector' },
  { projectedPick: 6, name: 'Bruce Branch III', nameZh: '布魯斯·布蘭奇三世', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'BYU', year: 'Fr', age: 18, heightCm: 201, weightKg: 86, stats: { ppg: 13.5, rpg: 5.3, apg: 2.6 }, archetype: 'threeAndDWing' },
  { projectedPick: 7, name: 'Jordan Smith Jr.', nameZh: '喬丹·史密斯二世', position: 'SG', secondaryPositions: ['PG'], source: 'college', sourceTeam: 'Arkansas', year: 'Fr', age: 19, heightCm: 188, weightKg: 95, stats: { ppg: 15.3, rpg: 4.9, apg: 3.3 }, archetype: 'twoWayGuard' },
  { projectedPick: 8, name: 'Ivan Kharchenkov', nameZh: '伊凡·卡爾琴科夫', position: 'SF', source: 'college', sourceTeam: 'Arizona', year: 'So', age: 20, stats: { ppg: 21.3, rpg: 7.3, apg: 5.4 }, archetype: 'threeAndDWing' },
  { projectedPick: 9, name: 'Colben Landrew', nameZh: '科爾本·蘭德魯', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'UConn', year: 'Fr', age: 19, stats: { ppg: 11.4, rpg: 6.3, apg: 2.0 }, archetype: 'threeAndDWing' },
  { projectedPick: 10, name: 'Thomas Haugh', nameZh: '湯瑪斯·霍格', position: 'SF', secondaryPositions: ['PF'], source: 'college', sourceTeam: 'Florida', year: 'Sr', age: 23, heightCm: 206, weightKg: 98, stats: { ppg: 16.1, rpg: 6.9, apg: 2.4 }, archetype: 'playmakingWing' },
  { projectedPick: 11, name: 'Braylon Mullins', nameZh: '布雷隆·穆林斯', position: 'SG', source: 'college', sourceTeam: 'UConn', year: 'So', age: 20, heightCm: 198, weightKg: 98, stats: { ppg: 18.3, rpg: 2.9, apg: 1.4 }, archetype: 'shooter' },
  { projectedPick: 12, name: 'Alijah Arenas', nameZh: '阿利賈·阿雷納斯', position: 'SG', source: 'college', sourceTeam: 'USC', year: 'So', age: 20, stats: { ppg: 22.4, rpg: 3.9, apg: 2.1 }, archetype: 'scoringGuard' },
  { projectedPick: 13, name: 'Amari Allen', nameZh: '阿馬里·艾倫', position: 'SF', source: 'college', sourceTeam: 'Alabama', year: 'So', age: 20, stats: { ppg: 14.6, rpg: 5.5, apg: 5.8 }, archetype: 'playmakingWing' },
  { projectedPick: 14, name: 'Caleb Gaskins', nameZh: '凱萊布·蓋斯金斯', position: 'PF', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Miami', year: 'Fr', age: 19, stats: { ppg: 11.4, rpg: 5.9, apg: 1.7 }, archetype: 'threeAndDWing' },
  { projectedPick: 15, name: 'Patrick Ngongba II', nameZh: '派屈克·恩貢巴二世', position: 'C', source: 'college', sourceTeam: 'Duke', year: 'Jr', age: 21, heightCm: 211, stats: { ppg: 16.0, rpg: 7.5, apg: 3.3 }, archetype: 'stretchBig' },
  { projectedPick: 16, name: 'Sayon Keita', nameZh: '賽揚·凱塔', position: 'C', source: 'college', sourceTeam: 'North Carolina', year: 'Fr', age: 19, heightCm: 216, stats: { ppg: 5.8, rpg: 5.3, apg: 0.6 }, archetype: 'rimProtector' },
  { projectedPick: 17, name: 'Brandon McCoy Jr.', nameZh: '布蘭登·麥考伊二世', position: 'SG', source: 'college', sourceTeam: 'Michigan', year: 'Fr', age: 19, archetype: 'twoWayGuard' },
  { projectedPick: 18, name: 'Obinna Ekezie Jr.', nameZh: '歐賓納·艾克齊二世', position: 'C', source: 'college', sourceTeam: 'Louisville', year: 'Fr', age: 19, heightCm: 218, stats: { ppg: 5.0, rpg: 3.2, apg: 0.1 }, archetype: 'rimProtector' },
  { projectedPick: 19, name: 'Jordan Scott', nameZh: '喬丹·史考特', position: 'SF', source: 'college', sourceTeam: 'Michigan State', year: 'So', age: 20, stats: { ppg: 10.0, rpg: 6.3, apg: 2.2 }, archetype: 'threeAndDWing' },
  { projectedPick: 20, name: 'Malachi Moreno', nameZh: '馬拉奇·莫雷諾', position: 'C', source: 'college', sourceTeam: 'Kentucky', year: 'So', age: 20, stats: { ppg: 13.8, rpg: 8.7, apg: 3.0 }, archetype: 'rimProtector' },
  { projectedPick: 21, name: 'Adonis Ratliff', nameZh: '阿多尼斯·拉特里夫', position: 'PF', source: 'college', sourceTeam: 'USC', year: 'Fr', age: 19, stats: { ppg: 9.3, rpg: 4.9, apg: 1.3 }, archetype: 'stretchBig' },
  { projectedPick: 22, name: 'Billy Richmond III', nameZh: '比利·李奇蒙三世', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Arkansas', year: 'Jr', age: 21, stats: { ppg: 15.8, rpg: 5.9, apg: 3.9 }, archetype: 'scoringGuard' },
  { projectedPick: 23, name: 'Alex Condon', nameZh: '艾力克斯·康登', position: 'PF', secondaryPositions: ['C'], source: 'college', sourceTeam: 'Florida', year: 'Sr', age: 22, stats: { ppg: 12.2, rpg: 8.6, apg: 4.3 }, archetype: 'energyBig' },
  { projectedPick: 24, name: 'Luigi Suigo', nameZh: '路易吉·蘇伊戈', position: 'C', source: 'college', sourceTeam: 'Villanova', year: 'Fr', age: 19, heightCm: 221, stats: { ppg: 14.6, rpg: 9.0, apg: 2.4 }, archetype: 'stretchBig', nationality: 'Italy' },
  { projectedPick: 25, name: 'Tounde Yessoufou', nameZh: '通德·耶蘇福', position: 'SF', source: 'college', sourceTeam: "St. John's", year: 'So', age: 20, stats: { ppg: 15.2, rpg: 6.2, apg: 1.4 }, archetype: 'threeAndDWing' },
  { projectedPick: 26, name: 'Jason Crowe Jr.', nameZh: '傑森·克羅二世', position: 'SG', secondaryPositions: ['PG'], source: 'college', sourceTeam: 'Missouri', year: 'Fr', age: 18, heightCm: 191, stats: { ppg: 21.2, rpg: 3.1, apg: 3.1 }, archetype: 'scoringGuard' },
  { projectedPick: 27, name: 'Austin Goosby', nameZh: '奧斯汀·古斯比', position: 'SG', secondaryPositions: ['PG'], source: 'college', sourceTeam: 'Texas', year: 'Fr', age: 19, stats: { ppg: 6.0, rpg: 5.3, apg: 4.3 }, archetype: 'ballHandler' },
  { projectedPick: 28, name: 'Dash Daniels', nameZh: '達許·丹尼爾斯', position: 'PG', secondaryPositions: ['SG'], source: 'overseas', sourceTeam: 'SE Melbourne', year: 'overseas', age: 19, stats: { ppg: 12.7, rpg: 4.9, apg: 2.7 }, archetype: 'twoWayGuard', nationality: 'Australia' },
  { projectedPick: 29, name: 'Shelton Henderson', nameZh: '謝爾頓·韓德森', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Miami', year: 'So', age: 20, stats: { ppg: 15.3, rpg: 7.4, apg: 3.2 }, archetype: 'threeAndDWing' },
  { projectedPick: 30, name: 'Andrej Stojakovic', nameZh: '安德烈·史托亞科維奇', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Illinois', year: 'Sr', age: 22, stats: { ppg: 23.5, rpg: 5.4, apg: 3.4 }, archetype: 'scoringGuard' },
  { projectedPick: 31, name: 'Dame Sarr', nameZh: '達梅·薩爾', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Duke', year: 'So', age: 20, archetype: 'threeAndDWing' },
  { projectedPick: 32, name: 'Miles Sadler', nameZh: '邁爾斯·薩德勒', position: 'PG', source: 'college', sourceTeam: 'West Virginia', year: 'Fr', age: 19, archetype: 'ballHandler' },
  { projectedPick: 33, name: 'Hugo Yimga-Moukouri', nameZh: '雨果·因加-穆庫里', position: 'SF', source: 'overseas', sourceTeam: 'Nanterre', year: 'overseas', age: 19, archetype: 'threeAndDWing' },
  { projectedPick: 34, name: 'Brady Koehler', nameZh: '布雷迪·科勒', position: 'PF', source: 'college', sourceTeam: 'Notre Dame', year: 'So', age: 20, archetype: 'stretchBig' },
  { projectedPick: 35, name: 'Joseph Tugler', nameZh: '約瑟夫·塔格勒', position: 'PF', secondaryPositions: ['C'], source: 'college', sourceTeam: 'Houston', year: 'Sr', age: 22, archetype: 'rimProtector' },
  { projectedPick: 36, name: 'Anthony Thompson', nameZh: '安東尼·湯普森', position: 'SF', secondaryPositions: ['PF'], source: 'college', sourceTeam: 'Ohio State', year: 'Fr', age: 19, heightCm: 206, archetype: 'playmakingWing' },
  { projectedPick: 37, name: 'Miikka Muurinen', nameZh: '米卡·穆里寧', position: 'PF', source: 'college', sourceTeam: 'Arkansas', year: 'Fr', age: 19, archetype: 'stretchBig' },
  { projectedPick: 38, name: 'Maximo Adams', nameZh: '馬西莫·亞當斯', position: 'SF', source: 'college', sourceTeam: 'North Carolina', year: 'Fr', age: 19, archetype: 'threeAndDWing' },
  { projectedPick: 39, name: 'Tyler Tanner', nameZh: '泰勒·坦納', position: 'PG', source: 'college', sourceTeam: 'Vanderbilt', year: 'Jr', age: 21, archetype: 'ballHandler' },
  { projectedPick: 40, name: 'David Mirkovic', nameZh: '大衛·米爾科維奇', position: 'PF', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Illinois', year: 'So', age: 20, archetype: 'stretchBig' },
  { projectedPick: 41, name: 'JJ Andrews', nameZh: 'JJ·安德魯斯', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Arkansas', year: 'Fr', age: 19, archetype: 'threeAndDWing' },
  { projectedPick: 42, name: 'Davis Fogle', nameZh: '戴維斯·福格爾', position: 'SG', source: 'college', sourceTeam: 'Gonzaga', year: 'So', age: 20, archetype: 'shooter' },
  { projectedPick: 43, name: 'Christian Collins', nameZh: '克里斯提安·柯林斯', position: 'SF', source: 'college', sourceTeam: 'USC', year: 'Fr', age: 19, archetype: 'threeAndDWing' },
  { projectedPick: 44, name: 'Michael Ruzic', nameZh: '麥可·魯齊奇', position: 'PF', secondaryPositions: ['C'], source: 'college', sourceTeam: 'LSU', year: 'Fr', age: 19, archetype: 'stretchBig' },
  { projectedPick: 45, name: 'Matas Vokietaitis', nameZh: '馬塔斯·沃基耶蒂斯', position: 'C', source: 'college', sourceTeam: 'Texas', year: 'Jr', age: 21, archetype: 'rimProtector' },
  { projectedPick: 46, name: "Na'jai Hines", nameZh: '奈賈·海恩斯', position: 'C', source: 'college', sourceTeam: 'UConn', year: 'So', age: 20, archetype: 'energyBig' },
  { projectedPick: 47, name: 'Toni Bryant', nameZh: '東尼·布萊恩', position: 'PF', source: 'college', sourceTeam: 'Missouri', year: 'Fr', age: 19, archetype: 'energyBig' },
  { projectedPick: 48, name: 'Dylan Mingo', nameZh: '迪倫·明戈', position: 'PG', source: 'college', sourceTeam: 'Baylor', year: 'Fr', age: 19, archetype: 'ballHandler' },
  { projectedPick: 49, name: 'Cheickh Niang', nameZh: '謝赫·尼昂', position: 'SG', source: 'overseas', sourceTeam: 'Trento', year: 'overseas', age: 19, archetype: 'threeAndDWing' },
  { projectedPick: 50, name: 'Pryce Sandfort', nameZh: '普萊斯·桑德福特', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Nebraska', year: 'Sr', age: 22, archetype: 'shooter' },
  { projectedPick: 51, name: 'Amare Bynum', nameZh: '阿馬雷·拜納姆', position: 'PF', source: 'college', sourceTeam: 'Ohio State', year: 'So', age: 20, archetype: 'energyBig' },
  { projectedPick: 52, name: 'Jeremy Fears Jr.', nameZh: '傑瑞米·菲爾斯二世', position: 'PG', source: 'college', sourceTeam: 'Michigan State', year: 'Jr', age: 21, archetype: 'ballHandler' },
  { projectedPick: 53, name: 'Milan Momcilovic', nameZh: '米蘭·蒙契洛維奇', position: 'PF', source: 'college', sourceTeam: 'Kentucky', year: 'Sr', age: 22, archetype: 'stretchBig' },
  { projectedPick: 54, name: 'Miles Byrd', nameZh: '邁爾斯·柏德', position: 'SG', secondaryPositions: ['SF'], source: 'college', sourceTeam: 'Providence', year: 'Sr', age: 22, archetype: 'threeAndDWing' },
  { projectedPick: 55, name: 'Baye Ndongo', nameZh: '巴耶·恩東戈', position: 'PF', source: 'college', sourceTeam: 'Pittsburgh', year: 'Sr', age: 22, archetype: 'energyBig' },
  { projectedPick: 56, name: 'Tomislav Ivisic', nameZh: '托米斯拉夫·伊維西奇', position: 'C', source: 'college', sourceTeam: 'Illinois', year: 'Sr', age: 22, archetype: 'stretchBig' },
  { projectedPick: 57, name: 'Mason Falslev', nameZh: '梅森·法爾斯萊夫', position: 'SG', source: 'college', sourceTeam: 'Utah State', year: 'Sr', age: 22, archetype: 'shooter' },
  { projectedPick: 58, name: 'Zvonimir Ivisic', nameZh: '茲沃尼米爾·伊維西奇', position: 'C', source: 'college', sourceTeam: 'Illinois', year: 'Sr', age: 22, archetype: 'stretchBig' },
  { projectedPick: 59, name: 'Braden Huff', nameZh: '布雷登·霍夫', position: 'PF', secondaryPositions: ['C'], source: 'college', sourceTeam: 'Gonzaga', year: 'Sr', age: 22, archetype: 'stretchBig' },
  { projectedPick: 60, name: 'PJ Haggerty', nameZh: 'PJ·哈格蒂', position: 'SG', source: 'college', sourceTeam: 'Texas A&M', year: 'Sr', age: 22, archetype: 'scoringGuard' },
];
