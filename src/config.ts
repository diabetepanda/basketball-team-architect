/**
 * 平衡數值集中設定檔（階段 1）
 * 所有後續階段的平衡數字都放這裡，不要散在程式各處。
 * 薪資數字來源：NBA 2026-27 官方公布（經 Hoops Rumors / Hoopswire 等多家報導交叉確認）。
 * 本遊戲不做 apron（依使用者規格），apron 數字只留作參考，不進規則檢查。
 */
export const BALANCE = {
  season: {
    startYear: 2026,
    regularSeasonGames: 82,
    rosterMax: 15,
    activeMax: 13,
    twoWayMax: 3,
    minRoster: 13, // 賽季中名單下限（規則檢查用，階段 4/5）
  },
  salary: {
    // 2026-27 官方數字（USD）
    cap: 164_961_000,
    luxuryTaxLine: 200_428_000,
    minTeamSalary: 148_465_000, // = cap × 90%
    // 參考用，不進本遊戲規則：
    firstApron: 209_015_000,
    secondApron: 221_686_000,
    // 例外（2026-27，取自聯盟公布的概數；中產數字每年微調，階段 4 簽約時再精確化）
    nonTaxpayerMidLevel: 15_100_000,
    taxpayerMidLevel: 6_100_000,
    roomMidLevel: 8_800_000,
    // 底薪：依年資 0–10 年約 $1.27M–$2.6M，階段 4 用年資表精確算
    minimumSalaryRookie: 1_270_000,
    // 雙向合約年薪約為新秀底薪一半（2026-27 約 $636k），研究筆記確認年薪未知者皆為雙向球員
    twoWaySalary: 636_000,
  },
  // 能力值換算（見 src/lib/ratings.ts）：各項的權重與上下限
  ratings: {
    min: 25, // 換算下限（避免底薪球員出現個位數能力）
    max: 99,
    // Overall 位置加權（階段 1 先用，階段 7 成長時沿用）
    overallWeights: {
      PG: { scoring: 0.28, playmaking: 0.32, defense: 0.15, rebounding: 0.05, physical: 0.12, mental: 0.08 },
      SG: { scoring: 0.36, playmaking: 0.16, defense: 0.18, rebounding: 0.06, physical: 0.14, mental: 0.10 },
      SF: { scoring: 0.32, playmaking: 0.14, defense: 0.20, rebounding: 0.10, physical: 0.14, mental: 0.10 },
      PF: { scoring: 0.28, playmaking: 0.08, defense: 0.20, rebounding: 0.18, physical: 0.16, mental: 0.10 },
      C:  { scoring: 0.26, playmaking: 0.06, defense: 0.22, rebounding: 0.22, physical: 0.14, mental: 0.10 },
    } as Record<string, Record<'scoring' | 'playmaking' | 'defense' | 'rebounding' | 'physical' | 'mental', number>>,
  },
  // 交易 AI 防作弊（階段 5 用，階段 1 先定數字）
  trade: {
    aiRequiredSurplusPct: 0.12, // AI 要拿到比付出多 12% 的價值才接受（可調 10–15%）
    starPremium: 1.35, // Overall ≥ 90 的球星價值乘數
    repeatTradeFatigueDays: 30,
    recentSigningTradeBlockDays: 60,
  },
  // 成長（階段 7 用，階段 1 先定區間）
  growth: {
    highGrowthAge: [19, 24],
    primeAge: [25, 29],
    declineStartAge: 30,
  },
  draft: {
    lotteryOdds: [14, 14, 14, 12.5, 10.5, 9, 7.5, 6, 4.5, 3, 2, 1.5, 1, 0.5] as const, // 14 支樂透隊，第 1 順位機率 %
    picksPerDraft: 60,
  },
} as const;

