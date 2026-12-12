// 階段 3：PlayerSeasonHistory 需引用 PlayerSeasonLine（定義於 lib/seasonStats.ts）。
// 僅作型別引用（import type），執行期會被抹除，不產生循環依賴。
import type { PlayerSeasonLine } from './lib/seasonStats.ts';

/**
 * 籃球球隊架構模擬 — 階段 1 資料模型
 * ============================================================
 * 設計原則（支撐全部 10 個階段，階段 1 只實作其中一部分）：
 * - 所有關聯都用字串 ID 當外鍵，不用物件巢狀互相引用，避免循環與存檔爆炸。
 * - 金額一律 USD 整數（分位以下捨去），避免浮點誤差。
 * - 能力值一律 0–99 整數；Overall / Potential 由位置加權算出，不手填。
 * - 凡是「玩家不該直接看到」的數值（真實潛力上限、球探誤差後的真值）都放在
 *   hidden 欄位，UI 只讀 scouted / estimated，階段 6 選秀才會用到。
 * - 每個實體都有 createdAt / updatedAt（ISO 字串），方便存檔比對與除錯。
 * - 階段 1 尚未實作的欄位（如比賽逐回合、AI 個性細節）先留型別與預設值，
 *   不在階段 1 的 UI 出現，但型別已定，後面階段不用改模型。
 */

// ------------------------------------------------------------------ 共用
export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
export type Hand = 'R' | 'L';
export type BadgeTier = 'bronze' | 'silver' | 'gold' | 'hof';
export type StaffRole = 'headCoach' | 'assistantCoach' | 'scout' | 'cfo' | 'generalManager' | 'trainer';
/** 總教練偏好戰術風格（階段 8）：與玩家設定的戰術風格不符時執行打折。 */
export type TacticsStyle = 'fastThree' | 'post' | 'defense' | 'balanced';
export type StaffGrade = 'F' | 'D' | 'C' | 'B' | 'A' | 'A+';
export type InjurySeverity = 'minor' | 'moderate' | 'major';
export type ContractType = 'standard' | 'rookieScale' | 'tenDay' | 'minimum' | 'midLevel' | 'bird';
export type TeamPhase = 'contender' | 'competitive' | 'rebuilding';
export type AiPersonality = 'conservative' | 'aggressive' | 'youthFirst' | 'veteranFirst' | 'balanced';

/** 0–99 能力值，階段 1 只填寫，階段 7 才會變動。 */
export interface Ratings {
  // 得分
  closeShot: number; midRange: number; threePoint: number; freeThrow: number;
  layup: number; standingDunk: number; drivingDunk: number; postControl: number; hands: number;
  // 組織
  ballHandle: number; speedWithBall: number; passingAccuracy: number; passingVision: number; passingIQ: number;
  // 防守
  interiorDefense: number; perimeterDefense: number; steal: number; block: number;
  helpDefenseIQ: number; lateralQuickness: number;
  // 籃板
  offensiveRebound: number; defensiveRebound: number;
  // 身體
  speed: number; acceleration: number; strength: number; vertical: number; stamina: number;
  hustle: number; durability: number;
  // 心理
  offensiveConsistency: number; defensiveConsistency: number; intangibles: number;
}
export type RatingKey = keyof Ratings;

export interface Badge { name: string; tier: BadgeTier; }

/** 2025-26 真實場均數據（匯入／名單用；只供能力值與出手傾向推算，遊戲內不直接用） */
export interface SeasonStats {
  gp?: number; mpg?: number; ppg?: number; rpg?: number; apg?: number;
  spg?: number; bpg?: number; fgPct?: number; threePct?: number; ftPct?: number;
}

/**
 * 出手傾向（階段 2 修正，全部標「估算」）
 * - usage：使用率（約 8–35），代表該球員持球終結進攻的比重（出手＋失誤＋造罰球），
 *   用 2025-26 ppg 佔同隊輪替得分的比重推算（見 ratings.ts computeTendencies）。
 * - three／midRange／drive／post／pickAndRoll：五種出手方式佔比，加總為 1；
 *   以位置先驗為底，再以細項能力值微調；長人三分有硬上限（小樣本命中率絕不能當出手量）。
 * - 舊存檔／舊匯入若無此欄位，模擬端會以 computeTendencies 即時補算（見 sim.ts），不壞檔。
 */
export interface PlayerTendencies {
  usage: number;
  three: number; midRange: number; drive: number; post: number; pickAndRoll: number;
  /**
   * FGA 佔比（2026-12-08 模擬端修正第 4 步）：出手挑選用的權重，與 usage（USG%）區分。
   * usage 是持球終結進攻的比重（含 FTA 與失誤），用於挑持球者；fgaRate 是每分鐘出手
   * 次數歸一到 usage 尺度（聯盟平均 FGA／分鐘 0.37 → 平均 20），用於挑出手者。
   * 數學上 FGA 佔比 ∝ FGA／MP（USG% 公式裡的 FTA／失誤項與分母約掉，只剩全隊常數），
   * 故直接以 FGA／MP 計算，不必另補失誤數據；Doncic 約 34（佔比尺度；任務書的 28
   * 是每百回合尺度，兩者相對權重相同）。僅實測路徑有此值；無數據者為 undefined，
   * 模擬端 fallback 用 usage（原行為）。
   */
  fgaRate?: number;
}

export interface Injury {
  id: string; playerId: string;
  description: string; severity: InjurySeverity;
  startedOn: string; /** YYYY-MM-DD */
  expectedReturnOn: string | null; /** null = 未定 / 整季報銷 */
  gamesMissed: number;
  /** 重傷永久影響：復出後哪些能力永久 -N，階段 7 用 */
  permanentEffect: Partial<Record<RatingKey, number>>;
  /** 階段 7 新增：受傷部位（例：腳踝、膝蓋、阿基里斯腱） */
  bodyPart: string;
  /** 階段 7 新增：傷病名稱（例：腳踝扭傷、膝蓋十字韌帶撕裂） */
  injuryName: string;
  /** 階段 7 新增：復出時復發機率（0–1；見 injuries.ts recoverInjury） */
  recurrenceRate: number;
  /** 階段 7 新增：是否賽季報銷（預計復出日在本季例行賽結束日之後） */
  isSeasonEnding: boolean;
}

/** 歷次傷病摘要（階段 7，Player.injuryHistory 的一筆；輕量存檔用，
 * 只留摘要、不留完整 Injury 物件）。 */
export interface InjuryHistoryEntry {
  bodyPart: string;
  injuryName: string;
  severity: InjurySeverity;
  gamesMissed: number;
  /** 復出時實際套用的永久下降（能力值 −N；無下降為空物件） */
  permanentDecline: Partial<Record<RatingKey, number>>;
  /** 受傷賽季（開季年，例：2026）與受傷日期，供風險與退休機率判定新舊用 */
  seasonYear: number;
  date: string; /** YYYY-MM-DD */
}

/** 傷病特例（Disabled Player Exception，DPE；階段 7）：
 * 球員重傷且預計缺席到賽季結束時球隊可申請，金額 = min(受傷球員年薪 50%，
 * 全額中產 fullMLE)；只能簽約或交易換來一名球員，每筆特例只能用一次。 */
export interface DisabledPlayerException {
  id: string;
  teamId: string;
  playerId: string;
  /** 受傷球員的傷病 id（申請當下的傷病） */
  injuryId: string;
  amount: number; /** 剩餘可用額度（USD）；用掉即 used=true，不做部分消耗 */
  createdDate: string; /** YYYY-MM-DD：申請日 */
  expiryDate: string; /** YYYY-MM-DD：申請日＋BALANCE.injury.dpeExpiryDays */
  used: boolean;
}

/** 傷病通知（階段 7，League.injuryNotices 的一筆）：其他球隊重大傷病
 * （中傷以上）的資訊事件列表資料結構，供 UI 的資訊事件列表顯示；
 * 自家球隊受傷走 seasonFlow 的 pauseReason='injury' 暫停通知，不進此表。 */
export interface InjuryNotice {
  id: string;
  date: string; /** YYYY-MM-DD */
  teamId: string;
  playerId: string;
  injuryName: string;
  severity: InjurySeverity;
  expectedReturnOn: string | null;
}

export interface Contract {
  id: string; playerId: string; teamId: string;
  type: ContractType;
  /** 每年年薪（USD），陣列長度 = 年限；第 1 筆 = 當季年薪。
   * 舊版欄位（階段 4 前只填已知年薪，通常只有當季 1 筆）；
   * 新正規欄位為 salaryByYear，讀檔時 normalizeContract 會以 salaryByYear 同步此欄位。 */
  annualSalaries: number[];
  /** 每年薪資（USD），索引 0 為當前賽季；長度 = yearsRemaining。
   * 階段 4 正規欄位。舊存檔無此欄位時由 annualSalaries 補齊，
   * 未知未來年薪以最後已知年薪重複填補並標 contractSource='estimated'。 */
  salaryByYear: number[];
  yearsRemaining: number; /** 含當季 */
  /** 每年是否保障（與 salaryByYear 對齊）。
   * 階段 4 前為單一 boolean；舊存檔的 boolean 會展開為每年同一值。 */
  guaranteed: boolean[];
  /** 保障日（YYYY-MM-DD），例如 '2027-01-10'；null = 無保障日／全季保障 */
  guaranteeDate?: string | null;
  playerOption: boolean; teamOption: boolean;
  /** 尚未決定的選項年（例如 '2027-28'），即 salaryByYear 陣列末年；無選項為 null。
   * 2026-12-08 逐人查核後寫入（見 options-audit-2026-12-08.md）；休賽期選項邏輯
   * 仍以 yearsRemaining===2 認定選項年，本欄位供顯示與稽核。 */
  optionYear?: string | null;
  /** 選項是否已被執行（球員選項由球員執行、球隊選項由球隊執行）。
   * 未執行（false／缺失）時，選項年的薪資不算保障薪資，裁員死錢不計入
   * （見 waivers.ts remainingGuaranteedSalary；Grimes 案：2029-30 球員選項年
   * 未執行，死錢基礎為前三年 $43,953,489）。已執行者該年視為保障年。
   * 目前聯盟內尚無選項執行流程，匯入合約皆為 false。 */
  optionExercised?: boolean;
  noTradeClause: boolean;
  /** 簽約日 / 最近交易日，用來算交易限制（階段 5） */
  signedOn: string | null; acquiredOn: string | null;
  // ---- 階段 5 新增（交易限制相關日期；舊存檔缺失時 normalizeContract 補 null，
  //   signedDate 優先由 signedOn 回填、acquiredViaTradeDate 由 acquiredOn 回填）----
  /** 自由球員簽約日（YYYY-MM-DD）：簽約後 3 個月或 12 月 15 日之前不能交易（取較晚者） */
  signedDate: string | null;
  /** 交易取得日（YYYY-MM-DD）：取得後 60 天內不能與其他球員合併換出 */
  acquiredViaTradeDate: string | null;
  /** 最近一次續約日（YYYY-MM-DD）；加薪 ≥20% 者續約後 6 個月內不能交易 */
  extensionDate: string | null;
  /** 最近一次續約的加薪幅度（相對上一季年薪的比例，如 0.25 = ＋25%）；null = 未知／無續約 */
  extensionRaisePct: number | null;
  /** 買斷 / Stretch 後剩餘要認的金額（階段 4） */
  deadMoney: number;
  // ---- 階段 4 新增 ----
  /** 簽約時使用的例外；null = 例外未知（舊存檔／匯入資料） */
  signingException:
    | 'capSpace' | 'fullMLE' | 'taxpayerMLE' | 'room' | 'minimum'
    | 'bird' | 'earlyBird' | 'nonBird' | 'rookieScale' | 'tenDay' | 'dpe' | null;
  /** Bird 權利種類：full = 連續在隊 ≥3 年、early = 2 年、nonBird = 1 年、none = 無 */
  birdRights: 'full' | 'early' | 'nonBird' | 'none';
  /** 連續在隊年數（與 Player.yearsInTeam 同步） */
  birdYears: number;
  /** 合約內容來源：real = 真實／談判確定的條款；estimated = 匯入資料推估（含未來年薪補齊） */
  contractSource: 'real' | 'estimated';
}

// ------------------------------------------------------------------ 球員
export interface Player {
  id: string; /** 例：LAL-luka-doncic，全聯盟唯一 */
  teamId: string | null; /** null = 自由球員 */
  name: string; nameZh: string | null;
  position: Position; secondaryPositions: Position[];
  jersey: number | null;
  age: number; /** 開季日（每年 10/1）年齡 */
  heightCm: number; weightKg: number; wingspanCm: number | null;
  hand: Hand; nationality: string;
  draftYear: number | null; draftPick: number | null; /** 落選 = null */
  yearsInTeam: number;
  ratings: Ratings;
  overall: number; potential: number; /** 0–99；potential 是「球探眼中的上限估計」，非真值 */
  /** 潛力估計的整數區間（階段 6 修正回合：簽約後新秀能力視圖用）：
   * 中心＝potential（球探估計），半寬來自選秀班生成時的球探誤差快照
   * （scoutError × 1.2，與 scouting.ts 的潛力區間同一公式）；新秀經
   * prospectToPlayer 產生時寫入，舊存檔／老球員缺此欄位時視圖改用預設半寬。
   * 絕不存放真實潛力上限（新秀的真實上限只活在 DraftProspect 上，選秀後清空）。 */
  potentialRange?: [number, number];
  overallSource?: '2K' | 'estimated'; /** Overall 來源：2K = 採用 2K 公開評分；estimated = 我方公式估算 */
  badges: Badge[];
  // 狀態（階段 7/8 才會大幅變動，階段 1 先給預設值）
  health: 'healthy' | 'injured' | 'dayToDay';
  fatigue: number; /** 0–100 */
  morale: number; /** 0–100 */
  satisfaction: number; /** 0–100：上場時間、角色、球隊表現、合約綜合 */
  injury: Injury | null;
  coachRelationship: number; /** -100–100，負值 = 不合 */
  /** 訓練重點（階段 7）：'shooting'|'playmaking'|'defense'|'rebounding'|
   * 'conditioning'|'inside'|'balanced'；只改成長方向，不改總量上限。
   * 舊版型別為 RatingKey | 'balanced' | null（階段 1 預留，從未寫入非 null 值），
   * 階段 7 起改為 TrainingFocus，舊存檔的 null 沿用、舊的 RatingKey 值
   * （若有）由 training.ts 的 focusRatingKeys 退回 'balanced' 處理。 */
  trainingFocus: TrainingFocus | null;
  /** 訓練強度（階段 7）：'light'|'normal'|'high'；缺失時視為 'normal'。 */
  trainingIntensity?: TrainingIntensity;
  /** 每季成長紀錄（階段 7，輕量：只存 Overall 變化與主因；只留最近 5 季）。 */
  growthHistory?: GrowthSeasonRecord[];
  /** 傷病史次數（階段 7）：生涯受傷次數（Injury 紀錄的計數）；缺失時視為 0。
   * 傷病模組接手後由其維護；成長／退休只讀此數。 */
  injuryHistoryCount?: number;
  /** 真實潛力上限（階段 7，隱藏）：新秀由 DraftProspect.truePotentialCeiling
   * 轉入；真實球員無此欄位（以 Player.potential 為上限）。
   * 絕不能進玩家可見視圖（沿用階段 6 資訊隱藏做法，潛力顯示一律用
   * Player.potential 估計值＋potentialRange 區間）。 */
  truePotentialCeiling?: number;
  /** 隱藏特質（階段 7）：新秀由 DraftProspect.hiddenTraits 轉入；成長曲線／
   * 工作態度／傷病傾向的依據。絕不進玩家可見視圖。 */
  hiddenTraits?: ProspectTrait[];
  /** 已退休（階段 7）：退休判定後設為 true，球員留在聯盟內供生涯查詢，
   * 不再進名單／市場／成長結算。 */
  retired?: boolean;
  /** 退休賽季（開季年；retired 為 true 時才有）。 */
  retiredSeason?: number;
  /** 連續未簽約季數（階段 7 第二輪修正 7c，見 retirement.ts）：
   * 每年休賽期退休判定時結算——有合約者歸 0、無合約者 ＋1（持有簽約權
   * 者不計，見 processRetirements）。連續多季無人要的低能力自由球員
   * 依此離開聯盟（去海外），不是永遠留在自由球員池裡。舊存檔缺失視為 0。 */
  unsignedSeasons?: number;
  targetMinutes: number; /** 目標上場時間 */
  isUntouchable: boolean; /** 玩家標記「不可觸碰」（階段 5 交易用） */
  /** 掛上交易名單（階段 5 交易用）：AI 主動提案與估價時優先考慮此球員 */
  onTradeBlock?: boolean;
  /** 歷次傷病摘要（階段 7，見 InjuryHistoryEntry；舊存檔缺失時視為空陣列） */
  injuryHistory?: InjuryHistoryEntry[];
  /** 2025-26 真實場均數據（名單匯入時帶入；遊戲內只供傾向推算等參考用） */
  stats2025_26?: SeasonStats | null;
  /** 出手傾向（見 PlayerTendencies）；無此欄位時模擬端即時補算 */
  tendencies?: PlayerTendencies;
  /** 出手傾向來源：目前全部都是估算（由 2025-26 數據＋位置先驗推算） */
  tendencySource?: 'measured' | 'estimated'; /** measured = 三分佔比與使用率以 2025-26 真實出手數據（BRef FGA／3PA／USG%）計算；estimated = 推算 */
  /**
   * 造犯規能力（2026-12-08 模擬端修正第 4 步）：真實 FTA／FGA 除以聯盟平均 FTA／FGA
   * （BRef 2025-26，FGA 加權聯盟平均 0.2659；見 scripts/assemble.ts），夾在 [0.3, 2.5]。
   * 1.0 = 聯盟平均造犯規率；Doncic 1.67、SGA 1.74、Duren 1.99、Lopez 0.52。
   * 模擬端投籃犯規機率 × 此值：無此欄位（舊存檔／估算路徑）時視為 1.0。
   * 注意：這不是傾向數據，是獨立的真實數據欄位；傾向（tendencies）本身未動。
   */
  foulDraw?: number;
  // 來源與可信度（階段 1 誠實標示用）
  dataSource: 'verified' | 'estimated' | 'unknown';
  dataNotes: string | null;
  /** 自由球員池／G League 池（teamId 為 null 的球員才有；名單內球員無此欄位） */
  pool?: 'freeAgent' | 'gLeague';
  /** 生成球員（階段 4 補位自由球員，階段 6 選秀開放前的替代來源）：true＝系統生成，須標示。 */
  generated?: boolean;
  /** 下放發展聯盟（階段 6，見 rookieContracts.ts）：true＝下放中，不進輪替
   * （rotation.ts defaultRotation 排除）；仍佔名單與薪資。成長效果階段 7 才做。 */
  gLeagueAssigned?: boolean;
  /** 未簽約新秀的簽約權（階段 6 第二輪，見 rookieContracts.ts）：
   * 持有球隊與失效年份（選秀年＋3 年）；失效後球員成為自由球員。 */
  draftRights?: { teamId: string; expiryYear: number } | null;
  /** 落選新秀（階段 6 選秀後未被選中、進入自由球員市場者）。 */
  isUndraftedRookie?: boolean;
  gleagueTeam?: string | null; /** G League 所屬球隊（僅 G League 池） */
  nbaRights?: string | null; /** 持有 NBA 權利的球隊縮寫（僅 G League 池） */
  createdAt: string; updatedAt: string;
}