export const TEAMS_META: Array<{ id: string; name: string; nameZh: string; abbreviation: string; conference: 'East' | 'West'; division: string; city: string }> = [
  { id: 'ATL', name: 'Atlanta Hawks', nameZh: '亞特蘭大老鷹', abbreviation: 'ATL', conference: 'East', division: 'Southeast', city: 'Atlanta' },
  { id: 'BOS', name: 'Boston Celtics', nameZh: '波士頓塞爾提克', abbreviation: 'BOS', conference: 'East', division: 'Atlantic', city: 'Boston' },
  { id: 'BKN', name: 'Brooklyn Nets', nameZh: '布魯克林籃網', abbreviation: 'BKN', conference: 'East', division: 'Atlantic', city: 'Brooklyn' },
  { id: 'CHA', name: 'Charlotte Hornets', nameZh: '夏洛特黃蜂', abbreviation: 'CHA', conference: 'East', division: 'Southeast', city: 'Charlotte' },
  { id: 'CHI', name: 'Chicago Bulls', nameZh: '芝加哥公牛', abbreviation: 'CHI', conference: 'East', division: 'Central', city: 'Chicago' },
  { id: 'CLE', name: 'Cleveland Cavaliers', nameZh: '克里夫蘭騎士', abbreviation: 'CLE', conference: 'East', division: 'Central', city: 'Cleveland' },
  { id: 'DET', name: 'Detroit Pistons', nameZh: '底特律活塞', abbreviation: 'DET', conference: 'East', division: 'Central', city: 'Detroit' },
  { id: 'IND', name: 'Indiana Pacers', nameZh: '印第安納溜馬', abbreviation: 'IND', conference: 'East', division: 'Central', city: 'Indiana' },
  { id: 'MIA', name: 'Miami Heat', nameZh: '邁阿密熱火', abbreviation: 'MIA', conference: 'East', division: 'Southeast', city: 'Miami' },
  { id: 'MIL', name: 'Milwaukee Bucks', nameZh: '密爾瓦基公鹿', abbreviation: 'MIL', conference: 'East', division: 'Central', city: 'Milwaukee' },
  { id: 'NYK', name: 'New York Knicks', nameZh: '紐約尼克', abbreviation: 'NYK', conference: 'East', division: 'Atlantic', city: 'New York' },
  { id: 'ORL', name: 'Orlando Magic', nameZh: '奧蘭多魔術', abbreviation: 'ORL', conference: 'East', division: 'Southeast', city: 'Orlando' },
  { id: 'PHI', name: 'Philadelphia 76ers', nameZh: '費城 76 人', abbreviation: 'PHI', conference: 'East', division: 'Atlantic', city: 'Philadelphia' },
  { id: 'TOR', name: 'Toronto Raptors', nameZh: '多倫多暴龍', abbreviation: 'TOR', conference: 'East', division: 'Atlantic', city: 'Toronto' },
  { id: 'WAS', name: 'Washington Wizards', nameZh: '華盛頓巫師', abbreviation: 'WAS', conference: 'East', division: 'Southeast', city: 'Washington' },
  { id: 'DAL', name: 'Dallas Mavericks', nameZh: '達拉斯獨行俠', abbreviation: 'DAL', conference: 'West', division: 'Southwest', city: 'Dallas' },
  { id: 'DEN', name: 'Denver Nuggets', nameZh: '丹佛金塊', abbreviation: 'DEN', conference: 'West', division: 'Northwest', city: 'Denver' },
  { id: 'GSW', name: 'Golden State Warriors', nameZh: '金州勇士', abbreviation: 'GSW', conference: 'West', division: 'Pacific', city: 'San Francisco' },
  { id: 'HOU', name: 'Houston Rockets', nameZh: '休士頓火箭', abbreviation: 'HOU', conference: 'West', division: 'Southwest', city: 'Houston' },
  { id: 'LAC', name: 'LA Clippers', nameZh: '洛杉磯快艇', abbreviation: 'LAC', conference: 'West', division: 'Pacific', city: 'Los Angeles' },
  { id: 'LAL', name: 'Los Angeles Lakers', nameZh: '洛杉磯湖人', abbreviation: 'LAL', conference: 'West', division: 'Pacific', city: 'Los Angeles' },
  { id: 'MEM', name: 'Memphis Grizzlies', nameZh: '曼菲斯灰熊', abbreviation: 'MEM', conference: 'West', division: 'Southwest', city: 'Memphis' },
  { id: 'MIN', name: 'Minnesota Timberwolves', nameZh: '明尼蘇達灰狼', abbreviation: 'MIN', conference: 'West', division: 'Northwest', city: 'Minnesota' },
  { id: 'NOP', name: 'New Orleans Pelicans', nameZh: '紐奧良鵜鶘', abbreviation: 'NOP', conference: 'West', division: 'Southwest', city: 'New Orleans' },
  { id: 'OKC', name: 'Oklahoma City Thunder', nameZh: '奧克拉荷馬雷霆', abbreviation: 'OKC', conference: 'West', division: 'Northwest', city: 'Oklahoma City' },
  { id: 'PHX', name: 'Phoenix Suns', nameZh: '鳳凰城太陽', abbreviation: 'PHX', conference: 'West', division: 'Pacific', city: 'Phoenix' },
  { id: 'POR', name: 'Portland Trail Blazers', nameZh: '波特蘭拓荒者', abbreviation: 'POR', conference: 'West', division: 'Northwest', city: 'Portland' },
  { id: 'SAC', name: 'Sacramento Kings', nameZh: '沙加緬度國王', abbreviation: 'SAC', conference: 'West', division: 'Pacific', city: 'Sacramento' },
  { id: 'SAS', name: 'San Antonio Spurs', nameZh: '聖安東尼奧馬刺', abbreviation: 'SAS', conference: 'West', division: 'Southwest', city: 'San Antonio' },
  { id: 'UTA', name: 'Utah Jazz', nameZh: '猶他爵士', abbreviation: 'UTA', conference: 'West', division: 'Northwest', city: 'Utah' },
];