// ------------------------------------------------------------------ 球隊
export interface Team {
  id: string; /** 例：LAL */
  name: string; nameZh: string; abbreviation: string;
  conference: 'East' | 'West';
  division: string; /** 例：Pacific */
  city: string;
  colors: { primary: string; secondary: string };
  rosterIds: string[]; /** 15 人上限；順序 = 先發在前（階段 1 先用此順序） */
  gLeagueIds: string[];
  /** 戰術（階段 8 才可調，階段 1 先給預設值） */
  tactics: Tactics;
  rotation: Rotation;
  staffIds: string[];
  draftPickIds: string[]; /** 擁有的未來選秀權 */
  phase: TeamPhase; aiPersonality: AiPersonality;
  // ---- 階段 9 新增（AI 定位動態化，見 src/lib/aiBehavior.ts）----
  /** 定位原因字串（繁體中文，給聯盟頁顯示；由 syncTeamPhases 寫入）。 */
  phaseReason?: string;
  /** 定位分數（classifyTeamDynamic 的 score；門檻見 BALANCE.ai.classification）。 */
  phaseScore?: number;
  /** 最近一次定位評估的賽季（開季年）。 */
  phaseUpdatedSeason?: number;
  /** 目前定位自哪一季起（遲滯與切換量測用；切換時更新）。 */
  phaseSinceSeason?: number;
  /** 戰績快取，階段 2 比賽模擬後更新 */
  wins: number; losses: number;
  // ---- 階段 4 新增（舊存檔無此三欄位時 normalizeTeam 補預設值）----
  /** 死錢：裁員／買斷／Stretch 後仍須認列的薪資。
   * amount = 當季認列金額（USD），seasonsRemaining = 含當季的剩餘認列年數。 */
  deadMoney?: Array<{ playerId: string; amount: number; seasonsRemaining: number }>;
  /** 本季已使用的中產類例外（每季換季時重置）；capSpace／minimum／Bird 不列入（不限次數） */
  exceptionsUsed?: Partial<Record<'fullMLE' | 'taxpayerMLE' | 'room' | 'capSpace', boolean>>;
  /** 連續超過奢侈稅線的季數；≥3 季即為重複納稅隊（見 salary.ts isRepeaterTeam） */
  repeaterTaxYears?: number;
  /** 最低薪資線差額補發（階段 4b，見 offseason.distributeShortfall）：
   * 開季前仍低於最低薪資線時，差額按現有球員年薪比例補發給自家球員
   * （真實 NBA 規則：差額發給隊上球員，不是憑空消失）；
   * 只對 seasonYear 指定的賽季有效，計入 teamPayroll 的總薪資。 */
  shortfallDistribution?: {
    seasonYear: number;
    total: number;
    entries: Array<{ playerId: string; amount: number }>;
  } | null;
  // ---- 階段 5 新增（交易特例，見 src/lib/trade.ts）----
  /** 持有的交易特例（Traded Player Exception，TPE）：舊存檔缺失時補 [] */
  tradeExceptions?: TradeException[];
  /** 核心球員（階段 5 交易 AI 用）：指定者為核心；未指定時由 tradeAi.ts
   * 以 Overall 前 2 名且年齡 < BALANCE.tradeAi.coreMaxAge 推算 */
  cores?: string[];
}

export interface Tactics {
  pace: number; /** 0–100 */
  threePointTendency: number;
  playMix: { pickAndRoll: number; post: number; drive: number; motion: number }; /** 加總 100 */
  defense: { scheme: 'man' | 'zone' | 'press'; switchRate: number; doubleTeam: number; protectPaint: number; contestThree: number };
  roles: Record<string, 'firstOption' | 'playmaker' | 'threeAndD' | 'defender' | 'benchScorer' | 'role'>; /** key = playerId */
}

export interface Rotation {
  starters: string[]; /** 5 人 playerId */
  benchOrder: string[]; /** 輪替順序 */
  targetMinutes: Record<string, number>; /** key = playerId */
  auto: boolean;
}

// ------------------------------------------------------------------ 選秀權 / 交易（階段 5）

/** 選秀權保護條件（階段 5，見 src/lib/trade.ts）。
 * topN：順位落在前 topN 名時保護觸發（選秀權不移交，順延下一年）；
 * rolloverYears：最多可順延年數（預設取 BALANCE.trade.protectionMaxRolloverYears）；
 * convertsToSecondRound：順延用完後是否轉為第二輪選秀權（true 時轉輪，
 * false 時保護到期、選秀權直接移交）。
 * range（階段 6 修正回合）：區間保護（次輪 '31-55' 等）——順位落在
 * [low, high] 時觸發保護（留在原隊、順延）；有 range 時 topN 不再用於
 * 判定（設為 low-1，見 trade.ts），讀取者須先看 range。
 * conveyRanges（階段 6 修正回合）：分段受讓（例：SAS 2027 首輪
 * 1-16 給 OKC、17-30 給 SAC）——順位落在哪段就移交給該段球隊；
 * 有 conveyRanges 時 topN／range 皆不具意義（topN 僅為佔位值 30，
 * 見 trade.ts），讀取者須先看 conveyRanges。 */
export interface DraftPickProtection {
  topN: number;
  rolloverYears: number;
  convertsToSecondRound: boolean;
  /** 區間保護：順位落在 [low, high] 時觸發（留在原隊、順延）。 */
  range?: { low: number; high: number };
  /** 分段受讓：順位落在哪段就移交給該段球隊。 */
  conveyRanges?: { low: number; high: number; teamId: string }[];
}

/** 選秀權狀態：held＝持有中、used＝已在選秀使用（階段 6）、
 * expired＝年份到了但選秀未開放而作廢（階段 5）、conveyed＝已移交給受讓球隊、
 * forfeited＝被聯盟沒收（階段 5，例：LAC 2030–2033 首輪、IND 2029 首輪；
 * 沒收的選秀權不計入持有、不可交易，Stepien 檢查亦不計入）。 */
export type DraftPickStatus = 'held' | 'used' | 'expired' | 'conveyed' | 'forfeited';

export interface DraftPick {
  id: string;
  /** 現在持有者（階段 5 正規欄位；舊欄位 ownerTeamId 為其別名，讀檔時同步） */
  currentTeamId: string;
  originalTeamId: string;
  season: number; /** 例：2027 = 2027 年選秀 */
  round: 1 | 2;
  /** 保護條件；無保護 = null。舊存檔的字串寫法（如 'top-4 protected'）原樣保留，
   * 交易模組讀取時以 parseProtectionString 即時解析（見 trade.ts）。 */
  protection: DraftPickProtection | string | null;
  /** 狀態（階段 5 新增；舊存檔缺失時補 'held'） */
  status: DraftPickStatus;
  /** 受讓球隊（選秀權被交易出去、但因保護尚未移交時，記下未來應移交的球隊；
   * 無交易／已移交／自家選秀權為 null）。保護觸發順延時靠此欄位記住債權。 */
  owedTeamId?: string | null;
  /** 已順延次數（保護觸發時＋1；上限為 protection.rolloverYears） */
  rolloversUsed?: number;
  /** @deprecated 舊欄位，ownerTeamId ＝ currentTeamId 的別名，僅供舊存檔相容 */
  ownerTeamId?: string;
  /** 是否可無條件交易（階段 5 整合）：
   * - 自家無條件持有的選秀權為 true；
   * - 有條件持有（保護／互換池／條件轉讓，見 trade.ts applyDraftPickOwnership）
   *   的選秀權為 false：持有中（status 'held'）但不可直接交易，
   *   validateTrade 會擋下；狀態非 held 者（used／expired／conveyed／forfeited）
   *   一律不可交易。舊存檔缺失時由 normalizeDraftPick 按 status 補齊。 */
  tradeable?: boolean;
  /** 選秀權歸屬來源（階段 5 修正回合，見 src/lib/draftPickSource.ts）：
   * - 'real'：RealGM 查核確認——研究檔 draft-picks-2026-27.json
   *   （RealGM NBA Future Drafts Detailed，2026-12-09 查核，首輪／次輪
   *   各 210/210 格）有該原屬球隊此年份此輪次的條目（含自家未交易、
   *   直接取得、條件／互換池，以及聯盟沒收的 5 張：IND 2029 首輪、
   *   LAC 2030–2033 首輪）。
   * - 'estimated'：研究檔完全沒提及該原屬球隊此年份此輪次的選秀權
   *   （共 9 格研究缺口，見 DRAFT_PICK_NO_DATA_SLOTS，勿自編歸屬），
   *   或舊存檔缺此欄位時的預設。舊存檔缺欄位時以 'estimated' 補齊
   *   並標示，不破壞舊存檔。 */
  source?: 'real' | 'estimated';
}

/** 交易特例（Traded Player Exception，TPE；階段 5）：
 * 球隊把球員交易出去、換回薪資較少時產生的額度，一年內可用來吸收別隊球員，
 * 不能與其他球員薪資合併使用，也不能用來簽自由球員。 */
export interface TradeException {
  id: string;
  teamId: string;
  amount: number; /** 剩餘可用額度（USD） */
  createdDate: string; /** YYYY-MM-DD */
  expiresDate: string; /** YYYY-MM-DD（建立日＋一年） */
  /** 產生此特例的交易出去的球員（多名時取年薪最高者）；無則 null */
  sourcePlayerId?: string | null;
}

/** 雙邊交易提案（階段 5 只做雙邊，三方交易不做）。
 * fromTpeId／toTpeId：該隊用來吸收對方球員的 TPE（須屬於該隊、未到期）；
 * 用 TPE 吸收的球員薪資計入該 TPE 額度，不與換出球員薪資合併計算薪資匹配。 */
export interface TradeProposal {
  fromTeamId: string;
  toTeamId: string;
  fromPlayers: string[];
  toPlayers: string[];
  fromPicks: string[];
  toPicks: string[];
  fromTpeId?: string | null;
  toTpeId?: string | null;
  /** 階段 7：用傷病特例（DPE）換入球員（特例 id；DPE 只能吸收一名換入
   * 球員的薪資，且該球員薪資不得超過特例額度，見 trade.ts validateTrade）。
   * fromDpeId＝fromTeam 用 DPE 吸收 toTeam 送來的第一名球員；
   * toDpeId 反之。 */
  fromDpeId?: string | null;
  toDpeId?: string | null;
  /** 階段 6 第二波：交易未簽約新秀的簽約權（playerIds；該球員須以
   * draftRights 持有於出讓方、teamId 為 null，見 trade.ts validateTrade）。
   * 簽約權無薪資、不佔名單；價值按順位與球探評估算（見 valuation.ts
   * valueDraftRights，沿用選秀權估價邏輯）。 */
  fromRights?: string[];
  toRights?: string[];
}

// ------------------------------------------------------------------ 選秀權 / 新秀（舊段落標題保留於下方，DraftProspect 等不變）

export type ProspectArchetype =
  | 'threeAndDWing' | 'stretchBig' | 'ballHandler' | 'rimProtector'
  | 'scoringGuard' | 'playmakingWing' | 'energyBig' | 'shooter' | 'twoWayGuard' | 'unknown';

export type ProspectTrait = 'highMotor' | 'injuryProne' | 'earlyBloomer' | 'lateBloomer' | 'steady' | 'highBbiqGrowth' | 'lowBbiqGrowth' | 'highWorkEthic' | 'lowWorkEthic';

export interface DraftProspect {
  id: string;
  name: string; nameZh: string | null;
  position: Position; secondaryPositions: Position[];
  age: number; heightCm: number; weightKg: number; wingspanCm: number | null; standingReachCm: number | null;
  nationality: string;
  source: 'college' | 'overseas' | 'highSchool' | 'gLeague';
  sourceTeam: string; /** 大學 / 海外球隊名 */
  archetype: ProspectArchetype;
  /** 資料來源：real＝2027 真實預測名單（名字／位置／來源為公開榜單，見 draftData2027.ts）；
   * estimated＝隨機生成（含 2027 年 60 名以外的落選者與 2028 年以後全部）。
   * 注意：real 僅指名字／位置／來源真實；身高體重未查到者、能力值、統計皆為估算。 */
  dataSource: 'real' | 'estimated';
  /** 三層數值：真實值（隱藏）、潛力上限（隱藏）、球探評估值（玩家看到的） */
  trueRatings: Ratings;
  truePotentialCeiling: number; /** 0–99，隱藏 */
  scoutedRatings: Ratings; /** = 真實值 ± 誤差（生成時以預設球探狀態估算的快照；即時視圖見 scouting.ts） */
  scoutError: number; /** ±N，球探等級越高越小（生成時快照的誤差半寬） */
  scoutedPotential: number;
  /** 固定的球探偏差（OVR 點數，生成時決定，正＝被高估、負＝被低估，夾 ±6）：
   * 玩家與 AI 各自的評估皆圍繞「真實值＋此偏差」波動，偏差方向終身不變，
   * 如此才會有撿到寶與選錯人。絕不進玩家可見視圖。 */
  scoutBias: number;
  /** 曝光度 0–1（大學明星高、海外／高中低）：誤差大小的輸入之一。
   * 玩家可見視圖只顯示 high／medium／low 三檔，不顯示原始數字。 */
  exposure: number;
  combine: { verticalCm: number | null; sprintSec: number | null; agilitySec: number | null; benchReps: number | null; bodyFatPct: number | null };
  /** 學院／海外數據 × 對手強度係數（階段 6） */
  collegeStats: { ppg: number; rpg: number; apg: number; fgPct: number; threePct: number; opponentStrength: number } | null;
  hiddenTraits: ProspectTrait[];
  scoutReport: { strengths: string[]; weaknesses: string[]; riskTags: string[] };
  draftYear: number; projectedPick: number | null;
  draftedByTeamId: string | null; draftedPick: number | null;
  /** 夏季聯賽後誤差縮小係數（階段 6，見 scouting.ts estimateProspect）：
   * 打完夏季聯賽者為 BALANCE.draft.summerLeagueErrorShrink（0.8），
   * 誤差半寬 × 此係數；未打者／預設為 undefined（＝1，不縮小）。 */
  summerLeagueShrink?: number;
}

/**
 * 球探狀態（階段 6，見 src/lib/scouting.ts）：
 * 玩家球探等級現階段固定為 C（BALANCE.draft.scout.grade），階段 8 再接職員系統；
 * focusedProspectIds 為重點觀察名單（上限 BALANCE.draft.scout.focusSlots）；
 * daysToDraft 為距選秀日天數（誤差隨時間縮小）。
 * 存放在 League.draftScoutState，隨存檔序列化。
 */
export interface ScoutState {
  grade: StaffGrade;
  focusedProspectIds: string[];
  daysToDraft: number;
}

// ------------------------------------------------------------------ 職員
/** 訓練重點（階段 7，見 src/lib/training.ts）：只改成長方向，不改總量上限。 */
export type TrainingFocus = 'shooting' | 'playmaking' | 'defense' | 'rebounding' | 'conditioning' | 'inside' | 'balanced';
/** 訓練強度（階段 7）：成長乘數與受傷係數見 BALANCE.training。 */
export type TrainingIntensity = 'light' | 'normal' | 'high';

/** 單季成長紀錄（輕量：只存 Overall 變化與主因，見 Player.growthHistory）。 */
export interface GrowthSeasonRecord {
  season: number;
  overallDelta: number;
  reason: GrowthReason;
}

/** 成長主因（見 src/lib/growth.ts）：年齡／訓練／上場時間／傷病／bust／breakout／衰退。 */
export type GrowthReason = 'age' | 'training' | 'minutes' | 'injury' | 'bust' | 'breakout' | 'decline';

/** 單季成長報告的一筆摘要（見 League.growthReports）：只存摘要數字。 */
export interface GrowthReportEntry {
  playerId: string;
  overallDelta: number;
  /** 各能力變化前 3 項（變化絕對值最大者，[能力鍵, 變化點數]）。 */
  topChanges: Array<[RatingKey, number]>;
  reason: GrowthReason;
}

/** 單季成長報告（按季存，供校準頁與訓練頁讀取）。 */
export interface GrowthSeasonReport {
  season: number;
  entries: GrowthReportEntry[];
}
export interface Staff {
  id: string; teamId: string | null;
  name: string; role: StaffRole;
  salary: number; /** 年薪 USD */
  /** 年齡（歲）。 */
  age: number;
  /** 合約剩餘年數（含當季）。 */
  contractYearsRemaining: number;
  /** 到職日（YYYY-MM-DD）：加成須在職滿 BALANCE.staff.vestingDays 後才生效。 */
  hiredOn: string;
  /** 總教練偏好戰術風格（僅 headCoach 有值；其餘角色為 undefined）。 */
  style?: TacticsStyle;
  /** 各職位技能（階段 8）：
   * - headCoach: { offense, defense }（戰術能力）＋ style；
   * - assistantCoach: { offense, defense }（成長加成取兩者平均）；
   * - scout: { evaluation }（評估準確度，決定球探誤差等級）；
   * - cfo: { finance }（財務規劃，談判折扣）；
   * - generalManager: { trading }（交易能力，門檻寬鬆）；
   * - trainer: { medical, conditioning }（醫療復原／體能，取兩者平均）。
   * 舊存檔／舊 Staff 物件缺此欄位時以 potential 補齊（見 staff.ts normalizeStaff）。 */
  skills: Record<string, StaffGrade>; /** 依 role 而定，例：headCoach={offense, defense, potential}；trainer 欄位先留空物件，階段 8 補 */
  potential: StaffGrade;
  /** 階段 7 預留（階段 8 才接）：主教練成長加成（乘數，現階段固定 1.0 中性）；
   * 訓練員受傷加成（乘數，現階段固定 1.0 中性——值越小受傷越少，見 training.ts）。 */
  coachGrowthBonus?: number;
  trainerInjuryBonus?: number;
}

/** 球員士氣狀態（階段 8，見 src/lib/morale.ts）：每位球員一筆，存入 League.playerMorale。 */
export interface PlayerMoraleState {
  playerId: string;
  /** 士氣 0–100（開局 BALANCE.morale.initial）。 */
  morale: number;
  /** 與教練不合程度 0–100（0＝融洽，100＝決裂）。 */
  coachConflict: number;
  /** 不合持續月數（連續 ≥ 門檻時累計，供要求交易判定用）。 */
  conflictMonths: number;
  /** 是否已公開要求交易。 */
  tradeRequested: boolean;
  /** 士氣主要原因（繁中短句，供球員詳情顯示）。 */
  reasons: string[];
}

/** 球隊化學反應狀態（階段 8，見 src/lib/morale.ts）：每隊一筆，存入 League.teamChemistry。 */
export interface TeamChemistryState {
  teamId: string;
  /** 化學反應 0–100（開局 BALANCE.chemistry.initial）。 */
  score: number;
  /** 上季留隊球員佔名單比例 0–1（休賽期結算時更新）。 */
  continuity: number;
  /** 大幅換血後的殘留懲罰（點數，每月回升直至 0）。 */
  turnoverPenalty: number;
  /** 化學反應主要原因（繁中短句，供陣容頁顯示）。 */
  reasons: string[];
}

/** 球員要求交易紀錄（階段 8）：寫入 League.tradeDemands 與 history。 */
export interface TradeDemand {
  id: string;
  playerId: string;
  teamId: string;
  date: string; /** YYYY-MM-DD：提出日 */
  season: number;
  /** 提出原因（繁中短句）。 */
  reason: string;
  /** 是否已解決（被交易／續約／不合緩解後由 morale.ts 清除）。 */
  resolved: boolean;
}


// ------------------------------------------------------------------ 事件通知（階段 9）
/** 決策事件類型：需要玩家做決定（或至少知悉並確認）的事件。
 * aiTradeProposal＝AI 向玩家提案；expiringContract＝自家核心合約即將到期；
 * tradeDemand＝球員要求交易；minutesDemand＝球員要求更多上場時間；
 * injury＝自家球隊傷病通報。 */
export type DecisionEventKind =
  | 'aiTradeProposal' | 'expiringContract' | 'tradeDemand' | 'minutesDemand' | 'injury';

/** 事件暫停設定（進存檔）：哪些決策事件類型在推進時自動暫停。
 * 預設全開；關閉者不暫停，但事件仍進決策佇列與列表。 */
export interface EventSettings {
  pauseOnAiTradeProposal: boolean;
  pauseOnExpiringContract: boolean;
  pauseOnTradeDemand: boolean;
  pauseOnMinutesDemand: boolean;
  pauseOnInjury: boolean;
}

/** 決策事件（League.decisionEvents 的一筆，見 src/lib/events.ts）。
 * payload 依 kind 帶不同欄位（皆可序列化，讀檔不重抽）：
 * - aiTradeProposal：proposal（完整 TradeProposal）、explanation、reasonDirection
 * - expiringContract：askingAvg／askingYears（球員要求）、marketAvg（市場行情＝期望薪資）
 * - tradeDemand／minutesDemand：reason；minutesDemand 另帶 targetMinutes／actualMinutes
 * - injury：injuryName／severity／expectedReturnOn */
export interface DecisionEvent {
  id: string;
  kind: DecisionEventKind;
  date: string; /** YYYY-MM-DD：事件產生日 */
  season: number;
  teamId: string;
  playerId: string | null;
  title: string;
  detail: string;
  status: 'pending' | 'resolved' | 'dismissed';
  resolvedDate?: string | null;
  proposal?: TradeProposal;
  explanation?: string;
  reasonDirection?: string;
  askingAvg?: number;
  askingYears?: number;
  marketAvg?: number;
  targetMinutes?: number;
  actualMinutes?: number;
  injuryName?: string;
  severity?: InjurySeverity;
  expectedReturnOn?: string | null;
}

/** 資訊事件類型（他隊動態與聯盟大事，不需玩家決策）。 */
export type InfoEventKind =
  | 'trade' | 'signing' | 'extension' | 'record' | 'award' | 'milestone'
  | 'injury' | 'coachChange' | 'tradeDemand' | 'championship' | 'retirement';

/** 資訊事件（League.infoEvents 的一筆，見 src/lib/events.ts）。
 * sourceId 為來源紀錄 id（transaction／history／injuryNotice／tradeDemand），
 * 同步時去重用；自產事件（紀錄打破等）sourceId 為其自身 id。 */
export interface InfoEvent {
  id: string;
  kind: InfoEventKind;
  date: string; /** YYYY-MM-DD */
  season: number;
  teamId: string | null;
  /** 涉入的全部球隊（交易雙方等；階段 9 修正回合新增，舊存檔缺失時
   * 由 teamId 補齊，篩選以 teamId 或 teamIds 任一命中為準）。 */
  teamIds?: string[];
  playerId: string | null;
  title: string;
  detail: string;
  sourceId: string;
}

/** 聯盟單季紀錄（階段 9 簡單紀錄簿）：場均得分／籃板／助攻與球隊勝場的
 * 歷史最佳（自本存檔開始追蹤；首季只建立基準、不發「打破紀錄」事件）。 */
export interface LeagueRecordEntry {
  season: number;
  teamId: string | null;
  playerId: string | null;
  value: number;
}
export interface LeagueRecordBook {
  ppg: LeagueRecordEntry | null;
  rpg: LeagueRecordEntry | null;
  apg: LeagueRecordEntry | null;
  teamWins: LeagueRecordEntry | null;
  /** 已結算到哪一季（避免重複結算同一季）。 */
  settledThroughSeason: number | null;
}

/** AI 核心提前續約紀錄（階段 9，冪等與校準量測用）：同一球員同一季
 * 只嘗試一次（成功或談判破裂皆記），避免每月重複觸發談判冷卻。 */
export interface CoreExtensionRecord {
  playerId: string;
  teamId: string;
  season: number;
  date: string;
  ok: boolean;
  /** 修正回合：extended／rejected／skippedAge／skippedAsking／skippedMorale／
   * sold（重建賣出換資產）／sellFailed；舊存檔缺失視為 extended/rejected。 */
  action?: string;
  /** 賣出換回內容或跳過原因（繁體中文，校準明細用）。 */
  detail?: string;
}

// ------------------------------------------------------------------ 比賽 / 賽季
export interface GameEvent {
  id: string; gameId: string;
  quarter: number; clockSec: number;
  type: 'shot' | 'foul' | 'turnover' | 'rebound' | 'substitution' | 'injury' | 'timeout';
  text: string; /** 逐回合文字轉播用（階段 2） */
  playerId: string | null; teamId: string | null;
  points: number;
}

export interface PlayerBoxScore {
  playerId: string; minutes: number;
  points: number; rebounds: number; assists: number; steals: number; blocks: number;
  turnovers: number; fouls: number;
  fgMade: number; fgAtt: number; threeMade: number; threeAtt: number; ftMade: number; ftAtt: number;
  /** 階段 2 新增：進攻／防守籃板拆分、正負值（minutes 含延長賽時間） */
  offReb: number; defReb: number; plusMinus: number;
}

export interface Game {
  id: string; season: number;
  date: string; /** YYYY-MM-DD */
  homeTeamId: string; awayTeamId: string;
  homeScore: number | null; awayScore: number | null; /** null = 未打 */
  status: 'scheduled' | 'inProgress' | 'final';
  isPlayoff: boolean; playoffRound: string | null; playoffGame: number | null;
  isPlayIn: boolean; isAllStar: boolean;
  boxScore: PlayerBoxScore[];
  events: GameEvent[]; /** 階段 2 逐回合才填，平常可為空 */
  /** 階段 2 新增：各節比分（主隊／客隊每節得分，含延長賽節次）；未打 = null */
  quarterScores: { home: number[]; away: number[] } | null;
  /** 階段 2 新增：每隊回合數（模擬時算出，用於聯盟平均校準）；未打 = null */
  possessions: { home: number; away: number } | null;
}

export interface Season {
  id: string; /** 例：2026-27 */
  year: number; /** 開季年 2026 */
  currentDate: string; /** YYYY-MM-DD，推進游標 */
  phase: 'preseason' | 'regular' | 'tradeDeadline' | 'allStar' | 'playIn' | 'playoffs' | 'finals' | 'awards' | 'offseason' | 'draft' | 'freeAgency' | 'summerLeague';
  standings: Record<string, { wins: number; losses: number }>; /** key = teamId */
  championTeamId: string | null;
  awards: Award[];
}

/** 獎項種類（階段 3 獎項＋歷史紀錄擴充：新增年度防守隊與年度新秀隊） */
export type AwardType =
  | 'MVP' | 'ROY' | 'DPOY' | 'SixthMan' | 'MIP'
  | 'AllNBA1' | 'AllNBA2' | 'AllNBA3'
  | 'AllDefense1' | 'AllDefense2'
  | 'AllRookie1' | 'AllRookie2'
  | 'CoachOfYear';

export interface Award {
  id: string; season: number;
  type: AwardType;
  playerId: string | null; teamId: string | null; coachId: string | null;
  /** 年度最佳教練得主名字（階段 9B 修正回合：介面直接顯示，不必再查 staff）。 */
  coachName?: string | null;
}

/**
 * 獎項票選單（階段 3，見 src/lib/awards.ts）
 * - 個人獎（MVP／ROY／DPOY／SixthMan／MIP／CoachOfYear）：candidates 為前 5 名候選，
 *   依 score 由高到低排，votes 為 100 張模擬媒體票的分配（最大餘數法，總和恆為 100），
 *   winnerPlayerId／winnerCoachId 為第一名。
 * - 陣容獎（AllNBA1-3／AllDefense1-2／AllRookie1-2）：candidates 即入選的 5 人
 *   （順序為 2 後衛＋2 前鋒＋1 中鋒），score 為入選評分，votes 同樣以 100 票按 score
 *   比例分配（表示入選強度，非真實投票），winnerPlayerId 為評分最高者（僅作代表，
 *   判定入選請讀 candidates 全體）。
 * - CoachOfYear 的候選人不是球員：playerId 為 null，coachId／teamId 填教練與球隊。
 */
export interface AwardCandidate {
  playerId: string | null;
  coachId?: string | null;
  /** 教練候選名字（CoachOfYear；階段 9B 修正回合）。 */
  coachName?: string | null;
  teamId?: string | null;
  score: number;
  votes: number;
}

export interface AwardBallot {
  type: AwardType;
  winnerPlayerId: string | null;
  winnerCoachId?: string | null;
  /** 年度最佳教練得主名字（階段 9B 修正回合）。 */
  winnerCoachName?: string | null;
  winnerTeamId?: string | null;
  candidates: AwardCandidate[];
  /**
   * 無得主時的狀態說明（例：ROY／AllRookie 在無符合資格新秀時為
   * '無符合資格新秀（選秀於階段 6 開放）'，見 awards.ts NO_ELIGIBLE_ROOKIE_NOTE）；
   * 有得主時為 undefined，UI 顯示得主即可。
   */
  note?: string;
}

/** 歸檔的舊賽季比賽（階段 3 存檔大小控制，見 src/lib/rollover.ts）：
 * 只留比分與各節比分，不留逐人 box score 與 events；球員數據已在
 * SeasonHistory.playerSeasons 內，歸檔不丟資訊。 */
export interface ArchivedGame {
  id: string;
  season: number;
  date: string; /** YYYY-MM-DD */
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  quarterScores: { home: number[]; away: number[] } | null;
}

/** 本次換季到期的合約（階段 3 換季標記，見 src/lib/rollover.ts）：
 * 人暫時留在隊上，合約到期只列在這裡，階段 4 才處理續約／離隊。
 * 只有 yearsRemaining 由 1 變 0 者列入；匯入時 yearsRemaining 為 0／null
 * 者是資料缺口（例：Lively II、DeRozan 皆為 0，顯然仍在合約內），不遞減也不列入。 */
export interface ExpiredContract {
  playerId: string;
  teamId: string;
  contractId: string;
}
export type PlayoffResult =
  | 'champion' | 'runnerUp' | 'conferenceFinals' | 'semifinals'
  | 'firstRound' | 'playIn' | 'missedPlayoffs' | 'notPlayed';

/** 季後賽 bracket 模組交給 history.recordSeason 的最小輸出（階段 3 尚未落地前由呼叫端照此形狀提供） */
export interface PlayoffBracketResult {
  championTeamId: string | null;
  runnerUpTeamId: string | null;
  fmvpPlayerId: string | null;
  /** 每隊季後賽結果；未列出的隊伍視為 'missedPlayoffs'（bracket 為 null 時全隊為 'notPlayed'） */
  results: Record<string, PlayoffResult>;
}

/** 單季球隊戰績紀錄（純資料） */
export interface SeasonTeamRecord {
  teamId: string; wins: number; losses: number; playoffResult: PlayoffResult;
}

/** 單季球員數據＋獎項（純資料） */
export interface PlayerSeasonHistory {
  playerId: string; teamId: string;
  regular: PlayerSeasonLine;
  playoff: PlayerSeasonLine | null;
  /** 入選獎項種類，例如 ['MVP', 'AllNBA1']；教練獎不列入球員 */
  awards: AwardType[];
}

/** 單季完整歷史（純資料，無函式，可直接 JSON 存檔） */
export interface SeasonHistory {
  season: number;
  championTeamId: string | null;
  runnerUpTeamId: string | null;
  fmvpPlayerId: string | null;
  /** 13 張票選單（見 AwardBallot）；採 Ballot 而非 Award[]，因需保留前 5 名與票數 */
  awards: AwardBallot[];
  leaders: { scoring: string | null; rebounding: string | null; assists: string | null };
  teamRecords: SeasonTeamRecord[];
  playerSeasons: PlayerSeasonHistory[];
}

/** 球員生涯查詢回傳（見 src/lib/history.ts getPlayerCareer） */
export interface PlayerCareerSeason {
  season: number;
  teamId: string;
  regular: PlayerSeasonLine;
  playoff: PlayerSeasonLine | null;
  awards: AwardType[];
}

// ------------------------------------------------------------------ 交易 / 歷史
export type TransactionType = 'trade' | 'signing' | 'waive' | 'buyout' | 'draft' | 'extension' | 'retirement';

export interface Transaction {
  id: string; date: string; season: number;
  type: TransactionType;
  teamIds: string[];
  playerIds: string[];
  pickIds: string[];
  cashUsd: number;
  description: string; /** 例：LAL 得到 Luka Doncic；DAL 得到 Anthony Davis */
  aiEvaluation: string | null; /** 階段 5：AI 評價說明／拒絕原因 */
  /** 裁員／買斷的死錢口徑（階段 5 遺留修復）：annualDeadMoney＝當年認列金額
   * （薪資表頁同一口徑），totalDeadMoney＝剩餘保障總額；皆為 null 時此筆
   * 異動不含死錢。描述文字亦須同時寫明兩數（見 waivers.ts）。 */
  annualDeadMoney?: number | null;
  totalDeadMoney?: number | null;
}

export interface HistoryRecord {
  id: string; season: number; date: string;
  kind: 'championship' | 'award' | 'record' | 'milestone' | 'trade' | 'signing' | 'injury' | 'retirement';
  title: string; detail: string;
  teamId: string | null; playerId: string | null;
}


// ------------------------------------------------------------------ 引導式王朝／休賽期（階段 9B，見 src/lib/guided.ts）

/** 引導式休賽期 12 關（順序固定，不可跳關）。 */
export type GuidedStepId =
  | 'seasonReview' | 'retirement' | 'staff' | 'lottery' | 'draft' | 'options'
  | 'qualifyingOffers' | 'freeAgency' | 'summerLeague' | 'trainingCamp'
  | 'preseason' | 'opening';

/** 王朝存檔後設資料（多王朝由 UI storage 以 id 分開保存；邏輯層只提供
 * 建立／更新／驗證／萃取，互不影響靠每份存檔各自的 League 物件）。 */
export interface DynastySaveMeta {
  id: string;
  name: string;
  userTeamId: string;
  seed: number;
  createdAt: string;
  updatedAt: string;
  /** 目前賽季開季年（例：2027＝2027-28）。 */
  currentSeason: number;
  /** 玩家隊最近完成賽季戰績（無完成賽季時 null）。 */
  record: { wins: number; losses: number; season: number } | null;
  /** 目前引導步驟（無進行中休賽期時 null）。 */
  step: GuidedStepId | 'done' | null;
  /** 存檔格式版本（與 League.version 對齊）。 */
  version: number;
  /** 鐵人模式：決策與隨機結果一經寫入存檔不可重抽（guided 全程皆然，
   * 鐵人旗標供 UI 鎖定讀檔／重開入口）。 */
  ironman: boolean;
  /** 職員挖角等現金補償累計入帳（USD，不計薪資帽）。 */
  cashCompensationTotal?: number;
}

/** 引導通知（只有玩家相關事件入列：AI 交易提案、職員挖角、RFA 出價、
 * 玩家出價的自由球員簽別隊、球員選項結果；AI 對 AI 行為不通知）。 */
export interface GuidedNotification {
  id: string;
  kind: 'aiTradeProposal' | 'staffPoach' | 'rfaOfferSheet' | 'freeAgentSignedElsewhere'
    | 'playerOption' | 'draftTradeOffer' | 'info';
  date: string;
  title: string;
  detail: string;
  playerId: string | null;
  teamId: string | null;
  staffId?: string | null;
  read: boolean;
}

/** 每一關的完成摘要（供 UI 顯示與校準量測；lines 為繁中短句）。 */
export interface GuidedStepSummary {
  step: GuidedStepId;
  title: string;
  lines: string[];
  /** 結構化數字（校準／UI 表格用；皆可序列化）。 */
  data: Record<string, unknown>;
  completedAt: string;
  /** 本關是否由 AI 代行（autoGuidedStep）。 */
  auto: boolean;
}

/** 別隊挖角玩家職員的確定性出價（結果進存檔，不可重抽）。 */
export interface StaffPoachOffer {
  id: string;
  staffId: string;
  staffName: string;
  role: StaffRole;
  fromTeamId: string;
  currentSalary: number;
  offeredSalary: number;
  offeredYears: number;
  /** 放人時挖角隊支付的現金補償。 */
  compensation: number;
  status: 'pending' | 'kept' | 'released';
  resolvedSalary?: number;
}

/** AI 主動向玩家提出的選秀順位交易（payload 進存檔，可接受／拒絕）。 */
export interface DraftTradeOffer {
  id: string;
  fromTeamId: string;
  proposal: TradeProposal;
  explanation: string;
  status: 'pending' | 'accepted' | 'rejected' | 'expired';
}

/** 統一談判 session（續約／提前續約／自由球員共用，進存檔不重抽）。 */
export interface GuidedNegotiationSession {
  id: string;
  kind: 'extension' | 'earlyExtension' | 'freeAgency';
  playerId: string;
  teamId: string;
  seasonYear: number;
  /** 球員預期年薪（均薪）與年限。 */
  askingAvg: number;
  askingYears: number;
  factors: string[];
  /** 財務長等級與估計誤差（百分點）；estimateOffsetPp 為 session 固定偏移，
   * 估計值＝真實機率＋偏移（夾在 ±誤差內），不洩漏實際隨機結果。 */
  cfoGrade: StaffGrade;
  estimateErrorPp: number;
  estimateOffsetPp: number;
  roundsLeft: number;
  status: 'open' | 'countered' | 'accepted' | 'broken' | 'signed';
  /** 球員還價（只還一次）；null＝尚未還價。 */
  counter: { years: number; avgAnnual: number; playerOption: boolean; teamOption: boolean; noTradeClause: boolean } | null;
  /** 每次出價的紀錄（機率與隨機結果皆寫入存檔，讀檔不重抽）。 */
  offers: Array<{
    years: number; avgAnnual: number; annualSalaries: number[];
    playerOption: boolean; teamOption: boolean; noTradeClause: boolean;
    exception: string; acceptProbability: number; roll: number; accepted: boolean; date: string;
  }>;
  cooldownUntil: string | null;
  /** moratorium 期間談成的口頭協議（7/6 起自動正式簽約）。 */
  pendingAgreement: {
    years: number; annualSalaries: number[]; exception: string;
    playerOption: boolean; teamOption: boolean; noTradeClause: boolean;
  } | null;
  createdDate: string;
  updatedDate: string;
}

/** 季前賽單場結果（獨立保存，不進例行賽／生涯數據）。 */
export interface PreseasonGameResult {
  id: string;
  date: string;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
}

/** 季前賽個人數據行（獨立保存）。 */
export interface PreseasonPlayerLine {
  playerId: string;
  teamId: string;
  games: number;
  minutes: number;
  points: number;
  rebounds: number;
  assists: number;
}

/** offseason WeakMap 狀態的可序列化形狀（guided 同步進存檔用）。 */
export interface SerializedOffseasonState {
  seasonYear: number;
  started: boolean;
  contractsDone: boolean;
  freeAgencyDone: boolean;
  generatedCount: number;
  pending: Array<{ kind: string; playerId: string; teamId: string; description: string }>;
  released: Array<{ playerId: string; prevTeamId: string | null; prevSalary: number | null; isRfa: boolean; qualifyingOffer: number | null; renounced?: boolean }>;
  expiringResult: unknown;
  log: string[];
  preGrowthOverall: Record<string, number> | null;
}

/** freeAgency WeakMap 狀態的可序列化形狀（與 FreeAgencyState 同構）。 */
export interface SerializedFreeAgencyState {
  seasonYear: number;
  startDate: string;
  dayIndex: number;
  maxDays: number;
  closed: boolean;
  difficulty: 'normal' | 'hard';
  players: Record<string, {
    playerId: string; prevTeamId: string | null; prevSalary: number | null;
    askingSalary: number; askingYears: number; originalAsking: number;
    decisionDay: number; decided: boolean; signedTeamId: string | null;
    retries: number; isRfa: boolean;
  }>;
  offers: Record<string, Array<{
    playerId: string; teamId: string; years: number; annualSalaries: number[];
    exception: string; playerOption?: boolean; teamOption?: boolean; dpeId?: string;
    dayIndex: number; date: string; avgAnnual: number;
  }>>;
  rfa: Record<string, {
    playerId: string; originalTeamId: string; qualifyingOffer: number;
    offerSheet: SerializedFreeAgencyState['offers'][string][number] | null;
    matched: boolean | null; matchDeadlineDay: number;
  }>;
}

/** negotiation WeakMap 狀態的可序列化形狀。 */
export interface SerializedNegotiationState {
  seasonYear: number;
  cooldownUntil: Record<string, string>;
  tenDayCounts: Record<string, number>;
  extensionFailures: Record<string, number>;
}

/** 引導式休賽期完整狀態（League.guidedOffseason，進存檔）。 */
export interface GuidedOffseasonState {
  version: 1;
  /** 即將開始的賽季開季年（例：2027 休賽期 → 2027-28）。 */
  seasonYear: number;
  /** 剛結束的賽季開季年。 */
  completedSeason: number;
  currentStep: GuidedStepId | 'done';
  completedSteps: GuidedStepId[];
  stepSummaries: Partial<Record<GuidedStepId, GuidedStepSummary>>;
  /** 最近一次計算的待辦（guidedStepView 會即時重算並寫回）。 */
  pendingRequirements: string[];
  notifications: GuidedNotification[];
  history: Array<{ seasonYear: number; step: GuidedStepId | 'dynasty'; action: string; detail: string; date: string }>;
  timing: { startedAt: string; updatedAt: string; stepStartedAt: string };
  /** 隨機動作計數器：每次隨機結果先寫入狀態再回傳，讀檔後計數延續不重抽。 */
  rngCounter: number;
  /** 各子系統結算旗標（冪等：重入／讀檔不重複結算）。 */
  settled: Record<string, boolean>;
  review?: {
    championTeamId: string | null;
    runnerUpTeamId: string | null;
    fmvpPlayerId: string | null;
    userRecord: { wins: number; losses: number } | null;
    userPlayoffResult: string | null;
    awards: Array<{
      type: string; playerId: string | null; teamId: string | null;
      coachId?: string | null; coachName?: string | null;
    }>;
    lines: string[];
  };
  retirement?: {
    retired: Array<{ playerId: string; name: string; teamId: string | null; age: number; overall: number; reason: string; isUserTeam: boolean }>;
    growthChanged: number;
  };
  staff?: {
    marketCount: number;
    aiFired: number;
    aiHired: number;
    promoted: number;
    demoted: number;
    /** AI 球隊到期職員自動續約人數（階段 9B 修正回合）。 */
    aiRenewedExpired?: number;
    poachOffers: StaffPoachOffer[];
    userActions: string[];
  };
  draft?: {
    aiDraftDayTrades: number;
    tradeOffers: DraftTradeOffer[];
    signedRound1: number;
    signedRound2: number;
    rightsHeld: number;
    undraftedToMarket: number;
    userPicks: Array<{ pick: number; prospectId: string; name: string }>;
  };
  options?: { decisions: Array<{ playerId: string; teamId: string; action: string; detail: string }> };
  qualifyingOffers?: { decisions: Array<{ playerId: string; teamId: string; action: string; detail: string }> };
  freeAgency?: {
    startDate: string;
    moratoriumEndDate: string;
    signingOpensDate: string;
    dayIndex: number;
    closed: boolean;
    signedCount: number;
    /** 玩家曾出價的球員（簽別隊時通知用）。 */
    userTargetPlayerIds: string[];
  };
  summerLeague?: { lines: SummerLeagueLine[]; gamesPlayed: number; teamsPlayed: number };
  trainingCamp?: {
    userStarters: string[];
    userTargetMinutes: Record<string, number>;
    tacticsStyle: string | null;
    fitScore: number | null;
    chemistry: number | null;
  };
  preseason?: {
    games: PreseasonGameResult[];
    stats: PreseasonPlayerLine[];
    injuries: Array<{ playerId: string; teamId: string; injuryName: string; severity: string; expectedReturnOn: string | null }>;
    userStarMinutesCap: number;
  };
  opening?: {
    checks: string[];
    filled: Array<{ teamId: string; playerId: string }>;
    trimmed: Array<{ teamId: string; playerId: string }>;
    shortfallTotal: number;
    /** 開季結算執行次數（含結算後不合規時的重試；舊存檔缺失視為 1）。 */
    settleAttempts?: number;
    /**
     * 結算後仍有球隊名單不合規且已向玩家說明（advance 回傳原因後寫入）：
     * 下一次完成會先重試結算一次，仍不合規也放行開季，避免 settled 旗標卡死。
     */
    nonCompliantAcknowledged?: boolean;
  };
  negotiationSessions: Record<string, GuidedNegotiationSession>;
  /** WeakMap 狀態同步（guided 使用時必須進存檔並能 restore）。 */
  offseasonState: SerializedOffseasonState | null;
  freeAgencyState: SerializedFreeAgencyState | null;
  negotiationState: SerializedNegotiationState | null;
}

// ------------------------------------------------------------------ 聯盟 / 存檔
export interface League {
  id: string; name: string;
  currentSeason: number; /** 開季年 */
  season: Season;
  teams: Team[];
  players: Player[];
  prospects: DraftProspect[]; /** 當年選秀池 */
  picks: DraftPick[];
  /** 階段 5 正規欄位：與 picks 同步的選秀權清單（同一批物件；舊存檔只有 picks
   * 時由 normalizeLeagueTradeFields 回填，新聯盟由 buildLeagueFromRoster 建出） */
  draftPicks?: DraftPick[];
  staff: Staff[];
  games: Game[]; /** 當季賽程，階段 2 才生成 */
  transactions: Transaction[];
  history: HistoryRecord[];
  /** 階段 3：歷季完整紀錄（純資料，可累積多季；見 src/lib/history.ts） */
  seasonHistory?: SeasonHistory[];
  /** 階段 3：球員合約（見 src/lib/runSeason.ts buildLeagueFromRoster 由名單建出；
   * 階段 4 簽約／交易才會正式接管；calibrate 腳本的舊 buildLeague 不建此欄位） */
  contracts?: Contract[];
  /** 階段 3：本次換季到期的合約（見 ExpiredContract；每季換季時重建，只列當季新到期者） */
  expiredContracts?: ExpiredContract[];
  /** 階段 3：已歸檔的舊賽季比賽（見 ArchivedGame；換季時由 rollover.ts 寫入） */
  archivedGames?: ArchivedGame[];
  userTeamId: string;
  seed: number; /** 可設種子的亂數（階段 2 以後用） */
  createdAt: string; updatedAt: string;
  version: number; /** 存檔格式版本，升級時用 */
  /** 階段 10 存檔版本號（serializeLeague 寫入；無此欄位＝階段 9B 以前
   * 的 v1 格式，deserializeLeague 遷移至 CURRENT_SAVE_VERSION）。 */
  saveVersion?: number;
  /** 階段 5 交易疲勞（見 src/lib/tradeAi.ts）：每對球隊的提議歷史，純資料、可序列化進存檔 */
  tradeFatigue?: TradeFatigueRecord[];
  /** 階段 5 AI 主動向玩家提案的紀錄（見 src/lib/tradeAi.ts）：控管每隊每季／全聯盟每月頻率 */
  aiTradeProposalLog?: AiTradeProposalLogEntry[];
  /** 階段 6：當年選秀班後設資料（強度與年份標籤；選秀池本身在 prospects）。
   * 生成時由 generateDraftClass 回填；舊存檔缺失時為 undefined，下一波選秀大會
   * 生成新班時補上。 */
  draftClassMeta?: { year: number; classStrength: number; label: string };
  /** 階段 6：玩家球探狀態（重點觀察名單與距選秀日天數，見 ScoutState） */
  draftScoutState?: ScoutState;
  /** 階段 6 第二波：當年樂透結果（樂透後寫入，見 src/lib/lottery.ts）。 */
  draftLottery?: DraftLotteryResult;
  /** 階段 6 修正回合：樂透揭曉進度（逐一揭曉第 14 順位 → 第 1 順位；
   * revealedCount 為已揭曉順位數，0＝未揭曉、14＝全部揭曉。未揭曉前玩家
   * 可見資料不得含樂透順位，見 lottery.ts 的 publicLotteryView／
   * publicDraftSlotsView；舊存檔缺失時視為未揭曉（除非該年選秀已歸檔）。 */
  lotteryReveal?: { year: number; revealedCount: number };
  /** 階段 6 第二波：進行中的選秀大會狀態機（見 src/lib/draft.ts）；
   * 選秀結束後狀態為 done，結果另存於 draftHistory。 */
  draftState?: DraftState;
  /** 階段 6 第二波：歷屆選秀結果（只含球探估計值，不含真實值；
   * 見 src/lib/draft.ts DraftResult）。 */
  draftHistory?: DraftResult[];
  /** 階段 7：按季成長報告（只存摘要：playerId、overallDelta、各能力變化
   * 前 3 項、主因；|overallDelta| < BALANCE.growth.reportMinAbsDelta 者不存。
   * 供校準頁與訓練頁讀取；存檔壓縮見 rollover.ts）。 */
  growthReports?: GrowthSeasonReport[];
  /** 階段 7：傷病特例（DPE）清單（見 DisabledPlayerException）；
   * 舊存檔缺失時視為空陣列。 */
  disabledPlayerExceptions?: DisabledPlayerException[];
  /** 階段 7：其他球隊重大傷病的資訊事件列表（見 InjuryNotice）；
   * 舊存檔缺失時視為空陣列。 */
  injuryNotices?: InjuryNotice[];
  /** 階段 8：職員市場（休賽期可聘候選人，見 src/lib/staff.ts）；
   * 舊存檔缺失時視為空陣列，下一休賽期重建。 */
  staffMarket?: Staff[];
  /** 階段 8：球員士氣狀態（key = playerId，見 PlayerMoraleState）；
   * 舊存檔缺失時以預設值補齊（見 staff.ts normalizeLeaguePhase8）。 */
  playerMorale?: Record<string, PlayerMoraleState>;
  /** 階段 8：球隊化學反應狀態（key = teamId，見 TeamChemistryState）。 */
  teamChemistry?: Record<string, TeamChemistryState>;
  /** 階段 8：球員要求交易紀錄（見 TradeDemand）。 */
  tradeDemands?: TradeDemand[];
  /** 階段 8：球探評估快照（防臨時換球探作弊）：選秀前
   * BALANCE.draft.scout.lockDaysBeforeDraft 天鎖定各隊球探等級，
   * 當屆評估一律用快照等級，不用臨時換上的球探。未鎖定時為 undefined。 */
  scoutSnapshot?: { seasonYear: number; lockedDate: string; gradeByTeam: Record<string, StaffGrade> };
  // ---- 階段 9 新增（AI 行為與事件通知，見 aiBehavior.ts／events.ts）----
  /** 決策事件佇列（待處理＋近期已解決；截斷規則見 BALANCE.events）。 */
  decisionEvents?: DecisionEvent[];
  /** 資訊事件列表（他隊重要交易／簽約、紀錄、獎項、重傷、教練更換等）。 */
  infoEvents?: InfoEvent[];
  /** 事件暫停設定（預設全開）。 */
  eventSettings?: EventSettings;
  /** 聯盟單季紀錄簿（場均得分／籃板／助攻、球隊勝場）。 */
  leagueRecords?: LeagueRecordBook;
  /** AI 核心提前續約嘗試紀錄（冪等＋量測）。 */
  coreExtensionLog?: CoreExtensionRecord[];
  /** 要求上場時間偵測的連續檢查計數（key = playerId）。 */
  minutesDemandWatch?: Record<string, { season: number; count: number; lastCheckDate: string }>;
  // ---- 階段 9B 新增（引導式王朝／休賽期，見 src/lib/guided.ts）----
  /** 王朝存檔後設資料（多王朝由 UI 以 id 分開保存）。 */
  dynasty?: DynastySaveMeta;
  /** 進行中的引導式休賽期狀態（12 關狀態機，進存檔不重抽）。 */
  guidedOffseason?: GuidedOffseasonState | null;
  /** 歷屆引導式休賽期摘要（每季一筆，開季完成時歸檔）。 */
  guidedHistory?: Array<{ seasonYear: number; summaries: Partial<Record<GuidedStepId, GuidedStepSummary>> }>;
}

/** 樂透參賽隊伍（階段 6 第二波，見 src/lib/lottery.ts）：
 * seed 為戰績排名（1＝最差）；oddsPct 為狀元機率（戰績相同者平分該段順位
 * 的組合數，見 config BALANCE.draft.lotteryOdds）；drawnPick 為抽中前 4
 * 順位時的順位（未抽中為 null）；finalPick 為最終順位（1–14）。 */
export interface DraftLotteryEntry {
  teamId: string;
  seed: number;
  wins: number;
  losses: number;
  oddsPct: number;
  combinations: number;
  drawnPick: number | null;
  finalPick: number;
}

/** 樂透結果（階段 6 第二波）：entries 依 seed 排序（最差在前）；
 * revealOrder 為逐一揭曉順序（第 14 順位 → 第 1 順位，見 lottery.ts）。 */
export interface DraftLotteryResult {
  year: number;
  date: string;
  entries: DraftLotteryEntry[];
  /** 前 4 順位抽籤順序（第 1 順位持有隊在前）。 */
  topFour: string[];
  /** 逐一揭曉順序：隊伍 id 陣列（先揭曉第 14 順位持有隊，最後揭曉狀元隊）。 */
  revealOrder: string[];
}

/** 選秀順位（階段 6 第二波，見 src/lib/lottery.ts buildDraftSlots）：
 * pick 為順位（1–60）、originalTeamId 為該順位原屬球隊、
 * holderTeamId 為結算後實際持有該順位的球隊、pickId 為對應的選秀權物件
 * （保護順延致無對應物件時為 null，該順位由原屬球隊持有；
 * 聯盟沒收時 forfeited 為 true，該順位跳過不選）。 */
export interface DraftSlot {
  pick: number;
  round: 1 | 2;
  originalTeamId: string;
  holderTeamId: string;
  pickId: string | null;
  forfeited: boolean;
}

/** 單一順位的選秀結果（階段 6 第二波，公開安全：只含球探估計值，
 * 絕不含真實值／潛力上限；見 src/lib/draft.ts）。 */
export interface DraftPickResult {
  pick: number;
  round: 1 | 2;
  teamId: string;
  prospectId: string;
  name: string;
  nameZh: string | null;
  position: Position;
  estimatedOverall: number;
  overallRange: [number, number];
  estimatedPotential: number;
  /** 潛力估計的整數區間（中心＝estimatedPotential；階段 7 補上，與
   * scouting.ts 的 signedRookieAbilityView／PublicProspectView 同格式，
   * 選秀結果頁與其他頁面一致顯示「估計值（範圍）」）。 */
  potentialRange: [number, number];
  source: DraftProspect['source'];
  dataSource: 'real' | 'estimated';
}

/** 夏季聯賽個人數據行（階段 6 第二波，公開安全：只有比賽數據）。 */
export interface SummerLeagueLine {
  playerId: string;
  teamId: string;
  games: number;
  ppg: number;
  rpg: number;
  apg: number;
}

/** 選秀大會狀態機（階段 6 第二波，見 src/lib/draft.ts）：
 * slots 為全部順位（已排除／標記沒收者仍列出，forfeited 者跳過）；
 * nextPickIndex 為下一個待選順位的下標；results 為已選結果；
 * status 為進行狀態。存檔可序列化（UI 暫停／續選用）。 */
export interface DraftState {
  year: number;
  date: string;
  slots: DraftSlot[];
  nextPickIndex: number;
  results: DraftPickResult[];
  status: 'inProgress' | 'done';
  /** 本屆選秀日 AI 對 AI 交易筆數（見 draft.ts）。 */
  aiDraftDayTrades: number;
}

/** 一屆選秀的完整結果（階段 6 第二波，存入 League.draftHistory；
 * 只含球探估計值，不含真實值）。 */
export interface DraftResult {
  year: number;
  date: string;
  lottery: DraftLotteryResult;
  results: DraftPickResult[];
  summerLeague: SummerLeagueLine[];
}

/** 交易疲勞紀錄（階段 5，見 src/lib/tradeAi.ts）：一對球隊（teamA < teamB
 * 字典序，方向無關）之間的提議歷史。proposals 為累計提議次數（隨時間衰減
 * 後的有效值由 fatigueFor 計算）；consecutiveRejections 為連續被拒次數，
 * 達 BALANCE.tradeAi.fatigueBlockAfterRejections 時 blockedUntil 之前拒絕一切。 */
export interface TradeFatigueRecord {
  teamA: string;
  teamB: string;
  proposals: number;
  consecutiveRejections: number;
  lastDate: string; /** YYYY-MM-DD：最近一次提議的日期 */
  blockedUntil: string | null; /** YYYY-MM-DD：暫停談判到此日（含當天）；null＝未暫停 */
}

/** AI 主動向玩家提案的紀錄（階段 5，見 src/lib/tradeAi.ts）。 */
export interface AiTradeProposalLogEntry {
  date: string; /** YYYY-MM-DD */
  fromTeamId: string; /** 提議的 AI 球隊 */
  toTeamId: string; /** 玩家球隊 */
  season: number;
}

/** 匯入檔格式（階段 1）：JSON 或 CSV，見 data/IMPORT_FORMAT.md */
export interface RosterImportFile {
  meta: { leagueName: string; season: number; exportedAt: string; source: string };
  teams: Array<{ id: string; name: string; nameZh: string; abbreviation: string; conference: 'East' | 'West'; division: string; city: string }>;
  players: Array<{
    id: string; teamId: string | null; name: string; nameZh?: string | null;
    position: Position; secondaryPositions?: Position[];
    jersey?: number | null; age: number; heightCm: number; weightKg: number; wingspanCm?: number | null;
    hand?: Hand | null; nationality?: string; draftYear?: number | null; draftPick?: number | null; yearsInTeam?: number;
    salary2026_27?: number | null; contractYearsRemaining?: number | null;
    contractType?: 'standard' | 'freeAgent'; /** freeAgent = 自由球員／G League 池（teamId 為 null） */
    pool?: 'freeAgent' | 'gLeague'; gleagueTeam?: string | null; nbaRights?: string | null;
    playerOption?: boolean; teamOption?: boolean; noTradeClause?: boolean; guaranteed?: boolean;
    stats2025_26?: { gp?: number; mpg?: number; ppg?: number; rpg?: number; apg?: number; spg?: number; bpg?: number; fgPct?: number; threePct?: number; ftPct?: number } | null;
    ratings?: Partial<Ratings> | null; /** 有給就直接用，沒給就由換算公式從 stats 算 */
  }>;
}
